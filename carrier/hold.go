package main

// The folder of stores, and the lock that says a store is in use.
//
// The carrier makes `<data root>/store` as a folder and removes what it holds: a start and
// `self gc` refuse one that is a symbolic link, which would lead those removals into another
// folder. The data root itself may be a link: it is where the user keeps their data
// (`~/.local/share` moved to another disk), and it is followed.
//
// A start holds a shared lock (flock) on `<data root>/store/<id>.lock`, beside the store and
// outside the tree its manifest seals, from before it looks at the store until pi ends: the
// descriptor is handed to pi across the exec, and to what pi starts. `self gc` takes the lock
// of each store exclusively without waiting, and keeps a store whose lock is held: pi loads
// code from its store after its start (a new session, a reload, a subagent), and a store
// removed under it would have that load fail and the session go on without this package.

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"
)

// exitError is a failure of a start, with the status the carrier ends with.
type exitError struct {
	code    int
	message string
}

func (e *exitError) Error() string { return e.message }

func failed(code int, message string) error { return &exitError{code, message} }

// unusable says that the data root cannot be used, and why: nothing of a store is wrong, and
// `self gc` is no remedy for it.
func unusable(data string, err error) error {
	return failed(78, fmt.Sprintf("the data root %s cannot be used: %v", data, err))
}

// openStores opens the folder of stores of a data root, making it (and the data root) first
// when `create` is set. A folder that is not there is no error when it is not to be made: it
// holds nothing, and the answer is nil.
func openStores(data string, create bool) (*os.Root, error) {
	stores := storesDir(data)
	if create {
		// A link at the place of the folder is followed here, and refused below.
		if err := os.MkdirAll(stores, 0o700); err != nil {
			return nil, unusable(data, err)
		}
	}
	info, err := os.Lstat(stores)
	if err != nil {
		if !create && errors.Is(err, fs.ErrNotExist) {
			return nil, nil
		}
		return nil, unusable(data, err)
	}
	if !info.IsDir() {
		return nil, failed(78, fmt.Sprintf("%s is a %s: the carrier keeps its stores in a folder it makes, and removes what that folder holds. Take it away, and the next start makes the folder", stores, nameOfKind(info.Mode())))
	}
	afterTheLook(stores)
	root, err := os.OpenRoot(stores)
	if err != nil {
		return nil, unusable(data, err)
	}
	// What was opened is the folder that was looked at, not a link put in its place since.
	opened, err := root.Stat(".")
	if err != nil {
		root.Close()
		return nil, unusable(data, err)
	}
	if !os.SameFile(opened, info) {
		root.Close()
		return nil, failed(78, fmt.Sprintf("%s changed while it was opened", stores))
	}
	return root, nil
}

// afterTheLook is called between the look at the folder of stores and its opening: a test
// puts a link in its place there.
var afterTheLook = func(stores string) {}

// nameOfKind names the kind of an entry as a sentence says it.
func nameOfKind(mode fs.FileMode) string {
	if mode&fs.ModeSymlink != 0 {
		return "symbolic link"
	}
	return kindOf(mode)
}

// storeHold is a lock on a store, held as long as its descriptor is open.
type storeHold struct{ fd int }

func lockName(stores, id string) string { return filepath.Join(stores, id+".lock") }

// openLock opens the lock file of a store, making it if it is not there: a regular file, never
// reached through a link, opened without waiting on a pipe put under its name.
func openLock(name string) (int, error) {
	fd, err := syscall.Open(name, syscall.O_RDONLY|syscall.O_CREAT|syscall.O_NOFOLLOW|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0o600)
	if err != nil {
		return -1, err
	}
	var held syscall.Stat_t
	if err := syscall.Fstat(fd, &held); err != nil {
		syscall.Close(fd)
		return -1, err
	}
	if held.Mode&syscall.S_IFMT != syscall.S_IFREG {
		syscall.Close(fd)
		return -1, fmt.Errorf("%s is no file", name)
	}
	return fd, nil
}

// stillNamed says whether the name still leads to the file the descriptor holds: `self gc`
// takes the lock file away with the store, and a lock taken on a file no name leads to any
// more is a lock nobody else takes.
func stillNamed(fd int, name string) bool {
	var held, named syscall.Stat_t
	if syscall.Fstat(fd, &held) != nil || syscall.Lstat(name, &named) != nil {
		return false
	}
	return held.Dev == named.Dev && held.Ino == named.Ino
}

func flock(fd, how int) error {
	for {
		err := syscall.Flock(fd, how)
		if err != syscall.EINTR {
			return err
		}
	}
}

// timesTheLockIsTaken bounds how often a start takes the lock of its store again because the
// lock file it held was taken away: once per removal by `self gc`.
const timesTheLockIsTaken = 100

// holdStore takes the shared lock of a store. While `self gc` removes the store, it waits, and
// says so: the store is then extracted again.
func holdStore(stores, id string) (*storeHold, error) {
	name := lockName(stores, id)
	for range timesTheLockIsTaken {
		fd, err := openLock(name)
		if err != nil {
			return nil, fmt.Errorf("the lock of the store cannot be taken: %w", err)
		}
		err = flock(fd, syscall.LOCK_SH|syscall.LOCK_NB)
		if err == syscall.EWOULDBLOCK {
			waiting(filepath.Join(stores, id))
			err = flock(fd, syscall.LOCK_SH)
		}
		if err != nil {
			syscall.Close(fd)
			return nil, fmt.Errorf("the lock of the store cannot be taken: %s: %w", name, err)
		}
		if stillNamed(fd, name) {
			return &storeHold{fd}, nil
		}
		syscall.Close(fd)
	}
	return nil, fmt.Errorf("the lock of the store cannot be taken: %s was taken away %d times while it was being taken", name, timesTheLockIsTaken)
}

// waiting says that a start waits for the removal of its store to end.
var waiting = func(store string) {
	fmt.Fprintf(os.Stderr, "pi-claw: waiting while %s is removed\n", store)
}

// keepAcrossExec lets the descriptor of the lock go on into the program the carrier becomes.
func (h *storeHold) keepAcrossExec() error {
	if _, _, errno := syscall.Syscall(syscall.SYS_FCNTL, uintptr(h.fd), syscall.F_SETFD, 0); errno != 0 {
		return fmt.Errorf("the lock of the store cannot be handed to pi: %w", errno)
	}
	return nil
}

func (h *storeHold) release() { syscall.Close(h.fd) }
