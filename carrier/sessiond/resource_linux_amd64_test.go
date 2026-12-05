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
	"testing"
	"time"
)

func TestWorkerEntersBudgetBeforeInitAndRetainsItUntilReap(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	held, e := os.Open(parent)
	must(t, e)
	defer held.Close()
	group, e := resource.New(held, "owned-init", resource.Limits{MemoryBytes: 64 << 20, Pids: 64, CPUQuotaMicros: 10000})
	must(t, e)
	defer group.Close()
	vault, lease := owned(t)
	output, e := os.CreateTemp(t.TempDir(), "membership")
	must(t, e)
	defer output.Close()
	spec := workerSpec(t, "cat /proc/self/cgroup; sleep 60")
	spec.Resources = group
	spec.Stdout = output
	spec.Limit = 10 * time.Second
	worker, e := StartWorker(context.Background(), lease, spec)
	must(t, e)
	defer func() { worker.Stop(); waitWorker(t, worker) }()
	observed := false
	for i := 0; i < 200; i++ {
		b, e := os.ReadFile(output.Name())
		must(t, e)
		if strings.Contains("\n"+strings.TrimSpace(string(b))+"\n", "\n0::"+strings.TrimPrefix(filepath.Join(parent, "owned-init"), "/sys/fs/cgroup")+"\n") {
			observed = true
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !observed {
		t.Fatal("init did not place its program inside its cgroup")
	}
	if _, e := os.Stat(filepath.Join(parent, "owned-init")); e != nil {
		t.Fatalf("live budget was removed: %v", e)
	}
	must(t, worker.Stop())
	result := waitWorker(t, worker)
	if result.Err != nil {
		t.Fatal(result.Err)
	}
	if _, e := os.Stat(filepath.Join(parent, "owned-init")); !os.IsNotExist(e) {
		t.Fatal("reap left budget behind")
	}
	next, e := OpenTranscript(vault, sessionA)
	must(t, e)
	next.Close()
}

func TestWorkerInvalidBudgetNeverStartsAndRollsBackReservation(t *testing.T) {
	root, lease := owned(t)
	canary := filepath.Join(t.TempDir(), "started")
	spec := workerSpec(t, "touch "+canary)
	spec.Resources = &resource.Group{}
	worker, e := StartWorker(context.Background(), lease, spec)
	if worker != nil {
		worker.Stop()
		waitWorker(t, worker)
	}
	if !errors.Is(e, resource.ErrUnavailable) {
		t.Fatalf("invalid budget admitted: %v", e)
	}
	if _, e := os.Stat(canary); !os.IsNotExist(e) {
		t.Fatal("program ran before budget admission")
	}
	next, e := OpenTranscript(root, sessionA)
	must(t, e)
	next.Close()
}

func TestWorkerResourceCleanupFailureRetainsReservationUntilRetry(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	held, e := os.Open(parent)
	must(t, e)
	defer held.Close()
	group, e := resource.New(held, "cleanup-init", resource.Limits{MemoryBytes: 64 << 20, Pids: 64, CPUQuotaMicros: 10000})
	must(t, e)
	defer group.Close()
	vault, lease := owned(t)
	spec := workerSpec(t, "sleep 60")
	spec.Resources = group
	worker, e := StartWorker(context.Background(), lease, spec)
	must(t, e)
	defer func() { worker.Stop(); waitWorker(t, worker); worker.RetryCleanup() }()
	original := filepath.Join(parent, "cleanup-init")
	retained := filepath.Join(original, "retained")
	// An empty child keeps removal of our private leaf from succeeding after
	// reap. Removing only this fixture child makes the same cleanup retryable.
	must(t, os.Mkdir(retained, 0700))
	defer os.Remove(retained)
	must(t, worker.Stop())
	x := waitWorker(t, worker)
	if !errors.Is(x.Err, ErrCleanup) {
		t.Fatalf("resource cleanup error lost: %+v", x)
	}
	if _, e := lease.control.Stat("active"); e != nil {
		t.Fatalf("recovery marker lost: %v", e)
	}
	if e := lease.Close(); !errors.Is(e, ErrBusy) {
		t.Fatalf("lease released too early: %v", e)
	}
	other, e := OpenTranscript(vault, sessionA)
	if other != nil {
		other.Close()
	}
	if !errors.Is(e, ErrBusy) {
		t.Fatalf("reservation released: %v", e)
	}
	must(t, os.Remove(retained))
	must(t, worker.RetryCleanup())
	if _, e := os.Stat(original); !os.IsNotExist(e) {
		t.Fatalf("budget remains after retry: %v", e)
	}
	next, e := OpenTranscript(vault, sessionA)
	must(t, e)
	next.Close()
}

func TestWorkerCanceledBudgetInputsCanAlwaysBeClosedAndRecreated(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	held, e := os.Open(parent)
	must(t, e)
	defer held.Close()
	for _, during := range []bool{false, true} {
		t.Run(fmt.Sprint(during), func(t *testing.T) {
			vault, lease := owned(t)
			limits := resource.Limits{MemoryBytes: 64 << 20, Pids: 64, CPUQuotaMicros: 10000}
			group, e := resource.New(held, "canceled-init", limits)
			must(t, e)
			defer group.Close()
			spec := workerSpec(t, "exit 0")
			spec.Resources = group
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			if !during {
				cancel()
			}
			worker, e := startWorker(ctx, lease, spec, func(f *os.File) error { cancel(); return f.Sync() })
			if worker != nil {
				worker.Stop()
				waitWorker(t, worker)
				worker.RetryCleanup()
				t.Fatal("unexpected retained worker")
			}
			if !errors.Is(e, context.Canceled) {
				t.Fatalf("cancellation lost: %v", e)
			}
			must(t, group.Close())
			must(t, lease.Close())
			next, e := OpenTranscript(vault, sessionA)
			must(t, e)
			next.Close()
			retry, e := resource.New(held, "canceled-init", limits)
			must(t, e)
			must(t, retry.Close())
		})
	}
}
