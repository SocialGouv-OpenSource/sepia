//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"testing"

	"sepia/carrier/transcriptstore"
	"time"
)

func persistence(t *testing.T, lease *TranscriptLease) (*transcriptstore.Store, *transcriptstore.Server) {
	t.Helper()
	data, err := lease.Data()
	must(t, err)
	defer data.Close()
	store, err := transcriptstore.Open(data, transcriptstore.Limits{Bytes: 1024, FileBytes: 1024, Files: 2})
	must(t, err)
	folder, err := os.MkdirTemp("/tmp", "sepia-persist-")
	must(t, err)
	t.Cleanup(func() { os.RemoveAll(folder) })
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: filepath.Join(folder, "storage"), Net: "unix"})
	must(t, err)
	server, err := transcriptstore.Serve(store, listener, 10, time.Second)
	must(t, err)
	t.Cleanup(func() { server.Close() })
	return store, server
}
func TestWorkerClosesPersistenceBeforeReleasingSession(t *testing.T) {
	root, lease := owned(t)
	store, server := persistence(t, lease)
	spec := workerSpec(t, "exit 0")
	spec.Storage = server
	worker, err := StartWorker(context.Background(), lease, spec)
	must(t, err)
	result := waitWorker(t, worker)
	if result.Err != nil {
		t.Fatal(result.Err)
	}
	if err := store.Publish("one.jsonl", nil, false); !errors.Is(err, transcriptstore.ErrClosed) {
		t.Fatal("persistence outlived session", err)
	}
	next, err := OpenTranscript(root, sessionA)
	must(t, err)
	must(t, next.Close())
}
func TestWorkerRejectsAnotherSessionsPersistence(t *testing.T) {
	_, lease := owned(t)
	_, other := owned(t)
	_, server := persistence(t, other)
	spec := workerSpec(t, "exit 0")
	spec.Storage = server
	worker, err := StartWorker(context.Background(), lease, spec)
	if worker != nil || !errors.Is(err, ErrUnsafe) {
		t.Fatal("foreign storage admitted", err)
	}
	if _, err := lease.control.Lstat("active"); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("foreign storage reserved session", err)
	}
}
func TestWorkerUncertainPersistenceKeepsDirtyReservation(t *testing.T) {
	root, lease := owned(t)
	store, server := persistence(t, lease)
	spec := workerSpec(t, "sleep 30")
	spec.Storage = server
	worker, err := StartWorker(context.Background(), lease, spec)
	must(t, err)
	t.Cleanup(func() {
		worker.Stop()
		waitWorker(t, worker)
		lease.mu.Lock()
		lease.running = false
		lease.closeLocked()
		lease.mu.Unlock()
	})
	// Deliberate owned fixture collision: no user file or real storage fault.
	pending := filepath.Join(root, sessionA, "data/.pending-transcript")
	must(t, os.WriteFile(pending, nil, 0600))
	if err := store.Publish("one.jsonl", []byte("x"), false); !errors.Is(err, transcriptstore.ErrRecovery) {
		t.Fatal("missing injected failure", err)
	}
	must(t, worker.Stop())
	result := waitWorker(t, worker)
	if !errors.Is(result.Err, transcriptstore.ErrRecovery) {
		t.Fatal("uncertain persistence lost", result.Err)
	}
	if _, err := lease.control.Lstat("active"); err != nil {
		t.Fatal("dirty marker released", err)
	}
	if err := worker.RetryCleanup(); !errors.Is(err, transcriptstore.ErrRecovery) {
		t.Fatal("uncertainty auto-cleared", err)
	}
	if err := lease.Close(); !errors.Is(err, ErrBusy) {
		t.Fatal("dirty lease released", err)
	}
	if next, err := OpenTranscript(root, sessionA); next != nil || !errors.Is(err, ErrBusy) {
		t.Fatal("dirty session reacquired", err)
	}
}
