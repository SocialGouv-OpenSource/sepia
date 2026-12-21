//go:build linux && amd64

package product

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sepia/carrier/capsule"
	"sepia/carrier/sandbox"
	"sepia/carrier/sessiond"
	"sepia/carrier/transcriptstore"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestControllerTaskPreviewIsReadOnly(t *testing.T) {
	for _, item := range []struct {
		op, action string
		allowed    bool
	}{
		{"task-review", "review", true}, {"task-review", "apply", false}, {"task-review", "undo", false}, {"task-review", "paths", false}, {"run", "review", false}, {"checkpoint", "review", false},
	} {
		body, _ := json.Marshal(map[string]any{"Version": 1, "Operation": item.op, "Action": item.action, "Preview": map[string]string{"File": "ref", "Cursor": "cursor"}})
		r, err := DecodeControl(bytes.NewReader(body))
		if (err == nil) != item.allowed || item.allowed && (r.Preview == nil || r.Preview.File != "ref" || r.Preview.Cursor != "cursor") {
			t.Fatal(item, err)
		}
	}
	if _, err := DecodeControl(strings.NewReader(`{"Version":1,"Operation":"task-review","Action":"review","Preview":{"Path":"file"}}`)); err == nil {
		t.Fatal("accepted a path")
	}
}

func TestControllerTaskBlocksUseDedicatedEnvelope(t *testing.T) {
	for _, item := range []struct {
		op, action string
		expected   bool
	}{
		{"task-review", "review", true}, {"task-review", "apply", true}, {"task-review", "undo", true},
		{"task-review", "paths", false}, {"run", "apply", false}, {"tasks", "review", false}, {"checkpoint", "review", false},
	} {
		body, _ := json.Marshal(map[string]any{"Version": 1, "Operation": item.op, "Action": item.action, "Blocks": map[string]any{"File": "ref", "Indices": []int{1, 5}, "Peer": map[string]string{"File": "other"}}})
		r, err := DecodeControl(bytes.NewReader(body))
		if (err == nil) != item.expected || item.expected && (r.Blocks == nil || r.Blocks.File != "ref" || len(r.Blocks.Indices) != 2 || r.Blocks.Indices[1] != 5 || r.Blocks.Peer == nil || r.Blocks.Peer.File != "other") {
			t.Fatal(item, err)
		}
	}
	for _, raw := range []string{
		`"Blocks":{"Path":"code.txt"}`, `"Blocks":{"Patch":"x"}`, `"Blocks":{"Indices":[0.5]}`, `"Blocks":{"Peer":{"Path":"code.txt"}}`,
		`"Blocks":{"File":"ref"},"Preview":{"File":"ref"}`,
	} {
		if _, err := DecodeControl(strings.NewReader(`{"Version":1,"Operation":"task-review","Action":"review",` + raw + `}`)); err == nil {
			t.Fatal("mixed or open action", raw)
		}
	}
}

func TestControllerPacketIsBoundedAndClosed(t *testing.T) {
	good := `{"Version":1,"Operation":"provision"}`
	if _, err := DecodeControl(strings.NewReader(good)); err != nil {
		t.Fatal(err)
	}
	if request, err := DecodeControl(strings.NewReader(`{"Version":1,"Operation":"run","Resume":true,"Args":["--mode","json","-p"]}`)); err != nil || !request.Resume {
		t.Fatal("the resume flag of a run was not read")
	}
	for _, body := range []string{"", `{`, good + ` {}`, `{"Version":2,"Operation":"run"}`, `{"Version":1,"Operation":"shell"}`, `{"Version":1,"Operation":"run","Unknown":true}`, good + strings.Repeat(" ", 2<<20+1)} {
		if _, err := DecodeControl(strings.NewReader(body)); err == nil {
			t.Fatal("bad packet admitted")
		}
	}
	for _, field := range []string{"Selection", "Args"} {
		r := map[string]any{"Version": 1, "Operation": "run", field: make([]string, map[string]int{"Selection": 4097, "Args": 129}[field])}
		body, _ := json.Marshal(r)
		if _, err := DecodeControl(bytes.NewReader(body)); err == nil {
			t.Fatal("unbounded field")
		}
	}
	for _, field := range []string{"Settings", "Models", "Profiles"} {
		r := map[string]any{"Version": 1, "Operation": "run", field: strings.Repeat("x", map[string]int{"Settings": 1<<20 + 1, "Models": 256<<10 + 1, "Profiles": 512<<10 + 1}[field])}
		body, _ := json.Marshal(r)
		if _, err := DecodeControl(bytes.NewReader(body)); err == nil {
			t.Fatal("unbounded config")
		}
	}
}
func TestControllerPublicConfigIsAnonymousAndSealed(t *testing.T) {
	f, err := publicFile(`{"public":true}`)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err = f.WriteString("overwrite"); !errors.Is(err, syscall.EPERM) {
		t.Fatal("mutable configuration", err)
	}
	info, err := f.Stat()
	if err != nil || info.Mode().Perm() != 0400 {
		t.Fatal("config executable/shared", err)
	}
	data, err := os.ReadFile("/proc/self/fd/" + strconv.FormatUint(uint64(f.Fd()), 10))
	if err != nil || string(data) != `{"public":true}` {
		t.Fatal("config bytes", err)
	}
}
func TestControllerProvisionsCatalogAndRevalidatesSource(t *testing.T) {
	vault := t.TempDir()
	project := t.TempDir()
	os.Chmod(vault, 0700)
	r := ControlRequest{Version: 1, Operation: "provision", Vault: vault, Project: project, ID: "controller_slot_01", Policy: sessiond.ProvisionLimits{Slots: 2, Bytes: 1 << 20, Entries: 100, Transcript: transcriptstore.Limits{Bytes: 64, FileBytes: 32, Files: 2}, Workspace: sandbox.Limits{Bytes: 4096, Entries: 4, Depth: 2}}}
	binding, err := Control(context.Background(), r, nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if binding.Sessions != filepath.Join(vault, "slots", r.ID, "data") || binding.Project != project || binding.ID != r.ID || binding.Version != 1 {
		t.Fatal("wrong binding")
	}
	if _, err = Control(context.Background(), r, nil, nil, nil); err != nil {
		t.Fatal("resume", err)
	}
	r.Project = t.TempDir()
	if _, err = Control(context.Background(), r, nil, nil, nil); err == nil {
		t.Fatal("slot reassigned")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err = Control(ctx, r, nil, nil, nil); !errors.Is(err, context.Canceled) {
		t.Fatal("cancelled provision")
	}
}
func TestControllerRefusesArtifactTypesBeforeOpening(t *testing.T) {
	root := t.TempDir()
	file := filepath.Join(root, "source")
	if err := os.WriteFile(file, []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	a := Artifact{Path: file, SHA256: strings.Repeat("0", 64), Size: 1}
	f, _, err := artifactInput(a)
	if err != nil {
		t.Fatal(err)
	}
	f.Close()
	for _, kind := range []string{"link", "fifo", "directory", "size", "digest", "relative"} {
		t.Run(kind, func(t *testing.T) {
			bad := a
			switch kind {
			case "link":
				bad.Path = filepath.Join(root, "link")
				os.Symlink(file, bad.Path)
			case "fifo":
				bad.Path = filepath.Join(root, "fifo")
				syscall.Mkfifo(bad.Path, 0600)
			case "directory":
				bad.Path = root
			case "size":
				bad.Size = 2
			case "digest":
				bad.SHA256 = "bad"
			case "relative":
				bad.Path = "relative"
			}
			if f, _, err := artifactInput(bad); err == nil {
				f.Close()
				t.Fatal("unsafe artifact")
			}
		})
	}
}

func TestControllerRejectsNoncanonicalInputs(t *testing.T) {
	for _, path := range []string{"relative", "/", "/tmp/../tmp", "/tmp/\x00", "/tmp/\n"} {
		if absolute(path) {
			t.Fatal("unsafe path", path)
		}
	}
	root := t.TempDir()
	link := filepath.Join(root, "link")
	os.Symlink(root, link)
	for _, path := range []string{link, filepath.Join(root, "absent")} {
		if f, e := directoryInput(path); e == nil {
			f.Close()
			t.Fatal("unsafe directory")
		}
	}
	empty := filepath.Join(root, "empty")
	os.WriteFile(empty, nil, 0600)
	huge := filepath.Join(root, "huge")
	os.WriteFile(huge, nil, 0600)
	if err := os.Truncate(huge, 1<<30+1); err != nil {
		t.Fatal(err)
	}
	small := filepath.Join(root, "small")
	os.WriteFile(small, []byte("x"), 0600)
	for _, change := range []Artifact{{Path: empty, SHA256: strings.Repeat("0", 64), Size: 0}, {Path: huge, SHA256: strings.Repeat("0", 64), Size: 1<<30 + 1}, {Path: small, SHA256: "00", Size: 1}} {
		if f, _, e := artifactInput(change); e == nil {
			f.Close()
			t.Fatal("unsafe metadata")
		}
	}

}
func TestControllerReturnsOnlyFixedFailureCodes(t *testing.T) {
	for _, tc := range []struct {
		err  error
		code string
	}{{sessiond.ErrStale, "CHANGED"}, {errors.Join(transcriptstore.ErrQuota, sessiond.ErrCleanup), "RECOVERY"}, {transcriptstore.ErrQuota, "CAPACITY"}, {transcriptstore.ErrRecovery, "RECOVERY"}, {sessiond.ErrCapacity, "CAPACITY"}, {sessiond.ErrBusy, "BUSY"}, {sessiond.ErrRecovery, "RECOVERY"}, {sessiond.ErrCleanup, "RECOVERY"}, {ErrAbsent, "ABSENT"}, {&controlFailure{"RESUME", ErrAbsent}, "ABSENT"}, {errors.New("private synthetic detail"), "REFUSED"}, {&controlFailure{"RUNTIME", errors.New("private")}, "RUNTIME"}} {
		if ControlCode(tc.err) != "SEPIA_CONTROLLER_"+tc.code {
			t.Fatal("failure code")
		}
	}
}

func TestControllerBusyPrecedesRuntimeCopy(t *testing.T) {
	vault, project := t.TempDir(), t.TempDir()
	if err := os.Chmod(vault, 0700); err != nil {
		t.Fatal(err)
	}
	policy := sessiond.ProvisionLimits{Slots: 2, Bytes: 1 << 20, Entries: 100, Transcript: transcriptstore.Limits{Bytes: 64, FileBytes: 32, Files: 2}, Workspace: sandbox.Limits{Bytes: 4096, Entries: 4, Depth: 2}}
	pool, err := sessiond.OpenVault(vault, policy)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	lease, err := pool.Acquire("controller_busy_01")
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	request := ControlRequest{Version: 1, Operation: "run", Vault: vault, Project: project, ID: "controller_busy_01", Policy: policy}
	// The absent runtime must never be reached while another worker owns this slot.
	if _, err = Control(context.Background(), request, nil, nil, nil); !errors.Is(err, sessiond.ErrBusy) {
		t.Fatalf("runtime reached before admission: %v", err)
	}
	if err = lease.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err = Control(context.Background(), request, nil, nil, nil); err == nil || errors.Is(err, sessiond.ErrBusy) {
		t.Fatalf("artifact refusal lost after release: %v", err)
	}
}

func TestControllerResumeNeedsItsTranscriptUnderAdmission(t *testing.T) {
	vault, project := t.TempDir(), t.TempDir()
	if err := os.Chmod(vault, 0700); err != nil {
		t.Fatal(err)
	}
	policy := sessiond.ProvisionLimits{Slots: 4, Bytes: 8 << 20, Entries: 400, Transcript: transcriptstore.Limits{Bytes: 64, FileBytes: 32, Files: 4}, Workspace: sandbox.Limits{Bytes: 4096, Entries: 4, Depth: 2}}
	run := func(id string, resume bool, args []string) ControlRequest {
		if _, err := Control(context.Background(), ControlRequest{Version: 1, Operation: "provision", Vault: vault, Project: project, ID: id, Policy: policy}, nil, nil, nil); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(filepath.Join(vault, "slots", id, "data"), 0700); err != nil {
			t.Fatal(err)
		}
		return ControlRequest{Version: 1, Operation: "run", Resume: resume, Vault: vault, Project: project, ID: id, Policy: policy, Args: args}
	}
	session := func(name string) []string {
		return []string{"--mode", "json", "-p", "--session-dir", "/session", "--session", "/session/" + name}
	}
	// A transcript that is not there is refused as absent, before the runtime is asked for, and the refusal frees the slot.
	request := run("controller_resume_01", true, session("current.jsonl"))
	transcript := filepath.Join(vault, "slots", "controller_resume_01", "data", "current.jsonl")
	for i := 1; i <= 2; i++ {
		if _, err := Control(context.Background(), request, nil, nil, nil); !errors.Is(err, ErrAbsent) || ControlCode(err) != "SEPIA_CONTROLLER_ABSENT" {
			t.Fatalf("resume %d of an absent transcript: %v", i, err)
		}
	}
	// A folder, a link to a file of the same directory and a link out of it, in the place of the
	// transcript, are no transcript.
	if err := os.WriteFile(filepath.Join(filepath.Dir(transcript), "real.jsonl"), []byte("{}\n"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, made := range []func() error{
		func() error { return os.Mkdir(transcript, 0700) },
		func() error { return os.Symlink("real.jsonl", transcript) },
		func() error { return os.Symlink(filepath.Join(t.TempDir(), "elsewhere"), transcript) },
	} {
		if err := os.Remove(transcript); err != nil && !errors.Is(err, os.ErrNotExist) {
			t.Fatal(err)
		}
		if err := made(); err != nil {
			t.Fatal(err)
		}
		if _, err := Control(context.Background(), request, nil, nil, nil); !errors.Is(err, ErrAbsent) {
			t.Fatalf("a folder or a link resumed as a transcript: %v", err)
		}
	}
	if err := os.Remove(transcript); err != nil {
		t.Fatal(err)
	}
	// Words that name no single session of the mount are unsafe, refused before any look for the
	// file: no transcript stands, so a look would answer absent.
	for _, args := range [][]string{
		{"--mode", "json", "-p"},
		append(session("current.jsonl"), session("other.jsonl")...),
		{"--mode", "json", "-p", "--session", "/elsewhere/current.jsonl"},
		{"--mode", "json", "-p", "--session", "/session/a/b.jsonl"},
		append([]string{"--mode", "json", "-p"}, append([]string{"--"}, session("current.jsonl")...)...),
	} {
		request.Args = args
		if _, err := Control(context.Background(), request, nil, nil, nil); !errors.Is(err, sessiond.ErrUnsafe) {
			t.Fatalf("resume of words naming no single session: %v", err)
		}
	}
	// A transcript that stands there is resumed: the run goes on to ask for its runtime.
	if err := os.WriteFile(transcript, []byte("{}\n"), 0600); err != nil {
		t.Fatal(err)
	}
	request.Args = session("current.jsonl")
	if _, err := Control(context.Background(), request, nil, nil, nil); err == nil || errors.Is(err, ErrAbsent) {
		t.Fatalf("a standing transcript refused as absent, or run without a runtime: %v", err)
	}
	// A creation asks for no transcript: the same words, no transcript, without the resume.
	if err := os.Remove(transcript); err != nil {
		t.Fatal(err)
	}
	creation := run("controller_resume_02", false, session("current.jsonl"))
	if _, err := Control(context.Background(), creation, nil, nil, nil); err == nil || errors.Is(err, ErrAbsent) {
		t.Fatalf("a creation asked for a transcript: %v", err)
	}
}
func TestControllerSharedRuntimeRequiresSealsAndReusesBacking(t *testing.T) {
	path := os.Getenv("SEPIA_TEST_SESSION_CAPSULE")
	if path == "" {
		t.Skip("requires synthetic runtime capsule")
	}
	source, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer source.Close()
	info, err := source.Stat()
	if err != nil {
		t.Fatal(err)
	}
	hash := sha256.New()
	if _, err = io.Copy(hash, source); err != nil {
		t.Fatal(err)
	}
	var sum [32]byte
	copy(sum[:], hash.Sum(nil))
	artifact := Artifact{Path: sharedRuntimePath, SHA256: fmt.Sprintf("%x", sum), Size: info.Size()}
	limits := capsule.Limits{Entries: 65536, Bytes: 1 << 30, Depth: 64}
	if got, e := sealedRuntime(source, artifact, limits); e == nil {
		got.Close()
		t.Fatal("unsealed runtime admitted")
	}
	original, e := capsule.Snapshot(source, sum, info.Size(), limits)
	if e != nil {
		t.Fatal(e)
	}
	defer original.Close()
	held, e := original.Descriptor()
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	shared, e := sealedRuntime(held, artifact, limits)
	if e != nil {
		t.Fatal(e)
	}
	defer shared.Close()
	borrowed, e := shared.Descriptor()
	if e != nil {
		t.Fatal(e)
	}
	defer borrowed.Close()
	before, _ := held.Stat()
	after, _ := borrowed.Stat()
	if !os.SameFile(before, after) {
		t.Fatal("sealed runtime copied")
	}
	for _, change := range []Artifact{{SHA256: "00", Size: artifact.Size}, {SHA256: strings.Repeat("0", 64), Size: artifact.Size}, {SHA256: artifact.SHA256, Size: 0}, {SHA256: artifact.SHA256, Size: 1<<30 + 1}, {SHA256: artifact.SHA256, Size: artifact.Size - 1}} {
		if got, e := sealedRuntime(held, change, limits); e == nil {
			got.Close()
			t.Fatal("wrong shared identity admitted")
		}
	}
	pipe, writer, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	writer.Close()
	defer pipe.Close()
	fifoPath := filepath.Join(t.TempDir(), "runtime-fifo")
	if err := syscall.Mkfifo(fifoPath, 0600); err != nil {
		t.Fatal(err)
	}
	fifo, err := os.OpenFile(fifoPath, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer fifo.Close()
	for _, probe := range []struct {
		file   *os.File
		reject bool
	}{{held, false}, {source, true}, {pipe, true}, {fifo, true}} {
		metadata, _ := json.Marshal(struct {
			Artifact Artifact
			Limits   capsule.Limits
			Reject   bool
		}{artifact, limits, probe.reject})
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestControllerSharedRuntimeNamespaceHelper$", "-test.v")
		cmd.Env = []string{"SEPIA_TEST_SHARED_RUNTIME=" + string(metadata)}
		cmd.ExtraFiles = []*os.File{probe.file}
		cmd.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS | syscall.CLONE_NEWPID, UidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}}, GidMappingsEnableSetgroups: false}
		out, err := cmd.CombinedOutput()
		cancel()
		if err != nil {
			t.Fatalf("shared namespace probe: %v %s", err, out)
		}
	}
	if _, e := held.Stat(); e != nil {
		t.Fatal("borrowed source consumed", e)
	}
}

func TestControllerSharedRuntimeNamespaceHelper(t *testing.T) {
	text := os.Getenv("SEPIA_TEST_SHARED_RUNTIME")
	if text == "" {
		t.Skip("owned namespace helper")
	}
	var probe struct {
		Artifact Artifact
		Limits   capsule.Limits
		Reject   bool
	}
	if os.Getpid() != 1 || json.Unmarshal([]byte(text), &probe) != nil {
		t.Fatal("invalid helper")
	}
	if syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, "") != nil || syscall.Mount("proc", "/proc", "proc", syscall.MS_NOSUID|syscall.MS_NODEV|syscall.MS_NOEXEC, "") != nil {
		t.Fatal("private proc mount")
	}
	shared, err := runtimeInput(probe.Artifact, probe.Limits)
	if probe.Reject {
		if err == nil {
			shared.Close()
			t.Fatal("unsealed descriptor path admitted")
		}
		return
	}
	if err != nil {
		t.Fatal("sealed descriptor path refused", err)
	}
	defer shared.Close()
	borrowed, err := shared.Descriptor()
	if err != nil {
		t.Fatal(err)
	}
	defer borrowed.Close()
	before, err := os.Stat(sharedRuntimePath)
	if err != nil {
		t.Fatal(err)
	}
	after, err := borrowed.Stat()
	if err != nil || !os.SameFile(before, after) {
		t.Fatal("fixed descriptor backing copied")
	}
}
