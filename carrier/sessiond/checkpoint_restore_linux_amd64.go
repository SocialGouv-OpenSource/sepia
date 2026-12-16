//go:build linux && amd64

package sessiond

import (
	"context"
	"crypto/sha512"
	"errors"
	"io"
	"maps"
	"os"
	"slices"
	"syscall"
)

// Files are opaque IDs from a single review. Neither a worker nor the
// caller supplies destination paths, replacement bytes or permissions.
type CheckpointSelection struct {
	Revision string
	Files    []string
	Confirm  bool
}

type CheckpointRestoreResult struct {
	Revision string   `json:"revision"` // resulting pair, not authority to restore again
	Restored []string `json:"restored"`
}

type restorePlan struct {
	image    checkpointImage
	selected map[string]bool
}

func (img checkpointImage) usage() (int, int64) {
	var size int64
	for _, file := range img.files {
		size += file.size
	}
	return 1 + len(img.dirs) + len(img.files), size
}

func (w *WorkspaceRun) planRestore(pair checkpointPair, review CheckpointReview, q CheckpointSelection) (restorePlan, error) {
	var zero restorePlan
	if q.Revision != review.Revision {
		return zero, ErrStale
	}
	byID := make(map[string]CheckpointChange, len(review.Changes))
	for _, row := range review.Changes {
		byID[row.ID] = row
	}
	selected := make(map[string]bool, len(q.Files))
	next := checkpointImage{files: maps.Clone(pair.current.files), dirs: maps.Clone(pair.current.dirs)}
	for _, id := range q.Files {
		row, ok := byID[id]
		name := row.Path
		if !ok || selected[name] {
			return zero, ErrUnsafe
		}
		selected[name] = true
		if old, ok := pair.previous.files[name]; ok {
			next.files[name] = old
			for _, d := range row.CreateParents {
				next.dirs[d] = 0700
			}
		} else {
			delete(next.files, name)
		}
	}
	// Build the final image directly. Peak includes all three roots along
	// with every parent and file. No temporary file outside this budget.
	entries, size := next.usage()
	a, x := pair.current.usage()
	b, y := pair.previous.usage()
	if entries > w.limits.Entries || size > w.limits.Bytes || a+b+entries > 2*w.limits.Entries || x+y+size > 2*w.limits.Bytes {
		return zero, ErrCapacity
	}
	return restorePlan{image: next, selected: selected}, nil
}

func restoreStorageError(err error) error {
	if errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT) {
		return ErrCapacity
	}
	return ErrRecovery
}

func copyRestoreFile(parent *os.File, stage *os.Root, source, name string, entry checkpointFile) error {
	pin, err := pinLeaf(parent, source+"/"+name)
	if err != nil {
		return ErrStale
	}
	defer pin.Close()
	if err = checkRestoreFile(pin, entry); err != nil {
		return err
	}
	f, err := os.Open(fdPath(pin))
	if err != nil {
		return ErrStale
	}
	defer f.Close()
	out, err := stage.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return restoreStorageError(err)
	}
	hash := sha512.New384()
	n, copyErr := io.Copy(io.MultiWriter(out, hash), io.LimitReader(f, entry.size))
	if copyErr != nil {
		out.Close()
		return restoreStorageError(copyErr)
	}
	if n != entry.size || !slices.Equal(hash.Sum(nil), entry.content[:]) {
		out.Close()
		return ErrStale
	}
	if err = errors.Join(out.Chmod(entry.mode), out.Sync(), out.Close()); err != nil {
		return restoreStorageError(err)
	}
	return nil
}

func (p restorePlan) write(ctx context.Context, parent *os.File, stage *os.Root) error {
	for _, d := range slices.Sorted(maps.Keys(p.image.dirs)) {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := stage.Mkdir(d, 0700); err != nil {
			return restoreStorageError(err)
		}
		if err := stage.Chmod(d, p.image.dirs[d]); err != nil {
			return restoreStorageError(err)
		}
	}
	for name, entry := range p.image.files {
		if err := ctx.Err(); err != nil {
			return err
		}
		source := "current"
		if p.selected[name] {
			source = "previous"
		}
		if err := copyRestoreFile(parent, stage, source, name, entry); err != nil {
			return err
		}
	}
	return nil
}

func (w *WorkspaceRun) RestoreCheckpoint(ctx context.Context, policy CheckpointPolicy, q CheckpointSelection) (CheckpointRestoreResult, error) {
	var zero CheckpointRestoreResult
	if !q.Confirm || len(q.Files) == 0 || len(q.Files) > maxChanges {
		return zero, ErrUnsafe
	}
	version, err := policy.version(ctx)
	if err != nil {
		return zero, err
	}
	q.Files = slices.Clone(q.Files)
	l := w.lease
	l.mu.Lock()
	defer l.mu.Unlock()
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.checkpointReady(); err != nil {
		return zero, err
	}
	if w.history.exported || w.catalogRequested || w.mounted != nil || w.catalog != nil {
		return zero, ErrBusy
	}
	if w.history.revision == "" {
		return zero, ErrStale
	}
	parent, err := w.root.Open(".")
	if err != nil {
		return zero, ErrRecovery
	}
	defer parent.Close()
	pair, err := w.checkpointPair(ctx, parent)
	if err != nil {
		return zero, err
	}
	review, err := w.reviewFiles(ctx, parent, pair, policy, version)
	if err != nil {
		return zero, err
	}
	plan, err := w.planRestore(pair, review, q)
	if err != nil {
		return zero, err
	}
	if err = w.verifyPair(ctx, parent, false); err != nil {
		return zero, err
	}
	if err = policy.verify(ctx, version); err != nil {
		return zero, err
	}
	if err = w.restoreImage(ctx, parent, pair, plan, policy, q.Revision, version); err != nil {
		return zero, err
	}
	return CheckpointRestoreResult{Revision: w.history.revision, Restored: q.Files}, nil
}

// pending is both a private staging directory and the existing durable
// recovery marker. Before exchange it contains only our copy. Afterwards
// it holds the old current until the new receipt has reached disk.
func (w *WorkspaceRun) restoreImage(ctx context.Context, parent *os.File, pair checkpointPair, plan restorePlan, policy CheckpointPolicy, revision, version string) (result error) {
	stage, made, err := directoryWithCreation(w.root, "pending")
	if err != nil {
		if made {
			w.poisoned = true
			return ErrRecovery
		}
		return restoreStorageError(err)
	}
	defer stage.Close()
	if !made {
		return ErrRecovery
	}
	target, err := stage.Open(".")
	if err != nil {
		w.poisoned = true
		return ErrRecovery
	}
	exchanged := false
	defer func() {
		if !exchanged {
			if w.removeStage(target) != nil {
				w.poisoned = true
				result = ErrRecovery
			}
			target.Close()
		} else if result != nil {
			target.Close()
			w.poisoned = true
			result = ErrRecovery
		}
	}()
	if err := plan.write(ctx, parent, stage); err != nil {
		return err
	}
	if err := syncTree(w.root, "pending", w.limits.Entries); err != nil {
		return restoreStorageError(err)
	}
	// Approval can be withdrawn while the copy is being written.
	fresh, err := w.reviewFiles(ctx, parent, pair, policy, version)
	if err != nil {
		return err
	}
	if fresh.Revision != revision {
		return ErrStale
	}
	image, err := w.checkpointImage(ctx, parent, "pending")
	if err != nil {
		return err
	}
	if !maps.Equal(image.files, plan.image.files) || !maps.Equal(image.dirs, plan.image.dirs) {
		return ErrStale
	}
	if err = w.verifyPair(ctx, parent, true); err != nil {
		return err
	}
	if !w.namedGeneration(target, "pending") {
		return ErrStale
	}
	if err = policy.verify(ctx, version); err != nil {
		return err
	}
	if swapWorkspace(parent) != nil {
		return ErrRecovery
	}
	exchanged = true
	// After the exchange, cancellation must not interrupt publication.
	return w.finishRestore(parent, target, image.version)
}

func (w *WorkspaceRun) namedGeneration(f *os.File, name string) bool {
	held, e := f.Stat()
	info, err := w.root.Lstat(name)
	return err == nil && e == nil && private(info, true) && os.SameFile(info, held)
}

func (w *WorkspaceRun) removeStage(file *os.File) error {
	if !w.namedGeneration(file, "pending") {
		return ErrRecovery
	}
	if w.root.RemoveAll("pending") != nil {
		return ErrRecovery
	}
	return syncDirectory(w.root)
}

func (w *WorkspaceRun) finishRestore(parent, target *os.File, staged string) error {
	if syncDirectory(w.root) != nil || !w.namedGeneration(target, "current") || !w.namedGeneration(w.seed, "pending") {
		return ErrRecovery
	}
	ctx := context.Background()
	if verifyGeneration(ctx, parent, "current", w.limits, staged) != nil ||
		verifyGeneration(ctx, parent, "previous", w.limits, w.history.previous) != nil ||
		verifyGeneration(ctx, parent, "pending", w.limits, w.history.seed) != nil {
		return ErrRecovery
	}
	revision := w.history.pair(w.history.previous, staged)
	const next = "undo-v1.next"
	if w.writeCheckpointReceipt(next, revision) != nil || w.root.Rename(next, checkpointReceipt) != nil || syncDirectory(w.root) != nil {
		return ErrRecovery
	}
	if w.removeStage(w.seed) != nil {
		return ErrRecovery
	}
	old := w.seed
	w.seed = target
	w.history.seed = staged
	w.history.revision = revision
	old.Close()
	return nil
}
