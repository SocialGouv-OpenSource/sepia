//go:build linux && amd64

package sessiond

import (
	"context"
	"crypto/rand"
	"crypto/sha512"
	"encoding/hex"
	"os"
	"strings"
)

// Only the trusted supervisor supplies the attempt context and partner.
// Indices are in the immutable individual or merged proposal, never lines,
// offsets, replacement bytes or paths submitted by an operator.
type TaskBlockRequest struct {
	File, Context, Cursor string
	Indices               []int
	Undo                  bool
	Peer                  *TaskPreviewPeer
}

func (r TaskBlockRequest) mode() string {
	mode := "blocks"
	if r.Peer != nil {
		mode = "merged-" + mode
	}
	if r.Undo {
		mode = "undo-" + mode
	}
	return mode
}

const blockRevision = "blocks-v1-"

func validBlockOperation(q TaskReviewRequest) bool {
	r := q.Blocks
	if q.Preview != nil || q.Files != nil || !reviewHash(r.File) || strings.ToLower(r.File) != r.File || !digest384(r.Context) ||
		len(r.Cursor) > 128 || len(r.Indices) == 0 || len(r.Indices) > maxPageBlocks {
		return false
	}
	prior := -1
	for _, index := range r.Indices {
		if index <= prior || index >= maxTaskLines {
			return false
		}
		prior = index
	}
	if r.Peer != nil {
		self, _, _ := strings.Cut(q.ID, ".")
		other, _, _ := strings.Cut(r.Peer.ID, ".")
		if other == self || !reviewHash(r.Peer.File) || strings.ToLower(r.Peer.File) != r.Peer.File {
			return false
		}
	}
	if q.Action == "review" {
		return !q.Confirm && q.Revision == ""
	}
	digest, ok := strings.CutPrefix(q.Revision, blockRevision)
	return (q.Action == "apply" && !r.Undo || q.Action == "undo" && r.Undo) && q.Confirm && r.Cursor == "" && ok && digest384(digest)
}

// An addition or deletion is indivisible. Do not read an occupied,
// unselected target as a merge input. Only our own exact installation
// can supply the other side of a creation or deletion on undo.
func blockInput(root string, project *os.File, src previewSource, active bool) (projectInput, error) {
	c := src.change
	if c.Kind == "modify" {
		input := readProjectInput(root, src)
		if input.state != "present" {
			return projectInput{}, ErrStale
		}
		return input, nil
	}
	version, err := observeProject(project, &c, active)
	if err != nil {
		return projectInput{}, err
	}
	data, _ := c.side(active)
	return projectInput{version: version, data: data}, nil
}

func (p blockProposal) page(ctx context.Context, c TaskChange, r *TaskBlockRequest, d blockDelta, key string) (*TaskPreview, error) {
	kind := c.Kind
	if r.Undo {
		switch kind {
		case "add":
			kind = "delete"
		case "delete":
			kind = "add"
		}
	}
	page := &TaskPreview{Mode: r.mode(), File: c.ID, Path: c.Path, Kind: kind, Coarse: p.doc.d.coarse, Header: diffHeader(c.Path, kind)}
	if err := page.renderPage(ctx, d.edits, r.Cursor, key, d.hunk); err != nil {
		return nil, err
	}
	for i, block := range page.Blocks {
		// Cursor indices count selected blocks. Public labels keep the stable
		// indices from the file or merged view, even across a fragmented hunk.
		page.Blocks[i].Index = r.Indices[block.Index]
		page.Blocks[i].Source = d.fragments[block.Index].source
	}
	return page, nil
}

// The vault admission lock and primary slot lock are held throughout.
// The supervisor serializes confirmation against the session registry.
// A merged operation requires both publications and both policies anew,
// even when undoing just one contributor's block.
func (v *Vault) reviewBlocks(ctx context.Context, q TaskReviewRequest, src previewSource, project *os.File, receipts taskReceipts, save func() error) (TaskReview, error) {
	r, c := q.Blocks, src.change
	out := TaskReview{Version: 1, Task: q.ID, Status: "plan", Changes: []TaskChange{}, Completed: []string{}}
	previous := receipts[c.ID]
	old, active := parseBlockReceipt(previous)
	if active && old.merged != (r.Peer != nil) || !active && (r.Undo || holdsOriginal(previous)) {
		return TaskReview{}, ErrStale
	}
	var peer TaskReviewRequest
	var other *previewSource
	var plan mergePlan
	partnerRevision := ""
	if ref := r.Peer; ref != nil {
		peer = TaskReviewRequest{ID: ref.ID, Project: q.Project, Action: "review", Selection: q.Selection, Access: ref.Access, Preview: &TaskPreviewRequest{File: ref.File}}
		other = &previewSource{}
		if _, err := v.reviewSlot(ctx, peer, other); err != nil {
			return TaskReview{}, err
		}
		if other.held || other.change.Path != c.Path || other.device != src.device || other.inode != src.inode {
			return TaskReview{}, ErrStale
		}
		partnerRevision = other.revision
		plan = mergeChanges(&c, &other.change)
		if plan.report.Status != "clean" {
			return TaskReview{}, ErrStale
		}
	} else {
		plan.doc = newTaskDocument(c.before, c.after)
	}
	if err := ctx.Err(); err != nil {
		return TaskReview{}, err
	}
	proposal := blockProposal{plan, proposalIdentity(q, src, other, plan)}
	live, err := blockInput(q.Project, project, src, active)
	if err != nil {
		return TaskReview{}, err
	}
	if !active && previous != "" && previous != "u:"+stamp(live.version) {
		return TaskReview{}, ErrStale
	}
	c.host = live.version
	target := blockTarget(c)
	if active && old.target != target {
		return TaskReview{}, ErrStale
	}
	if !r.Undo {
		if err = v.checkTaskOwners(ctx, q.ID, []TaskChange{c}, ""); err != nil {
			return TaskReview{}, err
		}
	}
	change, err := proposal.update(live, old, r)
	if err != nil {
		return TaskReview{}, err
	}
	change.next.target = target
	intent := blockIntent{Tag: strings.Repeat("0", 32), Target: target, Action: "apply", Prior: previous, Positions: change.next.positions, Selected: r.Indices,
		Before: previewStamp("task-block-bytes-v1", sha512.Sum384(live.data)), After: previewStamp("task-block-bytes-v1", sha512.Sum384(change.after))}
	if active {
		intent.Prior = old.prior()
	}
	if r.Peer != nil {
		intent.Peer, _, _ = strings.Cut(r.Peer.ID, ".")
	}
	if r.Undo {
		intent.Action = "undo"
		intent.Positions = old.positions
	}
	finalReceipt := func(installed hostVersion) string {
		b := change.next
		if len(b.positions) == 0 {
			return "u:" + stamp(installed)
		}
		b.digest = proposal.seal(b, installed, change.after, change.original)
		return b.encode()
	}
	future := finalReceipt(hostVersion{})
	if !receipts.fits(map[string]string{c.ID: future}) || !receipts.fits(map[string]string{c.ID: intent.encode()}) {
		return TaskReview{}, ErrCapacity
	}
	key := previewStamp("task-block-plan-v1", proposal.identity, q.ID, q.Project, q.Access, src.revision, r.Context, r.mode(), r.Peer, partnerRevision,
		r.Indices, live.version, sha512.Sum384(live.data), sha512.Sum384(change.after), future)
	out.Revision = blockRevision + previewStamp("task-block-confirm-v1", key)
	check := func() error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if other != nil {
			if err := v.checkReviewPolicy(peer); err != nil {
				return err
			}
		}
		return v.checkReviewPolicy(q)
	}
	if q.Action == "review" {
		out.Preview, err = proposal.page(ctx, c, r, change.delta, key)
		if err != nil {
			return TaskReview{}, err
		}
		if out.Preview.Next != "" {
			out.Revision = "block-page-v1-" + previewStamp("task-block-page-v1", key)
		}
		again, err := blockInput(q.Project, project, src, active)
		if err != nil || again.version != live.version {
			return TaskReview{}, ErrStale
		}
		if err = check(); err != nil {
			return TaskReview{}, err
		}
		return out, nil
	}
	if out.Revision != q.Revision {
		return TaskReview{}, ErrStale
	}
	if err = check(); err != nil {
		return TaskReview{}, err
	}
	c.before, c.after = live.data, change.after
	if r.Undo {
		c.before, c.after = c.after, c.before
	}
	held, err := reserveOriginal(project, &c)
	if err != nil {
		return TaskReview{}, err
	}
	if held != nil {
		defer held.Close()
	}
	var nonce [16]byte
	if _, err = rand.Read(nonce[:]); err != nil {
		return TaskReview{}, err
	}
	tag := hex.EncodeToString(nonce[:])
	started := false
	prepare := func() error {
		if err := check(); err != nil {
			return err
		}
		intent.Tag = tag
		receipts[c.ID] = intent.encode()
		started = true
		return save()
	}
	out.Status = "partial"
	installed, err := commitChange(project, q.Project, &c, r.Undo, tag, held, prepare)
	if err != nil {
		if started {
			out.Uncertain = c.ID
		}
		return out, nil
	}
	receipts[c.ID] = finalReceipt(installed)
	if err = save(); err != nil {
		out.Uncertain = c.ID
		return out, nil
	}
	out.Completed = []string{c.ID}
	out.Status = "complete"
	return out, nil
}
