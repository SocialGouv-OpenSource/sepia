//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func expectCheckpointMode(t *testing.T, l *TranscriptLease, want bool) {
	t.Helper()
	got, err := l.CheckpointEnabled()
	must(t, err)
	if got != want {
		t.Fatalf("checkpoint enabled = %v, want %v", got, want)
	}
}

func TestCheckpointModeLifecycle(t *testing.T) {
	f := newCheckpointTest(t)
	open := func(enabled bool) *WorkspaceRun {
		t.Helper()
		l := f.lease(t)
		expectCheckpointMode(t, l, enabled)
		w, err := l.PrepareProductWorkspace(f.source, f.files)
		must(t, err)
		if (w.history != nil) != enabled {
			t.Fatal("product opener ignored the slot choice")
		}
		return w
	}
	ctx := t.Context()
	w := open(false)
	if err := w.SetCheckpointEnabled(ctx, true, ""); !errors.Is(err, ErrUnsafe) {
		t.Fatalf("ordinary handle changed retention: %v", err)
	}
	must(t, w.lease.Close())

	w = f.prepare(t)
	must(t, w.SetCheckpointEnabled(ctx, true, ""))
	expectCheckpointMode(t, w.lease, true)
	if err := w.SetCheckpointEnabled(ctx, true, ""); !errors.Is(err, ErrStale) {
		t.Fatalf("duplicate transition accepted: %v", err)
	}
	must(t, w.lease.Close())
	w = open(true)
	expectCheckpointPreview(t, w, CheckpointPreview{})
	must(t, w.SetCheckpointEnabled(ctx, false, ""))
	expectCheckpointMode(t, w.lease, false)
	must(t, w.lease.Close())

	w = f.prepare(t)
	must(t, w.SetCheckpointEnabled(ctx, true, ""))
	must(t, w.lease.Close())
	w = open(true)
	publishCheckpointTest(t, w, true)
	must(t, w.lease.Close())

	must(t, os.WriteFile(filepath.Join(f.source.Name(), "modified"), []byte("human"), 0600))
	w = open(true)
	p, err := w.PreviewCheckpoint(ctx)
	must(t, err)
	if p.Revision == "" || p.Modified != 1 {
		t.Fatal("product launch did not retain the checkpoint")
	}
	for _, stale := range []string{"", strings.Repeat("x", 96)} {
		if err = w.SetCheckpointEnabled(ctx, false, stale); !errors.Is(err, ErrStale) {
			t.Fatalf("wrong disable revision: %v", err)
		}
		expectCheckpointPreview(t, w, p)
		expectCheckpointMode(t, w.lease, true)
	}
	current, err := w.root.Lstat("current")
	must(t, err)
	must(t, w.SetCheckpointEnabled(ctx, false, p.Revision))
	if w.history != nil {
		t.Fatal("disabled handle would capture again")
	}
	expectCheckpointMode(t, w.lease, false)
	for _, name := range []string{"pending", "previous", checkpointReceipt} {
		if _, err := w.root.Lstat(name); !os.IsNotExist(err) {
			t.Fatalf("retained %s: %v", name, err)
		}
	}
	must(t, w.lease.Close())
	w = open(false)
	actual, err := w.root.Lstat("current")
	must(t, err)
	if !os.SameFile(current, actual) {
		t.Fatal("disable replaced the live projection")
	}
	expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "new")
	expectCheckpointFile(t, filepath.Join(f.source.Name(), "modified"), "human")
}

func TestCheckpointModeRefusals(t *testing.T) {
	for _, kind := range []string{"cancelled", "exported", "catalog", "active", "running", "closed", "changed", "moved"} {
		t.Run(kind, func(t *testing.T) {
			f := newCheckpointTest(t)
			w := f.prepare(t)
			l := w.lease
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			want := ErrBusy
			switch kind {
			case "cancelled":
				cancel()
				want = context.Canceled
			case "exported":
				seed, err := w.Seed()
				must(t, err)
				must(t, seed.Close())
			case "catalog":
				must(t, w.EnableCatalog())
			case "active":
				must(t, os.WriteFile(filepath.Join(filepath.Dir(f.work), "active"), nil, 0600))
				want = ErrRecovery
			case "running":
				l.running = true
				defer func() { l.running = false }()
			case "closed":
				must(t, l.Close())
				want = ErrClosed
				if ok, err := l.CheckpointEnabled(); ok || !errors.Is(err, ErrClosed) {
					t.Fatalf("closed mode lookup: %v", err)
				}
			case "changed":
				must(t, os.WriteFile(filepath.Join(f.work, "current/modified"), []byte("alt"), 0600))
				want = ErrStale
			case "moved":
				must(t, os.Rename(f.work, f.work+".held"))
				must(t, os.Mkdir(f.work, 0700))
				want = ErrRecovery
			}
			if err := w.SetCheckpointEnabled(ctx, true, ""); !errors.Is(err, want) {
				t.Fatalf("mode change: %v, want %v", err, want)
			}
			if _, err := os.Lstat(filepath.Join(filepath.Dir(f.work), checkpointModeFile)); !os.IsNotExist(err) {
				t.Fatal("refusal wrote an opt-in")
			}
		})
	}
}

func TestCheckpointModeIntegrity(t *testing.T) {
	for _, kind := range []string{"contents", "permissions", "alias", "link", "missing-workspace", "rebound"} {
		t.Run(kind, func(t *testing.T) {
			f := newCheckpointTest(t)
			w := f.prepare(t)
			must(t, w.SetCheckpointEnabled(t.Context(), true, ""))
			must(t, w.lease.Close())
			marker := filepath.Join(filepath.Dir(f.work), checkpointModeFile)
			switch kind {
			case "contents":
				must(t, os.WriteFile(marker, []byte("invalid"), 0600))
			case "permissions":
				must(t, os.Chmod(marker, 0644))
			case "alias":
				must(t, os.Link(marker, marker+".other"))
			case "link":
				must(t, os.Rename(marker, marker+".real"))
				must(t, os.Symlink(marker+".real", marker))
			case "missing-workspace":
				must(t, os.Rename(f.work, f.work+".held"))
			case "rebound":
				binding := filepath.Join(f.work, "binding.json")
				raw, err := os.ReadFile(binding)
				must(t, err)
				must(t, os.Rename(binding, binding+".held"))
				must(t, os.WriteFile(binding, raw, 0600))
			}
			l := f.lease(t)
			if enabled, err := l.CheckpointEnabled(); enabled || !errors.Is(err, ErrRecovery) {
				t.Fatalf("unsafe marker accepted: %v", err)
			}
			if run, err := l.PrepareProductWorkspace(f.source, f.files); run != nil || !errors.Is(err, ErrRecovery) {
				t.Fatalf("unsafe marker fell back to ordinary admission: %v", err)
			}
			if kind == "missing-workspace" {
				if _, err := os.Lstat(f.work); !os.IsNotExist(err) {
					t.Fatal("missing workspace was reimported")
				}
			}
		})
	}
}

func TestCheckpointModeHistoryConflict(t *testing.T) {
	f := newCheckpointTest(t)
	w := f.prepare(t)
	must(t, w.SetCheckpointEnabled(t.Context(), true, ""))
	publishCheckpointTest(t, w, true)
	must(t, w.lease.Close())
	w = f.prepare(t)
	preview, err := w.PreviewCheckpoint(t.Context())
	must(t, err)
	// A stale confirmation cannot erase history, even with a valid marker.
	previous := filepath.Join(f.work, "previous/modified")
	must(t, os.WriteFile(previous, []byte("alt"), 0600))
	if err = w.SetCheckpointEnabled(t.Context(), false, preview.Revision); !errors.Is(err, ErrStale) {
		t.Fatalf("changed checkpoint: %v", err)
	}
	expectCheckpointMode(t, w.lease, true)
	expectCheckpointFile(t, previous, "alt")
	expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "new")
	expectCheckpointFile(t, filepath.Join(f.work, checkpointReceipt), preview.Revision)
}

func TestCheckpointModeNoImplicitAdoption(t *testing.T) {
	f, w, _ := reviewedCheckpointTest(t)
	preview, err := w.PreviewCheckpoint(t.Context())
	must(t, err)
	expectCheckpointMode(t, w.lease, false)
	if err := w.SetCheckpointEnabled(t.Context(), true, preview.Revision); !errors.Is(err, ErrRecovery) {
		t.Fatalf("adopted history without a prior opt-in: %v", err)
	}
	must(t, w.lease.Close())
	if run, err := f.lease(t).PrepareProductWorkspace(f.source, f.files); run != nil || !errors.Is(err, ErrRecovery) {
		t.Fatalf("product opener adopted unmarked history: %v", err)
	}
}

func TestCheckpointModeTaskRefused(t *testing.T) {
	f := newCheckpointTest(t)
	task := "task-" + strings.Repeat("a", 59)
	l, _, err := f.v.AcquireFresh(task)
	must(t, err)
	defer l.Close()
	if enabled, err := l.CheckpointEnabled(); enabled || !errors.Is(err, ErrUnsafe) {
		t.Fatalf("task acquired the ordinary workspace mode: %v", err)
	}
	if w, err := l.PrepareProductWorkspace(f.source, f.files); w != nil || !errors.Is(err, ErrUnsafe) {
		t.Fatalf("task entered product admission: %v", err)
	}
	if _, err := l.PrepareTaskWorkspace(f.source, f.files, task); err != nil {
		t.Fatalf("task opener no longer usable: %v", err)
	}
}
