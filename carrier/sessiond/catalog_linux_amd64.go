//go:build linux && amd64

package sessiond

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"sync"
	"syscall"
	"time"

	"sepia/carrier/sandbox"
)

const workspaceCatalogWord = "/.sepia-catalog-v1"

// EnableCatalog is a host-only pre-launch choice. It never grants a worker the
// private native attestation socket or its watch/proof capabilities.
func (w *WorkspaceRun) EnableCatalog() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.seed == nil || w.receive != nil || w.finished || w.poisoned {
		return ErrUnsafe
	}
	w.catalogRequested = true
	return nil
}

// The init sends the held mount and (when supported) its complete proof plus
// exclusive event-reader capability. It finishes writing before worker launch.
// A pipe avoids a mutable sidecar and SCM packet-size limits. The owner drains
// it immediately after StartWorker, before waiting for a worker request.
func sendWorkspace(channel, mounted *os.File, view *sandbox.View, want bool) error {
	descriptors := []int{int(mounted.Fd())}
	version := byte(1)
	var data []byte
	var watch, reader, writer *os.File
	defer func() {
		for _, file := range []*os.File{watch, reader, writer} {
			if file != nil {
				file.Close()
			}
		}
	}()
	if want {
		func() {
			baseline, err := view.Baseline()
			if err != nil {
				return
			}
			data, watch, err = baseline.Export()
			if err != nil {
				return
			}
			reader, writer, err = os.Pipe()
			if err != nil {
				return
			}
			raw, err := watch.SyscallConn()
			if err != nil {
				return
			}
			var fd int
			if err := raw.Control(func(n uintptr) { fd = int(n) }); err != nil {
				return
			}
			descriptors = append(descriptors, fd, int(reader.Fd()))
			version = 2
		}()
	}
	if err := syscall.Sendmsg(int(channel.Fd()), []byte{version}, syscall.UnixRights(descriptors...), nil, 0); err != nil {
		return err
	}
	// The independently validated root is already transferred. An unavailable
	// optional proof must not prevent the ordinary worker or its later capture.
	if version == 2 {
		writer.Write(data)
	}
	return nil
}

func readBaselineProof(ctx context.Context, file *os.File) ([]byte, error) {
	fd := int(file.Fd())
	var stat syscall.Stat_t
	if syscall.Fstat(fd, &stat) != nil || stat.Mode&syscall.S_IFMT != syscall.S_IFIFO {
		return nil, ErrUnsafe
	}
	if err := syscall.SetNonblock(fd, true); err != nil {
		return nil, err
	}
	var result []byte
	var buffer [32768]byte
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		n, err := syscall.Read(fd, buffer[:])
		if n > 0 {
			if len(result)+n > sandbox.BaselineProofBytes {
				return nil, ErrCapacity
			}
			result = append(result, buffer[:n]...)
		}
		if err == nil && n == 0 {
			return result, nil
		}
		if err != nil && !errors.Is(err, syscall.EAGAIN) && !errors.Is(err, syscall.EINTR) {
			return nil, err
		}
		if n <= 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(time.Millisecond):
			}
		}
	}
}

// Called under the lease mutex, exactly once. A failed baseline import disables
// acceleration; it never replaces captured revisions with observations of edits.
func (w *WorkspaceRun) receiveMountLocked(ctx context.Context) error {
	if w.mounted != nil {
		return nil
	}
	if w.receive == nil {
		return ErrRecovery
	}
	if w.send != nil {
		w.send.Close()
		w.send = nil
	}
	var payload [1]byte
	control := make([]byte, syscall.CmsgSpace(12))
	n, count, flags, _, err := syscall.Recvmsg(int(w.receive.Fd()), payload[:], control, syscall.MSG_DONTWAIT|syscall.MSG_CMSG_CLOEXEC)
	if err != nil {
		return err
	}
	messages, err := syscall.ParseSocketControlMessage(control[:count])
	if err != nil {
		return ErrRecovery
	}
	var files []*os.File
	defer func() {
		for _, file := range files {
			if file != nil {
				file.Close()
			}
		}
	}()
	for _, message := range messages {
		fds, e := syscall.ParseUnixRights(&message)
		if e != nil {
			err = e
		}
		for _, fd := range fds {
			files = append(files, os.NewFile(uintptr(fd), "workspace-capability"))
		}
	}
	if err != nil || n != 1 || flags&(syscall.MSG_TRUNC|syscall.MSG_CTRUNC) != 0 || !(payload[0] == 1 && len(files) == 1 || payload[0] == 2 && len(files) == 3 && w.catalogRequested) {
		return ErrRecovery
	}
	var state syscall.Statfs_t
	if syscall.Fstatfs(int(files[0].Fd()), &state) != nil || state.Type != 0x01021994 {
		return ErrRecovery
	}
	w.mounted = files[0]
	files[0] = nil
	if len(files) == 3 {
		data, readErr := readBaselineProof(ctx, files[2])
		if readErr == nil {
			w.catalog, _ = sandbox.ImportBaseline(w.mounted, files[1], data)
		}
	}
	w.receive.Close()
	w.receive = nil
	return nil
}

// ReceiveCatalog must run after StartWorker, even if nobody requests an index:
// the private init proof pipe must be drained before the worker can launch.
func (w *WorkspaceRun) ReceiveCatalog(ctx context.Context) error {
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		w.mu.Lock()
		if w.poisoned || w.finished {
			w.mu.Unlock()
			return ErrRecovery
		}
		err := w.receiveMountLocked(ctx)
		w.mu.Unlock()
		if !errors.Is(err, syscall.EAGAIN) {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Millisecond):
		}
	}
}

type CatalogServer struct {
	listener    *net.UnixListener
	mu          sync.Mutex
	closed      bool
	connections map[*net.UnixConn]bool
	done        sync.WaitGroup
}
type catalogRequest struct {
	Action   string   `json:"action"`
	Identity string   `json:"identity,omitempty"`
	Files    []string `json:"files,omitempty"`
	Indices  []int    `json:"indices,omitempty"`
}
type catalogReply struct {
	Available bool                    `json:"available"`
	Identity  string                  `json:"identity,omitempty"`
	Entries   []sandbox.BaselineEntry `json:"entries,omitempty"`
}

// ServeCatalog accepts only host calls at a private, unmounted endpoint. It
// exposes complete metadata or verifies an explicit source union, never bytes,
// host paths, a caller-selected mount, a stored result or arbitrary execution.
func (w *WorkspaceRun) ServeCatalog(listener *net.UnixListener) *CatalogServer {
	return w.serveCatalog(listener, uint32(os.Getuid()))
}
func (w *WorkspaceRun) serveCatalog(listener *net.UnixListener, owner uint32) *CatalogServer {
	server := &CatalogServer{listener: listener, connections: make(map[*net.UnixConn]bool)}
	server.done.Add(1)
	go func() {
		defer server.done.Done()
		for {
			connection, err := listener.AcceptUnix()
			if err != nil {
				return
			}
			if !catalogPeer(connection, owner) {
				connection.Close()
				continue
			}
			server.mu.Lock()
			if server.closed || len(server.connections) >= 4 {
				server.mu.Unlock()
				connection.Close()
				continue
			}
			server.connections[connection] = true
			server.done.Add(1)
			server.mu.Unlock()
			go func() {
				defer server.done.Done()
				defer connection.Close()
				defer func() { server.mu.Lock(); delete(server.connections, connection); server.mu.Unlock() }()
				connection.SetDeadline(time.Now().Add(30 * time.Second))
				reply := catalogReply{}
				data, err := io.ReadAll(io.LimitReader(connection, (1<<20)+1))
				if err == nil && len(data) <= 1<<20 {
					var request catalogRequest
					decoder := json.NewDecoder(bytes.NewReader(data))
					decoder.DisallowUnknownFields()
					if decoder.Decode(&request) == nil && decoder.Decode(new(any)) == io.EOF {
						w.mu.Lock()
						if !w.catalogStopped.Load() && !w.poisoned && !w.finished && w.catalog != nil {
							baseline, err := w.catalog.Baseline()
							if err == nil {
								if request.Action == "manifest" && request.Identity == "" && len(request.Files) == 0 && len(request.Indices) == 0 {
									reply = catalogReply{true, baseline.Identity(), baseline.Entries()}
								} else if request.Action == "verify" && request.Identity == baseline.Identity() && len(request.Files) <= w.limits.Entries && len(request.Indices) <= w.limits.Entries {
									names, valid := request.Files, true
									if len(request.Indices) > 0 {
										valid = len(names) == 0
										entries := baseline.Entries()
										for _, index := range request.Indices {
											if index < 0 || index >= len(entries) || entries[index].Directory {
												valid = false
												break
											}
											names = append(names, entries[index].Path)
										}
									}
									if valid && baseline.VerifyContent(names) == nil {
										reply.Available = true
										reply.Identity = baseline.Identity()
									}
								}
							}
						}
						w.mu.Unlock()
					}
				}
				if w.catalogStopped.Load() {
					reply = catalogReply{}
				}
				json.NewEncoder(connection).Encode(reply)
			}()
		}
	}()
	return server
}
func (s *CatalogServer) Close() error {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	s.closed = true
	s.listener.Close()
	for connection := range s.connections {
		connection.Close()
	}
	s.mu.Unlock()
	s.done.Wait()
	return nil
}

// Abstract socket names have no filesystem ACL. Authenticate the kernel's peer
// uid before any request read, even when the per-lease name is unpredictable.
func catalogPeer(connection *net.UnixConn, owner uint32) bool {
	raw, err := connection.SyscallConn()
	if err != nil {
		return false
	}
	allowed := false
	if err := raw.Control(func(fd uintptr) {
		peer, e := syscall.GetsockoptUcred(int(fd), syscall.SOL_SOCKET, syscall.SO_PEERCRED)
		allowed = e == nil && peer.Uid == owner
	}); err != nil {
		return false
	}
	return allowed
}
func (w *WorkspaceRun) stopCatalog() {
	if w != nil {
		w.catalogStopped.Store(true)
	}
}
