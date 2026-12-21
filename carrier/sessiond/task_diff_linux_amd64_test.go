//go:build linux && amd64

package sessiond

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func checkLineEdits(t *testing.T, a, b []string) lineDiff {
	t.Helper()
	got := diffLines(a, b)
	if !reflect.DeepEqual(got, diffLines(a, b)) {
		t.Fatal("unstable edit sequence")
	}
	i, j := 0, 0
	var result strings.Builder
	for _, e := range got.edits {
		if e.start < i || e.end < e.start || e.end > len(a) || e.next < j || e.limit < e.next || e.limit > len(b) ||
			e.start == e.end && e.next == e.limit || e.start-i != e.next-j ||
			strings.Join(a[i:e.start], "") != strings.Join(b[j:e.next], "") {
			t.Fatalf("invalid edit %+v", e)
		}
		result.WriteString(strings.Join(a[i:e.start], ""))
		result.WriteString(strings.Join(b[e.next:e.limit], ""))
		i, j = e.end, e.limit
	}
	result.WriteString(strings.Join(a[i:], ""))
	if result.String() != strings.Join(b, "") {
		t.Fatalf("edits did not reproduce target for %d -> %d lines", len(a), len(b))
	}
	return got
}

func TestTaskDiffRoundTripsRepeatedLines(t *testing.T) {
	// Exhaust the small repeated-line cases including empty strings. The edit
	// distance on these inputs must agree with an independent LCS calculation.
	var inputs [][]string
	for n := 0; n <= 5; n++ {
		for mask := 0; mask < 1<<n; mask++ {
			var lines []string
			for i := 0; i < n; i++ {
				lines = append(lines, []string{"a\n", "b\n"}[(mask>>i)&1])
			}
			inputs = append(inputs, lines)
		}
	}
	for _, a := range inputs {
		for _, b := range inputs {
			d := checkLineEdits(t, a, b)
			var table [6][6]int
			for i, s := range a {
				for j, v := range b {
					if s == v {
						table[i+1][j+1] = 1 + table[i][j]
					} else {
						table[i+1][j+1] = max(table[i][j+1], table[i+1][j])
					}
				}
			}
			cost := 0
			for _, e := range d.edits {
				cost += e.end - e.start + e.limit - e.next
			}
			if d.coarse || cost != len(a)+len(b)-2*table[len(a)][len(b)] {
				t.Fatalf("non-minimal edits %v for %v -> %v", d, a, b)
			}
		}
	}
}

func TestTaskDiffSparseHunks(t *testing.T) {
	a := make([]string, 30000)
	for i := range a {
		a[i] = fmt.Sprintf("line-%05d\n", i)
	}
	b := append([]string{"head\n"}, a...)
	b[5001] = "changed\n"
	b = append(b[:25001], b[25002:]...)
	b = append(b, "café\t\\\x1b\r")
	d := checkLineEdits(t, a, b)
	want := []lineEdit{{0, 0, 0, 1}, {5000, 5001, 5001, 5002}, {25000, 25001, 25001, 25001}, {30000, 30000, 30000, 30001}}
	if d.coarse || !reflect.DeepEqual(d.edits, want) {
		t.Fatalf("expected four sparse edits: %+v", d)
	}
	doc := taskDocument{a, b, d}
	diff := doc.render("code.txt", "modify")
	if strings.Contains(diff, "line-15000") || len(diff) > 900 || strings.Count(diff, "@@ -") != 4 {
		t.Fatal("unbounded unchanged gap")
	}
	for _, s := range []string{"--- a/code.txt\n+++ b/code.txt\n", "@@ -1,3 +1,4 @@\n+head\n", "-line-05000\n+changed\n", "-line-25000\n", "+café\\t\\\\\\u{1b}\\r\n\\ No newline at end of file\n"} {
		if !strings.Contains(diff, s) {
			t.Fatalf("%q missing from %q", s, diff)
		}
	}
	small := newTaskDocument([]byte("A\nkeep\nB\n"), []byte("a\nkeep\nb\n"))
	if s := small.render("p", "modify"); strings.Count(s, "\n keep\n") != 1 || strings.Count(s, "@@ -") != 2 {
		t.Fatal(s)
	}
}

func TestTaskDiffBoundedFallback(t *testing.T) {
	a, b := []string{}, []string{}
	for i := 0; i < 1000; i++ {
		anchor := fmt.Sprintf("anchor%d\n", i)
		a = append(a, "old\n", anchor)
		b = append(b, "new\n", anchor)
	}
	if d := checkLineEdits(t, a, b); d.coarse || len(d.edits) != 1000 {
		t.Fatal("lost stable anchors")
	}
	a = bytesToLines([]byte(strings.Repeat("x\n", maxTaskLines)))
	b = bytesToLines([]byte(strings.Repeat("y\n", maxTaskLines)))
	if d := checkLineEdits(t, a, b); !d.coarse || len(d.edits) != 1 {
		t.Fatal("expected one conservative replacement")
	}
	for _, s := range []string{"", strings.Repeat("x", maxTaskFile), strings.Repeat("\n", maxTaskLines), strings.Repeat("\n", maxTaskLines-1) + "x"} {
		if !taskTextOK([]byte(s)) {
			t.Fatal("valid boundary rejected", len(s))
		}
	}
	for _, s := range []string{"\x00", "\xff", strings.Repeat("x", maxTaskFile+1), strings.Repeat("\n", maxTaskLines) + "x", strings.Repeat("\n", maxTaskLines+1)} {
		if taskTextOK([]byte(s)) {
			t.Fatal("unsafe or over budget", len(s))
		}
	}
}

func TestTaskDiffEmptyFilesAndRanges(t *testing.T) {
	for _, c := range []struct{ a, b, kind, want string }{
		{"", "", "add", "--- /dev/null\n+++ b/p\n"},
		{"", "", "delete", "--- a/p\n+++ /dev/null\n"},
		{"", "x\n", "add", "--- /dev/null\n+++ b/p\n@@ -0,0 +1,1 @@\n+x\n"},
		{"x\n", "", "delete", "--- a/p\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-x\n"},
		{"x\r\n", "x\n", "modify", "--- a/p\n+++ b/p\n@@ -1,1 +1,1 @@\n-x\\r\n+x\n"},
		{"x", "x\n", "modify", "--- a/p\n+++ b/p\n@@ -1,1 +1,1 @@\n-x\n\\ No newline at end of file\n+x\n"},
	} {
		got := newTaskDocument([]byte(c.a), []byte(c.b)).render("p", c.kind)
		if got != c.want {
			t.Errorf("%q, want %q", got, c.want)
		}
	}
}
