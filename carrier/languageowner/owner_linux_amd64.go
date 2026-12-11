//go:build linux && amd64

// Package languageowner runs a fixed, immutable language server over a bounded
// source snapshot. It reuses the native session reaper and cgroup lifecycle.
package languageowner

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sepia/carrier/resource"
	"sepia/carrier/sessiond"
	"sepia/carrier/workerpolicy"
	"strings"
	"time"
	"unicode/utf8"
)

var ErrRefused = errors.New("language service refused")

type Source struct {
	Path string `json:"path"`
	Text string `json:"text"`
}

const MaxBytes = 1 << 20
const MaxFiles = 256

func family(name string) string {
	switch filepath.Ext(name) {
	case ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs":
		return "typescript"
	case ".py", ".pyi":
		return "python"
	case ".go":
		return "go"
	}
	return ""
}

var moduleName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._~-]*(/[A-Za-z0-9][A-Za-z0-9._~-]*)*$`)

// Validate checks the complete packet before creating any file. No request can
// name a server, arguments, executable configuration, mount or host source path.
func Validate(sources []Source) error {
	if len(sources) == 0 || len(sources) > MaxFiles {
		return ErrRefused
	}
	seen := map[string]bool{}
	total := 0
	for _, s := range sources {
		parts := strings.Split(s.Path, "/")
		language := family(s.Path)
		if s.Path == "" || len(s.Path) > 512 || filepath.IsAbs(s.Path) || filepath.Clean(s.Path) != s.Path || len(parts) > 24 || (!utf8.ValidString(s.Path) || strings.ContainsFunc(s.Path, func(r rune) bool { return r < 32 || r == 127 || r == '\\' })) || seen[s.Path] || len(s.Text) > 256<<10 {
			return ErrRefused
		}
		if language == "" || language != family(sources[0].Path) {
			return ErrRefused
		}
		for _, part := range parts {
			if part == ".." || strings.HasPrefix(part, ".") || part == "node_modules" {
				return ErrRefused
			}
		}
		seen[s.Path] = true
		total += len(s.Text) + len(s.Path)
		if total > MaxBytes {
			return ErrRefused
		}
	}
	return nil
}

type runtime struct {
	init, launcher, server string
	node, libraries        string
	diagnostic             *os.File
}

var fixed = runtime{init: "/mnt/opt/sepia/libexec/session-init", launcher: "/mnt/libexec/bwrap", server: "/mnt/opt/sepia/libexec/typescript", node: "/mnt/opt/sepia/node", libraries: "/mnt"}

func Run(ctx context.Context, parent *os.File, sources []Source, input, output *os.File, limit time.Duration, options Options) error {
	image := fixed
	if len(sources) > 0 {
		switch family(sources[0].Path) {
		case "python":
			image.server = "/mnt/opt/sepia/libexec/pyright"
		case "go":
			image.server = "/mnt/opt/sepia/libexec/gopls"
		}
	}
	return run(ctx, parent, sources, input, output, limit, image, options)
}

// checkRequest validates the whole request before anything is created, and gives
// its language and the module a Go projection is written under.
func checkRequest(sources []Source, options Options) (string, string, error) {
	if Validate(sources) != nil {
		return "", "", ErrRefused
	}
	language := family(sources[0].Path)
	moduleID := "sepia.local/workspace"
	if options.Module != "" {
		if language != "go" || len(options.Module) > 200 || !moduleName.MatchString(options.Module) {
			return "", "", ErrRefused
		}
		moduleID = options.Module
	}
	if ValidatePaths(language, options.TypeScriptPaths) != nil {
		return "", "", ErrRefused
	}
	return language, moduleID, nil
}
func run(ctx context.Context, parent *os.File, sources []Source, input, output *os.File, limit time.Duration, image runtime, options Options) (result error) {
	if parent == nil || input == nil || output == nil || limit < time.Millisecond || limit > 30*time.Second {
		return ErrRefused
	}
	language, moduleID, err := checkRequest(sources, options)
	if err != nil {
		return ErrRefused
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return ErrRefused
	}
	id := "language-" + hex.EncodeToString(nonce[:])
	memory := int64(512 << 20)
	temporary := "8388608"
	if language == "go" {
		memory = 768 << 20
		temporary = "134217728"
	}
	budget, err := resource.New(parent, id, resource.Limits{MemoryBytes: memory, Pids: 64, CPUQuotaMicros: 100000})
	if err != nil {
		if budget != nil {
			budget.Close()
		}
		return ErrRefused
	}
	defer func() { result = errors.Join(result, budget.Close()) }()
	root, err := os.MkdirTemp("", "sepia-language-")
	if err != nil {
		return err
	}
	// This private directory is removed only after verified native cleanup. An
	// uncertain cleanup retains its bounded input; never remove a live mount source.
	cleaned := true
	defer func() {
		if cleaned {
			result = errors.Join(result, os.RemoveAll(root))
		}
	}()
	lease, err := sessiond.OpenTranscript(root, "language_snapshot")
	if err != nil {
		return err
	}
	defer func() { result = errors.Join(result, lease.Close()) }()
	project := filepath.Join(root, "project")
	if err = os.Mkdir(project, 0700); err != nil {
		return err
	}
	for _, s := range sources {
		target := filepath.Join(project, s.Path)
		if err = os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return err
		}
		if err = os.WriteFile(target, []byte(s.Text), 0600); err != nil {
			return err
		}
	}
	// An explicit partial source index: never load project plugins, package scripts,
	// tsconfig extends, type acquisition or an arbitrary compiler executable. Path
	// aliases, already validated, are the only project setting it carries.
	config, err := typescriptConfig(options.TypeScriptPaths)
	if err != nil {
		return ErrRefused
	}
	configName := "tsconfig.json"
	if language == "python" {
		configName = "pyrightconfig.json"
		config = []byte(`{"include":["**/*.py","**/*.pyi"],"exclude":[],"typeCheckingMode":"basic","pythonVersion":"3.12","useLibraryCodeForTypes":false,"stubPath":"/disabled","venvPath":"/disabled"}`)
	}
	if language == "go" {
		configName = "go.mod"
		config = []byte("module " + moduleID + "\n\ngo 1.26\n")
	}
	if err = os.WriteFile(filepath.Join(project, configName), config, 0600); err != nil {
		return err
	}
	source, err := os.Open(project)
	if err != nil {
		return err
	}
	defer source.Close()
	filter, write, err := os.Pipe()
	if err != nil {
		return err
	}
	defer filter.Close()
	_, err = write.Write(workerpolicy.Filter())
	closeErr := write.Close()
	if err != nil || closeErr != nil {
		return ErrRefused
	}
	args := []string{"--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL", "--new-session", "--die-with-parent", "--clearenv", "--ro-bind", image.server, "/server", "--ro-bind-fd", "3", "/project", "--proc", "/proc", "--dev", "/dev", "--size", temporary, "--tmpfs", "/tmp", "--seccomp", "4", "--chdir", "/project", "--setenv", "HOME", "/tmp", "--setenv", "GOMAXPROCS", "1", "--setenv", "GOMEMLIMIT", "402653184"}
	command := []string{"/server/tsc", "--lsp", "--stdio"}
	switch language {
	case "typescript":
	case "python":
		if image.node == "" || image.libraries == "" {
			return ErrRefused
		}
		args = append(args, "--ro-bind", image.node, "/node")
		for _, dir := range []string{"lib", "lib64", "usr/lib"} {
			args = append(args, "--ro-bind-try", filepath.Join(image.libraries, dir), "/"+dir)
		}
		command = []string{"/node", "--max-old-space-size=256", "/server/dist/pyright-langserver.js", "--stdio"}
	case "go":
		for _, pair := range [][2]string{{"PATH", "/server/go/bin"}, {"GOROOT", "/server/go"}, {"GOPATH", "/tmp/go"}, {"GOCACHE", "/tmp/cache"}, {"GOMODCACHE", "/tmp/modules"}, {"GOPROXY", "off"}, {"GOSUMDB", "off"}, {"GOTOOLCHAIN", "local"}, {"GOWORK", "off"}, {"GOENV", "off"}, {"CGO_ENABLED", "0"}, {"GOTELEMETRY", "off"}, {"GOMEMLIMIT", "268435456"}} {
			args = append(args, "--setenv", pair[0], pair[1])
		}
		command = []string{"/server/gopls"}
	}
	args = append(args, "--remount-ro", "/", "--")
	args = append(args, command...)
	worker, err := sessiond.StartWorker(ctx, lease, sessiond.WorkerSpec{Init: image.init, Program: image.launcher, Args: args, Files: []*os.File{source, filter}, Stdin: input, Stdout: output, Stderr: image.diagnostic, Resources: budget, Limit: limit})
	if worker != nil {
		cleaned = false
	}
	if err != nil {
		if worker != nil {
			cleanup := worker.RetryCleanup()
			cleaned = cleanup == nil
			return errors.Join(err, cleanup)
		}
		return err
	}
	exit, err := worker.Wait(context.Background())
	if err != nil {
		return err
	}
	if exit.Err != nil {
		return exit.Err
	}
	cleaned = true
	// The protocol owner verifies the result and shutdown acknowledgement. The
	// pinned TS 7.0.2 server exits 1/context canceled after a valid shutdown; that
	// application status is distinct from failure to reap/clean its native boundary.
	return nil
}
