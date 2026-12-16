//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// Build a complete private image as if the operator had selected the creation,
// deletion and content edit, leaving the mode-only change untouched.
func stageRecoveryTest(t *testing.T, w *WorkspaceRun) (*os.File, *os.File, string) {
	t.Helper()
	must(t, w.root.Mkdir("pending", 0700))
	for _, name := range []string{"mode", "modified", "removed", "unchanged"} {
		mode := os.FileMode(0600)
		if name == "mode" {
			mode = 0700
		}
		file, err := w.root.OpenFile("pending/"+name, os.O_CREATE|os.O_WRONLY|os.O_EXCL, mode)
		must(t, err)
		_, err = file.WriteString("old")
		must(t, errors.Join(err, file.Sync(), file.Close()))
	}
	must(t, syncTree(w.root, "pending", w.limits.Entries))
	must(t, syncDirectory(w.root))
	parent, err := w.root.Open(".")
	must(t, err)
	t.Cleanup(func() { parent.Close() })
	target, err := w.root.Open("pending")
	must(t, err)
	t.Cleanup(func() { target.Close() })
	_, staged, err := checkpointGeneration(t.Context(), parent, "pending", w.limits)
	must(t, err)
	return parent, target, staged
}

func TestCheckpointInterruptedRestore(t *testing.T) {
	for _, cut := range []string{"before-exchange", "staged-version", "previous-edit", "displaced-edit", "wrong-target", "wrong-seed", "receipt-conflict"} {
		t.Run(cut, func(t *testing.T) {
			f, w, _ := reviewedCheckpointTest(t)
			receipt := w.history.revision
			parent, target, staged := stageRecoveryTest(t, w)
			exchanged := cut != "before-exchange"
			if exchanged {
				must(t, swapWorkspace(parent))
				seed := w.seed
				switch cut {
				case "staged-version":
					staged = w.history.seed
				case "previous-edit":
					must(t, os.WriteFile(filepath.Join(f.work, "previous/modified"), []byte("alt"), 0600))
				case "displaced-edit":
					must(t, os.WriteFile(filepath.Join(f.work, "pending/modified"), []byte("alt"), 0600))
				case "wrong-target":
					target = parent
				case "wrong-seed":
					w.seed = parent
				case "receipt-conflict":
					must(t, os.WriteFile(filepath.Join(f.work, "undo-v1.next"), []byte("held"), 0600))
				}
				err := w.finishRestore(parent, target, staged)
				w.seed = seed
				if !errors.Is(err, ErrRecovery) {
					t.Fatalf("publication succeeded or lost recovery state: %v", err)
				}
			}
			// A crash can leave either image under current, but the other
			// image and the last receipt must still be there for inspection.
			current, pending, previous := "new", "old", "old"
			if exchanged {
				current, pending = "old", "new"
			}
			if cut == "previous-edit" {
				previous = "alt"
			}
			if cut == "displaced-edit" {
				pending = "alt"
			}
			evidence := func(base string) {
				t.Helper()
				expectCheckpointFile(t, filepath.Join(base, "current/modified"), current)
				expectCheckpointFile(t, filepath.Join(base, "pending/modified"), pending)
				expectCheckpointFile(t, filepath.Join(base, "previous/modified"), previous)
				expectCheckpointFile(t, filepath.Join(base, "undo-v1"), receipt)
				if cut == "receipt-conflict" {
					expectCheckpointFile(t, filepath.Join(base, "undo-v1.next"), "held")
				}
			}
			evidence(f.work)
			must(t, w.lease.Close())
			l := f.lease(t)
			if run, err := l.PrepareCheckpointWorkspace(f.source, f.files); run != nil || err == nil {
				t.Fatal("ordinary resume adopted interrupted staging")
			}
			must(t, l.Close())
			state := inspection(t, f.v, sessionA)
			if state.State != "recovery" {
				t.Fatalf("interrupted restore reported as %s", state.State)
			}
			release, err := f.v.Manage(t.Context(), "release", sessionA, state.Revision)
			must(t, err)
			archive := inspection(t, f.v, release.Archive)
			if archive.State != "archive" {
				t.Fatal("workspace evidence was not archived")
			}
			_, err = f.v.Manage(t.Context(), "restore", release.Archive, archive.Revision)
			must(t, err)
			evidence(filepath.Join(f.v.path, "archives", release.Archive, "control/workspace"))
			if inspection(t, f.v, release.Archive).Revision != archive.Revision {
				t.Fatal("maintenance restore changed archived evidence")
			}

			reopened := f.prepare(t)
			expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), current)
			present, absent, value := "created", "removed", "persisted edit"
			if exchanged {
				present, absent, value = "removed", "created", "old"
			}
			expectCheckpointFile(t, filepath.Join(f.work, "current", present), value)
			for _, name := range []string{"current/" + absent, "pending", "previous", "undo-v1", "undo-v1.next"} {
				if _, err := reopened.root.Lstat(name); !os.IsNotExist(err) {
					t.Fatalf("maintenance imported %s: %v", name, err)
				}
			}
			info, err := reopened.root.Stat("current/mode")
			must(t, err)
			if info.Mode() != 0700 {
				t.Fatal("maintenance adopted previous instead of named current")
			}
		})
	}
}

func TestCheckpointRemoveStageRefusesReplacement(t *testing.T) {
	f, w, _ := reviewedCheckpointTest(t)
	_, target, _ := stageRecoveryTest(t, w)
	must(t, w.root.Rename("pending", "held"))
	must(t, w.root.Mkdir("pending", 0700))
	must(t, os.WriteFile(filepath.Join(f.work, "pending/other"), []byte("replacement"), 0600))
	if err := w.removeStage(target); !errors.Is(err, ErrRecovery) {
		t.Fatalf("staging replacement not refused: %v", err)
	}
	expectCheckpointFile(t, filepath.Join(f.work, "pending/other"), "replacement")
	expectCheckpointFile(t, filepath.Join(f.work, "held/removed"), "old")
	expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "new")
}

func TestCheckpointRestorePublicationFailure(t *testing.T) {
	f, w, review := reviewedCheckpointTest(t)
	old := w.history.revision
	q := CheckpointSelection{Revision: review.Revision, Files: []string{review.Changes[2].ID}, Confirm: true}
	policy := allowCheckpointTest
	calls := 0
	// Test-only fault at the last policy check, after staging has passed
	// validation. Only receipt publication should observe the collision.
	policy.Revision = func(ctx context.Context) (string, error) {
		version, err := allowCheckpointTest.Revision(ctx)
		calls++
		if calls == 3 {
			expectCheckpointFile(t, filepath.Join(f.work, "pending/modified"), "old")
			must(t, os.WriteFile(filepath.Join(f.work, "undo-v1.next"), []byte("held"), 0600))
		}
		return version, err
	}
	got, err := w.RestoreCheckpoint(t.Context(), policy, q)
	if calls != 3 || !errors.Is(err, ErrRecovery) || got.Revision != "" || len(got.Restored) != 0 {
		t.Fatalf("publication failure acknowledged a restore or lost recovery state: %v", err)
	}
	expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "old")
	expectCheckpointFile(t, filepath.Join(f.work, "pending/modified"), "new")
	expectCheckpointFile(t, filepath.Join(f.work, "undo-v1"), old)
	expectCheckpointFile(t, filepath.Join(f.work, "undo-v1.next"), "held")
	if !w.poisoned {
		t.Fatal("uncertain publication left a usable workspace")
	}
	seed, err := w.Seed()
	if seed != nil {
		seed.Close()
		t.Fatal("poisoned workspace exported a seed")
	}
	if !errors.Is(err, ErrRecovery) {
		t.Fatalf("seed after publication failure: %v", err)
	}
	if r, err := w.ReviewCheckpoint(t.Context(), allowCheckpointTest); !errors.Is(err, ErrRecovery) || r.Revision != "" || len(r.Changes) != 0 {
		t.Fatalf("review after publication failure: %v", err)
	}
}

func TestCheckpointRestoreUnselectedConflict(t *testing.T) {
	for _, kind := range []string{"previous-content", "current-mode", "unchanged-mode"} {
		t.Run(kind, func(t *testing.T) {
			f, w, r := reviewedCheckpointTest(t)
			q := CheckpointSelection{Revision: r.Revision, Files: []string{r.Changes[2].ID}, Confirm: true}
			switch kind {
			case "previous-content":
				must(t, os.WriteFile(filepath.Join(f.work, "previous/removed"), []byte("alt"), 0600))
			case "current-mode":
				must(t, os.Chmod(filepath.Join(f.work, "current/mode"), 0600))
			case "unchanged-mode":
				must(t, os.Chmod(filepath.Join(f.work, "current/unchanged"), 0700))
			}
			before, err := f.v.snapshot(t.Context(), w.lease.control)
			must(t, err)
			got, err := w.RestoreCheckpoint(t.Context(), allowCheckpointTest, q)
			if !errors.Is(err, ErrStale) || got.Revision != "" || len(got.Restored) != 0 {
				t.Fatalf("unselected change did not invalidate the entire selection: %v", err)
			}
			after, err := f.v.snapshot(t.Context(), w.lease.control)
			must(t, err)
			if before.revision != after.revision {
				t.Fatal("conflict changed the slot")
			}
			expectCheckpointFile(t, filepath.Join(f.work, "current/modified"), "new")
		})
	}
}
