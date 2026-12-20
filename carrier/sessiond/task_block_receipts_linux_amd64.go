//go:build linux && amd64

package sessiond

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"os"
	"path"
	"slices"
	"strings"
)

// Positions are [proposal index, start in the pre-application project].
// Coordinates never shift when other blocks are applied or undone. The
// bytes needed for undo stay in the two protected task generations.
type blockPosition [2]int

type blockReceipt struct {
	merged, undo   bool
	target, digest string
	positions      []blockPosition
}

const blockReceiptPrefix = "b1."

func (b blockReceipt) encode() string {
	mode, action := "f", "a"
	if b.merged {
		mode = "m"
	}
	if b.undo {
		action = "u"
	}
	body, _ := json.Marshal(b.positions)
	return blockReceiptPrefix + mode + action + "." + b.target + "." + b.digest + "." + string(body)
}

func digest384(s string) bool {
	if len(s) != 96 || strings.ToLower(s) != s {
		return false
	}
	_, err := hex.DecodeString(s)
	return err == nil
}

func parseBlockReceipt(value string) (blockReceipt, bool) {
	var b blockReceipt
	if !strings.HasPrefix(value, blockReceiptPrefix) {
		return b, false
	}
	fields := strings.SplitN(value, ".", 5)
	if len(fields) != 5 || len(fields[1]) != 2 || !digest384(fields[2]) || !digest384(fields[3]) ||
		json.Unmarshal([]byte(fields[4]), &b.positions) != nil || !validPositions(b.positions) {
		return blockReceipt{}, false
	}
	b.merged = fields[1][0] == 'm'
	b.undo = fields[1][1] == 'u'
	b.target, b.digest = fields[2], fields[3]
	if b.encode() != value {
		return blockReceipt{}, false
	}
	return b, true
}

func validPositions(positions []blockPosition) bool {
	if len(positions) < 1 || len(positions) > maxPageBlocks {
		return false
	}
	previous, offset := -1, 0
	for _, p := range positions {
		if p[0] <= previous || p[0] >= maxTaskLines || p[1] < offset || p[1] > maxTaskLines {
			return false
		}
		previous, offset = p[0], p[1]
	}
	return true
}

func (b blockReceipt) describe(c *TaskChange) {
	c.State = "blocks"
	c.BlockMode = "file"
	if b.merged {
		c.BlockMode = "merge"
	}
	c.LastAction = "apply"
	if b.undo {
		c.LastAction = "undo"
	}
	for _, p := range b.positions {
		c.AppliedBlocks = append(c.AppliedBlocks, p[0])
	}
}

// Leave room for the longest final form of every whole-file receipt,
// including a later undo. For every block receipt reserve its largest
// possible undo intent. Keep the existing per-task storage reservation.
func (r taskReceipts) fits(replacements map[string]string) bool {
	next := make(taskReceipts, len(r))
	for k, v := range r {
		next[k] = v
	}
	for k, v := range replacements {
		next[k] = v
	}
	if len(next) > maxReceipts {
		return false
	}
	// Whole-file changes publish sequentially. Budget for one targeted
	// intent in addition to the longest settled value of every other file.
	const longestFileReceipt = 67
	extra := 0
	for k, v := range next {
		if b, ok := parseBlockReceipt(v); ok {
			next[k] = b.largestIntent().encode()
		} else if len(v) <= longestFileReceipt {
			next[k] = strings.Repeat("0", longestFileReceipt)
			extra = len("pending-apply-") + 96 + 1 + 32 - longestFileReceipt
		}
	}
	body, err := json.Marshal(next)
	return err == nil && len(body)+extra <= maxReceiptBytes
}

func holdsOriginal(value string) bool {
	return value != "" && !strings.HasPrefix(value, "u:")
}

// The intent retains the old seal and the union of old and proposed
// positions. On apply the old set excludes Selected. On undo it is the
// entire union. The operator can identify the transition even after the
// staging directory is gone. It is never replayed automatically.
type blockIntent struct {
	Tag, Peer, Target, Action, Prior string
	Before, After                    string
	Positions                        []blockPosition
	Selected                         []int
}

const blockIntentPrefix = "i1."

func (i blockIntent) encode() string {
	raw, _ := json.Marshal(i)
	return blockIntentPrefix + string(raw)
}

func (b blockReceipt) prior() string {
	if b.undo {
		return "U:" + b.digest
	}
	return "A:" + b.digest
}

func (b blockReceipt) largestIntent() blockIntent {
	i := blockIntent{Tag: strings.Repeat("0", 32), Target: b.target, Action: "undo", Prior: b.prior(),
		Before: b.digest, After: b.digest, Positions: b.positions}
	if b.merged {
		i.Peer = "task-" + strings.Repeat("0", 59)
	}
	for _, p := range b.positions {
		i.Selected = append(i.Selected, p[0])
	}
	return i
}

func (i blockIntent) wasActive() bool {
	return strings.HasPrefix(i.Prior, "A:") || strings.HasPrefix(i.Prior, "U:")
}

func parseBlockIntent(value string) (blockIntent, bool) {
	raw, ok := strings.CutPrefix(value, blockIntentPrefix)
	if !ok {
		return blockIntent{}, false
	}
	var i blockIntent
	if json.Unmarshal([]byte(raw), &i) != nil || i.encode() != value || !validPositions(i.Positions) ||
		len(i.Selected) == 0 || len(i.Selected) > len(i.Positions) || !digest384(i.Target) || !digest384(i.Before) || !digest384(i.After) ||
		i.Peer != "" && !validTaskID(i.Peer) || i.Action != "apply" && i.Action != "undo" || len(i.Tag) != 32 {
		return blockIntent{}, false
	}
	if _, err := hex.DecodeString(i.Tag); err != nil {
		return blockIntent{}, false
	}
	n := 0
	for _, p := range i.Positions {
		if n < len(i.Selected) && i.Selected[n] == p[0] {
			n++
		}
	}
	if n != len(i.Selected) {
		return blockIntent{}, false
	}
	if i.wasActive() {
		if !digest384(i.Prior[2:]) || i.Action == "apply" && len(i.Positions) == n {
			return blockIntent{}, false
		}
	} else if i.Action == "undo" || len(i.Positions) != n || i.Prior != "" && (!strings.HasPrefix(i.Prior, "u:") || !reviewHash(i.Prior[2:])) {
		return blockIntent{}, false
	}
	return i, true
}

func (i blockIntent) describe(c *TaskChange) {
	c.State = "uncertain"
	c.Recovery = path.Join(path.Dir(c.Path), ".sepia-"+i.Tag)
	c.LastAction = i.Action
	c.PendingBlocks = i.Selected
	c.BlockMode = "file"
	if i.Peer != "" {
		c.BlockMode = "merge"
	}
	for _, p := range i.Positions {
		if i.Action == "undo" || !slices.Contains(i.Selected, p[0]) {
			c.AppliedBlocks = append(c.AppliedBlocks, p[0])
		}
	}
}

// Only an already committed block intent is evidence. The names pass
// carries no journal details. The second pass exposes only authorized
// recovery metadata, without text, preview cursors or a write revision.
func (v *Vault) pendingBlocks(ctx context.Context, q TaskReviewRequest, slot, w *os.Root, s snapshot, names []string) (TaskReview, error) {
	ledger, err := durableReceipts(w)
	if err != nil {
		return TaskReview{}, err
	}
	rows, err := changesFor(ctx, slot, s, names, nil, "")
	if err != nil {
		return TaskReview{}, err
	}
	out := TaskReview{Version: 1, Task: q.ID, Status: "recovery", Completed: []string{}}
	for _, row := range rows {
		intent, ok := parseBlockIntent(ledger[row.ID])
		if !ok || !reviewablePath(row.Path) {
			continue
		}
		if q.Action == "review" {
			if !slices.Contains(q.Access.Allowed, row.ID) {
				continue
			}
			intent.describe(&row)
		}
		out.Changes = append(out.Changes, row)
	}
	if len(out.Changes) == 0 {
		return TaskReview{}, ErrRecovery
	}
	if q.Action == "review" {
		if err := v.checkReviewPolicy(q); err != nil {
			return TaskReview{}, err
		}
	}
	return out, nil
}
