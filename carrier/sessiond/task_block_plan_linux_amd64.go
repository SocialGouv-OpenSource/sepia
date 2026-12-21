//go:build linux && amd64

package sessiond

import (
	"bytes"
	"crypto/sha512"
	"fmt"
	"slices"
	"sort"
	"strings"
)

type blockProposal struct {
	mergePlan
	identity string
}

// Persist neither local lines nor a patch. The identity covers both task
// generations, their exact segmentation and provenance. Archiving changes
// the review revision, but leaves this identity intact.
func proposalIdentity(q TaskReviewRequest, src previewSource, other *previewSource, plan mergePlan) string {
	identity := func(id string, s previewSource) string {
		slot, _, _ := strings.Cut(id, ".")
		c := s.change
		return previewStamp("task-block-source-v1", slot, s.device, s.inode, c.ID, c.Path, c.Kind, c.mode, sha512.Sum384(c.before), sha512.Sum384(c.after))
	}
	partner := ""
	if other != nil {
		partner = identity(q.Blocks.Peer.ID, *other)
	}
	edits := make([][4]int, len(plan.doc.d.edits))
	for i, e := range plan.doc.d.edits {
		edits[i] = [4]int{e.start, e.end, e.next, e.limit}
	}
	return previewStamp("task-block-proposal-v1", identity(q.ID, src), partner, edits, plan.sources, sha512.Sum384([]byte(strings.Join(plan.doc.b, ""))))
}

func (p blockProposal) seal(b blockReceipt, version hostVersion, installed, original []byte) string {
	return previewStamp("task-block-receipt-v1", p.identity, b.target, b.merged, b.undo, b.positions, version, sha512.Sum384(installed), sha512.Sum384(original))
}

// Invert all recorded ranges into a private scratch buffer. Only exact
// authorized proposal slices may be removed. Never search for similar text.
// The seal verifies the inode, timestamps, both byte sequences and positions.
func (p blockProposal) original(live projectInput, b blockReceipt) ([]byte, error) {
	if len(b.positions) == 0 {
		return live.data, nil
	}
	doc := p.doc
	lines := bytesToLines(live.data)
	var restored []string
	at := 0
	for _, pos := range b.positions {
		if pos[0] >= len(doc.d.edits) {
			return nil, ErrStale
		}
		e := doc.d.edits[pos[0]]
		gap := pos[1] - len(restored)
		start := at + gap
		end := start + e.limit - e.next
		if gap < 0 || end > len(lines) || !slices.Equal(lines[start:end], doc.b[e.next:e.limit]) {
			return nil, ErrStale
		}
		restored = append(restored, lines[at:start]...)
		restored = append(restored, doc.a[e.start:e.end]...)
		at = end
	}
	original := []byte(strings.Join(append(restored, lines[at:]...), ""))
	if !taskTextOK(original) || b.digest != p.seal(b, live.version, live.data, original) {
		return nil, ErrStale
	}
	return original, nil
}

// Map only the requested blocks. An unrelated local conflict must not
// prevent an independent choice. Never claim a human edit as our own,
// including when its text happens to equal a proposed replacement.
func (p blockProposal) locate(original []byte, indices []int) ([]blockPosition, error) {
	doc := p.doc
	human := taskDocument{a: doc.a, b: bytesToLines(original)}
	if !slices.Equal(human.a, human.b) {
		human.d = diffLines(human.a, human.b)
		if doc.d.coarse || human.d.coarse || !p.aligned && !stableEdits(doc) || !stableEdits(human) {
			return nil, ErrStale
		}
	}
	var out []blockPosition
	j, shift := 0, 0
	for _, index := range indices {
		if index >= len(doc.d.edits) {
			return nil, ErrStale
		}
		e := doc.d.edits[index]
		for j < len(human.d.edits) {
			h := human.d.edits[j]
			if intersects(e, h) {
				return nil, ErrStale
			}
			if h.end > e.start {
				break
			}
			shift += h.limit - h.next - (h.end - h.start)
			j++
		}
		start, end := e.start+shift, e.end+shift
		if start < 0 || end > len(human.b) || !slices.Equal(human.b[start:end], doc.a[e.start:e.end]) {
			return nil, ErrStale
		}
		out = append(out, blockPosition{index, start})
	}
	return out, nil
}

// The confirmation renderer has no access to unchanged project text.
// Its coordinates are those of the live file and the proposed installation.
type blockDelta struct {
	edits     []lineEdit
	fragments []blockFragment
}

type blockFragment struct {
	removed, inserted []string
	source            string
}

func (d blockDelta) hunk(w *diffWindow, i int) {
	e, f := d.edits[i], d.fragments[i]
	pos := func(start, end int) int {
		if start == end {
			return start
		}
		return start + 1
	}
	w.add(fmt.Sprintf("@@ -%d,%d +%d,%d @@\n", pos(e.start, e.end), e.end-e.start, pos(e.next, e.limit), e.limit-e.next))
	emitLines(w, "-", f.removed)
	emitLines(w, "+", f.inserted)
}

type blockUpdate struct {
	original, after []byte
	next            blockReceipt
	delta           blockDelta
}

// Apply one transition to the active set. Walk the union in seed order,
// accounting for shifts caused by every already installed block. Copy
// intervening bytes verbatim. Check the actual result, including new line
// joins that would place an unterminated line inside the file.
func (p blockProposal) update(live projectInput, old blockReceipt, r *TaskBlockRequest) (blockUpdate, error) {
	var u blockUpdate
	original, err := p.original(live, old)
	if err != nil {
		return u, err
	}
	u.original = original
	u.next = blockReceipt{merged: r.Peer != nil, undo: r.Undo}
	union := slices.Clone(old.positions)
	if !r.Undo {
		if len(union)+len(r.Indices) > maxPageBlocks {
			return u, ErrCapacity
		}
		located, err := p.locate(original, r.Indices)
		if err != nil {
			return u, err
		}
		union = append(union, located...)
		sort.Slice(union, func(i, j int) bool { return union[i][0] < union[j][0] })
	}
	doc := p.doc
	lines := bytesToLines(live.data)
	var output []string
	at, shift, chosen := 0, 0, 0
	for i, pos := range union {
		index := pos[0]
		if i > 0 && index == union[i-1][0] {
			return u, ErrStale
		}
		selected := chosen < len(r.Indices) && index == r.Indices[chosen]
		e := doc.d.edits[index]
		start := pos[1] + shift
		if r.Undo || !selected {
			shift += e.limit - e.next - (e.end - e.start)
		}
		if !selected || !r.Undo {
			u.next.positions = append(u.next.positions, pos)
		}
		if !selected {
			continue
		}
		chosen++
		fragment := blockFragment{removed: doc.a[e.start:e.end], inserted: doc.b[e.next:e.limit]}
		if r.Peer != nil {
			fragment.source = p.sources[index]
		}
		if r.Undo {
			fragment.inserted, fragment.removed = fragment.removed, fragment.inserted
		}
		end := start + len(fragment.removed)
		if start < at || end > len(lines) || !slices.Equal(lines[start:end], fragment.removed) {
			return u, ErrStale
		}
		output = append(output, lines[at:start]...)
		next := len(output)
		output = append(output, fragment.inserted...)
		at = end
		u.delta.edits = append(u.delta.edits, lineEdit{start, end, next, len(output)})
		u.delta.fragments = append(u.delta.fragments, fragment)
	}
	if chosen != len(r.Indices) {
		return u, ErrStale
	}
	output = append(output, lines[at:]...)
	if len(output) > maxTaskLines {
		return u, ErrCapacity
	}
	size := 0
	for i, line := range output {
		if i < len(output)-1 && !strings.HasSuffix(line, "\n") {
			return u, ErrStale
		}
		size += len(line)
		if size > maxTaskFile {
			return u, ErrCapacity
		}
	}
	u.after = []byte(strings.Join(output, ""))
	if !r.Undo && (bytes.Equal(live.data, u.after) || bytes.Equal(u.after, original)) {
		return u, ErrStale
	}
	if len(u.next.positions) == 0 && !bytes.Equal(u.after, original) {
		return u, ErrStale
	}
	return u, nil
}
