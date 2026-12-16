//go:build linux && amd64

package sessiond

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func allowCheckpointFile(context.Context, string) (bool, error) { return true, nil }
func checkpointPolicyTest(allow func(context.Context, string) (bool, error)) CheckpointPolicy {
	return CheckpointPolicy{Revision: func(context.Context) (string, error) { return "rules-1", nil }, Allow: allow, CreateDirectory: allowCheckpointFile}
}

var allowCheckpointTest = checkpointPolicyTest(allowCheckpointFile)

func reviewedCheckpointTest(t *testing.T) (checkpointTest, *WorkspaceRun, CheckpointReview) {
	t.Helper()
	f := newCheckpointTest(t)
	w := f.prepare(t)
	publishCheckpointTest(t, w, true)
	must(t, w.lease.Close())
	w = f.prepare(t)
	r, err := w.ReviewCheckpoint(t.Context(), allowCheckpointTest)
	must(t, err)
	if len(r.Changes) != 4 || r.Blocked != 0 {
		t.Fatalf("got %d changes, %d blocked", len(r.Changes), r.Blocked)
	}
	return f, w, r
}

func TestCheckpointReviewAndPolicy(t *testing.T) {
	f, w, review := reviewedCheckpointTest(t)
	if _, err := hex.DecodeString(review.Revision); err != nil || len(review.Revision) != 96 {
		t.Fatal("invalid review revision")
	}
	want := []struct {
		path, kind        string
		current, previous os.FileMode
		removed, added    string
	}{
		{"created", "delete", 0700, 0, "persisted edit", ""},
		{"mode", "modify", 0700, 0600, "", ""},
		{"modified", "modify", 0700, 0600, "new", "old"},
		{"removed", "add", 0, 0600, "", "old"},
	}
	ids := map[string]bool{}
	for i, item := range want {
		c := review.Changes[i]
		if c.Path != item.path || c.Kind != item.kind || c.CurrentMode != item.current || c.PreviousMode != item.previous {
			t.Fatalf("wrong path, kind or modes for change %d", i)
		}
		if c.ID == "" || c.ID == c.Path || ids[c.ID] {
			t.Fatalf("missing, non-opaque or duplicate ID at change %d", i)
		}
		ids[c.ID] = true
		if item.removed != "" && !strings.Contains(c.Diff, "\n-"+item.removed+"\n") ||
			item.added != "" && !strings.Contains(c.Diff, "\n+"+item.added+"\n") {
			t.Fatalf("unexpected restore direction for %s", item.path)
		}
	}

	before, err := f.v.snapshot(t.Context(), w.lease.control)
	must(t, err)
	filtered, err := w.ReviewCheckpoint(t.Context(), checkpointPolicyTest(func(_ context.Context, path string) (bool, error) {
		return path != "created", nil
	}))
	must(t, err)
	if filtered.Blocked != 1 || len(filtered.Changes) != 3 {
		t.Fatal("review did not separate the refused change")
	}
	for i, change := range filtered.Changes {
		if change.Path != want[i+1].path {
			t.Fatal("filtered review lost path ordering")
		}
	}
	body, err := json.Marshal(filtered)
	must(t, err)
	for _, hidden := range []string{"created", "persisted edit", review.Changes[0].ID} {
		if strings.Contains(string(body), hidden) {
			t.Fatal("serialized review revealed a refused change")
		}
	}
	if r, err := w.ReviewCheckpoint(t.Context(), CheckpointPolicy{}); err == nil || len(r.Changes) != 0 {
		t.Fatal("nil policy admitted a review")
	}
	fault := func(_ context.Context, path string) (bool, error) {
		if path == "removed" {
			return false, errors.New("unavailable policy")
		}
		return true, nil
	}
	if r, err := w.ReviewCheckpoint(t.Context(), checkpointPolicyTest(fault)); err == nil || len(r.Changes) != 0 {
		t.Fatal("policy error yielded a partial review")
	}
	after, err := f.v.snapshot(t.Context(), w.lease.control)
	must(t, err)
	if before.revision != after.revision {
		t.Fatal("read-only review changed the slot")
	}
}

func restoreCheckpointTest(t *testing.T, w *WorkspaceRun, review CheckpointReview, ids ...string) {
	t.Helper()
	files := slices.Clone(ids)
	result, err := w.RestoreCheckpoint(t.Context(), allowCheckpointTest, CheckpointSelection{Revision: review.Revision, Files: files, Confirm: true})
	must(t, err)
	if len(result.Restored) != len(ids) || len(result.Revision) != 96 || result.Revision == review.Revision {
		t.Fatal("restore did not issue a fresh revision and complete receipt")
	}
	for _, id := range ids {
		if !slices.Contains(result.Restored, id) {
			t.Fatal("restore receipt missing selected change")
		}
	}
	preview, err := w.PreviewCheckpoint(t.Context())
	must(t, err)
	if preview.Revision != result.Revision {
		t.Fatal("lease still refers to the previous revision")
	}
	seed, err := w.Seed()
	must(t, err)
	defer seed.Close()
	current, err := w.root.Stat("current")
	must(t, err)
	held, err := seed.Stat()
	must(t, err)
	if !os.SameFile(current, held) {
		t.Fatal("next worker would receive a stale seed")
	}
}

func TestCheckpointRestoreSelection(t *testing.T) {
	f, w, r := reviewedCheckpointTest(t)
	// Give the host file a third value. Neither restore may import or overwrite it.
	host := filepath.Join(f.source.Name(), "modified")
	must(t, os.WriteFile(host, []byte("human"), 0600))
	restoreCheckpointTest(t, w, r, r.Changes[2].ID, r.Changes[0].ID)
	must(t, w.lease.Close())
	w = f.prepare(t)
	current := filepath.Join(f.work, "current")
	for _, name := range []string{"created", "removed"} {
		if _, err := w.root.Lstat("current/" + name); !os.IsNotExist(err) {
			t.Fatalf("unexpected %s after partial restore", name)
		}
	}
	expectCheckpointFile(t, filepath.Join(current, "modified"), "old")
	for name, mode := range map[string]os.FileMode{"modified": 0600, "mode": 0700} {
		info, err := w.root.Stat("current/" + name)
		must(t, err)
		if info.Mode() != mode {
			t.Fatalf("wrong mode on %s after partial restore", name)
		}
	}
	expectCheckpointFile(t, host, "human")
	next, err := w.ReviewCheckpoint(t.Context(), allowCheckpointTest)
	must(t, err)
	if len(next.Changes) != 2 || next.Changes[0].Path != "mode" || next.Changes[1].Path != "removed" || next.Blocked != 0 {
		t.Fatal("review did not preserve the two unselected changes")
	}
	restoreCheckpointTest(t, w, next, next.Changes[0].ID, next.Changes[1].ID)
	must(t, w.lease.Close())
	w = f.prepare(t)
	done, err := w.ReviewCheckpoint(t.Context(), allowCheckpointTest)
	must(t, err)
	if len(done.Changes) != 0 || done.Blocked != 0 {
		t.Fatal("restored workspace still has outstanding changes")
	}
	for _, name := range f.files {
		expectCheckpointFile(t, filepath.Join(current, name), "old")
		info, err := w.root.Stat("current/" + name)
		must(t, err)
		if info.Mode() != 0600 {
			t.Fatalf("did not restore exact mode on %s", name)
		}
	}
	expectCheckpointFile(t, host, "human")
}

func TestCheckpointRestoreRefusals(t *testing.T) {
	for _, kind := range []string{"path", "unknown", "duplicate", "empty", "empty-id", "unconfirmed", "revision", "revoked", "no-policy", "seed-exported", "edited", "unselected-edit"} {
		t.Run(kind, func(t *testing.T) {
			f, w, r := reviewedCheckpointTest(t)
			// A valid first ID must not take effect when the second fails.
			q := CheckpointSelection{Revision: r.Revision, Confirm: true, Files: []string{r.Changes[0].ID, r.Changes[2].ID}}
			policy := allowCheckpointTest
			switch kind {
			case "path":
				q.Files[1] = r.Changes[2].Path
			case "unknown":
				q.Files[1] = strings.Repeat("0", len(q.Files[1]))
			case "duplicate":
				q.Files[1] = q.Files[0]
			case "empty":
				q.Files = nil
			case "empty-id":
				q.Files[1] = ""
			case "unconfirmed":
				q.Confirm = false
			case "revision":
				q.Revision = strings.Repeat("0", 96)
				policy.Revision = func(context.Context) (string, error) {
					if _, err := w.root.Lstat("pending"); !os.IsNotExist(err) {
						t.Fatal("stale confirmation reached staging")
					}
					return "rules-1", nil
				}
			case "revoked":
				policy.Allow = func(_ context.Context, path string) (bool, error) { return path != "modified", nil }
			case "no-policy":
				policy = CheckpointPolicy{}
			case "seed-exported":
				seed, err := w.Seed()
				must(t, err)
				defer seed.Close()
			case "edited", "unselected-edit":
				name := "modified"
				if kind == "unselected-edit" {
					name = "unchanged"
				}
				must(t, os.WriteFile(filepath.Join(f.work, "current", name), []byte("alt"), 0600))
			}
			before, err := f.v.snapshot(t.Context(), w.lease.control)
			must(t, err)
			got, err := w.RestoreCheckpoint(t.Context(), policy, q)
			if err == nil || len(got.Restored) != 0 {
				t.Fatal("invalid selection accepted or partially applied")
			}
			if (kind == "revision" || kind == "edited" || kind == "unselected-edit") && !errors.Is(err, ErrStale) {
				t.Fatalf("expected stale review refusal, got %v", err)
			}
			after, err := f.v.snapshot(t.Context(), w.lease.control)
			must(t, err)
			if before.revision != after.revision {
				t.Fatal("refusal changed the slot")
			}
		})
	}
}

func TestCheckpointReviewAndRestoreLease(t *testing.T) {
	f, w, r := reviewedCheckpointTest(t)
	q := CheckpointSelection{Revision: r.Revision, Files: []string{r.Changes[0].ID}, Confirm: true}
	refuse := func(ctx context.Context, w *WorkspaceRun, want error) {
		t.Helper()
		if got, err := w.ReviewCheckpoint(ctx, allowCheckpointTest); !errors.Is(err, want) || len(got.Changes) != 0 {
			t.Fatalf("review: want %v, got %v", want, err)
		}
		if result, err := w.RestoreCheckpoint(ctx, allowCheckpointTest, q); !errors.Is(err, want) || len(result.Restored) != 0 {
			t.Fatalf("restore: want %v, got %v", want, err)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	refuse(ctx, w, context.Canceled)
	func() {
		w.lease.running = true
		defer func() { w.lease.running = false }()
		refuse(t.Context(), w, ErrBusy)
	}()
	for _, marker := range []string{"control/active", "data/.pending-transcript"} {
		name := filepath.Join(f.v.path, "slots", sessionA, marker)
		must(t, os.WriteFile(name, nil, 0600))
		refuse(t.Context(), w, ErrRecovery)
		must(t, os.Remove(name))
	}
	must(t, w.lease.Close())
	refuse(t.Context(), w, ErrClosed)

	_, _, legacy := preparedWorkspace(t)
	refuse(t.Context(), legacy, ErrUnsafe)
}
