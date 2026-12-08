//go:build linux

package sandbox

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"sort"
	"strings"
	"sync"
	"syscall"
	"unicode/utf8"
)

// Baseline is created from a complete private capture before any worker obtains
// the view. Its content identity survives inode remapping. Revisions belong only
// to this held mount and are never restored from a worker-supplied checkpoint.
// This is completeness evidence, not Read permission or an atomic snapshot.
type Baseline struct {
	view      *View
	identity  string
	entries   []BaselineEntry
	revisions map[string]syscall.Stat_t
	watch     *baselineWatch
}

type baselineWatch struct {
	mu    sync.Mutex
	fd    int
	dirty bool
}

type BaselineEntry struct {
	Path      string `json:"path"`
	Directory bool   `json:"directory"`
	Mode      uint32 `json:"mode"`
	Size      int64  `json:"size"`
	SHA256    string `json:"sha256"`
}

const baselineEntries = 100000
const baselineBytes = 16 << 20

// Baseline uses hashes already computed by Capture/Project; it neither lists
// directories nor reads source bytes again. The owner must not expose the view
// until this call finishes. Unsupported names disable acceleration, not capture.
func (v *View) Baseline() (*Baseline, error) {
	if v == nil || v.baseline == nil {
		return nil, ErrWorkspaceUnsafe
	}
	if err := v.baseline.Verify(); err != nil {
		return nil, err
	}
	return v.baseline, nil
}

// Called only at the private end of Capture/Project. Never remint a baseline
// after exposure: the retained hashes describe the captured bytes, not edits.
func (v *View) sealBaseline() { v.baseline, _ = v.makeBaseline() }

func (v *View) makeBaseline() (*Baseline, error) {
	if v == nil || v.root == nil || len(v.entries) == 0 || len(v.entries) > baselineEntries {
		return nil, ErrWorkspaceLimit
	}
	names := make([]string, 0, len(v.entries))
	for name := range v.entries {
		names = append(names, name)
	}
	sort.Strings(names)
	watch, err := syscall.InotifyInit1(syscall.IN_CLOEXEC | syscall.IN_NONBLOCK)
	if err != nil {
		return nil, ErrWorkspaceUnsafe
	}
	b := &Baseline{view: v, revisions: make(map[string]syscall.Stat_t), watch: &baselineWatch{fd: watch}}
	keep := false
	defer func() {
		if !keep {
			syscall.Close(watch)
		}
	}()
	directories := 0
	hash := sha256.New()
	hash.Write([]byte("sepia-workspace-baseline-v1\x00"))
	var size int
	for _, name := range names {
		if !utf8.ValidString(name) || len(name) > 4096 || strings.ContainsAny(name, "\x00\\") {
			return nil, ErrWorkspaceUnsafe
		}
		original := v.entries[name]
		info, err := v.root.Lstat(name)
		if err != nil {
			return nil, err
		}
		if info.IsDir() != original.Mode.IsDir() || !info.IsDir() && (!info.Mode().IsRegular() || info.Size() != original.Size) {
			return nil, ErrWorkspaceChanged
		}
		if info.IsDir() {
			directories++
			if directories > 8192 {
				return nil, ErrWorkspaceLimit
			}
			held, err := v.root.OpenFile(name, syscall.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW, 0)
			if err != nil {
				return nil, err
			}
			_, err = syscall.InotifyAddWatch(watch, fmt.Sprintf("/proc/self/fd/%d/.", held.Fd()), syscall.IN_ONLYDIR|syscall.IN_MODIFY|syscall.IN_ATTRIB|syscall.IN_CREATE|syscall.IN_DELETE|syscall.IN_MOVED_FROM|syscall.IN_MOVED_TO|syscall.IN_MOVE_SELF|syscall.IN_DELETE_SELF)
			held.Close()
			if err != nil {
				return nil, ErrWorkspaceUnsafe
			}
		}
		stat := *info.Sys().(*syscall.Stat_t)
		if stat.Uid != uint32(os.Getuid()) || !info.IsDir() && stat.Nlink != 1 || info.Mode()&(os.ModeSetuid|os.ModeSetgid|os.ModeSticky) != 0 {
			return nil, ErrWorkspaceUnsafe
		}
		stat.Atim = syscall.Timespec{}
		b.revisions[name] = stat
		entry := BaselineEntry{Path: name, Directory: info.IsDir(), Mode: uint32(info.Mode().Perm()), Size: original.Size}
		if !entry.Directory {
			entry.SHA256 = hex.EncodeToString(original.Digest[:])
		}
		encoded, err := json.Marshal(entry)
		if err != nil {
			return nil, err
		}
		size += len(encoded) + 1
		if size > baselineBytes {
			return nil, ErrWorkspaceLimit
		}
		// Length framing makes all names/content/mode combinations unambiguous.
		var length [8]byte
		binary.BigEndian.PutUint64(length[:], uint64(len(encoded)))
		hash.Write(length[:])
		hash.Write(encoded)
		b.entries = append(b.entries, entry)
	}
	b.identity = hex.EncodeToString(hash.Sum(nil))
	if err := b.Verify(); err != nil {
		return nil, err
	}
	keep = true
	return b, nil
}

func (b *Baseline) Identity() string         { return b.identity }
func (b *Baseline) Entries() []BaselineEntry { return append([]BaselineEntry(nil), b.entries...) }

// Verify checks every known name including empty directories. Directory clocks
// detect new/deleted names, file clocks detect content replacement, even when
// sizes/mtimes match. Native inotify watches close the timestamp-collision gap;
// any queued event (including queue overflow), watch loss or read error refuses.
// This alone does not attest bytes written through shared mmap. Call
// VerifyContent for every source contributing to a persisted semantic answer.
// No enumeration, hashing or source read occurs here. Never use an imported list
// as the basis for this proof: only Baseline can mint the complete revisions.
func (b *Baseline) Verify() error {
	if b == nil || b.view == nil || b.watch == nil || len(b.revisions) == 0 {
		return ErrWorkspaceUnsafe
	}
	b.watch.mu.Lock()
	defer b.watch.mu.Unlock()
	if err := b.clean(); err != nil {
		return err
	}
	for name, before := range b.revisions {
		info, err := b.view.root.Lstat(name)
		if err != nil {
			return ErrWorkspaceChanged
		}
		after := *info.Sys().(*syscall.Stat_t)
		after.Atim = syscall.Timespec{}
		if before != after {
			b.watch.dirty = true
			return fmt.Errorf("%w: baseline", ErrWorkspaceChanged)
		}
	}
	return b.clean()
}

// Called with mu held. Never consume an event and later certify this baseline.
func (b *Baseline) clean() error {
	if b.watch.dirty || b.watch.fd < 0 {
		return ErrWorkspaceChanged
	}
	var buf [4096]byte
	n, err := syscall.Read(b.watch.fd, buf[:])
	if n > 0 || !errors.Is(err, syscall.EAGAIN) {
		b.watch.dirty = true
		return ErrWorkspaceChanged
	}
	return nil
}
func (b *Baseline) close() error {
	b.watch.mu.Lock()
	defer b.watch.mu.Unlock()
	if b.watch.fd < 0 {
		return nil
	}
	err := syscall.Close(b.watch.fd)
	b.watch.fd = -1
	b.watch.dirty = true
	return err
}

// VerifyContent hashes only the owner-selected known files. It does not discover
// directories or reopen anything from a checkpoint. Callers must supply the
// complete set of source dependencies and apply their fresh Read view first.
// This closes mmap/coarse-clock cases without trusting metadata as content.
func (b *Baseline) VerifyContent(names []string) error {
	if err := b.Verify(); err != nil {
		return err
	}
	if len(names) > len(b.revisions) {
		return ErrWorkspaceLimit
	}
	seen := make(map[string]bool)
	for _, name := range names {
		entry, ok := b.view.entries[name]
		if !ok || entry.Mode.IsDir() || seen[name] {
			return ErrWorkspaceUnsafe
		}
		seen[name] = true
		held, err := b.view.root.OpenFile(name, 0x200000|syscall.O_NOFOLLOW, 0)
		if err != nil {
			return ErrWorkspaceChanged
		}
		info, err := held.Stat()
		if err != nil || !info.Mode().IsRegular() {
			held.Close()
			return ErrWorkspaceChanged
		}
		stat := *info.Sys().(*syscall.Stat_t)
		stat.Atim = syscall.Timespec{}
		if stat != b.revisions[name] {
			held.Close()
			return ErrWorkspaceChanged
		}
		file, err := os.OpenFile(fmt.Sprintf("/proc/self/fd/%d", held.Fd()), syscall.O_RDONLY|syscall.O_NONBLOCK, 0)
		held.Close()
		if err != nil {
			return ErrWorkspaceChanged
		}
		hash := sha256.New()
		n, readErr := io.Copy(hash, io.LimitReader(file, entry.Size+1))
		closeErr := file.Close()
		if readErr != nil || closeErr != nil || n != entry.Size || hex.EncodeToString(hash.Sum(nil)) != hex.EncodeToString(entry.Digest[:]) {
			return ErrWorkspaceChanged
		}
	}
	return b.Verify()
}
