//go:build linux && amd64

package product

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/resource"
	"sepia/carrier/sandbox"
	"sepia/carrier/sessiond"
	"sepia/carrier/transcriptstore"
	"strings"
	"syscall"
	"testing"
	"time"
)

func taskMust(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}
func taskDir(t *testing.T) string {
	t.Helper()
	p := t.TempDir()
	taskMust(t, os.Chmod(p, 0700))
	return p
}
func taskVault(t *testing.T) (*sessiond.Vault, string) {
	t.Helper()
	p := taskDir(t)
	v, e := sessiond.OpenVault(p, sessiond.ProvisionLimits{Slots: 4, Bytes: 8 << 20, Entries: 4096, Transcript: transcriptstore.Limits{Bytes: 64 << 10, FileBytes: 16 << 10, Files: 4}, Workspace: sandbox.Limits{Bytes: 128 << 10, Entries: 64, Depth: 8}})
	taskMust(t, e)
	t.Cleanup(func() { taskMust(t, v.Close()) })
	return v, p
}
func taskOpen(t *testing.T, p string) *os.File {
	t.Helper()
	f, e := os.Open(p)
	taskMust(t, e)
	t.Cleanup(func() { f.Close() })
	return f
}
func taskSpec(t *testing.T) Spec {
	config := filepath.Join(taskDir(t), "settings")
	taskMust(t, os.WriteFile(config, []byte("{}"), 0600))
	return Spec{Runtime: &capsule.Archive{}, InitImage: &immutable.Executable{}, Settings: taskOpen(t, config), Broker: taskOpen(t, taskDir(t)), Language: "en", Limit: time.Second}
}
func taskFixture(t *testing.T) (*TaskOwner, string) {
	v, root := taskVault(t)
	source := taskOpen(t, taskDir(t))
	owner := &TaskOwner{vault: v, parent: source, source: source, capacity: 2, tasks: map[string]*taskRecord{}}
	t.Cleanup(func() { owner.Close() })
	return owner, root
}

func TestTaskOwnerAdmissionAndExplicitCleanup(t *testing.T) {
	o, root := taskFixture(t)
	ctx := context.Background()
	a := TaskKey{"run1", "t1", "claim1"}
	b := TaskKey{"run1", "t2", "claim2"}
	c := TaskKey{"run1", "t3", "claim3"}
	spec := taskSpec(t)
	id, e := o.Run(ctx, a, spec)
	if id == "" || !errors.Is(e, resource.ErrUnavailable) {
		t.Fatalf("failed launch not retained: %q %v", id, e)
	}
	if _, e = o.Run(ctx, a, taskSpec(t)); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal("attempt replay", e)
	}
	if _, e = o.Run(ctx, b, spec); !errors.Is(e, sessiond.ErrUnsafe) {
		t.Fatal("sibling endpoint reused", e)
	}
	_, e = o.Run(ctx, b, taskSpec(t))
	if !errors.Is(e, resource.ErrUnavailable) {
		t.Fatal(e)
	}
	if _, e = o.Run(ctx, c, taskSpec(t)); !errors.Is(e, sessiond.ErrCapacity) {
		t.Fatal("capacity ignored", e)
	}
	names, e := os.ReadDir(filepath.Join(root, "slots"))
	taskMust(t, e)
	if len(names) != 2 {
		t.Fatal("refusal provisioned a slot")
	}
	seen, e := o.Inspect(ctx, a)
	taskMust(t, e)
	rev := seen.Reservations[0].Revision
	if _, e = o.Release(ctx, a, strings.Repeat("0", 64)); !errors.Is(e, sessiond.ErrStale) {
		t.Fatal("stale release", e)
	}
	released, e := o.Release(ctx, a, rev)
	taskMust(t, e)
	if released.Archive == "" {
		t.Fatal("result removed instead of archived")
	}
	archived, e := o.Inspect(ctx, a)
	taskMust(t, e)
	if archived.ChargedBytes != seen.ChargedBytes {
		t.Fatal("archive refunded storage")
	}
	if _, e = o.DeleteArchive(ctx, a, "bad"); !errors.Is(e, sessiond.ErrStale) {
		t.Fatal("stale deletion", e)
	}
	_, e = o.DeleteArchive(ctx, a, archived.Reservations[0].Revision)
	taskMust(t, e)
	if _, e = o.Inspect(ctx, a); !errors.Is(e, sessiond.ErrUnsafe) {
		t.Fatal("deleted handle retained", e)
	}
	if e = o.RetryCleanup(ctx, a); !errors.Is(e, sessiond.ErrUnsafe) {
		t.Fatal("deleted handle still permits cleanup", e)
	}
	if _, e = o.Run(ctx, a, taskSpec(t)); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal("deleted attempt replayed", e)
	}
	_, e = o.Run(ctx, c, taskSpec(t))
	if !errors.Is(e, resource.ErrUnavailable) {
		t.Fatal("execution capacity not released", e)
	}
	taskMust(t, o.Close())
	if _, e = o.Run(ctx, TaskKey{"r", "t4", "c"}, taskSpec(t)); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal("closed owner admitted", e)
	}
}

func TestTaskOwnerRefusesBusyRecoveryAndForeignCleanup(t *testing.T) {
	o, root := taskFixture(t)
	ctx := context.Background()
	key := TaskKey{"r", "t1", "c"}
	id, e := o.Run(ctx, key, taskSpec(t))
	if !errors.Is(e, resource.ErrUnavailable) {
		t.Fatal(e)
	}
	record := o.tasks[id]
	record.running = true
	if _, e = o.Inspect(ctx, key); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal(e)
	}
	if _, e = o.Release(ctx, key, ""); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal(e)
	}
	if e = o.Close(); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal(e)
	}
	record.running = false
	record.cleanupUncertain = true
	seen, e := o.Inspect(ctx, key)
	taskMust(t, e)
	if _, e = o.Release(ctx, key, seen.Reservations[0].Revision); !errors.Is(e, sessiond.ErrRecovery) {
		t.Fatal("uncertain leaf refunded", e)
	}
	if _, e = o.DeleteArchive(ctx, key, seen.Reservations[0].Revision); !errors.Is(e, sessiond.ErrRecovery) {
		t.Fatal("uncertain leaf deletion", e)
	}
	record.cleanupUncertain = false
	taskMust(t, os.WriteFile(filepath.Join(root, "slots", id, "control", "active"), []byte("restore-v1\n"), 0600))
	seen, e = o.Inspect(ctx, key)
	taskMust(t, e)
	if _, e = o.Release(ctx, key, seen.Reservations[0].Revision); !errors.Is(e, sessiond.ErrRecovery) {
		t.Fatal("uncertain attempt released", e)
	}
	if o.admitted != 1 {
		t.Fatal("uncertain admission refunded")
	}
	if _, e = o.Inspect(ctx, TaskKey{"r", "t2", "c"}); !errors.Is(e, sessiond.ErrUnsafe) {
		t.Fatal("foreign cleanup", e)
	}
	if _, e = o.DeleteArchive(ctx, key, seen.Reservations[0].Revision); !errors.Is(e, sessiond.ErrUnsafe) {
		t.Fatal("live slot deletion", e)
	}
}

func TestTaskOwnerValidatesIdentityAndSelection(t *testing.T) {
	key := TaskKey{"run", "t1", "claim"}
	first, e := taskID(key)
	taskMust(t, e)
	for _, other := range []TaskKey{{"run2", "t1", "claim"}, {"run", "t2", "claim"}, {"run", "t1", "claim2"}} {
		id, e := taskID(other)
		taskMust(t, e)
		if first == id {
			t.Fatal("authority alias")
		}
	}
	for _, bad := range []TaskKey{{"", "t1", "c"}, {"r", "../t1", "c"}, {"r", "t1", strings.Repeat("a", 129)}} {
		if _, e := taskID(bad); !errors.Is(e, sessiond.ErrUnsafe) {
			t.Fatal("invalid key", e)
		}
	}
	v, _ := taskVault(t)
	source := taskOpen(t, taskDir(t))
	limits := resource.Limits{MemoryBytes: 2 << 30, Pids: 256, CPUQuotaMicros: 200000}
	for _, selection := range [][]string{{".git"}, {"src/.git/config"}} {
		if _, e := NewTaskOwner(v, source, source, selection, 2, limits); !errors.Is(e, sessiond.ErrUnsafe) {
			t.Fatal("Git selected", e)
		}
	}
	for _, capacity := range []int{0, 17} {
		if _, e := NewTaskOwner(v, source, source, nil, capacity, limits); !errors.Is(e, sessiond.ErrUnsafe) {
			t.Fatal("capacity", e)
		}
	}
	o, root := taskFixture(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, e := o.Run(ctx, key, taskSpec(t)); !errors.Is(e, context.Canceled) {
		t.Fatal("cancelled admission", e)
	}
	entries, e := os.ReadDir(filepath.Join(root, "slots"))
	taskMust(t, e)
	if len(entries) != 0 {
		t.Fatal("cancelled task reserved")
	}
}

type taskFailOnceClose struct {
	calls   int
	failure error
}

func (c *taskFailOnceClose) Close() error {
	c.calls++
	if c.calls == 1 {
		return c.failure
	}
	return nil
}

func TestTaskCleanupCannotLoseFirstCloseFailure(t *testing.T) {
	for _, kind := range []string{"leaf", "lease", "native", "storage"} {
		t.Run(kind, func(t *testing.T) {
			o, _ := taskFixture(t)
			ctx := context.Background()
			key := TaskKey{"r", "t1", "c"}
			id, e := o.Run(ctx, key, taskSpec(t))
			if !errors.Is(e, resource.ErrUnavailable) {
				t.Fatal(e)
			}
			record := o.tasks[id]
			record.running = true
			leaf, lease := &taskFailOnceClose{}, &taskFailOnceClose{}
			var native error
			switch kind {
			case "leaf":
				leaf.failure = resource.ErrBusy
			case "lease":
				lease.failure = sessiond.ErrClosed
			case "native":
				native = sessiond.ErrCleanup
			case "storage":
				native = sessiond.ErrRecovery
			}
			result := o.settle(record, lease, leaf, native)
			if result == nil || !record.cleanupUncertain || record.running || leaf.calls != 1 || lease.calls != 1 {
				t.Fatal("first close proof lost", result, record, leaf.calls, lease.calls)
			}
			seen, e := o.vault.Manage(ctx, "inspect", id, "")
			taskMust(t, e)
			if seen.Reservations[0].State != "idle" {
				t.Fatal("test must have an idle slot")
			}
			visible, e := o.Inspect(ctx, key)
			taskMust(t, e)
			if visible.Reservations[0].State != "recovery" {
				t.Fatal("uncertainty hidden")
			}
			if _, e = o.Release(ctx, key, seen.Reservations[0].Revision); !errors.Is(e, sessiond.ErrRecovery) {
				t.Fatal("uncertain cleanup refunded", e)
			}
			e = o.RetryCleanup(ctx, key)
			if native != nil {
				if !errors.Is(e, sessiond.ErrRecovery) || !record.cleanupUncertain {
					t.Fatal("storage cause lost", e)
				}
			} else {
				taskMust(t, e)
				if record.cleanupUncertain || record.leaf != nil || record.lease != nil {
					t.Fatal("successful exact retry not settled")
				}
			}
		})
	}
}

func TestTaskOwnerBoundsAttemptHistory(t *testing.T) {
	o, root := taskFixture(t)
	spec := taskSpec(t)
	info, e := spec.Broker.Stat()
	taskMust(t, e)
	for i := 0; i < 1024; i++ {
		o.tasks[strings.Repeat("x", i+1)] = &taskRecord{broker: info}
	}
	if _, e = o.Run(context.Background(), TaskKey{"r", "t1", "c"}, taskSpec(t)); !errors.Is(e, sessiond.ErrCapacity) {
		t.Fatal("unbounded history", e)
	}
	names, e := os.ReadDir(filepath.Join(root, "slots"))
	taskMust(t, e)
	if len(names) != 0 {
		t.Fatal("history refusal allocated a slot")
	}
}

func TestTaskOwnerRetainsBrokerIdentityUntilClose(t *testing.T) {
	o, _ := taskFixture(t)
	t.Cleanup(func() { o.Close() })
	ctx := context.Background()
	key := TaskKey{"identity", "t1", "claim"}
	spec := taskSpec(t)
	original, e := spec.Broker.Stat()
	taskMust(t, e)
	path := spec.Broker.Name()
	id, e := o.Run(ctx, key, spec)
	if id == "" || !errors.Is(e, resource.ErrUnavailable) {
		t.Fatalf("attempt not admitted: %q %v", id, e)
	}
	hold := o.tasks[id].brokerHold
	if hold == nil || hold == spec.Broker {
		t.Fatal("broker identity has no independently owned descriptor")
	}
	flags, _, errno := syscall.Syscall(syscall.SYS_FCNTL, hold.Fd(), syscall.F_GETFD, 0)
	if errno != 0 || flags&syscall.FD_CLOEXEC == 0 {
		t.Fatal("identity descriptor can escape through exec", errno)
	}
	taskMust(t, spec.Broker.Close())
	taskMust(t, os.Remove(path))
	retained, e := hold.Stat()
	taskMust(t, e)
	if !os.SameFile(original, retained) || retained.Sys().(*syscall.Stat_t).Nlink != 0 {
		t.Fatal("unlinked endpoint identity was not retained")
	}
	seen, e := o.Inspect(ctx, key)
	taskMust(t, e)
	_, e = o.Release(ctx, key, seen.Reservations[0].Revision)
	taskMust(t, e)
	seen, e = o.Inspect(ctx, key)
	taskMust(t, e)
	_, e = o.DeleteArchive(ctx, key, seen.Reservations[0].Revision)
	taskMust(t, e)
	retained, e = hold.Stat()
	taskMust(t, e)
	if !os.SameFile(original, retained) {
		t.Fatal("deleted attempt lost its identity hold")
	}
	taskMust(t, os.Mkdir(path, 0700))
	next := taskSpec(t)
	next.Broker = taskOpen(t, path)
	replacement, e := next.Broker.Stat()
	taskMust(t, e)
	if os.SameFile(original, replacement) {
		t.Fatal("live held inode was reused")
	}
	nextID, e := o.Run(ctx, TaskKey{"identity", "t2", "claim"}, next)
	if nextID == "" || !errors.Is(e, resource.ErrUnavailable) {
		t.Fatalf("fresh endpoint refused: %q %v", nextID, e)
	}
	taskMust(t, o.Close())
	if _, e = hold.Stat(); !errors.Is(e, os.ErrClosed) {
		t.Fatal("owner left its identity descriptor open", e)
	}
	if _, e = next.Broker.Stat(); e != nil {
		t.Fatal("owner closed the caller's descriptor", e)
	}
	taskMust(t, o.Close())
}
