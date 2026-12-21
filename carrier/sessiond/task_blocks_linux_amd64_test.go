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
	"testing"
	"unicode/utf8"
)

func blockRequest(q TaskReviewRequest, undo bool, indices ...int) TaskReviewRequest {
	r := &TaskBlockRequest{File: q.Access.Allowed[0], Indices: indices, Undo: undo, Context: previewStamp("test-attempt-v1", q.ID)}
	if q.Preview != nil {
		r.Peer = q.Preview.Peer
	}
	q.Preview = nil
	q.Blocks = r
	return q
}

func blockWrite(q TaskReviewRequest, revision string) TaskReviewRequest {
	q.Revision, q.Confirm, q.Action = revision, true, "apply"
	if q.Blocks.Undo {
		q.Action = "undo"
	}
	return q
}

func noBlockEffect(t *testing.T, v *Vault, q TaskReviewRequest) {
	t.Helper()
	report, err := v.ReviewTask(t.Context(), q)
	if err == nil || len(report.Completed) != 0 || report.Preview != nil {
		t.Fatalf("expected refusal, got %q", report.Status)
	}
}

func planBlocks(t *testing.T, v *Vault, q TaskReviewRequest) (TaskReview, string) {
	t.Helper()
	r := *q.Blocks
	q.Blocks = &r
	var text strings.Builder
	index, offset := 0, 0
	revision := ""
	for pages := 0; pages < 256; pages++ {
		out, err := v.ReviewTask(t.Context(), q)
		must(t, err)
		page := out.Preview
		if out.Version != 1 || out.Status != "plan" || out.Task != q.ID || len(out.Changes) != 0 || len(out.Completed) != 0 || out.Uncertain != "" || page == nil ||
			page.File != r.File || page.Mode != r.mode() || page.Total != len(r.Indices) || len(page.Blocks) == 0 || page.Merge != nil || page.ProjectState != "" {
			t.Fatal("wrong plan envelope")
		}
		if pages == 0 {
			text.WriteString(page.Header)
		}
		size := 0
		for _, block := range page.Blocks {
			if index >= len(r.Indices) || block.Index != r.Indices[index] || block.Offset != offset || block.Text == "" || !utf8.ValidString(block.Text) ||
				(r.Peer != nil) != (block.Source != "") {
				t.Fatal("wrong page ranges or provenance", pages, index)
			}
			size += len(block.Text)
			offset += len(block.Text)
			if offset > block.Bytes || size > maxPageText {
				t.Fatal("page overflow")
			}
			text.WriteString(block.Text)
			if offset == block.Bytes {
				index++
				offset = 0
			}
		}
		if page.Next == "" {
			digest, ok := strings.CutPrefix(out.Revision, "blocks-v1-")
			if index != len(r.Indices) || !ok || !digest384(digest) {
				t.Fatal("incomplete confirmation")
			}
			return out, text.String()
		}
		if !strings.HasPrefix(out.Revision, "block-page-v1-") || revision != "" && revision != out.Revision || !strings.HasPrefix(page.Next, fmt.Sprintf("p1.%d.%d.", index, offset)) {
			t.Fatal("bad continuation")
		}
		r.Cursor = page.Next
		revision = out.Revision
	}
	t.Fatal("no final page")
	return TaskReview{}, ""
}

func confirmBlocks(t *testing.T, v *Vault, q TaskReviewRequest, revision string) {
	t.Helper()
	out, err := v.ReviewTask(t.Context(), blockWrite(q, revision))
	must(t, err)
	if out.Status != "complete" || out.Revision != revision || out.Preview != nil || !slices.Equal(out.Completed, []string{q.Blocks.File}) || out.Uncertain != "" || len(out.Changes) != 0 {
		t.Fatal("incomplete block confirmation", out.Status)
	}
}

func installBlocks(t *testing.T, v *Vault, q TaskReviewRequest) string {
	t.Helper()
	plan, text := planBlocks(t, v, q)
	confirmBlocks(t, v, q, plan.Revision)
	return text
}

func TestTaskBlocksPreserveLocalEdits(t *testing.T) {
	seed := "head\r\nkeep-one\nleft\nkeep-two\nmiddle\nkeep-three\nlast"
	result := "start\nhead\r\nkeep-one\nLEFT\nextra\nkeep-two\nkeep-three\nFINAL"
	v, p, files := previewFixture(t, &seed)
	q, work := previewAttempt(t, v, p, files, "a", &result)
	local := "head\r\nprivate line\nkeep-one\nleft\nprivate context\nprivate extra\nmiddle\nkeep-three\nlast"
	must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte(local), 0600))
	selectTwo := blockRequest(q, false, 1, 3)
	first, text := planBlocks(t, v, selectTwo)
	if text != "--- a/code.txt\n+++ b/code.txt\n@@ -4,1 +4,2 @@\n-left\n+LEFT\n+extra\n@@ -9,1 +10,1 @@\n-last\n\\ No newline at end of file\n+FINAL\n\\ No newline at end of file\n" {
		t.Fatal("plan must contain exactly the chosen changes at live positions")
	}
	if a, b := first.Preview.Blocks[0], first.Preview.Blocks[1]; a.BaseStart != 3 || a.ResultStart != 3 || a.BaseLines != 1 || a.ResultLines != 2 || b.BaseStart != 8 || b.ResultStart != 9 {
		t.Fatal("wrong positions")
	}
	taskText(t, q, "code.txt", local)
	receipt := filepath.Join(work, "receipts")
	if _, err := os.Stat(receipt); !os.IsNotExist(err) {
		t.Fatal("plan wrote an intent")
	}
	confirmBlocks(t, v, selectTwo, first.Revision)
	applied := strings.Replace(strings.Replace(local, "left", "LEFT\nextra", 1), "last", "FINAL", 1)
	taskText(t, q, "code.txt", applied)
	noBlockEffect(t, v, blockWrite(selectTwo, first.Revision))
	noBlockEffect(t, v, blockRequest(q, false, 1))
	noBlockEffect(t, v, blockRequest(q, true, 0, 1))
	noBlockEffect(t, v, blockRequest(q, true, 1, 2))
	view := reviewed(t, v, q)
	row := view.Changes[0]
	if row.State != "blocks" || row.LastAction != "apply" || row.BlockMode != "file" || !slices.Equal(row.AppliedBlocks, []int{1, 3}) {
		t.Fatal("missing active set")
	}
	noBlockEffect(t, v, choose(q, view, "undo", 0))
	noBlockEffect(t, v, choose(q, view, "apply", 0))
	paths := q
	paths.Action = "paths"
	internal, err := v.ReviewTask(t.Context(), paths)
	must(t, err)
	if !internal.Changes[0].Held || row.Held {
		t.Fatal("missing or exposed internal ownership marker")
	}
	raw, err := os.ReadFile(receipt)
	must(t, err)
	public, _ := json.Marshal(view)
	if strings.Contains(string(raw), "private") || strings.Contains(string(raw), "FINAL") || strings.Contains(string(public), "private") {
		t.Fatal("retained private file text")
	}
	text = installBlocks(t, v, blockRequest(q, false, 0, 2))
	if text != "--- a/code.txt\n+++ b/code.txt\n@@ -0,0 +1,1 @@\n+start\n@@ -8,1 +8,0 @@\n-middle\n" {
		t.Fatal("incorrect insertion/deletion")
	}
	taskText(t, q, "code.txt", "start\n"+strings.Replace(applied, "middle\n", "", 1))
	text = installBlocks(t, v, blockRequest(q, true, 1, 2))
	if !strings.Contains(text, "-LEFT\n-extra\n+left\n") || !strings.Contains(text, "+middle\n") || strings.Contains(text, "private") {
		t.Fatal("bad inverse plan")
	}
	taskText(t, q, "code.txt", "start\n"+strings.Replace(local, "last", "FINAL", 1))
	row = reviewed(t, v, q).Changes[0]
	if row.State != "blocks" || row.LastAction != "undo" || !slices.Equal(row.AppliedBlocks, []int{0, 3}) {
		t.Fatal("wrong residual receipt")
	}
	installBlocks(t, v, blockRequest(q, true, 0, 3))
	taskText(t, q, "code.txt", local)
	row = reviewed(t, v, q).Changes[0]
	if len(row.AppliedBlocks) != 0 || row.LastAction != "undo" || row.State != "conflict" {
		t.Fatal("local edits must remain outside legacy undo")
	}
	installBlocks(t, v, blockRequest(q, false, 2))
	installBlocks(t, v, blockRequest(q, true, 2))
	taskText(t, q, "code.txt", local)
}

func TestTaskBlocksConflictsAreSelective(t *testing.T) {
	seed := "one\ntwo\nthree\nfour\nfive\n"
	result := "ONE\ntwo\nthree\nfour\nFIVE\n"
	v, p, files := previewFixture(t, &seed)
	q, _ := previewAttempt(t, v, p, files, "b", &result)
	name := filepath.Join(p, "code.txt")
	for _, body := range []string{"ONE\ntwo\nthree\nfour\nfive\n", "OTHER\ntwo\nthree\nfour\nfive\n", "added\n" + seed, "one\nadded\ntwo\nthree\nfour\nfive\n"} {
		must(t, os.WriteFile(name, []byte(body), 0600))
		noBlockEffect(t, v, blockRequest(q, false, 0))
		noBlockEffect(t, v, blockRequest(q, false, 0, 1))
		plan, text := planBlocks(t, v, blockRequest(q, false, 1))
		if plan.Preview.Blocks[0].Index != 1 || strings.Contains(text, "added") || strings.Contains(text, "OTHER") {
			t.Fatal("unselected change exposed")
		}
		taskText(t, q, "code.txt", body)
	}
	local := strings.Replace(seed, "one", "ONE", 1)
	must(t, os.WriteFile(name, []byte(local), 0600))
	installBlocks(t, v, blockRequest(q, false, 1))
	taskText(t, q, "code.txt", result)
	noBlockEffect(t, v, blockRequest(q, true, 0))
	noBlockEffect(t, v, blockRequest(q, false, 0))
	installBlocks(t, v, blockRequest(q, true, 1))
	taskText(t, q, "code.txt", local)
}

func TestTaskBlocksConfirmationScope(t *testing.T) {
	seed := "a\nb\nc\nd\n"
	result := "A\nb\nc\nD\n"
	v, p, files := previewFixture(t, &seed)
	q, work := previewAttempt(t, v, p, files, "c", &result)
	request := blockRequest(q, false, 0)
	plan, _ := planBlocks(t, v, request)
	write := blockWrite(request, plan.Revision)
	noBlockEffect(t, v, blockWrite(blockRequest(q, false, 1), plan.Revision))
	noBlockEffect(t, v, blockWrite(blockRequest(q, false, 0, 1), plan.Revision))
	noBlockEffect(t, v, blockWrite(blockRequest(q, true, 0), plan.Revision))
	noBlockEffect(t, v, blockWrite(request, reviewed(t, v, q).Revision))
	page := q
	page.Preview = &TaskPreviewRequest{File: q.Access.Allowed[0]}
	noBlockEffect(t, v, blockWrite(request, pageOf(t, v, page).Revision))
	for _, mutate := range []func(*TaskReviewRequest){
		func(x *TaskReviewRequest) { x.Confirm = false },
		func(x *TaskReviewRequest) { x.Action = "undo" },
		func(x *TaskReviewRequest) { x.Revision = "blocks-v1-" + strings.Repeat("a", 96) },
		func(x *TaskReviewRequest) { x.Blocks.Context = previewStamp("different-attempt") },
		func(x *TaskReviewRequest) { x.Blocks.Cursor = "p1.0.0." + strings.Repeat("a", 96) },
		func(x *TaskReviewRequest) { x.Files = []string{x.Blocks.File} },
		func(x *TaskReviewRequest) { x.Preview = page.Preview },
		func(x *TaskReviewRequest) { x.Selection = []string{"code.txt"} },
		func(x *TaskReviewRequest) { x.Blocks.File = strings.Repeat("e", 64) },
		func(x *TaskReviewRequest) { x.Access.Allowed = nil },
		func(x *TaskReviewRequest) {
			x.Access.Allowed = append(slices.Clone(x.Access.Allowed), strings.Repeat("e", 64))
		},
	} {
		x := write
		r := *write.Blocks
		x.Blocks = &r
		mutate(&x)
		noBlockEffect(t, v, x)
	}
	for _, ids := range [][]int{nil, {}, {-1}, {1, 0}, {1, 1}, {2}, {65536}} {
		noBlockEffect(t, v, blockRequest(q, false, ids...))
	}
	cancelled, stop := context.WithCancel(t.Context())
	stop()
	if _, err := v.ReviewTask(cancelled, write); !errors.Is(err, context.Canceled) {
		t.Fatal("cancelled write", err)
	}
	name := filepath.Join(p, "code.txt")
	fd, err := os.OpenFile(name, os.O_WRONLY, 0)
	must(t, err)
	if _, err = v.ReviewTask(t.Context(), write); !errors.Is(err, ErrBusy) {
		t.Fatal("open writer", err)
	}
	must(t, fd.Close())
	rules := filepath.Join(p, ".pi", "sepia")
	must(t, os.MkdirAll(rules, 0700))
	permission := filepath.Join(rules, "permissions.json")
	must(t, os.WriteFile(permission, []byte("{}"), 0600))
	noBlockEffect(t, v, write)
	fresh := write
	fresh.Access.Digests = slices.Clone(write.Access.Digests)
	fresh.Access.Digests[1], err = ruleDigest(permission)
	must(t, err)
	noBlockEffect(t, v, fresh)
	must(t, os.Remove(permission))
	must(t, os.WriteFile(name, []byte("a\nb\nhuman\nd\n"), 0600))
	noBlockEffect(t, v, write)
	must(t, os.WriteFile(name, []byte(seed), 0600))
	replacement := filepath.Join(p, "other")
	must(t, os.WriteFile(replacement, []byte(seed), 0600))
	must(t, os.Rename(replacement, name))
	noBlockEffect(t, v, write)
	if _, err := os.Stat(filepath.Join(work, "receipts")); !os.IsNotExist(err) {
		t.Fatal("precondition wrote intent")
	}
	taskText(t, q, "code.txt", seed)
	installBlocks(t, v, request)
	undo := blockRequest(q, true, 0)
	confirmed, _ := planBlocks(t, v, undo)
	installed := "A\nb\nc\nd\n"
	must(t, os.WriteFile(replacement, []byte(installed), 0600))
	must(t, os.Rename(replacement, name))
	noBlockEffect(t, v, blockWrite(undo, confirmed.Revision))
	noBlockEffect(t, v, undo)
	noBlockEffect(t, v, blockRequest(q, false, 1))
	taskText(t, q, "code.txt", installed)
}

func TestTaskBlocksPairedAndArchive(t *testing.T) {
	seed := "first\nsecond\nthird\nfourth\nfifth\n"
	left := "FIRST\nSECOND\nthird\nfourth\nfifth\n"
	right := "first\nSECOND\nTHIRD\nfourth\nfifth\n"
	v, p, files := previewFixture(t, &seed)
	a, _ := previewAttempt(t, v, p, files, "a", &left)
	b, w := previewAttempt(t, v, p, files, "b", &right)
	pair := mergeRequest(a, b)
	local := strings.Replace(seed, "fifth", "private", 1)
	must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte(local), 0600))
	selected := blockRequest(pair, false, 0, 1, 2)
	plan, text := planBlocks(t, v, selected)
	if len(plan.Preview.Blocks) != 3 || strings.Contains(text, "private") || strings.Count(text, "+SECOND\n") != 1 {
		t.Fatal("bad combined preview")
	}
	for j, want := range []string{"primary", "both", "peer"} {
		if plan.Preview.Blocks[j].Source != want {
			t.Fatal("missing contributor", j)
		}
	}
	deny := b
	deny.Access.Allowed = []string{strings.Repeat("a", 64)}
	noBlockEffect(t, v, blockRequest(mergeRequest(a, deny), false, 0))
	noBlockEffect(t, v, blockRequest(mergeRequest(a, a), false, 0))
	noBlockEffect(t, v, blockWrite(blockRequest(a, false, 0), plan.Revision))
	noBlockEffect(t, v, blockWrite(blockRequest(mergeRequest(b, a), false, 0, 1, 2), plan.Revision))
	dir := filepath.Join(w, "current", ".pi", "sepia")
	must(t, os.MkdirAll(dir, 0700))
	rule := filepath.Join(dir, "permissions.json")
	must(t, os.WriteFile(rule, []byte("{}"), 0600))
	noBlockEffect(t, v, blockWrite(selected, plan.Revision))
	allowed := b
	allowed.Access.Digests = slices.Clone(b.Access.Digests)
	digest, err := ruleDigest(rule)
	must(t, err)
	allowed.Access.Digests[4] = digest
	pair = mergeRequest(a, allowed)
	noBlockEffect(t, v, blockWrite(blockRequest(pair, false, 0, 1, 2), plan.Revision))
	installBlocks(t, v, blockRequest(pair, false, 0, 1, 2))
	taskText(t, a, "code.txt", "FIRST\nSECOND\nTHIRD\nfourth\nprivate\n")
	row := reviewed(t, v, a).Changes[0]
	if row.BlockMode != "merge" || !slices.Equal(row.AppliedBlocks, []int{0, 1, 2}) {
		t.Fatal("missing merged receipt")
	}
	noBlockEffect(t, v, blockRequest(a, true, 0))
	noBlockEffect(t, v, blockRequest(mergeRequest(a, b), true, 1))
	noBlockEffect(t, v, blockRequest(mergeRequest(allowed, a), false, 0))
	noBlockEffect(t, v, blockRequest(mergeRequest(a, deny), true, 0))
	undo := blockRequest(pair, true, 1)
	stale, _ := planBlocks(t, v, undo)
	release := func(id string) string {
		before, err := v.Manage(t.Context(), "inspect", id, "")
		must(t, err)
		out, err := v.Manage(t.Context(), "release", id, before.Reservations[0].Revision)
		must(t, err)
		return out.Archive
	}
	allowed.ID = release(allowed.ID)
	pair = mergeRequest(a, allowed)
	noBlockEffect(t, v, blockWrite(blockRequest(pair, true, 1), stale.Revision))
	a.ID = release(a.ID)
	pair = mergeRequest(a, allowed)
	text = installBlocks(t, v, blockRequest(pair, true, 1))
	if !strings.Contains(text, "-SECOND\n+second\n") {
		t.Fatal("unexpected inverse")
	}
	taskText(t, a, "code.txt", "FIRST\nsecond\nTHIRD\nfourth\nprivate\n")
	installBlocks(t, v, blockRequest(pair, true, 0, 2))
	taskText(t, a, "code.txt", local)
	installBlocks(t, v, blockRequest(pair, false, 2))
	installBlocks(t, v, blockRequest(pair, true, 2))
	taskText(t, a, "code.txt", local)
}

func TestTaskBlocksCreateAndDelete(t *testing.T) {
	text := "café\r\nno final newline"
	for _, add := range []bool{false, true} {
		seed, result := &text, (*string)(nil)
		if add {
			seed, result = nil, &text
		}
		v, project, files := previewFixture(t, seed)
		q, _ := previewAttempt(t, v, project, files, "d", result)
		name := filepath.Join(project, "code.txt")
		absent := func() {
			t.Helper()
			if _, err := os.Lstat(name); !os.IsNotExist(err) {
				t.Fatal("unexpected file")
			}
		}
		request := blockRequest(q, false, 0)
		first, _ := planBlocks(t, v, request)
		if add {
			if first.Preview.Kind != "add" {
				t.Fatal("wrong creation")
			}
			must(t, os.WriteFile(name, []byte(text), 0600))
			noBlockEffect(t, v, blockWrite(request, first.Revision))
			noBlockEffect(t, v, request)
			taskText(t, q, "code.txt", text)
			must(t, os.Remove(name))
		} else if first.Preview.Kind != "delete" {
			t.Fatal("wrong deletion")
		}
		installBlocks(t, v, request)
		if add {
			taskText(t, q, "code.txt", text)
			f, err := os.Stat(name)
			must(t, err)
			if f.Mode().Perm() != 0600 {
				t.Fatal("new file not private")
			}
		} else {
			absent()
		}
		undo := blockRequest(q, true, 0)
		back, diff := planBlocks(t, v, undo)
		if add && (back.Preview.Kind != "delete" || !strings.Contains(diff, "+++ /dev/null\n")) || !add && (back.Preview.Kind != "add" || !strings.Contains(diff, "--- /dev/null\n")) {
			t.Fatal("wrong reverse header")
		}
		if !strings.Contains(diff, "café\\r\n") || !strings.Contains(diff, "\\ No newline") {
			t.Fatal("line endings lost")
		}
		confirmBlocks(t, v, undo, back.Revision)
		if add {
			absent()
		} else {
			taskText(t, q, "code.txt", text)
		}
		// The legacy protocol may take over only once no block remains active.
		plain := reviewed(t, v, q)
		applied, err := v.ReviewTask(t.Context(), choose(q, plain, "apply", 0))
		must(t, err)
		if applied.Status != "complete" {
			t.Fatal("legacy apply unavailable")
		}
		noBlockEffect(t, v, request)
		noBlockEffect(t, v, undo)
		backLegacy, err := v.ReviewTask(t.Context(), choose(q, reviewed(t, v, q), "undo", 0))
		must(t, err)
		if backLegacy.Status != "complete" {
			t.Fatal("legacy undo displaced")
		}
	}
}

func TestTaskBlocksPagesAndLargeInputs(t *testing.T) {
	seed := "one\ntwo\nthree\nfour\nfive\n"
	result := "ONE\ntwo\n" + strings.Repeat("💡\x7f", 40000) + "\nfour\nFIVE\n"
	v, p, files := previewFixture(t, &seed)
	q, _ := previewAttempt(t, v, p, files, "d", &result)
	if reviewed(t, v, q).Changes[0].State != "preview" {
		t.Fatal("expected large file")
	}
	pick := blockRequest(q, false, 1, 2)
	part, err := v.ReviewTask(t.Context(), pick)
	must(t, err)
	if part.Preview.Next == "" || !strings.HasPrefix(part.Revision, "block-page-v1-") || part.Preview.Blocks[0].Index != 1 {
		t.Fatal("partial page could authorize publication")
	}
	noBlockEffect(t, v, blockWrite(pick, part.Revision))
	noBlockEffect(t, v, blockWrite(pick, strings.Replace(part.Revision, "block-page-", "blocks-", 1)))
	other := blockRequest(q, false, 1)
	other.Blocks.Cursor = part.Preview.Next
	noBlockEffect(t, v, other)
	stale := blockRequest(q, false, 1, 2)
	stale.Blocks.Cursor = part.Preview.Next
	must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte("mine\ntwo\nthree\nfour\nfive\n"), 0600))
	noBlockEffect(t, v, stale)
	full := installBlocks(t, v, pick)
	if strings.Count(full, "💡\\u{7f}") != 40000 || !strings.HasSuffix(full, "-five\n+FIVE\n") || strings.Contains(full, "mine") {
		t.Fatal("lost preview bytes or leaked context")
	}
	row := reviewed(t, v, q).Changes[0]
	if row.State != "blocks" || !slices.Equal(row.AppliedBlocks, []int{1, 2}) {
		t.Fatal("large receipt not discoverable")
	}
	taskText(t, q, "code.txt", strings.Replace(result, "ONE", "mine", 1))
	installBlocks(t, v, blockRequest(q, true, 1))
	taskText(t, q, "code.txt", "mine\ntwo\nthree\nfour\nFIVE\n")
	installBlocks(t, v, blockRequest(q, true, 2))
	taskText(t, q, "code.txt", "mine\ntwo\nthree\nfour\nfive\n")
}

// Include the final block at both limits. Preserve a local edit outside
// all 128 selected ranges. Another block needs an undo to make room.
func TestTaskBlocksAtBothLimits(t *testing.T) {
	var base, result, want strings.Builder
	var ids []int
	for i := 0; i < 65536; i++ {
		line := fmt.Sprintf("row-%05d: base\n", i)
		changed, chosen := line, line
		if i%256 == 255 {
			changed = strings.Replace(line, "base", "mine", 1)
			if i/256%2 == 1 {
				ids = append(ids, i/256)
				chosen = changed
			}
		}
		base.WriteString(line)
		result.WriteString(changed)
		want.WriteString(chosen)
	}
	seed, final := base.String(), result.String()
	if len(ids) != 128 || ids[127] != 255 || len(seed) != 1048576 || len(final) != 1048576 {
		t.Fatal("wrong fixture")
	}
	v, p, files := previewFixture(t, &seed)
	q, _ := previewAttempt(t, v, p, files, "c", &final)
	local := strings.Replace(seed, "base", "user", 1)
	must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte(local), 0600))
	noBlockEffect(t, v, blockRequest(q, false, append([]int{0}, ids...)...))
	installBlocks(t, v, blockRequest(q, false, ids...))
	taskText(t, q, "code.txt", strings.Replace(want.String(), "base", "user", 1))
	if _, err := v.ReviewTask(t.Context(), blockRequest(q, false, 0)); !errors.Is(err, ErrCapacity) {
		t.Fatal("oversized active set", err)
	}
	installBlocks(t, v, blockRequest(q, true, ids...))
	taskText(t, q, "code.txt", local)
}

// An independent, exhaustive transition oracle. Every subset of these
// five non-uniform edits is reached by all possible single transitions
// from other subsets, with and without a separate human resize.
func TestTaskBlocksTransitionOracle(t *testing.T) {
	t.Run("individual", func(t *testing.T) { exerciseTransitions(t, false, false) })
	t.Run("adjacent replacements", func(t *testing.T) { exerciseTransitions(t, true, false) })
	t.Run("adjacent deletions", func(t *testing.T) { exerciseTransitions(t, true, true) })
}

func exerciseTransitions(t *testing.T, combined, removeBoth bool) {
	before := []string{"", "first\n", "remove\n", "two\nthree\n", "end"}
	after := []string{"insert\n", "FIRST\nextra\n", "", "short\n", "last\n"}
	if removeBoth {
		// Deleting adjacent blocks from different contributors puts both
		// inverse insertions at the same live coordinate.
		after[3] = ""
	}
	render := func(mask int, local bool) string {
		var body strings.Builder
		for i, s := range before {
			if mask&(1<<i) != 0 {
				s = after[i]
			}
			body.WriteString(s)
			if i != len(before)-1 && (!combined || i < 2) {
				if i == 1 && local {
					body.WriteString("operator\nprivate line\n")
				} else {
					fmt.Fprintf(&body, "anchor-%d\n", i)
				}
			}
		}
		return body.String()
	}
	indices := func(mask int) []int {
		var out []int
		for i := range before {
			if mask&(1<<i) != 0 {
				out = append(out, i)
			}
		}
		return out
	}
	count := 1 << len(before)
	originalSeed := []byte(render(0, false))
	var peer *TaskPreviewPeer
	var proposal blockProposal
	proposal.identity = "oracle"
	sources := make([]string, len(before))
	if combined {
		peer = &TaskPreviewPeer{}
		sources = []string{"both", "peer", "primary", "peer", "primary"}
		side := func(mask int) *TaskChange {
			return &TaskChange{Path: "code.txt", Kind: "modify", before: originalSeed, after: []byte(render(mask, false))}
		}
		proposal.mergePlan = mergeChanges(side(0b10101), side(0b01011))
		if proposal.report.Status != "clean" || !slices.Equal(proposal.sources, sources) {
			t.Fatal("wrong contributor segmentation", proposal.report, proposal.sources)
		}
	} else {
		proposal.doc = newTaskDocument(originalSeed, []byte(render(count-1, false)))
	}
	if len(proposal.doc.d.edits) != len(before) {
		t.Fatal("unusable oracle fixture")
	}
	for _, local := range []bool{false, true} {
		original := []byte(render(0, local))
		for mask := 0; mask < count; mask++ {
			live := projectInput{data: []byte(render(mask, local)), version: hostVersion{Inode: uint64(mask + 1)}}
			var held blockReceipt
			if mask != 0 {
				first, err := proposal.update(projectInput{data: original}, blockReceipt{}, &TaskBlockRequest{Indices: indices(mask), Peer: peer})
				must(t, err)
				if string(first.after) != string(live.data) {
					t.Fatal("wrong first installation", mask)
				}
				held = first.next
				held.digest = proposal.seal(held, live.version, live.data, original)
			}
			for selection := 1; selection < count; selection++ {
				if selection&mask != 0 && selection&mask != selection {
					continue
				}
				requested := indices(selection)
				undo := selection&mask == selection
				next, err := proposal.update(live, held, &TaskBlockRequest{Indices: requested, Undo: undo, Peer: peer})
				if err != nil {
					t.Fatal(local, mask, selection, err)
				}
				if string(next.original) != string(original) || string(next.after) != render(mask^selection, local) || len(next.delta.edits) != len(requested) {
					t.Fatal("wrong selective transition", local, mask, selection)
				}
				var ids []int
				for _, pos := range next.next.positions {
					ids = append(ids, pos[0])
				}
				if next.next.merged != combined || !slices.Equal(ids, indices(mask^selection)) {
					t.Fatal("unexpected active set", mask, selection)
				}
				for j, index := range requested {
					f := next.delta.fragments[j]
					oldText, newText := before[index], after[index]
					if undo {
						oldText, newText = newText, oldText
					}
					if f.source != sources[index] || strings.Join(f.removed, "") != oldText || strings.Join(f.inserted, "") != newText {
						t.Fatal("exposed local context or changed contributor", mask, selection, index)
					}
				}
			}
		}
	}
}

func TestTaskBlocksRejectAmbiguityAndOversize(t *testing.T) {
	for _, c := range []struct{ seed, result, local string }{
		{"x\nx\nmid\nlast\n", "x\nmid\nlast\n", "x\nx\nmid\nnew\n"},
		{"x\nx\nmid\nlast\n", "x\nx\nmid\nnew\n", "x\nmid\nlast\n"},
	} {
		doc := newTaskDocument([]byte(c.seed), []byte(c.result))
		proposal := blockProposal{mergePlan: mergePlan{doc: doc}}
		live := projectInput{data: []byte(c.local)}
		if _, err := proposal.update(live, blockReceipt{}, &TaskBlockRequest{Indices: []int{0}}); !errors.Is(err, ErrStale) {
			t.Fatal("ambiguous human or proposal alignment", err)
		}
	}
	for _, lines := range []bool{false, true} {
		prefix := "first\nanchor\n"
		end := strings.Repeat("x", maxTaskFile-len(prefix))
		if lines {
			end = strings.Repeat("row\n", maxTaskLines-3) + "last\n"
		}
		original := []byte(prefix + end)
		result := []byte("first\nmore\nanchor\nsmaller\n")
		if lines {
			result = []byte("first\nmore\nanchor\n" + strings.Repeat("row\n", maxTaskLines-3))
		}
		if !taskTextOK(original) || !taskTextOK(result) {
			t.Fatal("invalid input")
		}
		doc := newTaskDocument(original, result)
		proposal := blockProposal{mergePlan: mergePlan{doc: doc}}
		live := projectInput{data: original}
		if _, err := proposal.update(live, blockReceipt{}, &TaskBlockRequest{Indices: []int{0}}); !errors.Is(err, ErrCapacity) {
			t.Fatal("oversized partial result", lines, err)
		}
		both, err := proposal.update(live, blockReceipt{}, &TaskBlockRequest{Indices: []int{0, 1}})
		must(t, err)
		if string(both.after) != string(result) {
			t.Fatal("compensated changes lost")
		}
		next := projectInput{data: both.after}
		held := both.next
		held.digest = proposal.seal(held, next.version, next.data, original)
		if _, err := proposal.update(next, held, &TaskBlockRequest{Indices: []int{1}, Undo: true}); !errors.Is(err, ErrCapacity) {
			t.Fatal("oversized partial undo", err)
		}
		reverted, err := proposal.update(next, held, &TaskBlockRequest{Indices: []int{0, 1}, Undo: true})
		must(t, err)
		if string(reverted.after) != string(original) {
			t.Fatal("full undo failed")
		}
	}
}

func TestTaskBlocksNativeGrammar(t *testing.T) {
	q := TaskReviewRequest{ID: "task-" + strings.Repeat("a", 59), Access: ReviewPolicy{Allowed: []string{strings.Repeat("b", 64)}}, Action: "review"}
	read := blockRequest(q, false, 0, 65535)
	write := blockWrite(read, "blocks-v1-"+strings.Repeat("a", 96))
	undo := blockWrite(blockRequest(q, true, 1), write.Revision)
	for _, op := range []TaskReviewRequest{read, write, undo} {
		if !validBlockOperation(op) {
			t.Fatal("valid native request refused")
		}
	}
	for _, change := range []func(*TaskReviewRequest){
		func(op *TaskReviewRequest) { op.Confirm = false },
		func(op *TaskReviewRequest) { op.Revision = op.Revision[len("blocks-v1-"):] },
		func(op *TaskReviewRequest) { op.Revision = "blocks-v1-invalid" },
		func(op *TaskReviewRequest) { op.Action = "paths" },
		func(op *TaskReviewRequest) { op.Action = "undo" },
		func(op *TaskReviewRequest) { op.Action = "review"; op.Confirm = false },
		func(op *TaskReviewRequest) { op.Action = "review"; op.Revision = "" },
		func(op *TaskReviewRequest) { op.Blocks.Undo = true },
		func(op *TaskReviewRequest) { op.Blocks.File = strings.ToUpper(op.Blocks.File) },
		func(op *TaskReviewRequest) { op.Blocks.Context = "" },
		func(op *TaskReviewRequest) { op.Blocks.Cursor = "cursor" },
		func(op *TaskReviewRequest) { op.Files = []string{} },
		func(op *TaskReviewRequest) { op.Preview = &TaskPreviewRequest{} },
		func(op *TaskReviewRequest) {
			op.Blocks.Peer = &TaskPreviewPeer{ID: op.ID + "." + op.Blocks.File, File: op.Blocks.File}
		},
		func(op *TaskReviewRequest) {
			op.Blocks.Peer = &TaskPreviewPeer{ID: "task-" + strings.Repeat("c", 59), File: "invalid"}
		},
	} {
		request := write
		r := *write.Blocks
		request.Blocks = &r
		change(&request)
		if validBlockOperation(request) {
			t.Fatal("invalid native confirmation")
		}
	}
	var huge []int
	for i := 0; i <= 128; i++ {
		huge = append(huge, i)
	}
	for _, idx := range [][]int{nil, {}, huge, {-1}, {0, 0}, {1, 0}, {65536}} {
		if validBlockOperation(blockRequest(q, false, idx...)) {
			t.Fatal("invalid native set")
		}
	}
}

func TestTaskBlocksDenyMetadataAndPeers(t *testing.T) {
	seed, left, right := "first\nsecond\nlast\n", "left\nsecond\nlast\n", "right\nsecond\nlast\n"
	v, p, files := previewFixture(t, &seed)
	a, _ := previewAttempt(t, v, p, files, "a", &left)
	b, _ := previewAttempt(t, v, p, files, "b", &right)
	pair := blockRequest(mergeRequest(a, b), false, 0)
	if _, err := v.ReviewTask(t.Context(), pair); !errors.Is(err, ErrStale) {
		t.Fatal("unresolved task conflict", err)
	}
	pair.Blocks.Peer.Access.Allowed = nil
	noBlockEffect(t, v, pair)
	name := filepath.Join(p, "code.txt")
	q := blockRequest(a, false, 0)
	for _, bad := range []string{"\x00text", "\xff", strings.Repeat("x", maxTaskFile+1), strings.Repeat("\n", maxTaskLines+1)} {
		must(t, os.WriteFile(name, []byte(bad), 0600))
		noBlockEffect(t, v, q)
	}
	must(t, os.WriteFile(name, []byte(seed), 0600))
	alias := filepath.Join(p, "alias")
	must(t, os.Link(name, alias))
	noBlockEffect(t, v, q)
	must(t, os.Remove(name))
	must(t, os.Symlink("alias", name))
	noBlockEffect(t, v, q)
	taskText(t, a, "alias", seed)
	must(t, os.Remove(name))
	noBlockEffect(t, v, q)
	// A missing file must never be treated like an existing empty base.
	empty := ""
	second, dir, files := previewFixture(t, &empty)
	added, _ := previewAttempt(t, second, dir, files, "d", &right)
	must(t, os.Remove(filepath.Join(dir, "code.txt")))
	noBlockEffect(t, second, blockRequest(added, false, 0))
}
