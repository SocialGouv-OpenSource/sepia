//go:build linux && amd64

package immutable

import (
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

func must(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}
func fixture(t *testing.T) (*os.File, [32]byte, int64) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "launcher")
	cmd := exec.Command("go", "build", "-o", path, "./testdata")
	if out, e := cmd.CombinedOutput(); e != nil {
		t.Fatalf("build: %v %s", e, out)
	}
	bytes, e := os.ReadFile(path)
	must(t, e)
	f, e := os.Open(path)
	must(t, e)
	t.Cleanup(func() { f.Close() })
	return f, sha256.Sum256(bytes), int64(len(bytes))
}
func TestSealedImageRunsTheSnapshotAfterSourceChanges(t *testing.T) {
	f, hash, size := fixture(t)
	image, e := Seal(f, hash, size)
	must(t, e)
	defer image.Close()
	must(t, os.WriteFile(f.Name(), []byte("changed source"), 0700))
	output, e := os.CreateTemp(t.TempDir(), "output")
	must(t, e)
	defer output.Close()
	cmd := exec.Command("/must-not-run")
	cmd.Env = []string{}
	cmd.Dir = "/"
	cmd.Stdout = output
	must(t, image.Start(cmd))
	must(t, cmd.Wait())
	bytes, e := os.ReadFile(output.Name())
	must(t, e)
	if string(bytes) != "sealed-original\n" {
		t.Fatalf("wrong program: %q", bytes)
	}
}
func TestSealedImageRejectsDigestAndSizeMismatch(t *testing.T) {
	f, hash, size := fixture(t)
	for _, n := range []int64{0, -1, size - 1, size + 1, 1 << 30} {
		if image, e := Seal(f, hash, n); image != nil || !errors.Is(e, ErrImage) {
			t.Fatalf("size %d: %v", n, e)
		}
	}
	hash[0] ^= 1
	if image, e := Seal(f, hash, size); image != nil || !errors.Is(e, ErrImage) {
		t.Fatalf("digest: %v", e)
	}
}
func TestSealedImageRejectsNonExecutableFormat(t *testing.T) {
	path := filepath.Join(t.TempDir(), "script")
	bytes := []byte("#!/bin/sh\necho forbidden\n")
	must(t, os.WriteFile(path, bytes, 0700))
	f, e := os.Open(path)
	must(t, e)
	defer f.Close()
	if image, e := Seal(f, sha256.Sum256(bytes), int64(len(bytes))); image != nil || !errors.Is(e, ErrImage) {
		t.Fatalf("script: %v", e)
	}
}
func TestSealedImageRequiresExplicitStartEnvironment(t *testing.T) {
	f, hash, size := fixture(t)
	image, e := Seal(f, hash, size)
	must(t, e)
	defer image.Close()
	cmd := exec.Command("/must-not-run")
	cmd.Dir = "/"
	if e := image.Start(cmd); !errors.Is(e, ErrImage) || cmd.Process != nil {
		t.Fatalf("ambient env: %v", e)
	}
	cmd.Env = []string{}
	cmd.Dir = "relative"
	if e := image.Start(cmd); !errors.Is(e, ErrImage) || cmd.Process != nil {
		t.Fatalf("relative cwd: %v", e)
	}
	cmd.Dir = "/"
	cmd.ExtraFiles = make([]*os.File, 62)
	if e := image.Start(cmd); !errors.Is(e, ErrImage) || cmd.Process != nil {
		t.Fatalf("descriptor collision: %v", e)
	}
}
func TestSealedImageCannotStartAfterClose(t *testing.T) {
	f, hash, size := fixture(t)
	image, e := Seal(f, hash, size)
	must(t, e)
	must(t, image.Close())
	must(t, image.Close())
	cmd := exec.Command("/must-not-run")
	cmd.Env = []string{}
	cmd.Dir = "/"
	if e := image.Start(cmd); !errors.Is(e, ErrImage) || cmd.Process != nil {
		t.Fatalf("closed image: %v", e)
	}
}
func TestSealedImageHandlesHighExplicitSourceDescriptors(t *testing.T) {
	f, hash, size := fixture(t)
	image, e := Seal(f, hash, size)
	must(t, e)
	defer image.Close()
	for _, minimum := range []int{63, 128} {
		t.Run(fmt.Sprint(minimum), func(t *testing.T) {
			output, e := os.CreateTemp(t.TempDir(), "output")
			must(t, e)
			defer output.Close()
			fd, _, errno := syscall.Syscall(syscall.SYS_FCNTL, output.Fd(), syscall.F_DUPFD_CLOEXEC, uintptr(minimum))
			if errno != 0 {
				t.Fatal(errno)
			}
			high := os.NewFile(fd, "high-output")
			defer high.Close()
			cmd := exec.Command("/must-not-run")
			cmd.Env = []string{}
			cmd.Dir = "/"
			cmd.Stdout = high
			cmd.ExtraFiles = []*os.File{high}
			must(t, image.Start(cmd))
			must(t, cmd.Wait())
			bytes, e := os.ReadFile(output.Name())
			must(t, e)
			if string(bytes) != "sealed-original\n" || !strings.HasPrefix(cmd.Path, "/proc/self/fd/") {
				t.Fatalf("high-FD launch: %q %s", bytes, cmd.Path)
			}
		})
	}
}

func TestSealedImageRejectsWrongABIAndDynamicPrograms(t *testing.T) {
	f, _, _ := fixture(t)
	original, e := os.ReadFile(f.Name())
	must(t, e)
	for _, kind := range []string{"machine", "type", "interpreter", "dynamic"} {
		bytes := append([]byte{}, original...)
		switch kind {
		case "machine":
			binary.LittleEndian.PutUint16(bytes[18:], 3)
		case "type":
			binary.LittleEndian.PutUint16(bytes[16:], 3)
		case "interpreter", "dynamic":
			offset := binary.LittleEndian.Uint64(bytes[32:])
			typ := uint32(3)
			if kind == "dynamic" {
				typ = 2
			}
			binary.LittleEndian.PutUint32(bytes[offset:], typ)
		}
		path := filepath.Join(t.TempDir(), kind)
		must(t, os.WriteFile(path, bytes, 0600))
		source, e := os.Open(path)
		must(t, e)
		image, err := Seal(source, sha256.Sum256(bytes), int64(len(bytes)))
		source.Close()
		if image != nil || !errors.Is(err, ErrImage) {
			t.Fatalf("accepted %s: %v", kind, err)
		}
	}
}
func TestSealedImageRejectsWriteResizeAndExecModeChanges(t *testing.T) {
	f, hash, size := fixture(t)
	image, e := Seal(f, hash, size)
	must(t, e)
	defer image.Close()
	if _, e := image.file.WriteAt([]byte("different"), 0); !errors.Is(e, syscall.EPERM) {
		t.Fatalf("write: %v", e)
	}
	for _, n := range []int64{0, size + 1} {
		if e := image.file.Truncate(n); !errors.Is(e, syscall.EPERM) {
			t.Fatalf("resize: %v", e)
		}
	}
	if e := image.file.Chmod(0600); !errors.Is(e, syscall.EPERM) {
		t.Fatalf("exec mode: %v", e)
	}
	info, e := image.file.Stat()
	must(t, e)
	if info.Mode().Perm() != 0500 {
		t.Fatal("wrong image mode")
	}
	seals, _, errno := syscall.Syscall(syscall.SYS_FCNTL, image.file.Fd(), 1034, 0)
	if errno != 0 || seals&imageSeals != imageSeals {
		t.Fatalf("seals %x %v", seals, errno)
	}
}
