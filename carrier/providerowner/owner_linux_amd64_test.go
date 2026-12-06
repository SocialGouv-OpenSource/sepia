//go:build linux && amd64

package providerowner

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sepia/carrier/resource"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestProviderOwnerKernelBudgetAndNativeDeadline(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("owned cgroup required")
	}
	f, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	probe := filepath.Join(t.TempDir(), "namespace-probe")
	build := exec.Command("cc", "../../test/fixtures/provider-namespace-probe.c", "-o", probe)
	if output, e := build.CombinedOutput(); e != nil {
		t.Fatalf("namespace probe compile: %v %s", e, output)
	}
	for _, mode := range []string{"limits", "busy"} {
		t.Run(mode, func(t *testing.T) {
			input, e := os.Open(os.DevNull)
			if e != nil {
				t.Fatal(e)
			}
			defer input.Close()
			out, e := os.Create(filepath.Join(t.TempDir(), "out"))
			if e != nil {
				t.Fatal(e)
			}
			defer out.Close()
			exe, e := os.Executable()
			if e != nil {
				t.Fatal(e)
			}
			limit := 2 * time.Second
			if mode == "busy" {
				limit = 300 * time.Millisecond
			}
			started := time.Now()
			e = Run(context.Background(), f, exe, []string{"-test.run=^TestProviderOwnerFixture$", "namespace-probe=" + probe, mode}, input, out, limit)
			if mode == "limits" && e != nil {
				t.Fatal(e)
			}
			if mode == "busy" && !errors.Is(e, context.DeadlineExceeded) {
				t.Fatal("native deadline", e)
			}
			if time.Since(started) > 5*time.Second {
				t.Fatal("deadline stalled")
			}
			body, e := os.ReadFile(out.Name())
			if e != nil {
				t.Fatal(e)
			}
			var result struct {
				Path             string
				Limits           []string
				Writable         bool
				PID              int
				Capabilities     map[string]string
				NamespaceMounted bool
				NamespaceError   string
			}
			if json.Unmarshal(body, &result) != nil {
				t.Fatalf("missing bounded child evidence %q", body)
			}
			if result.PID != 1 {
				t.Fatal("provider is not its namespace init")
			}
			for _, key := range []string{"CapInh:", "CapPrm:", "CapEff:", "CapBnd:", "CapAmb:"} {
				if result.Capabilities[key] != "0000000000000000" {
					t.Fatal(key, result.Capabilities[key])
				}
			}
			if result.Capabilities["NoNewPrivs:"] != "1" {
				t.Fatal("capabilities can be regained")
			}
			if result.NamespaceMounted || result.NamespaceError != "1" {
				t.Fatal("provider namespace policy bypassed", result.NamespaceMounted, result.NamespaceError)
			}
			if result.Writable {
				t.Fatal("provider can rewrite its own kernel limits")
			}
			want := []string{"536870912", "0", "64", "100000 100000"}
			if strings.Join(result.Limits, ",") != strings.Join(want, ",") {
				t.Fatal(result.Limits)
			}
			if _, e = os.Stat(result.Path); !os.IsNotExist(e) {
				t.Fatal("provider budget not collected", e)
			}
		})
	}
}
func TestProviderOwnerFixture(t *testing.T) {
	if len(os.Args) < 2 {
		return
	}
	mode := os.Args[len(os.Args)-1]
	if mode != "limits" && mode != "busy" && mode != "descendant" {
		return
	}
	if os.Getpid() == 1 {
		if PrepareInit() != nil {
			os.Exit(5)
		}
	}
	body, e := os.ReadFile("/proc/self/cgroup")
	if e != nil {
		os.Exit(2)
	}
	var path string
	for _, line := range strings.Split(string(body), "\n") {
		if strings.HasPrefix(line, "0::") {
			path = "/sys/fs/cgroup" + strings.TrimPrefix(line, "0::")
		}
	}
	var limits []string
	for _, name := range []string{"memory.max", "memory.swap.max", "pids.max", "cpu.max"} {
		b, e := os.ReadFile(filepath.Join(path, name))
		if e != nil {
			os.Exit(3)
		}
		limits = append(limits, strings.TrimSpace(string(b)))
	}
	if mode == "descendant" {
		child := exec.Command(os.Args[0], "-test.run=^TestProviderOwnerFixture$", "busy")
		if child.Start() != nil {
			os.Exit(4)
		}
	}
	writable := false
	probe, e := os.OpenFile(filepath.Join(path, "memory.max"), os.O_WRONLY, 0)
	if e == nil {
		writable = true
		probe.Close()
	}
	capabilities := map[string]string{}
	status, e := os.ReadFile("/proc/self/status")
	if e != nil {
		os.Exit(6)
	}
	for _, line := range strings.Split(string(status), "\n") {
		fields := strings.Fields(line)
		if len(fields) == 2 {
			switch fields[0] {
			case "CapInh:", "CapPrm:", "CapEff:", "CapBnd:", "CapAmb:", "NoNewPrivs:":
				capabilities[fields[0]] = fields[1]
			}
		}
	}

	var namespaceView struct {
		Mounted, Writable bool
		Error             string
	}
	for _, arg := range os.Args {
		if !strings.HasPrefix(arg, "namespace-probe=") {
			continue
		}
		command := exec.Command(strings.TrimPrefix(arg, "namespace-probe="))
		command.Env = []string{}
		body, e := command.Output()
		if e != nil || json.Unmarshal(body, &namespaceView) != nil {
			os.Exit(8)
		}
		writable = writable || namespaceView.Writable
	}
	json.NewEncoder(os.Stdout).Encode(struct {
		Path             string
		Limits           []string
		Writable         bool
		PID              int
		Capabilities     map[string]string
		NamespaceMounted bool
		NamespaceError   string
	}{path, limits, writable, os.Getpid(), capabilities, namespaceView.Mounted, namespaceView.Error})
	if mode == "busy" || mode == "descendant" {
		for {
		}
	}
	os.Exit(0)
}

func TestProviderOwnerDeathFixture(t *testing.T) {
	if len(os.Args) < 2 || !strings.HasPrefix(os.Args[len(os.Args)-1], "owner=") {
		return
	}
	parent, e := os.Open(strings.TrimPrefix(os.Args[len(os.Args)-1], "owner="))
	if e != nil {
		os.Exit(2)
	}
	defer parent.Close()
	input, e := os.Open(os.DevNull)
	if e != nil {
		os.Exit(2)
	}
	defer input.Close()
	e = Run(context.Background(), parent, os.Args[0], []string{"-test.run=^TestProviderOwnerFixture$", "descendant"}, input, os.Stdout, 10*time.Second)
	if e != nil {
		os.Exit(3)
	}
	os.Exit(0)
}
func TestProviderNativeOwnerDeathLeavesNoRunnableDescendants(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("owned cgroup required")
	}
	exe, e := os.Executable()
	if e != nil {
		t.Fatal(e)
	}
	child := exec.Command(exe, "-test.run=^TestProviderOwnerDeathFixture$", "owner="+parent)
	child.Env = []string{}
	stdout, e := child.StdoutPipe()
	if e != nil {
		t.Fatal(e)
	}
	if e = child.Start(); e != nil {
		t.Fatal(e)
	}
	defer child.Process.Kill()
	line, e := bufio.NewReader(stdout).ReadBytes('\n')
	if e != nil {
		t.Fatal(e)
	}
	var result struct{ Path string }
	if json.Unmarshal(line, &result) != nil || filepath.Dir(result.Path) != parent || !strings.HasPrefix(filepath.Base(result.Path), "provider-") {
		t.Fatal("unowned evidence")
	}
	info, e := os.Stat(result.Path)
	if e != nil {
		t.Fatal(e)
	}
	st := info.Sys().(*syscall.Stat_t)
	proof, _ := json.Marshal(resource.Receipt{Version: 1, Path: result.Path, Device: uint64(st.Dev), Inode: st.Ino})
	t.Cleanup(func() {
		os.WriteFile(filepath.Join(result.Path, "cgroup.kill"), []byte("1"), 0600)
		for i := 0; i < 100; i++ {
			if resource.Reconcile(proof, filepath.Base(result.Path)) == nil {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Error("own fixture cleanup incomplete")
	})
	if e = child.Process.Kill(); e != nil {
		t.Fatal(e)
	}
	child.Wait()
	for i := 0; i < 100; i++ {
		body, _ := os.ReadFile(filepath.Join(result.Path, "cgroup.events"))
		if strings.Contains(string(body), "populated 0") {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal(fmt.Sprintf("native owner death retained descendants in its own budget"))
}

func TestProviderInitRefusesOrdinaryProcess(t *testing.T) {
	if os.Getpid() == 1 {
		t.Fatal("test must have an external owner")
	}
	if !errors.Is(PrepareInit(), ErrRefused) {
		t.Fatal("init accepted without private PID namespace")
	}
}
