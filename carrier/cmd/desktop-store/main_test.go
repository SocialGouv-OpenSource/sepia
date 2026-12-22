package main

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func fixture(t *testing.T) request {
	t.Helper()
	// macOS /var is a symlink. Start from the real directory, just like
	// the desktop does after the native folder picker.
	parent, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(parent, "Données privées")
	dir := filepath.Join(root, "Projet à deux voix")
	if err := (request{op: "mkdir", path: dir, root: root}).run(nil, io.Discard); err != nil {
		t.Fatal(err)
	}
	return request{op: "create", path: filepath.Join(dir, "séance.jsonl"), root: root, limit: 64}
}

func invoke(r request, input string) (string, error) {
	var out bytes.Buffer
	r.length = int64(len(input))
	err := r.run(strings.NewReader(input), &out)
	return out.String(), err
}

func TestSessionLifecycle(t *testing.T) {
	r := fixture(t)
	first, err := invoke(r, "first")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := invoke(r, "lost"); err == nil {
		t.Fatal("duplicate creation")
	}
	before, err := os.Stat(r.path)
	if err != nil {
		t.Fatal(err)
	}
	r.op, r.expected = "append", strings.TrimSpace(first)
	second, err := invoke(r, "next\n")
	if err != nil {
		t.Fatal(err)
	}
	after, err := os.Stat(r.path)
	if err != nil || !os.SameFile(before, after) {
		t.Fatal("append broke resume")
	}
	if _, err := invoke(r, "stale"); err != stale {
		t.Fatal("stale append", err)
	}
	r.op = "replace"
	if _, err := invoke(r, "stale"); err != stale {
		t.Fatal("stale rewrite", err)
	}
	r.op = "read"
	text, err := invoke(r, "")
	if err != nil || text != strings.TrimSpace(second)+" 0 11\nfirst\nnext\n" {
		t.Fatal("resume", err)
	}
	r.limit = 4
	if _, err := invoke(r, ""); err != tooLarge {
		t.Fatal("unbounded read", err)
	}
	r.mode = "tail"
	if text, err = invoke(r, ""); err != nil || text != strings.TrimSpace(second)+" 7 4\next\n" {
		t.Fatal("tail", err)
	}
	r.mode = "cut"
	if text, err = invoke(r, ""); err != nil || text != strings.TrimSpace(second)+" 0 4\nfirs" {
		t.Fatal("cut", err)
	}
	r.op, r.expected = "replace", strings.TrimSpace(second)
	if _, err := invoke(r, "new\n"); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(r.path)
	if err != nil || string(got) != "new\n" {
		t.Fatal("replace", err)
	}
}

func TestIncompleteInputAndBounds(t *testing.T) {
	r := fixture(t)
	r.length = 6
	if err := r.run(strings.NewReader("abc"), io.Discard); err == nil {
		t.Fatal("short publish")
	}
	if _, err := os.Stat(r.path); !os.IsNotExist(err) {
		t.Fatal("partial publication")
	}
	id, err := invoke(r, "abc")
	if err != nil {
		t.Fatal(err)
	}
	r.op, r.expected = "append", strings.TrimSpace(id)
	if err := r.run(strings.NewReader("abc"), io.Discard); err == nil {
		t.Fatal("short append")
	}
	r.limit = 6
	if _, err := invoke(r, "123"); err != tooLarge {
		t.Fatal("missing newline not budgeted", err)
	}
	got, err := os.ReadFile(r.path)
	if err != nil || string(got) != "abc" {
		t.Fatal("original not preserved")
	}
}

func TestIsolation(t *testing.T) {
	r := fixture(t)
	other := r
	other.path = filepath.Join(filepath.Dir(r.root), "outside")
	if _, err := invoke(other, "a"); err != unsafeDir {
		t.Fatal("escaped private root")
	}
	if _, err := invoke(r, "a"); err != nil {
		t.Fatal(err)
	}
	r.op = "read"
	if err := os.Link(r.path, r.path+".link"); err != nil {
		t.Fatal(err)
	}
	if _, err := invoke(r, ""); err != unsafeFile {
		t.Fatal("hard link accepted", err)
	}
	if err := os.Remove(r.path + ".link"); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" {
		if err := os.Chmod(r.path, 0644); err != nil {
			t.Fatal(err)
		}
		if _, err := invoke(r, ""); err != unsafeFile {
			t.Fatal("public file accepted", err)
		}
		if err := os.Chmod(r.path, 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(filepath.Dir(r.path), 0755); err != nil {
			t.Fatal(err)
		}
		if _, err := invoke(r, ""); err != unsafeDir {
			t.Fatal("public folder accepted", err)
		}
	}
}

func TestDirectoryLink(t *testing.T) {
	r := fixture(t)
	link := filepath.Join(r.root, "alias")
	if err := os.Symlink(filepath.Dir(r.path), link); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Lstat(link); err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Fatal("test requires a real directory symlink")
	}
	r.path = filepath.Join(link, "alias.jsonl")
	if _, err := invoke(r, "a"); err == nil {
		t.Fatal("directory link followed")
	}
}

func TestConcurrentServerAndSessionLocks(t *testing.T) {
	r := fixture(t)
	r.op = "hold"
	rd, wr := io.Pipe()
	defer wr.Close()
	notice, signal := io.Pipe()
	defer notice.Close()
	done := make(chan error, 1)
	go func() {
		err := r.run(rd, signal)
		signal.CloseWithError(err)
		done <- err
	}()
	var buf [5]byte
	if _, err := io.ReadFull(notice, buf[:]); err != nil || string(buf[:]) != "held\n" {
		t.Fatal("no lock", err)
	}
	if _, err := invoke(r, ""); !errors.Is(err, busy) {
		t.Fatal("second holder", err)
	}
	other := r
	other.path = filepath.Join(filepath.Dir(r.path), "second")
	if _, err := invoke(other, ""); err != nil {
		t.Fatal("independent holder", err)
	}
	wr.Close()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if _, err := invoke(r, ""); err != nil {
		t.Fatal("not released on EOF", err)
	}
}
