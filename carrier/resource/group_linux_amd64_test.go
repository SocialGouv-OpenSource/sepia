//go:build linux && amd64

package resource

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

var budget = Limits{MemoryBytes: 64 << 20, Pids: 32, CPUQuotaMicros: 10000}

func TestResourceRejectsOrdinaryDirectoryAndInvalidBudgets(t *testing.T) {
	root, e := os.Open(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer root.Close()
	for _, name := range []string{"worker", "../escape", "", "a/b"} {
		group, e := New(root, name, budget)
		if group != nil {
			group.Close()
		}
		if !errors.Is(e, ErrUnavailable) {
			t.Fatalf("ordinary filesystem admitted: %v", e)
		}
	}
	if e := (&Group{}).Start(exec.Command("/bin/true"), func(c *exec.Cmd) error { return c.Start() }); !errors.Is(e, ErrUnavailable) {
		t.Fatal("zero group admitted")
	}
}

func TestResourceLiveBudgetsAndAtomicPlacement(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	if os.Getenv("SEPIA_RESOURCE_SUPERVISED") != "1" {
		// Bound clone/exec too: a deadline started after Start cannot cover it.
		exe, e := os.Executable()
		if e != nil {
			t.Fatal(e)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, exe, "-test.run=^TestResourceLiveBudgetsAndAtomicPlacement$")
		cmd.Env = []string{"SEPIA_TEST_CGROUP=" + parent, "SEPIA_RESOURCE_SUPERVISED=1", "GOMAXPROCS=2"}
		pidfd := -1
		cmd.SysProcAttr = &syscall.SysProcAttr{
			Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWPID, PidFD: &pidfd,
			UidMappings:                []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}},
			GidMappings:                []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}},
			GidMappingsEnableSetgroups: false,
		}
		defer func() {
			if pidfd >= 0 {
				syscall.Close(pidfd)
			}
		}()
		// A stable handle to our namespace init, never a reusable numeric PID.
		// Killing this init also tears down its descendants in that namespace.
		cmd.Cancel = func() error {
			if pidfd < 0 {
				return ErrUnavailable
			}
			_, _, e := syscall.RawSyscall6(424, uintptr(pidfd), uintptr(syscall.SIGKILL), 0, 0, 0, 0)
			if e != 0 {
				return e
			}
			return nil
		}
		cmd.WaitDelay = time.Second
		if out, e := cmd.CombinedOutput(); e != nil {
			t.Fatalf("quota supervisor: %v %s", e, out)
		}
		return
	}
	held, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	for _, kind := range []string{"placement", "pids", "memory", "cpu"} {
		t.Run(kind, func(t *testing.T) {
			name := "worker-" + kind
			group, e := New(held, name, budget)
			if e != nil {
				t.Fatal(e)
			}
			t.Cleanup(func() {
				if e := group.Close(); e != nil {
					t.Errorf("group cleanup: %v", e)
				}
			})
			root := filepath.Join(parent, name)
			for file, want := range map[string]string{"memory.max": "67108864", "memory.swap.max": "0", "memory.oom.group": "1", "pids.max": "32", "cpu.max": "10000 100000"} {
				b, e := os.ReadFile(filepath.Join(root, file))
				if e != nil || strings.TrimSpace(string(b)) != want {
					t.Fatalf("%s is not %s: %v", file, want, e)
				}
			}
			exe, e := os.Executable()
			if e != nil {
				t.Fatal(e)
			}
			output, e := os.CreateTemp(t.TempDir(), "child-")
			if e != nil {
				t.Fatal(e)
			}
			defer output.Close()
			cmd := exec.Command(exe, "-test.run=^TestResourceChild$")
			cmd.Env = []string{"SEPIA_RESOURCE_CHILD=" + kind}
			cmd.Dir = "/"
			cmd.Stdout = output
			cmd.Stderr = output
			if e := group.Start(cmd, func(c *exec.Cmd) error { return c.Start() }); e != nil {
				t.Fatal(e)
			}
			done := make(chan error, 1)
			go func() { done <- cmd.Wait() }()
			var wait error
			select {
			case wait = <-done:
			case <-time.After(12 * time.Second):
				cmd.Process.Kill()
				<-done
				t.Fatal("bounded quota helper timed out")
			}
			b, e := os.ReadFile(output.Name())
			if e != nil {
				t.Fatal(e)
			}
			switch kind {
			case "placement":
				var observed struct {
					Membership string `json:"membership"`
				}
				decode := json.NewDecoder(strings.NewReader(string(b))).Decode(&observed)
				want := "0::" + strings.TrimPrefix(root, "/sys/fs/cgroup")
				if wait != nil || decode != nil || !strings.Contains("\n"+observed.Membership+"\n", "\n"+want+"\n") {
					t.Fatalf("child was not born in budget: %s %v", b, wait)
				}
			case "pids":
				events, eventErr := os.ReadFile(filepath.Join(root, "pids.events"))
				if eventErr != nil || counter(string(events), "max") < 1 {
					t.Fatalf("no cgroup pids denial: %v", eventErr)
				}
				if wait != nil || !strings.Contains(string(b), "pids-denied") {
					t.Fatalf("process limit did not deny: %s %v", b, wait)
				}
			case "memory":
				events, e := os.ReadFile(filepath.Join(root, "memory.events"))
				if e != nil || counter(string(events), "oom_kill") < 1 || counter(string(events), "oom_group_kill") < 1 || wait == nil {
					t.Fatalf("no bounded OOM kill: %s %v %v", events, e, wait)
				}
			case "cpu":
				stat, e := os.ReadFile(filepath.Join(root, "cpu.stat"))
				if e != nil || wait != nil {
					t.Fatalf("cpu helper: %v %v", e, wait)
				}
				throttled := false
				for _, line := range strings.Split(string(stat), "\n") {
					if strings.HasPrefix(line, "nr_throttled ") {
						n, _ := strconv.Atoi(strings.TrimPrefix(line, "nr_throttled "))
						throttled = n > 0
					}
				}
				if !throttled {
					t.Fatal("CPU budget never throttled")
				}
			}
			if e := group.Start(exec.Command("/bin/true"), func(c *exec.Cmd) error { return c.Start() }); e == nil {
				t.Fatal("one-shot group reused")
			}
			if e := group.Close(); e != nil {
				t.Fatal(e)
			}
			if _, e := os.Stat(root); !os.IsNotExist(e) {
				t.Fatal("empty group not removed")
			}
		})
	}
}

func TestResourceChild(t *testing.T) {
	kind := os.Getenv("SEPIA_RESOURCE_CHILD")
	if kind == "" {
		return
	}
	switch kind {
	case "placement":
		b, e := os.ReadFile("/proc/self/cgroup")
		if e != nil {
			os.Exit(31)
		}
		json.NewEncoder(os.Stdout).Encode(map[string]string{"membership": strings.TrimSpace(string(b))})
	case "pids":
		children := []*exec.Cmd{}
		denied := false
		for i := 0; i < 64; i++ {
			c := exec.Command("/bin/sleep", "2")
			c.Env = []string{}
			if e := c.Start(); e != nil {
				denied = errors.Is(e, syscall.EAGAIN) && len(children) > 0
				break
			}
			children = append(children, c)
		}
		for _, c := range children {
			c.Process.Kill()
			c.Wait()
		}
		if !denied {
			os.Exit(32)
		}
		os.Stdout.WriteString("pids-denied\n")
	case "memory":
		held := [][]byte{}
		for i := 0; i < 256; i++ {
			b := make([]byte, 1<<20)
			for at := 0; at < len(b); at += 4096 {
				b[at] = 1
			}
			held = append(held, b)
		}
		runtime.KeepAlive(held)
		os.Exit(33)
	case "cpu":
		until := time.Now().Add(time.Second)
		var n uint64
		for time.Now().Before(until) {
			for i := 0; i < 10000; i++ {
				n += uint64(i)
			}
		}
		runtime.KeepAlive(n)
	default:
		os.Exit(34)
	}
	_ = syscall.Getpid()
}

func counter(text, key string) int64 {
	for _, line := range strings.Split(text, "\n") {
		fields := strings.Fields(line)
		if len(fields) == 2 && fields[0] == key {
			n, _ := strconv.ParseInt(fields[1], 10, 64)
			return n
		}
	}
	return 0
}

func TestResourceLiveRefusesChangedAndFrozenBudgets(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	held, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	for _, kind := range []string{"changed", "frozen"} {
		t.Run(kind, func(t *testing.T) {
			group, e := New(held, "refuse-"+kind, budget)
			if e != nil {
				t.Fatal(e)
			}
			defer group.Close()
			file, value := "pids.max", "33"
			if kind == "frozen" {
				file, value = "cgroup.freeze", "1"
				defer write(group.root, file, "0")
			}
			if e := write(group.root, file, value); e != nil {
				t.Fatal(e)
			}
			called := false
			e = group.Start(exec.Command("/bin/true"), func(*exec.Cmd) error { called = true; return errors.New("test refusal") })
			if e == nil || called {
				t.Fatal("changed or frozen budget reached clone")
			}
		})
	}
}

func TestResourceLiveRestoresBorrowedCommandAttributes(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	held, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	group, e := New(held, "attributes", budget)
	if e != nil {
		t.Fatal(e)
	}
	defer group.Close()
	attrs := &syscall.SysProcAttr{Setpgid: true}
	cmd := exec.Command("/bin/true")
	cmd.SysProcAttr = attrs
	for i := 0; i < 2; i++ {
		called := false
		e := group.Start(cmd, func(c *exec.Cmd) error {
			called = true
			if c.SysProcAttr == attrs || !c.SysProcAttr.UseCgroupFD || !c.SysProcAttr.Setpgid {
				t.Fatal("attributes were not privately composed")
			}
			return errors.New("before clone")
		})
		if e == nil || !called {
			t.Fatal("failed launch did not remain retryable")
		}
		if cmd.SysProcAttr != attrs || attrs.UseCgroupFD {
			t.Fatal("borrowed cgroup descriptor escaped into caller attrs")
		}
	}
}

func TestResourceLiveFailedAllocationCleansNewLeaf(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	held, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	var before syscall.Rlimit
	if e := syscall.Getrlimit(syscall.RLIMIT_NOFILE, &before); e != nil {
		t.Fatal(e)
	}
	limited := before
	limited.Cur = 64
	if before.Cur < limited.Cur {
		limited.Cur = before.Cur
	}
	if e := syscall.Setrlimit(syscall.RLIMIT_NOFILE, &limited); e != nil {
		t.Fatal(e)
	}
	opened := []*os.File{}
	restore := func() {
		for _, f := range opened {
			f.Close()
		}
		opened = nil
		syscall.Setrlimit(syscall.RLIMIT_NOFILE, &before)
	}
	defer restore()
	for i := 0; i < 128; i++ {
		f, e := os.Open("/dev/null")
		if errors.Is(e, syscall.EMFILE) {
			break
		}
		if e != nil {
			t.Fatal(e)
		}
		opened = append(opened, f)
	}
	if len(opened) < 3 {
		t.Fatal("descriptor fixture could not reserve three slots")
	}
	for i := 0; i < 3; i++ {
		at := len(opened) - 1
		opened[at].Close()
		opened = opened[:at]
	}
	group, e := New(held, "allocation", budget)
	restore()
	if group != nil {
		defer group.Close()
	}
	if !errors.Is(e, syscall.EMFILE) {
		t.Fatalf("post-creation descriptor exhaustion not exercised: %v", e)
	}
	if _, err := os.Stat(filepath.Join(parent, "allocation")); !os.IsNotExist(err) {
		t.Fatalf("known-no-child failure left unowned leaf: %v", err)
	}
	retry, e := New(held, "allocation", budget)
	if e != nil {
		t.Fatal(e)
	}
	if e := retry.Close(); e != nil {
		t.Fatal(e)
	}
}

func TestResourceLiveIgnoresRestrictiveUmaskForOwnedLeaf(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	held, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	previous := syscall.Umask(0777)
	group, e := New(held, "umask", budget)
	syscall.Umask(previous)
	if group != nil {
		defer group.Close()
	}
	if e != nil {
		t.Fatal(e)
	}
	info, e := os.Stat(filepath.Join(parent, "umask"))
	if e != nil || info.Mode().Perm() != 0700 {
		t.Fatal("new leaf mode not normalized")
	}
}

func TestResourceLiveRetainsPopulatedLeaf(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	held, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	group, e := New(held, "busy", budget)
	if e != nil {
		t.Fatal(e)
	}
	defer group.Close()
	cmd := exec.Command("/bin/sleep", "1")
	cmd.Env = []string{}
	if e := group.Start(cmd, func(c *exec.Cmd) error { return c.Start() }); e != nil {
		t.Fatal(e)
	}
	defer func() { cmd.Process.Kill(); cmd.Wait() }()
	if e := group.Close(); !errors.Is(e, ErrBusy) {
		t.Fatalf("populated leaf not retained: %v", e)
	}
	if e := cmd.Wait(); e != nil {
		t.Fatal(e)
	}
	if e := group.Close(); e != nil {
		t.Fatal(e)
	}
}

func TestResourceLiveRejectsInvalidBudgetsAndExistingNames(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("requires an explicitly delegated disposable test cgroup")
	}
	// Own the observation subtree so other test packages using the outer unit
	// cannot create unrelated inotify events in this admission oracle.
	parent = filepath.Join(parent, "admission-case")
	if e := os.Mkdir(parent, 0700); e != nil {
		t.Fatal(e)
	}
	defer os.Remove(parent)
	if e := os.WriteFile(filepath.Join(parent, "cgroup.subtree_control"), []byte("+cpu +memory +pids"), 0600); e != nil {
		t.Fatal(e)
	}
	held, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	watch, e := syscall.InotifyInit1(syscall.IN_NONBLOCK | syscall.IN_CLOEXEC)
	if e != nil {
		t.Fatal(e)
	}
	defer syscall.Close(watch)
	if _, e := syscall.InotifyAddWatch(watch, parent, syscall.IN_CREATE|syscall.IN_DELETE); e != nil {
		t.Fatal(e)
	}
	cases := []Limits{{MemoryBytes: 1 << 20, Pids: 32, CPUQuotaMicros: 10000}, {MemoryBytes: (1 << 40) + 4096, Pids: 32, CPUQuotaMicros: 10000}, {MemoryBytes: (64 << 20) + 1, Pids: 32, CPUQuotaMicros: 10000}, {MemoryBytes: 64 << 20, Pids: 15, CPUQuotaMicros: 10000}, {MemoryBytes: 64 << 20, Pids: 65537, CPUQuotaMicros: 10000}, {MemoryBytes: 64 << 20, Pids: 32, CPUQuotaMicros: 6_400_001}}
	for _, limits := range cases {
		group, e := New(held, "invalid", limits)
		if group != nil {
			group.Close()
		}
		if !errors.Is(e, ErrUnavailable) {
			t.Fatalf("invalid limits accepted: %+v %v", limits, e)
		}
	}
	for _, name := range []string{"", ".", "../escape", "a/b", "Mixed", strings.Repeat("a", 81)} {
		group, e := New(held, name, budget)
		if group != nil {
			group.Close()
		}
		if !errors.Is(e, ErrUnavailable) {
			t.Fatalf("invalid name accepted: %q %v", name, e)
		}
	}
	buffer := make([]byte, 4096)
	if n, e := syscall.Read(watch, buffer); n > 0 || e != syscall.EAGAIN {
		t.Fatalf("invalid admission changed delegation: %d %v", n, e)
	}
	first, e := New(held, "existing", budget)
	if e != nil {
		t.Fatal(e)
	}
	defer first.Close()
	if n, e := syscall.Read(watch, buffer); n <= 0 || e != nil {
		t.Fatalf("creation observer missed positive control: %d %v", n, e)
	}
	other, e := New(held, "existing", budget)
	if other != nil {
		other.Close()
	}
	if !errors.Is(e, ErrUnavailable) {
		t.Fatalf("existing leaf adopted: %v", e)
	}
	if e := first.verify(); e != nil {
		t.Fatal("refusal damaged existing leaf")
	}
}
