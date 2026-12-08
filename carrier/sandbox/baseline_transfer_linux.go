//go:build linux

package sandbox

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path"
	"strings"
	"syscall"
)

const BaselineProofBytes = 64 << 20

type baselineRevision struct {
	Path string
	Stat syscall.Stat_t
}
type baselineProof struct {
	Version   int
	OwnerUID  uint32
	OwnerGID  uint32
	Identity  string
	Entries   []BaselineEntry
	Revisions []baselineRevision
}

// Export transfers the sole event-reader ownership out of this process. The
// returned descriptor and proof may travel ONLY over the native owner's private
// init channel, never a worker socket. No consumer may import the proof without
// that authenticated provenance. The original Baseline is invalid afterwards.
func (b *Baseline) Export() ([]byte, *os.File, error) {
	if err := b.Verify(); err != nil {
		return nil, nil, err
	}
	b.watch.mu.Lock()
	defer b.watch.mu.Unlock()
	if err := b.clean(); err != nil {
		return nil, nil, err
	}
	proof := baselineProof{Version: 2, OwnerUID: uint32(os.Getuid()), OwnerGID: uint32(os.Getgid()), Identity: b.identity, Entries: b.entries}
	for _, entry := range b.entries {
		proof.Revisions = append(proof.Revisions, baselineRevision{entry.Path, b.revisions[entry.Path]})
	}
	data, err := json.Marshal(proof)
	if err != nil || len(data) > BaselineProofBytes {
		return nil, nil, ErrWorkspaceLimit
	}
	fd, err := syscall.Dup(b.watch.fd)
	if err != nil {
		return nil, nil, err
	}
	syscall.CloseOnExec(fd)
	if err := syscall.Close(b.watch.fd); err != nil {
		syscall.Close(fd)
		return nil, nil, err
	}
	b.watch.fd = -1
	b.watch.dirty = true
	return data, os.NewFile(uintptr(fd), "catalog-watch"), nil
}

// ImportBaseline consumes watch, borrowing mounted. These capabilities must be
// received together from the sealed init's private SCM_RIGHTS channel. Structural
// validation alone does NOT authenticate a proof from a worker. No enumeration,
// content hashing or reminting of revisions occurs during import.
func ImportBaseline(mounted, watch *os.File, data []byte) (*View, error) {
	if watch == nil {
		return nil, ErrWorkspaceUnsafe
	}
	defer watch.Close()
	if mounted == nil || len(data) == 0 || len(data) > BaselineProofBytes {
		return nil, ErrWorkspaceLimit
	}
	raw, err := watch.SyscallConn()
	if err != nil {
		return nil, ErrWorkspaceUnsafe
	}
	var descriptor int
	if err := raw.Control(func(fd uintptr) { descriptor = int(fd) }); err != nil {
		return nil, ErrWorkspaceUnsafe
	}
	actual, err := os.Readlink(fmt.Sprintf("/proc/self/fd/%d", descriptor))
	if err != nil || actual != "anon_inode:inotify" {
		return nil, ErrWorkspaceUnsafe
	}
	flags, _, errno := syscall.Syscall(syscall.SYS_FCNTL, uintptr(descriptor), syscall.F_GETFL, 0)
	if errno != 0 || flags&syscall.O_NONBLOCK == 0 {
		return nil, ErrWorkspaceUnsafe
	}
	var proof baselineProof
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&proof) != nil || decoder.Decode(new(any)) != io.EOF || proof.Version != 2 || len(proof.Entries) < 1 || len(proof.Entries) > baselineEntries || len(proof.Entries) != len(proof.Revisions) {
		return nil, ErrWorkspaceUnsafe
	}
	root, err := os.OpenRoot(fmt.Sprintf("/proc/self/fd/%d", mounted.Fd()))
	if err != nil {
		return nil, err
	}
	fd, err := syscall.Dup(descriptor)
	if err != nil {
		root.Close()
		return nil, err
	}
	syscall.CloseOnExec(fd)
	v := &View{root: root, entries: make(map[string]Entry)}
	b := &Baseline{view: v, identity: proof.Identity, entries: proof.Entries, revisions: make(map[string]syscall.Stat_t), watch: &baselineWatch{fd: fd}}
	v.baseline = b
	keep := false
	defer func() {
		if !keep {
			v.Close()
		}
	}()
	hash := sha256.New()
	hash.Write([]byte("sepia-workspace-baseline-v1\x00"))
	var size int
	for i, entry := range proof.Entries {
		name := entry.Path
		if name == "" || len(name) > 4096 || path.Clean(name) != name || path.IsAbs(name) || name == ".." || strings.HasPrefix(name, "../") || strings.ContainsAny(name, "\x00\\") || i == 0 && name != "." || i > 0 && name <= proof.Entries[i-1].Path || entry.Mode & ^uint32(0777) != 0 || proof.Revisions[i].Path != name {
			return nil, ErrWorkspaceUnsafe
		}
		if name != "." {
			parent, ok := v.entries[path.Dir(name)]
			if !ok || !parent.Mode.IsDir() {
				return nil, ErrWorkspaceUnsafe
			}
		}
		record := Entry{Mode: os.FileMode(entry.Mode), Size: entry.Size}
		if entry.Directory {
			if entry.Size != 0 || entry.SHA256 != "" {
				return nil, ErrWorkspaceUnsafe
			}
			record.Mode |= os.ModeDir
		} else {
			decoded, e := hex.DecodeString(entry.SHA256)
			if e != nil || len(decoded) != 32 || entry.Size < 0 || entry.Size > 1<<40-v.bytes {
				return nil, ErrWorkspaceUnsafe
			}
			copy(record.Digest[:], decoded)
			v.bytes += entry.Size
		}
		v.entries[name] = record
		revision := proof.Revisions[i].Stat
		if revision.Uid != proof.OwnerUID || revision.Gid != proof.OwnerGID {
			return nil, ErrWorkspaceUnsafe
		}
		// The sealed init runs as uid/gid 0 mapped to its owner's host ids.
		// Normalize only this authenticated owner mapping, never inode/clocks.
		revision.Uid = uint32(os.Getuid())
		revision.Gid = uint32(os.Getgid())
		b.revisions[name] = revision
		encoded, e := json.Marshal(entry)
		if e != nil {
			return nil, e
		}
		size += len(encoded) + 1
		if size > baselineBytes {
			return nil, ErrWorkspaceLimit
		}
		var length [8]byte
		binary.BigEndian.PutUint64(length[:], uint64(len(encoded)))
		hash.Write(length[:])
		hash.Write(encoded)
	}
	if proof.Identity != hex.EncodeToString(hash.Sum(nil)) {
		return nil, ErrWorkspaceUnsafe
	}
	if err := b.Verify(); err != nil {
		return nil, err
	}
	keep = true
	return v, nil
}
