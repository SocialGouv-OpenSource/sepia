package main

// What the carrier asks a pi of the PATH before it hands it the package.

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

// A program that answers, ends, and leaves a process holding its output: the question is not
// waited on until that process ends.
func TestAVersionWhoseOutputIsHeldIsNotWaitedFor(t *testing.T) {
	folder := t.TempDir()
	sleeper := filepath.Join(folder, "sleeper")
	program := filepath.Join(folder, "pi")
	script := "#!/bin/sh\nsleep 20 &\necho $! > " + sleeper + "\necho 1.5.2\n"
	if err := os.WriteFile(program, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if pid, err := os.ReadFile(sleeper); err == nil {
			if n, err := strconv.Atoi(strings.TrimSpace(string(pid))); err == nil {
				syscall.Kill(n, syscall.SIGKILL)
			}
		}
	})

	began := time.Now()
	answer, err := askVersion(program, []string{"PATH=/usr/bin:/bin"})
	took := time.Since(began)

	if took > 10*time.Second {
		t.Fatalf("the question waited %s for a process the program left", took.Round(time.Second))
	}
	if err == nil || !strings.Contains(err.Error(), "left a process holding its output") {
		t.Fatalf("a program that left its output held answered %q, %v", answer, err)
	}
}

// A program that answers and ends is read.
func TestAVersionIsReadFromAProgramThatEnds(t *testing.T) {
	program := filepath.Join(t.TempDir(), "pi")
	if err := os.WriteFile(program, []byte("#!/bin/sh\necho v1.5.2\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if answer, err := askVersion(program, []string{"PATH=/usr/bin:/bin"}); err != nil || answer != "1.5.2" {
		t.Fatalf("the version is %q, %v", answer, err)
	}
}
