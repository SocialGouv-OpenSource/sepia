//go:build linux

package sandbox

import (
	"crypto/sha256"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
)

var small = Limits{Entries: 100, Bytes: 1 << 20, Depth: 16}

func TestWorkspaceRefusesDestinationMountedThroughLateralAliasBeforeWriting(t *testing.T) {
	source, outside := private(t), private(t)
	inside := filepath.Join(source, "mid", "out")
	alias := filepath.Join(outside, "alias")
	if err := os.MkdirAll(inside, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(alias, 0o700); err != nil {
		t.Fatal(err)
	}
	binary, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("bwrap", "--ro-bind", "/", "/", "--bind", source, source, "--bind", filepath.Join(source, "mid"), alias, "--unshare-net", "--die-with-parent", "--clearenv", "--setenv", "SEPIA_WORKSPACE_ALIAS_SOURCE", source, "--setenv", "SEPIA_WORKSPACE_ALIAS_DEST", filepath.Join(alias, "out"), "--", binary, "-test.run=^TestWorkspaceAliasHelper$")
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("destination alias regression: %v\n%s", err, output)
	}
}

func TestWorkspaceAliasHelper(t *testing.T) {
	source := os.Getenv("SEPIA_WORKSPACE_ALIAS_SOURCE")
	if source == "" {
		return
	}
	destination := os.Getenv("SEPIA_WORKSPACE_ALIAS_DEST")
	inside := filepath.Join(source, "mid", "out")
	original, err := os.Stat(inside)
	if err != nil {
		t.Fatal(err)
	}
	alias, err := os.Stat(destination)
	if err != nil || !os.SameFile(original, alias) {
		t.Fatalf("fixture is not a lateral alias: %v", err)
	}
	view, captureErr := Capture(source, destination, small)
	if view != nil {
		view.Close()
	}
	// Observe the protected source first, even if capture failed with another code.
	entries, err := os.ReadDir(inside)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("capture wrote into the source through a mounted destination alias; result: %v", captureErr)
	}
	if !errors.Is(captureErr, ErrWorkspaceUnsafe) {
		t.Fatalf("destination alias was accepted or refused too late: %v", captureErr)
	}
}

func TestWorkspaceAcceptsSearchOnlyDestinationAncestors(t *testing.T) {
	root := private(t)
	binary, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	// The helper has no DAC override capability over the outer filesystem, even if
	// the test caller was root. Only this fixture root is writable in the helper.
	cmd := exec.Command("bwrap", "--unshare-user", "--ro-bind", "/", "/", "--bind", root, root, "--unshare-net", "--die-with-parent", "--clearenv", "--setenv", "SEPIA_WORKSPACE_SEARCH_ONLY_ROOT", root, "--", binary, "-test.run=^TestWorkspaceSearchOnlyHelper$")
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("search-only ancestor regression: %v\n%s", err, output)
	}
}

func TestWorkspaceSearchOnlyHelper(t *testing.T) {
	root := os.Getenv("SEPIA_WORKSPACE_SEARCH_ONLY_ROOT")
	if root == "" {
		return
	}
	source := filepath.Join(root, "source")
	ancestor := filepath.Join(root, "search-only")
	destination := filepath.Join(ancestor, "vault", "out")
	if err := os.Mkdir(source, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(destination, 0o700); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(source, "file"), "original")
	if err := os.Chmod(ancestor, 0o100); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(ancestor, 0o700)
	control, err := os.Open(ancestor)
	if control != nil {
		control.Close()
	}
	if !errors.Is(err, os.ErrPermission) {
		t.Fatalf("fixture did not enforce search-only access: %v", err)
	}
	view, err := Capture(source, destination, small)
	if err != nil {
		t.Fatalf("search-only ancestor refused: %v", err)
	}
	defer view.Close()
	text, err := os.ReadFile(filepath.Join(destination, "file"))
	if err != nil || string(text) != "original" {
		t.Fatalf("copy incomplete: %q %v", text, err)
	}
}

func TestWorkspaceRefusesDestinationWithinSourceBeforeWriting(t *testing.T) {
	source := private(t)
	put(t, filepath.Join(source, "file"), "original")
	destination := filepath.Join(source, "private")
	if err := os.Mkdir(destination, 0o700); err != nil {
		t.Fatal(err)
	}
	view, err := Capture(source, destination, small)
	if view != nil || !errors.Is(err, ErrWorkspaceUnsafe) {
		t.Fatalf("nested destination accepted or rejected too late: %v", err)
	}
	entries, err := os.ReadDir(destination)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatal("source was changed before refusal")
	}
}

func TestWorkspaceRejectsSameDeviceBindMount(t *testing.T) {
	source, destination, outside := private(t), private(t), private(t)
	put(t, filepath.Join(outside, "file"), "outside mounted canary")
	bound := filepath.Join(source, "bound")
	if err := os.Mkdir(bound, 0o700); err != nil {
		t.Fatal(err)
	}
	binary, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("bwrap", "--ro-bind", "/", "/", "--bind", destination, destination, "--ro-bind", outside, bound, "--unshare-net", "--die-with-parent", "--clearenv", "--setenv", "SEPIA_WORKSPACE_MOUNT_SOURCE", source, "--setenv", "SEPIA_WORKSPACE_MOUNT_DEST", destination, "--", binary, "-test.run=^TestWorkspaceMountHelper$")
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("mount regression: %v\n%s", err, output)
	}
}

func TestWorkspaceMountHelper(t *testing.T) {
	source := os.Getenv("SEPIA_WORKSPACE_MOUNT_SOURCE")
	if source == "" {
		return
	}
	destination := os.Getenv("SEPIA_WORKSPACE_MOUNT_DEST")
	root, _ := os.Stat(source)
	bound, _ := os.Stat(filepath.Join(source, "bound"))
	if root.Sys().(*syscall.Stat_t).Dev != bound.Sys().(*syscall.Stat_t).Dev {
		t.Fatal("fixture did not bind the same device")
	}
	view, err := Capture(source, destination, small)
	if view != nil {
		view.Close()
	}
	if !errors.Is(err, ErrWorkspaceUnsafe) {
		t.Fatalf("mounted canary was accepted: %v", err)
	}
	if _, err := os.Stat(filepath.Join(destination, "bound", "file")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("canary was copied: %v", err)
	}
}

func private(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.Chmod(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	return dir
}
func put(t *testing.T, name, text string) {
	t.Helper()
	if err := os.WriteFile(name, []byte(text), 0o640); err != nil {
		t.Fatal(err)
	}
}

func TestWorkspaceCopiesIndependentFilesAndEvidence(t *testing.T) {
	source, destination := private(t), private(t)
	if err := os.Mkdir(filepath.Join(source, "dir"), 0o750); err != nil {
		t.Fatal(err)
	}
	name := filepath.Join("dir", "space\nand-\xff.txt")
	put(t, filepath.Join(source, name), "original")
	view, err := Capture(source, destination, small)
	if err != nil {
		t.Fatal(err)
	}
	defer view.Close()
	entry := view.Entries()[name]
	if entry.Size != 8 || entry.Digest != sha256.Sum256([]byte("original")) || entry.Mode.Perm() != 0o640 {
		t.Fatalf("bad evidence: %+v", entry)
	}
	delete(view.Entries(), name)
	if len(view.Entries()) != 3 {
		t.Fatal("baseline was mutable")
	}
	old, _ := os.Stat(filepath.Join(source, name))
	copied, _ := os.Stat(filepath.Join(destination, name))
	if os.SameFile(old, copied) {
		t.Fatal("private view shares the host inode")
	}
	put(t, filepath.Join(destination, name), "edited")
	text, err := os.ReadFile(filepath.Join(source, name))
	if err != nil || string(text) != "original" {
		t.Fatalf("host changed: %q %v", text, err)
	}
}

func TestWorkspaceRejectsHostAliasesWithoutReadingThem(t *testing.T) {
	for _, kind := range []string{"symlink", "hardlink", "fifo", "directory-link", "setuid"} {
		t.Run(kind, func(t *testing.T) {
			source, destination, outside := private(t), private(t), private(t)
			secret := filepath.Join(outside, "canary")
			put(t, secret, "outside canary")
			name := filepath.Join(source, "entry")
			var err error
			switch kind {
			case "symlink":
				err = os.Symlink(secret, name)
			case "hardlink":
				err = os.Link(secret, name)
			case "directory-link":
				err = os.Symlink(outside, name)
			case "fifo":
				err = syscall.Mkfifo(name, 0o600)
			case "setuid":
				put(t, name, "private executable")
				err = os.Chmod(name, 0o700|os.ModeSetuid)
			}
			if err != nil {
				t.Fatal(err)
			}
			view, err := Capture(source, destination, small)
			if view != nil || !errors.Is(err, ErrWorkspaceUnsafe) {
				t.Fatalf("unsafe entry accepted: %v", err)
			}
			if _, err := os.Stat(filepath.Join(destination, "entry")); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("unsafe entry copied: %v", err)
			}
			text, _ := os.ReadFile(secret)
			if string(text) != "outside canary" {
				t.Fatal("canary changed")
			}
		})
	}
}

func TestWorkspaceBudgetsAndDestinationPreconditions(t *testing.T) {
	for _, limits := range []Limits{{}, {Entries: 100, Bytes: 3, Depth: 10}, {Entries: 1, Bytes: 100, Depth: 10}, {Entries: 100, Bytes: 100, Depth: 1}, {Entries: 100, Bytes: 1 << 62, Depth: 10}} {
		source, destination := private(t), private(t)
		if err := os.MkdirAll(filepath.Join(source, "a", "b"), 0o700); err != nil {
			t.Fatal(err)
		}
		put(t, filepath.Join(source, "a", "b", "file"), "bounded content")
		view, err := Capture(source, destination, limits)
		if view != nil || !errors.Is(err, ErrWorkspaceLimit) {
			t.Fatalf("budget accepted: %+v %v", limits, err)
		}
	}
	source, destination := private(t), private(t)
	put(t, filepath.Join(destination, "existing"), "keep")
	if view, err := Capture(source, destination, small); view != nil || !errors.Is(err, ErrWorkspaceUnsafe) {
		t.Fatalf("nonempty destination: %v", err)
	}
	if view, err := Capture(source, source, small); view != nil || !errors.Is(err, ErrWorkspaceUnsafe) {
		t.Fatalf("same root: %v", err)
	}
	if err := os.Remove(filepath.Join(destination, "existing")); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(destination, 0o755); err != nil {
		t.Fatal(err)
	}
	if view, err := Capture(source, destination, small); view != nil || !errors.Is(err, ErrWorkspaceUnsafe) {
		t.Fatalf("public destination: %v", err)
	}
}

func TestWorkspaceAncestorSwapCannotCaptureOutsideCanary(t *testing.T) {
	source, outside := private(t), private(t)
	put(t, filepath.Join(outside, "file"), "forbidden-canary")
	inside := filepath.Join(source, "dir")
	parked := filepath.Join(source, "parked")
	if err := os.Mkdir(inside, 0o700); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(inside, "file"), "allowed")
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stop:
				return
			default:
			}
			if os.Rename(inside, parked) == nil {
				_ = os.Symlink(outside, inside)
				_ = os.Remove(inside)
				_ = os.Rename(parked, inside)
			}
		}
	}()
	defer func() { close(stop); wg.Wait() }()
	for i := 0; i < 80; i++ {
		destination := private(t)
		view, _ := Capture(source, destination, small)
		if view != nil {
			view.Close()
		}
		err := filepath.WalkDir(destination, func(name string, entry os.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() {
				return nil
			}
			text, err := os.ReadFile(name)
			if err != nil {
				return err
			}
			if strings.Contains(string(text), "forbidden-canary") {
				t.Fatal("ancestor swap escaped the source root")
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}

func TestWorkspaceReadOnlySourceKeepsEvidenceButAllowsPrivateEdits(t *testing.T) {
	for _, project := range []bool{false, true} {
		source, destination := private(t), private(t)
		name := filepath.Join(source, "readonly")
		put(t, name, "original")
		if e := os.Chmod(name, 0444); e != nil {
			t.Fatal(e)
		}
		var view *View
		var err error
		if project {
			root, e := os.Open(source)
			if e != nil {
				t.Fatal(e)
			}
			view, err = Project(root, destination, []string{"readonly"}, small)
			root.Close()
		} else {
			view, err = Capture(source, destination, small)
		}
		if err != nil {
			t.Fatal(err)
		}
		if view.Entries()["readonly"].Mode.Perm() != 0444 {
			t.Fatal("source evidence lost")
		}
		view.Close()
		if e := os.WriteFile(filepath.Join(destination, "readonly"), []byte("edited"), 0600); e != nil {
			t.Fatal(e)
		}
		text, e := os.ReadFile(name)
		if e != nil || string(text) != "original" {
			t.Fatal("source changed", e)
		}
		info, e := os.Stat(name)
		if e != nil || info.Mode().Perm() != 0444 {
			t.Fatal("source mode changed", e)
		}
	}
}
