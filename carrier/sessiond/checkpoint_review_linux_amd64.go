//go:build linux && amd64

package sessiond

import (
	"bytes"
	"context"
	"crypto/sha512"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"slices"
	"sort"
	"strings"
	"syscall"
	"unicode/utf8"
)

// CheckpointPolicy belongs to the trusted owner. It must check both reading
// the two versions and restoring the path against fresh rules. Never call
// back into the lease or send paths to a worker while evaluating it.
// Revision must identify one coherent snapshot of every applicable rule.
// The owner pins it for the operation or returns a different revision on
// every change, including revocation followed by reinstatement. Callbacks
// must be side-effect free. Directory creation needs a separate grant.
// The last successful revision check authorizes publication. Owners that
// serialize revocation with the actual exchange must hold their policy
// read lock across the entire call, before acquiring the lease mutex.
type CheckpointPolicy struct {
	Revision        func(context.Context) (string, error)
	Allow           func(context.Context, string) (bool, error)
	CreateDirectory func(context.Context, string) (bool, error)
}

func (p CheckpointPolicy) version(ctx context.Context) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if p.Revision == nil || p.Allow == nil {
		return "", ErrUnsafe
	}
	version, err := p.Revision(ctx)
	if errors.Is(err, ErrStale) {
		return "", ErrStale
	}
	if err != nil || version == "" || len(version) > 256 {
		return "", ErrUnsafe
	}
	return version, nil
}

func (p CheckpointPolicy) verify(ctx context.Context, version string) error {
	current, err := p.version(ctx)
	if err != nil {
		return err
	}
	if current != version {
		return ErrStale
	}
	return ctx.Err()
}

// Changes describe the proposed restoration, from current to previous.
type CheckpointChange struct {
	CreateParents []string    `json:"createParents,omitempty"`
	ID            string      `json:"id"`
	Path          string      `json:"path"`
	Kind          string      `json:"kind"`
	Diff          string      `json:"diff"`
	CurrentMode   os.FileMode `json:"currentMode"`
	PreviousMode  os.FileMode `json:"previousMode"`
}
type CheckpointReview struct {
	Revision string             `json:"revision"`
	Changes  []CheckpointChange `json:"changes"`
	Blocked  int                `json:"blocked"`
}

type checkpointImage struct {
	files   map[string]checkpointFile
	dirs    map[string]os.FileMode
	version string
}

type checkpointPair struct {
	current, previous checkpointImage
}

func (w *WorkspaceRun) checkpointImage(ctx context.Context, parent *os.File, name string) (checkpointImage, error) {
	dirs := make(map[string]os.FileMode)
	digest := sha512.New384()
	files, err := scanCheckpoint(ctx, parent, name, w.limits, digest, dirs)
	if err != nil {
		return checkpointImage{}, err
	}
	return checkpointImage{files, dirs, hex.EncodeToString(digest.Sum(nil))}, nil
}

// Check the binding and receipt separately from the image scans. The private
// pending directory is admissible only inside our own restore transaction.
func (w *WorkspaceRun) checkPairMetadata(staging bool) error {
	if err := w.checkpointReady(); err != nil {
		return err
	}
	n := 4
	if staging {
		n++
	}
	names, err := boundedNames(w.root, n)
	if err != nil || len(names) != n {
		return ErrRecovery
	}
	bound, err := privateBytes(w.root, "binding.json", 8192)
	if err != nil || !bytes.Equal(bound, w.history.binding) {
		return ErrRecovery
	}
	receipt, err := privateBytes(w.root, checkpointReceipt, 96)
	if err != nil || string(receipt) != w.history.revision {
		return ErrStale
	}
	return nil
}

func (w *WorkspaceRun) checkpointPair(ctx context.Context, parent *os.File) (checkpointPair, error) {
	var zero checkpointPair
	if err := w.checkPairMetadata(false); err != nil {
		return zero, err
	}
	current, err := w.checkpointImage(ctx, parent, "current")
	if err != nil {
		return zero, err
	}
	previous, err := w.checkpointImage(ctx, parent, "previous")
	if err != nil {
		return zero, err
	}
	if current.version != w.history.seed || previous.version != w.history.previous {
		return zero, ErrStale
	}
	return checkpointPair{current, previous}, nil
}

// Read the pinned inode. A changed input is a conflict even when it still
// fits the display budget. An absent version is represented by a zero mode.
func checkpointText(parent *os.File, name string, entry checkpointFile) ([]byte, error) {
	if entry.mode == 0 {
		return nil, nil
	}
	pin, err := pinLeaf(parent, name)
	if err != nil {
		return nil, ErrStale
	}
	defer pin.Close()
	if err = checkRestoreFile(pin, entry); err != nil {
		return nil, err
	}
	f, err := os.Open(fdPath(pin))
	if err != nil {
		return nil, ErrStale
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxReviewFile+1))
	if err != nil || int64(len(b)) != entry.size || sha512.Sum384(b) != entry.content {
		return nil, ErrStale
	}
	return b, nil
}

func checkRestoreFile(f *os.File, entry checkpointFile) error {
	var st syscall.Stat_t
	if syscall.Fstat(int(f.Fd()), &st) != nil || st.Uid != uint32(os.Getuid()) || st.Nlink != 1 || st.Mode != syscall.S_IFREG|uint32(entry.mode) || st.Size != entry.size {
		return ErrStale
	}
	return nil
}

// An existing file that would have to become a directory requires a
// separate operation. File selection never implicitly removes a subtree.
func (p checkpointPair) canShow(name string) bool {
	if !reviewablePath(name) || p.current.dirs[name] != 0 || p.previous.dirs[name] != 0 {
		return false
	}
	for d := path.Dir(name); d != "."; d = path.Dir(d) {
		if p.current.files[d].mode != 0 || p.previous.files[d].mode != 0 {
			return false
		}
	}
	return true
}

// Parent directories are listed outside-in, exactly as they will be
// created. Existing directories keep their current permissions.
func (p checkpointPair) parents(name string) []string {
	var dirs []string
	for d := path.Dir(name); d != "." && p.current.dirs[d] == 0; d = path.Dir(d) {
		dirs = append(dirs, d)
	}
	slices.Reverse(dirs)
	return dirs
}

func (p checkpointPair) changedNames() ([]string, error) {
	var names []string
	for name, current := range p.current.files {
		if current != p.previous.files[name] {
			names = append(names, name)
		}
	}
	for name := range p.previous.files {
		if _, ok := p.current.files[name]; !ok {
			names = append(names, name)
		}
	}
	if len(names) > maxChanges {
		return nil, ErrCapacity
	}
	sort.Strings(names)
	return names, nil
}

func (w *WorkspaceRun) reviewFiles(ctx context.Context, parent *os.File, pair checkpointPair, policy CheckpointPolicy, version string) (CheckpointReview, error) {
	var zero CheckpointReview
	names, err := pair.changedNames()
	if err != nil {
		return zero, err
	}
	out := CheckpointReview{Changes: []CheckpointChange{}, Blocked: len(names)}
	remaining := maxDiff
	digest := sha512.New384()
	fmt.Fprintf(digest, "sepia/undo-review-v1\n%s\n%q\n", w.history.revision, version)
	for _, name := range names {
		if err := ctx.Err(); err != nil {
			return zero, err
		}
		from, to := pair.current.files[name], pair.previous.files[name]
		if !pair.canShow(name) || from.size > maxReviewFile || to.size > maxReviewFile {
			continue
		}
		allowed, err := policy.Allow(ctx, name)
		if err != nil {
			return zero, ErrUnsafe
		}
		if !allowed {
			continue
		}
		parents := pair.parents(name)
		for _, dir := range parents {
			if policy.CreateDirectory == nil {
				allowed = false
				break
			}
			allowed, err = policy.CreateDirectory(ctx, dir)
			if err != nil {
				return zero, ErrUnsafe
			}
			if !allowed {
				break
			}
		}
		if !allowed {
			continue
		}
		a, err := checkpointText(parent, "current/"+name, from)
		if err != nil {
			return zero, err
		}
		b, err := checkpointText(parent, "previous/"+name, to)
		if err != nil {
			return zero, err
		}
		if !utf8.Valid(a) || !utf8.Valid(b) || bytes.IndexByte(a, 0) >= 0 || bytes.IndexByte(b, 0) >= 0 {
			continue
		}
		kind := "modify"
		if from.mode == 0 {
			kind = "add"
		} else if to.mode == 0 {
			kind = "delete"
		}
		diff := taskDiff(&TaskChange{Path: name, Kind: kind, before: a, after: b})
		if len(diff) > remaining || strings.Count(diff, "\n") > 8192 {
			continue
		}
		remaining -= len(diff)
		id := fmt.Sprintf("%x", sha512.Sum384([]byte("sepia/undo-file-v1\n"+w.history.revision+"\n"+name)))
		fmt.Fprintf(digest, "%s %q\n", id, parents)
		out.Changes = append(out.Changes, CheckpointChange{CreateParents: parents, ID: id, Path: name, Kind: kind, Diff: diff, CurrentMode: from.mode, PreviousMode: to.mode})
		out.Blocked--
	}
	if err := ctx.Err(); err != nil {
		return zero, err
	}
	out.Revision = hex.EncodeToString(digest.Sum(nil))
	return out, nil
}

// ReviewCheckpoint exposes no path, operation or identifier for blocked
// entries. A new review is required after any change to the authorized set.
func (w *WorkspaceRun) ReviewCheckpoint(ctx context.Context, policy CheckpointPolicy) (CheckpointReview, error) {
	l := w.lease
	l.mu.Lock()
	defer l.mu.Unlock()
	w.mu.Lock()
	defer w.mu.Unlock()
	var zero CheckpointReview
	version, err := policy.version(ctx)
	if err != nil {
		return zero, err
	}
	if err := w.checkpointReady(); err != nil {
		return zero, err
	}
	if w.history.revision == "" {
		_, err := w.verifyCheckpoint(ctx)
		return zero, err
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
	if err = w.verifyPair(ctx, parent, false); err != nil {
		return zero, err
	}
	if err = policy.verify(ctx, version); err != nil {
		return zero, err
	}
	return review, nil
}

func (w *WorkspaceRun) verifyPair(ctx context.Context, parent *os.File, staging bool) error {
	if err := w.checkPairMetadata(staging); err != nil {
		return err
	}
	if err := verifyGeneration(ctx, parent, "previous", w.limits, w.history.previous); err != nil {
		return err
	}
	return verifyGeneration(ctx, parent, "current", w.limits, w.history.seed)
}
