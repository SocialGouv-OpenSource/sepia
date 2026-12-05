//go:build linux

package transcriptstore

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func testStore(t *testing.T, limits Limits) (*Store, string) {
	t.Helper()
	name := t.TempDir()
	if err := os.Chmod(name, 0700); err != nil {
		t.Fatal(err)
	}
	dir, err := os.Open(name)
	if err != nil {
		t.Fatal(err)
	}
	defer dir.Close()
	s, err := Open(dir, limits)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s, name
}
func require(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func contents(t *testing.T, root, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(root, name))
	require(t, err)
	return string(b)
}

func TestStoreContentAndFileQuotasSurviveReopen(t *testing.T) {
	s, root := testStore(t, Limits{Bytes: 18, FileBytes: 12, Files: 2})
	require(t, s.Publish("one.jsonl", []byte("12345\n"), false))
	require(t, s.Append("one.jsonl", []byte("67890\n")))
	if err := s.Append("one.jsonl", []byte("x")); !errors.Is(err, ErrQuota) {
		t.Fatal("per-file limit ignored before total is full", err)
	}
	require(t, s.Publish("two.jsonl", []byte("abcde\n"), false))
	for _, err := range []error{s.Append("two.jsonl", []byte("x")), s.Publish("two.jsonl", []byte("1234567"), true), s.Publish("new.jsonl", nil, false), s.Append("one.jsonl", []byte("x"))} {
		if !errors.Is(err, ErrQuota) {
			t.Fatal("quota admitted", err)
		}
	}
	if contents(t, root, "one.jsonl") != "12345\n67890\n" || contents(t, root, "two.jsonl") != "abcde\n" {
		t.Fatal("refusal changed content")
	}
	require(t, s.Publish("one.jsonl", []byte("a\n"), true))
	require(t, s.Append("two.jsonl", []byte("12345\n")))
	require(t, s.Close())
	dir, err := os.Open(root)
	require(t, err)
	defer dir.Close()
	reopened, err := Open(dir, Limits{Bytes: 18, FileBytes: 12, Files: 2})
	require(t, err)
	defer reopened.Close()
	require(t, reopened.Append("one.jsonl", []byte("123\n")))
	if err := reopened.Append("one.jsonl", []byte("x")); !errors.Is(err, ErrQuota) {
		t.Fatal("reopen lost aggregate", err)
	}
	if err := reopened.Publish("new.jsonl", nil, false); !errors.Is(err, ErrQuota) {
		t.Fatal("reopen lost file count", err)
	}
}

func TestStoreAppendRepairsMissingNewlineWithinQuota(t *testing.T) {
	s, root := testStore(t, Limits{Bytes: 10, FileBytes: 10, Files: 1})
	require(t, s.Publish("one.jsonl", []byte("12345678"), false))
	if err := s.Append("one.jsonl", []byte("xx")); !errors.Is(err, ErrQuota) {
		t.Fatal("newline escaped quota", err)
	}
	require(t, s.Append("one.jsonl", []byte("x")))
	if contents(t, root, "one.jsonl") != "12345678\nx" {
		t.Fatal("newline repair")
	}
	if err := s.Publish("one.jsonl", nil, false); !errors.Is(err, os.ErrExist) {
		t.Fatal("create clobbered", err)
	}
	if err := s.Publish("absent.jsonl", nil, true); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("replace created missing", err)
	}
	if err := s.Append("absent.jsonl", nil); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("append created missing", err)
	}
}

func TestStoreRejectsUnsafeNamesAndChangedInodes(t *testing.T) {
	s, root := testStore(t, Limits{Bytes: 100, FileBytes: 100, Files: 10})
	for _, name := range []string{"../outside.jsonl", "/outside.jsonl", "sub/file.jsonl", ".hidden.jsonl", "a..b.jsonl", "one.txt", "a\\b.jsonl", "a\x00.jsonl", "é.jsonl", string(make([]byte, 161))} {
		if err := s.Publish(name, []byte("x"), false); !errors.Is(err, ErrUnsafe) {
			t.Fatalf("unsafe name %q: %v", name, err)
		}
	}
	require(t, s.Publish("one.jsonl", []byte("original\n"), false))
	file := filepath.Join(root, "one.jsonl")
	require(t, os.Rename(file, filepath.Join(root, "held")))
	require(t, os.WriteFile(file, []byte("replaced\n"), 0600))
	if err := s.Publish("one.jsonl", []byte("x"), true); !errors.Is(err, ErrUnsafe) {
		t.Fatal("replacement inode adopted", err)
	}
	require(t, os.Remove(file))
	require(t, os.Rename(filepath.Join(root, "held"), file))
	require(t, os.WriteFile(file, []byte("changed size"), 0600))
	if err := s.Publish("one.jsonl", nil, true); !errors.Is(err, ErrUnsafe) {
		t.Fatal("changed size adopted", err)
	}
}

func TestStoreAdmissionRefusesUnsafeEntriesAndBudgets(t *testing.T) {
	for _, limits := range []Limits{{Bytes: 0, FileBytes: 1, Files: 1}, {Bytes: 1, FileBytes: 0, Files: 1}, {Bytes: 1, FileBytes: 1, Files: 0}, {Bytes: 1<<30 + 1, FileBytes: 1, Files: 1}, {Bytes: 1, FileBytes: 2, Files: 1}, {Bytes: 1 << 30, FileBytes: 256<<20 + 1, Files: 1}, {Bytes: 1, FileBytes: 1, Files: 1025}} {
		root := t.TempDir()
		require(t, os.Chmod(root, 0700))
		dir, err := os.Open(root)
		require(t, err)
		positive, err := Open(dir, Limits{Bytes: 10, FileBytes: 10, Files: 1})
		require(t, err)
		require(t, positive.Close())
		s, err := Open(dir, limits)
		dir.Close()
		if s != nil || !errors.Is(err, ErrUnsafe) {
			t.Fatal("invalid limits", limits, err)
		}
	}
	for _, kind := range []string{"symlink", "hardlink", "fifo", "directory", "mode", "oversize", "count", "pending", "pending-full", "root-mode"} {
		t.Run(kind, func(t *testing.T) {
			root := t.TempDir()
			require(t, os.Chmod(root, 0700))
			target := filepath.Join(root, "one.jsonl")
			switch kind {
			case "symlink":
				require(t, os.Symlink("outside", target))
			case "hardlink":
				require(t, os.WriteFile(target, []byte("x"), 0600))
				require(t, os.Link(target, filepath.Join(t.TempDir(), "alias")))
			case "fifo":
				require(t, syscall.Mkfifo(target, 0600))
			case "directory":
				require(t, os.Mkdir(target, 0700))
			case "mode":
				require(t, os.WriteFile(target, nil, 0644))
			case "oversize":
				require(t, os.WriteFile(target, []byte("12345"), 0600))
			case "count":
				require(t, os.WriteFile(target, nil, 0600))
				require(t, os.WriteFile(filepath.Join(root, "two.jsonl"), nil, 0600))
			case "pending", "pending-full":
				require(t, os.WriteFile(filepath.Join(root, ".pending-transcript"), nil, 0600))
				if kind == "pending-full" {
					require(t, os.WriteFile(target, nil, 0600))
				}
			case "root-mode":
				require(t, os.Chmod(root, 0755))
			}
			dir, err := os.Open(root)
			require(t, err)
			defer dir.Close()
			s, err := Open(dir, Limits{Bytes: 4, FileBytes: 4, Files: 1})
			if err == nil || s != nil {
				t.Fatal("unsafe storage admitted")
			}
			if (kind == "pending" || kind == "pending-full") && !errors.Is(err, ErrRecovery) {
				t.Fatal("staging needs recovery diagnostic", err)
			}
		})
	}
}

func TestStoreFailedPersistencePoisonsFurtherWrites(t *testing.T) {
	for _, operation := range []string{"create-write", "create-sync", "replace-sync", "directory-sync", "append-write", "append-sync", "short-write"} {
		t.Run(operation, func(t *testing.T) {
			s, root := testStore(t, Limits{Bytes: 100, FileBytes: 100, Files: 2})
			require(t, s.Publish("one.jsonl", []byte("old\n"), false))
			original := s.writeFile
			switch operation {
			case "create-write", "append-write":
				s.writeFile = func(f *os.File, b []byte) (int, error) { n, _ := original(f, b[:1]); return n, syscall.ENOSPC }
			case "short-write":
				s.writeFile = func(*os.File, []byte) (int, error) { return 0, nil }
			default:
				s.syncFile = func(f *os.File) error {
					info, _ := f.Stat()
					if operation != "directory-sync" || info.IsDir() {
						return syscall.EIO
					}
					return f.Sync()
				}
			}
			var err error
			switch operation {
			case "append-write", "append-sync":
				err = s.Append("one.jsonl", []byte("new\n"))
			case "replace-sync":
				err = s.Publish("one.jsonl", []byte("new\n"), true)
			default:
				err = s.Publish("two.jsonl", []byte("new\n"), false)
			}
			if !errors.Is(err, ErrRecovery) {
				t.Fatal("uncertainty not reported", err)
			}
			if err := s.Append("one.jsonl", []byte("again")); !errors.Is(err, ErrRecovery) {
				t.Fatal("uncertain append retried", err)
			}
			if err := s.Publish("two.jsonl", nil, false); !errors.Is(err, ErrRecovery) {
				t.Fatal("uncertain create retried", err)
			}
			if operation == "replace-sync" && contents(t, root, "one.jsonl") != "old\n" {
				t.Fatal("unsynced replacement published")
			}
			if _, err := os.Lstat(filepath.Join(root, ".pending-transcript")); !errors.Is(err, os.ErrNotExist) {
				t.Fatal("temporary not removed", err)
			}
			if err := s.Close(); !errors.Is(err, ErrRecovery) {
				t.Fatal("uncertain close advertised clean", err)
			}
		})
	}
}

func TestStoreOwnsDirectoryAndClosesAuthority(t *testing.T) {
	s, root := testStore(t, Limits{Bytes: 100, FileBytes: 100, Files: 1})
	moved := root + "-moved"
	require(t, os.Rename(root, moved))
	t.Cleanup(func() { os.Rename(moved, root) })
	require(t, s.Publish("one.jsonl", []byte("held\n"), false))
	if contents(t, moved, "one.jsonl") != "held\n" {
		t.Fatal("lost held directory")
	}
	require(t, s.Close())
	require(t, s.Close())
	if err := s.Append("one.jsonl", nil); !errors.Is(err, ErrClosed) {
		t.Fatal("closed write", err)
	}
	if err := s.Publish("two.jsonl", nil, false); !errors.Is(err, ErrClosed) {
		t.Fatal("closed create", err)
	}
	var absent *Store
	require(t, absent.Close())
}

func TestStoreAdmissionDoesNotOpenUnsafeEntry(t *testing.T) {
	root := t.TempDir()
	require(t, os.Chmod(root, 0700))
	fifo := filepath.Join(root, "one.jsonl")
	require(t, syscall.Mkfifo(fifo, 0600))
	watch, err := syscall.InotifyInit1(syscall.IN_NONBLOCK | syscall.IN_CLOEXEC)
	require(t, err)
	defer syscall.Close(watch)
	_, err = syscall.InotifyAddWatch(watch, fifo, syscall.IN_OPEN)
	require(t, err)
	dir, err := os.Open(root)
	require(t, err)
	defer dir.Close()
	store, err := Open(dir, Limits{Bytes: 10, FileBytes: 10, Files: 1})
	if store != nil || !errors.Is(err, ErrUnsafe) {
		t.Fatal("special inode admitted", err)
	}
	var buffer [256]byte
	if n, err := syscall.Read(watch, buffer[:]); n > 0 || !errors.Is(err, syscall.EAGAIN) {
		t.Fatal("unsafe inode opened before refusal", n, err)
	}
	control, err := os.OpenFile(fifo, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	require(t, err)
	require(t, control.Close())
	if n, err := syscall.Read(watch, buffer[:]); n <= 0 || err != nil {
		t.Fatal("open oracle not live", n, err)
	}
}
