//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sepia/carrier/resource"
	"strings"
	"syscall"
	"testing"
)

func managedFixture(t *testing.T) (*Vault, string, string) {
	t.Helper()
	name := vault(t)
	v, err := OpenVault(name, provisionLimits())
	must(t, err)
	t.Cleanup(func() { v.Close() })
	source := t.TempDir()
	must(t, os.WriteFile(filepath.Join(source, "seed"), []byte("committed workspace"), 0600))
	f, err := os.Open(source)
	must(t, err)
	defer f.Close()
	lease, err := v.Acquire(sessionA)
	must(t, err)
	_, err = lease.PrepareWorkspace(f, []string{"seed"})
	must(t, err)
	must(t, lease.Close())
	slot := filepath.Join(name, "slots", sessionA)
	must(t, os.WriteFile(filepath.Join(slot, "data", "current.jsonl"), []byte("committed transcript\n"), 0600))
	return v, name, slot
}
func inspection(t *testing.T, v *Vault, id string) Reservation {
	t.Helper()
	r, e := v.Manage(context.Background(), "inspect", id, "")
	must(t, e)
	if len(r.Reservations) != 1 {
		t.Fatal(r)
	}
	return r.Reservations[0]
}
func TestMaintenancePreservesEvidenceAndRestoresCommittedState(t *testing.T) {
	v, name, slot := managedFixture(t)
	must(t, os.WriteFile(filepath.Join(slot, "data/.pending-transcript"), []byte("uncertain transcript"), 0600))
	must(t, os.Mkdir(filepath.Join(slot, "control/workspace/pending"), 0700))
	must(t, os.WriteFile(filepath.Join(slot, "control/workspace/pending/uncertain"), []byte("uncertain workspace"), 0600))
	before := inspection(t, v, sessionA)
	if before.State != "recovery" {
		t.Fatal(before)
	}
	report, e := v.Manage(context.Background(), "release", sessionA, before.Revision)
	must(t, e)
	if report.Archive == "" {
		t.Fatal(report)
	}
	archived := filepath.Join(name, "archives", report.Archive)
	if _, e = os.Stat(slot); !os.IsNotExist(e) {
		t.Fatal("reservation not retired", e)
	}
	for _, n := range []string{"data/current.jsonl", "data/.pending-transcript", "control/workspace/current/seed", "control/workspace/pending/uncertain"} {
		if _, e = os.Stat(filepath.Join(archived, n)); e != nil {
			t.Fatal("evidence removed", n, e)
		}
	}
	snapshot := inspection(t, v, report.Archive)
	if snapshot.State != "archive" {
		t.Fatal(snapshot)
	}
	_, e = v.Manage(context.Background(), "restore", report.Archive, snapshot.Revision)
	must(t, e)
	data, e := os.ReadFile(filepath.Join(slot, "data/current.jsonl"))
	must(t, e)
	if string(data) != "committed transcript\n" {
		t.Fatal(string(data))
	}
	workspace, e := os.ReadFile(filepath.Join(slot, "control/workspace/current/seed"))
	must(t, e)
	if string(workspace) != "committed workspace" {
		t.Fatal(string(workspace))
	}
	for _, n := range []string{"data/.pending-transcript", "control/workspace/pending", "control/active"} {
		if _, e = os.Stat(filepath.Join(slot, n)); !os.IsNotExist(e) {
			t.Fatal("uncertain state adopted", n, e)
		}
	}
	after := inspection(t, v, report.Archive)
	if after.Revision != snapshot.Revision {
		t.Fatal("archive changed during restore")
	}
	_, e = v.Manage(context.Background(), "delete-archive", report.Archive, after.Revision)
	must(t, e)
	if _, e = os.Stat(archived); !os.IsNotExist(e) {
		t.Fatal("explicit archive deletion failed")
	}
	if _, e = os.Stat(filepath.Join(slot, "data/current.jsonl")); e != nil {
		t.Fatal("archive deletion touched live copy", e)
	}
}
func TestMaintenanceFencesBusyStaleAndUnsafeReservations(t *testing.T) {
	for _, kind := range []string{"busy", "stale", "symlink", "hardlink", "fifo", "legacy-active", "unknown-action", "wrong-revision", "missing-id"} {
		t.Run(kind, func(t *testing.T) {
			v, name, slot := managedFixture(t)
			before := inspection(t, v, sessionA)
			id, action, rev := sessionA, "release", before.Revision
			var held *TranscriptLease
			switch kind {
			case "busy":
				held, _ = v.Acquire(sessionA)
				defer held.Close()
				if inspection(t, v, sessionA).State != "busy" {
					t.Fatal("busy not reported")
				}
			case "stale":
				must(t, os.WriteFile(filepath.Join(slot, "data/current.jsonl"), []byte("changed"), 0600))
			case "symlink":
				must(t, os.Symlink("/dev/null", filepath.Join(slot, "data/link")))
			case "hardlink":
				must(t, os.Link(filepath.Join(slot, "data/current.jsonl"), filepath.Join(slot, "data/alias")))
			case "fifo":
				must(t, syscall.Mkfifo(filepath.Join(slot, "data/fifo"), 0600))
			case "legacy-active":
				must(t, os.WriteFile(filepath.Join(slot, "control/active"), []byte("1\n"), 0600))
				rev = inspection(t, v, sessionA).Revision
			case "unknown-action":
				action = "repair-everything"
			case "wrong-revision":
				rev = "bad"
			case "missing-id":
				id = "../outside"
			}
			if kind == "symlink" || kind == "hardlink" || kind == "fifo" {
				if _, e := v.Manage(context.Background(), "inspect", sessionA, ""); !errors.Is(e, ErrUnsafe) {
					t.Fatal("unsafe snapshot accepted", kind, e)
				}
			}
			_, e := v.Manage(context.Background(), action, id, rev)
			if e == nil {
				t.Fatal("unsafe maintenance accepted", kind)
			}
			if kind == "stale" && !errors.Is(e, ErrStale) {
				t.Fatal(e)
			}
			if kind == "busy" && !errors.Is(e, ErrBusy) {
				t.Fatal(e)
			}
			if _, e = os.Stat(filepath.Join(name, "slots", sessionA)); e != nil {
				t.Fatal("refusal changed reservation", e)
			}
		})
	}
}
func TestMaintenanceArchivesRemainQuotaCharged(t *testing.T) {
	v, _, _ := managedFixture(t)
	v.Close()
	p := provisionLimits()
	p.Bytes = 2 * p.peakBytes()
	name := vault(t)
	v, e := OpenVault(name, p)
	must(t, e)
	defer v.Close()
	for _, id := range []string{sessionA, sessionB} {
		l, e := v.Acquire(id)
		must(t, e)
		must(t, l.Close())
	}
	before := inspection(t, v, sessionA)
	out, e := v.Manage(context.Background(), "release", sessionA, before.Revision)
	must(t, e)
	if l, e := v.Acquire("session_c_0000003"); l != nil || !errors.Is(e, ErrCapacity) {
		t.Fatal("archive escaped quota", e)
	}
	list, e := v.Manage(context.Background(), "list", "", "")
	must(t, e)
	if list.Slots != 1 || list.ChargedBytes != 2*p.peakBytes() {
		t.Fatal(list)
	}
	archive := inspection(t, v, out.Archive)
	if _, e = v.Manage(context.Background(), "restore", out.Archive, archive.Revision); !errors.Is(e, ErrCapacity) {
		t.Fatal("restore escaped archive charge", e)
	}
	_, e = v.Manage(context.Background(), "delete-archive", out.Archive, archive.Revision)
	must(t, e)
	l, e := v.Acquire("session_c_0000003")
	must(t, e)
	must(t, l.Close())
}
func TestMaintenanceRequiresExactNativeCleanupReceipt(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("owned cgroup required")
	}
	v, _, slot := managedFixture(t)
	f, e := os.Open(parent)
	must(t, e)
	defer f.Close()
	g, e := resource.New(f, "product-"+sessionA, resource.Limits{MemoryBytes: 32 << 20, Pids: 32, CPUQuotaMicros: 10000})
	must(t, e)
	defer g.Close()
	proof, e := g.Receipt()
	must(t, e)
	must(t, os.WriteFile(filepath.Join(slot, "control/active"), proof, 0600))
	before := inspection(t, v, sessionA)
	_, e = v.Manage(context.Background(), "release", sessionA, before.Revision)
	must(t, e)
	// Reconciliation removed only that exact empty leaf, without signaling a PID.
	if _, e = os.Stat(filepath.Join(parent, "product-"+sessionA)); !os.IsNotExist(e) {
		t.Fatal("empty leaf remains", e)
	}
}

func TestMaintenanceRestoresReservationWithoutWorkspace(t *testing.T) {
	name := vault(t)
	v, e := OpenVault(name, provisionLimits())
	must(t, e)
	defer v.Close()
	lease, e := v.Acquire(sessionA)
	must(t, e)
	must(t, lease.Close())
	before := inspection(t, v, sessionA)
	released, e := v.Manage(context.Background(), "release", sessionA, before.Revision)
	must(t, e)
	archive := inspection(t, v, released.Archive)
	_, e = v.Manage(context.Background(), "restore", released.Archive, archive.Revision)
	must(t, e)
	lease, e = v.Acquire(sessionA)
	must(t, e)
	must(t, lease.Close())
}
func TestMaintenanceRestoreIgnoresRestrictiveUmask(t *testing.T) {
	v, _, slot := managedFixture(t)
	before := inspection(t, v, sessionA)
	released, e := v.Manage(context.Background(), "release", sessionA, before.Revision)
	must(t, e)
	archive := inspection(t, v, released.Archive)
	previous := syscall.Umask(0777)
	defer syscall.Umask(previous)
	_, e = v.Manage(context.Background(), "restore", released.Archive, archive.Revision)
	must(t, e)
	info, e := os.Stat(filepath.Join(slot, "data"))
	must(t, e)
	if info.Mode().Perm() != 0700 {
		t.Fatal("restored mode", info.Mode())
	}
}

func TestMaintenanceContentRevisionAndCancellation(t *testing.T) {
	v, _, slot := managedFixture(t)
	before := inspection(t, v, sessionA)
	path := filepath.Join(slot, "data/current.jsonl")
	info, e := os.Stat(path)
	must(t, e)
	data, e := os.ReadFile(path)
	must(t, e)
	data[0] = 'X'
	must(t, os.WriteFile(path, data, 0600))
	must(t, os.Chtimes(path, info.ModTime(), info.ModTime()))
	if _, e = v.Manage(context.Background(), "release", sessionA, before.Revision); !errors.Is(e, ErrStale) {
		t.Fatal("same-size content change accepted", e)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, e = v.Manage(ctx, "list", "", ""); !errors.Is(e, context.Canceled) {
		t.Fatal(e)
	}
}
func TestMaintenanceListKeepsHealthyReservations(t *testing.T) {
	v, _, slot := managedFixture(t)
	lease, e := v.Acquire(sessionB)
	must(t, e)
	must(t, lease.Close())
	must(t, os.Symlink("/dev/null", filepath.Join(slot, "data/unsafe")))
	report, e := v.Manage(context.Background(), "list", "", "")
	must(t, e)
	if len(report.Reservations) != 2 || report.Reservations[0].State != "unavailable" || report.Reservations[0].Revision != "" || report.Reservations[1].State != "idle" {
		t.Fatal(report)
	}
}
func TestMaintenanceArchiveInventoryBound(t *testing.T) {
	name := vault(t)
	p := provisionLimits()
	p.Bytes = 2048 * p.peakBytes()
	p.Entries = 2048 * p.peakEntries()
	v, e := OpenVault(name, p)
	must(t, e)
	defer v.Close()
	lease, e := v.Acquire(sessionA)
	must(t, e)
	must(t, lease.Close())
	must(t, os.Mkdir(filepath.Join(name, "archives"), 0700))
	for i := 0; i < 1024; i++ {
		must(t, os.Mkdir(filepath.Join(name, "archives", fmt.Sprintf("%s.%064x", sessionB, i)), 0700))
	}
	before := inspection(t, v, sessionA)
	if _, e := v.Manage(context.Background(), "release", sessionA, before.Revision); !errors.Is(e, ErrCapacity) {
		t.Fatal("archive limit exceeded", e)
	}
	names, e := v.archiveNames()
	must(t, e)
	if len(names) != 1024 {
		t.Fatal(len(names))
	}
}
func TestMaintenanceSnapshotBounds(t *testing.T) {
	for _, kind := range []string{"bytes", "entries", "depth"} {
		t.Run(kind, func(t *testing.T) {
			v, _, slot := managedFixture(t)
			switch kind {
			case "bytes":
				must(t, os.Truncate(filepath.Join(slot, "data/current.jsonl"), v.limits.peakBytes()+1))
			case "entries":
				for i := 0; i < v.limits.peakEntries()/2; i++ {
					must(t, os.WriteFile(filepath.Join(slot, "data", fmt.Sprint(i)), nil, 0600))
					must(t, os.WriteFile(filepath.Join(slot, "control", fmt.Sprint(i)), nil, 0600))
				}
			case "depth":
				must(t, os.MkdirAll(filepath.Join(slot, "data", strings.Repeat("d/", v.limits.Workspace.Depth+7)), 0700))
			}
			if _, e := v.Manage(context.Background(), "inspect", sessionA, ""); !errors.Is(e, ErrCapacity) {
				t.Fatal(kind, e)
			}
		})
	}
}
func TestMaintenanceArchiveIdentifiersAreCanonical(t *testing.T) {
	good := sessionA + "." + strings.Repeat("ab", 32)
	if original, ok := archiveID(good); !ok || original != sessionA {
		t.Fatal(original, ok)
	}
	for _, bad := range []string{"short." + strings.Repeat("ab", 32), "slash/inside_00000." + strings.Repeat("ab", 32), "../" + good, good + ".extra", sessionA + "." + strings.Repeat("AB", 32), sessionA + "." + strings.Repeat("g", 64), sessionA + ".a"} {
		if _, ok := archiveID(bad); ok {
			t.Fatal(bad)
		}
	}
}
