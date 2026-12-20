//go:build linux && amd64

package sessiond

import (
	"bytes"
	"fmt"
	"slices"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// These limits cover read-only analysis. They never increase the whole-file
// application limit, the receipt budget or the checkpoint restore limits.
const (
	maxTaskFile     = 1 << 20
	maxTaskLines    = 1 << 16
	maxEditDistance = 192
	maxEditWork     = 1 << 20
)

func taskTextOK(b []byte) bool {
	if len(b) > maxTaskFile || !utf8.Valid(b) || bytes.IndexByte(b, 0) >= 0 {
		return false
	}
	lines := bytes.Count(b, []byte{'\n'})
	if len(b) > 0 && b[len(b)-1] != '\n' {
		lines++
	}
	return lines <= maxTaskLines
}

// Zero-based half-open spans in the seed and result. Keep line endings in
// the line strings: neither CRLF nor an absent final LF can compare equal.
type lineEdit struct{ start, end, next, limit int }
type lineDiff struct {
	edits  []lineEdit
	coarse bool
}
type taskDocument struct {
	a, b []string
	d    lineDiff
}

func newTaskDocument(before, after []byte) taskDocument {
	a, b := bytesToLines(before), bytesToLines(after)
	return taskDocument{a, b, diffLines(a, b)}
}

func bytesToLines(b []byte) []string {
	rows := strings.SplitAfter(string(b), "\n")
	if rows[len(rows)-1] == "" {
		rows = rows[:len(rows)-1]
	}
	return rows
}

func lineIDs(before, after []string) ([]int, []int) {
	// Intern exact lines once. An adversarial run of long, nearly equal
	// strings cannot turn a frontier step into a fresh unbounded byte scan.
	ids := make(map[string]int, len(before))
	intern := func(lines []string) []int {
		out := make([]int, len(lines))
		for i, s := range lines {
			id := ids[s]
			if id == 0 {
				id = len(ids) + 1
				ids[s] = id
			}
			out[i] = id
		}
		return out
	}
	return intern(before), intern(after)
}

func diffLines(before, after []string) lineDiff {
	a, b := lineIDs(before, after)
	work := maxEditWork
	var d lineDiff
	// Small edit distances get a shortest script. Larger changes use ordered
	// unique-line anchors, then the same bounded search in each gap. Never
	// recurse into the fallback or discard text when the work budget runs out.
	var gap func(lineEdit, bool)
	gap = func(r lineEdit, allowAnchors bool) {
		for r.start < r.end && r.next < r.limit && a[r.start] == b[r.next] {
			r.start++
			r.next++
		}
		for r.start < r.end && r.next < r.limit && a[r.end-1] == b[r.limit-1] {
			r.end--
			r.limit--
		}
		if r.start == r.end || r.next == r.limit {
			if r.start != r.end || r.next != r.limit {
				d.edits = append(d.edits, r)
			}
			return
		}
		if steps, ok := shortestEdits(a[r.start:r.end], b[r.next:r.limit], &work); ok {
			for _, e := range steps {
				e.start += r.start
				e.end += r.start
				e.next += r.next
				e.limit += r.next
				d.edits = append(d.edits, e)
			}
			return
		}
		if allowAnchors {
			anchors := orderedAnchors(a[r.start:r.end], b[r.next:r.limit])
			if len(anchors) > 0 {
				i, j := r.start, r.next
				for _, pair := range anchors {
					x, y := r.start+pair[0], r.next+pair[1]
					gap(lineEdit{i, x, j, y}, false)
					i, j = x+1, y+1
				}
				gap(lineEdit{i, r.end, j, r.limit}, false)
				return
			}
		}
		d.coarse = true
		d.edits = append(d.edits, r)
	}
	gap(lineEdit{0, len(a), 0, len(b)}, true)
	return d
}

// Myers frontier on diagonal k=2*i-distance. Trace storage is bounded by
// maxEditDistance, independent of file size. Ties always prefer deletion.
func shortestEdits(a, b []int, work *int) ([]lineEdit, bool) {
	if len(a) > len(b)+maxEditDistance || len(b) > len(a)+maxEditDistance || *work <= 0 {
		return nil, false
	}
	var trace [][]int
	for distance := 0; distance <= maxEditDistance; distance++ {
		row := make([]int, distance+1)
		for i := range row {
			if *work <= 0 {
				return nil, false
			}
			*work--
			x := 0
			if distance > 0 {
				prev := trace[distance-1]
				if i == 0 || i < distance && prev[i-1] < prev[i] {
					x = prev[i]
				} else {
					x = prev[i-1] + 1
				}
			}
			y := x - (2*i - distance)
			for x < len(a) && y < len(b) && a[x] == b[y] {
				if *work <= 0 {
					return nil, false
				}
				*work--
				x++
				y++
			}
			row[i] = x
			if x == len(a) && y == len(b) {
				var edits []lineEdit
				for d := distance; d > 0; d-- {
					prev := trace[d-1]
					deletion := i > 0 && (i == d || prev[i-1] >= prev[i])
					if deletion {
						i--
					}
					x = prev[i]
					y = x - (2*i - (d - 1))
					e := lineEdit{x, x, y, y}
					if deletion {
						e.end++
					} else {
						e.limit++
					}
					// Backtracking encounters adjacent insertions/deletions backwards.
					if n := len(edits); n > 0 && edits[n-1].start == e.end && edits[n-1].next == e.limit {
						edits[n-1].start = x
						edits[n-1].next = y
					} else {
						edits = append(edits, e)
					}
				}
				slices.Reverse(edits)
				return edits, true
			}
		}
		trace = append(trace, row)
	}
	return nil, false
}

// Patience anchors are the longest increasing subsequence of positions
// for lines occurring exactly once on both sides. Iterate in file order.
func orderedAnchors(a, b []int) [][2]int {
	unique := func(lines []int) map[int]int {
		pos := make(map[int]int, len(lines))
		for i, v := range lines {
			if _, seen := pos[v]; seen {
				pos[v] = -1
			} else {
				pos[v] = i
			}
		}
		return pos
	}
	left, right := unique(a), unique(b)
	var tails []int
	previous := make([]int, len(a))
	for i, v := range a {
		j, ok := right[v]
		if left[v] != i || !ok || j < 0 {
			continue
		}
		k := sort.Search(len(tails), func(k int) bool { return right[a[tails[k]]] > j })
		if k > 0 {
			previous[i] = tails[k-1]
		}
		if k == len(tails) {
			tails = append(tails, i)
		} else {
			tails[k] = i
		}
	}
	if len(tails) == 0 {
		return nil
	}
	pairs := make([][2]int, len(tails))
	i := tails[len(tails)-1]
	for k := len(pairs) - 1; k >= 0; k-- {
		pairs[k] = [2]int{i, right[a[i]]}
		i = previous[i]
	}
	return pairs
}

func diffHeader(name, kind string) string {
	old, newName := "a/"+name, "b/"+name
	if kind == "add" {
		old = "/dev/null"
	}
	if kind == "delete" {
		newName = "/dev/null"
	}
	return fmt.Sprintf("--- %s\n+++ %s\n", old, newName)
}

// Count every escaped byte, retaining just the requested UTF-8 window.
// A pair of one-MiB lines can render to over 12 MiB. Never allocate that
// expanded hunk once per continuation. A zero stop selects inline rendering.
type diffWindow struct {
	dst               *strings.Builder
	start, stop, size int
	invalid           bool
}

func (w *diffWindow) add(s string) {
	if w.stop == 0 {
		w.dst.WriteString(s)
		return
	}
	pos := w.size
	w.size += len(s)
	if s == "" || w.size <= w.start || pos >= w.stop {
		return
	}
	lo := max(0, w.start-pos)
	if !utf8.RuneStart(s[lo]) {
		w.invalid = true
		return
	}
	hi := min(len(s), w.stop-pos)
	for hi < len(s) && !utf8.RuneStart(s[hi]) {
		hi--
	}
	w.dst.WriteString(s[lo:hi])
}

var asciiEscape = func() (out [128]string) {
	for i := range out {
		if !unicode.IsPrint(rune(i)) {
			out[i] = fmt.Sprintf("\\u{%x}", i)
		}
	}
	out['\\'] = "\\\\"
	out['\r'] = "\\r"
	out['\t'] = "\\t"
	return
}()

func emitLines(out *diffWindow, mark string, lines []string) {
	for _, l := range lines {
		out.add(mark)
		body := strings.TrimSuffix(l, "\n")
		start := 0
		for i, r := range body {
			if r < 128 && asciiEscape[r] == "" || r >= 128 && unicode.IsPrint(r) {
				continue
			}
			if start < i {
				out.add(body[start:i])
			}
			if r < 128 {
				out.add(asciiEscape[r])
			} else {
				out.add(fmt.Sprintf("\\u{%x}", r))
			}
			start = i + utf8.RuneLen(r)
		}
		out.add(body[start:])
		out.add("\n")
		if len(l) == len(body) {
			out.add("\\ No newline at end of file\n")
		}
	}
}

// Independent hunks have at most three lines of context on each side.
// Split a short shared gap once, without duplicating context in the page.
func (doc taskDocument) hunk(out *diffWindow, index int) {
	e := doc.d.edits[index]
	head, tail := min(3, e.start), min(3, len(doc.a)-e.end)
	if index > 0 {
		head = min(head, (e.start-doc.d.edits[index-1].end+1)/2)
	}
	if index+1 < len(doc.d.edits) {
		tail = min(tail, (doc.d.edits[index+1].start-e.end)/2)
	}
	left, right := e.end-e.start+head+tail, e.limit-e.next+head+tail
	pos := func(start, count int) int {
		if count == 0 {
			return start
		}
		return start + 1
	}
	out.add(fmt.Sprintf("@@ -%d,%d +%d,%d @@\n", pos(e.start-head, left), left, pos(e.next-head, right), right))
	emitLines(out, " ", doc.a[e.start-head:e.start])
	emitLines(out, "-", doc.a[e.start:e.end])
	emitLines(out, "+", doc.b[e.next:e.limit])
	emitLines(out, " ", doc.a[e.end:e.end+tail])
}

func (doc taskDocument) render(name, kind string) string {
	var out strings.Builder
	out.WriteString(diffHeader(name, kind))
	window := diffWindow{dst: &out}
	for i := range doc.d.edits {
		doc.hunk(&window, i)
	}
	return out.String()
}
