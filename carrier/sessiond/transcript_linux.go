//go:build linux

// Package sessiond holds private session resources for a trusted lifecycle owner.
package sessiond

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"syscall"

	"sepia/carrier/instance"
)

var ErrUnsafe = errors.New("unsafe session vault")
var ErrBusy = errors.New("session already owned")
var ErrRecovery = errors.New("session lifecycle requires reconciliation")
var ErrClosed = errors.New("session lease closed")

const GuestDirectory = "/session"
const GuestTranscript = "/session/current.jsonl"
const pathOnly = 0x200000 // Linux O_PATH: inspect before opening a possible device or FIFO.

// TranscriptLease owns a cooperative controller lock, never handed to a worker.
// The caller must keep the private vault and its ancestors stable and inaccessible
// to workers, and stop/reap the previous worker before closing/reacquiring a lease.
// Neither flock nor Close revokes an already exported directory descriptor/mount.
// This is not a process supervisor, generation fence or command journal.
type TranscriptLease struct {
	mu        sync.Mutex
	data      *os.File
	lock      *os.File
	control   *os.Root
	running   bool
	provision *ProvisionLimits
	task      string
	workspace *WorkspaceRun
}

// OpenTranscript opens one controller-chosen identity (not a transcript header).
// The vault must already exist, be absolute, owned by this uid and exactly 0700.
// Existing unsafe entries are refused, never repaired or removed.
func OpenTranscript(vault, id string) (_ *TranscriptLease, result error) {
	if !filepath.IsAbs(vault) || filepath.Clean(vault) != vault || !validID(id) {
		return nil, ErrUnsafe
	}
	before, err := os.Lstat(vault)
	if err != nil || !private(before, true) {
		return nil, unsafe(err)
	}
	root, err := os.OpenRoot(vault)
	if err != nil {
		return nil, unsafe(err)
	}
	defer root.Close()
	after, err := root.Stat(".")
	if err != nil || !private(after, true) || !os.SameFile(before, after) {
		return nil, unsafe(err)
	}
	session, err := directory(root, id)
	if err != nil {
		return nil, err
	}
	defer session.Close()
	control, err := directory(session, "control")
	if err != nil {
		return nil, err
	}
	keepControl := false
	defer func() {
		if !keepControl {
			control.Close()
		}
	}()
	lock, err := lockFile(control)
	if err != nil {
		return nil, err
	}
	defer func() {
		if result != nil {
			lock.Close()
		}
	}()
	if _, e := control.Lstat("active"); e == nil {
		return nil, ErrRecovery
	} else if !errors.Is(e, os.ErrNotExist) {
		return nil, unsafe(e)
	}
	dataRoot, err := directory(session, "data")
	if err != nil {
		return nil, err
	}
	defer dataRoot.Close()
	controlInfo, err := control.Stat(".")
	if err != nil {
		return nil, unsafe(err)
	}
	data, err := dataRoot.OpenFile(".", os.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, unsafe(err)
	}
	info, err := data.Stat()
	if err != nil || !private(info, true) || os.SameFile(controlInfo, info) {
		data.Close()
		return nil, unsafe(err)
	}
	keepControl = true
	return &TranscriptLease{data: data, lock: lock, control: control}, nil
}

func validID(id string) bool {
	if len(id) < 16 || len(id) > 64 {
		return false
	}
	for _, c := range []byte(id) {
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-') {
			return false
		}
	}
	return true
}

func unsafe(err error) error { return errors.Join(ErrUnsafe, err) }
func private(info os.FileInfo, dir bool) bool {
	if info == nil {
		return false
	}
	expected := os.FileMode(0600)
	if dir {
		expected = os.ModeDir | 0700
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	return ok && stat.Uid == uint32(os.Getuid()) && info.Mode() == expected && (dir || stat.Nlink == 1)
}

func directory(parent *os.Root, name string) (*os.Root, error) {
	child, _, err := directoryWithCreation(parent, name)
	return child, err
}

func directoryWithCreation(parent *os.Root, name string) (*os.Root, bool, error) {
	err := parent.Mkdir(name, 0700)
	created := err == nil
	if err == nil {
		// Only entries this call created may be normalized. O_PATH works even if
		// umask removed every owner bit; chmod addresses that held inode, not a path.
		held, e := parent.OpenFile(name, pathOnly|syscall.O_NOFOLLOW|syscall.O_DIRECTORY, 0)
		if e != nil {
			return nil, created, unsafe(e)
		}
		e = os.Chmod(fmt.Sprintf("/proc/self/fd/%d", held.Fd()), 0700)
		held.Close()
		if e != nil {
			return nil, created, unsafe(e)
		}
	}
	if err != nil && !errors.Is(err, os.ErrExist) {
		return nil, created, unsafe(err)
	}
	before, err := parent.Lstat(name)
	if err != nil || !private(before, true) {
		return nil, created, unsafe(err)
	}
	child, err := parent.OpenRoot(name)
	if err != nil {
		return nil, created, unsafe(err)
	}
	after, err := child.Stat(".")
	if err != nil || !private(after, true) || !os.SameFile(before, after) {
		child.Close()
		return nil, created, unsafe(err)
	}
	// Sync even an existing entry: another cooperative opener may have created it.
	if err := syncDirectory(parent); err != nil {
		child.Close()
		return nil, created, unsafe(err)
	}
	return child, created, nil
}
func syncDirectory(root *os.Root) error {
	f, err := root.Open(".")
	if err != nil {
		return err
	}
	defer f.Close()
	return f.Sync()
}

func lockFile(control *os.Root) (*os.File, error) {
	f, err := control.OpenFile("owner.lock", os.O_RDWR|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0600)
	if err == nil {
		if e := f.Chmod(0600); e != nil {
			f.Close()
			return nil, unsafe(e)
		}
	}
	if errors.Is(err, os.ErrExist) {
		held, e := control.OpenFile("owner.lock", pathOnly|syscall.O_NOFOLLOW, 0)
		if e != nil {
			return nil, unsafe(e)
		}
		defer held.Close()
		info, e := held.Stat()
		if e != nil || !private(info, false) {
			return nil, unsafe(e)
		}
		f, err = os.OpenFile(fmt.Sprintf("/proc/self/fd/%d", held.Fd()), os.O_RDWR|syscall.O_NONBLOCK, 0)
		if err == nil {
			opened, e := f.Stat()
			if e != nil || !os.SameFile(info, opened) {
				f.Close()
				return nil, unsafe(e)
			}
		}
	}
	if err != nil {
		return nil, unsafe(err)
	}
	fail := func(err error) (*os.File, error) { f.Close(); return nil, err }
	info, err := f.Stat()
	if err != nil || !private(info, false) {
		return fail(unsafe(err))
	}
	if err := instance.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		if errors.Is(err, syscall.EWOULDBLOCK) {
			return fail(ErrBusy)
		}
		return fail(unsafe(err))
	}
	named, err := control.Lstat("owner.lock")
	if err != nil || !private(named, false) || !os.SameFile(info, named) {
		return fail(unsafe(err))
	}
	if err := f.Sync(); err != nil {
		return fail(unsafe(err))
	}
	if err := syncDirectory(control); err != nil {
		return fail(unsafe(err))
	}
	return f, nil
}

// Data returns an independently opened descriptor for the held data directory.
// Only this descriptor may be mounted for the worker (at GuestDirectory). Caller
// closes its copy after launch; the control directory/lock must never be mounted.
func (l *TranscriptLease) Data() (*os.File, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.data == nil {
		return nil, ErrClosed
	}
	return os.Open(fmt.Sprintf("/proc/self/fd/%d", l.data.Fd()))
}

// Close releases ownership after the caller has stopped and reaped every worker.
func (l *TranscriptLease) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.closeLocked()
}

func (l *TranscriptLease) closeLocked() error {
	if l.data == nil {
		return nil
	}
	if l.running {
		return ErrBusy
	}
	err := errors.Join(l.workspace.close(), l.data.Close(), l.lock.Close(), l.control.Close())
	l.data, l.lock = nil, nil
	return err
}
