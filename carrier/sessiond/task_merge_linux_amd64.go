//go:build linux && amd64

package sessiond

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path"
	"slices"
	"strings"
	"syscall"
)

// A merge is a read-only comparison. Only data from the two authorized
// task projections can contribute text to a public page. The project is
// compared separately, and contributes only a compatibility state.
type TaskPreviewPeer struct {
	ID, File string
	Access   ReviewPolicy
}

type TaskMerge struct {
	Status        string         `json:"status"`
	Reason        string         `json:"reason,omitempty"`
	ConflictCount int            `json:"conflictCount"`
	Conflicts     []TaskConflict `json:"conflicts"`
}

type TaskConflict struct {
	BaseStart int `json:"baseStart"`
	BaseLines int `json:"baseLines"`
	Primary   int `json:"primary"`
	Peer      int `json:"peer"`
}

type mergePlan struct {
	doc     taskDocument
	sources []string
	report  TaskMerge
	aligned bool
}

func mergeConflict(reason string) mergePlan {
	return mergePlan{report: TaskMerge{Status: "conflict", Reason: reason, ConflictCount: 1, Conflicts: []TaskConflict{}}}
}

// Insertion points touch both of their neighbours. A simultaneous
// insertion and replacement at the same boundary has no trusted ordering.
// Adjacent nonempty line edits commute.
func intersects(x, y lineEdit) bool {
	if x.start == x.end || y.start == y.end {
		return x.start <= y.end && y.start <= x.end
	}
	return x.start < y.end && y.start < x.end
}

// A unique match between retained lines is required for composition.
// Identical results from the same seed are handled before this check.
// Most sparse edits have a linear certificate: if no removed line appears
// in the result and no inserted line occurs in the seed, every shared
// occurrence is already matched, necessarily in order.
func stableEdits(doc taskDocument) bool {
	removed, inserted := map[string]bool{}, map[string]bool{}
	minus, plus := 0, 0
	for _, e := range doc.d.edits {
		minus += e.end - e.start
		plus += e.limit - e.next
		for _, s := range doc.a[e.start:e.end] {
			removed[s] = true
		}
		for _, s := range doc.b[e.next:e.limit] {
			inserted[s] = true
		}
	}
	for _, s := range doc.a {
		if inserted[s] {
			return uniqueAlignment(doc, minus, plus)
		}
	}
	for _, s := range doc.b {
		if removed[s] {
			return uniqueAlignment(doc, minus, plus)
		}
	}
	return true
}

// Every alignment no more expensive than the proposed script fits in
// -minus <= j-i <= plus. A tie is ambiguous only if it can match a line
// outside the proposed alignment. Reordering insertions and deletions
// within an unmatched gap alone does not provide a different alignment.
// Two rolling rows bound storage. Decline to guess beyond the work limit.
func uniqueAlignment(doc taskDocument, minus, plus int) bool {
	const maxCells = 4 << 20
	n, m := len(doc.a), len(doc.b)
	if (n+1)*min(m+1, minus+plus+1) > maxCells {
		return false
	}
	a, b := lineIDs(doc.a, doc.b)
	matched := make([]int, n)
	x, y := 0, 0
	for _, e := range doc.d.edits {
		for x < e.start {
			matched[x] = y + 1
			x++
			y++
		}
		x, y = e.end, e.limit
	}
	for x < n {
		matched[x] = y + 1
		x++
		y++
	}
	type cell struct {
		cost        int
		alternative bool
	}
	previous, current := make([]cell, m+1), make([]cell, m+1)
	for i := 0; i <= n; i++ {
		lo, hi := max(0, i-minus), min(m, i+plus)
		for j := lo; j <= hi; j++ {
			if i == 0 {
				current[j] = cell{cost: j}
				continue
			}
			best := cell{cost: n + m + 1}
			consider := func(c cell, step int, other bool) {
				cost := c.cost + step
				if cost < best.cost {
					best = cell{cost, c.alternative || other}
				} else if cost == best.cost {
					best.alternative = best.alternative || c.alternative || other
				}
			}
			if j < i+plus {
				consider(previous[j], 1, false)
			}
			if j > lo {
				consider(current[j-1], 1, false)
			}
			if j > 0 && a[i-1] == b[j-1] {
				consider(previous[j-1], 0, matched[i-1] != j)
			}
			current[j] = best
		}
		previous, current = current, previous
	}
	return previous[m].cost == minus+plus && !previous[m].alternative
}

type mergeSpan struct {
	lineEdit
	block int
}

// Split aligned replacements and pure deletions at the other side's
// boundaries. This lets a shared subrange appear once even if one edit
// continues on the next line. Never guess a split inside a resize.
func alignedSpans(own, other []lineEdit) []mergeSpan {
	var cuts []int
	for _, e := range other {
		if e.start != e.end {
			cuts = append(cuts, e.start, e.end)
		}
	}
	var out []mergeSpan
	j := 0
	for i, e := range own {
		if e.next == e.limit || e.end-e.start == e.limit-e.next {
			for j < len(cuts) && cuts[j] < e.end {
				cut := cuts[j]
				j++
				if cut <= e.start {
					continue
				}
				n := e.next
				if e.limit != e.next {
					n += cut - e.start
				}
				out = append(out, mergeSpan{lineEdit{e.start, cut, e.next, n}, i})
				e.start, e.next = cut, n
			}
		}
		out = append(out, mergeSpan{e, i})
	}
	return out
}

func mergeChanges(left, right *TaskChange) mergePlan {
	if left.Path != right.Path || left.mode != right.mode || (left.Kind == "add") != (right.Kind == "add") || !bytes.Equal(left.before, right.before) {
		return mergeConflict("different-base")
	}
	if left.Kind == right.Kind && bytes.Equal(left.after, right.after) {
		doc := newTaskDocument(left.before, left.after)
		sources := make([]string, len(doc.d.edits))
		for i := range sources {
			sources[i] = "both"
		}
		return mergePlan{doc: doc, sources: sources, report: TaskMerge{Status: "clean", Conflicts: []TaskConflict{}}}
	}
	if left.Kind == "add" {
		return mergeConflict("add-add")
	}
	if left.Kind == "delete" || right.Kind == "delete" {
		return mergeConflict("delete-modify")
	}
	a, b := newTaskDocument(left.before, left.after), newTaskDocument(right.before, right.after)
	if a.d.coarse || b.d.coarse {
		return mergeConflict("coarse")
	}
	if !stableEdits(a) || !stableEdits(b) {
		return mergeConflict("ambiguous")
	}
	return weave(a, b)
}

// Walk both ordered edit lists once, in seed coordinates. Keep adjacent
// changes distinct so their exact provenance survives pagination.
func weave(a, b taskDocument) mergePlan {
	report := TaskMerge{Status: "clean", Conflicts: []TaskConflict{}}
	doc := taskDocument{a: a.a}
	var sources []string
	at := 0
	appendEdit := func(e lineEdit, lines []string, source string) {
		if report.ConflictCount > 0 {
			return
		}
		doc.b = append(doc.b, a.a[at:e.start]...)
		edit := lineEdit{start: e.start, end: e.end, next: len(doc.b)}
		doc.b = append(doc.b, lines[e.next:e.limit]...)
		edit.limit = len(doc.b)
		doc.d.edits = append(doc.d.edits, edit)
		sources = append(sources, source)
		at = e.end
	}
	x, y := alignedSpans(a.d.edits, b.d.edits), alignedSpans(b.d.edits, a.d.edits)
	for i, j := 0, 0; i < len(x) || j < len(y); {
		if i < len(x) && j < len(y) && intersects(x[i].lineEdit, y[j].lineEdit) {
			u, v := x[i], y[j]
			if u.start == v.start && u.end == v.end && slices.Equal(a.b[u.next:u.limit], b.b[v.next:v.limit]) {
				appendEdit(u.lineEdit, a.b, "both")
				i++
				j++
				continue
			}
			report.Status = "conflict"
			report.Reason = "overlap"
			report.ConflictCount++
			if len(report.Conflicts) < maxPageBlocks {
				start := min(u.start, v.start)
				report.Conflicts = append(report.Conflicts, TaskConflict{BaseStart: start, BaseLines: max(u.end, v.end) - start, Primary: u.block, Peer: v.block})
			}
			if u.end <= v.end {
				i++
			}
			if v.end <= u.end {
				j++
			}
		} else if j == len(y) || i < len(x) && x[i].start < y[j].start {
			appendEdit(x[i].lineEdit, a.b, "primary")
			i++
		} else {
			appendEdit(y[j].lineEdit, b.b, "peer")
			j++
		}
	}
	if report.ConflictCount != 0 {
		return mergePlan{report: report}
	}
	doc.b = append(doc.b, a.a[at:]...)
	if len(doc.b) > maxTaskLines {
		return mergeConflict("capacity")
	}
	size := 0
	for i, s := range doc.b {
		size += len(s)
		if size > maxTaskFile {
			return mergeConflict("capacity")
		}
		if i < len(doc.b)-1 && !strings.HasSuffix(s, "\n") {
			return mergeConflict("ambiguous")
		}
	}
	return mergePlan{doc: doc, sources: sources, report: report, aligned: true}
}

// The project can have changed since publication. Only read data for a
// selected original. An occupied addition is a collision even if its bytes
// happen to match the proposal. Never open that unselected target for data.
type projectInput struct {
	version hostVersion
	state   string
	data    []byte
}

func readProjectInput(root string, source previewSource) projectInput {
	unavailable := projectInput{state: "unavailable"}
	project, err := openProject(root, source.device, source.inode)
	if err != nil {
		return unavailable
	}
	defer project.Close()
	c := source.change
	d, v, err := hostParent(project, c.Path)
	if err != nil {
		return unavailable
	}
	defer d.Close()
	name := path.Base(c.Path)
	held, err := pinLeaf(d, name)
	if errors.Is(err, syscall.ENOENT) {
		return projectInput{version: v, state: "absent"}
	}
	if c.Kind == "add" && (errors.Is(err, syscall.ELOOP) || errors.Is(err, syscall.EXDEV)) {
		return projectInput{version: v, state: "occupied"}
	}
	if err != nil {
		return unavailable
	}
	defer held.Close()
	if c.Kind == "add" {
		return projectInput{version: v, state: "occupied"}
	}
	var st syscall.Stat_t
	if syscall.Fstat(int(held.Fd()), &st) != nil || st.Mode != syscall.S_IFREG|uint32(c.mode) || st.Nlink != 1 || st.Dev != v.Parent ||
		st.Uid != uint32(os.Getuid()) || st.Gid != uint32(os.Getgid()) || st.Size < 0 || st.Size > maxTaskFile {
		return unavailable
	}
	if n, err := syscall.Listxattr(fdPath(held), nil); err != nil || n != 0 {
		return unavailable
	}
	f, err := os.OpenFile(fdPath(held), os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return unavailable
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, st.Size+1))
	if err != nil || int64(len(data)) != st.Size || !taskTextOK(data) {
		return unavailable
	}
	// Reacquire by name under the same directory descriptor and use the exact
	// publication checks, including extended attributes and change times.
	observed, err := readVersion(d, v, name, data, c.mode, false)
	if err != nil || observed.Inode != st.Ino || observed.Change != st.Ctim || observed.Modified != st.Mtim {
		return unavailable
	}
	return projectInput{version: observed, state: "present", data: data}
}

// An existing file has no task boundaries. Its diff can combine e.g. a
// deletion followed by a replacement into a single resize. Reuse component
// boundaries only for an exact match of both the whole seed interval and
// the whole emitted text. Keep partially shared components independent.
func recognizeComponents(proposal, human taskDocument) taskDocument {
	components := proposal.d.edits
	var split []lineEdit
	j := 0
	for _, h := range human.d.edits {
		for j < len(components) && components[j].start < h.start {
			j++
		}
		if j < len(components) && components[j].start == h.start {
			k := j
			for k+1 < len(components) && components[k].end < h.end && components[k].end == components[k+1].start && components[k].limit == components[k+1].next {
				k++
			}
			if k > j && components[k].end == h.end && slices.Equal(proposal.b[components[j].next:components[k].limit], human.b[h.next:h.limit]) {
				shift := h.next - components[j].next
				for _, piece := range components[j : k+1] {
					piece.next += shift
					piece.limit += shift
					split = append(split, piece)
				}
				j = k + 1
				continue
			}
		}
		split = append(split, h)
	}
	human.d.edits = split
	return human
}

func (live projectInput) compare(c *TaskChange, proposal taskDocument, aligned bool) string {
	switch live.state {
	case "absent":
		if c.Kind == "add" {
			return "unchanged"
		}
		if c.Kind == "delete" {
			return "already-present"
		}
		return "conflict"
	case "occupied":
		return "conflict"
	case "present":
		if bytes.Equal(live.data, c.before) {
			return "unchanged"
		}
		if c.Kind == "delete" {
			return "conflict"
		}
		if string(live.data) == strings.Join(proposal.b, "") {
			return "already-present"
		}
		// A composed result already has proven seed coordinates. Rediffing its
		// bytes can create spurious ambiguity when one task reuses a line that
		// the other removed. Single or identical results still need a proof.
		human := newTaskDocument(c.before, live.data)
		if proposal.d.coarse || human.d.coarse || !aligned && !stableEdits(proposal) || !stableEdits(human) {
			return "conflict"
		}
		if aligned {
			human = recognizeComponents(proposal, human)
		}
		if weave(proposal, human).report.Status == "clean" {
			return "compatible"
		}
		return "conflict"
	default:
		return "unavailable"
	}
}
