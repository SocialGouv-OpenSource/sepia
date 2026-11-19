package main

// The folder of stores, and the lock that says a store is in use.
//
// The carrier makes `<data root>/store` as a folder and removes what it holds: a start and
// `self gc` refuse one that is a symbolic link, which would lead those removals into another
// folder. The data root itself may be a link: it is where the user keeps their data
// (`~/.local/share` moved to another disk), and it is followed.
//
// The lock of a store is a lock (flock) on the folder of the store itself, opened through the
// folder of stores and never through a link: what is renamed or put beside a store leaves it
// held, and what stands under its name is either the folder that is locked or no store at all.
// A start takes the lock shared before it verifies the store — a start that extracts the store
// takes it on the folder of the extraction as soon as it makes it, which the rename into place
// keeps — and keeps it across the exec in the program the carrier becomes, the lead pi. node starts its own children without it: the
// lines pi runs and a subagent hold no lock of their own, and the store stays held as long as
// the lead runs. `self gc` takes the lock of each store exclusively without waiting, keeps a
// store whose lock is held, and removes the one it locked through that very folder: pi loads
// code from its store after its start (a new session, a reload, a subagent), and a store
// removed under it would have that load fail and the session go on without this package.

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"syscall"
	"time"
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

// openFolder opens the folder of a store, or of an extraction, to lock it, through the folder
// of stores: a link, a file or a pipe under its name is refused as no folder (ENOTDIR), and
// nothing waits.
func openFolder(stores *os.Root, name string) (int, error) {
	folder, err := stores.Open(".")
	if err != nil {
		return -1, err
	}
	defer folder.Close()
	return syscall.Openat(int(folder.Fd()), name, syscall.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0)
}

// isHeld says whether an entry looked at is the folder a descriptor holds.
func isHeld(info fs.FileInfo, fd int) bool {
	var held syscall.Stat_t
	if syscall.Fstat(fd, &held) != nil {
		return false
	}
	named := info.Sys().(*syscall.Stat_t)
	return held.Dev == named.Dev && held.Ino == named.Ino
}

// stillNamed says whether the name of a store still leads to the folder a descriptor holds:
// `self gc` removes the folder it locked, and a lock on a folder no name leads to any more is
// a lock nobody else takes.
func stillNamed(stores *os.Root, id string, fd int) bool {
	info, err := stores.Lstat(id)
	return err == nil && isHeld(info, fd)
}

// gone says whether the folder a descriptor holds has no name left.
func gone(fd int) bool {
	var held syscall.Stat_t
	return syscall.Fstat(fd, &held) == nil && held.Nlink == 0
}

func flock(fd, how int) error {
	for {
		err := syscall.Flock(fd, how)
		if err != syscall.EINTR {
			return err
		}
	}
}

// timesTheStoreIsLocked bounds how often a start looks for its store again because the folder
// it locked was removed or replaced meanwhile: once per removal by `self gc`.
const timesTheStoreIsLocked = 100

// lockWaits bounds how long a start waits for the lock of its store while another process
// holds it exclusively: `self gc` holds it while it removes the store, which takes seconds.
// lockPolls is how often the start asks again.
var lockWaits = time.Minute

const lockPolls = 50 * time.Millisecond

// holdStore takes the shared lock of the store, and extracts the store first when it is not
// there. It answers once the lock is held on the folder the name of the store leads to. `starts`
// is what the start starts, as a refusal names what is not started.
func holdStore(m *Manifest, raw []byte, payload func() (io.Reader, error), data string, stores *os.Root, starts string) (*storeHold, error) {
	store := storeDir(data, m.id)
	for range timesTheStoreIsLocked {
		fd, err := openFolder(stores, m.id)
		switch {
		case errors.Is(err, syscall.ENOENT):
			extracted, err := extractStore(m, raw, payload, stores)
			if err != nil {
				return nil, err
			}
			if extracted == nil {
				continue
			}
			fd = extracted.fd
		case errors.Is(err, syscall.ENOTDIR):
			// A link, a file or a pipe under the name of the store, unless it changed since.
			if info, look := stores.Lstat(m.id); look == nil && !info.IsDir() {
				return nil, refusal(store, []problem{{store, "the store is a " + kindOf(info.Mode()) + ", not a folder"}}, starts)
			}
			continue
		case err != nil:
			// A folder of stores that cannot be looked into is a data root that cannot be used.
			if _, look := stores.Lstat(m.id); look != nil && !errors.Is(look, fs.ErrNotExist) {
				return nil, unusable(data, look)
			}
			return nil, failed(78, "the store "+store+" cannot be opened to be locked: "+wayOut(store, err))
		}
		if err := lockShared(fd, store, starts); err != nil {
			syscall.Close(fd)
			return nil, err
		}
		// The folder an extraction locked comes here held, and goes through the same look.
		if stillNamed(stores, m.id, fd) {
			return &storeHold{fd}, nil
		}
		syscall.Close(fd)
	}
	return nil, failed(75, fmt.Sprintf("the store %s was removed or replaced %d times while it was being locked; %s is not started", store, timesTheStoreIsLocked, starts))
}

// extractStore extracts the store, which is not there, and answers it held. It answers no
// hold when another start put the same store there first, whole: that one is locked as any.
func extractStore(m *Manifest, raw []byte, payload func() (io.Reader, error), stores *os.Root) (*storeHold, error) {
	archive, err := payload()
	if err != nil {
		return nil, failed(70, "the embedded payload cannot be opened: "+err.Error())
	}
	held, err := extract(m, raw, archive, stores)
	switch {
	case errors.Is(err, errLostRace):
		return nil, nil
	case err != nil:
		return nil, failed(74, "the store could not be extracted: "+err.Error())
	}
	return held, nil
}

// lockShared takes the shared lock of the folder of a store. While another process holds it
// exclusively, the start says that it waits, and waits `lockWaits` at most.
func lockShared(fd int, store string, starts string) error {
	err := flock(fd, syscall.LOCK_SH|syscall.LOCK_NB)
	if err == syscall.EWOULDBLOCK {
		waiting(store)
		for deadline := time.Now().Add(lockWaits); err == syscall.EWOULDBLOCK && time.Now().Before(deadline); {
			time.Sleep(lockPolls)
			err = flock(fd, syscall.LOCK_SH|syscall.LOCK_NB)
		}
		if err == syscall.EWOULDBLOCK {
			return failed(75, fmt.Sprintf("the store %s stayed locked for %s: another process holds it locked exclusively. `pi-claw self gc` holds that lock only while it removes the store, and `lslocks` names the process that holds it; %s is not started", store, lockWaits, starts))
		}
	}
	if err != nil {
		return failed(78, "the store "+store+" cannot be locked: "+wayOut(store, err))
	}
	return nil
}

// waiting says that a start waits for the lock of its store.
var waiting = func(store string) {
	fmt.Fprintf(os.Stderr, "pi-claw: another process holds %s locked (`pi-claw self gc` does while it removes it): waiting for it, %s at most\n", store, lockWaits)
}

// wayOut says why the folder of a store cannot be locked, and how to get past it.
func wayOut(store string, err error) string {
	if errors.Is(err, syscall.EACCES) || errors.Is(err, syscall.EPERM) {
		return fmt.Sprintf("%v. `chmod u+rx %s` gives the folder back the rights its lock takes, and `pi-claw self gc` then removes it", err, store)
	}
	return fmt.Sprintf("%v. XDG_DATA_HOME can name a data root elsewhere", err)
}

// keepAcrossExec lets the descriptor of the lock go on into the program the carrier becomes.
func (h *storeHold) keepAcrossExec() error {
	if _, _, errno := syscall.Syscall(syscall.SYS_FCNTL, uintptr(h.fd), syscall.F_SETFD, 0); errno != 0 {
		return fmt.Errorf("the lock of the store cannot be handed to pi: %w", errno)
	}
	return nil
}

func (h *storeHold) release() { syscall.Close(h.fd) }
