//go:build linux && amd64

package sessiond

import (
	"archive/tar"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/resource"
	"sepia/carrier/workerpolicy"
)

func runtimeArchive(t *testing.T) *capsule.Archive {
	t.Helper()
	name := os.Getenv("SEPIA_TEST_RUNTIME_ARCHIVE")
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if name == "" || parent == "" {
		t.Skip("requires an explicitly built capsule and disposable cgroup delegation")
	}
	manifest, e := os.ReadFile(name + ".json")
	must(t, e)
	var receipt struct {
		SHA256    string
		Size      int64
		DataBytes int64
		Entries   int
	}
	must(t, json.Unmarshal(manifest, &receipt))
	digest, e := hex.DecodeString(receipt.SHA256)
	must(t, e)
	if len(digest) != 32 {
		t.Fatal("manifest digest")
	}
	var expected [32]byte
	copy(expected[:], digest)
	f, e := os.Open(name)
	must(t, e)
	defer f.Close()
	archive, e := capsule.Snapshot(f, expected, receipt.Size, capsule.Limits{Entries: receipt.Entries, Bytes: receipt.DataBytes, Depth: 64})
	must(t, e)
	t.Cleanup(func() { must(t, archive.Close()) })
	return archive
}

func runtimeFixture(t *testing.T) (*capsule.Archive, *immutable.Executable, *resource.Group) {
	t.Helper()
	archive := runtimeArchive(t)
	init := initBinary(t)
	body, e := os.ReadFile(init)
	must(t, e)
	source, e := os.Open(init)
	must(t, e)
	defer source.Close()
	image, e := immutable.Seal(source, sha256.Sum256(body), int64(len(body)))
	must(t, e)
	t.Cleanup(func() { must(t, image.Close()) })
	return archive, image, runtimeGroup(t)
}

func runtimeGroup(t *testing.T) *resource.Group {
	t.Helper()
	directory, e := os.Open(os.Getenv("SEPIA_TEST_CGROUP"))
	must(t, e)
	defer directory.Close()
	group, e := resource.New(directory, "runtime-capsule", resource.Limits{MemoryBytes: 512 << 20, Pids: 128, CPUQuotaMicros: 200000})
	must(t, e)
	t.Cleanup(func() { must(t, group.Close()) })
	return group
}

func TestRuntimeCapsuleIsReadOnlyAndDelegatesOnlyAssignedSocket(t *testing.T) {
	archive, image, group := runtimeFixture(t)
	_, lease := owned(t)
	pair, e := syscall.Socketpair(syscall.AF_UNIX, syscall.SOCK_STREAM|syscall.SOCK_CLOEXEC, 0)
	must(t, e)
	host := os.NewFile(uintptr(pair[0]), "host-model")
	defer host.Close()
	guest := os.NewFile(uintptr(pair[1]), "guest-model")
	defer guest.Close()
	filter, write, e := os.Pipe()
	must(t, e)
	defer filter.Close()
	_, e = write.Write(workerpolicy.Filter())
	must(t, e)
	must(t, write.Close())
	output, e := os.CreateTemp(t.TempDir(), "stdout")
	must(t, e)
	defer output.Close()
	hidden := filepath.Join(t.TempDir(), "host-canary")
	must(t, os.WriteFile(hidden, []byte("synthetic host data"), 0600))
	hiddenJSON, _ := json.Marshal(hidden)
	code := `const fs=require('node:fs'),net=require('node:net'),cp=require('node:child_process');
const refusal=f=>{try{f();return 'allowed'}catch(e){return e.code}};
const facts={write:refusal(()=>fs.writeFileSync('/opt/sepia/node','changed')),chmod:refusal(()=>fs.chmodSync('/opt/sepia/node',0o777)),root:refusal(()=>fs.writeFileSync('/new','changed')),hidden:fs.existsSync(` + string(hiddenJSON) + `),status:fs.readFileSync('/proc/self/status','utf8').split('\n').filter(x=>/^(CapEff|NoNewPrivs|Seccomp):/.test(x))};
facts.tools=[['/opt/sepia/bin/rg',['--version']],['/opt/sepia/bin/fd',['--version']],['/bin/bash',['-c','printf shell-ok']],['/usr/bin/git',['hash-object','--stdin']],['/usr/bin/env',['/bin/bash','-c','printf env-ok']]].map(([p,a])=>cp.execFileSync(p,a,{input:'',encoding:'utf8'}).trim());
facts.directories=fs.readdirSync('/proc/self/fd').filter(n=>+n>2).filter(n=>{try{return fs.fstatSync(+n).isDirectory()}catch{return false}});
const inet=net.createServer();inet.once('error',e=>{facts.inet=e.code;const model=new net.Socket({fd:3,readable:true,writable:true});model.write('request');model.once('data',data=>{facts.model=data.toString();model.end();console.log(JSON.stringify(facts))})});inet.listen(0,'127.0.0.1');`
	args := []string{"--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL", "--new-session", "--die-with-parent", "--clearenv", "--ro-bind", runtimeMount, "/", "--proc", "/proc", "--dev", "/dev", "--size", "16777216", "--tmpfs", "/tmp", "--seccomp", "4", "--setenv", "HOME", "/home/worker", "--setenv", "PATH", "/opt/sepia/bin:/bin:/usr/bin", "--", "/opt/sepia/node", "-e", code}
	spec := WorkerSpec{Runtime: archive, RuntimeBytes: 512 << 20, InitImage: image, Resources: group, Program: "/libexec/bwrap", Args: args, Files: []*os.File{guest, filter}, Stdout: output, Stderr: output, Limit: 45 * time.Second}
	worker, e := StartWorker(context.Background(), lease, spec)
	must(t, e)
	defer func() {
		worker.Stop()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		worker.Wait(ctx)
	}()
	guest.Close()
	done := make(chan error, 1)
	go func() {
		defer host.Close()
		buffer := make([]byte, 7)
		_, err := io.ReadFull(host, buffer)
		if err == nil && string(buffer) != "request" {
			err = errors.New("unexpected model request")
		}
		if err == nil {
			_, err = host.Write([]byte("scoped response"))
		}
		done <- err
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	exit, e := worker.Wait(ctx)
	must(t, e)
	body, e := os.ReadFile(output.Name())
	must(t, e)
	if exit.Code != 0 || exit.Err != nil {
		t.Fatalf("runtime exit %+v: %s", exit, body)
	}
	select {
	case err := <-done:
		must(t, err)
	default:
		t.Fatal("model exchange incomplete")
	}
	var facts struct {
		Write, Chmod, Root, Inet, Model string
		Hidden                          bool
		Directories                     []string
		Status                          []string
		Tools                           []string
	}
	must(t, json.Unmarshal(body, &facts))
	if facts.Write != "EROFS" || facts.Chmod != "EROFS" || facts.Root != "EROFS" || facts.Hidden || facts.Inet != "EPERM" || facts.Model != "scoped response" || len(facts.Directories) != 0 {
		t.Fatalf("boundary failed: %s", body)
	}
	if len(facts.Tools) != 5 || !strings.HasPrefix(facts.Tools[0], "ripgrep ") || !strings.HasPrefix(facts.Tools[1], "fd ") || facts.Tools[2] != "shell-ok" || facts.Tools[3] != "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391" || facts.Tools[4] != "env-ok" {
		t.Fatalf("runtime tools: %v", facts.Tools)
	}
	if !strings.Contains(strings.Join(facts.Status, "\n"), "NoNewPrivs:\t1") {
		t.Fatal("no_new_privs absent")
	}
}

func TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem(t *testing.T) {
	if validSpec(WorkerSpec{Runtime: &capsule.Archive{}, Init: "/host/init", Program: "/libexec/bwrap", Limit: time.Second}) {
		t.Fatal("unsealed runtime init admitted")
	}
	if validSpec(WorkerSpec{Runtime: &capsule.Archive{}, InitImage: &immutable.Executable{}, Program: "/libexec/bwrap", Limit: time.Second}) {
		t.Fatal("runtime without quota admitted")
	}

	valid := WorkerSpec{Runtime: &capsule.Archive{}, InitImage: &immutable.Executable{}, Resources: &resource.Group{}, Program: "/libexec/bwrap", Limit: time.Second}
	if !validSpec(valid) {
		t.Fatal("complete runtime specification refused")
	}
	for _, bad := range []WorkerSpec{
		{Runtime: valid.Runtime, Resources: valid.Resources, Init: "/host/init", Program: valid.Program, Limit: time.Second},
		{Runtime: valid.Runtime, InitImage: valid.InitImage, Program: valid.Program, Limit: time.Second},
		{Runtime: valid.Runtime, InitImage: valid.InitImage, Resources: valid.Resources, Program: "/host/bwrap", Limit: time.Second},
		{Init: "/host/init", Program: "/host/bwrap", RuntimeBytes: 1 << 20, Limit: time.Second},
		{Init: "/host/init", Program: capsuleEntry, Limit: time.Second},
	} {
		if validSpec(bad) {
			t.Fatal("incomplete runtime admitted", bad)
		}
	}
	for _, size := range []int64{0, (1 << 20) - 1, (1 << 20) + 1, (2 << 30) + 4096} {
		if runtimeSize(size) {
			t.Fatal("invalid tmpfs ceiling admitted")
		}
	}
	if !runtimeSize(1<<20) || !runtimeSize(2<<30) {
		t.Fatal("valid tmpfs ceilings rejected")
	}
	if _, _, e := prepareRuntime(nil); e == nil {
		t.Fatal("runtime mount outside init admitted")
	}
}

// A small sealed image exercises both mounts even when the test capsule
// itself contains no language servers. Reuse its validated static launcher.
func mountFixture(t *testing.T, archive *capsule.Archive) *capsule.Archive {
	t.Helper()
	fd, err := archive.Descriptor()
	must(t, err)
	defer fd.Close()
	reader := tar.NewReader(fd)
	var body bytes.Buffer
	w := tar.NewWriter(&body)
	for _, name := range []string{"libexec/", "opt/", "opt/sepia/", "opt/sepia/libexec/", "opt/sepia/libexec/gopls/"} {
		must(t, w.WriteHeader(&tar.Header{Name: name, Typeflag: tar.TypeDir, Mode: 0555, Format: tar.FormatUSTAR}))
	}
	for {
		h, err := reader.Next()
		must(t, err)
		if h.Name == "libexec/bwrap" {
			must(t, w.WriteHeader(h))
			_, err = io.Copy(w, reader)
			must(t, err)
			break
		}
	}
	must(t, w.Close())
	path := filepath.Join(t.TempDir(), "mount.tar")
	must(t, os.WriteFile(path, body.Bytes(), 0600))
	source, err := os.Open(path)
	must(t, err)
	defer source.Close()
	fixture, err := capsule.Snapshot(source, sha256.Sum256(body.Bytes()), int64(body.Len()), capsule.Limits{Entries: 8, Bytes: 16 << 20, Depth: 8})
	must(t, err)
	t.Cleanup(func() { must(t, fixture.Close()) })
	return fixture
}

// Exercise the trusted init mount before bubblewrap can impose its own ro-bind.
func TestRuntimeMountIsReadOnlyBeforeLauncher(t *testing.T) {
	if os.Getenv("SEPIA_RUNTIME_MOUNT_HELPER") == "1" {
		if os.Getpid() != 1 {
			t.Fatal("helper lacks PID namespace")
		}
		must(t, syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, ""))
		at := -1
		for i, word := range os.Args {
			if word == "--" {
				at = i
				break
			}
		}
		if at < 0 {
			t.Fatal("missing metadata")
		}
		program, args, err := prepareRuntime(os.Args[at+1:])
		mode := os.Getenv("SEPIA_MOUNT_CASE")
		if mode == "detached" {
			if !errors.Is(err, ErrUnsafe) {
				t.Fatal("task mount accepted without workspace", err)
			}
			return
		}
		must(t, err)
		_, statErr := os.Stat("/mnt/opt/sepia/libexec/gopls")
		if mode == "task" {
			if !errors.Is(statErr, os.ErrNotExist) {
				t.Fatal("task mounted language assets", statErr)
			}
		} else {
			must(t, statErr)
		}
		if mode != "ordinary" {
			if len(args) == 0 || args[0] != workspaceWord {
				t.Fatal("workspace metadata lost")
			}
			args = args[1:]
		}
		if program != "/mnt/libexec/bwrap" || len(args) != 1 || args[0] != "sentinel" {
			t.Fatal("launcher selection", program, args)
		}
		for _, err := range []error{os.WriteFile("/mnt/new", []byte("x"), 0600), os.Chmod("/mnt/libexec/bwrap", 0777), os.Remove("/mnt/libexec/bwrap")} {
			if !errors.Is(err, syscall.EROFS) {
				t.Fatalf("mount permitted mutation: %v", err)
			}
		}
		var st syscall.Stat_t
		if err := syscall.Fstat(4, &st); !errors.Is(err, syscall.EBADF) {
			t.Fatal("archive descriptor remained open", err)
		}
		return
	}
	fixture := mountFixture(t, runtimeArchive(t))
	for _, mode := range []string{"ordinary", "workspace", "task", "detached"} {
		t.Run(mode, func(t *testing.T) {
			group := runtimeGroup(t)
			spec := WorkerSpec{Runtime: fixture, RuntimeBytes: 512 << 20}
			if mode != "ordinary" {
				spec.Workspace = &WorkspaceRun{lease: &TranscriptLease{}}
				if mode != "workspace" {
					spec.Workspace.lease.task = "task-test"
				}
			}
			args, fd, err := runtimeArguments(spec)
			must(t, err)
			defer fd.Close()
			dummy, err := os.Open(os.DevNull)
			must(t, err)
			defer dummy.Close()
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			if mode == "task" || mode == "workspace" {
				args = append(args, workspaceWord)
			}
			command := exec.CommandContext(ctx, os.Args[0], append([]string{"-test.run=^TestRuntimeMountIsReadOnlyBeforeLauncher$", "--"}, append(args, "sentinel")...)...)
			command.Env = []string{"SEPIA_RUNTIME_MOUNT_HELPER=1", "SEPIA_MOUNT_CASE=" + mode}
			command.ExtraFiles = []*os.File{dummy, fd}
			command.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWPID | syscall.CLONE_NEWNS, UidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}}, GidMappingsEnableSetgroups: false}
			output, err := os.CreateTemp(t.TempDir(), "mount-output")
			must(t, err)
			defer output.Close()
			command.Stdout = output
			command.Stderr = output
			must(t, group.Start(command, (*exec.Cmd).Start))
			if err := command.Wait(); err != nil {
				body, _ := os.ReadFile(output.Name())
				t.Fatalf("mount helper: %v: %s", err, body)
			}
		})
	}
}
