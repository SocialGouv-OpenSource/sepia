package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSandboxRequiredRefusesBeforeStartupAndReuse(t *testing.T) {
	for _, args := range [][]string{{"--print", "synthetic"}, {"--pi=system", "--print", "synthetic"}, {"self", "gui"}, {"self", "launch"}, {"self", "version"}} {
		root := t.TempDir()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		command := exec.CommandContext(ctx, os.Args[0], append([]string{"-test.run=^TestGuiMainProcess$", "--"}, args...)...)
		command.Env = []string{"GUI_MAIN_PROBE=1", "SEPIA_SANDBOX=required", "SEPIA_LANGUAGE=en", "HOME=" + root, "XDG_DATA_HOME=" + filepath.Join(root, "data"), "PATH=/missing"}
		out, e := command.CombinedOutput()
		cancel()
		if e == nil || command.ProcessState.ExitCode() != 78 || !strings.Contains(string(out), "SEPIA_SANDBOX_UNAVAILABLE") {
			t.Fatalf("%v: %v %s", args, e, out)
		}
		entries, e := os.ReadDir(root)
		if e != nil || len(entries) != 0 {
			t.Fatal("startup touched private state before admission")
		}
	}
}
