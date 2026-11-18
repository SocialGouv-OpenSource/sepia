package main

// What a start and `self gc` remove under the data root: the extraction folders of starts
// that died, and the stores of other payloads. Both are made by this program, under names it
// chooses, in the folder it owns: nothing else is looked at, and a name that does not have
// the shape this program writes is left where it is.

import (
	"os"
	"path/filepath"
	"regexp"
	"time"
)

// staleIncoming is how old an extraction folder is before a start gives up on it. A start
// makes one in seconds; another start may be in the middle of its own as this one begins.
const staleIncoming = time.Hour

var (
	// An extraction in progress: `<id's first 12>`, the process that made it, and a salt.
	incomingName = regexp.MustCompile(`^\.incoming-[0-9a-f]{12}-[0-9]+-[0-9a-f]{12}$`)
	// A store: the sha256 of the manifest that names it.
	storeName = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

// cleanCut removes the extraction folders a dead start left. Nothing reads them, and each
// holds a payload's worth of bytes.
func cleanCut(stores string) {
	entries, err := os.ReadDir(stores)
	if err != nil {
		return
	}
	for _, item := range entries {
		name := item.Name()
		if !incomingName.MatchString(name) {
			continue
		}
		info, err := item.Info()
		if err != nil || time.Since(info.ModTime()) < staleIncoming {
			continue
		}
		removeUnder(stores, name)
	}
}

// gc removes every store under the data root and the extraction folders of dead starts, and
// answers what it removed. The store this binary names goes too: the next start extracts it
// again, and that is the way out of a store that does not hold.
func gc(data string) ([]string, error) {
	stores := storesDir(data)
	entries, err := os.ReadDir(stores)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var removed []string
	for _, item := range entries {
		name := item.Name()
		if !incomingName.MatchString(name) && !storeName.MatchString(name) {
			continue
		}
		removeUnder(stores, name)
		removed = append(removed, filepath.Join(stores, name))
	}
	return removed, nil
}

// removeUnder removes one entry of `stores`, which is the folder it is in and no other: the
// guard is the parent, and the name's shape, not a path built from what was read.
func removeUnder(stores, name string) {
	if !incomingName.MatchString(name) && !storeName.MatchString(name) {
		return
	}
	full := filepath.Join(stores, name)
	if filepath.Dir(full) != filepath.Clean(stores) {
		return
	}
	openForRemoval(full)
	os.RemoveAll(full)
}
