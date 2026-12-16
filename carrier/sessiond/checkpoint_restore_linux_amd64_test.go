//go:build linux && amd64

package sessiond

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
)

// Construct arbitrary pairs with the real projection, exchange and receipt.
// The public API tests exercise the independent tmpfs handoff as well.
func checkpointFixture(t *testing.T, limits ProvisionLimits, before, after map[string]string) (checkpointTest, *WorkspaceRun) {
	t.Helper()
	v, err := OpenVault(vault(t), limits)
	must(t, err)
	t.Cleanup(func() { v.Close() })
	source, err := os.Open(vault(t))
	must(t, err)
	t.Cleanup(func() { source.Close() })
	put := func(root, name, data string) {
		file := filepath.Join(root, name)
		must(t, os.MkdirAll(filepath.Dir(file), 0700))
		must(t, os.WriteFile(file, []byte(data), 0600))
	}
	f := checkpointTest{v: v, source: source, work: filepath.Join(v.path, "slots", sessionA, "control/workspace")}
	for name, data := range before {
		put(source.Name(), name, data)
		f.files = append(f.files, name)
	}
	w := f.prepare(t)
	must(t, w.root.Mkdir("pending", 0700))
	for name, data := range after {
		put(filepath.Join(f.work, "pending"), name, data)
	}
	parent, err := w.root.Open(".")
	must(t, err)
	defer parent.Close()
	dir, err := w.root.Open("pending")
	must(t, err)
	defer dir.Close()
	must(t, w.exchangeGeneration(parent, dir))
	must(t, w.publishCheckpoint(parent))
	must(t, w.lease.Close())
	return f, f.prepare(t)
}

func pickCheckpoint(t *testing.T, w *WorkspaceRun, names ...string) CheckpointSelection {
	t.Helper()
	r, err := w.ReviewCheckpoint(t.Context(), allowCheckpointTest)
	must(t, err)
	q := CheckpointSelection{Revision: r.Revision, Confirm: true}
	for _, name := range names {
		for _, row := range r.Changes {
			if row.Path == name {
				q.Files = append(q.Files, row.ID)
			}
		}
	}
	if len(q.Files) != len(names) {
		t.Fatal("missing change")
	}
	return q
}

func TestCheckpointReviewBoundaries(t *testing.T) {
	limits := provisionLimits()
	limits.Workspace.Entries = 300
	limits.Workspace.Bytes = 256 << 10
	before := map[string]string{"flip": "base", "other/x": "leaf"}
	after := map[string]string{"flip/x": "leaf", "other": "base", ".hidden": "masked", "keys.pem": "masked", "profiles.json": "masked", "broken": string([]byte{0xff}), "binary": "\x00", "big": strings.Repeat("x", maxReviewFile+1), "lines": strings.Repeat("z\n", 8193), "safe": "a\rb\t\x1b"}
	_, w := checkpointFixture(t, limits, before, after)
	r, err := w.ReviewCheckpoint(t.Context(), checkpointPolicyTest(func(_ context.Context, name string) (bool, error) {
		if strings.Contains(name, "hidden") || name == "keys.pem" || name == "profiles.json" {
			t.Fatal("protected path reached callback")
		}
		return true, nil
	}))
	must(t, err)
	if r.Blocked != 11 || len(r.Changes) != 1 || r.Changes[0].Path != "safe" {
		t.Fatalf("blocked %d visible %d", r.Blocked, len(r.Changes))
	}
	if !strings.Contains(r.Changes[0].Diff, "a\\rb\\t\\u{1b}") || !strings.Contains(r.Changes[0].Diff, "No newline at end of file") {
		t.Fatal("unsafe or incomplete preview")
	}
	data, err := json.Marshal(r)
	must(t, err)
	if strings.Contains(string(data), "masked") {
		t.Fatal("blocked data escaped")
	}
	files := map[string]string{}
	for i := 0; i <= maxChanges; i++ {
		files[fmt.Sprintf("file%d", i)] = "x"
	}
	_, busy := checkpointFixture(t, limits, nil, files)
	if result, err := busy.ReviewCheckpoint(t.Context(), allowCheckpointTest); !errors.Is(err, ErrCapacity) || len(result.Changes) != 0 {
		t.Fatal("truncated review accepted")
	}
}

func TestCheckpointReviewBudget(t *testing.T) {
	limits := provisionLimits()
	limits.Workspace.Bytes = maxDiff
	after := map[string]string{}
	for _, name := range []string{"a", "b", "c", "d"} {
		after[name] = strings.Repeat(name, maxReviewFile)
	}
	_, w := checkpointFixture(t, limits, nil, after)
	r, err := w.ReviewCheckpoint(t.Context(), allowCheckpointTest)
	must(t, err)
	// Three complete diffs fit, including the headers. The fourth must
	// disappear entirely, even when its text alone fits the file limit.
	if len(r.Changes) != 3 || r.Blocked != 1 {
		t.Fatal("wrong number of complete previews")
	}
	total := 0
	for i, row := range r.Changes {
		if row.Path != []string{"a", "b", "c"}[i] || !strings.Contains(row.Diff, after[row.Path]) {
			t.Fatal("preview was truncated or order changed")
		}
		total += len(row.Diff)
	}
	if total > maxDiff {
		t.Fatal("excessive diff output")
	}
}

func TestCheckpointNoHistory(t *testing.T) {
	f := newCheckpointTest(t)
	w := f.prepare(t)
	r, err := w.ReviewCheckpoint(t.Context(), allowCheckpointTest)
	must(t, err)
	if len(r.Changes) != 0 || r.Revision != "" || r.Blocked != 0 {
		t.Fatal("invented a review without a checkpoint")
	}
	q := CheckpointSelection{Confirm: true, Files: []string{"unknown"}}
	if _, err := w.RestoreCheckpoint(t.Context(), allowCheckpointTest, q); !errors.Is(err, ErrStale) {
		t.Fatalf("restore without history: %v", err)
	}
}

func TestCheckpointRestoreQuota(t *testing.T) {
	for _, kind := range []string{"exact", "peak-bytes", "peak-entries", "image-bytes", "image-entries"} {
		t.Run(kind, func(t *testing.T) {
			limits := provisionLimits()
			before := map[string]string{"a": "aa", "b": "bb", "c": "cc"}
			after := map[string]string{"a": "aa", "b": "dd", "d": "dd"}
			// Three four-entry trees of six bytes each.
			limits.Workspace.Entries = 6
			limits.Workspace.Bytes = 9
			selection := "b"
			switch kind {
			case "peak-bytes":
				limits.Workspace.Bytes--
			case "peak-entries":
				limits.Workspace.Entries--
			case "image-bytes", "image-entries":
				before = map[string]string{"x": "abcdef"}
				after = map[string]string{"y": "uvwxyz"}
				selection = "x"
				if kind == "image-entries" {
					limits.Workspace.Bytes = 64
					limits.Workspace.Entries = 2
				}
			}
			f, w := checkpointFixture(t, limits, before, after)
			q := pickCheckpoint(t, w, selection)
			original, err := f.v.snapshot(t.Context(), w.lease.control)
			must(t, err)
			_, err = w.RestoreCheckpoint(t.Context(), allowCheckpointTest, q)
			if kind == "exact" {
				must(t, err)
				expectCheckpointFile(t, filepath.Join(f.work, "current/b"), "bb")
				return
			}
			if !errors.Is(err, ErrCapacity) {
				t.Fatalf("expected capacity refusal, got %v", err)
			}
			actual, err := f.v.snapshot(t.Context(), w.lease.control)
			must(t, err)
			if actual.revision != original.revision {
				t.Fatal("quota refusal wrote to the slot")
			}
		})
	}
}

func TestCheckpointRestoreParents(t *testing.T) {
	limits := provisionLimits()
	limits.Workspace.Entries = 30
	f, w := checkpointFixture(t, limits, map[string]string{"nested/pkg/code": "base", "nested/pkg/omitted": "other"}, map[string]string{"foreign/keep": "value", "binary": "\x00data"})
	q := pickCheckpoint(t, w, "nested/pkg/code")
	_, err := w.RestoreCheckpoint(t.Context(), allowCheckpointTest, q)
	must(t, err)
	for name, data := range map[string]string{"nested/pkg/code": "base", "foreign/keep": "value", "binary": "\x00data"} {
		expectCheckpointFile(t, filepath.Join(f.work, "current", name), data)
	}
	if _, err = w.root.Lstat("current/nested/pkg/omitted"); !os.IsNotExist(err) {
		t.Fatal("copied an unselected sibling")
	}
	if _, err = w.RestoreCheckpoint(t.Context(), allowCheckpointTest, q); !errors.Is(err, ErrStale) {
		t.Fatal("stale confirmation replayed")
	}
}

func TestCheckpointRestoreLateConflict(t *testing.T) {
	for _, kind := range []string{"policy", "current", "previous", "pending", "canceled", "receipt", "binding", "extra"} {
		t.Run(kind, func(t *testing.T) {
			f, w := checkpointFixture(t, provisionLimits(), map[string]string{"a": "base", "b": "keep"}, map[string]string{"a": "next", "b": "keep"})
			q := pickCheckpoint(t, w, "a")
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			called := 0
			policy := func(context.Context, string) (bool, error) {
				called++
				if called == 2 {
					switch kind {
					case "policy":
						return false, nil
					case "current", "previous", "pending":
						must(t, os.WriteFile(filepath.Join(f.work, kind, "b"), []byte("late"), 0600))
					case "canceled":
						cancel()
					case "receipt":
						must(t, os.WriteFile(filepath.Join(f.work, checkpointReceipt), make([]byte, 96), 0600))
					case "binding":
						must(t, os.WriteFile(filepath.Join(f.work, "binding.json"), nil, 0600))
					case "extra":
						must(t, os.Mkdir(filepath.Join(f.work, "extra"), 0700))
					}
				}
				return true, nil
			}
			result, err := w.RestoreCheckpoint(ctx, checkpointPolicyTest(policy), q)
			if err == nil || called != 2 || len(result.Restored) != 0 {
				t.Fatal("late conflict not refused")
			}
			expectCheckpointFile(t, filepath.Join(f.work, "current/a"), "next")
			if kind == "current" {
				expectCheckpointFile(t, filepath.Join(f.work, "current/b"), "late")
			}
			if _, err = w.root.Lstat("pending"); !os.IsNotExist(err) {
				t.Fatal("staging left behind")
			}
		})
	}
}

func TestCheckpointPolicyRevision(t *testing.T) {
	for _, step := range []string{"missing", "empty", "error", "review", "before", "during", "last", "catalog"} {
		t.Run(step, func(t *testing.T) {
			f, w := checkpointFixture(t, provisionLimits(), map[string]string{"a": "base"}, map[string]string{"a": "next"})
			q := pickCheckpoint(t, w, "a")
			calls := 0
			policy := allowCheckpointTest
			policy.Revision = func(context.Context) (string, error) {
				calls++
				switch step {
				case "empty":
					return "", nil
				case "error":
					return "", errors.New("unavailable")
				case "before":
					return "rules-2", nil
				case "during", "review":
					if calls >= 2 {
						if _, err := w.root.Lstat("pending"); !os.IsNotExist(err) {
							t.Fatal("staged before verifying the common policy revision")
						}
						return "rules-2", nil
					}
				case "last":
					if calls >= 3 {
						return "rules-2", nil
					}
				}
				return "rules-1", nil
			}
			if step == "missing" {
				policy.Revision = nil
			}
			if step == "catalog" {
				must(t, w.EnableCatalog())
			}
			if step == "review" {
				r, err := w.ReviewCheckpoint(t.Context(), policy)
				if !errors.Is(err, ErrStale) || len(r.Changes) > 0 {
					t.Fatal("mixed review epochs")
				}
			} else {
				result, err := w.RestoreCheckpoint(t.Context(), policy, q)
				if err == nil || len(result.Restored) > 0 {
					t.Fatal("stale policy accepted")
				}
				if step == "during" {
					if _, err := w.root.Lstat("pending"); !os.IsNotExist(err) {
						t.Fatal("early refusal left pending")
					}
				}
			}
			expectCheckpointFile(t, filepath.Join(f.work, "current/a"), "next")
		})
	}
}

func TestCheckpointParentGrant(t *testing.T) {
	f, w := checkpointFixture(t, provisionLimits(), map[string]string{"x/y/file": "base"}, nil)
	r, err := w.ReviewCheckpoint(t.Context(), allowCheckpointTest)
	must(t, err)
	if len(r.Changes) != 1 || !slices.Equal(r.Changes[0].CreateParents, []string{"x", "x/y"}) {
		t.Fatal("missing parent plan")
	}
	for _, policy := range []CheckpointPolicy{
		{
			Revision: allowCheckpointTest.Revision,
			Allow:    func(context.Context, string) (bool, error) { return false, nil },
			CreateDirectory: func(context.Context, string) (bool, error) {
				t.Fatal("parent grant requested for a denied file")
				return true, nil
			},
		},
		{Revision: allowCheckpointTest.Revision, Allow: allowCheckpointFile},
		{Revision: allowCheckpointTest.Revision, Allow: allowCheckpointFile, CreateDirectory: func(_ context.Context, name string) (bool, error) { return name != "x", nil }},
	} {
		hidden, err := w.ReviewCheckpoint(t.Context(), policy)
		must(t, err)
		if hidden.Blocked != 1 || len(hidden.Changes) != 0 {
			t.Fatal("missing grant disclosed proposal")
		}
		if _, err = w.RestoreCheckpoint(t.Context(), policy, CheckpointSelection{Revision: r.Revision, Files: []string{r.Changes[0].ID}, Confirm: true}); err == nil {
			t.Fatal("parent created without permission")
		}
	}
	if _, err := os.Stat(filepath.Join(f.work, "current/x")); !os.IsNotExist(err) {
		t.Fatal("created a refused parent")
	}
}

func TestCheckpointStorageError(t *testing.T) {
	for _, err := range []error{syscall.ENOSPC, syscall.EDQUOT} {
		if !errors.Is(restoreStorageError(os.NewSyscallError("write", err)), ErrCapacity) {
			t.Fatal("physical capacity classified as a conflict")
		}
	}
	if !errors.Is(restoreStorageError(syscall.EIO), ErrRecovery) {
		t.Fatal("I/O failure classified as a conflict")
	}
}
