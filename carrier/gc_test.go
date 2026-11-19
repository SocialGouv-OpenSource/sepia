package main

// What a start and `self gc` remove under the data root, and what they leave: a name that is
// not the shape this program writes is another program's, a store a pi runs from is in use,
// and what could not be removed is said.

import (
	"archive/tar"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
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

// storesFolderOf makes the folder of stores of a data root of a test.
func storesFolderOf(t *testing.T, data string) string {
	t.Helper()
	stores := storesDir(data)
	if err := os.MkdirAll(stores, 0o755); err != nil {
		t.Fatal(err)
	}
	return stores
}

const (
	oldStore     = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	currentStore = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	oldIncoming  = ".incoming-cccccccccccc-1234-0123456789ab"
)

func there(t *testing.T, path string) bool {
	t.Helper()
	_, err := os.Lstat(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	return err == nil
}

func TestACutExtractionIsGivenUpOnWhenItIsOld(t *testing.T) {
	stores := t.TempDir()
	old := storeOf(t, stores, oldIncoming)
	// A name another program may have written: not an extraction of this one.
	other := storeOf(t, stores, ".incoming-not-ours")

	// Nothing changed either of them for two hours, at the time the start looks.
	cleanCut(rootOf(t, stores), time.Now().Add(2*staleIncoming))

	if there(t, old) {
		t.Fatalf("an extraction of %s was left behind", old)
	}
	if !there(t, other) {
		t.Fatalf("%s was removed", other)
	}
}

// An extraction gives its folder the time of modification of the manifest — in 2000 — before
// it renames it: that folder is no cut one.
func TestAFinishedExtractionStampedOldIsNotTakenForACutOne(t *testing.T) {
	stores := t.TempDir()
	finished := storeOf(t, stores, ".incoming-dddddddddddd-5678-0123456789ab")
	stamp := time.Unix(946684800, 0)
	if err := os.Chtimes(finished, stamp, stamp); err != nil {
		t.Fatal(err)
	}

	cleanCut(rootOf(t, stores), time.Now())

	if !there(t, finished) {
		t.Fatalf("an extraction finished a moment ago was removed for the time it was stamped with")
	}
}

func TestGcRemovesEveryStore(t *testing.T) {
	data := t.TempDir()
	stores := storesFolderOf(t, data)
	storeOf(t, stores, oldStore)
	storeOf(t, stores, currentStore)
	storeOf(t, stores, oldIncoming)
	// The lock of a store that is not there any more.
	orphan := strings.Repeat("e", 64) + ".lock"
	if err := os.WriteFile(filepath.Join(stores, orphan), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	// 63 characters: no id, and not an extraction either.
	notOurs := strings.Repeat("c", 63)
	storeOf(t, stores, notOurs)

	done, err := gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(done.removed) != 3 || len(done.kept) != 0 {
		t.Fatalf("%d removed: %v; kept %v", len(done.removed), done.removed, done.kept)
	}
	for _, gone := range []string{oldStore, currentStore, oldIncoming, oldStore + ".lock", currentStore + ".lock", orphan} {
		if there(t, filepath.Join(stores, gone)) {
			t.Fatalf("%s was not removed", gone)
		}
	}
	if !there(t, filepath.Join(stores, notOurs)) {
		t.Fatalf("%s was removed", notOurs)
	}
}

func TestGcRemovesNothingOfAFolderItDoesNotOwn(t *testing.T) {
	data := t.TempDir()
	// No store folder at all: nothing to remove, and no folder made.
	if done, err := gc(data); err != nil || len(done.removed) != 0 || len(done.kept) != 0 {
		t.Fatalf("gc on a data root with no store answered %v, %v", done, err)
	}
	if there(t, storesDir(data)) {
		t.Fatal("gc made the folder of stores")
	}
}

// A removal that fails is no removal: what is still there is named with the reason, and the
// command ends with a status that says so.
func TestGcSaysWhatItCouldNotRemove(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("the rights of a folder do not hold for root")
	}
	home := t.TempDir()
	t.Setenv("XDG_DATA_HOME", home)
	data := filepath.Join(home, "pi-claw")
	stores := storesFolderOf(t, data)
	store := storeOf(t, stores, oldStore)
	if err := os.WriteFile(filepath.Join(store, "file"), []byte("x"), 0o444); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(stores, oldStore+".lock"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	// A folder of stores nothing may be removed from.
	if err := os.Chmod(stores, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(stores, 0o755) })

	done, err := gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(done.removed) != 0 {
		t.Fatalf("gc says it removed %v, and %v is still there: %v", done.removed, store, there(t, store))
	}
	if len(done.kept) != 1 || done.kept[0].path != store || !strings.Contains(done.kept[0].why, "permission denied") {
		t.Fatalf("what was not removed is said as %v", done.kept)
	}
	if status := self([]string{"gc"}); status != 1 {
		t.Fatalf("`self gc` ended with %d where a store was not removed", status)
	}
}

func TestGcKeepsAStoreAPiRunsFrom(t *testing.T) {
	data := t.TempDir()
	stores := storesFolderOf(t, data)
	store := storeOf(t, stores, currentStore)

	hold, err := holdStore(stores, currentStore)
	if err != nil {
		t.Fatal(err)
	}
	done, err := gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if !there(t, store) || len(done.removed) != 0 {
		t.Fatalf("a store in use was removed: %v", done.removed)
	}
	if len(done.kept) != 1 || done.kept[0].path != store || !strings.Contains(done.kept[0].why, "in use") {
		t.Fatalf("the store in use is said as %v", done.kept)
	}

	hold.release()
	done, err = gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if there(t, store) || there(t, lockName(stores, currentStore)) || len(done.removed) != 1 {
		t.Fatalf("the store no pi runs from is still there: %v, %v", done.removed, done.kept)
	}
}

// sleeperStore is the manifest and the archive of a store whose `node` is a script that
// sleeps: what a start execs is then a program that runs on, as pi does.
func sleeperStore(t *testing.T) (*Manifest, []byte, []byte) {
	t.Helper()
	body := "#!/bin/sh\nexec /bin/sleep 60\n"
	raw, err := json.Marshal(map[string]any{"format": 1, "mtime": 946684800, "pieceSize": testPieceSize, "carries": map[string]string{"pi": "1.5.2"}, "entries": []Entry{
		{Path: "node", Kind: kindFile, Mode: "0555", Size: int64(len(body)), Pieces: pieces(body)},
	}})
	if err != nil {
		t.Fatal(err)
	}
	m, err := parseManifest(raw)
	if err != nil {
		t.Fatal(err)
	}
	return m, raw, archiveOf([]member{{name: "node", flag: tar.TypeReg, body: body}})
}

// The helper process of TestTheLockOfAStoreGoesOnWithPi: a start, from the look at the store
// to the exec of its node.
func TestHelperProcessThatStartsFromAStore(t *testing.T) {
	data := os.Getenv("CARRIER_HELPER_DATA")
	if data == "" {
		t.Skip("the helper process of TestTheLockOfAStoreGoesOnWithPi")
	}
	m, raw, archive := sleeperStore(t)
	store, hold, err := prepare(m, raw, archiveOpener(archive), data, time.Now())
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(3)
	}
	err = run(Selection{Mode: "embedded"}, data, store, m, hold)
	fmt.Fprintln(os.Stderr, err)
	os.Exit(3)
}

// The lock a start takes is handed to the program it becomes: `self gc` keeps the store as
// long as that program runs, and removes it once it has ended.
func TestTheLockOfAStoreGoesOnWithPi(t *testing.T) {
	data := filepath.Join(t.TempDir(), "pi-claw")
	t.Cleanup(func() { writableAgain(data) })
	m, _, _ := sleeperStore(t)
	store := storeDir(data, m.id)

	helper := exec.Command(os.Args[0], "-test.run=^TestHelperProcessThatStartsFromAStore$")
	helper.Env = append(os.Environ(), "CARRIER_HELPER_DATA="+data)
	helper.Stderr = os.Stderr
	if err := helper.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		helper.Process.Kill()
		helper.Wait()
	})
	// Once it is the store's program, the lock it holds is the one that went across.
	deadline := time.Now().Add(20 * time.Second)
	for {
		if exe, err := os.Readlink(fmt.Sprintf("/proc/%d/exe", helper.Process.Pid)); err == nil && filepath.Base(exe) == "sleep" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the helper did not become the program of its store")
		}
		time.Sleep(10 * time.Millisecond)
	}

	done, err := gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if !there(t, store) {
		t.Fatalf("the store of a running program was removed: %v", done.removed)
	}

	helper.Process.Kill()
	helper.Wait()
	done, err = gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if there(t, store) {
		t.Fatalf("the store is still there once the program ended: %v", done.kept)
	}
}

// A lock name that is no file — a pipe put there — is refused, at once.
func TestALockThatIsNoFileIsRefused(t *testing.T) {
	m, raw := smallManifest(t)
	data := filepath.Join(t.TempDir(), "pi-claw")
	t.Cleanup(func() { writableAgain(data) })
	stores := storesFolderOf(t, data)
	if err := syscall.Mkfifo(lockName(stores, m.id), 0o600); err != nil {
		t.Fatal(err)
	}
	answered := make(chan error, 1)
	go func() {
		_, _, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now())
		answered <- err
	}()
	select {
	case err := <-answered:
		var ending *exitError
		if !errors.As(err, &ending) || ending.code != 78 || !strings.Contains(err.Error(), "is no file") {
			t.Fatalf("a start with a pipe for the lock of its store answered %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("a start waits on a pipe put in the place of the lock of its store")
	}
}

// A start that waits while `self gc` removes its store takes the lock of the store it then
// extracts, not the lock file gc took away with the old one.
func TestAStartThatWaitedOnGcHoldsTheLockOfTheNextStore(t *testing.T) {
	data := t.TempDir()
	stores := storesFolderOf(t, data)
	storeOf(t, stores, currentStore)

	// gc holds the store's lock while it removes the store.
	name := lockName(stores, currentStore)
	fd, err := openLock(name)
	if err != nil {
		t.Fatal(err)
	}
	if err := flock(fd, syscall.LOCK_EX); err != nil {
		t.Fatal(err)
	}
	blocked := make(chan bool, 1)
	waiting = func(string) { blocked <- true }
	t.Cleanup(func() { waiting = func(string) {} })
	waited := make(chan *storeHold)
	go func() {
		hold, err := holdStore(stores, currentStore)
		if err != nil {
			t.Error(err)
		}
		waited <- hold
	}()
	// The start opened the lock file gc holds, and waits on it.
	select {
	case <-blocked:
	case <-time.After(10 * time.Second):
		t.Fatal("the start did not wait on the lock gc holds")
	}
	if err := os.Remove(name); err != nil {
		t.Fatal(err)
	}
	syscall.Close(fd)
	hold := <-waited
	if hold == nil {
		t.FailNow()
	}
	defer hold.release()
	// Another gc now finds the lock held.
	if !there(t, name) {
		t.Fatal("the start holds a lock no name leads to")
	}
	other, err := openLock(name)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.Close(other)
	if err := flock(other, syscall.LOCK_EX|syscall.LOCK_NB); err != syscall.EWOULDBLOCK {
		t.Fatalf("the lock of the store is free while the start holds one: %v", err)
	}
}

// A link under the name of the lock of a store, to a file that is not there, is refused: the
// lock is made where it stands, never where a link leads.
func TestALockThatIsALinkIsRefused(t *testing.T) {
	m, raw := smallManifest(t)
	data := filepath.Join(t.TempDir(), "pi-claw")
	t.Cleanup(func() { writableAgain(data) })
	stores := storesFolderOf(t, data)
	elsewhere := filepath.Join(t.TempDir(), "made-through-the-link")
	if err := os.Symlink(elsewhere, lockName(stores, m.id)); err != nil {
		t.Fatal(err)
	}
	_, _, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now())
	var ending *exitError
	if !errors.As(err, &ending) || ending.code != 78 || !strings.Contains(err.Error(), "the lock of the store cannot be taken") {
		t.Fatalf("a start with a link for the lock of its store answered %v", err)
	}
	if there(t, elsewhere) {
		t.Fatal("a file was made where the link leads")
	}
}

// The folder of stores is one the carrier makes, and removes from: a link in its place would
// lead those removals into the folder it names.
func TestAFolderOfStoresThatIsALinkIsRefused(t *testing.T) {
	data := t.TempDir()
	outside := t.TempDir()
	victim := filepath.Join(storeOf(t, outside, oldStore), "user-file")
	if err := os.WriteFile(victim, []byte("the user's"), 0o644); err != nil {
		t.Fatal(err)
	}
	cut := storeOf(t, outside, oldIncoming)
	if err := os.Symlink(outside, storesDir(data)); err != nil {
		t.Fatal(err)
	}

	if _, err := gc(data); err == nil || !strings.Contains(err.Error(), "is a symbolic link: the carrier keeps its stores in a folder it makes") {
		t.Fatalf("gc through a link answered %v", err)
	}
	m, raw := smallManifest(t)
	_, _, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now().Add(2*staleIncoming))
	var ending *exitError
	if !errors.As(err, &ending) || ending.code != 78 || !strings.Contains(err.Error(), "is a symbolic link") {
		t.Fatalf("a start through a link answered %v", err)
	}
	if !there(t, victim) || !there(t, cut) {
		t.Fatal("what the link leads to was removed")
	}
	if there(t, filepath.Join(outside, m.id)) {
		t.Fatal("a store was extracted where the link leads")
	}
}

// A link put in the place of the folder of stores between the look at it and its opening is
// refused as one that stood there.
func TestAFolderOfStoresSwappedForALinkIsRefused(t *testing.T) {
	data := t.TempDir()
	outside := t.TempDir()
	victim := filepath.Join(storeOf(t, outside, oldStore), "user-file")
	if err := os.WriteFile(victim, []byte("the user's"), 0o644); err != nil {
		t.Fatal(err)
	}
	stores := storesFolderOf(t, data)
	storeOf(t, stores, currentStore)
	afterTheLook = func(stores string) {
		if err := os.Rename(stores, stores+".away"); err != nil {
			t.Error(err)
		}
		if err := os.Symlink(outside, stores); err != nil {
			t.Error(err)
		}
	}
	t.Cleanup(func() { afterTheLook = func(string) {} })

	if _, err := gc(data); err == nil || !strings.Contains(err.Error(), "changed while it was opened") {
		t.Fatalf("gc through a link put in place answered %v", err)
	}
	if !there(t, victim) {
		t.Fatal("what the link leads to was removed")
	}
}

// A data root that is a link is where the user keeps their data, and is followed.
func TestADataRootThatIsALinkIsFollowed(t *testing.T) {
	real := t.TempDir()
	store := storeOf(t, storesFolderOf(t, real), oldStore)
	data := filepath.Join(t.TempDir(), "pi-claw")
	if err := os.Symlink(real, data); err != nil {
		t.Fatal(err)
	}
	if done, err := gc(data); err != nil || len(done.removed) != 1 || there(t, store) {
		t.Fatalf("gc through a data root that is a link answered %v, %v", done, err)
	}
}
