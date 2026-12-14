//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

// Use the real seed projection and emulate the post-reap exchange. The separate
// public CLI/GUI test exercises checkpoint publication with a live worker.
func reviewFixture(t *testing.T) (*Vault, TaskReviewRequest, string) {
	t.Helper()
	root, project := vault(t), vault(t)
	v, err := OpenVault(root, provisionLimits())
	must(t, err)
	t.Cleanup(func() { v.Close() })
	q := TaskReviewRequest{Project: project, ID: "task-" + strings.Repeat("c", 59), Selection: []string{"code.txt", "remove.txt", "keep.txt"}, Action: "review"}
	for _, name := range q.Selection {
		must(t, os.WriteFile(filepath.Join(project, name), []byte("first\nold\nlast\n"), 0640))
	}
	held, err := os.Open(project)
	must(t, err)
	defer held.Close()
	lease, _, err := v.AcquireFresh(q.ID)
	must(t, err)
	_, err = lease.PrepareTaskWorkspace(held, q.Selection, q.ID)
	must(t, err)
	must(t, lease.Close())
	work := filepath.Join(root, "slots", q.ID, "control/workspace")
	result := filepath.Join(work, "current")
	must(t, os.Rename(result, filepath.Join(work, "baseline")))
	must(t, os.Mkdir(result, 0700))
	for name, body := range map[string]string{"code.txt": "first\nedited\nlast\n", "keep.txt": "first\nold\nlast\n", "new.txt": "add me"} {
		must(t, os.WriteFile(filepath.Join(result, name), []byte(body), 0640))
	}
	meta := q
	meta.Action = "paths"
	report, err := v.ReviewTask(t.Context(), meta)
	must(t, err)
	q.Access.Digests = []string{"absent", "absent", "absent", "absent", "absent"}
	for _, c := range report.Changes {
		if c.Diff != "" {
			t.Fatal("preview before authorization")
		}
		q.Access.Allowed = append(q.Access.Allowed, c.ID)
	}
	return v, q, work
}
func reviewed(t *testing.T, v *Vault, q TaskReviewRequest) TaskReview {
	t.Helper()
	report, err := v.ReviewTask(context.Background(), q)
	must(t, err)
	if report.Status != "review" || len(report.Revision) != 64 {
		t.Fatal(report)
	}
	return report
}
func choose(q TaskReviewRequest, r TaskReview, action string, indices ...int) TaskReviewRequest {
	q.Revision = r.Revision
	q.Action = action
	q.Confirm = true
	for _, i := range indices {
		q.Files = append(q.Files, r.Changes[i].ID)
	}
	return q
}
func taskText(t *testing.T, q TaskReviewRequest, name, want string) {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(q.Project, name))
	must(t, err)
	if string(data) != want {
		t.Fatalf("%s changed unexpectedly", name)
	}
}

func TestReviewTaskSelectiveApplyAndUndo(t *testing.T) {
	v, q, work := reviewFixture(t)
	report := reviewed(t, v, q)
	if len(report.Changes) != 3 || report.Changes[0].Path != "code.txt" || report.Changes[0].Kind != "modify" ||
		!strings.Contains(report.Changes[0].Diff, "-old\n+edited\n") || report.Changes[1].Kind != "add" ||
		!strings.Contains(report.Changes[1].Diff, "No newline") || report.Changes[2].Kind != "delete" {
		t.Fatal(report)
	}
	taskText(t, q, "code.txt", "first\nold\nlast\n")
	request := choose(q, report, "apply", 0, 1)
	stale := request
	stale.Revision = strings.Repeat("0", 64)
	if _, err := v.ReviewTask(t.Context(), stale); !errors.Is(err, ErrStale) {
		t.Fatal("unreviewed revision accepted", err)
	}
	applied, err := v.ReviewTask(t.Context(), request)
	must(t, err)
	if applied.Status != "complete" || len(applied.Completed) != 2 {
		t.Fatal(applied)
	}
	taskText(t, q, "code.txt", "first\nedited\nlast\n")
	taskText(t, q, "new.txt", "add me")
	taskText(t, q, "remove.txt", "first\nold\nlast\n")
	if _, err = v.ReviewTask(t.Context(), request); !errors.Is(err, ErrStale) {
		t.Fatal("stale revision admitted", err)
	}
	root := v.path
	must(t, v.Close())
	v, err = OpenVault(root, provisionLimits())
	must(t, err)
	defer v.Close()
	after := reviewed(t, v, q)
	if after.Changes[0].State != "undo" || after.Changes[1].State != "undo" || after.Changes[2].State != "apply" {
		t.Fatal(after)
	}
	undone, err := v.ReviewTask(t.Context(), choose(q, after, "undo", 1, 0))
	must(t, err)
	if undone.Status != "complete" || len(undone.Completed) != 2 {
		t.Fatal(undone)
	}
	taskText(t, q, "code.txt", "first\nold\nlast\n")
	if _, err = os.Stat(filepath.Join(q.Project, "new.txt")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	report = reviewed(t, v, q)
	if report.Changes[0].LastAction != "undo" || report.Changes[1].LastAction != "undo" {
		t.Fatal("missing undo receipt")
	}
	deleted, err := v.ReviewTask(t.Context(), choose(q, report, "apply", 2))
	must(t, err)
	if deleted.Status != "complete" {
		t.Fatal(deleted)
	}
	if _, err = os.Stat(filepath.Join(q.Project, "remove.txt")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(work, "baseline/remove.txt")); err != nil {
		t.Fatal(err)
	}
	inspect, err := v.Manage(t.Context(), "inspect", q.ID, "")
	must(t, err)
	archived, err := v.Manage(t.Context(), "release", q.ID, inspect.Reservations[0].Revision)
	must(t, err)
	q.ID = archived.Archive
	report = reviewed(t, v, q)
	undone, err = v.ReviewTask(t.Context(), choose(q, report, "undo", 2))
	must(t, err)
	if undone.Status != "complete" {
		t.Fatal(undone)
	}
	taskText(t, q, "remove.txt", "first\nold\nlast\n")
}

func TestReviewTaskRejectsConflictsBeforeAnyWrite(t *testing.T) {
	v, q, _ := reviewFixture(t)
	r := reviewed(t, v, q)
	f := filepath.Join(q.Project, "code.txt")
	must(t, os.WriteFile(f, []byte("human"), 0600))
	if _, err := v.ReviewTask(t.Context(), choose(q, r, "apply", 1, 0)); !errors.Is(err, ErrStale) {
		t.Fatal("stale edit", err)
	}
	r = reviewed(t, v, q)
	if r.Changes[0].State != "conflict" || strings.Contains(r.Changes[0].Diff, "human") {
		t.Fatal("host data in review", r)
	}
	if _, err := v.ReviewTask(t.Context(), choose(q, r, "apply", 1, 0)); !errors.Is(err, ErrStale) {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(q.Project, "new.txt")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	applied, err := v.ReviewTask(t.Context(), choose(q, r, "apply", 1))
	must(t, err)
	if applied.Status != "complete" {
		t.Fatal(applied)
	}
	before := reviewed(t, v, q)
	name := filepath.Join(q.Project, "new.txt")
	must(t, os.WriteFile(name, []byte("human edit"), 0600))
	if _, err = v.ReviewTask(t.Context(), choose(q, before, "undo", 1)); !errors.Is(err, ErrStale) {
		t.Fatal(err)
	}
	must(t, os.WriteFile(name, []byte("add me"), 0600))
	if reviewed(t, v, q).Changes[1].State != "conflict" {
		t.Fatal("mere byte equality authorized undo")
	}
	taskText(t, q, "code.txt", "human")
}

func TestReviewTaskRequiresExactAuthority(t *testing.T) {
	v, q, work := reviewFixture(t)
	r := reviewed(t, v, q)
	invalid := choose(q, r, "apply", 0)
	invalid.Confirm = false
	other := q
	other.Project = vault(t)
	selection := q
	selection.Selection = q.Selection[1:]
	forged := choose(q, r, "apply", 0)
	forged.Files = []string{"code.txt"}
	for _, bad := range []TaskReviewRequest{invalid, other, selection, forged, choose(q, r, "apply"), choose(q, r, "apply", 0, 0), choose(q, r, "undo", 0), choose(q, r, "review", 0), choose(q, r, "merge", 0)} {
		if _, err := v.ReviewTask(t.Context(), bad); err == nil {
			t.Fatalf("invalid request admitted: %v", bad)
		}
	}
	must(t, os.WriteFile(filepath.Join(work, "receipts.next"), []byte("{}"), 0600))
	if _, err := v.ReviewTask(t.Context(), q); !errors.Is(err, ErrRecovery) {
		t.Fatal(err)
	}
	must(t, os.Remove(filepath.Join(work, "receipts.next")))
	must(t, os.Rename(filepath.Join(work, "baseline"), filepath.Join(work, "pending")))
	if _, err := v.ReviewTask(t.Context(), q); !errors.Is(err, ErrRecovery) {
		t.Fatal(err)
	}
	taskText(t, q, "code.txt", "first\nold\nlast\n")
}

func TestReviewTaskRejectsAliasesAndUnselectedOverwrite(t *testing.T) {
	for _, kind := range []string{"symlink", "hardlink", "unselected", "empty", "directory"} {
		t.Run(kind, func(t *testing.T) {
			v, q, _ := reviewFixture(t)
			original := filepath.Join(q.Project, "code.txt")
			name := filepath.Join(q.Project, "new.txt")
			switch kind {
			case "symlink":
				must(t, os.Symlink(original, name))
			case "hardlink":
				must(t, os.Link(original, name))
			case "empty":
				must(t, os.WriteFile(name, nil, 0600))
			case "directory":
				must(t, os.Mkdir(name, 0700))
			default:
				must(t, os.WriteFile(name, []byte("add me"), 0600))
			}
			report := reviewed(t, v, q)
			if report.Changes[1].State != "conflict" {
				t.Fatal(kind)
			}
			if kind == "hardlink" && report.Changes[0].State != "conflict" {
				t.Fatal("shared inode")
			}
			if _, err := v.ReviewTask(t.Context(), choose(q, report, "apply", 1)); !errors.Is(err, ErrStale) {
				t.Fatal(err)
			}
			taskText(t, q, "code.txt", "first\nold\nlast\n")
		})
	}
}
func TestReviewTaskBlocksUnreviewableFiles(t *testing.T) {
	for _, name := range []string{".git/config", "dir/.Git/HEAD", "../escape", "a//b", "a/../b", "/absolute", "a\\b", "x\nnew", "nested/.env", "auth.json", "agent/mcp-auth.json", "opencode.jsonc", "config/agent-grants.json.tmp", "nested/agent/models.json.save", "node_modules/demo", "a\u202eb"} {
		if reviewablePath(name) {
			t.Fatalf("unsafe path %q", name)
		}
	}
	v, q, work := reviewFixture(t)
	must(t, os.WriteFile(filepath.Join(work, "current/new.txt"), []byte("a\x00b"), 0600))
	r := reviewed(t, v, q)
	if r.Changes[1].State != "blocked" || r.Changes[1].Diff != "" {
		t.Fatal(r)
	}
	if _, err := v.ReviewTask(t.Context(), choose(q, r, "apply", 1)); !errors.Is(err, ErrStale) {
		t.Fatal(err)
	}
}

func TestReviewTaskWriterAndDirectoryContention(t *testing.T) {
	v, q, work := reviewFixture(t)
	report := reviewed(t, v, q)
	writer, err := os.OpenFile(filepath.Join(q.Project, "code.txt"), os.O_WRONLY, 0)
	must(t, err)
	defer writer.Close()
	_, err = v.ReviewTask(t.Context(), choose(q, report, "apply", 1, 0))
	if !errors.Is(err, ErrBusy) {
		t.Fatal("existing writer did not refuse entire selection", err)
	}
	must(t, writer.Close())
	d, err := os.Open(q.Project)
	must(t, err)
	defer d.Close()
	must(t, syscall.Flock(int(d.Fd()), syscall.LOCK_EX|syscall.LOCK_NB))
	res, err := v.ReviewTask(t.Context(), choose(q, report, "apply", 0))
	must(t, err)
	if res.Status != "partial" || len(res.Completed) != 0 || res.Uncertain != "" {
		t.Fatal("false intent", res)
	}
	if _, err = os.Stat(filepath.Join(work, "receipts")); !os.IsNotExist(err) {
		t.Fatal("contention persisted an intent")
	}
	files, err := os.ReadDir(q.Project)
	must(t, err)
	if len(files) != 3 {
		t.Fatal("contention wrote files")
	}
	taskText(t, q, "code.txt", "first\nold\nlast\n")
}
func TestReviewTaskPolicyAndReceiptRecovery(t *testing.T) {
	v, q, work := reviewFixture(t)
	r := reviewed(t, v, q)
	restricted := q
	restricted.Access.Allowed = q.Access.Allowed[1:]
	redacted := reviewed(t, v, restricted)
	if redacted.Changes[0].State != "blocked" || redacted.Changes[0].Diff != "" || redacted.Changes[0].ID != "" || redacted.Changes[0].Path != "" || redacted.Changes[0].Kind != "" {
		t.Fatal("rule bypass")
	}
	if _, err := v.ReviewTask(t.Context(), choose(restricted, r, "apply", 0)); !errors.Is(err, ErrStale) {
		t.Fatal("policy change accepted", err)
	}
	folder := filepath.Join(q.Project, ".pi/sepia")
	must(t, os.MkdirAll(folder, 0700))
	name := filepath.Join(folder, "permissions.json")
	must(t, os.WriteFile(name, []byte("{}"), 0600))
	if _, err := v.ReviewTask(t.Context(), choose(q, r, "apply", 0)); !errors.Is(err, ErrStale) {
		t.Fatal("live policy not rechecked", err)
	}
	must(t, os.Remove(name))
	inspect, err := v.Manage(t.Context(), "inspect", q.ID, "")
	must(t, err)
	release, err := v.Manage(t.Context(), "release", q.ID, inspect.Reservations[0].Revision)
	must(t, err)
	q.ID = release.Archive
	work = filepath.Join(v.path, "archives", q.ID, "control/workspace")
	tag := strings.Repeat("a", 32)
	raw := []byte("{\"" + r.Changes[0].ID + "\":\"pending-undo-" + tag + "\"}")
	must(t, os.WriteFile(filepath.Join(work, "receipts"), raw, 0600))
	check := func() {
		seen, e := v.Manage(t.Context(), "inspect", q.ID, "")
		must(t, e)
		if seen.Reservations[0].State != "recovery" {
			t.Fatal(seen)
		}
		if _, e = v.Manage(t.Context(), "delete-archive", q.ID, seen.Reservations[0].Revision); !errors.Is(e, ErrRecovery) {
			t.Fatal("recovery evidence deleted", e)
		}
	}
	check()
	file := reviewed(t, v, q).Changes[0]
	if file.State != "uncertain" || file.LastAction != "undo" || file.Recovery != ".sepia-"+tag {
		t.Fatal(file)
	}
	must(t, os.Rename(filepath.Join(work, "receipts"), filepath.Join(work, "receipts.next")))
	check()
}
