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
	"sepia/carrier/resource"
	"sepia/carrier/sessiond"
	"sepia/carrier/workerpolicy"
	"strings"
	"time"
)

var ErrRefused = errors.New("language service refused")

type Source struct {
	Path string `json:"path"`
	Text string `json:"text"`
}

const MaxBytes = 1 << 20
const MaxFiles = 256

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
		ext := filepath.Ext(s.Path)
		if s.Path == "" || len(s.Path) > 512 || filepath.IsAbs(s.Path) || filepath.Clean(s.Path) != s.Path || len(parts) > 24 || strings.ContainsAny(s.Path, "\\\x00\r\n") || seen[s.Path] || len(s.Text) > 256<<10 {
			return ErrRefused
		}
		if ext != ".ts" && ext != ".tsx" && ext != ".js" && ext != ".jsx" && ext != ".mts" && ext != ".cts" && ext != ".mjs" && ext != ".cjs" {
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
	diagnostic             *os.File
}

var fixed = runtime{"/mnt/opt/sepia/libexec/session-init", "/mnt/libexec/bwrap", "/mnt/opt/sepia/libexec/typescript", nil}

func Run(ctx context.Context, parent *os.File, sources []Source, input, output *os.File, limit time.Duration) error {
	return run(ctx, parent, sources, input, output, limit, fixed)
}
func run(ctx context.Context, parent *os.File, sources []Source, input, output *os.File, limit time.Duration, image runtime) (result error) {
	if Validate(sources) != nil || parent == nil || input == nil || output == nil || limit < time.Millisecond || limit > 30*time.Second {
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
	budget, err := resource.New(parent, id, resource.Limits{MemoryBytes: 512 << 20, Pids: 64, CPUQuotaMicros: 100000})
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
	// tsconfig extends, type acquisition or an arbitrary compiler executable.
	config := `{"compilerOptions":{"strict":true,"allowJs":true,"checkJs":true,"noEmit":true,"module":"esnext","moduleResolution":"bundler","types":[]},"include":["**/*"]}`
	if err = os.WriteFile(filepath.Join(project, "tsconfig.json"), []byte(config), 0600); err != nil {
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
	args := []string{"--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL", "--new-session", "--die-with-parent", "--clearenv", "--ro-bind", image.server, "/server", "--ro-bind-fd", "3", "/project", "--proc", "/proc", "--dev", "/dev", "--size", "8388608", "--tmpfs", "/tmp", "--remount-ro", "/", "--seccomp", "4", "--chdir", "/project", "--setenv", "HOME", "/tmp", "--setenv", "GOMAXPROCS", "1", "--setenv", "GOMEMLIMIT", "402653184", "--", "/server/tsc", "--lsp", "--stdio"}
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
