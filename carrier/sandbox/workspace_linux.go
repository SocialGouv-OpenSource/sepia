//go:build linux

// Package sandbox contains the supervisor's isolation primitives. It is not yet a
// public launch mode: CLI/GUI integration must qualify the whole boundary first.
package sandbox

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
)

var (
	ErrWorkspaceLimit   = errors.New("sandbox workspace limit exceeded")
	ErrWorkspaceChanged = errors.New("sandbox workspace changed during capture")
	ErrWorkspaceUnsafe  = errors.New("sandbox workspace entry is not safely copyable")
)

// Limits are mandatory, positive budgets. Capture never follows links or crosses
// a device boundary; a file may grow during a read without bypassing Bytes.
type Limits struct {
	Entries int
	Bytes   int64
	Depth   int
}

type Entry struct {
	Mode   os.FileMode
	Size   int64
	Digest [32]byte
}

// View is minted only after a complete capture. Names and hashes are evidence,
// not permission authority. The held destination root survives pathname renames.
type View struct {
	root    *os.Root
	entries map[string]Entry
	bytes   int64
}

func (v *View) Close() error { return v.root.Close() }

// Entries returns an independent snapshot; callers cannot mutate the baseline.
func (v *View) Entries() map[string]Entry {
	copy := make(map[string]Entry, len(v.entries))
	for name, entry := range v.entries {
		copy[name] = entry
	}
	return copy
}

// Capture copies source into an existing empty, user-owned 0700 destination.
// Both roots are held throughout; no host file is linked into the private view.
// On error the caller owns the partial destination but no usable View is returned.
// Publication/apply and Git worktree translation are deliberately separate gates.
func Capture(source, destination string, limits Limits) (*View, error) {
	if limits.Entries <= 0 || limits.Entries > 1_000_000 || limits.Bytes <= 0 || limits.Bytes > 1<<40 || limits.Depth <= 0 || limits.Depth > 256 {
		return nil, ErrWorkspaceLimit
	}
	input, err := os.OpenRoot(source)
	if err != nil {
		return nil, err
	}
	defer input.Close()
	output, err := os.OpenRoot(destination)
	if err != nil {
		return nil, err
	}
	complete := false
	defer func() {
		if !complete {
			output.Close()
		}
	}()
	in, err := input.Stat(".")
	if err != nil {
		return nil, err
	}
	out, err := output.Stat(".")
	if err != nil {
		return nil, err
	}
	if os.SameFile(in, out) || out.Mode().Perm() != 0o700 || out.Sys().(*syscall.Stat_t).Uid != uint32(os.Getuid()) {
		return nil, ErrWorkspaceUnsafe
	}
	inside, err := below(output, in)
	if err != nil {
		return nil, err
	}
	if inside {
		return nil, ErrWorkspaceUnsafe
	}
	listing, err := output.Open(".")
	if err != nil {
		return nil, err
	}
	names, readErr := listing.Readdirnames(1)
	closeErr := listing.Close()
	if readErr != nil && readErr != io.EOF {
		return nil, readErr
	}
	if closeErr != nil {
		return nil, closeErr
	}
	if len(names) != 0 {
		return nil, ErrWorkspaceUnsafe
	}
	v := &View{root: output, entries: make(map[string]Entry)}
	device := in.Sys().(*syscall.Stat_t).Dev
	root, err := input.OpenFile(".", 0x200000|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	mount, err := mountOf(root)
	root.Close()
	if err != nil {
		return nil, err
	}
	if err := v.capture(input, ".", 0, device, mount, limits); err != nil {
		return nil, err
	}
	complete = true
	return v, nil
}

func (v *View) capture(source *os.Root, name string, depth int, device, mount uint64, limits Limits) error {
	if depth > limits.Depth || len(v.entries) >= limits.Entries {
		return ErrWorkspaceLimit
	}
	// O_PATH inspects without activating a device or releasing a FIFO writer.
	// O_NOFOLLOW rejects a final symlink; Root prevents ancestor escape.
	named, err := source.OpenFile(name, 0x200000|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return fmt.Errorf("capture %q: %w", name, err)
	}
	defer named.Close()
	before, err := named.Stat()
	if err != nil {
		return err
	}
	stat := before.Sys().(*syscall.Stat_t)
	actualMount, err := mountOf(named)
	if err != nil {
		return err
	}
	if actualMount != mount {
		return fmt.Errorf("%w: mounted entry %q", ErrWorkspaceUnsafe, name)
	}
	if stat.Dev != device || before.Mode()&(os.ModeSetuid|os.ModeSetgid|os.ModeSticky) != 0 {
		return fmt.Errorf("%w: %q", ErrWorkspaceUnsafe, name)
	}
	if !before.IsDir() && (!before.Mode().IsRegular() || stat.Nlink != 1) {
		return fmt.Errorf("%w: %q", ErrWorkspaceUnsafe, name)
	}
	file, err := os.OpenFile(fmt.Sprintf("/proc/self/fd/%d", named.Fd()), os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return err
	}
	defer file.Close()
	if before.IsDir() {
		if name != "." {
			if err := v.root.Mkdir(name, 0o700); err != nil {
				return err
			}
		}
		v.entries[name] = Entry{Mode: before.Mode()}
		for {
			names, err := file.Readdirnames(64)
			for _, child := range names {
				if err := v.capture(source, filepath.Join(name, child), depth+1, device, mount, limits); err != nil {
					return err
				}
			}
			if err == io.EOF {
				break
			}
			if err != nil {
				return err
			}
		}
		// Keep the view writable by its owner, preserve executable/search bits.
		if name != "." {
			if err := v.root.Chmod(name, before.Mode().Perm()|0o700); err != nil {
				return err
			}
		}
	} else {
		remaining := limits.Bytes - v.bytes
		if before.Size() > remaining {
			return ErrWorkspaceLimit
		}
		dest, err := v.root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0o600)
		if err != nil {
			return err
		}
		hash := sha256.New()
		n, copyErr := io.Copy(io.MultiWriter(dest, hash), io.LimitReader(file, remaining+1))
		if copyErr == nil && n > remaining {
			copyErr = ErrWorkspaceLimit
		}
		if copyErr == nil {
			copyErr = dest.Chmod(before.Mode().Perm() | 0o600)
		}
		if copyErr == nil {
			copyErr = dest.Sync()
		}
		closeErr := dest.Close()
		if copyErr != nil {
			return copyErr
		}
		if closeErr != nil {
			return closeErr
		}
		v.bytes += n
		var digest [32]byte
		copy(digest[:], hash.Sum(nil))
		v.entries[name] = Entry{Mode: before.Mode(), Size: n, Digest: digest}
	}
	after, err := file.Stat()
	if err != nil {
		return err
	}
	// Detect normal concurrent edits and directory additions/removals. This is a
	// consistent per-file capture, not a filesystem-wide atomic snapshot.
	// Reading may update atime; it carries no content identity.
	a, b := *before.Sys().(*syscall.Stat_t), *after.Sys().(*syscall.Stat_t)
	a.Atim, b.Atim = syscall.Timespec{}, syscall.Timespec{}
	if a != b {
		return fmt.Errorf("%w: %q", ErrWorkspaceChanged, name)
	}
	return nil
}

// Device numbers do not distinguish bind mounts of the same filesystem. fdinfo
// identifies the mount holding this exact O_PATH descriptor, before any read of
// the entry. No pathname inventory and no fallback when procfs cannot certify it.
func mountOf(file *os.File) (uint64, error) {
	info, err := os.Open(fmt.Sprintf("/proc/self/fdinfo/%d", file.Fd()))
	if err != nil {
		return 0, err
	}
	defer info.Close()
	text, err := io.ReadAll(io.LimitReader(info, 4097))
	if err != nil {
		return 0, err
	}
	if len(text) > 4096 {
		return 0, ErrWorkspaceUnsafe
	}
	for _, line := range strings.Split(string(text), "\n") {
		if strings.HasPrefix(line, "mnt_id:") {
			id, err := strconv.ParseUint(strings.TrimSpace(strings.TrimPrefix(line, "mnt_id:")), 10, 64)
			if err != nil || id == 0 {
				return 0, ErrWorkspaceUnsafe
			}
			return id, nil
		}
	}
	return 0, ErrWorkspaceUnsafe
}

// Reject a destination inside the source before writing. The caller must own
// the destination's parent (the supervisor vault) and keep it inaccessible to
// workers; no pathname-only check can constrain another host process moving it.
func below(root *os.Root, ancestor os.FileInfo) (bool, error) {
	current, err := root.Open(".")
	if err != nil {
		return false, err
	}
	defer func() { current.Close() }()
	for depth := 0; depth < 256; depth++ {
		here, err := current.Stat()
		if err != nil {
			return false, err
		}
		if os.SameFile(here, ancestor) {
			return true, nil
		}
		parent, err := os.Open(fmt.Sprintf("/proc/self/fd/%d/..", current.Fd()))
		if err != nil {
			return false, err
		}
		above, err := parent.Stat()
		if err != nil {
			parent.Close()
			return false, err
		}
		current.Close()
		current = parent
		if os.SameFile(here, above) {
			return false, nil
		}
	}
	return false, ErrWorkspaceUnsafe
}
