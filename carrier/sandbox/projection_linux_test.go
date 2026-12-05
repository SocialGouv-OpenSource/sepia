//go:build linux && amd64

package sandbox

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"testing"
)

func selectedRoot(t *testing.T) (string, *os.File) {
	t.Helper()
	p := private(t)
	f, e := os.Open(p)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { f.Close() })
	return p, f
}

func TestProjectionCopiesOnlySelectedFilesAndHeldRoots(t *testing.T) {
	source, held := selectedRoot(t)
	destination := private(t)
	if e := os.Mkdir(filepath.Join(source, "src"), 0700); e != nil {
		t.Fatal(e)
	}
	put(t, filepath.Join(source, "src", "main"), "approved")
	put(t, filepath.Join(source, "settings.json"), "synthetic-private-value")
	// Excluded objects are neither opened nor traversed, including blocking/nonfiles.
	if e := syscall.Mkfifo(filepath.Join(source, "pipe"), 0600); e != nil {
		t.Fatal(e)
	}
	if e := os.Symlink("/unavailable", filepath.Join(source, "excluded")); e != nil {
		t.Fatal(e)
	}
	moved := source + "-moved"
	if e := os.Rename(source, moved); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { os.RemoveAll(moved) })
	if e := os.Mkdir(source, 0700); e != nil {
		t.Fatal(e)
	}
	put(t, filepath.Join(source, "substituted"), "not selected")
	view, e := Project(held, destination, []string{"src/main"}, small)
	if e != nil {
		t.Fatal(e)
	}
	defer view.Close()
	bytes, e := os.ReadFile(filepath.Join(destination, "src", "main"))
	if e != nil || string(bytes) != "approved" {
		t.Fatalf("copy %q %v", bytes, e)
	}
	entries := view.Entries()
	if len(entries) != 3 {
		t.Fatalf("unexpected projection: %v", entries)
	}
	for _, name := range []string{"settings.json", "pipe", "excluded", "substituted"} {
		if _, e := os.Lstat(filepath.Join(destination, name)); !os.IsNotExist(e) {
			t.Fatalf("excluded name: %s %v", name, e)
		}
	}
	put(t, filepath.Join(destination, "src", "main"), "edited")
	bytes, e = os.ReadFile(filepath.Join(moved, "src", "main"))
	if e != nil || string(bytes) != "approved" {
		t.Fatal("projection aliases source")
	}
	renamed := destination + "-held"
	if e := os.Rename(destination, renamed); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { os.RemoveAll(renamed) })
	directory, e := view.Directory()
	if e != nil {
		t.Fatal(e)
	}
	defer directory.Close()
	info, e := directory.Stat()
	if e != nil {
		t.Fatal(e)
	}
	actual, e := os.Stat(renamed)
	if e != nil || !os.SameFile(info, actual) {
		t.Fatal("directory identity lost")
	}
}

func TestProjectionRefusesSelectedAliasesBeforeAnyWrite(t *testing.T) {
	for _, kind := range []string{"symlink", "ancestor", "hardlink", "fifo", "directory", "missing"} {
		t.Run(kind, func(t *testing.T) {
			source, held := selectedRoot(t)
			destination := private(t)
			put(t, filepath.Join(source, "a-good"), "approved")
			put(t, filepath.Join(source, "private"), "synthetic-private-value")
			name := "bad"
			switch kind {
			case "symlink":
				if e := os.Symlink("private", filepath.Join(source, name)); e != nil {
					t.Fatal(e)
				}
			case "ancestor":
				if e := os.Symlink(".", filepath.Join(source, name)); e != nil {
					t.Fatal(e)
				}
				name = "bad/private"
			case "hardlink":
				if e := os.Link(filepath.Join(source, "private"), filepath.Join(source, name)); e != nil {
					t.Fatal(e)
				}
			case "fifo":
				if e := syscall.Mkfifo(filepath.Join(source, name), 0600); e != nil {
					t.Fatal(e)
				}
			case "directory":
				if e := os.Mkdir(filepath.Join(source, name), 0700); e != nil {
					t.Fatal(e)
				}
			}
			view, e := Project(held, destination, []string{"a-good", name}, small)
			if view != nil {
				view.Close()
				t.Fatal("unsafe projection returned")
			}
			if e == nil {
				t.Fatal("unsafe entry accepted")
			}
			entries, e := os.ReadDir(destination)
			if e != nil || len(entries) != 0 {
				t.Fatal("preflight wrote content")
			}
		})
	}
}

func TestProjectionRequiresCanonicalBoundedSelection(t *testing.T) {
	source, held := selectedRoot(t)
	put(t, filepath.Join(source, "file"), "1234")
	for _, files := range [][]string{{"../file"}, {"/file"}, {"./file"}, {"x/../file"}, {"file/"}, {"file", "file"}, {""}, {"a//b"}, {"x\x00y"}, {string([]byte{255})}} {
		view, e := Project(held, private(t), files, small)
		if view != nil {
			view.Close()
		}
		if e == nil {
			t.Fatalf("accepted invalid selection %q", files)
		}
	}
	for _, limit := range []Limits{{Entries: 1, Bytes: 8, Depth: 2}, {Entries: 8, Bytes: 3, Depth: 2}, {Entries: 8, Bytes: 8, Depth: 0}} {
		view, e := Project(held, private(t), []string{"file"}, limit)
		if view != nil {
			view.Close()
		}
		if !errors.Is(e, ErrWorkspaceLimit) {
			t.Fatalf("budget not enforced: %v", e)
		}
	}
	view, e := Project(held, private(t), []string{}, small)
	if e != nil {
		t.Fatal(e)
	}
	defer view.Close()
	if len(view.Entries()) != 1 {
		t.Fatal("empty selection copied content")
	}
}

func TestProjectionSetsPrivateDirectoryModesDespiteUmask(t *testing.T) {
	source, held := selectedRoot(t)
	destination := private(t)
	if e := os.MkdirAll(filepath.Join(source, "a", "b"), 0700); e != nil {
		t.Fatal(e)
	}
	put(t, filepath.Join(source, "a", "b", "file"), "approved")
	previous := syscall.Umask(0777)
	defer syscall.Umask(previous)
	view, e := Project(held, destination, []string{"a/b/file"}, small)
	if e != nil {
		t.Fatal(e)
	}
	defer view.Close()
	for _, name := range []string{"a", "a/b"} {
		info, e := os.Stat(filepath.Join(destination, name))
		if e != nil || info.Mode().Perm() != 0700 {
			t.Fatalf("private directory mode: %s %v", name, e)
		}
	}
}

func TestProjectionRefusesDestinationUnderSource(t *testing.T) {
	source, held := selectedRoot(t)
	put(t, filepath.Join(source, "allowed"), "approved")
	destination := filepath.Join(source, "nested")
	if e := os.Mkdir(destination, 0700); e != nil {
		t.Fatal(e)
	}
	view, e := Project(held, destination, []string{"allowed"}, small)
	if view != nil {
		view.Close()
	}
	if !errors.Is(e, ErrWorkspaceUnsafe) {
		t.Fatalf("nested destination accepted: %v", e)
	}
	entries, e := os.ReadDir(destination)
	if e != nil || len(entries) != 0 {
		t.Fatal("nested destination modified source")
	}
}

func TestProjectionDoesNotOpenExcludedContents(t *testing.T) {
	source, held := selectedRoot(t)
	destination := private(t)
	put(t, filepath.Join(source, "allowed"), "approved")
	excluded := filepath.Join(source, "excluded")
	put(t, excluded, "synthetic-private-value")
	watch, e := syscall.InotifyInit1(syscall.IN_NONBLOCK | syscall.IN_CLOEXEC)
	if e != nil {
		t.Fatal(e)
	}
	defer syscall.Close(watch)
	if _, e := syscall.InotifyAddWatch(watch, excluded, syscall.IN_OPEN); e != nil {
		t.Fatal(e)
	}
	view, e := Project(held, destination, []string{"allowed"}, small)
	if e != nil {
		t.Fatal(e)
	}
	defer view.Close()
	buffer := make([]byte, 4096)
	if n, e := syscall.Read(watch, buffer); n > 0 || e != syscall.EAGAIN {
		t.Fatalf("excluded file opened: %d %v", n, e)
	}
	f, e := os.Open(excluded)
	if e != nil {
		t.Fatal(e)
	}
	f.Close()
	if n, e := syscall.Read(watch, buffer); n <= 0 || e != nil {
		t.Fatalf("inotify oracle did not observe its control: %d %v", n, e)
	}
}

func TestProjectionOwnsItsRootDescriptor(t *testing.T) {
	source, original := selectedRoot(t)
	put(t, filepath.Join(source, "selected"), "approved")
	held, e := duplicateProjectionRoot(original)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	before, e := original.Stat()
	if e != nil {
		t.Fatal(e)
	}
	original.Close()
	replacement, e := os.Open(private(t))
	if e != nil {
		t.Fatal(e)
	}
	defer replacement.Close()
	after, e := held.Stat()
	if e != nil || !os.SameFile(before, after) {
		t.Fatalf("root borrowed past close: %v", e)
	}
	view, e := Project(held, private(t), []string{"selected"}, small)
	if e != nil {
		t.Fatal(e)
	}
	view.Close()
}

func TestProjectionRejectsContentsBeyondDeclaredSize(t *testing.T) {
	// Read only this disposable test process's name, never its environment or
	// other processes. Proc exposes a regular file with size zero and bytes.
	held, e := os.Open("/proc/self")
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	info, e := os.Stat("/proc/self/comm")
	if e != nil || !info.Mode().IsRegular() || info.Size() != 0 {
		t.Fatal("fixture is not a zero-size regular proc file")
	}
	bytes, e := os.ReadFile("/proc/self/comm")
	if e != nil || len(bytes) == 0 {
		t.Fatal("fixture has no contents beyond stated size")
	}
	view, e := Project(held, private(t), []string{"comm"}, small)
	if view != nil {
		view.Close()
	}
	if !errors.Is(e, ErrWorkspaceChanged) {
		t.Fatalf("content beyond declared size accepted: %v", e)
	}
}

func TestProjectionRejectsSameDeviceBindMount(t *testing.T) {
	source, destination, outside := private(t), private(t), private(t)
	put(t, filepath.Join(outside, "file"), "outside mounted canary")
	bound := filepath.Join(source, "bound")
	if e := os.Mkdir(bound, 0700); e != nil {
		t.Fatal(e)
	}
	exe, e := os.Executable()
	if e != nil {
		t.Fatal(e)
	}
	cmd := exec.Command("bwrap", "--ro-bind", "/", "/", "--bind", destination, destination, "--ro-bind", outside, bound, "--unshare-net", "--die-with-parent", "--clearenv", "--setenv", "SEPIA_PROJECTION_SOURCE", source, "--setenv", "SEPIA_PROJECTION_DEST", destination, "--", exe, "-test.run=^TestProjectionMountHelper$")
	if out, e := cmd.CombinedOutput(); e != nil {
		t.Fatalf("projection mount regression: %v %s", e, out)
	}
}
func TestProjectionMountHelper(t *testing.T) {
	source := os.Getenv("SEPIA_PROJECTION_SOURCE")
	if source == "" {
		return
	}
	destination := os.Getenv("SEPIA_PROJECTION_DEST")
	held, e := os.Open(source)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	root, e := held.Stat()
	if e != nil {
		t.Fatal(e)
	}
	bound, e := os.Stat(filepath.Join(source, "bound"))
	if e != nil {
		t.Fatal(e)
	}
	if root.Sys().(*syscall.Stat_t).Dev != bound.Sys().(*syscall.Stat_t).Dev {
		t.Fatal("fixture did not bind same device")
	}
	view, e := Project(held, destination, []string{"bound/file"}, small)
	if view != nil {
		view.Close()
	}
	if !errors.Is(e, syscall.EXDEV) {
		t.Fatalf("mounted canary accepted: %v", e)
	}
	entries, e := os.ReadDir(destination)
	if e != nil || len(entries) != 0 {
		t.Fatal("mount refusal wrote content")
	}
}
func TestProjectionRequiresPrivateEmptyDestination(t *testing.T) {
	source, held := selectedRoot(t)
	put(t, filepath.Join(source, "file"), "")
	for _, kind := range []string{"same", "public", "populated"} {
		t.Run(kind, func(t *testing.T) {
			dest := private(t)
			switch kind {
			case "same":
				dest = source
			case "public":
				if e := os.Chmod(dest, 0755); e != nil {
					t.Fatal(e)
				}
			case "populated":
				put(t, filepath.Join(dest, "existing"), "keep")
			}
			view, e := Project(held, dest, []string{"file"}, small)
			if view != nil {
				view.Close()
			}
			if !errors.Is(e, ErrWorkspaceUnsafe) {
				t.Fatalf("unsafe destination accepted: %v", e)
			}
		})
	}
	view, e := Project(held, private(t), []string{"file"}, small)
	if e != nil {
		t.Fatal(e)
	}
	defer view.Close()
	if view.Entries()["file"].Size != 0 {
		t.Fatal("empty regular file changed")
	}
}
