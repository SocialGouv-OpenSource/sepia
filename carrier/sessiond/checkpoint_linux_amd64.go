//go:build linux && amd64

package sessiond

import (
	"bytes"
	"context"
	"crypto/sha512"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"io"
	"os"
	"sort"
	"syscall"

	"sepia/carrier/sandbox"
)

// Only the trusted owner opts in. Tasks own a different second generation.
// Use only for slots whose owner will keep using this entry point. A regular
// opener refuses retained history. Only an explicit restore may change files.
func (l *TranscriptLease) PrepareCheckpointWorkspace(source *os.File, selection []string) (*WorkspaceRun, error) {
	return l.prepareWorkspace(source, selection, "", true)
}

const checkpointReceipt = "undo-v1"

type checkpointHistory struct {
	binding                []byte
	revision               string
	seed, previous, staged string
	exported               bool
}

// CheckpointPreview counts regular files. Mode and content changes can overlap.
// No paths, transcript data, file contents or per-file digests leave the owner.
type CheckpointPreview struct {
	Revision                              string
	Added, Removed, Modified, ModeChanged int
}

// PreviewCheckpoint is valid between preparing an ordinary workspace and launch.
// An empty revision means that no pair of generations has been published.
func (w *WorkspaceRun) PreviewCheckpoint(ctx context.Context) (CheckpointPreview, error) {
	l := w.lease
	l.mu.Lock()
	defer l.mu.Unlock()
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.checkpointReady(); err != nil {
		return CheckpointPreview{}, err
	}
	return w.verifyCheckpoint(ctx)
}

// Caller holds the transcript lease and then the workspace mutex.
func (w *WorkspaceRun) checkpointReady() error {
	l := w.lease
	if l.data == nil {
		return ErrClosed
	}
	if l.running {
		return ErrBusy
	}
	if w.history == nil || w != l.workspace {
		return ErrUnsafe
	}
	if w.poisoned || w.finished || w.receive != nil {
		return ErrRecovery
	}
	if _, err := l.control.Lstat("active"); !os.IsNotExist(err) {
		return ErrRecovery
	}
	fd, err := syscall.Openat(int(l.data.Fd()), ".pending-transcript", pathOnly|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0)
	if err == nil {
		syscall.Close(fd)
	}
	if err != syscall.ENOENT {
		return ErrRecovery
	}
	return nil
}

func (w *WorkspaceRun) loadCheckpoint(retained bool) error {
	parent, err := w.root.Open(".")
	if err != nil {
		return err
	}
	defer parent.Close()
	_, w.history.seed, err = checkpointGeneration(context.Background(), parent, "current", w.limits)
	if err != nil || !retained {
		return err
	}
	data, err := privateBytes(w.root, checkpointReceipt, 96)
	if err != nil || len(data) != 96 {
		return ErrRecovery
	}
	w.history.revision = string(data)
	_, w.history.previous, err = checkpointGeneration(context.Background(), parent, "previous", w.limits)
	if err != nil {
		return err
	}
	if w.history.pair(w.history.previous, w.history.seed) != w.history.revision {
		return ErrStale
	}
	return nil
}

// Domain separation and fixed-length generation digests bind the order of the pair.
func (h *checkpointHistory) pair(previous, current string) string {
	raw := fmt.Sprintf("sepia/undo-v1\n%q\n%s\n%s", h.binding, previous, current)
	return fmt.Sprintf("%x", sha512.Sum384([]byte(raw)))
}

func checkpointGeneration(ctx context.Context, parent *os.File, tree string, limits sandbox.Limits) (map[string]checkpointFile, string, error) {
	digest := sha512.New384()
	files, err := checkpointFiles(ctx, parent, tree, limits, digest)
	if err != nil {
		return nil, "", err
	}
	return files, hex.EncodeToString(digest.Sum(nil)), nil
}

func verifyGeneration(ctx context.Context, parent *os.File, tree string, limits sandbox.Limits, want string) error {
	_, got, err := checkpointGeneration(ctx, parent, tree, limits)
	if err != nil {
		return err
	}
	if got != want {
		return ErrStale
	}
	return nil
}

// Validate both generations against the same receipt at admission, at review
// and immediately before making room for the next capture. A missing receipt
// never authorizes garbage collection. The lease holds the stable private tree.
func (w *WorkspaceRun) verifyCheckpoint(ctx context.Context) (CheckpointPreview, error) {
	var zero CheckpointPreview
	if err := ctx.Err(); err != nil {
		return zero, err
	}
	names, err := boundedNames(w.root, 4)
	if err != nil {
		return zero, err
	}
	bound, err := privateBytes(w.root, "binding.json", 8192)
	if err != nil || !bytes.Equal(bound, w.history.binding) {
		return zero, ErrRecovery
	}
	if w.history.revision == "" {
		if len(names) != 2 {
			return zero, ErrRecovery
		}
		parent, err := w.root.Open(".")
		if err != nil {
			return zero, err
		}
		defer parent.Close()
		return zero, verifyGeneration(ctx, parent, "current", w.limits, w.history.seed)
	}
	if len(names) != 4 {
		return zero, ErrRecovery
	}
	data, err := privateBytes(w.root, checkpointReceipt, 96)
	if err != nil || string(data) != w.history.revision {
		return zero, ErrRecovery
	}
	summary, err := w.compareCheckpoint(ctx, false)
	if err != nil {
		return zero, err
	}
	if summary.Revision != w.history.revision {
		return zero, ErrStale
	}
	return summary, nil
}

func (w *WorkspaceRun) retireCheckpoint() error {
	summary, err := w.verifyCheckpoint(context.Background())
	if err != nil || summary.Revision == "" {
		return err
	}
	// Rename to the existing recovery marker before the first destructive step.
	parent, err := w.root.Open(".")
	if err != nil {
		return err
	}
	defer parent.Close()
	if err = moveExclusive(parent, "previous", "pending"); err != nil {
		return err
	}
	if err = syncDirectory(w.root); err != nil {
		return err
	}
	// Revalidate the actual directory moved out of service before removing it.
	if err = verifyGeneration(context.Background(), parent, "pending", w.limits, w.history.previous); err != nil {
		return err
	}
	if err = w.root.Remove(checkpointReceipt); err != nil {
		return err
	}
	if err = w.root.RemoveAll("pending"); err != nil {
		return err
	}
	return syncDirectory(w.root)
}

func (w *WorkspaceRun) publishCheckpoint(parent *os.File) error {
	if err := moveExclusive(parent, "pending", "previous"); err != nil {
		return err
	}
	summary, err := w.compareCheckpoint(context.Background(), true)
	if err != nil {
		return err
	}
	return w.writeCheckpointReceipt(checkpointReceipt, summary.Revision)
}

func (w *WorkspaceRun) writeCheckpointReceipt(name, revision string) error {
	f, err := w.root.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return err
	}
	if err = f.Chmod(0600); err == nil {
		_, err = f.WriteString(revision)
	}
	return errors.Join(err, f.Sync(), f.Close())
}

type checkpointFile struct {
	size    int64
	mode    os.FileMode
	content [sha512.Size384]byte
}

func (w *WorkspaceRun) compareCheckpoint(ctx context.Context, publishing bool) (CheckpointPreview, error) {
	var out CheckpointPreview
	parent, err := w.root.Open(".")
	if err != nil {
		return out, err
	}
	defer parent.Close()
	after, current, err := checkpointGeneration(ctx, parent, "current", w.limits)
	if err != nil {
		return out, err
	}
	before, previous, err := checkpointGeneration(ctx, parent, "previous", w.limits)
	if err != nil {
		return out, err
	}
	if publishing && (previous != w.history.seed || current != w.history.staged) {
		return out, ErrStale
	}
	for name, old := range before {
		if next, ok := after[name]; ok {
			if old.content != next.content {
				out.Modified++
			}
			if old.mode != next.mode {
				out.ModeChanged++
			}
			delete(after, name)
		} else {
			out.Removed++
		}
	}
	out.Added = len(after)
	out.Revision = w.history.pair(previous, current)
	return out, nil
}

// pinLeaf resolves beneath the private workspace with NO_XDEV and NO_SYMLINKS.
// Each generation has its own budget, including its root. Directory identity
// and empty directories affect freshness even though the counts are file-only.
func checkpointFiles(ctx context.Context, parent *os.File, tree string, limits sandbox.Limits, digest hash.Hash) (map[string]checkpointFile, error) {
	return scanCheckpoint(ctx, parent, tree, limits, digest, nil)
}

func scanCheckpoint(ctx context.Context, parent *os.File, tree string, limits sandbox.Limits, digest hash.Hash, dirs map[string]os.FileMode) (map[string]checkpointFile, error) {
	files := make(map[string]checkpointFile)
	remaining := limits.Entries
	budget := limits.Bytes
	var visit func(string, int) error
	visit = func(name string, depth int) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if depth > limits.Depth || remaining <= 0 {
			return ErrCapacity
		}
		remaining--
		pin, err := pinLeaf(parent, name)
		if err != nil {
			return ErrUnsafe
		}
		defer pin.Close()
		var st syscall.Stat_t
		if syscall.Fstat(int(pin.Fd()), &st) != nil || st.Uid != uint32(os.Getuid()) || st.Mode&07000 != 0 {
			return ErrUnsafe
		}
		dir := st.Mode&syscall.S_IFMT == syscall.S_IFDIR
		if depth == 0 && st.Mode != syscall.S_IFDIR|0700 {
			return ErrUnsafe
		}
		if !dir && (st.Mode&syscall.S_IFMT != syscall.S_IFREG || st.Nlink != 1) {
			return ErrUnsafe
		}
		f, err := os.Open(fdPath(pin))
		if err != nil {
			return ErrUnsafe
		}
		defer f.Close()
		// Only the root changes its name and ctime during a generation exchange.
		changed := st.Ctim
		if depth == 0 {
			changed = syscall.Timespec{}
		}
		fmt.Fprintf(digest, "%q %d %d %d %d %d %d %d %d\n", name[len(tree):], st.Dev, st.Ino, st.Mode, st.Size, st.Mtim.Sec, st.Mtim.Nsec, changed.Sec, changed.Nsec)
		if dir {
			if dirs != nil && depth > 0 {
				dirs[name[len(tree)+1:]] = os.FileMode(st.Mode & 0777)
			}
			names, err := f.Readdirnames(remaining + 1)
			if err != nil && err != io.EOF {
				return ErrUnsafe
			}
			if len(names) > remaining {
				return ErrCapacity
			}
			sort.Strings(names)
			for _, child := range names {
				if err := visit(name+"/"+child, depth+1); err != nil {
					return err
				}
			}
		} else {
			if st.Size < 0 || st.Size > budget {
				return ErrCapacity
			}
			h := sha512.New384()
			n, err := io.Copy(h, io.LimitReader(f, st.Size+1))
			if err != nil || n != st.Size {
				return ErrStale
			}
			budget -= n
			row := checkpointFile{size: n, mode: os.FileMode(st.Mode & 0777)}
			copy(row.content[:], h.Sum(nil))
			digest.Write(row.content[:])
			files[name[len(tree)+1:]] = row
		}
		var end syscall.Stat_t
		if syscall.Fstat(int(f.Fd()), &end) != nil {
			return ErrUnsafe
		}
		end.Atim = st.Atim
		if end != st {
			return ErrStale
		}
		return nil
	}
	if err := visit(tree, 0); err != nil {
		return nil, err
	}
	return files, nil
}
