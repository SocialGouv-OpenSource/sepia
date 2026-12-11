//go:build linux && amd64

package languageowner

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestLanguageRejectsUnsafeSourcesBeforeStarting(t *testing.T) {
	if Validate([]Source{{"a.ts", "safe"}}) != nil {
		t.Fatal("valid source refused")
	}
	for _, path := range []string{"../a.ts", "/a.ts", strings.Repeat("d/", 25) + "a.ts", strings.Repeat("a", 513) + ".ts", ".secret.ts", "node_modules/a.ts", "a//b.ts", "a\\b.ts", "a\tb.ts", "a\x7fb.ts", "a\xff.ts", "a.json"} {
		if Validate([]Source{{path, "x"}}) == nil {
			t.Fatalf("accepted %q", path)
		}
	}
	many := make([]Source, 257)
	for i := range many {
		many[i] = Source{fmt.Sprintf("%d.ts", i), ""}
	}
	total := make([]Source, 5)
	for i := range total {
		total[i] = Source{fmt.Sprintf("%d.ts", i), strings.Repeat("x", 256<<10)}
	}
	for _, s := range [][]Source{many, total, nil, {{"a.go", ""}, {"b.py", ""}}, {{"a.ts", ""}, {"a.ts", ""}}, {{"a.ts", strings.Repeat("x", (256<<10)+1)}}} {
		if Validate(s) == nil {
			t.Fatal("invalid sources accepted")
		}
	}
}
func TestLanguageNativeBoundaryAndDeadline(t *testing.T) {
	group := os.Getenv("SEPIA_TEST_CGROUP")
	if group == "" {
		t.Skip("dedicated delegated cgroup required")
	}
	parent, err := os.Open(group)
	if err != nil {
		t.Fatal(err)
	}
	defer parent.Close()
	root := t.TempDir()
	build := func(source, out string) {
		t.Helper()
		c := exec.Command("go", "build", "-o", out, source)
		if data, err := c.CombinedOutput(); err != nil {
			t.Fatalf("build: %v %s", err, data)
		}
	}
	init := filepath.Join(root, "init")
	build("../cmd/session-init", init)
	server := filepath.Join(root, "server")
	os.Mkdir(server, 0700)
	probe := filepath.Join(root, "probe.go")
	os.WriteFile(probe, []byte(`package main
import("os";"fmt";"syscall";"time")
func main(){var mode [1]byte;os.Stdin.Read(mode[:]);if mode[0]=='X'{os.Exit(7)};if mode[0]=='D'{for{time.Sleep(time.Second)}}
for _,p:=range []string{"/etc/passwd","/run/model.sock","/agent","/mnt","/sys/fs/cgroup"}{if _,e:=os.Stat(p);e==nil{fmt.Println("VISIBLE",p);os.Exit(20)}}
target:="";for _,p:=range []string{"/project/a.ts","/project/a.py","/project/a.go"}{if _,e:=os.Stat(p);e==nil{target=p;break}}
b,e:=os.ReadFile(target);if e!=nil||string(b)!="safe"{fmt.Println("SOURCE",e);os.Exit(21)}
if os.WriteFile(target,[]byte("changed"),0600)==nil{fmt.Println("WRITABLE");os.Exit(22)}
if _,e:=syscall.Socket(syscall.AF_INET,syscall.SOCK_STREAM,0);e==nil{fmt.Println("NETWORK");os.Exit(23)}
if syscall.Unshare(syscall.CLONE_NEWUSER)==nil{fmt.Println("NAMESPACE");os.Exit(24)}
fmt.Println("CONFINED")}`), 0600)
	build(probe, filepath.Join(server, "tsc"))
	launcher, err := exec.LookPath("bwrap")
	if err != nil {
		t.Fatal(err)
	}
	if e := os.Link(filepath.Join(server, "tsc"), filepath.Join(server, "gopls")); e != nil {
		t.Fatal(e)
	}
	image := runtime{init: init, launcher: launcher, server: server, node: filepath.Join(server, "tsc"), libraries: t.TempDir(), diagnostic: os.Stderr}
	ownedTemp := t.TempDir()
	t.Setenv("TMPDIR", ownedTemp)
	modes := []string{"H", "D"}
	for i := 0; i < 20; i++ {
		modes = append(modes, "X")
	}
	for _, sourceName := range []string{"a.ts", "a.py", "a.go"} {
		for _, mode := range modes {
			input, writer, _ := os.Pipe()
			output, reader, _ := os.Pipe()
			writer.WriteString(mode)
			writer.Close()
			start := time.Now()
			limit := 5 * time.Second
			if mode == "D" {
				limit = 150 * time.Millisecond
			}
			done := make(chan error, 1)
			ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
			go func() {
				done <- run(ctx, parent, []Source{{sourceName, "safe"}}, input, reader, limit, image, Options{})
				input.Close()
				reader.Close()
			}()
			text, _ := bufio.NewReader(output).ReadString('\n')
			output.Close()
			err := <-done
			cancel()
			leftovers, e := os.ReadDir(ownedTemp)
			if e != nil || len(leftovers) != 0 {
				t.Fatalf("snapshot cleanup after %s: %v %v", mode, leftovers, e)
			}
			if err != nil {
				t.Fatal(err)
			}
			if mode == "H" && text != "CONFINED\n" {
				t.Fatalf("boundary failed: %q", text)
			}
			if time.Since(start) > 6*time.Second || mode == "D" && time.Since(start) > time.Second {
				t.Fatal("deadline failed")
			}
		}
	}
}

func TestLanguageNativeTypeScriptProtocol(t *testing.T) {
	group := os.Getenv("SEPIA_TEST_CGROUP")
	server := os.Getenv("SEPIA_TEST_LSP_SERVER")
	if group == "" || server == "" {
		t.Skip("dedicated cgroup and pinned native TypeScript required")
	}
	parent, err := os.Open(group)
	if err != nil {
		t.Fatal(err)
	}
	defer parent.Close()
	root := t.TempDir()
	init := filepath.Join(root, "init")
	if b, e := exec.Command("go", "build", "-o", init, "../cmd/session-init").CombinedOutput(); e != nil {
		t.Fatalf("init: %v %s", e, b)
	}
	launcher, _ := exec.LookPath("bwrap")
	input, writer, _ := os.Pipe()
	output, reader, _ := os.Pipe()
	defer writer.Close()
	defer output.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		done <- run(ctx, parent, []Source{{"value.ts", "export const answer = 42;\n"}, {"use.ts", "import { answer } from './value';\nconsole.log(answer);\n"}}, input, reader, 7*time.Second, runtime{init: init, launcher: launcher, server: server, diagnostic: os.Stderr}, Options{})
		input.Close()
		reader.Close()
	}()
	send := func(v any) {
		t.Helper()
		body, _ := json.Marshal(v)
		fmt.Fprintf(writer, "Content-Length: %d\r\n\r\n%s", len(body), body)
	}
	messages := bufio.NewReader(output)
	response := func(id float64) map[string]any {
		t.Helper()
		for n := 0; n < 100; n++ {
			header, e := messages.ReadString('\n')
			if e != nil {
				t.Fatal("header", e)
			}
			var size int
			if _, e = fmt.Sscanf(header, "Content-Length: %d", &size); e != nil || size < 1 || size > 1<<20 {
				t.Fatal("length", header)
			}
			blank, e := messages.ReadString('\n')
			if e != nil || blank != "\r\n" {
				t.Fatal("header separator")
			}
			body := make([]byte, size)
			if _, e = io.ReadFull(messages, body); e != nil {
				t.Fatal(e)
			}
			var v map[string]any
			if json.Unmarshal(body, &v) != nil {
				t.Fatal("json")
			}
			if method, ok := v["method"]; ok {
				if requestID, ok := v["id"]; ok {
					send(map[string]any{"jsonrpc": "2.0", "id": requestID, "error": map[string]any{"code": -32601, "message": "unsupported"}})
				}
				_ = method
				continue
			}
			if v["id"] == id {
				return v
			}
		}
		t.Fatal("response not found")
		return nil
	}
	send(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": map[string]any{"processId": nil, "rootUri": "file:///project", "capabilities": map[string]any{"general": map[string]any{"positionEncodings": []string{"utf-16"}}}}})
	first := response(1)
	if first["error"] != nil {
		t.Fatal(first)
	}
	send(map[string]any{"jsonrpc": "2.0", "method": "initialized", "params": map[string]any{}})
	send(map[string]any{"jsonrpc": "2.0", "method": "textDocument/didOpen", "params": map[string]any{"textDocument": map[string]any{"uri": "file:///project/use.ts", "languageId": "typescript", "version": 1, "text": "import { answer } from './value';\nconsole.log(answer);\n"}}})
	send(map[string]any{"jsonrpc": "2.0", "id": 2, "method": "textDocument/definition", "params": map[string]any{"textDocument": map[string]any{"uri": "file:///project/use.ts"}, "position": map[string]any{"line": 1, "character": 14}}})
	result := response(2)
	encoded, _ := json.Marshal(result)
	if result["error"] != nil || !strings.Contains(string(encoded), "/project/value.ts") {
		t.Fatal(string(encoded))
	}
	send(map[string]any{"jsonrpc": "2.0", "id": 3, "method": "shutdown"})
	if response(3)["error"] != nil {
		t.Fatal("shutdown")
	}
	send(map[string]any{"jsonrpc": "2.0", "method": "exit"})
	if e := <-done; e != nil {
		t.Fatal(e)
	}
}
