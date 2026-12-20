//go:build linux && amd64

package sessiond

import (
	"context"
	"crypto/sha512"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

const (
	maxPageText   = 64 << 10
	maxPageBlocks = 128
)

// Only the trusted host builds the request, after a fresh paths/allowlist pass.
// Neither a cursor nor this read-only revision grants authority to write.
type TaskPreviewRequest struct {
	File   string
	Cursor string
}

type TaskPreview struct {
	Mode   string      `json:"mode"`
	File   string      `json:"file"`
	Path   string      `json:"path"`
	Kind   string      `json:"kind"`
	Header string      `json:"header"`
	Total  int         `json:"total"`
	Coarse bool        `json:"coarse"`
	Blocks []TaskBlock `json:"blocks"`
	Next   string      `json:"next,omitempty"`
}

// Line positions are zero-based, excluding context. Offset and Bytes refer
// to the complete escaped UTF-8 hunk, including its unified header/context.
type TaskBlock struct {
	Index       int    `json:"index"`
	BaseStart   int    `json:"baseStart"`
	BaseLines   int    `json:"baseLines"`
	ResultStart int    `json:"resultStart"`
	ResultLines int    `json:"resultLines"`
	Offset      int    `json:"offset"`
	Bytes       int    `json:"bytes"`
	Text        string `json:"text"`
}

type previewSource struct {
	change   TaskChange
	revision string
}

func previewStamp(fields ...any) string {
	data, err := json.Marshal(fields)
	if err != nil {
		panic(err)
	} // only the closed, JSON-compatible fields below
	return fmt.Sprintf("%x", sha512.Sum384(data))
}

func pageCursor(revision string, index, offset int) string {
	return fmt.Sprintf("p1.%d.%d.%s", index, offset, previewStamp("task-page-v1", revision, index, offset))
}

func pageStart(cursor, revision string, total int) (int, int, error) {
	if cursor == "" {
		return 0, 0, nil
	}
	if len(cursor) > 128 {
		return 0, 0, ErrUnsafe
	}
	parts := strings.Split(cursor, ".")
	if len(parts) != 4 {
		return 0, 0, ErrUnsafe
	}
	index, e1 := strconv.Atoi(parts[1])
	offset, e2 := strconv.Atoi(parts[2])
	if e1 != nil || e2 != nil || index < 0 || index >= total || offset < 0 || cursor != pageCursor(revision, index, offset) {
		return 0, 0, ErrStale
	}
	return index, offset, nil
}

func (p *TaskPreview) page(ctx context.Context, doc taskDocument, cursor, revision string) error {
	p.Header = diffHeader(p.Path, p.Kind)
	p.Coarse = doc.d.coarse
	p.Total = len(doc.d.edits)
	p.Blocks = []TaskBlock{}
	index, offset, err := pageStart(cursor, revision, p.Total)
	if err != nil {
		return err
	}
	remaining := maxPageText
	for index < p.Total {
		if err := ctx.Err(); err != nil {
			return err
		}
		if remaining == 0 || len(p.Blocks) >= maxPageBlocks {
			break
		}
		var rendered strings.Builder
		window := diffWindow{dst: &rendered, start: offset, stop: offset + remaining}
		doc.hunk(&window, index)
		if offset >= window.size || window.invalid {
			return ErrStale
		}
		end := offset + rendered.Len()
		if end == offset {
			break
		} // the next rune needs more space than is left
		e := doc.d.edits[index]
		p.Blocks = append(p.Blocks, TaskBlock{Index: index, BaseStart: e.start, BaseLines: e.end - e.start, ResultStart: e.next, ResultLines: e.limit - e.next,
			Offset: offset, Bytes: window.size, Text: rendered.String()})
		remaining -= end - offset
		if end < window.size {
			offset = end
			break
		}
		index++
		offset = 0
	}
	if index < p.Total {
		p.Next = pageCursor(revision, index, offset)
	}
	return nil
}

func (v *Vault) previewLocked(ctx context.Context, q TaskReviewRequest) (TaskReview, error) {
	r := q.Preview
	if q.Action != "review" || !reviewHash(r.File) || strings.ToLower(r.File) != r.File || len(r.Cursor) > 128 {
		return TaskReview{}, ErrUnsafe
	}
	var source previewSource
	if _, err := v.reviewSlot(ctx, q, &source); err != nil {
		return TaskReview{}, err
	}
	c := source.change
	p := &TaskPreview{Mode: "file", File: c.ID, Path: c.Path, Kind: c.Kind}
	doc := newTaskDocument(c.before, c.after)
	revision := "preview-v1-" + previewStamp("task-preview-v1", p.Mode, q.ID, q.Project, source.revision, c.ID, q.Access)
	if err := p.page(ctx, doc, r.Cursor, revision); err != nil {
		return TaskReview{}, err
	}
	if err := v.checkReviewPolicy(q); err != nil {
		return TaskReview{}, err
	}
	if err := ctx.Err(); err != nil {
		return TaskReview{}, err
	}
	return TaskReview{Version: 1, Task: q.ID, Status: "preview", Revision: revision, Changes: []TaskChange{}, Completed: []string{}, Preview: p}, nil
}
