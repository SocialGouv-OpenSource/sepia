package main

// What a start does before pi: the store extracted, verified and held, and a data root it
// cannot use told apart from a store that does not hold.

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAStartExtractsVerifiesAndHoldsItsStore(t *testing.T) {
	m, raw := smallManifest(t)
	data := filepath.Join(t.TempDir(), "pi-claw")
	store, hold, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { writableAgain(data) })
	if store != storeDir(data, m.id) {
		t.Fatalf("the store is %s", store)
	}
	if problems := verifyStore(store, m, raw); len(problems) != 0 {
		t.Fatalf("the store does not hold: %v", problems)
	}
	if done, _ := gc(data); !there(t, store) {
		t.Fatalf("the store of a start that holds it was removed: %v", done.removed)
	}
	hold.release()
	if done, _ := gc(data); there(t, store) {
		t.Fatalf("the store is still there once nothing holds it: %v", done.kept)
	}
}

// A data root the carrier cannot reach says so, with the status of a configuration that does
// not hold: it is no store that does not hold, and `self gc` is no remedy for it.
func TestAnUnreachableDataRootIsNoTamperedStore(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("the rights of a folder do not hold for root")
	}
	m, raw := smallManifest(t)
	locked := func(t *testing.T, folder string, mode os.FileMode) {
		if err := os.MkdirAll(folder, 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(folder, mode); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { os.Chmod(folder, 0o700) })
	}
	cases := []struct {
		name string
		data func(t *testing.T) string
	}{
		{"the data root is under a file", func(t *testing.T) string {
			file := filepath.Join(t.TempDir(), "a-file")
			if err := os.WriteFile(file, nil, 0o644); err != nil {
				t.Fatal(err)
			}
			return filepath.Join(file, "pi-claw")
		}},
		{"the data root may not be entered", func(t *testing.T) string {
			data := filepath.Join(t.TempDir(), "pi-claw")
			locked(t, data, 0o600)
			return data
		}},
		{"the folder of stores may not be entered", func(t *testing.T) string {
			data := filepath.Join(t.TempDir(), "pi-claw")
			locked(t, storesDir(data), 0o600)
			return data
		}},
	}
	for _, one := range cases {
		t.Run(one.name, func(t *testing.T) {
			_, _, err := prepare(m, raw, archiveOpener(goodArchive()), one.data(t), time.Now(), "pi")
			var ending *exitError
			if !errors.As(err, &ending) || ending.code != 78 || !strings.Contains(err.Error(), "cannot be used") || strings.Contains(err.Error(), "self gc") {
				t.Fatalf("answered %v", err)
			}
		})
	}
	t.Run("the store may not be looked at, for `self path`", func(t *testing.T) {
		data := filepath.Join(t.TempDir(), "pi-claw")
		stores := storesFolderOf(t, data)
		if state, err := extractedOrNot(data, storeDir(data, m.id)); err != nil || state != "not extracted yet" {
			t.Fatalf("a store not there yet is said as %q, %v", state, err)
		}
		locked(t, stores, 0o600)
		if state, err := extractedOrNot(data, storeDir(data, m.id)); err == nil || !strings.Contains(err.Error(), "cannot be used") {
			t.Fatalf("a store that cannot be looked at is said as %q, %v", state, err)
		}
	})
	t.Run("the store may not be looked at", func(t *testing.T) {
		data := filepath.Join(t.TempDir(), "pi-claw")
		stores := storesDir(data)
		storeOf(t, storesFolderOf(t, data), m.id)
		root := rootOf(t, stores)
		locked(t, stores, 0o600)
		_, err := holdStore(m, raw, archiveOpener(goodArchive()), data, root, "pi")
		var ending *exitError
		if !errors.As(err, &ending) || ending.code != 78 || !strings.Contains(err.Error(), "cannot be used") || strings.Contains(err.Error(), "self gc") {
			t.Fatalf("answered %v", err)
		}
	})
}
