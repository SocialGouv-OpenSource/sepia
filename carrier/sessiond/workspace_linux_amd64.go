//go:build linux && amd64

package sessiond

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	rawunsafe "unsafe"

	"sepia/carrier/sandbox"
	"sepia/carrier/transcriptstore"
)

// WorkspaceRun belongs to one transcript lease. Only its seed is exposed, read
// only; init replaces it with a bounded private tmpfs before starting the worker.
// A private descriptor transfer lets the owner capture that mount after reap.
type WorkspaceRun struct {
	mu               sync.Mutex
	lease            *TranscriptLease
	root             *os.Root
	seed             *os.File
	receive, send    *os.File
	mounted          *os.File
	catalog          *sandbox.View
	catalogRequested bool
	catalogStopped   atomic.Bool
	limits           sandbox.Limits
	history          *checkpointHistory
	poisoned         bool
	finished         bool
}

// OpenStorage applies the provisioned policy, never a worker-selected budget.
func (l *TranscriptLease) OpenStorage() (*transcriptstore.Store, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.data == nil {
		return nil, ErrClosed
	}
	if l.provision == nil || l.running {
		return nil, ErrUnsafe
	}
	return transcriptstore.Open(l.data, l.provision.Transcript)
}

// PrepareWorkspace seeds a new identity from an explicit host-authorized file
// selection. Later runs resume its private snapshot, preserving edits/deletions;
// they never silently re-import the original project. No copy-back is performed.
func (l *TranscriptLease) PrepareWorkspace(source *os.File, selection []string) (*WorkspaceRun, error) {
	return l.prepareWorkspace(source, selection, "", false)
}

// PrepareTaskWorkspace binds a task attempt to a separate workspace mode.
// Ordinary sessions cannot reopen this binding. The key is host generated.
func (l *TranscriptLease) PrepareTaskWorkspace(source *os.File, selection []string, key string) (*WorkspaceRun, error) {
	if !validTaskID(key) {
		return nil, ErrUnsafe
	}
	for _, name := range selection {
		for _, component := range strings.Split(name, "/") {
			if component == ".git" {
				return nil, ErrUnsafe
			}
		}
	}
	return l.prepareWorkspace(source, selection, key, false)
}

func (l *TranscriptLease) prepareWorkspace(source *os.File, selection []string, task string, retain bool) (*WorkspaceRun, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.data == nil {
		return nil, ErrClosed
	}
	if l.running || l.workspace != nil || l.provision == nil || source == nil || task != l.task {
		return nil, ErrUnsafe
	}
	info, err := source.Stat()
	if err != nil || !info.IsDir() {
		return nil, ErrUnsafe
	}
	stat := info.Sys().(*syscall.Stat_t)
	names := append([]string{}, selection...)
	sort.Strings(names)
	binding, err := json.Marshal(struct {
		Device, Inode uint64
		Files         []string
		Limits        sandbox.Limits
		Task          string `json:"Task,omitempty"`
	}{uint64(stat.Dev), stat.Ino, names, l.provision.Workspace, task})
	if err != nil || len(binding) > 8192 {
		return nil, ErrUnsafe
	}
	root, err := directory(l.control, "workspace")
	if err != nil {
		return nil, err
	}
	keep := false
	defer func() {
		if !keep {
			root.Close()
		}
	}()
	entries, err := boundedNames(root, 4)
	if err != nil {
		return nil, err
	}
	if len(entries) == 0 {
		current, err := directory(root, "current")
		if err != nil {
			return nil, err
		}
		target, err := current.Open(".")
		current.Close()
		if err != nil {
			return nil, err
		}
		view, err := sandbox.Project(source, fdPath(target), names, l.provision.Workspace)
		target.Close()
		if err != nil {
			return nil, errors.Join(ErrRecovery, err)
		}
		view.Close()
		if err = syncTree(root, "current", l.provision.Workspace.Entries); err != nil {
			return nil, err
		}
		f, err := root.OpenFile("binding.json", os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0600)
		if err != nil {
			return nil, err
		}
		err = f.Chmod(0600)
		if err == nil {
			_, err = f.Write(binding)
		}
		if err == nil {
			err = f.Sync()
		}
		err = errors.Join(err, f.Close())
		if err != nil {
			return nil, err
		}
		if err = syncDirectory(root); err != nil {
			return nil, err
		}
	} else {
		sort.Strings(entries)
		ordinary := slices.Equal(entries, []string{"binding.json", "current"})
		withHistory := retain && slices.Equal(entries, []string{"binding.json", "current", "previous", checkpointReceipt})
		if !ordinary && !withHistory {
			return nil, ErrRecovery
		}
		actual, err := privateBytes(root, "binding.json", 8192)
		if err != nil || !bytes.Equal(binding, actual) {
			return nil, ErrRecovery
		}
	}
	current, err := root.Lstat("current")
	if err != nil || !private(current, true) {
		return nil, ErrRecovery
	}
	seed, err := root.OpenFile("current", os.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	w := &WorkspaceRun{lease: l, root: root, seed: seed, limits: l.provision.Workspace}
	if retain {
		w.history = &checkpointHistory{binding: binding}
		if err := w.loadCheckpoint(len(entries) == 4); err != nil {
			seed.Close()
			return nil, err
		}
	}
	l.workspace = w
	keep = true
	return w, nil
}

func fdPath(f *os.File) string { return fmt.Sprintf("/proc/self/fd/%d", f.Fd()) }
func (w *WorkspaceRun) Seed() (*os.File, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.seed == nil {
		return nil, ErrClosed
	}
	if w.poisoned {
		return nil, ErrRecovery
	}
	seed, err := os.Open(fdPath(w.seed))
	if err == nil && w.history != nil {
		w.history.exported = true
	}
	return seed, err
}

func (w *WorkspaceRun) transfer(lease *TranscriptLease, file *os.File) (*os.File, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.lease != lease || w.poisoned || w.receive != nil || w.seed == nil || file == nil {
		return nil, ErrUnsafe
	}
	a, err := w.seed.Stat()
	b, e := file.Stat()
	if err != nil || e != nil || !os.SameFile(a, b) {
		return nil, ErrUnsafe
	}
	pair, err := syscall.Socketpair(syscall.AF_UNIX, syscall.SOCK_SEQPACKET|syscall.SOCK_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	w.receive = os.NewFile(uintptr(pair[0]), "workspace-owner")
	w.send = os.NewFile(uintptr(pair[1]), "workspace-init")
	return w.send, nil
}

// checkpoint runs only after native resource cleanup has certified no worker
// remains. Failure retains the lifecycle marker; it never acknowledges a partial
// snapshot or publishes again on retry after an uncertain rename/fsync.
func (w *WorkspaceRun) checkpoint(started bool) error {
	if w == nil {
		return nil
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.finished {
		return nil
	}
	if w.poisoned {
		return ErrRecovery
	}
	if !started {
		return nil
	}
	w.poisoned = true
	if err := w.receiveMountLocked(context.Background()); err != nil {
		return ErrRecovery
	}
	mount := w.mounted
	// Do not expire a checkpoint for a launch that never handed off its mount.
	if w.history != nil {
		if err := w.retireCheckpoint(); err != nil {
			return err
		}
	}
	pending, made, err := directoryWithCreation(w.root, "pending")
	if err != nil {
		return err
	}
	if !made {
		pending.Close()
		return ErrRecovery
	}
	target, err := pending.Open(".")
	pending.Close()
	if err != nil {
		return err
	}
	defer target.Close()
	view, err := sandbox.Capture(fdPath(mount), fdPath(target), w.limits)
	if err != nil {
		return err
	}
	view.Close()
	if err = syncTree(w.root, "pending", w.limits.Entries); err != nil {
		return err
	}
	parent, err := w.root.Open(".")
	if err != nil {
		return err
	}
	defer parent.Close()
	if err = w.exchangeGeneration(parent, target); err != nil {
		return err
	}
	if err = syncDirectory(w.root); err != nil {
		return err
	}
	// A fresh-only task keeps its exact seed in the second reserved generation.
	// Opted-in sessions keep it only until the next capture needs the space.
	if w.lease.task != "" {
		if err = moveExclusive(parent, "pending", "baseline"); err != nil {
			return err
		}
	} else if w.history != nil {
		if err = w.publishCheckpoint(parent); err != nil {
			return err
		}
	} else if err = w.root.RemoveAll("pending"); err != nil {
		return err
	}
	if err = syncDirectory(w.root); err != nil {
		return err
	}
	w.finished = true
	w.poisoned = false
	if w.receive != nil {
		w.receive.Close()
		w.receive = nil
	}
	return nil
}

func (w *WorkspaceRun) close() error {
	if w == nil {
		return nil
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	var err error
	if w.catalog != nil {
		err = errors.Join(err, w.catalog.Close())
		w.catalog = nil
	}
	for _, f := range []*os.File{w.seed, w.receive, w.send, w.mounted} {
		if f != nil {
			err = errors.Join(err, f.Close())
		}
	}
	if w.root != nil {
		err = errors.Join(err, w.root.Close())
	}
	w.seed, w.receive, w.send, w.root, w.mounted = nil, nil, nil, nil, nil
	return err
}

func syncTree(root *os.Root, name string, budget int) error {
	remaining := budget
	var visit func(string) error
	visit = func(name string) error {
		remaining--
		if remaining < 0 {
			return ErrCapacity
		}
		info, err := root.Lstat(name)
		if err != nil {
			return err
		}
		if !info.IsDir() {
			if !info.Mode().IsRegular() {
				return ErrUnsafe
			}
			return nil
		}
		f, err := root.OpenFile(name, os.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW, 0)
		if err != nil {
			return err
		}
		defer f.Close()
		names, err := f.Readdirnames(remaining + 1)
		if err != nil && err != io.EOF {
			return err
		}
		if len(names) > remaining {
			return ErrCapacity
		}
		for _, child := range names {
			if err = visit(name + "/" + child); err != nil {
				return err
			}
		}
		return f.Sync()
	}
	return visit(name)
}

const workspaceWord = "/.sepia-workspace-v1"

// Executed only by the sealed PID-1 init before worker creation. The transfer
// socket and seed are never delegated to the worker. The prepared runtime
// supplies the dedicated /project mountpoint, without hiding host input paths.
func prepareWorkspace(words []string, first, count int) ([]string, *os.File, int, error) {
	if len(words) < 5 {
		return nil, nil, 0, ErrUnsafe
	}
	values := make([]int64, 4)
	for i := range values {
		value, err := strconv.ParseInt(words[i+1], 10, 64)
		if err != nil || strconv.FormatInt(value, 10) != words[i+1] {
			return nil, nil, 0, ErrUnsafe
		}
		values[i] = value
	}
	index, limits := int(values[0]), sandbox.Limits{Bytes: values[1], Entries: int(values[2]), Depth: int(values[3])}
	if index < 0 || index >= count || limits.Bytes <= 0 || limits.Bytes > 1<<30 || limits.Entries <= 0 || limits.Entries > 65536 || limits.Depth <= 0 || limits.Depth > 64 {
		return nil, nil, 0, ErrUnsafe
	}
	channel := os.NewFile(uintptr(first), "workspace-transfer")
	defer channel.Close()
	seed := os.NewFile(uintptr(first+1+index), "workspace-seed")
	defer seed.Close()
	options := fmt.Sprintf("mode=0700,size=%d,nr_inodes=%d", limits.Bytes, limits.Entries)
	if err := syscall.Mount("sepia-workspace", runtimeMount+"/project", "tmpfs", syscall.MS_NOSUID|syscall.MS_NODEV, options); err != nil {
		return nil, nil, 0, err
	}
	view, err := sandbox.Capture(fdPath(seed), runtimeMount+"/project", limits)
	if err != nil {
		return nil, nil, 0, err
	}
	defer view.Close()
	mounted, err := view.Directory()
	if err != nil {
		return nil, nil, 0, err
	}
	rest := words[5:]
	wantCatalog := len(rest) > 0 && rest[0] == workspaceCatalogWord
	if wantCatalog {
		rest = rest[1:]
	}
	if err = sendWorkspace(channel, mounted, view, wantCatalog); err != nil {
		mounted.Close()
		return nil, nil, 0, err
	}
	return rest, mounted, index, nil
}

// Keep the staged descriptor pinned across the exchange. For an opted-in
// checkpoint, verify the seed at the last pre-exchange boundary and remember
// the staged image for the post-exchange check before writing the receipt.
func (w *WorkspaceRun) exchangeGeneration(parent, target *os.File) error {
	if w.history != nil {
		held, e := target.Stat()
		named, err := w.root.Lstat("pending")
		if e != nil || err != nil || !os.SameFile(held, named) {
			return ErrStale
		}
		_, w.history.staged, err = checkpointGeneration(context.Background(), parent, "pending", w.limits)
		if err != nil {
			return err
		}
		if err := verifyGeneration(context.Background(), parent, "current", w.limits, w.history.seed); err != nil {
			return err
		}
	}
	return swapWorkspace(parent)
}

func swapWorkspace(parent *os.File) error {
	old, _ := syscall.BytePtrFromString("current")
	next, _ := syscall.BytePtrFromString("pending")
	_, _, errno := syscall.Syscall6(316, parent.Fd(), uintptr(rawunsafe.Pointer(old)), parent.Fd(), uintptr(rawunsafe.Pointer(next)), 2, 0) // renameat2 RENAME_EXCHANGE
	if errno != 0 {
		return errno
	}
	return nil
}
