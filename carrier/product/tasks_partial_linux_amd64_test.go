//go:build linux && amd64

package product

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sepia/carrier/sandbox"
	"sepia/carrier/sessiond"
	"sepia/carrier/transcriptstore"
	"sync"
	"syscall"
	"testing"
	"time"
)

type taskObservedContext struct {
	context.Context
	once    sync.Once
	checked chan struct{}
}

func (c *taskObservedContext) Err() error {
	e := c.Context.Err()
	c.once.Do(func() { close(c.checked) })
	return e
}
func TestTaskCancellationWhileWaitingForAdmission(t *testing.T) {
	o, root := taskFixture(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	observed := &taskObservedContext{Context: ctx, checked: make(chan struct{})}
	done := make(chan error, 1)
	spec := taskSpec(t)
	o.mu.Lock()
	go func() { _, e := o.Run(observed, TaskKey{"r", "t1", "c"}, spec); done <- e }()
	<-observed.checked
	cancel()
	o.mu.Unlock()
	select {
	case e := <-done:
		if !errors.Is(e, context.Canceled) {
			t.Fatal(e)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("cancelled admission hung")
	}
	names, e := os.ReadDir(filepath.Join(root, "slots"))
	taskMust(t, e)
	if len(names) != 0 {
		t.Fatal("cancelled waiter charged a slot")
	}
}

func TestTaskPartialAdmissionRetainsIdentity(t *testing.T) {
	if os.Getenv("SEPIA_TASK_PARTIAL_CHILD") != "1" {
		executable, e := os.Executable()
		taskMust(t, e)
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		command := exec.CommandContext(ctx, executable, "-test.run=^TestTaskPartialAdmissionRetainsIdentity$", "-test.v")
		command.Env = []string{"SEPIA_TASK_PARTIAL_CHILD=1", "GOMAXPROCS=2", "TMPDIR=" + os.TempDir()}
		command.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS | syscall.CLONE_NEWPID, UidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}}, GidMappingsEnableSetgroups: false}
		body, e := command.CombinedOutput()
		if e != nil {
			t.Fatalf("partial reservation witness: %v %s", e, body)
		}
		return
	}
	taskMust(t, syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, ""))
	mount := taskDir(t)
	taskMust(t, syscall.Mount("tmpfs", mount, "tmpfs", syscall.MS_NODEV|syscall.MS_NOSUID, "size=1m,nr_inodes=32,mode=0700"))
	defer syscall.Unmount(mount, 0)
	vaultPath := filepath.Join(mount, "vault")
	taskMust(t, os.Mkdir(vaultPath, 0700))
	v, e := sessiond.OpenVault(vaultPath, sessiond.ProvisionLimits{Slots: 2, Bytes: 1 << 20, Entries: 1000, Transcript: transcriptstore.Limits{Bytes: 64, FileBytes: 32, Files: 2}, Workspace: sandbox.Limits{Bytes: 4096, Entries: 8, Depth: 4}})
	taskMust(t, e)
	defer v.Close()
	source := taskOpen(t, taskDir(t))
	o := &TaskOwner{vault: v, parent: source, source: source, capacity: 2, tasks: map[string]*taskRecord{}}
	spec := taskSpec(t)
	key := TaskKey{"partial", "t1", "claim"}
	last := ""
	full := false
	for i := 0; i < 64; i++ {
		name := filepath.Join(mount, fmt.Sprintf("fill-%d", i))
		e := os.WriteFile(name, nil, 0600)
		if errors.Is(e, syscall.ENOSPC) {
			full = true
			break
		}
		taskMust(t, e)
		last = name
	}
	if !full || last == "" {
		t.Fatal("inode quota did not bind")
	}
	taskMust(t, os.Remove(last))
	// One remaining inode: slot mkdir succeeds, control mkdir cannot succeed.
	id, e := o.Run(context.Background(), key, spec)
	if id == "" || !errors.Is(e, syscall.ENOSPC) {
		t.Fatalf("partial admission lost: %q %v", id, e)
	}
	if o.admitted != 1 || o.tasks[id] == nil || !o.tasks[id].cleanupUncertain {
		t.Fatal("partial charge lost")
	}
	if _, e := os.Stat(filepath.Join(vaultPath, "slots", id)); e != nil {
		t.Fatal("partial slot missing", e)
	}
	if _, e := v.Acquire(id); !errors.Is(e, sessiond.ErrUnsafe) {
		t.Fatal("ordinary session adopted incomplete task", e)
	}
	if _, e := o.Run(context.Background(), key, spec); !errors.Is(e, sessiond.ErrBusy) {
		t.Fatal("partial attempt replayed", e)
	}
	if _, e := o.Release(context.Background(), key, ""); !errors.Is(e, sessiond.ErrRecovery) {
		t.Fatal("partial slot silently released", e)
	}
	hold := o.tasks[id].brokerHold
	if hold == nil || hold == spec.Broker {
		t.Fatal("partial admission lost its independent broker hold")
	}
	before, e := spec.Broker.Stat()
	taskMust(t, e)
	taskMust(t, spec.Broker.Close())
	taskMust(t, os.Remove(spec.Broker.Name()))
	after, e := hold.Stat()
	taskMust(t, e)
	if !os.SameFile(before, after) {
		t.Fatal("partial admission lost its endpoint identity")
	}
	taskMust(t, o.Close())
	if _, e = hold.Stat(); !errors.Is(e, os.ErrClosed) {
		t.Fatal("partial identity leaked after owner close", e)
	}
}
