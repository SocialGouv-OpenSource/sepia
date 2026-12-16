//go:build linux && amd64

package sessiond

import (
	"context"
	"crypto/sha512"
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestCheckpointScanBoundary(t *testing.T) {
	for _, kind := range []string{"exact", "bytes", "depth", "entries", "link", "alias", "fifo", "special", "root"} {
		t.Run(kind, func(t *testing.T) {
			parent := vault(t)
			d, err := os.Open(parent)
			must(t, err)
			defer d.Close()
			root := filepath.Join(parent, "previous")
			must(t, os.Mkdir(root, 0700))
			sub := filepath.Join(root, "sub")
			must(t, os.Mkdir(sub, 0700))
			name := filepath.Join(sub, "a")
			must(t, os.WriteFile(name, []byte("ab"), 0600))
			must(t, os.WriteFile(filepath.Join(root, "b"), []byte("cd"), 0600))
			limits := provisionLimits().Workspace
			limits.Bytes, limits.Entries, limits.Depth = 4, 4, 2
			want := ErrUnsafe
			switch kind {
			case "exact":
				want = nil
			case "bytes":
				limits.Bytes--
				want = ErrCapacity
			case "depth":
				limits.Depth--
				want = ErrCapacity
			case "entries":
				limits.Entries--
				want = ErrCapacity
			case "link":
				must(t, os.Symlink("sub/a", filepath.Join(root, "link")))
				limits.Entries++
			case "alias":
				must(t, os.Link(name, filepath.Join(parent, "alias")))
			case "fifo":
				must(t, syscall.Mkfifo(filepath.Join(root, "fifo"), 0600))
				limits.Entries++
			case "special":
				must(t, os.Chmod(sub, os.ModeSticky|0700))
			case "root":
				must(t, os.Chmod(root, 0755))
			}
			entries, err := checkpointFiles(context.Background(), d, "previous", limits, sha512.New384())
			if !errors.Is(err, want) || (want == nil && len(entries) != 2) || (want != nil && entries != nil) {
				t.Fatalf("entries=%d err=%v want=%v", len(entries), err, want)
			}
		})
	}
}

func TestCheckpointRefusesUnsafeRotation(t *testing.T) {
	for _, kind := range []string{"lost-handoff", "stale", "receipt", "binding", "pending", "extra", "invalid-capture"} {
		t.Run(kind, func(t *testing.T) {
			f := newCheckpointTest(t)
			w := f.prepare(t)
			publishCheckpointTest(t, w, true)
			must(t, w.lease.Close())
			w = f.prepare(t)
			if kind != "lost-handoff" {
				seed, err := w.Seed()
				must(t, err)
				defer seed.Close()
				channel, err := w.transfer(w.lease, seed)
				must(t, err)
				sendTestWorkspace(t, channel, "1")
				if _, err = w.PreviewCheckpoint(context.Background()); err == nil {
					t.Fatal("preview after handoff")
				}
			}
			switch kind {
			case "stale":
				must(t, os.WriteFile(filepath.Join(f.work, "previous/removed"), []byte("changed"), 0600))
			case "receipt":
				must(t, os.WriteFile(filepath.Join(f.work, "undo-v1"), make([]byte, 96), 0600))
			case "binding":
				must(t, os.WriteFile(filepath.Join(f.work, "binding.json"), nil, 0600))
			case "pending", "extra":
				must(t, w.root.Mkdir(kind, 0700))
			case "invalid-capture":
				must(t, w.receiveMountLocked(context.Background()))
				must(t, os.Symlink("created", filepath.Join(fdPath(w.mounted), "bad")))
			}
			if err := w.checkpoint(true); err == nil {
				t.Fatal("unsafe publication")
			}
			if !errors.Is(w.checkpoint(true), ErrRecovery) {
				t.Fatal("retry after uncertain publication")
			}
			expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "new")
			if kind == "invalid-capture" {
				if _, err := w.root.Lstat("pending"); err != nil {
					t.Fatal("lost capture marker")
				}
				if _, err := w.root.Lstat("previous"); !os.IsNotExist(err) {
					t.Fatal("third generation retained")
				}
				return
			}
			expectCheckpointFile(t, filepath.Join(f.work, "previous/modified"), "old")
		})
	}
}

func TestCheckpointDirtyPreview(t *testing.T) {
	f := newCheckpointTest(t)
	w := f.prepare(t)
	for _, name := range []string{"control/active", "data/.pending-transcript", "control/workspace/unknown"} {
		file := filepath.Join(f.v.path, "slots", sessionA, name)
		must(t, os.WriteFile(file, nil, 0600))
		if _, err := w.PreviewCheckpoint(context.Background()); !errors.Is(err, ErrRecovery) {
			t.Fatalf("missed %s: %v", name, err)
		}
		must(t, os.Remove(file))
	}
	expectCheckpointPreview(t, w, CheckpointPreview{})
}

func TestWorkspaceRefusesLateStaging(t *testing.T) {
	_, l, w := preparedWorkspace(t)
	seed, err := w.Seed()
	must(t, err)
	defer seed.Close()
	channel, err := w.transfer(l, seed)
	must(t, err)
	sendTestWorkspace(t, channel, "1")
	must(t, w.root.Mkdir("pending", 0700))
	if !errors.Is(w.checkpoint(true), ErrRecovery) {
		t.Fatal("adopted stale staging directory")
	}
}

func TestCheckpointFirstSeedConflict(t *testing.T) {
	f := newCheckpointTest(t)
	w := f.prepare(t)
	seed, err := w.Seed()
	must(t, err)
	defer seed.Close()
	channel, err := w.transfer(w.lease, seed)
	must(t, err)
	sendTestWorkspace(t, channel, "1")
	must(t, os.WriteFile(filepath.Join(f.work, "current/modified"), []byte("alt"), 0600))
	if err := w.checkpoint(true); !errors.Is(err, ErrStale) {
		t.Fatalf("expected stale seed, got %v", err)
	}
	expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "alt")
	for _, name := range []string{"previous", "pending", "undo-v1"} {
		if _, err := w.root.Lstat(name); !os.IsNotExist(err) {
			t.Fatal("published despite conflict")
		}
	}
}

// Force the two checks either side of the destructive boundary to disagree.
// No test-only callback is needed in the controller.
func TestCheckpointVerifiesMovedGeneration(t *testing.T) {
	f := newCheckpointTest(t)
	w := f.prepare(t)
	publishCheckpointTest(t, w, true)
	must(t, w.lease.Close())
	w = f.prepare(t)
	w.history.previous = "invalid"
	if err := w.retireCheckpoint(); !errors.Is(err, ErrStale) {
		t.Fatalf("removed an unexpected generation: %v", err)
	}
	expectCheckpointFile(t, filepath.Join(f.work, "pending/modified"), "old")
	expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "new")
	must(t, w.lease.Close())
	if inspection(t, f.v, sessionA).State != "recovery" {
		t.Fatal("interrupted rotation became resumable")
	}
}

func TestCheckpointRefusesWrongSeedAfterExchange(t *testing.T) {
	f := newCheckpointTest(t)
	w := f.prepare(t)
	// Reproduce the layout immediately after RENAME_EXCHANGE with a different seed.
	must(t, w.root.Mkdir("pending", 0700))
	parent, err := w.root.Open(".")
	must(t, err)
	defer parent.Close()
	_, w.history.staged, err = checkpointGeneration(context.Background(), parent, "current", w.limits)
	must(t, err)
	if err := w.publishCheckpoint(parent); !errors.Is(err, ErrStale) {
		t.Fatalf("issued a receipt for the wrong seed: %v", err)
	}
	if _, err := w.root.Lstat("undo-v1"); !os.IsNotExist(err) {
		t.Fatal("unexpected receipt")
	}
}

func TestCheckpointBindsContent(t *testing.T) {
	dir := vault(t)
	d, err := os.Open(dir)
	must(t, err)
	defer d.Close()
	must(t, os.Mkdir(filepath.Join(dir, "current"), 0700))
	for _, body := range []string{"abc", "xyz"} {
		must(t, os.WriteFile(filepath.Join(dir, "current", "a"), []byte(body), 0600))
		entries, _, err := checkpointGeneration(context.Background(), d, "current", provisionLimits().Workspace)
		must(t, err)
		if entries["a"].content != sha512.Sum384([]byte(body)) {
			t.Fatal("missing content witness")
		}
	}
}

func TestCheckpointExchangeBoundary(t *testing.T) {
	for _, kind := range []string{"changed-seed", "other-target", "changed-target"} {
		t.Run(kind, func(t *testing.T) {
			f := newCheckpointTest(t)
			w := f.prepare(t)
			must(t, w.root.Mkdir("pending", 0700))
			target, err := w.root.Open("pending")
			must(t, err)
			defer target.Close()
			parent, err := w.root.Open(".")
			must(t, err)
			defer parent.Close()
			switch kind {
			case "changed-seed":
				must(t, os.WriteFile(filepath.Join(f.work, "current/modified"), []byte("alt"), 0600))
			case "other-target":
				must(t, w.root.Rename("pending", "other"))
				must(t, w.root.Mkdir("pending", 0700))
			case "changed-target":
				must(t, w.exchangeGeneration(parent, target))
				must(t, os.WriteFile(filepath.Join(f.work, "current/late"), []byte("late"), 0600))
				if err := w.publishCheckpoint(parent); !errors.Is(err, ErrStale) {
					t.Fatal("receipt after change to captured image")
				}
				if _, err := w.root.Lstat("undo-v1"); !os.IsNotExist(err) {
					t.Fatal("unexpected receipt")
				}
				return
			}
			if err := w.exchangeGeneration(parent, target); !errors.Is(err, ErrStale) {
				t.Fatalf("exchange not refused: %v", err)
			}
			expectCheckpointFile(t, filepath.Join(f.work, "current/unchanged"), "old")
		})
	}
}
