//go:build linux

// Package transcriptstore is a trusted storage backend for pi's sole logical
// transcript writer. Workers receive a read-only view, never this write authority.
package transcriptstore

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"sync"
	"syscall"
)

var ErrQuota = errors.New("transcript quota exceeded")
var ErrUnsafe = errors.New("unsafe transcript storage")
var ErrClosed = errors.New("transcript storage closed")
var ErrRecovery = errors.New("transcript persistence requires reconciliation")

type Limits struct {
	Bytes     int64
	FileBytes int64
	Files     int
}
type entry struct {
	size int64
	info os.FileInfo
}

// Store requires a stable, private directory and exclusive lifecycle ownership.
// Its directory must never have a writable worker mount or inherited descriptor.
// Bytes bounds committed content, Files bounds inodes, FileBytes bounds both one
// file and the single temporary replacement. Peak content is Bytes+FileBytes.
// These are content quotas, not a filesystem allocation/reservation guarantee.
type Store struct {
	mu        sync.Mutex
	root      *os.Root
	directory *os.File
	limits    Limits
	files     map[string]entry
	bytes     int64
	poisoned  bool
	syncFile  func(*os.File) error
	writeFile func(*os.File, []byte) (int, error)
}

func validLimits(l Limits) bool {
	return l.Bytes > 0 && l.Bytes <= 1<<30 && l.FileBytes > 0 && l.FileBytes <= 256<<20 && l.FileBytes <= l.Bytes && l.Files > 0 && l.Files <= 1024
}
func validName(name string) bool {
	if len(name) < 7 || len(name) > 160 || !strings.HasSuffix(name, ".jsonl") {
		return false
	}
	for i, c := range []byte(name) {
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || (i > 0 && (c == '_' || c == '-' || c == '.'))) {
			return false
		}
	}
	return !strings.Contains(name, "..")
}
func safe(info os.FileInfo, directory bool) bool {
	if info == nil {
		return false
	}
	mode := os.FileMode(0600)
	if directory {
		mode = os.ModeDir | 0700
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	return ok && info.Mode() == mode && stat.Uid == uint32(os.Getuid()) && (directory || stat.Nlink == 1)
}

// Open borrows a held directory, duplicates it, and inventories only its bounded
// private entries. Unknown entries, interrupted staging and unsafe inodes fail;
// it never repairs, prunes or adopts a worker-controlled tree.
func Open(directory *os.File, limits Limits) (_ *Store, result error) {
	if directory == nil || !validLimits(limits) {
		return nil, ErrUnsafe
	}
	before, err := directory.Stat()
	if err != nil || !safe(before, true) {
		return nil, ErrUnsafe
	}
	root, err := os.OpenRoot(fmt.Sprintf("/proc/self/fd/%d", directory.Fd()))
	if err != nil {
		return nil, err
	}
	defer func() {
		if result != nil {
			root.Close()
		}
	}()
	after, err := root.Stat(".")
	if err != nil || !safe(after, true) || !os.SameFile(before, after) {
		return nil, ErrUnsafe
	}
	held, err := root.Open(".")
	if err != nil {
		return nil, err
	}
	defer func() {
		if result != nil {
			held.Close()
		}
	}()
	// Interrupted staging takes precedence even when all committed file slots
	// are occupied. Inspect the reserved name without opening or removing it.
	if _, err := root.Lstat(".pending-transcript"); err == nil {
		return nil, ErrRecovery
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	entries, err := held.ReadDir(limits.Files + 1)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, err
	}
	if len(entries) > limits.Files {
		return nil, ErrQuota
	}
	store := &Store{root: root, directory: held, limits: limits, files: map[string]entry{}, syncFile: (*os.File).Sync, writeFile: (*os.File).Write}
	for _, item := range entries {
		if !validName(item.Name()) {
			return nil, ErrUnsafe
		}
		file, info, err := store.open(item.Name(), os.O_RDONLY)
		if err != nil {
			return nil, err
		}
		file.Close()
		if info.Size() > limits.FileBytes || info.Size() > limits.Bytes-store.bytes {
			return nil, ErrQuota
		}
		store.files[item.Name()] = entry{info.Size(), info}
		store.bytes += info.Size()
	}
	return store, nil
}
func (s *Store) open(name string, flags int) (*os.File, os.FileInfo, error) {
	// Reject special objects before opening them, then bind the opened inode
	// to that observation. The controller exclusively owns this stable tree.
	before, err := s.root.Lstat(name)
	if err != nil || !safe(before, false) {
		return nil, nil, ErrUnsafe
	}
	f, err := s.root.OpenFile(name, flags|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, nil, err
	}
	info, err := f.Stat()
	if err != nil || !safe(info, false) || !os.SameFile(before, info) {
		f.Close()
		return nil, nil, ErrUnsafe
	}
	return f, info, nil
}
func (s *Store) check(name string) (entry, bool, error) {
	if s.root == nil {
		return entry{}, false, ErrClosed
	}
	if s.poisoned {
		return entry{}, false, ErrRecovery
	}
	if !validName(name) {
		return entry{}, false, ErrUnsafe
	}
	old, exists := s.files[name]
	info, err := s.root.Lstat(name)
	if !exists {
		if errors.Is(err, os.ErrNotExist) {
			return old, false, nil
		}
		return old, false, ErrUnsafe
	}
	if err != nil || !safe(info, false) || !os.SameFile(old.info, info) || old.size != info.Size() {
		return old, true, ErrUnsafe
	}
	return old, true, nil
}
func (s *Store) permits(size, old int64, exists bool) bool {
	return size >= 0 && size <= s.limits.FileBytes && size-old <= s.limits.Bytes-s.bytes && (exists || len(s.files) < s.limits.Files)
}
func (s *Store) uncertain(err error) error { s.poisoned = true; return errors.Join(ErrRecovery, err) }

// Publish atomically creates or replaces one transcript after its complete data
// is synced. A failed durability acknowledgement poisons subsequent writes.
func (s *Store) Publish(name string, body []byte, replace bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	old, exists, err := s.check(name)
	if err != nil {
		return err
	}
	if exists != replace {
		if exists {
			return os.ErrExist
		}
		return os.ErrNotExist
	}
	if !s.permits(int64(len(body)), old.size, exists) {
		return ErrQuota
	}
	// One operation under this mutex, in a directory exclusively held by the owner.
	const temporary = ".pending-transcript"
	f, err := s.root.OpenFile(temporary, os.O_CREATE|os.O_EXCL|os.O_WRONLY|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return s.uncertain(err)
	}
	made := true
	defer func() {
		f.Close()
		if made {
			if e := s.root.Remove(temporary); e != nil {
				s.poisoned = true
			}
		}
	}()
	if err = f.Chmod(0600); err != nil {
		return s.uncertain(err)
	}
	count, err := s.writeFile(f, body)
	if err != nil || count != len(body) {
		return s.uncertain(errors.Join(err, io.ErrShortWrite))
	}
	if err = s.syncFile(f); err != nil {
		return s.uncertain(err)
	}
	info, err := f.Stat()
	if err != nil {
		return s.uncertain(err)
	}
	if err = f.Close(); err != nil {
		return s.uncertain(err)
	}
	if replace {
		if err = s.root.Rename(temporary, name); err != nil {
			return s.uncertain(err)
		}
	} else {
		if err = s.root.Link(temporary, name); err != nil {
			return s.uncertain(err)
		}
		if err = s.root.Remove(temporary); err != nil {
			return s.uncertain(err)
		}
	}
	made = false
	if err = s.syncFile(s.directory); err != nil {
		return s.uncertain(err)
	}
	s.bytes += int64(len(body)) - old.size
	s.files[name] = entry{int64(len(body)), info}
	return nil
}

// Append preserves the writer's existing missing-newline repair. Partial I/O or
// failed fsync is uncertain, is never retried automatically, and poisons the store.
func (s *Store) Append(name string, body []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	old, exists, err := s.check(name)
	if err != nil {
		return err
	}
	if !exists {
		return os.ErrNotExist
	}
	f, info, err := s.open(name, os.O_RDWR|os.O_APPEND)
	if err != nil {
		return err
	}
	defer f.Close()
	if !os.SameFile(old.info, info) || info.Size() != old.size {
		return ErrUnsafe
	}
	prefix := int64(0)
	if old.size > 0 {
		var tail [1]byte
		if _, err = f.ReadAt(tail[:], old.size-1); err != nil {
			return err
		}
		if tail[0] != 10 {
			prefix = 1
		}
	}
	size := old.size + int64(len(body)) + prefix
	if !s.permits(size, old.size, true) {
		return ErrQuota
	}
	if prefix != 0 {
		body = append([]byte{'\n'}, body...)
	}
	count, err := s.writeFile(f, body)
	if err != nil || count != len(body) {
		return s.uncertain(errors.Join(err, io.ErrShortWrite))
	}
	if err = s.syncFile(f); err != nil {
		return s.uncertain(err)
	}
	s.bytes += size - old.size
	s.files[name] = entry{size, info}
	return nil
}

// Close revokes this authority. ErrRecovery persists after close: the lifecycle
// owner must retain its dirty marker instead of advertising a clean session.
func (s *Store) Close() error {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var err error
	if s.root != nil {
		err = errors.Join(s.directory.Close(), s.root.Close())
		s.root = nil
	}
	if s.poisoned {
		err = errors.Join(ErrRecovery, err)
	}
	return err
}
