package main

// The lock of a store is on the store itself: what is renamed beside it leaves it held, what
// stands beside it under another name keeps no start out, a lock that cannot be taken is said
// with its path and the way out, and a lock held by another process keeps a start out for a
// bounded time.

import (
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

// aStartThatRuns starts, in a process of its own, a start from the sleeper store of a data
// root, and answers once that process is the program of its store.
func aStartThatRuns(t *testing.T, data string) *exec.Cmd {
	t.Helper()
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
	deadline := time.Now().Add(20 * time.Second)
	for {
		if exe, err := os.Readlink(fmt.Sprintf("/proc/%d/exe", helper.Process.Pid)); err == nil && filepath.Base(exe) == "sleep" {
			return helper
		}
		if time.Now().After(deadline) {
			t.Fatal("the helper did not become the program of its store")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// An agent may rename any entry of a folder it writes. What it renames beside a store a pi
// runs from leaves that store held: `self gc` keeps it, and a start after the rename holds it
// too.
func TestARenameBesideAStoreLeavesItHeld(t *testing.T) {
	data := filepath.Join(t.TempDir(), "sepia")
	t.Cleanup(func() { writableAgain(data) })
	m, raw, archive := sleeperStore(t)
	store := storeDir(data, m.id)
	stores := storesDir(data)
	running := aStartThatRuns(t, data)

	// Beside the store: a file named after its lock, and another of no shape of this program.
	for _, name := range []string{m.id + ".lock", "notes"} {
		if !there(t, filepath.Join(stores, name)) {
			if err := os.WriteFile(filepath.Join(stores, name), nil, 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	var renamed []string
	for _, name := range entriesIn(t, stores) {
		if name == m.id {
			continue
		}
		if err := os.Rename(filepath.Join(stores, name), filepath.Join(stores, name+".old")); err != nil {
			t.Fatal(err)
		}
		renamed = append(renamed, name)
	}
	if len(renamed) < 2 {
		t.Fatalf("renamed beside the store: %v", renamed)
	}
	done, err := gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if !there(t, store) {
		t.Fatalf("the store of a running pi was removed once %v beside it were renamed: %v", renamed, done.removed)
	}

	// A start after the rename holds the store as well: the first one ending leaves it kept.
	_, second, err := prepare(m, raw, archiveOpener(archive), data, time.Now(), "pi")
	if err != nil {
		t.Fatal(err)
	}
	running.Process.Kill()
	running.Wait()
	if done, _ := gc(data); !there(t, store) {
		t.Fatalf("the store a second start holds was removed: %v", done.removed)
	}
	second.release()
	if done, _ := gc(data); there(t, store) {
		t.Fatalf("the store is still there once nothing holds it: %v", done.kept)
	}
}

// What stands beside a store under the name of a lock file is no lock of it: a folder or a
// link there keeps no start out.
func TestWhatStandsBesideAStoreKeepsNoStartOut(t *testing.T) {
	for _, kind := range []string{"folder", "link"} {
		t.Run(kind, func(t *testing.T) {
			m, raw := smallManifest(t)
			data := filepath.Join(t.TempDir(), "sepia")
			t.Cleanup(func() { writableAgain(data) })
			beside := filepath.Join(storesFolderOf(t, data), m.id+".lock")
			var err error
			if kind == "folder" {
				err = os.Mkdir(beside, 0o700)
			} else {
				err = os.Symlink(filepath.Join(t.TempDir(), "nowhere"), beside)
			}
			if err != nil {
				t.Fatal(err)
			}
			store, hold, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
			if err != nil {
				t.Fatalf("a start with a %s beside its store answered %v", kind, err)
			}
			defer hold.release()
			if done, _ := gc(data); !there(t, store) {
				t.Fatalf("the store of a start that holds it was removed: %v", done.removed)
			}
		})
	}
}

// lockedExclusively holds a folder locked exclusively, as a process that is not `self gc` may.
func lockedExclusively(t *testing.T, folder string) {
	t.Helper()
	held, err := os.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { held.Close() })
	if err := syscall.Flock(int(held.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		t.Fatal(err)
	}
}

// A start whose store another process holds locked exclusively waits for it a bounded time,
// says that it waits, then ends naming the store and the cause.
func TestALockHeldExclusivelyKeepsAStartOutForABoundedTime(t *testing.T) {
	m, raw := smallManifest(t)
	data := filepath.Join(t.TempDir(), "sepia")
	t.Cleanup(func() { writableAgain(data) })
	store, hold, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
	if err != nil {
		t.Fatal(err)
	}
	hold.release()
	lockedExclusively(t, store)

	said := make(chan string, 1)
	waiting = func(store string) { said <- store }
	lockWaits = 300 * time.Millisecond
	t.Cleanup(func() {
		waiting = func(string) {}
		lockWaits = time.Minute
	})
	answered := make(chan error, 1)
	go func() {
		_, hold, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
		if hold != nil {
			hold.release()
		}
		answered <- err
	}()
	select {
	case err := <-answered:
		var ending *exitError
		if !errors.As(err, &ending) || ending.code != 75 || !strings.Contains(err.Error(), store) || !strings.Contains(err.Error(), "another process holds it locked") {
			t.Fatalf("a start whose store is held exclusively answered %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("a start waits without bound on a store held exclusively")
	}
	select {
	case waited := <-said:
		if waited != store {
			t.Fatalf("the start said it waits for %s", waited)
		}
	default:
		t.Fatal("the start did not say that it waits")
	}
}

// A store the carrier cannot open to lock is named, with the way out: the rights a folder
// needs to be opened, given back, then `self gc`.
func TestAStoreThatCannotBeLockedIsNamedWithTheWayOut(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("the rights of a folder do not hold for root")
	}
	m, raw := smallManifest(t)
	data := filepath.Join(t.TempDir(), "sepia")
	t.Cleanup(func() { writableAgain(data) })
	store, hold, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
	if err != nil {
		t.Fatal(err)
	}
	hold.release()
	if err := os.Chmod(store, 0); err != nil {
		t.Fatal(err)
	}
	wayOut := "chmod u+rx " + store

	_, _, err = prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
	var ending *exitError
	if !errors.As(err, &ending) || ending.code != 78 || !strings.Contains(err.Error(), wayOut) || !strings.Contains(err.Error(), "sepia self gc") {
		t.Fatalf("a start whose store cannot be opened answered %v", err)
	}
	done, err := gc(data)
	if err != nil {
		t.Fatal(err)
	}
	if !there(t, store) || len(done.kept) != 1 || done.kept[0].path != store || !strings.Contains(done.kept[0].why.Error(), wayOut) {
		t.Fatalf("gc of a store it cannot open answered %v", done)
	}
}

// A start locks the folder of its extraction as soon as it makes it: `self gc` run while the
// store is being extracted keeps it, and the start then holds the store it became.
func TestGcKeepsAnExtractionInProgress(t *testing.T) {
	m, raw := smallManifest(t)
	data := filepath.Join(t.TempDir(), "sepia")
	t.Cleanup(func() { writableAgain(data) })
	var during collected
	whileExtracting = func(string) {
		done, err := gc(data)
		if err != nil {
			t.Error(err)
		}
		during = done
	}
	t.Cleanup(func() { whileExtracting = func(string) {} })

	store, hold, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
	if err != nil {
		t.Fatalf("a start whose extraction ran beside gc answered %v; gc then %v", err, during)
	}
	defer hold.release()
	if len(during.removed) != 0 || len(during.kept) != 1 || !strings.Contains(during.kept[0].why.Error(), "in use: a start extracts a store there") {
		t.Fatalf("gc beside an extraction answered %v", during)
	}
	whileExtracting = func(string) {}
	if done, _ := gc(data); !there(t, store) {
		t.Fatalf("the store a start extracted and holds was removed: %v", done.removed)
	}
}

// An extraction older than a start waits for is kept while the start that makes it holds it.
func TestACutExtractionStillLockedIsKept(t *testing.T) {
	stores := t.TempDir()
	held := storeOf(t, stores, oldIncoming)
	locked, err := os.Open(held)
	if err != nil {
		t.Fatal(err)
	}
	defer locked.Close()
	if err := syscall.Flock(int(locked.Fd()), syscall.LOCK_SH|syscall.LOCK_NB); err != nil {
		t.Fatal(err)
	}
	cleanCut(rootOf(t, stores), time.Now().Add(2*staleIncoming))
	if !there(t, held) {
		t.Fatal("an extraction a start holds was removed for its age")
	}
	locked.Close()
	cleanCut(rootOf(t, stores), time.Now().Add(2*staleIncoming))
	if there(t, held) {
		t.Fatal("a cut extraction nothing holds was left")
	}
}
