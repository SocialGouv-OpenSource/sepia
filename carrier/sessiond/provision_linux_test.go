//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sepia/carrier/sandbox"
	"sepia/carrier/transcriptstore"
	"syscall"
	"testing"
	"time"
)

func provisionLimits() ProvisionLimits {
	return ProvisionLimits{Slots: 2, Bytes: 1 << 20, Entries: 1000, Transcript: transcriptstore.Limits{Bytes: 64, FileBytes: 32, Files: 2}, Workspace: sandbox.Limits{Bytes: 4096, Entries: 8, Depth: 4}}
}
func TestProvisionReservationsSurviveCloseAndReopen(t *testing.T) {
	for _, dimension := range []string{"slots", "bytes", "entries"} {
		t.Run(dimension, func(t *testing.T) {
			p := provisionLimits()
			switch dimension {
			case "bytes":
				p.Slots = 3
				p.Bytes = 2 * p.peakBytes()
			case "entries":
				p.Slots = 3
				p.Entries = 2 * p.peakEntries()
			}
			name := vault(t)
			v, err := OpenVault(name, p)
			must(t, err)
			a, err := v.Acquire(sessionA)
			must(t, err)
			other, err := OpenVault(name, p)
			must(t, err)
			if l, err := other.Acquire(sessionA); l != nil || !errors.Is(err, ErrBusy) {
				t.Fatalf("duplicate: %v", err)
			}
			b, err := other.Acquire(sessionB)
			must(t, err)
			must(t, b.Close())
			must(t, other.Close())
			must(t, a.Close())
			must(t, v.Close())
			v, err = OpenVault(name, p)
			must(t, err)
			defer v.Close()
			if l, err := v.Acquire("session_c_0000003"); l != nil || !errors.Is(err, ErrCapacity) {
				t.Fatalf("capacity %v", err)
			}
			a, err = v.Acquire(sessionA)
			must(t, err)
			must(t, a.Close())
			entries, err := os.ReadDir(filepath.Join(name, "slots"))
			must(t, err)
			if len(entries) != 2 {
				t.Fatal("over-capacity side effect")
			}
		})
	}
}
func TestProvisionRefusesUnsafePolicyAndInventory(t *testing.T) {
	for _, scenario := range []string{"changed-policy", "partial-policy", "unknown-root", "unknown-slot", "linked-slot", "shared-slot", "too-many-slots", "replaced-root", "policy-link", "policy-hardlink", "policy-mode", "policy-large", "orphan-slots", "over-byte-inventory", "over-entry-inventory"} {
		t.Run(scenario, func(t *testing.T) {
			name := vault(t)
			p := provisionLimits()
			if scenario == "over-byte-inventory" {
				p.Slots = 3
				p.Bytes = 2 * p.peakBytes()
			}
			if scenario == "over-entry-inventory" {
				p.Slots = 3
				p.Entries = 2 * p.peakEntries()
			}
			v, err := OpenVault(name, p)
			must(t, err)
			defer v.Close()
			policy := filepath.Join(name, "policy.json")
			slots := filepath.Join(name, "slots")
			switch scenario {
			case "changed-policy":
				p.Transcript.Bytes++
			case "partial-policy":
				must(t, os.WriteFile(policy, []byte("{"), 0600))
			case "unknown-root":
				must(t, os.Rename(slots, filepath.Join(name, "other")))
			case "unknown-slot":
				must(t, os.Mkdir(filepath.Join(slots, "bad"), 0700))
			case "linked-slot":
				must(t, os.Symlink(vault(t), filepath.Join(slots, sessionA)))
			case "shared-slot":
				must(t, os.Mkdir(filepath.Join(slots, sessionA), 0755))
			case "too-many-slots", "over-byte-inventory", "over-entry-inventory":
				for _, id := range []string{sessionA, sessionB, "session_c_0000003"} {
					must(t, os.Mkdir(filepath.Join(slots, id), 0700))
				}
			case "replaced-root":
				must(t, os.Rename(name, name+"-moved"))
				must(t, os.Mkdir(name, 0700))
				if l, err := v.Acquire(sessionA); l != nil || err == nil {
					t.Fatal("root replacement")
				}
				names, err := os.ReadDir(filepath.Join(name+"-moved", "slots"))
				must(t, err)
				if len(names) != 0 {
					t.Fatal("replaced root changed the old catalog")
				}
				return
			case "policy-link":
				must(t, os.Rename(policy, policy+"-saved"))
				must(t, os.Symlink(policy+"-saved", policy))
				must(t, os.Rename(policy+"-saved", filepath.Join(vault(t), "saved")))
			case "policy-hardlink":
				must(t, os.Link(policy, filepath.Join(vault(t), "alias")))
			case "policy-mode":
				must(t, os.Chmod(policy, 0644))
			case "policy-large":
				must(t, os.WriteFile(policy, make([]byte, 4097), 0600))
			case "orphan-slots":
				must(t, os.Remove(policy))
			}
			if fresh, err := OpenVault(name, p); fresh != nil || err == nil {
				if fresh != nil {
					fresh.Close()
				}
				t.Fatalf("admitted %s", scenario)
			}
		})
	}
}
func TestProvisionBudgetBoundsAndOwnership(t *testing.T) {
	bad := []ProvisionLimits{}
	for _, change := range []func(*ProvisionLimits){func(p *ProvisionLimits) { p.Slots = 0 }, func(p *ProvisionLimits) { p.Slots = 1025 }, func(p *ProvisionLimits) { p.Bytes = 1 }, func(p *ProvisionLimits) { p.Bytes = 1<<40 + 1 }, func(p *ProvisionLimits) { p.Entries = 1 }, func(p *ProvisionLimits) { p.Entries = 4_000_001 }, func(p *ProvisionLimits) { p.Transcript.Bytes = 0 }, func(p *ProvisionLimits) { p.Transcript.Bytes = 1<<30 + 1 }, func(p *ProvisionLimits) { p.Transcript.FileBytes = 0 }, func(p *ProvisionLimits) { p.Transcript.Bytes = 1 << 30; p.Transcript.FileBytes = 256<<20 + 1 }, func(p *ProvisionLimits) { p.Transcript.FileBytes = 65 }, func(p *ProvisionLimits) { p.Transcript.Files = 0 }, func(p *ProvisionLimits) { p.Transcript.Files = 1025 }, func(p *ProvisionLimits) { p.Workspace.Bytes = 0 }, func(p *ProvisionLimits) { p.Workspace.Bytes = 1<<30 + 1 }, func(p *ProvisionLimits) { p.Workspace.Entries = 0 }, func(p *ProvisionLimits) { p.Workspace.Entries = 65537 }, func(p *ProvisionLimits) { p.Workspace.Depth = 0 }, func(p *ProvisionLimits) { p.Workspace.Depth = 65 }} {
		p := provisionLimits()
		p.Bytes = 1 << 40
		p.Entries = 4_000_000
		change(&p)
		bad = append(bad, p)
	}
	for _, p := range bad {
		if v, err := OpenVault(vault(t), p); v != nil || err == nil {
			t.Fatalf("bad policy %+v", p)
		}
	}
	name := vault(t)
	must(t, os.Chmod(name, 0755))
	if v, err := OpenVault(name, provisionLimits()); v != nil || err == nil {
		t.Fatal("shared root")
	}
	name = vault(t)
	v, err := OpenVault(name, provisionLimits())
	must(t, err)
	if l, err := v.Acquire("short"); l != nil || err == nil {
		t.Fatal("foreign id")
	}
	names, err := os.ReadDir(filepath.Join(name, "slots"))
	must(t, err)
	if len(names) != 0 {
		t.Fatal("invalid identity reserved a slot")
	}
	must(t, v.Close())
	if l, err := v.Acquire(sessionA); l != nil || !errors.Is(err, ErrClosed) {
		t.Fatal("closed")
	}
}
func TestProvisionStorageUsesReservedPolicy(t *testing.T) {
	v, err := OpenVault(vault(t), provisionLimits())
	must(t, err)
	defer v.Close()
	l, err := v.Acquire(sessionA)
	must(t, err)
	defer l.Close()
	s, err := l.OpenStorage()
	must(t, err)
	defer s.Close()
	if err = s.Publish("current.jsonl", make([]byte, 33), false); !errors.Is(err, transcriptstore.ErrQuota) {
		t.Fatalf("reserved file limit: %v", err)
	}
	plain, err := OpenTranscript(vault(t), sessionA)
	must(t, err)
	defer plain.Close()
	if s, err := plain.OpenStorage(); s != nil || err == nil {
		t.Fatal("unreserved store")
	}
}
func TestWorkspaceBindingAndPartialPublicationFence(t *testing.T) {
	name := vault(t)
	v, err := OpenVault(name, provisionLimits())
	must(t, err)
	defer v.Close()
	source, err := os.Open(vault(t))
	must(t, err)
	defer source.Close()
	must(t, os.WriteFile(filepath.Join(source.Name(), "selected"), []byte("original"), 0600))
	must(t, os.WriteFile(filepath.Join(source.Name(), "excluded"), []byte("private"), 0600))
	open := func(files []string) (*TranscriptLease, *WorkspaceRun, error) {
		l, err := v.Acquire(sessionA)
		if err != nil {
			return nil, nil, err
		}
		w, err := l.PrepareWorkspace(source, files)
		return l, w, err
	}
	l, w, err := open([]string{"selected"})
	must(t, err)
	seed, err := w.Seed()
	must(t, err)
	body, err := os.ReadFile(filepath.Join(fdPath(seed), "selected"))
	must(t, err)
	if string(body) != "original" {
		t.Fatal("seed")
	}
	if _, err = os.Stat(filepath.Join(fdPath(seed), "excluded")); !os.IsNotExist(err) {
		t.Fatal("excluded selection")
	}
	seed.Close()
	if _, err = l.PrepareWorkspace(source, []string{"selected"}); err == nil {
		t.Fatal("second workspace")
	}
	must(t, l.Close())
	must(t, os.WriteFile(filepath.Join(source.Name(), "selected"), []byte("changed host"), 0600))
	l, w, err = open([]string{"selected"})
	must(t, err)
	seed, err = w.Seed()
	must(t, err)
	body, err = os.ReadFile(filepath.Join(fdPath(seed), "selected"))
	must(t, err)
	if string(body) != "original" {
		t.Fatal("silently reimported")
	}
	seed.Close()
	must(t, l.Close())
	l, _, err = open([]string{})
	if err == nil {
		t.Fatal("changed projection binding")
	}
	must(t, l.Close())
	must(t, os.Mkdir(filepath.Join(name, "slots", sessionA, "control/workspace/pending"), 0700))
	l, _, err = open([]string{"selected"})
	if !errors.Is(err, ErrRecovery) {
		t.Fatalf("pending: %v", err)
	}
	must(t, l.Close())
}

func preparedWorkspace(t *testing.T) (*Vault, *TranscriptLease, *WorkspaceRun) {
	t.Helper()
	v, err := OpenVault(vault(t), provisionLimits())
	must(t, err)
	t.Cleanup(func() { v.Close() })
	l, err := v.Acquire(sessionA)
	must(t, err)
	t.Cleanup(func() { l.Close() })
	source, err := os.Open(vault(t))
	must(t, err)
	defer source.Close()
	must(t, os.WriteFile(filepath.Join(source.Name(), "deleted"), []byte("old"), 0600))
	w, err := l.PrepareWorkspace(source, []string{"deleted"})
	must(t, err)
	return v, l, w
}
func TestWorkspaceTransferAndPublication(t *testing.T) {
	if os.Getenv("SEPIA_WORKSPACE_MOUNT_HELPER") != "" {
		must(t, syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, ""))
		must(t, syscall.Mount("owned-test", "/tmp", "tmpfs", syscall.MS_NOSUID|syscall.MS_NODEV, "mode=0700,size=65536,nr_inodes=8"))
		must(t, os.WriteFile("/tmp/created", []byte("persisted edit"), 0700))
		mounted, err := os.Open("/tmp")
		must(t, err)
		defer mounted.Close()
		must(t, syscall.Sendmsg(3, []byte{os.Getenv("SEPIA_WORKSPACE_MOUNT_HELPER")[0] - '0'}, syscall.UnixRights(int(mounted.Fd())), nil, 0))
		return
	}
	_, l, w := preparedWorkspace(t)
	seed, err := w.Seed()
	must(t, err)
	defer seed.Close()
	channel, err := w.transfer(l, seed)
	must(t, err)
	sendTestWorkspace(t, channel, "1")
	must(t, w.checkpoint(true))
	first, err := w.root.Stat("current")
	must(t, err)
	must(t, w.checkpoint(true))
	again, err := w.root.Stat("current")
	must(t, err)
	if !os.SameFile(first, again) {
		t.Fatal("idempotent checkpoint republished a new workspace generation")
	}
	body, err := w.root.ReadFile("current/created")
	must(t, err)
	if string(body) != "persisted edit" {
		t.Fatal("new bytes missing")
	}
	if _, err = w.root.Lstat("current/deleted"); !os.IsNotExist(err) {
		t.Fatal("deletion lost")
	}
	info, err := w.root.Stat("current/created")
	must(t, err)
	if info.Mode().Perm() != 0700 {
		t.Fatal("execute bit lost")
	}
	if _, err = w.root.Lstat("pending"); !os.IsNotExist(err) {
		t.Fatal("staging remained")
	}
}
func TestWorkspaceRefusesForeignTransferAndMalformedFrames(t *testing.T) {
	for _, kind := range []string{"foreign-lease", "foreign-seed", "no-message", "no-fd", "bad-byte", "two-fds", "non-tmpfs", "oversize"} {
		t.Run(kind, func(t *testing.T) {
			_, l, w := preparedWorkspace(t)
			seed, err := w.Seed()
			must(t, err)
			defer seed.Close()
			if kind == "foreign-lease" {
				if _, err = w.transfer(&TranscriptLease{}, seed); err == nil {
					t.Fatal("foreign lease")
				}
				return
			}
			if kind == "foreign-seed" {
				f, err := os.Open(vault(t))
				must(t, err)
				defer f.Close()
				if _, err = w.transfer(l, f); err == nil {
					t.Fatal("foreign seed")
				}
				return
			}
			channel, err := w.transfer(l, seed)
			must(t, err)
			if _, err = w.transfer(l, seed); err == nil {
				t.Fatal("second transfer")
			}
			payload := []byte{1}
			rights := syscall.UnixRights(int(seed.Fd()))
			switch kind {
			case "no-message":
			case "no-fd":
				rights = nil
			case "bad-byte":
				payload[0] = 2
			case "two-fds":
				rights = syscall.UnixRights(int(seed.Fd()), int(seed.Fd()))
			case "oversize":
				payload = make([]byte, 16)
				payload[0] = 1
			}
			if kind == "bad-byte" {
				sendTestWorkspace(t, channel, "2")
			} else if kind != "no-message" {
				must(t, syscall.Sendmsg(int(channel.Fd()), payload, rights, nil, 0))
			}
			if err = w.checkpoint(true); err == nil {
				t.Fatal("malformed transfer accepted")
			}
			if !errors.Is(w.checkpoint(true), ErrRecovery) {
				t.Fatal("uncertainty auto-cleared")
			}
			if _, err = w.root.Stat("current/deleted"); err != nil {
				t.Fatal("old snapshot changed")
			}
		})
	}
}
func TestWorkspaceCleanupFailureKeepsNativeReservation(t *testing.T) {
	_, l, w := preparedWorkspace(t)
	seed, err := w.Seed()
	must(t, err)
	defer seed.Close()
	_, err = w.transfer(l, seed)
	must(t, err)
	marker, err := l.control.OpenFile("active", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	must(t, err)
	defer marker.Close()
	directory, err := l.control.Open(".")
	must(t, err)
	defer directory.Close()
	l.running = true
	worker := &Worker{lease: l, workspace: w, started: true, reaped: true, marker: marker, directory: directory, syncState: syncDirectory}
	if !errors.Is(worker.RetryCleanup(), ErrRecovery) {
		t.Fatal("failed workspace cleanup ignored")
	}
	if _, err = l.control.Stat("active"); err != nil {
		t.Fatal("dirty marker removed")
	}
	if !errors.Is(l.Close(), ErrBusy) {
		t.Fatal("dirty lease released")
	}
	if !errors.Is(worker.RetryCleanup(), ErrRecovery) {
		t.Fatal("dirty retry admitted")
	}
	// Only the fabricated test lease is released, preserving its on-disk marker.
	l.running = false
	must(t, l.Close())
}
func TestWorkspacePreparationGuards(t *testing.T) {
	_, l, w := preparedWorkspace(t)
	if _, err := l.PrepareWorkspace(nil, nil); err == nil {
		t.Fatal("missing source")
	}
	must(t, l.Close())
	if _, err := w.Seed(); !errors.Is(err, ErrClosed) {
		t.Fatal("closed seed")
	}
	if _, err := l.OpenStorage(); !errors.Is(err, ErrClosed) {
		t.Fatal("closed storage")
	}
	for _, words := range [][]string{{workspaceWord}, {workspaceWord, "01", "1", "1", "1"}, {workspaceWord, "-1", "1", "1", "1"}, {workspaceWord, "0", "0", "1", "1"}, {workspaceWord, "0", "1", "0", "1"}, {workspaceWord, "0", "1", "1", "0"}} {
		if _, _, _, err := prepareWorkspace(words, 4, 1); err == nil {
			t.Fatalf("invalid init input %v", words)
		}
	}
}

func sendTestWorkspace(t *testing.T, channel *os.File, version string) {
	t.Helper()
	binary, err := os.Executable()
	must(t, err)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	child := exec.CommandContext(ctx, binary, "-test.run=^TestWorkspaceTransferAndPublication$")
	child.Env = []string{"SEPIA_WORKSPACE_MOUNT_HELPER=" + version, "GOMAXPROCS=2"}
	child.ExtraFiles = []*os.File{channel}
	child.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS, UidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}}, GidMappingsEnableSetgroups: false}
	out, err := child.CombinedOutput()
	if err != nil {
		t.Fatalf("mount helper: %v %s", err, out)
	}
}

func TestProvisionParallelProjects(t *testing.T) {
	name := vault(t)
	first, err := OpenVault(name, provisionLimits())
	must(t, err)
	defer first.Close()
	a, err := first.Acquire(sessionA)
	must(t, err)
	defer a.Close()

	// Simulate the short critical section of a concurrent provision. A second
	// project must be able to start while the first still owns its transcript.
	releaseSoon := func() {
		lock, err := lockFile(first.root)
		must(t, err)
		time.AfterFunc(30*time.Millisecond, func() { lock.Close() })
	}
	releaseSoon()
	second, err := OpenVault(name, provisionLimits())
	must(t, err)
	defer second.Close()
	releaseSoon()
	b, err := second.Acquire(sessionB)
	must(t, err)
	defer b.Close()
	if duplicate, err := second.Acquire(sessionA); duplicate != nil || !errors.Is(err, ErrBusy) {
		t.Fatalf("concurrent project lost transcript exclusivity: %v", err)
	}
}

func TestProvisionGlobalLockProtectsAdmission(t *testing.T) {
	name := vault(t)
	v, err := OpenVault(name, provisionLimits())
	must(t, err)
	defer v.Close()
	lock, err := lockFile(v.root)
	must(t, err)
	if other, err := OpenVault(name, provisionLimits()); other != nil || !errors.Is(err, ErrBusy) {
		if other != nil {
			other.Close()
		}
		t.Fatalf("global opener bypassed lock: %v", err)
	}
	if lease, err := v.Acquire(sessionA); lease != nil || !errors.Is(err, ErrBusy) {
		if lease != nil {
			lease.Close()
		}
		t.Fatalf("provisioning bypassed lock: %v", err)
	}
	must(t, lock.Close())
	lease, err := v.Acquire(sessionA)
	must(t, err)
	must(t, lease.Close())
}
