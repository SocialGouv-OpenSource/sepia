package main

// What a start and `self gc` remove under the data root: the extraction folders of starts
// that died, and the stores of other payloads. Both are made by this program, under names it
// chooses, in the folder it owns: nothing else is looked at, and a name that does not have
// the shape this program writes is left where it is. Removal goes through the folder of stores
// as it was opened (os.Root): nothing it removes is reached outside that folder.

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"syscall"
	"time"
)

// staleIncoming is how long an extraction folder is left unchanged before a start gives up on
// it. A start makes one in seconds; another start may be in the middle of its own as this one
// begins.
const staleIncoming = time.Hour

var (
	// An extraction in progress: `<id's first 12>`, the process that made it, and a salt.
	incomingName = regexp.MustCompile(`^\.incoming-[0-9a-f]{12}-[0-9]+-[0-9a-f]{12}$`)
	// A store: the sha256 of the manifest that names it.
	storeName = regexp.MustCompile(`^[0-9a-f]{64}$`)
	// The lock of a store, beside it.
	lockFileName = regexp.MustCompile(`^[0-9a-f]{64}\.lock$`)
)

// changedAt is when the status of an entry last changed: what an extraction does to its
// folder — the entries it makes, the modes and the times it gives — moves it to the present,
// and no call of this program sets it. The time of modification is the manifest's from the
// moment an extraction has filled its folder, an hour old or more whatever the age of the
// extraction.
func changedAt(info fs.FileInfo) time.Time {
	status := info.Sys().(*syscall.Stat_t)
	return time.Unix(status.Ctim.Sec, status.Ctim.Nsec)
}

// cleanCut removes the extraction folders a dead start left: the ones nothing has changed for
// an hour at `now`. Nothing reads them, and each holds a payload's worth of bytes. One that
// cannot be removed is said, and the start goes on.
func cleanCut(stores *os.Root, now time.Time) {
	entries, err := readNames(stores)
	if err != nil {
		return
	}
	for _, name := range entries {
		if !incomingName.MatchString(name) {
			continue
		}
		info, err := stores.Lstat(name)
		if err != nil || now.Sub(changedAt(info)) < staleIncoming {
			continue
		}
		if err := removeUnder(stores, name); err != nil {
			fmt.Fprintf(os.Stderr, "pi-claw: the cut extraction %s cannot be removed: %v\n", filepath.Join(stores.Name(), name), err)
		}
	}
}

// readNames lists the folder of stores.
func readNames(stores *os.Root) ([]string, error) {
	folder, err := stores.Open(".")
	if err != nil {
		return nil, err
	}
	defer folder.Close()
	return folder.Readdirnames(-1)
}

// notRemoved is an entry `self gc` left, and why.
type notRemoved struct {
	path string
	why  string
}

// collected is what `self gc` did: what is gone, and what is still there.
type collected struct {
	removed []string
	kept    []notRemoved
}

// gc removes every store under the data root and the extraction folders of dead starts, and
// answers what it removed and what it did not. The store this binary names goes too: the next
// start extracts it again, and that is the way out of a store that does not hold. A store a pi
// runs from is kept, as is anything the removal of which fails: each is named with the reason.
func gc(data string) (collected, error) {
	var done collected
	stores, err := openStores(data, false)
	if err != nil || stores == nil {
		return done, err
	}
	defer stores.Close()
	names, err := readNames(stores)
	if err != nil {
		return done, err
	}
	stored := make(map[string]bool)
	for _, name := range names {
		switch {
		case storeName.MatchString(name):
			stored[name] = true
		case lockFileName.MatchString(name):
			// A lock whose store is not there goes too.
			if id := strings.TrimSuffix(name, ".lock"); !stored[id] {
				stored[id] = false
			}
		}
	}
	for _, name := range names {
		if !incomingName.MatchString(name) {
			continue
		}
		full := filepath.Join(stores.Name(), name)
		if err := removeUnder(stores, name); err != nil {
			done.kept = append(done.kept, notRemoved{full, err.Error()})
			continue
		}
		done.removed = append(done.removed, full)
	}
	ids := make([]string, 0, len(stored))
	for id := range stored {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		full := filepath.Join(stores.Name(), id)
		gone, why := removeStore(stores, id, stored[id])
		if gone {
			done.removed = append(done.removed, full)
		}
		if why != "" {
			done.kept = append(done.kept, notRemoved{full, why})
		}
	}
	return done, nil
}

// removeStore removes one store under the exclusive lock of it, then its lock file: a store
// whose lock another process holds is in use, and kept. A lock file whose store is not there
// goes the same way. It answers whether a store was removed, and what was left and why.
func removeStore(stores *os.Root, id string, there bool) (bool, string) {
	name := lockName(stores.Name(), id)
	fd, err := openLock(name)
	if err != nil {
		return false, "its lock cannot be taken: " + err.Error()
	}
	defer syscall.Close(fd)
	if err := flock(fd, syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		if err == syscall.EWOULDBLOCK {
			return false, "in use: a pi runs from it"
		}
		return false, "its lock cannot be taken: " + err.Error()
	}
	if there {
		if err := removeUnder(stores, id); err != nil {
			return false, err.Error()
		}
	}
	// Taken away while it is held: a start that waits on it takes the lock of the file the
	// name leads to next, and finds no store.
	if stillNamed(fd, name) {
		if err := stores.Remove(id + ".lock"); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return there, "its lock file " + name + " cannot be removed: " + err.Error()
		}
	}
	return there, ""
}

// removeUnder removes one entry of the folder of stores, whose name has a shape this program
// writes: the guard is the folder it is opened as, and the name's shape, not a path built from
// what was read. It answers an error unless the entry is gone.
func removeUnder(stores *os.Root, name string) error {
	if !incomingName.MatchString(name) && !storeName.MatchString(name) {
		return fmt.Errorf("%q is no name this program writes", name)
	}
	openTreeForRemoval(stores, name)
	err := stores.RemoveAll(name)
	if _, left := stores.Lstat(name); !errors.Is(left, fs.ErrNotExist) {
		if err == nil {
			err = errors.New("it is still there")
		}
		return err
	}
	return nil
}

// openTreeForRemoval gives back the right to write on every folder of a tree a store closed,
// within the folder of stores.
func openTreeForRemoval(stores *os.Root, name string) {
	fs.WalkDir(stores.FS(), name, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.IsDir() {
			stores.Chmod(p, 0o700)
		}
		return nil
	})
}
