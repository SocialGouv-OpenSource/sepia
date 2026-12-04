//go:build linux

package sessiond

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

const sessionA = "session_a_0000001"
const sessionB = "session_b_0000002"

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func vault(t *testing.T) string {
	t.Helper()
	p := t.TempDir()
	if err := os.Chmod(p, 0700); err != nil {
		t.Fatal(err)
	}
	return p
}
func dataPath(t *testing.T, l *TranscriptLease) string {
	t.Helper()
	f, err := l.Data()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { f.Close() })
	return fmt.Sprintf("/proc/self/fd/%d", f.Fd())
}
func TestTranscriptResumeUsesOnlyItsPrivateDirectory(t *testing.T) {
	root := vault(t)
	first, err := OpenTranscript(root, sessionA)
	if err != nil {
		t.Fatal(err)
	}
	data := dataPath(t, first)
	if err := os.WriteFile(filepath.Join(data, "current.jsonl"), []byte("synthetic transcript"), 0600); err != nil {
		t.Fatal(err)
	}
	names, err := os.ReadDir(data)
	if err != nil || len(names) != 1 || names[0].Name() != "current.jsonl" {
		t.Fatalf("worker view: %v %v", names, err)
	}
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := first.Data(); !errors.Is(err, ErrClosed) {
		t.Fatalf("closed lease: %v", err)
	}
	resumed, err := OpenTranscript(root, sessionA)
	if err != nil {
		t.Fatal(err)
	}
	defer resumed.Close()
	bytes, err := os.ReadFile(filepath.Join(dataPath(t, resumed), "current.jsonl"))
	if err != nil || string(bytes) != "synthetic transcript" {
		t.Fatalf("resume: %q %v", bytes, err)
	}
	other, err := OpenTranscript(root, sessionB)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	if _, err := os.Stat(filepath.Join(dataPath(t, other), "current.jsonl")); !os.IsNotExist(err) {
		t.Fatal("another session was exposed")
	}
}
func TestTranscriptOwnershipIsExclusiveUntilClose(t *testing.T) {
	root := vault(t)
	first, err := OpenTranscript(root, sessionA)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	start := time.Now()
	second, err := OpenTranscript(root, sessionA)
	if second != nil || !errors.Is(err, ErrBusy) || time.Since(start) > time.Second {
		t.Fatalf("second owner: %v %v", second, err)
	}
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	next, err := OpenTranscript(root, sessionA)
	if err != nil {
		t.Fatal(err)
	}
	next.Close()
}
func TestTranscriptRejectsInvalidIdentitiesAndExposedVaults(t *testing.T) {
	root := vault(t)
	for _, id := range []string{"", "..", "../outside", "short", strings.Repeat("a", 65), "a/b_0000000000000"} {
		if l, err := OpenTranscript(root, id); l != nil || !errors.Is(err, ErrUnsafe) {
			t.Fatalf("accepted id %q", id)
		}
	}
	if err := os.Chmod(root, 0755); err != nil {
		t.Fatal(err)
	}
	if l, err := OpenTranscript(root, sessionA); l != nil || !errors.Is(err, ErrUnsafe) {
		t.Fatal("exposed vault accepted")
	}
}
func TestTranscriptRejectsLinksAndSpecialLockFiles(t *testing.T) {
	for _, kind := range []string{"session-link", "control-link", "data-link", "lock-link", "lock-hardlink", "lock-fifo", "data-exposed"} {
		t.Run(kind, func(t *testing.T) {
			root := vault(t)
			outside := vault(t)
			session := filepath.Join(root, sessionA)
			if kind == "session-link" {
				if err := os.Symlink(outside, session); err != nil {
					t.Fatal(err)
				}
			} else {
				if err := os.Mkdir(session, 0700); err != nil {
					t.Fatal(err)
				}
				for _, dir := range []string{"control", "data"} {
					if kind == dir+"-link" {
						must(t, os.Symlink(outside, filepath.Join(session, dir)))
					} else {
						must(t, os.Mkdir(filepath.Join(session, dir), 0700))
					}
				}
				lock := filepath.Join(session, "control", "owner.lock")
				switch kind {
				case "lock-link":
					must(t, os.WriteFile(filepath.Join(outside, "file"), []byte("canary"), 0600))
					must(t, os.Symlink(filepath.Join(outside, "file"), lock))
				case "lock-hardlink":
					must(t, os.WriteFile(filepath.Join(outside, "file"), []byte("canary"), 0600))
					must(t, os.Link(filepath.Join(outside, "file"), lock))
				case "lock-fifo":
					if err := syscall.Mkfifo(lock, 0600); err != nil {
						t.Fatal(err)
					}
				case "data-exposed":
					must(t, os.Chmod(filepath.Join(session, "data"), 0755))
				}
			}
			if l, err := OpenTranscript(root, sessionA); l != nil || !errors.Is(err, ErrUnsafe) {
				t.Fatalf("accepted %s: %v", kind, err)
			}
		})
	}
}
func TestTranscriptDataDescriptorSurvivesVaultRename(t *testing.T) {
	parent := vault(t)
	root := filepath.Join(parent, "vault")
	must(t, os.Mkdir(root, 0700))
	l, err := OpenTranscript(root, sessionA)
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	if err := os.Rename(root, filepath.Join(parent, "moved")); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dataPath(t, l), "proof"), []byte("held inode"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, sessionA, "data", "proof")); !os.IsNotExist(err) {
		t.Fatal("followed replacement vault")
	}
}

func TestTranscriptLockHeldAcrossProcesses(t *testing.T) {
	if root := os.Getenv("SEPIA_LEASE_TEST_VAULT"); root != "" {
		l, err := OpenTranscript(root, sessionA)
		if l != nil || !errors.Is(err, ErrBusy) {
			t.Fatalf("cross-process lock missing: %v", err)
		}
		return
	}
	root := vault(t)
	l, err := OpenTranscript(root, sessionA)
	must(t, err)
	defer l.Close()
	binary, err := os.Executable()
	must(t, err)
	command := exec.Command(binary, "-test.run=^TestTranscriptLockHeldAcrossProcesses$")
	command.Env = append(os.Environ(), "SEPIA_LEASE_TEST_VAULT="+root)
	output, err := command.CombinedOutput()
	if err != nil {
		t.Fatalf("child: %v %s", err, output)
	}
}
func TestTranscriptDataCopiesDoNotReleaseOwnership(t *testing.T) {
	root := vault(t)
	l, err := OpenTranscript(root, sessionA)
	must(t, err)
	defer l.Close()
	a, err := l.Data()
	must(t, err)
	b, err := l.Data()
	must(t, err)
	must(t, a.Close())
	must(t, b.Close())
	if second, err := OpenTranscript(root, sessionA); second != nil || !errors.Is(err, ErrBusy) {
		t.Fatal("data descriptor released controller lock")
	}
	must(t, l.Close())
	must(t, l.Close())
}
func TestTranscriptRefusesExposedControlAndLock(t *testing.T) {
	for _, relative := range []string{"", "control", "control/owner.lock"} {
		t.Run(relative, func(t *testing.T) {
			root := vault(t)
			l, err := OpenTranscript(root, sessionA)
			must(t, err)
			must(t, l.Close())
			target := filepath.Join(root, sessionA, relative)
			mode := os.FileMode(0755)
			if strings.HasSuffix(relative, "lock") {
				mode = 0644
			}
			must(t, os.Chmod(target, mode))
			if l, err := OpenTranscript(root, sessionA); l != nil || !errors.Is(err, ErrUnsafe) {
				t.Fatal("unsafe existing entry accepted")
			}
		})
	}
}
func TestTranscriptIdentityBoundaries(t *testing.T) {
	for _, id := range []string{strings.Repeat("a", 16), strings.Repeat("Z", 64), "aB_0123456789-xyz"} {
		l, err := OpenTranscript(vault(t), id)
		must(t, err)
		must(t, l.Close())
	}
	for _, id := range []string{strings.Repeat("a", 15), strings.Repeat("Z", 65), "a.012345678901234", "é012345678901234"} {
		if l, err := OpenTranscript(vault(t), id); l != nil || !errors.Is(err, ErrUnsafe) {
			t.Fatalf("accepted %q", id)
		}
	}
	if l, err := OpenTranscript(".", sessionA); l != nil || !errors.Is(err, ErrUnsafe) {
		t.Fatal("relative vault accepted")
	}
	root := vault(t)
	link := filepath.Join(vault(t), "link")
	must(t, os.Symlink(root, link))
	if l, err := OpenTranscript(link+"/", sessionA); l != nil || !errors.Is(err, ErrUnsafe) {
		t.Fatal("linked vault with trailing slash accepted")
	}
	if l, err := OpenTranscript(link, sessionA); l != nil || !errors.Is(err, ErrUnsafe) {
		t.Fatal("linked vault accepted")
	}
}

func TestTranscriptFailedOpenReleasesLock(t *testing.T) {
	root := vault(t)
	session := filepath.Join(root, sessionA)
	must(t, os.Mkdir(session, 0700))
	must(t, os.Mkdir(filepath.Join(session, "data"), 0755))
	if l, err := OpenTranscript(root, sessionA); l != nil || !errors.Is(err, ErrUnsafe) {
		t.Fatal("accepted exposed data")
	}
	must(t, os.Chmod(filepath.Join(session, "data"), 0700))
	l, err := OpenTranscript(root, sessionA)
	must(t, err)
	must(t, l.Close())
}

// Only the controller helper dies here: this does not prove that a worker dies with it.
func TestTranscriptControllerDeathReleasesCooperativeLock(t *testing.T) {
	if root := os.Getenv("SEPIA_LEASE_DEATH_VAULT"); root != "" {
		l, err := OpenTranscript(root, sessionA)
		must(t, err)
		defer l.Close()
		fmt.Fprintln(os.Stdout, "owned")
		var one [1]byte
		os.Stdin.Read(one[:])
		return
	}
	root := vault(t)
	binary, err := os.Executable()
	must(t, err)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, binary, "-test.run=^TestTranscriptControllerDeathReleasesCooperativeLock$")
	command.Env = append(os.Environ(), "SEPIA_LEASE_DEATH_VAULT="+root)
	stdin, err := command.StdinPipe()
	must(t, err)
	defer stdin.Close()
	stdout, err := command.StdoutPipe()
	must(t, err)
	must(t, command.Start())
	defer func() { command.Process.Kill(); command.Wait() }()
	line, err := bufio.NewReader(stdout).ReadString('\n')
	must(t, err)
	if line != "owned\n" {
		t.Fatalf("helper was not ready: %q", line)
	}
	if l, err := OpenTranscript(root, sessionA); l != nil || !errors.Is(err, ErrBusy) {
		t.Fatal("live owner was not held")
	}
	must(t, command.Process.Kill())
	if err := command.Wait(); err == nil {
		t.Fatal("helper was not killed")
	}
	next, err := OpenTranscript(root, sessionA)
	must(t, err)
	must(t, next.Close())
}

// Change the process-global umask only in a dedicated helper process.
func TestTranscriptCreationIgnoresRestrictiveUmask(t *testing.T) {
	if os.Getenv("SEPIA_LEASE_UMASK_HELPER") == "1" {
		root := vault(t)
		old := syscall.Umask(0777)
		defer syscall.Umask(old)
		l, err := OpenTranscript(root, sessionA)
		must(t, err)
		must(t, l.Close())
		syscall.Umask(old)
		next, err := OpenTranscript(root, sessionA)
		must(t, err)
		must(t, next.Close())
		return
	}
	binary, err := os.Executable()
	must(t, err)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, binary, "-test.run=^TestTranscriptCreationIgnoresRestrictiveUmask$")
	command.Env = append(os.Environ(), "SEPIA_LEASE_UMASK_HELPER=1")
	output, err := command.CombinedOutput()
	if err != nil {
		t.Fatalf("helper: %v %s", err, output)
	}
}
