//go:build linux && amd64

package product

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestTaskControlDecode(t *testing.T) {
	key := TaskKey{"run", "t1", "claim"}
	good := TaskCommand{Version: 1, Sequence: 1, Action: "start", Key: key, Start: &TaskStart{Broker: "/tmp/owned", Settings: "{}", Models: "{}", Context: "{}", Language: "fr", LimitMS: 1000}}
	body, _ := json.Marshal(good)
	if _, err := decodeTaskCommand(body); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*TaskCommand){func(c *TaskCommand) { c.Sequence = 0 }, func(c *TaskCommand) { c.Key.Claim = "../foreign" }, func(c *TaskCommand) { c.Start.LimitMS = 0 }, func(c *TaskCommand) { c.Start.Language = "xx" }, func(c *TaskCommand) { c.Data = []byte("unexpected") }, func(c *TaskCommand) { c.Action = "run" }, func(c *TaskCommand) { c.Revision = "x" }} {
		var c TaskCommand
		json.Unmarshal(body, &c)
		change(&c)
		bad, _ := json.Marshal(c)
		if _, err := decodeTaskCommand(bad); err == nil {
			t.Fatalf("accepted mutation %s", bad)
		}
	}
	for _, bad := range [][]byte{append(body, []byte(" {}")...), []byte(`{"Version":1,"Sequence":1,"Action":"stop","Key":{"Run":"run","Task":"t1","Claim":"claim"},"Unknown":true}`)} {
		if _, err := decodeTaskCommand(bad); err == nil {
			t.Fatal("accepted unknown protocol data")
		}
	}
	for _, action := range []string{"input", "eof", "stop", "inspect", "release", "delete-archive", "retry-cleanup"} {
		c := TaskCommand{Version: 1, Sequence: 2, Action: action, Key: key}
		if action == "input" {
			c.Data = []byte("input")
		}
		if action == "release" || action == "delete-archive" {
			c.Revision = strings.Repeat("a", 64)
		}
		b, _ := json.Marshal(c)
		if _, err := decodeTaskCommand(b); err != nil {
			t.Fatal(action, err)
		}
	}
}
func TestTaskControlBounds(t *testing.T) {
	good := TaskCommand{Version: 1, Sequence: 1, Action: "start", Key: TaskKey{"run", "t1", "claim"}, Start: &TaskStart{Broker: "/tmp/owned", Settings: "{}", Models: "{}", Context: "{}", Language: "en", LimitMS: 1000}}
	body, _ := json.Marshal(good)
	changes := []func(*TaskCommand){
		func(c *TaskCommand) { c.Version = 2 }, func(c *TaskCommand) { c.Sequence = 1_000_001 },
		func(c *TaskCommand) { c.Start.Settings = strings.Repeat("a", 1<<20+1) },
		func(c *TaskCommand) { c.Start.Models = strings.Repeat("a", 256<<10+1) },
		func(c *TaskCommand) { c.Start.Profiles = strings.Repeat("a", 512<<10+1) },
		func(c *TaskCommand) { c.Start.Context = "" }, func(c *TaskCommand) { c.Start.Context = strings.Repeat("a", 16385) },
		func(c *TaskCommand) { c.Start.LimitMS = 3_600_001 },
		func(c *TaskCommand) { c.Action = "input"; c.Start = nil; c.Data = make([]byte, 16385) },
		func(c *TaskCommand) { c.Action = "input"; c.Start = nil; c.Data = nil },
		func(c *TaskCommand) { c.Action = "stop"; c.Start = nil; c.Data = []byte("unexpected") },
		func(c *TaskCommand) { c.Action = "release"; c.Start = nil; c.Revision = strings.Repeat("A", 64) },
		func(c *TaskCommand) { c.Action = "release"; c.Start = nil; c.Revision = strings.Repeat("a", 62) },
	}
	for i, change := range changes {
		var c TaskCommand
		json.Unmarshal(body, &c)
		change(&c)
		bad, _ := json.Marshal(c)
		if _, err := decodeTaskCommand(bad); err == nil {
			t.Fatalf("accepted boundary %d", i)
		}
	}
	if _, err := decodeTaskCommand(append(body, []byte(strings.Repeat(" ", taskFrameLimit))...)); err == nil {
		t.Fatal("accepted oversized frame")
	}
}

func TestTaskPipesDrainBeforeReceipt(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	input := make(chan []byte, 1)
	input <- []byte("request")
	close(input)
	spec := Spec{}
	var mu sync.Mutex
	var stdout, stderr []byte
	id, err := taskPipes(ctx, cancel, input, &spec, func(e TaskEvent) bool {
		mu.Lock()
		defer mu.Unlock()
		if e.Kind == "stdout" {
			stdout = append(stdout, e.Data...)
		} else if e.Kind == "stderr" {
			stderr = append(stderr, e.Data...)
		} else {
			t.Error("unexpected event")
		}
		return true
	}, func() (string, error) {
		got, e := io.ReadAll(spec.Stdin)
		if e != nil || string(got) != "request" {
			return "", errors.New("input lost")
		}
		for i := 0; i < 10; i++ {
			if _, e = spec.Stdout.Write([]byte("{\"kind\":\"settled\",\"ok\":true}\n")); e != nil {
				return "", e
			}
		}
		_, e = spec.Stderr.Write([]byte("worker log"))
		return "native-id", e
	})
	if err != nil || id != "native-id" || len(stdout) != 290 || string(stderr) != "worker log" {
		t.Fatalf("drain: id=%s out=%d err=%v", id, len(stdout), err)
	}
}
func TestTaskPipesCancellationDuringDrainIsNotSuccess(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	input := make(chan []byte)
	close(input)
	spec := Spec{}
	_, err := taskPipes(ctx, cancel, input, &spec, func(e TaskEvent) bool { cancel(); return true }, func() (string, error) { _, e := spec.Stdout.Write([]byte("partial")); return "native-id", e })
	if err == nil {
		t.Fatal("canceled output was called complete")
	}
}

func TestTaskContextMountBindsImmutableIdentity(t *testing.T) {
	args := []string{"--unshare-all", "--chdir", "/project", "--", "/bin/worker", "rpc"}
	body := `{"version":1,"name":"task-t1","lease":{"id":"11111111-1111-4111-8111-111111111111"}}`
	file := filepath.Join(t.TempDir(), "task.json")
	if err := os.WriteFile(file, []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
	f, err := os.Open(file)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	mounted, files, err := taskContextMount(args, nil, f)
	if err != nil || len(files) != 1 {
		t.Fatal(err)
	}
	text := strings.Join(mounted, " ")
	for _, want := range []string{"--ro-bind-data 3 /agent/sepia/task.json", "--setenv SEPIA_AGENT_NAME task-t1", "--setenv SEPIA_DEPTH 128", "--setenv SEPIA_ULTRACODE_TEAM 1", "--setenv SEPIA_STRICT_LEASE 11111111-1111-4111-8111-111111111111", "--setenv SEPIA_PROJECT_ROOT /project"} {
		if !strings.Contains(text, want) {
			t.Fatalf("missing %s", want)
		}
	}
	if !strings.HasSuffix(text, "--chdir /project -- /bin/worker rpc") {
		t.Fatal("identity after exec trailer")
	}
	got, _ := io.ReadAll(files[0])
	if string(got) != body {
		t.Fatal("descriptor not rewound")
	}
	for _, bad := range []string{`{"version":2}`, strings.Replace(body, "task-t1", "../task", 1), strings.Replace(body, "11111111-1111-4111-8111-111111111111", "invalid", 1), strings.Repeat("x", 16385)} {
		if err := os.WriteFile(file, []byte(bad), 0600); err != nil {
			t.Fatal(err)
		}
		f.Seek(0, 0)
		if _, _, err := taskContextMount(args, nil, f); err == nil {
			t.Fatal("accepted malformed context")
		}
	}
}
