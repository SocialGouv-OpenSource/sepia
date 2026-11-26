package main

// What a start and `self gc` remove under the data root: the extraction folders of starts
// that died, and the stores of other payloads. Both are made by this program, under names it
// chooses, in the folder it owns: nothing else is looked at, and a name that does not have
// the shape this program writes is left where it is. Removal goes through the folder of stores
// as it was opened (os.Root): nothing it removes is reached outside that folder. A store is
// removed through its own folder, the one its lock is taken on (hold.go).

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"syscall"
	"time"

	"sepia/carrier/instance"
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
		full := filepath.Join(stores.Name(), name)
		if removed, why := removeFolder(stores, name, full); !removed && why != "" {
			fmt.Fprintf(os.Stderr, "sepia: the cut extraction %s cannot be removed: %s\n", full, why)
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
	sort.Strings(names)
	// The extractions first, then the stores they may have become meanwhile.
	for _, shape := range []*regexp.Regexp{incomingName, storeName} {
		for _, name := range names {
			if !shape.MatchString(name) {
				continue
			}
			full := filepath.Join(stores.Name(), name)
			removed, why := removeFolder(stores, name, full)
			if removed {
				done.removed = append(done.removed, full)
			}
			if why != "" {
				done.kept = append(done.kept, notRemoved{full, why})
			}
		}
	}
	return done, nil
}

// removeFolder removes a store or an extraction folder, whose name its caller held to a shape
// this program writes, under the exclusive lock of its folder and through the folder that is
// locked: one whose lock another process holds — a pi runs from the store, a start fills the
// extraction — is in use, and kept. What stands under such a name and is no folder is nothing a
// start runs from or fills, since a start refuses it, and it goes. It answers whether the entry
// was removed, and what was left and why.
func removeFolder(stores *os.Root, name, full string) (bool, string) {
	fd, err := openFolder(stores, name)
	switch {
	case errors.Is(err, syscall.ENOENT):
		return false, ""
	case errors.Is(err, syscall.ENOTDIR):
		// Remove takes a link, a file or an empty folder, never what a folder holds.
		if err := stores.Remove(name); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return false, err.Error()
		}
		return true, ""
	case err != nil:
		return false, "it cannot be locked: " + wayOut(full, err)
	}
	defer syscall.Close(fd)
	if err := instance.Flock(fd, syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		if err != syscall.EWOULDBLOCK {
			return false, "it cannot be locked: " + wayOut(full, err)
		}
		if incomingName.MatchString(name) {
			return false, "in use: a start extracts a store there"
		}
		return false, "in use: a pi runs from it"
	}
	whileLocked(full)
	if err := removeLocked(stores, name, fd); err != nil {
		return false, err.Error()
	}
	return true, ""
}

// whileLocked is called once `self gc` holds the lock of a folder, before it removes anything:
// a test puts another folder under the store's name there.
var whileLocked = func(store string) {}

// removeLocked removes the folder a descriptor holds locked: what it holds, through the folder
// opened again and held to be the one locked, then its name, which goes with an empty folder
// alone. It answers an error unless the folder locked is gone.
func removeLocked(stores *os.Root, name string, fd int) error {
	tree, err := stores.OpenRoot(name)
	if err != nil {
		return err
	}
	defer tree.Close()
	opened, err := tree.Stat(".")
	if err != nil {
		return err
	}
	if !isHeld(opened, fd) {
		return errors.New("what stands under its name is no longer the folder that was locked, and is left")
	}
	openTreeForRemoval(tree, ".")
	entries, err := readNames(tree)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if err := tree.RemoveAll(entry); err != nil {
			return err
		}
	}
	err = stores.Remove(name)
	if gone(fd) {
		return nil
	}
	if err == nil {
		err = errors.New("it is still there")
	}
	return err
}

// openTreeForRemoval gives back the right to write on every folder of a tree a store closed,
// within the folder it is opened through.
func openTreeForRemoval(root *os.Root, name string) {
	fs.WalkDir(root.FS(), name, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.IsDir() {
			root.Chmod(p, 0o700)
		}
		return nil
	})
}
