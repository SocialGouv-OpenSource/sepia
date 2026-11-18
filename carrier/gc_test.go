package main

// What a start and `self gc` remove under the data root, and what they leave: a name that is
// not the shape this program writes is another program's.

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func storeOf(t *testing.T, stores, name string) string {
	t.Helper()
	full := filepath.Join(stores, name)
	if err := os.Mkdir(full, 0o755); err != nil {
		t.Fatal(err)
	}
	return full
}

const (
	oldStore     = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	currentStore = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	oldIncoming  = ".incoming-cccccccccccc-1234-0123456789ab"
)

func TestACutExtractionIsGivenUpOnWhenItIsOld(t *testing.T) {
	stores := t.TempDir()
	old := storeOf(t, stores, oldIncoming)
	stamp := time.Now().Add(-2 * staleIncoming)
	if err := os.Chtimes(old, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	fresh := storeOf(t, stores, ".incoming-dddddddddddd-5678-0123456789ab")
	// A name another program may have written: not an extraction of this one.
	other := storeOf(t, stores, ".incoming-not-ours")

	cleanCut(stores)

	if _, err := os.Lstat(old); !os.IsNotExist(err) {
		t.Fatalf("an extraction of %s was left behind", old)
	}
	for _, kept := range []string{fresh, other} {
		if _, err := os.Lstat(kept); err != nil {
			t.Fatalf("%s was removed: %v", kept, err)
		}
	}
}

func TestGcRemovesEveryStore(t *testing.T) {
	data := t.TempDir()
	stores := storesDir(data)
	if err := os.MkdirAll(stores, 0o755); err != nil {
		t.Fatal(err)
	}
	storeOf(t, stores, oldStore)
	storeOf(t, stores, currentStore)
	storeOf(t, stores, oldIncoming)
	// 63 characters: no id, and not an extraction either.
	storeOf(t, stores, "ccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc")

	removed, err := gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(removed) != 3 {
		t.Fatalf("%d removed: %v", len(removed), removed)
	}
	for _, gone := range []string{oldStore, currentStore, oldIncoming} {
		if _, err := os.Lstat(filepath.Join(stores, gone)); !os.IsNotExist(err) {
			t.Fatalf("%s was not removed", gone)
		}
	}
	for _, kept := range []string{"ccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"} {
		if _, err := os.Lstat(filepath.Join(stores, kept)); err != nil {
			t.Fatalf("%s was removed: %v", kept, err)
		}
	}
}

func TestGcRemovesNothingOfAFolderItDoesNotOwn(t *testing.T) {
	data := t.TempDir()
	// No store folder at all: nothing to remove, and no folder made.
	if removed, err := gc(data); err != nil || len(removed) != 0 {
		t.Fatalf("gc on a data root with no store answered %v, %v", removed, err)
	}
}
