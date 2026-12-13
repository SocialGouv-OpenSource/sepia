//go:build linux && amd64

package product

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/resource"
	"sepia/carrier/sessiond"
	"strings"
	"testing"
	"time"
)

// The explicitly built capsule contains Node and a synthetic writer, not pi.
// This qualifies native owner composition; no provider/model behavior is claimed.
func taskRuntime(t *testing.T) (*capsule.Archive, *immutable.Executable) {
	t.Helper()
	name := os.Getenv("SEPIA_TEST_TASK_ARCHIVE")
	init := os.Getenv("SEPIA_TEST_TASK_INIT")
	if name == "" || init == "" || os.Getenv("SEPIA_TEST_CGROUP") == "" {
		t.Skip("requires the explicit GIT2-A native fixture and delegated cgroup")
	}
	var receipt struct {
		SHA256          string
		Size, DataBytes int64
		Entries         int
	}
	data, e := os.ReadFile(name + ".json")
	taskMust(t, e)
	taskMust(t, json.Unmarshal(data, &receipt))
	sum, e := hex.DecodeString(receipt.SHA256)
	taskMust(t, e)
	if len(sum) != 32 {
		t.Fatal("fixture digest")
	}
	var hash [32]byte
	copy(hash[:], sum)
	archive, e := capsule.Snapshot(taskOpen(t, name), hash, receipt.Size, capsule.Limits{Entries: receipt.Entries, Bytes: receipt.DataBytes, Depth: 64})
	taskMust(t, e)
	t.Cleanup(func() { taskMust(t, archive.Close()) })
	body, e := os.ReadFile(init)
	taskMust(t, e)
	image, e := immutable.Seal(taskOpen(t, init), sha256.Sum256(body), int64(len(body)))
	taskMust(t, e)
	t.Cleanup(func() { taskMust(t, image.Close()) })
	return archive, image
}

func TestTaskOwnerLiveWritersAreIndependentAndCancellationSettles(t *testing.T) {
	archive, image := taskRuntime(t)
	v, root := taskVault(t)
	source := taskDir(t)
	taskMust(t, os.WriteFile(filepath.Join(source, "shared.txt"), []byte("seed"), 0600))
	taskMust(t, os.WriteFile(filepath.Join(source, ".git"), []byte("gitdir: /host/common"), 0600))
	parent := taskOpen(t, os.Getenv("SEPIA_TEST_CGROUP"))
	o, e := NewTaskOwner(v, parent, taskOpen(t, source), []string{"shared.txt"}, 2, resource.Limits{MemoryBytes: 1 << 30, Pids: 256, CPUQuotaMicros: 200000})
	taskMust(t, e)
	t.Cleanup(func() { taskMust(t, o.Close()) })
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	aCtx, aCancel := context.WithCancel(ctx)
	defer aCancel()
	type execution struct {
		key    TaskKey
		spec   Spec
		output *os.File
		done   chan error
	}
	makeRun := func(role string) *execution {
		spec := taskSpec(t)
		spec.Runtime = archive
		spec.InitImage = image
		spec.Limit = 30 * time.Second
		spec.Args = []string{role, source}
		output, e := os.CreateTemp(taskDir(t), "output")
		taskMust(t, e)
		t.Cleanup(func() { output.Close() })
		spec.Stdout = output
		spec.Stderr = output
		return &execution{TaskKey{"native-run", "t-" + role, "claim-" + role}, spec, output, make(chan error, 1)}
	}
	a, b := makeRun("a"), makeRun("b")
	launch := func(run *execution, ctx context.Context) {
		go func() { _, e := o.Run(ctx, run.key, run.spec); run.done <- e }()
	}
	launch(a, aCtx)
	launch(b, ctx)
	waitReady := func(run *execution) {
		t.Helper()
		deadline := time.NewTimer(15 * time.Second)
		defer deadline.Stop()
		ticker := time.NewTicker(20 * time.Millisecond)
		defer ticker.Stop()
		for {
			data, e := os.ReadFile(run.output.Name())
			taskMust(t, e)
			if len(data) > 16<<10 {
				t.Fatal("unbounded fixture output")
			}
			if strings.Contains(string(data), "\"ready\"") {
				var facts struct {
					Before                              string
					HostVisible, Git, Sibling, Readonly bool
				}
				taskMust(t, json.Unmarshal([]byte(strings.Split(string(data), "\n")[0]), &facts))
				if facts.Before != "seed" || facts.HostVisible || facts.Git || facts.Sibling || !facts.Readonly {
					t.Fatalf("boundary failed: %s", data)
				}
				return
			}
			select {
			case e := <-run.done:
				t.Fatalf("worker ended before readiness: %v %s", e, data)
			case <-deadline.C:
				t.Fatalf("worker not ready: %s", data)
			case <-ticker.C:
			}
		}
	}
	waitReady(a)
	waitReady(b)
	// Follow only the two exact native receipts, never inventory host processes.
	aggregate := ""
	for _, run := range []*execution{a, b} {
		id, e := taskID(run.key)
		taskMust(t, e)
		body, e := os.ReadFile(filepath.Join(root, "slots", id, "control", "active"))
		taskMust(t, e)
		var proof resource.Receipt
		taskMust(t, json.Unmarshal(body, &proof))
		path := filepath.Dir(proof.Path)
		if filepath.Base(proof.Path) != "product-"+id || filepath.Dir(path) != parent.Name() || !strings.HasPrefix(filepath.Base(path), "tasks-") {
			t.Fatal("worker escaped aggregate budget", proof.Path)
		}
		if aggregate != "" && aggregate != path {
			t.Fatal("different aggregate budgets")
		}
		aggregate = path
		events, e := os.ReadFile(filepath.Join(proof.Path, "cgroup.events"))
		taskMust(t, e)
		if !strings.Contains(string(events), "populated 1\n") {
			t.Fatal("worker leaf not populated")
		}
	}
	for name, want := range map[string]string{"memory.max": "1073741824\n", "memory.swap.max": "0\n", "pids.max": "256\n", "cpu.max": "200000 100000\n"} {
		body, e := os.ReadFile(filepath.Join(aggregate, name))
		taskMust(t, e)
		if string(body) != want {
			t.Fatalf("aggregate %s missing: %q", name, body)
		}
	}

	if _, e := o.Release(ctx, a.key, ""); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal("running task released", e)
	}
	if _, e := o.Run(ctx, TaskKey{"native-run", "t-c", "claim-c"}, taskSpec(t)); !errors.Is(e, sessiond.ErrCapacity) {
		t.Fatal("capacity admitted a third", e)
	}
	aCancel()
	select {
	case e := <-a.done:
		if !errors.Is(e, context.Canceled) {
			t.Fatal("cancelled attempt reported success", e)
		}
	case <-ctx.Done():
		t.Fatal("cancel did not settle")
	}
	select {
	case e := <-b.done:
		t.Fatal("sibling stopped with cancelled task", e)
	default:
	}
	taskMust(t, os.WriteFile(filepath.Join(b.spec.Broker.Name(), "proceed"), []byte("go"), 0600))
	select {
	case e := <-b.done:
		taskMust(t, e)
	case <-ctx.Done():
		t.Fatal("sibling did not finish")
	}
	for _, run := range []*execution{a, b} {
		seen, e := o.Inspect(ctx, run.key)
		taskMust(t, e)
		if seen.Reservations[0].State != "idle" {
			t.Fatal("completion before cleanup", seen)
		}
		id, e := taskID(run.key)
		taskMust(t, e)
		body, e := os.ReadFile(filepath.Join(root, "slots", id, "control", "workspace", "current", "shared.txt"))
		taskMust(t, e)
		role := strings.TrimPrefix(run.key.Task, "t-")
		if string(body) != role {
			t.Fatalf("task snapshot overwritten: %q", body)
		}
		if _, e := os.Stat(filepath.Join(root, "slots", id, "control", "active")); !os.IsNotExist(e) {
			t.Fatal("native reservation still active", e)
		}
		_, e = o.Release(ctx, run.key, seen.Reservations[0].Revision)
		taskMust(t, e)
		archived, e := o.Inspect(ctx, run.key)
		taskMust(t, e)
		_, e = o.DeleteArchive(ctx, run.key, archived.Reservations[0].Revision)
		taskMust(t, e)
	}
	body, e := os.ReadFile(filepath.Join(source, "shared.txt"))
	taskMust(t, e)
	if string(body) != "seed" {
		t.Fatal("source modified")
	}
	taskMust(t, o.Close())
	seen, e := v.Manage(ctx, "list", "", "")
	taskMust(t, e)
	if len(seen.Reservations) != 0 || seen.ChargedBytes != 0 {
		t.Fatal("cleanup retained reservations", seen)
	}
}

func TestTaskOwnerLiveCleanupRetainsExactLeaf(t *testing.T) {
	name := os.Getenv("SEPIA_TEST_CGROUP")
	if name == "" {
		t.Skip("requires explicitly delegated disposable cgroup")
	}
	v, _ := taskVault(t)
	parent := taskOpen(t, name)
	source := taskOpen(t, taskDir(t))
	o, e := NewTaskOwner(v, parent, source, nil, 1, resource.Limits{MemoryBytes: 128 << 20, Pids: 64, CPUQuotaMicros: 100000})
	taskMust(t, e)
	t.Cleanup(func() { taskMust(t, o.Close()) })
	key := TaskKey{"cleanup", "t1", "claim"}
	id, e := taskID(key)
	taskMust(t, e)
	lease, created, e := v.AcquireFresh(id)
	taskMust(t, e)
	if !created {
		t.Fatal("fixture did not reserve")
	}
	defer lease.Close()
	record := &taskRecord{running: true}
	o.tasks[id] = record
	o.admitted = 1
	leaf, e := o.pool.NewLeaf("product-"+id, resource.Limits{MemoryBytes: 64 << 20, Pids: 32, CPUQuotaMicros: 100000})
	taskMust(t, e)
	t.Cleanup(func() { taskMust(t, leaf.Close()) })
	body, e := leaf.Receipt()
	taskMust(t, e)
	var proof resource.Receipt
	taskMust(t, json.Unmarshal(body, &proof))
	held, e := os.OpenRoot(proof.Path)
	taskMust(t, e)
	defer held.Close()
	taskMust(t, held.Mkdir("obstruction", 0700))
	defer held.Remove("obstruction")
	// This empty child makes the kernel refuse the exact leaf's rmdir, without a
	// process or active session marker. It exercises the real Close failure path.
	e = o.settle(record, lease, leaf, nil)
	if e == nil || record.leaf != leaf || !record.cleanupUncertain {
		t.Fatal("failed leaf capability lost", e)
	}
	seen, e := o.Inspect(context.Background(), key)
	taskMust(t, e)
	if seen.Reservations[0].State != "recovery" {
		t.Fatal("uncertain leaf presented as idle")
	}
	if _, e = o.Release(context.Background(), key, seen.Reservations[0].Revision); !errors.Is(e, sessiond.ErrRecovery) {
		t.Fatal("uncertain leaf refunded", e)
	}
	if e = o.Close(); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal("owner forgot retained leaf", e)
	}
	taskMust(t, held.Remove("obstruction"))
	taskMust(t, o.RetryCleanup(context.Background(), key))
	if _, e = os.Stat(proof.Path); !os.IsNotExist(e) {
		t.Fatal("exact leaf was not retired", e)
	}
	seen, e = o.Inspect(context.Background(), key)
	taskMust(t, e)
	if seen.Reservations[0].State != "idle" {
		t.Fatal("retry did not settle")
	}
	_, e = o.Release(context.Background(), key, seen.Reservations[0].Revision)
	taskMust(t, e)
	seen, e = o.Inspect(context.Background(), key)
	taskMust(t, e)
	_, e = o.DeleteArchive(context.Background(), key, seen.Reservations[0].Revision)
	taskMust(t, e)
	taskMust(t, o.Close())
}
