//go:build linux && amd64

package sandbox

import (
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"path"
	"sort"
	"strings"
	"syscall"
	"unicode/utf8"
	"unsafe"
)

const maxSelectedFiles = 4096

type projectedFile struct {
	name   string
	held   *os.File
	before os.FileInfo
}

// Project copies only a finite list authorized by the trusted controller. Names
// are canonical, relative regular-file paths, not globs or directory grants.
// The source descriptor and private destination vault must be provisioned by the
// owner; neither comes from a worker. The destination vault must be outside the
// source, without lateral bind aliases, and its mount topology must stay private
// and stable. This is not a permission-rule compiler.
// Excluded names are never opened, enumerated or copied. Every selected inode is
// pinned and checked before any destination write. The copy is per-file evidence,
// not an atomic filesystem snapshot. Partial output on failure stays private.
func Project(source *os.File, destination string, files []string, limits Limits) (*View, error) {
	if limits.Entries <= 0 || limits.Entries > 1_000_000 || limits.Bytes <= 0 || limits.Bytes > 1<<40 || limits.Depth <= 0 || limits.Depth > 256 || len(files) > maxSelectedFiles {
		return nil, ErrWorkspaceLimit
	}
	if source == nil {
		return nil, ErrWorkspaceUnsafe
	}
	heldRoot, err := duplicateProjectionRoot(source)
	if err != nil {
		return nil, err
	}
	defer heldRoot.Close()
	source = heldRoot
	rootInfo, err := source.Stat()
	if err != nil || !rootInfo.IsDir() {
		return nil, ErrWorkspaceUnsafe
	}
	// Snapshot the controller's selection before the first file operation.
	names := append([]string{}, files...)
	sort.Strings(names)
	entries := map[string]Entry{".": {Mode: os.ModeDir | 0700}}
	for i, name := range names {
		if !utf8.ValidString(name) || len(name) > 4096 || name == "." || name == "" || strings.ContainsAny(name, "\x00\\") || path.IsAbs(name) || path.Clean(name) != name || name == ".." || strings.HasPrefix(name, "../") || (i > 0 && names[i-1] == name) {
			return nil, ErrWorkspaceUnsafe
		}
		if strings.Count(name, "/")+1 > limits.Depth {
			return nil, ErrWorkspaceLimit
		}
		if old, ok := entries[name]; ok && old.Mode.IsDir() {
			return nil, ErrWorkspaceUnsafe
		}
		entries[name] = Entry{}
		for parent := path.Dir(name); parent != "."; parent = path.Dir(parent) {
			if old, ok := entries[parent]; ok && !old.Mode.IsDir() {
				return nil, ErrWorkspaceUnsafe
			}
			entries[parent] = Entry{Mode: os.ModeDir | 0700}
		}
		if len(entries) > limits.Entries {
			return nil, ErrWorkspaceLimit
		}
	}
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
	info, err := output.Stat(".")
	if err != nil {
		return nil, err
	}
	if os.SameFile(rootInfo, info) || info.Mode().Perm() != 0700 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Getuid()) {
		return nil, ErrWorkspaceUnsafe
	}
	directory, err := output.Open(".")
	if err != nil {
		return nil, err
	}
	if err := projectionOutsideSource(directory, rootInfo); err != nil {
		directory.Close()
		return nil, err
	}
	listed, readErr := directory.Readdirnames(1)
	directory.Close()
	if readErr != nil && readErr != io.EOF {
		return nil, readErr
	}
	if len(listed) != 0 {
		return nil, ErrWorkspaceUnsafe
	}
	selected := make([]projectedFile, 0, len(names))
	defer func() {
		for _, item := range selected {
			item.held.Close()
		}
	}()
	var total int64
	for _, name := range names {
		held, err := projectedPath(source, name)
		if err != nil {
			return nil, fmt.Errorf("projection path: %w", err)
		}
		before, err := held.Stat()
		if err != nil {
			held.Close()
			return nil, err
		}
		stat := before.Sys().(*syscall.Stat_t)
		if !before.Mode().IsRegular() || stat.Nlink != 1 || before.Mode()&(os.ModeSetuid|os.ModeSetgid|os.ModeSticky) != 0 {
			held.Close()
			return nil, ErrWorkspaceUnsafe
		}
		if before.Size() < 0 || before.Size() > limits.Bytes-total {
			held.Close()
			return nil, ErrWorkspaceLimit
		}
		total += before.Size()
		selected = append(selected, projectedFile{name, held, before})
	}
	// Lexicographic order places each parent before its descendants.
	directories := []string{}
	for name, entry := range entries {
		if name != "." && entry.Mode.IsDir() {
			directories = append(directories, name)
		}
	}
	sort.Strings(directories)
	for _, name := range directories {
		if err := output.Mkdir(name, 0700); err != nil {
			return nil, err
		}
		if err := output.Chmod(name, 0700); err != nil {
			return nil, err
		}
	}
	view := &View{root: output, entries: entries}
	for _, item := range selected {
		// Reopen the held inode, never its original name or a replacement at that name.
		input, err := os.OpenFile(fmt.Sprintf("/proc/self/fd/%d", item.held.Fd()), os.O_RDONLY|syscall.O_NONBLOCK, 0)
		if err != nil {
			return nil, err
		}
		after, err := input.Stat()
		if err != nil || !sameProjectionStat(item.before, after) {
			input.Close()
			return nil, ErrWorkspaceChanged
		}
		dest, err := output.OpenFile(item.name, os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0600)
		if err != nil {
			input.Close()
			return nil, err
		}
		hash := sha256.New()
		n, copyErr := io.Copy(io.MultiWriter(dest, hash), io.LimitReader(input, item.before.Size()))
		// Confirm real EOF without writing beyond the declared destination budget.
		// Some regular pseudo-files report size zero while still yielding bytes.
		if copyErr == nil {
			var extra [1]byte
			count, end := input.Read(extra[:])
			if count != 0 || end != io.EOF {
				copyErr = ErrWorkspaceChanged
			}
		}
		after, statErr := input.Stat()
		input.Close()
		if copyErr == nil && (statErr != nil || n != item.before.Size() || !sameProjectionStat(item.before, after)) {
			copyErr = ErrWorkspaceChanged
		}
		if copyErr == nil {
			copyErr = dest.Chmod(item.before.Mode().Perm() | 0600)
		}
		if copyErr == nil {
			copyErr = dest.Sync()
		}
		closeErr := dest.Close()
		if copyErr != nil {
			return nil, copyErr
		}
		if closeErr != nil {
			return nil, closeErr
		}
		var digest [32]byte
		copy(digest[:], hash.Sum(nil))
		view.entries[item.name] = Entry{Mode: item.before.Mode(), Size: n, Digest: digest}
		view.bytes += n
	}
	view.sealBaseline()
	complete = true
	return view, nil
}

func projectedPath(root *os.File, name string) (*os.File, error) {
	text, err := syscall.BytePtrFromString(name)
	if err != nil {
		return nil, err
	}
	// openat2: O_PATH|CLOEXEC; BENEATH|NO_XDEV|NO_SYMLINKS|NO_MAGICLINKS.
	// Unsupported kernels refuse; there is no pathname-resolution fallback.
	how := [3]uint64{0x200000 | syscall.O_CLOEXEC, 0, 0x0f}
	fd, _, errno := syscall.Syscall6(437, root.Fd(), uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(&how)), unsafe.Sizeof(how), 0, 0)
	if errno != 0 {
		return nil, errno
	}
	return os.NewFile(fd, "projection-source"), nil
}

func sameProjectionStat(before, after os.FileInfo) bool {
	if before == nil || after == nil {
		return false
	}
	a, b := *before.Sys().(*syscall.Stat_t), *after.Sys().(*syscall.Stat_t)
	a.Atim, b.Atim = syscall.Timespec{}, syscall.Timespec{}
	return a == b
}

// Directory duplicates the held private view identity; the caller owns the FD.
func (v *View) Directory() (*os.File, error) { return v.root.Open(".") }

// SyscallConn pins the borrowed FD during duplication, including a concurrent
// Close. All subsequent operations use our own descriptor and cannot see reuse.
func duplicateProjectionRoot(source *os.File) (*os.File, error) {
	raw, err := source.SyscallConn()
	if err != nil {
		return nil, err
	}
	var duplicate int
	var failure error
	err = raw.Control(func(fd uintptr) {
		n, _, e := syscall.Syscall(syscall.SYS_FCNTL, fd, syscall.F_DUPFD_CLOEXEC, 0)
		if e != 0 {
			failure = e
			return
		}
		duplicate = int(n)
	})
	if err != nil {
		return nil, err
	}
	if failure != nil {
		return nil, failure
	}
	return os.NewFile(uintptr(duplicate), "projection-root"), nil
}

// Refuse a destination below source without reading any directory listings.
// This checks ancestry in the current mount topology, not hidden lateral aliases;
// the private-vault provisioning precondition remains necessary.
func projectionOutsideSource(destination *os.File, source os.FileInfo) error {
	current, err := duplicateProjectionRoot(destination)
	if err != nil {
		return err
	}
	for depth := 0; depth < 512; depth++ {
		here, err := current.Stat()
		if err != nil {
			current.Close()
			return err
		}
		if os.SameFile(here, source) {
			current.Close()
			return ErrWorkspaceUnsafe
		}
		parentFD, err := syscall.Openat(int(current.Fd()), "..", 0x200000|syscall.O_CLOEXEC|syscall.O_DIRECTORY, 0)
		current.Close()
		if err != nil {
			return err
		}
		parent := os.NewFile(uintptr(parentFD), "projection-parent")
		above, err := parent.Stat()
		if err != nil {
			parent.Close()
			return err
		}
		if os.SameFile(here, above) {
			parent.Close()
			return nil
		}
		current = parent
	}
	current.Close()
	return ErrWorkspaceLimit
}
