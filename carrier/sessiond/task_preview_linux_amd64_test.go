//go:build linux && amd64

package sessiond

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"
)

// Use the same lease and seed projection as production, and emulate only
// the worker's post-reap exchange. A second task can take the very same seed.
func previewFixture(t *testing.T, seed *string) (*Vault, string, []string) {
	t.Helper()
	limits := provisionLimits()
	limits.Workspace.Bytes = 3 << 20
	limits.Bytes = 2 * limits.peakBytes()
	v, err := OpenVault(vault(t), limits)
	must(t, err)
	t.Cleanup(func() { v.Close() })
	project := vault(t)
	files := []string{"seed.txt"}
	must(t, os.WriteFile(filepath.Join(project, "seed.txt"), []byte("seed"), 0600))
	if seed != nil {
		files = append(files, "code.txt")
		must(t, os.WriteFile(filepath.Join(project, "code.txt"), []byte(*seed), 0600))
	}
	return v, project, files
}

func previewAttempt(t *testing.T, v *Vault, project string, files []string, id string, result *string) (TaskReviewRequest, string) {
	t.Helper()
	q := TaskReviewRequest{Project: project, Selection: files, ID: "task-" + strings.Repeat(id, 59), Action: "review"}
	held, err := os.Open(project)
	must(t, err)
	defer held.Close()
	lease, _, err := v.AcquireFresh(q.ID)
	must(t, err)
	_, err = lease.PrepareTaskWorkspace(held, files, q.ID)
	must(t, err)
	must(t, lease.Close())
	work := filepath.Join(v.path, "slots", q.ID, "control/workspace")
	current := filepath.Join(work, "current")
	must(t, os.Rename(current, filepath.Join(work, "baseline")))
	must(t, os.Mkdir(current, 0700))
	must(t, os.WriteFile(filepath.Join(current, "seed.txt"), []byte("seed"), 0600))
	if result != nil {
		must(t, os.WriteFile(filepath.Join(current, "code.txt"), []byte(*result), 0600))
	}
	q.Action = "paths"
	report, err := v.ReviewTask(t.Context(), q)
	must(t, err)
	if len(report.Changes) != 1 || report.Changes[0].Path != "code.txt" || report.Changes[0].Diff != "" || report.Changes[0].Blocks != 0 {
		t.Fatal("not a names-only proposal")
	}
	q.Action = "review"
	q.Access = ReviewPolicy{Digests: []string{"absent", "absent", "absent", "absent", "absent"}, Allowed: []string{report.Changes[0].ID}}
	return q, work
}

func pageOf(t *testing.T, v *Vault, q TaskReviewRequest) TaskReview {
	t.Helper()
	r, err := v.ReviewTask(t.Context(), q)
	must(t, err)
	if r.Status != "preview" || r.Preview == nil || !strings.HasPrefix(r.Revision, "preview-v1-") || len(r.Changes) != 0 || len(r.Completed) != 0 ||
		r.Preview.Path != "code.txt" || r.Preview.File != q.Preview.File || len(r.Preview.Blocks) > maxPageBlocks || r.Uncertain != "" {
		t.Fatal("bad page envelope")
	}
	return r
}

func collectPages(t *testing.T, v *Vault, q TaskReviewRequest) (string, int) {
	t.Helper()
	input := *q.Preview
	q.Preview = &input
	var got strings.Builder
	pages, index, offset := 0, 0, 0
	revision := ""
	for {
		r := pageOf(t, v, q)
		p := r.Preview
		if pages == 0 {
			got.WriteString(p.Header)
			revision = r.Revision
		}
		pages++
		if revision != r.Revision || pages > 256 || len(p.Blocks) == 0 && (p.Total != 0 || p.Next != "") {
			t.Fatal("inconsistent page sequence")
		}
		total := 0
		for _, b := range p.Blocks {
			if b.Index != index || b.Offset != offset || b.Text == "" || !utf8.ValidString(b.Text) || b.Offset+len(b.Text) > b.Bytes {
				t.Fatal("bad fragment range")
			}
			total += len(b.Text)
			got.WriteString(b.Text)
			offset += len(b.Text)
			if offset == b.Bytes {
				index++
				offset = 0
			}
		}
		if total > maxPageText {
			t.Fatal("oversized page", total)
		}
		if p.Next == "" {
			if index != p.Total || offset != 0 {
				t.Fatal("missing continuation")
			}
			return got.String(), pages
		}
		input.Cursor = p.Next
	}
}

func TestTaskPagesWorstCase(t *testing.T) {
	for _, c := range []struct {
		a, b     string
		minPages int
	}{
		{strings.Repeat("\x1b", maxTaskFile), strings.Repeat("\x1c", maxTaskFile), 192},
		{strings.Repeat("x\n", maxTaskLines), strings.Repeat("y\n", maxTaskLines), 6},
	} {
		v, p, files := previewFixture(t, &c.a)
		q, _ := previewAttempt(t, v, p, files, "a", &c.b)
		q.Preview = &TaskPreviewRequest{File: q.Access.Allowed[0]}
		got, n := collectPages(t, v, q)
		if n < c.minPages || got != newTaskDocument([]byte(c.a), []byte(c.b)).render("code.txt", "modify") {
			t.Fatal("incomplete maximum expansion", n)
		}
	}
}

func TestTaskPagesOrphanReceipt(t *testing.T) {
	seed, result := "old\n", "new\n"
	v, p, files := previewFixture(t, &seed)
	q, work := previewAttempt(t, v, p, files, "b", &result)
	data, err := json.Marshal(taskReceipts{strings.Repeat("e", 64): strings.Repeat("f", 64)})
	must(t, err)
	must(t, os.WriteFile(filepath.Join(work, "receipts"), data, 0600))
	for _, preview := range []*TaskPreviewRequest{nil, {File: q.Access.Allowed[0]}} {
		q.Preview = preview
		r, err := v.ReviewTask(t.Context(), q)
		if !errors.Is(err, ErrRecovery) || r.Preview != nil || len(r.Changes) != 0 {
			t.Fatal("orphaned receipt did not block review", err)
		}
	}
}

func TestTaskPagesLongLineAndNoWrite(t *testing.T) {
	seed := "before\n"
	result := strings.Repeat("a😀é\x1b", 30000)
	v, p, files := previewFixture(t, &seed)
	q, work := previewAttempt(t, v, p, files, "a", &result)
	summary := reviewed(t, v, q)
	row := summary.Changes[0]
	if row.State != "preview" || row.ID == "" || row.Diff != "" || row.before != nil || row.after != nil {
		t.Fatal("large change offered for application")
	}
	for _, op := range []string{"apply", "undo"} {
		if _, err := v.ReviewTask(t.Context(), choose(q, summary, op, 0)); !errors.Is(err, ErrStale) {
			t.Fatal("summary was actionable", err)
		}
	}
	q.Preview = &TaskPreviewRequest{File: row.ID}
	got, pages := collectPages(t, v, q)
	want := newTaskDocument([]byte(seed), []byte(result)).render("code.txt", "modify")
	if pages < 3 || got != want || !strings.Contains(got, "\\u{1b}") || strings.Contains(got, "\x1b") {
		t.Fatal("lossy long line", pages)
	}
	view := pageOf(t, v, q)
	if view.Preview.Mode != "file" || view.Preview.Total != 1 || view.Preview.Blocks[0].BaseLines != 1 || view.Preview.Blocks[0].ResultLines != 1 {
		t.Fatal("wrong line spans")
	}
	for _, op := range []string{"apply", "undo"} {
		attempted := choose(q, summary, op, 0)
		if _, err := v.ReviewTask(t.Context(), attempted); !errors.Is(err, ErrUnsafe) {
			t.Fatal("page on a write", err)
		}
		attempted.Preview = nil
		attempted.Revision = view.Revision
		if _, err := v.ReviewTask(t.Context(), attempted); !errors.Is(err, ErrUnsafe) {
			t.Fatal("reused a read-only revision", err)
		}
	}
	if _, err := os.Stat(filepath.Join(work, "receipts")); !os.IsNotExist(err) {
		t.Fatal("wrote receipts")
	}
	taskText(t, q, "code.txt", seed)
}

func TestTaskPagesManyHunksAndArchive(t *testing.T) {
	var a, b strings.Builder
	for i := 0; i < 320; i++ {
		fmt.Fprintf(&a, "old\nline%d\n", i)
		fmt.Fprintf(&b, "new\nline%d\n", i)
	}
	seed, result := a.String(), b.String()
	v, p, files := previewFixture(t, &seed)
	q, _ := previewAttempt(t, v, p, files, "a", &result)
	summary := reviewed(t, v, q)
	row := summary.Changes[0]
	if row.State != "apply" || row.Blocks != 320 || row.Coarse || strings.Count(row.Diff, "@@ -") != 320 {
		t.Fatal("incorrect inline blocks", row.Blocks)
	}
	q.Preview = &TaskPreviewRequest{File: row.ID}
	first := pageOf(t, v, q).Preview
	if len(first.Blocks) != 128 || first.Blocks[127].BaseStart != 254 || first.Blocks[127].ResultStart != 254 {
		t.Fatal("block cap or positions")
	}
	if got, pages := collectPages(t, v, q); pages != 3 || got != row.Diff {
		t.Fatal("different inline and paged text")
	}
	inspect, err := v.Manage(t.Context(), "inspect", q.ID, "")
	must(t, err)
	archived, err := v.Manage(t.Context(), "release", q.ID, inspect.Reservations[0].Revision)
	must(t, err)
	q.ID = archived.Archive
	q.Preview.Cursor = first.Next
	if _, err = v.ReviewTask(t.Context(), q); !errors.Is(err, ErrStale) {
		t.Fatal("live cursor admitted after archive", err)
	}
	q.Preview.Cursor = ""
	if got, _ := collectPages(t, v, q); got != row.Diff {
		t.Fatal("different archive")
	}
}

func TestTaskPagesSmallOverflowAndCaps(t *testing.T) {
	seed := "before\n"
	for _, s := range []struct {
		body  string
		state string
	}{
		{strings.Repeat("a", maxReviewFile), "apply"},
		{strings.Repeat("a", maxReviewFile+1), "preview"},
		{strings.Repeat("x\n", 8193), "preview"},
		{strings.Repeat("\x1b", maxReviewFile), "preview"},
		{strings.Repeat("a", maxTaskFile), "preview"},
		{strings.Repeat("a", maxTaskFile+1), "blocked"},
		{strings.Repeat("\n", maxTaskLines+1), "blocked"},
		{strings.Repeat("a", maxReviewFile) + "\x00", "blocked"},
		{strings.Repeat("a", maxReviewFile) + "\xff", "blocked"},
	} {
		v, p, files := previewFixture(t, &seed)
		q, _ := previewAttempt(t, v, p, files, "b", &s.body)
		r := reviewed(t, v, q)
		c := r.Changes[0]
		if c.State != s.state {
			t.Fatal(len(s.body), c.State, s.state)
		}
		q.Preview = &TaskPreviewRequest{File: q.Access.Allowed[0]}
		if c.State == "blocked" {
			if c.Path != "" || c.ID != "" || c.Diff != "" || c.Blocks != 0 || c.Kind != "" {
				t.Fatal("blocked metadata visible")
			}
			if _, err := v.ReviewTask(t.Context(), q); err == nil {
				t.Fatal("blocked page")
			}
		} else if pageOf(t, v, q).Preview.Total != 1 {
			t.Fatal("missing page")
		}
	}
}

// A 6a6e2ab receipt could be applied with a single complete hunk. The new
// headers put this particular sparse rendering over 256 KiB. Preserve undo.
func TestTaskPagesLegacyUndo(t *testing.T) {
	var a, b strings.Builder
	for i := 0; i < 2000; i++ {
		fmt.Fprintf(&a, "%s\nA%04d\n", strings.Repeat("\x1b", 9), i)
		fmt.Fprintf(&b, "%s\nA%04d\n", strings.Repeat("\x1c", 9), i)
	}
	seed, result := a.String(), b.String()
	v, p, files := previewFixture(t, &seed)
	q, work := previewAttempt(t, v, p, files, "b", &result)
	file := q.Access.Allowed[0]
	c := TaskChange{ID: file, Path: "code.txt", Kind: "modify", mode: 0600, before: []byte(seed), after: []byte(result)}
	legacy := taskDiff(&c)
	expanded := newTaskDocument(c.before, c.after).render(c.Path, c.Kind)
	if len(legacy) > maxDiff || strings.Count(legacy, "\n") > 8192 || len(expanded) <= maxDiff {
		t.Fatal("fixture no longer crosses the limit")
	}
	// Recreate the installed version and the existing v1 receipt directly,
	// independently of whether the new review still offers an apply action.
	must(t, os.WriteFile(filepath.Join(p, c.Path), c.after, 0600))
	root, err := os.Open(p)
	must(t, err)
	defer root.Close()
	version, err := observeProject(root, &c, true)
	must(t, err)
	data, err := json.Marshal(taskReceipts{file: stamp(version)})
	must(t, err)
	must(t, os.WriteFile(filepath.Join(work, "receipts"), data, 0600))
	review := reviewed(t, v, q)
	row := review.Changes[0]
	if row.State != "undo" || !row.SingleHunk || row.Blocks != 2000 || row.Diff != legacy {
		t.Fatal("legacy undo displaced", row.State, row.Blocks, len(row.Diff))
	}
	paged := q
	paged.Preview = &TaskPreviewRequest{File: file}
	got, _ := collectPages(t, v, paged)
	if got != expanded {
		t.Fatal("lost access to individual blocks")
	}
	undo, err := v.ReviewTask(t.Context(), choose(q, review, "undo", 0))
	must(t, err)
	if undo.Status != "complete" {
		t.Fatal("legacy undo failed")
	}
	taskText(t, q, "code.txt", seed)
}

func TestTaskPagesReserveLaterUndo(t *testing.T) {
	var a, b strings.Builder
	for i := 0; i < 1700; i++ {
		fmt.Fprintf(&a, "%s\nA%04d\n", strings.Repeat("\x1b", 9), i)
		fmt.Fprintf(&b, "%s\nA%04d\n", strings.Repeat("\x1c", 9), i)
	}
	seed, result := a.String(), b.String()
	v, p, files := previewFixture(t, &seed)
	q, work := previewAttempt(t, v, p, files, "b", &result)
	later := strings.Repeat("x", 28000)
	for _, dir := range []string{p, filepath.Join(work, "current")} {
		must(t, os.WriteFile(filepath.Join(dir, "seed.txt"), []byte(later), 0600))
	}
	paths := q
	paths.Action = "paths"
	listing, err := v.ReviewTask(t.Context(), paths)
	must(t, err)
	if len(listing.Changes) != 2 || listing.Changes[1].Path != "seed.txt" {
		t.Fatal("expected second proposal")
	}
	second := listing.Changes[1].ID
	q.Access.Allowed = append(q.Access.Allowed, second)
	c := TaskChange{ID: second, Path: "seed.txt", Kind: "modify", mode: 0600, before: []byte("seed"), after: []byte(later)}
	root, err := os.Open(p)
	must(t, err)
	defer root.Close()
	version, err := observeProject(root, &c, true)
	must(t, err)
	data, err := json.Marshal(taskReceipts{second: stamp(version)})
	must(t, err)
	must(t, os.WriteFile(filepath.Join(work, "receipts"), data, 0600))
	full := newTaskDocument([]byte(seed), []byte(result)).render("code.txt", "modify")
	if len(full) > maxDiff || len(full)+len(taskDiff(&c)) <= maxDiff {
		t.Fatal("fixture must cross only the aggregate budget")
	}
	r := reviewed(t, v, q)
	if !r.Changes[0].SingleHunk || len(r.Changes[0].Diff)+len(r.Changes[1].Diff) > maxDiff || r.Changes[1].State != "undo" {
		t.Fatal("later receipt displaced")
	}
	undo, err := v.ReviewTask(t.Context(), choose(q, r, "undo", 1))
	must(t, err)
	if undo.Status != "complete" {
		t.Fatal("later receipt undo failed")
	}
	taskText(t, q, "seed.txt", "seed")
	taskText(t, q, "code.txt", seed)
}

func TestTaskPagesFreshAuthorizationAndCursor(t *testing.T) {
	seed, result := "old\n", strings.Repeat("🔎", 40000)
	v, p, files := previewFixture(t, &seed)
	q, work := previewAttempt(t, v, p, files, "a", &result)
	file := q.Access.Allowed[0]
	q.Preview = &TaskPreviewRequest{File: file}
	first := pageOf(t, v, q)
	next := first.Preview.Next
	if next == "" {
		t.Fatal("missing next")
	}
	reject := func(bad TaskReviewRequest) {
		t.Helper()
		report, err := v.ReviewTask(t.Context(), bad)
		data, _ := json.Marshal(report)
		if err == nil || report.Preview != nil || strings.Contains(string(data), "code.txt") || strings.Contains(string(data), file) {
			t.Fatal("page was not refused privately", err)
		}
	}
	for _, cursor := range []string{"?", next + "a", "X" + next[1:], strings.Repeat("a", 129), pageCursor(first.Revision, 1, 0), pageCursor(first.Revision, 0, 999999), pageCursor(first.Revision, 0, -1), pageCursor(first.Revision, 0, strings.Index(first.Preview.Blocks[0].Text, "🔎")+1)} {
		q.Preview.Cursor = cursor
		reject(q)
	}
	q.Preview.Cursor = next
	r := q
	r.Access.Allowed = nil
	reject(r)
	r.Access.Allowed = []string{file, strings.Repeat("f", 64)}
	reject(r)
	r = q
	r.Preview = &TaskPreviewRequest{File: "code.txt"}
	reject(r)
	r = q
	r.Action = "paths"
	reject(r)
	r = q
	r.Confirm = true
	reject(r)
	r = q
	r.Access.Digests = append([]string{}, q.Access.Digests...)
	r.Access.Digests[0] = strings.Repeat("0", 64)
	reject(r)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := v.ReviewTask(ctx, q); !errors.Is(err, context.Canceled) {
		t.Fatal("cancellation lost", err)
	}
	must(t, os.WriteFile(filepath.Join(work, "current/seed.txt"), []byte("other change"), 0600))
	reject(q)
	q.Preview.Cursor = ""
	_ = pageOf(t, v, q)
	must(t, os.WriteFile(filepath.Join(work, "receipts"), []byte("{\""+file+"\":\"pending-apply-"+strings.Repeat("1", 32)+"\"}"), 0600))
	reject(q)
}
