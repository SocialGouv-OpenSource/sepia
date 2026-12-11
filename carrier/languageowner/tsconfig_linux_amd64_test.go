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
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestTypeScriptPathsRefusedBeforeStarting(t *testing.T) {
	good := map[string][]string{"@app/*": {"src/*", "lib/*"}, "exact": {"src/exact.ts"}, "*": {"*"}}
	if ValidatePaths("typescript", good) != nil || ValidatePaths("typescript", nil) != nil || ValidatePaths("python", nil) != nil {
		t.Fatal("valid aliases refused")
	}
	if ValidatePaths("python", good) == nil || ValidatePaths("go", good) == nil {
		t.Fatal("aliases accepted for another language")
	}
	for _, target := range []string{"../escape/*", "/abs/*", ".hidden/*", "src/.git/*", "node_modules/x/*", "a//b", "a\\b", "a\tb", "a\x7fb", "*/*", "", "a/", strings.Repeat("d/", 24) + "x", strings.Repeat("x", 513), "a\xffb"} {
		if ValidatePaths("typescript", map[string][]string{"@x/*": {target}}) == nil {
			t.Fatalf("accepted target %q", target)
		}
	}
	for _, pattern := range []string{"", "*a*", "a\nb", strings.Repeat("p", 257)} {
		if ValidatePaths("typescript", map[string][]string{pattern: {"src/*"}}) == nil {
			t.Fatalf("accepted pattern %q", pattern)
		}
	}
	many := map[string][]string{}
	for i := 0; i <= MaxPathPatterns; i++ {
		many[fmt.Sprintf("p%d/*", i)] = []string{"src/*"}
	}
	wide := map[string][]string{"@x/*": make([]string, MaxPathTargets+1)}
	for i := range wide["@x/*"] {
		wide["@x/*"][i] = "src/*"
	}
	for _, paths := range []map[string][]string{many, wide, {}, {"@x/*": {}}} {
		if ValidatePaths("typescript", paths) == nil {
			t.Fatal("unbounded aliases accepted")
		}
	}
	// The whole request is checked before anything is created.
	if _, _, err := checkRequest([]Source{{"a.py", ""}}, Options{TypeScriptPaths: good}); err == nil {
		t.Fatal("aliases accepted for a Python request")
	}
	if _, _, err := checkRequest([]Source{{"a.ts", ""}}, Options{TypeScriptPaths: map[string][]string{"@x/*": {"../escape/*"}}}); err == nil {
		t.Fatal("escaping alias accepted in a request")
	}
	if language, _, err := checkRequest([]Source{{"a.ts", ""}}, Options{TypeScriptPaths: good}); err != nil || language != "typescript" {
		t.Fatal("valid TypeScript request refused")
	}
}

func TestTypeScriptConfigIsMarshalledWithFixedOptions(t *testing.T) {
	plain, err := typescriptConfig(nil)
	if err != nil || string(plain) != `{"compilerOptions":{"strict":true,"allowJs":true,"checkJs":true,"noEmit":true,"module":"esnext","moduleResolution":"bundler","types":[]},"include":["**/*"]}` {
		t.Fatalf("fixed config changed: %s %v", plain, err)
	}
	quoted := `@a"},"plugins":[{"name":"x"}],"b":{"`
	data, err := typescriptConfig(map[string][]string{"@app/*": {"src/*", "lib/*"}, quoted: {"q/*"}})
	if err != nil {
		t.Fatal(err)
	}
	var config map[string]any
	if json.Unmarshal(data, &config) != nil {
		t.Fatalf("invalid config %s", data)
	}
	options, ok := config["compilerOptions"].(map[string]any)
	if !ok || !reflect.DeepEqual(config["include"], []any{"**/*"}) || len(config) != 2 || options["moduleResolution"] != "bundler" || options["strict"] != true || options["noEmit"] != true || options["plugins"] != nil || options["baseUrl"] != nil {
		t.Fatalf("fixed options lost: %s", data)
	}
	paths, _ := options["paths"].(map[string]any)
	if !reflect.DeepEqual(paths["@app/*"], []any{"./src/*", "./lib/*"}) || !reflect.DeepEqual(paths[quoted], []any{"./q/*"}) || len(paths) != 2 {
		t.Fatalf("paths not marshalled as data: %s", data)
	}
}

func TestLanguageNativeTypeScriptAliases(t *testing.T) {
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
	image := runtime{init: init, launcher: launcher, server: server, diagnostic: os.Stderr}
	ownedTemp := t.TempDir()
	t.Setenv("TMPDIR", ownedTemp)
	// An escaping alias is refused before any snapshot folder is made.
	idle, _, _ := os.Pipe()
	_, sink, _ := os.Pipe()
	if run(context.Background(), parent, []Source{{"use.ts", "x"}}, idle, sink, time.Second, image, Options{TypeScriptPaths: map[string][]string{"@x/*": {"../escape/*"}}}) == nil {
		t.Fatal("escaping alias ran")
	}
	if leftovers, e := os.ReadDir(ownedTemp); e != nil || len(leftovers) != 0 {
		t.Fatalf("refused request left %v %v", leftovers, e)
	}
	use := "import { answer } from '@app/value';\nconsole.log(answer);\n"
	input, writer, _ := os.Pipe()
	output, reader, _ := os.Pipe()
	defer writer.Close()
	defer output.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		done <- run(ctx, parent, []Source{{"apps/web/src/value.ts", "export const answer = 42;\n"}, {"apps/web/use.ts", use}}, input, reader, 7*time.Second, image, Options{TypeScriptPaths: map[string][]string{"@app/*": {"apps/web/missing/*", "apps/web/src/*"}}})
		input.Close()
		reader.Close()
	}()
	send := func(v any) {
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
			if blank, e := messages.ReadString('\n'); e != nil || blank != "\r\n" {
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
			if _, ok := v["method"]; ok {
				if requestID, ok := v["id"]; ok {
					send(map[string]any{"jsonrpc": "2.0", "id": requestID, "error": map[string]any{"code": -32601, "message": "unsupported"}})
				}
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
	if first := response(1); first["error"] != nil {
		t.Fatal(first)
	}
	send(map[string]any{"jsonrpc": "2.0", "method": "initialized", "params": map[string]any{}})
	send(map[string]any{"jsonrpc": "2.0", "method": "textDocument/didOpen", "params": map[string]any{"textDocument": map[string]any{"uri": "file:///project/apps/web/use.ts", "languageId": "typescript", "version": 1, "text": use}}})
	send(map[string]any{"jsonrpc": "2.0", "id": 2, "method": "textDocument/definition", "params": map[string]any{"textDocument": map[string]any{"uri": "file:///project/apps/web/use.ts"}, "position": map[string]any{"line": 1, "character": 14}}})
	definition, _ := json.Marshal(response(2))
	if !strings.Contains(string(definition), "/project/apps/web/src/value.ts") {
		t.Fatal(string(definition))
	}
	send(map[string]any{"jsonrpc": "2.0", "id": 3, "method": "textDocument/references", "params": map[string]any{"textDocument": map[string]any{"uri": "file:///project/apps/web/use.ts"}, "position": map[string]any{"line": 1, "character": 14}, "context": map[string]any{"includeDeclaration": true}}})
	references, _ := json.Marshal(response(3))
	if !strings.Contains(string(references), "/project/apps/web/src/value.ts") || !strings.Contains(string(references), "/project/apps/web/use.ts") {
		t.Fatal(string(references))
	}
	send(map[string]any{"jsonrpc": "2.0", "id": 4, "method": "shutdown"})
	if response(4)["error"] != nil {
		t.Fatal("shutdown")
	}
	send(map[string]any{"jsonrpc": "2.0", "method": "exit"})
	if e := <-done; e != nil {
		t.Fatal(e)
	}
}
