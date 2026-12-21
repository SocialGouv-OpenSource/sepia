//go:build linux && amd64

package sessiond

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func editOf(a, b string) TaskChange {
	return TaskChange{Path: "code.txt", Kind: "modify", mode: 0600, before: []byte(a), after: []byte(b)}
}

// Count every pair of subsequence index sets on small repeated inputs.
// This independent oracle distinguishes multiple alignments of the same
// retained text from insert/delete permutations within an unmatched gap.
func TestTaskMergeAlignmentOracle(t *testing.T) {
	type sample struct {
		lines   []string
		subsets map[string]int
	}
	var cases []sample
	for n := 0; n <= 4; n++ {
		for word := 0; word < 1<<n; word++ {
			var lines []string
			for i := 0; i < n; i++ {
				lines = append(lines, []string{"a\n", "b\n"}[(word>>i)&1])
			}
			subsets := map[string]int{}
			for bits := 0; bits < 1<<n; bits++ {
				key := ""
				for i, line := range lines {
					if bits&(1<<i) != 0 {
						key += line
					}
				}
				subsets[key]++
			}
			cases = append(cases, sample{lines, subsets})
		}
	}
	for _, x := range cases {
		for _, y := range cases {
			longest, count := -1, 0
			for value, n := range x.subsets {
				m := y.subsets[value]
				if m == 0 || len(value) < longest {
					continue
				}
				if len(value) > longest {
					longest = len(value)
					count = 0
				}
				count += m * n
			}
			doc := taskDocument{x.lines, y.lines, diffLines(x.lines, y.lines)}
			if stableEdits(doc) != (count == 1) {
				t.Fatalf("alignment %q -> %q has %d optima", x.lines, y.lines, count)
			}
		}
	}
	// Above the bounded ambiguity check, refuse a changed repeated run.
	large := newTaskDocument([]byte(strings.Repeat("x\n", 4096)), []byte(strings.Repeat("x\n", 2048)))
	if stableEdits(large) {
		t.Fatal("unproved alignment accepted")
	}
}

func TestTaskMergeDisjointAndOverlapping(t *testing.T) {
	for maskA := 1; maskA < 64; maskA++ {
		for maskB := 1; maskB < 64; maskB++ {
			var base, a, b, want strings.Builder
			for i := 0; i < 6; i++ {
				line := fmt.Sprintf("line%d\n", i)
				x, y := line, line
				if maskA&(1<<i) != 0 {
					x = "left-" + line
				}
				if maskB&(1<<i) != 0 {
					y = "right-" + line
				}
				base.WriteString(line)
				a.WriteString(x)
				b.WriteString(y)
				if x != line {
					want.WriteString(x)
				} else {
					want.WriteString(y)
				}
			}
			left, right := editOf(base.String(), a.String()), editOf(base.String(), b.String())
			plan := mergeChanges(&left, &right)
			if maskA&maskB != 0 {
				if plan.report.Status != "conflict" || plan.report.Reason != "overlap" || len(plan.report.Conflicts) == 0 || len(plan.doc.b) != 0 {
					t.Fatal("overlap silently resolved", maskA, maskB)
				}
				continue
			}
			if plan.report.Status != "clean" || strings.Join(plan.doc.b, "") != want.String() {
				t.Fatal("lost disjoint edit", maskA, maskB)
			}
			if len(plan.sources) != len(plan.doc.d.edits) || !slices.Contains(plan.sources, "primary") || !slices.Contains(plan.sources, "peer") {
				t.Fatal("missing source")
			}
		}
	}
}

func TestTaskMergeSharedEditsAndInsertions(t *testing.T) {
	for _, c := range []struct{ base, left, right, want, origins string }{
		{"a\nb\nc\n", "A\nB\nc\n", "a\nB\nc\n", "A\nB\nc\n", "primary,both"},
		{"a\nb\nc\nd\n", "A\nB\nc\nd\n", "a\nB\nC\nd\n", "A\nB\nC\nd\n", "primary,both,peer"},
		{"a\nb\nc\nd\n", "c\nd\n", "a\nd\n", "d\n", "primary,both,peer"},
		{"a\nb\nc\n", "A\nb\nc\n", "A\nb\nC\n", "A\nb\nC\n", "both,peer"},
		{"a\nb\nc\n", "first\na\nb\nc\n", "a\nb\nc\nlast", "first\na\nb\nc\nlast", "primary,peer"},
		{"a\r\nb\r\nc", "A\r\nb\r\nc", "a\r\nb\r\nC", "A\r\nb\r\nC", "primary,peer"},
		{"a\nb\nc\n", "b\nc\n", "a\nb\n", "b\n", "primary,peer"},
		{"a\nb\n", "a\nsame\nb\n", "a\nsame\nb\n", "a\nsame\nb\n", "both"},
		{"a\na\n", "a\n", "a\n", "a\n", "both"},
	} {
		left, right := editOf(c.base, c.left), editOf(c.base, c.right)
		got := mergeChanges(&left, &right)
		swapped := mergeChanges(&right, &left)
		if got.report.Status != "clean" || strings.Join(got.doc.b, "") != c.want || strings.Join(got.sources, ",") != c.origins ||
			swapped.report.Status != "clean" || got.doc.render("code.txt", "modify") != swapped.doc.render("code.txt", "modify") {
			t.Fatal("wrong merge", c, got.report, got.sources)
		}
	}
}

func TestTaskMergeConservativeConflicts(t *testing.T) {
	for _, c := range []struct{ base, left, right, reason string }{
		{"a\nb\n", "a\nx\nb\n", "a\ny\nb\n", "overlap"},
		{"a\nb\n", "a\nx\nb\n", "a\nB\n", "overlap"},
		{"a\nb\n", "a\nx\nb\n", "A\nb\n", "overlap"},
		{"a\nb\n", "a\nB", "a\nb\ntrailer\n", "overlap"},
		{"a\nb\na\n", "a\na\na\n", "X\nb\na\n", "ambiguous"},
		{"a\na\nb\nc\n", "a\nb\nc\n", "a\na\nb\nC\n", "ambiguous"},
		{strings.Repeat("a\n", 500) + "end\n", strings.Repeat("x\n", 500) + "end\n", strings.Repeat("a\n", 500) + "END\n", "coarse"},
		{"a\nb\nc\n", strings.Repeat("x", maxTaskFile/2) + "\nb\nc\n", "a\nb\n" + strings.Repeat("y", maxTaskFile/2), "capacity"},
		{"a\nb\nc\n", strings.Repeat("x\n", maxTaskLines/2) + "a\nb\nc\n", "a\nb\nc\n" + strings.Repeat("y\n", maxTaskLines/2), "capacity"},
	} {
		left, right := editOf(c.base, c.left), editOf(c.base, c.right)
		for _, plan := range []mergePlan{mergeChanges(&left, &right), mergeChanges(&right, &left)} {
			if plan.report.Status != "conflict" || plan.report.Reason != c.reason || len(plan.doc.b) != 0 || len(plan.sources) != 0 {
				t.Fatalf("expected %s, got %+v", c.reason, plan.report)
			}
		}
	}
}

func TestTaskMergeConflictEnvelope(t *testing.T) {
	var base, a, b strings.Builder
	for i := 0; i < 280; i++ {
		fmt.Fprintf(&base, "seed\nanchor-%d\n", i)
		fmt.Fprintf(&a, "left\nanchor-%d\n", i)
		fmt.Fprintf(&b, "right\nanchor-%d\n", i)
	}
	left, right := editOf(base.String(), a.String()), editOf(base.String(), b.String())
	r := mergeChanges(&left, &right).report
	if r.Status != "conflict" || r.Reason != "overlap" || r.ConflictCount != 280 || len(r.Conflicts) != 128 {
		t.Fatal("conflict count or cap", r.Status, r.Reason, r.ConflictCount, len(r.Conflicts))
	}
	for i, c := range r.Conflicts {
		if c != (TaskConflict{2 * i, 1, i, i}) {
			t.Fatal("wrong conflict coordinates", c)
		}
	}
}

func mergeRequest(a, b TaskReviewRequest) TaskReviewRequest {
	a.Preview = &TaskPreviewRequest{File: a.Access.Allowed[0], Peer: &TaskPreviewPeer{ID: b.ID, File: b.Access.Allowed[0], Access: b.Access}}
	return a
}

func TestTaskMergeProjectionAndProject(t *testing.T) {
	seed := "one\ntwo\nthree\nfour\nfive\n"
	a, b := "ONE\ntwo\nthree\nfour\nfive\n", "one\ntwo\nthree\nfour\nFIVE\n"
	v, p, files := previewFixture(t, &seed)
	first, w1 := previewAttempt(t, v, p, files, "a", &a)
	second, w2 := previewAttempt(t, v, p, files, "b", &b)
	q := mergeRequest(first, second)
	check := func(body, state string) TaskReview {
		t.Helper()
		must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte(body), 0600))
		r := pageOf(t, v, q)
		m := r.Preview
		if m.Mode != "merge" || m.Merge == nil || m.Merge.Status != "clean" || m.ProjectState != state || len(m.Blocks) != 2 ||
			m.Blocks[0].Source != "primary" || m.Blocks[1].Source != "peer" || m.Blocks[0].BaseStart != 0 || m.Blocks[1].BaseStart != 4 {
			t.Fatal("wrong merge state", m)
		}
		raw, err := json.Marshal(r)
		must(t, err)
		if strings.Contains(string(raw), "private-human") {
			t.Fatal("project bytes escaped")
		}
		text := m.Header + m.Blocks[0].Text + m.Blocks[1].Text
		if !strings.Contains(text, "+ONE\n") || !strings.Contains(text, "+FIVE\n") {
			t.Fatal(text)
		}
		taskText(t, q, "code.txt", body)
		return r
	}
	check(seed, "unchanged")
	check("ONE\ntwo\nthree\nfour\nFIVE\n", "already-present")
	check("one\ntwo\nprivate-human\nfour\nfive\n", "compatible")
	r := check("private-human\ntwo\nthree\nfour\nfive\n", "conflict")
	applied := choose(first, reviewed(t, v, first), "apply", 0)
	applied.Revision = r.Revision
	if _, err := v.ReviewTask(t.Context(), applied); !errors.Is(err, ErrUnsafe) {
		t.Fatal("merge became actionable", err)
	}
	for _, dir := range []string{w1, w2} {
		if _, err := os.Stat(filepath.Join(dir, "receipts")); !os.IsNotExist(err) {
			t.Fatal("merge wrote a receipt")
		}
	}
	taskText(t, q, "code.txt", "private-human\ntwo\nthree\nfour\nfive\n")
}

func TestTaskMergeKindsAndEmptyFiles(t *testing.T) {
	seed, blank, a, b := "seed\n", "", "a", "b"
	for _, c := range []struct {
		base, left, right *string
		kind, reason      string
	}{
		{nil, &a, &b, "add", "add-add"}, {nil, &blank, &a, "add", "add-add"},
		{nil, &blank, &blank, "add", ""}, {nil, &a, &a, "add", ""},
		{&seed, nil, &a, "delete", "delete-modify"}, {&seed, &a, nil, "modify", "delete-modify"},
		{&seed, nil, nil, "delete", ""}, {&blank, nil, &a, "delete", "delete-modify"},
	} {
		v, p, files := previewFixture(t, c.base)
		first, _ := previewAttempt(t, v, p, files, "a", c.left)
		second, _ := previewAttempt(t, v, p, files, "b", c.right)
		q := mergeRequest(first, second)
		page := pageOf(t, v, q).Preview
		if page.Kind != c.kind || page.Merge == nil || page.Merge.Reason != c.reason {
			t.Fatal("kind", c.kind, c.reason, page)
		}
		if c.reason == "" {
			if page.Merge.Status != "clean" || page.Header == "" || page.ProjectState != "unchanged" {
				t.Fatal("identical outputs")
			}
			if c.base == nil {
				must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte(*c.left), 0600))
				if pageOf(t, v, q).Preview.ProjectState != "conflict" {
					t.Fatal("occupied unselected target")
				}
				name := filepath.Join(p, "code.txt")
				must(t, os.Remove(name))
				must(t, os.Symlink("seed.txt", name))
				if pageOf(t, v, q).Preview.ProjectState != "conflict" {
					t.Fatal("occupied unselected link")
				}
			}
		} else if page.Merge.Status != "conflict" || len(page.Blocks) != 0 || page.Header != "" || page.Next != "" || page.ProjectState != "not-checked" {
			t.Fatal("partial text offered for conflict")
		}
	}
}

func TestTaskMergeDifferentSeedAndRefusals(t *testing.T) {
	seed, a, b := "seed\n", "same\n", "same\n"
	v, p, files := previewFixture(t, &seed)
	first, _ := previewAttempt(t, v, p, files, "a", &a)
	must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte("different\n"), 0600))
	second, w := previewAttempt(t, v, p, files, "b", &b)
	good := mergeRequest(first, second)
	m := pageOf(t, v, good).Preview
	if m.Merge == nil || m.Merge.Reason != "different-base" || m.Total != 0 || len(m.Blocks) != 0 {
		t.Fatal("mismatched seeds combined", m)
	}
	denied := func(q TaskReviewRequest) {
		t.Helper()
		r, err := v.ReviewTask(t.Context(), q)
		if err == nil || r.Preview != nil || len(r.Changes) > 0 {
			t.Fatal("invalid merge released a page", err)
		}
	}
	denied(mergeRequest(first, first))
	q := mergeRequest(first, second)
	q.Preview.CompareProject = true
	denied(q)
	q = mergeRequest(first, second)
	q.Preview.Peer.Access.Allowed = nil
	denied(q)
	q = mergeRequest(first, second)
	q.Preview.Peer.Access.Digests = []string{"absent"}
	denied(q)
	q = mergeRequest(first, second)
	q.Preview.Peer.File = "code.txt"
	denied(q)
	q = mergeRequest(first, second)
	q.Preview.Peer.ID = "../slots/" + q.Preview.Peer.ID
	denied(q)
	q = mergeRequest(first, second)
	q.Preview.Cursor = pageCursor("unrelated", 0, 0)
	denied(q)
	// Two individually visible IDs on different paths are not a pair.
	must(t, os.WriteFile(filepath.Join(w, "current/seed.txt"), []byte("second-file"), 0600))
	paths := second
	paths.Action = "paths"
	listing, err := v.ReviewTask(t.Context(), paths)
	must(t, err)
	q = mergeRequest(first, second)
	q.Preview.Peer.File = listing.Changes[1].ID
	q.Preview.Peer.Access.Allowed = []string{q.Preview.Peer.File}
	denied(q)
}

func TestTaskMergeCursorBindsBothSnapshotsAndProject(t *testing.T) {
	seed := "one\ntwo\nthree\n"
	a, b := strings.Repeat("x", maxReviewFile+8)+"\ntwo\nthree\n", "one\ntwo\nTHREE\n"
	v, p, files := previewFixture(t, &seed)
	first, _ := previewAttempt(t, v, p, files, "a", &a)
	second, w := previewAttempt(t, v, p, files, "b", &b)
	q := mergeRequest(first, second)
	start := pageOf(t, v, q)
	if start.Preview.Next == "" || start.Preview.Blocks[0].Source != "primary" {
		t.Fatal("missing merge continuation")
	}
	if got, pages := collectPages(t, v, q); pages != 2 || !strings.Contains(got, "+THREE\n") {
		t.Fatal("incomplete merged text")
	}
	stale := func(bad TaskReviewRequest) {
		t.Helper()
		if _, err := v.ReviewTask(t.Context(), bad); !errors.Is(err, ErrStale) {
			t.Fatal("stale cursor admitted", err)
		}
	}
	other := first
	other.Preview = &TaskPreviewRequest{File: q.Preview.File, Cursor: start.Preview.Next}
	stale(other)
	q.Preview.Cursor = start.Preview.Next
	q.Preview.Peer.Access.Allowed = append([]string{second.Access.Allowed[0]}, strings.Repeat("c", 64))
	stale(q)
	q.Preview.Peer.Access = second.Access
	must(t, os.WriteFile(filepath.Join(w, "current/seed.txt"), []byte("revised peer"), 0600))
	stale(q)
	q.Preview.Cursor = ""
	next := pageOf(t, v, q).Preview.Next
	must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte("one\nchanged\nthree\n"), 0600))
	q.Preview.Cursor = next
	stale(q)
	q.Preview.Cursor = ""
	inspect, err := v.Manage(t.Context(), "inspect", second.ID, "")
	must(t, err)
	archived, err := v.Manage(t.Context(), "release", second.ID, inspect.Reservations[0].Revision)
	must(t, err)
	q.Preview.Peer.ID = archived.Archive
	if pageOf(t, v, q).Preview.ProjectState != "compatible" {
		t.Fatal("archived peer not reviewable")
	}
}

func TestTaskProjectComparisonStaysPrivate(t *testing.T) {
	seed, a := "one\ntwo\nthree\n", "ONE\ntwo\nthree\n"
	v, p, files := previewFixture(t, &seed)
	q, _ := previewAttempt(t, v, p, files, "a", &a)
	q.Preview = &TaskPreviewRequest{File: q.Access.Allowed[0], CompareProject: true}
	name := filepath.Join(p, "code.txt")
	check := func(state string) {
		t.Helper()
		r := pageOf(t, v, q)
		raw, err := json.Marshal(r)
		must(t, err)
		if r.Preview.ProjectState != state || r.Preview.Mode != "project" || r.Preview.Merge != nil ||
			strings.Contains(string(raw), "private-human") || !strings.Contains(string(raw), "+ONE") {
			t.Fatal("project comparison", state, r.Preview.ProjectState)
		}
	}
	check("unchanged")
	for _, c := range []struct{ body, want string }{
		{a, "already-present"}, {"one\ntwo\nprivate-human\n", "compatible"}, {"private-human\ntwo\nthree\n", "conflict"},
		{"\x00private-human", "unavailable"}, {strings.Repeat("a", maxTaskFile+1), "unavailable"},
	} {
		must(t, os.WriteFile(name, []byte(c.body), 0600))
		check(c.want)
		taskText(t, q, "code.txt", c.body)
	}
	must(t, os.WriteFile(name, []byte(seed), 0600))
	must(t, os.Link(name, filepath.Join(p, "also.txt")))
	check("unavailable")
	must(t, os.Remove(name))
	check("conflict")
	must(t, os.Symlink(filepath.Join(p, "also.txt"), name))
	check("unavailable")
}

func TestTaskMergePreservesProvenCoordinates(t *testing.T) {
	seed := "A\nK\nB\nU\nC\n"
	a, b := "X\nK\nB\nU\nC\n", "A\nK\nA\nU\nC\n"
	combined, human := "X\nK\nA\nU\nC\n", "A\nK\nB\nU\nD\n"
	v, p, files := previewFixture(t, &seed)
	first, _ := previewAttempt(t, v, p, files, "a", &a)
	second, _ := previewAttempt(t, v, p, files, "b", &b)
	must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte(human), 0600))
	live := projectInput{state: "present", data: []byte(human)}
	only := editOf(seed, combined)
	if live.compare(&only, newTaskDocument(only.before, only.after), false) != "conflict" {
		t.Fatal("missing proof for unscoped edit")
	}
	q := mergeRequest(first, second)
	r := pageOf(t, v, q)
	if r.Preview.Merge.Status != "clean" || r.Preview.ProjectState != "compatible" {
		t.Fatal("lost proven coordinates of component changes")
	}
	if got := r.Preview.Blocks; len(got) != 2 || got[0].BaseStart != 0 || got[1].BaseStart != 2 {
		t.Fatal("wrong seed positions")
	}
	taskText(t, q, "code.txt", human)
}

func TestTaskMergeLocalCombinedResize(t *testing.T) {
	seed := "z\nmiddle\na\nb\nc\nd\n"
	a, b := "z\nmiddle\nb\nc\nd\n", "z\nmiddle\na\nB\nc\nd\n"
	v, p, files := previewFixture(t, &seed)
	first, _ := previewAttempt(t, v, p, files, "a", &a)
	second, _ := previewAttempt(t, v, p, files, "b", &b)
	q := mergeRequest(first, second)
	for _, c := range []struct{ local, want string }{
		{"z\nmiddle\nB\nc\nD\n", "compatible"},
		{"z\nmiddle\na\nB\nc\nD\n", "compatible"},
		{"Z\nextra\nmiddle\nB\nc\nD\n", "compatible"},
		{"z\nmiddle\nX\nc\nD\n", "conflict"},
		{"z\nmiddle\nB\nB\nB\nc\nD\n", "conflict"},
		{"z\nmiddle\nb\nc\nD\n", "compatible"},
	} {
		must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte(c.local), 0600))
		r := pageOf(t, v, q)
		if r.Preview.ProjectState != c.want || len(r.Preview.Blocks) != 2 || r.Preview.Blocks[0].Source != "primary" || r.Preview.Blocks[1].Source != "peer" {
			t.Fatal("local resize lost provenance", c, r.Preview.ProjectState)
		}
		taskText(t, q, "code.txt", c.local)
	}
}

// Exercise the byte and line ceilings together with sparse changes past
// the Myers budget, eight full pages and a third writer on the project.
func TestTaskMergeAtBothLimits(t *testing.T) {
	const stride = 128
	var seed, primary, peer, local strings.Builder
	for i := 0; i < maxTaskLines; i++ {
		base := fmt.Sprintf("row-%05d: base\n", i)
		a, b, h := base, base, base
		switch i % stride {
		case 10:
			a = strings.Replace(base, "base", "left", 1)
		case 74:
			b = strings.Replace(base, "base", "peer", 1)
		case 42:
			h = strings.Replace(base, "base", "mine", 1)
		}
		seed.WriteString(base)
		primary.WriteString(a)
		peer.WriteString(b)
		local.WriteString(h)
	}
	base, a, b, h := seed.String(), primary.String(), peer.String(), local.String()
	for _, s := range []string{base, a, b, h} {
		if len(s) != maxTaskFile || strings.Count(s, "\n") != maxTaskLines {
			t.Fatal("fixture misses the upper boundary")
		}
	}
	v, p, files := previewFixture(t, &base)
	first, _ := previewAttempt(t, v, p, files, "a", &a)
	second, _ := previewAttempt(t, v, p, files, "b", &b)
	q := mergeRequest(first, second)
	name := filepath.Join(p, "code.txt")
	must(t, os.WriteFile(name, []byte(h), 0600))
	const total = 2 * maxTaskLines / stride
	seen := 0
	for page := 0; page < total/maxPageBlocks; page++ {
		out := pageOf(t, v, q).Preview
		if out.Merge == nil || out.Merge.Status != "clean" || out.ProjectState != "compatible" || out.Total != total || out.Coarse || len(out.Blocks) != maxPageBlocks {
			t.Fatalf("incomplete page %d: %s (%d / %d blocks)", page, out.ProjectState, len(out.Blocks), out.Total)
		}
		for _, block := range out.Blocks {
			line, source, word := 10+seen*stride/2, "primary", "left"
			if seen%2 != 0 {
				source, word = "peer", "peer"
			}
			want := fmt.Sprintf("-row-%05d: base\n+row-%05d: %s\n", line, line, word)
			if block.Index != seen || block.BaseStart != line || block.ResultStart != line || block.BaseLines != 1 || block.ResultLines != 1 || block.Source != source ||
				!strings.Contains(block.Text, want) || strings.Contains(block.Text, "mine") {
				t.Fatalf("bad hunk %d", seen)
			}
			seen++
		}
		if (out.Next == "") != (seen == total) {
			t.Fatal("premature or trailing page")
		}
		q.Preview.Cursor = out.Next
	}
	taskText(t, q, "code.txt", h)
	changed := strings.Replace(h, "row-65482: base", "row-65482: mine", 1)
	must(t, os.WriteFile(name, []byte(changed), 0600))
	if pageOf(t, v, q).Preview.ProjectState != "conflict" {
		t.Fatal("missed conflict on the last page")
	}
	taskText(t, q, "code.txt", changed)
}
