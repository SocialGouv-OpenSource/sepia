//go:build linux && amd64

package sessiond

import (
	"context"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type checkpointTest struct {
	v      *Vault
	source *os.File
	files  []string
	work   string
}

func newCheckpointTest(t *testing.T) checkpointTest {
	t.Helper()
	v, err := OpenVault(vault(t), provisionLimits())
	must(t, err)
	t.Cleanup(func() { v.Close() })
	source, err := os.Open(vault(t))
	must(t, err)
	t.Cleanup(func() { source.Close() })
	files := []string{"removed", "mode", "unchanged", "modified"}
	for _, name := range files {
		must(t, os.WriteFile(filepath.Join(source.Name(), name), []byte("old"), 0600))
	}
	return checkpointTest{v, source, files, filepath.Join(v.path, "slots", sessionA, "control", "workspace")}
}

func (f checkpointTest) lease(t *testing.T) *TranscriptLease {
	t.Helper()
	l, err := f.v.Acquire(sessionA)
	must(t, err)
	t.Cleanup(func() { l.Close() })
	return l
}

func (f checkpointTest) prepare(t *testing.T) *WorkspaceRun {
	t.Helper()
	w, err := f.lease(t).PrepareCheckpointWorkspace(f.source, f.files)
	must(t, err)
	return w
}

// Use the same private tmpfs handoff as a native worker. Only the final
// filesystem state is available, irrespective of how a change was produced.
func publishCheckpointTest(t *testing.T, w *WorkspaceRun, edit bool) {
	t.Helper()
	seed, err := w.Seed()
	must(t, err)
	defer seed.Close()
	channel, err := w.transfer(w.lease, seed)
	must(t, err)
	sendTestWorkspace(t, channel, "1")
	if edit {
		w.mu.Lock()
		err = w.receiveMountLocked(context.Background())
		w.mu.Unlock()
		must(t, err)
		root := fdPath(w.mounted)
		must(t, os.WriteFile(filepath.Join(root, "unchanged"), []byte("old"), 0600))
		must(t, os.WriteFile(filepath.Join(root, "mode"), []byte("old"), 0700))
		must(t, os.WriteFile(filepath.Join(root, "modified"), []byte("new"), 0700))
	}
	must(t, w.checkpoint(true))
}

func expectCheckpointFile(t *testing.T, name, want string) {
	t.Helper()
	b, err := os.ReadFile(name)
	must(t, err)
	if string(b) != want {
		t.Fatalf("%s has unexpected content", name)
	}
}

func expectCheckpointPreview(t *testing.T, w *WorkspaceRun, want CheckpointPreview) {
	t.Helper()
	got, err := w.PreviewCheckpoint(context.Background())
	must(t, err)
	if got != want {
		t.Fatalf("preview = %+v, want %+v", got, want)
	}
}

func TestCheckpointRotationAndPreview(t *testing.T) {
	f := newCheckpointTest(t)
	// Enable retention on a pre-existing, ordinary workspace.
	l := f.lease(t)
	_, err := l.PrepareWorkspace(f.source, f.files)
	must(t, err)
	must(t, l.Close())
	w := f.prepare(t)
	expectCheckpointPreview(t, w, CheckpointPreview{})
	publishCheckpointTest(t, w, true)
	previous, err := w.root.Stat("previous")
	must(t, err)
	receipt, err := privateBytes(w.root, "undo-v1", 96)
	must(t, err)
	if _, err := hex.DecodeString(string(receipt)); err != nil || len(receipt) != 96 {
		t.Fatal("invalid checkpoint receipt")
	}
	must(t, w.checkpoint(true))
	again, err := w.root.Stat("previous")
	must(t, err)
	if !os.SameFile(previous, again) {
		t.Fatal("repeated cleanup rotated the checkpoint twice")
	}
	must(t, w.lease.Close())

	l = f.lease(t)
	if _, err := l.PrepareWorkspace(f.source, f.files); !errors.Is(err, ErrRecovery) {
		t.Fatalf("ordinary opener adopted retained history: %v", err)
	}
	must(t, l.Close())
	must(t, os.WriteFile(filepath.Join(f.source.Name(), "modified"), []byte("host"), 0600))
	w = f.prepare(t)
	first := CheckpointPreview{Revision: string(receipt), Added: 1, Removed: 1, Modified: 1, ModeChanged: 2}
	expectCheckpointPreview(t, w, first)
	must(t, w.checkpoint(false))
	must(t, w.lease.Close())

	w = f.prepare(t)
	expectCheckpointPreview(t, w, first)
	seed, err := w.Seed()
	must(t, err)
	expectCheckpointFile(t, filepath.Join(fdPath(seed), "modified"), "new")
	must(t, seed.Close())
	expectCheckpointFile(t, filepath.Join(f.work, "previous/modified"), "old")
	publishCheckpointTest(t, w, false)
	must(t, w.lease.Close())

	w = f.prepare(t)
	next, err := privateBytes(w.root, "undo-v1", 96)
	must(t, err)
	if len(next) != 96 || string(next) == first.Revision {
		t.Fatal("second publication did not issue a new revision")
	}
	expectCheckpointPreview(t, w, CheckpointPreview{Revision: string(next), Removed: 3})
	expectCheckpointFile(t, filepath.Join(f.work, "previous/modified"), "new")
	expectCheckpointFile(t, filepath.Join(f.work, "current/created"), "persisted edit")
	expectCheckpointFile(t, filepath.Join(f.source.Name(), "modified"), "host")
	for _, name := range []string{"pending", "previous/removed", "current/modified"} {
		if _, err := w.root.Lstat(name); !os.IsNotExist(err) {
			t.Fatalf("unexpected retained entry %s: %v", name, err)
		}
	}
}

func TestCheckpointPreviewLease(t *testing.T) {
	ctx := context.Background()
	f := newCheckpointTest(t)
	l := f.lease(t)
	ordinary, err := l.PrepareWorkspace(f.source, f.files)
	must(t, err)
	if _, err = ordinary.PreviewCheckpoint(ctx); !errors.Is(err, ErrUnsafe) {
		t.Fatalf("ordinary workspace accepted preview: %v", err)
	}
	must(t, l.Close())
	w := f.prepare(t)
	publishCheckpointTest(t, w, true)
	must(t, w.lease.Close())
	if _, err = w.PreviewCheckpoint(ctx); !errors.Is(err, ErrClosed) {
		t.Fatalf("preview on a closed lease: %v", err)
	}
	w = f.prepare(t)
	if inspection(t, f.v, sessionA).State != "busy" {
		t.Fatal("maintenance missed checkpoint ownership")
	}
	w.lease.running = true
	_, err = w.PreviewCheckpoint(ctx)
	w.lease.running = false
	if !errors.Is(err, ErrBusy) {
		t.Fatalf("preview with a live worker: %v", err)
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := w.PreviewCheckpoint(cancelled); err == nil {
		t.Fatal("cancelled preview succeeded")
	}
	must(t, os.WriteFile(filepath.Join(f.work, "current/modified"), []byte("alt"), 0700))
	if got, err := w.PreviewCheckpoint(ctx); !errors.Is(err, ErrStale) || got != (CheckpointPreview{}) {
		t.Fatalf("preview after concurrent change: %+v, %v", got, err)
	}
}

func TestCheckpointRejectsInconsistentHistory(t *testing.T) {
	for _, kind := range []string{"pending", "missing-receipt", "missing-previous", "bad-receipt", "aliased-directory", "previous-content", "previous-mode", "wrong-selection"} {
		t.Run(kind, func(t *testing.T) {
			f := newCheckpointTest(t)
			w := f.prepare(t)
			publishCheckpointTest(t, w, true)
			must(t, w.lease.Close())
			previous := filepath.Join(f.work, "previous")
			receipt := filepath.Join(f.work, "undo-v1")
			switch kind {
			case "pending":
				must(t, os.Mkdir(filepath.Join(f.work, "pending"), 0700))
			case "missing-receipt":
				must(t, os.Remove(receipt))
			case "missing-previous", "aliased-directory":
				must(t, os.Rename(previous, filepath.Join(f.v.path, "slots", sessionA, "control", "held")))
				if kind == "aliased-directory" {
					must(t, os.Symlink("current", previous))
				}
			case "bad-receipt":
				must(t, os.WriteFile(receipt, []byte(strings.Repeat("0", 96)), 0600))
			case "previous-content":
				must(t, os.WriteFile(filepath.Join(previous, "removed"), []byte("alt"), 0600))
			case "previous-mode":
				must(t, os.Chmod(filepath.Join(previous, "modified"), 0700))
			case "wrong-selection":
				f.files = f.files[1:]
			}
			l := f.lease(t)
			if run, err := l.PrepareCheckpointWorkspace(f.source, f.files); run != nil || err == nil {
				t.Fatal("inconsistent checkpoint accepted at admission")
			}
			expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "new")
		})
	}
}

func TestCheckpointArchiveAndRestore(t *testing.T) {
	ctx := context.Background()
	f := newCheckpointTest(t)
	w := f.prepare(t)
	publishCheckpointTest(t, w, true)
	must(t, w.lease.Close())
	live := inspection(t, f.v, sessionA)
	if live.State != "idle" {
		t.Fatalf("complete history treated as uncertain: %+v", live)
	}
	report, err := f.v.Manage(ctx, "release", sessionA, live.Revision)
	must(t, err)
	archive := inspection(t, f.v, report.Archive)
	if archive.State != "archive" {
		t.Fatal(archive)
	}
	_, err = f.v.Manage(ctx, "restore", report.Archive, archive.Revision)
	must(t, err)
	if inspection(t, f.v, report.Archive).Revision != archive.Revision {
		t.Fatal("restore changed archived evidence")
	}
	evidence := filepath.Join(f.v.path, "archives", report.Archive, "control/workspace")
	expectCheckpointFile(t, filepath.Join(evidence, "previous/modified"), "old")
	expectCheckpointFile(t, filepath.Join(evidence, "current/modified"), "new")
	if _, err := os.Stat(filepath.Join(evidence, "undo-v1")); err != nil {
		t.Fatal(err)
	}
	w = f.prepare(t)
	expectCheckpointPreview(t, w, CheckpointPreview{})
	expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "new")
	for _, name := range []string{"previous", "undo-v1", "pending"} {
		if _, err := w.root.Lstat(name); !os.IsNotExist(err) {
			t.Fatalf("restore imported checkpoint state %s: %v", name, err)
		}
	}
}
