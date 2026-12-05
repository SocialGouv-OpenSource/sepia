//go:build linux && amd64

// Package immutable snapshots trusted static bootstraps into sealed executable memory.
// A trusted digest authorizes bytes; a pathname, file owner or ELF header does not.
package immutable

import (
	"crypto/sha256"
	"debug/elf"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"unsafe"
)

var ErrImage = errors.New("unqualified immutable executable")

const maxImageBytes int64 = 512 << 20
const imageSeals = 0x2f // SEAL, SHRINK, GROW, WRITE, EXEC (Linux >=6.3).

// Executable owns a sealed static Linux amd64 ELF bootstrap. It contains no
// source path and never falls back to one. Close is serialized with Start.
type Executable struct {
	mu   sync.Mutex
	file *os.File
}

func invalid(stage string) error { return fmt.Errorf("%w: %s", ErrImage, stage) }

// Seal copies exactly size bytes from a held regular source, without changing
// its offset, and checks the caller's trusted digest against the copy. The input
// may change; only the bytes matching the authorized digest become executable.
// Unsupported MFD_EXEC/F_SEAL_EXEC or a restrictive host policy refuses capture.
func Seal(source *os.File, expected [32]byte, size int64) (*Executable, error) {
	if source == nil || size <= 0 || size > maxImageBytes {
		return nil, invalid("size")
	}
	info, err := source.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() != size {
		return nil, invalid("source")
	}
	name, _ := syscall.BytePtrFromString("sepia-bootstrap")
	fd, _, errno := syscall.Syscall(319, uintptr(unsafe.Pointer(name)), 0x13, 0) // memfd_create: CLOEXEC|ALLOW_SEALING|EXEC
	if errno != 0 {
		return nil, invalid("memfd")
	}
	file := os.NewFile(fd, "sepia-bootstrap")
	keep := false
	defer func() {
		if !keep {
			file.Close()
		}
	}()
	copied, err := io.Copy(file, io.NewSectionReader(source, 0, size))
	if err != nil || copied != size {
		return nil, invalid("copy")
	}
	if err := file.Chmod(0500); err != nil {
		return nil, invalid("mode")
	}
	_, _, errno = syscall.Syscall(syscall.SYS_FCNTL, file.Fd(), 1033, imageSeals) // F_ADD_SEALS
	if errno != 0 {
		return nil, invalid("seal")
	}
	seals, _, errno := syscall.Syscall(syscall.SYS_FCNTL, file.Fd(), 1034, 0) // F_GET_SEALS
	if errno != 0 || seals&imageSeals != imageSeals {
		return nil, invalid("verify-seals")
	}
	// Validate the immutable backing, after the kernel has removed every writer.
	sealed, err := file.Stat()
	if err != nil || sealed.Size() != size || sealed.Mode().Perm() != 0500 {
		return nil, invalid("sealed-size-mode")
	}
	hash := sha256.New()
	if copied, err := io.Copy(hash, io.NewSectionReader(file, 0, size)); err != nil || copied != size {
		return nil, invalid("sealed-read")
	}
	if string(hash.Sum(nil)) != string(expected[:]) {
		return nil, invalid("digest")
	}
	image, err := elf.NewFile(file)
	if err != nil {
		return nil, invalid("elf")
	}
	defer image.Close()
	if image.Class != elf.ELFCLASS64 || image.Data != elf.ELFDATA2LSB || image.Machine != elf.EM_X86_64 || image.Type != elf.ET_EXEC {
		return nil, invalid("abi")
	}
	for _, program := range image.Progs {
		if program.Type == elf.PT_INTERP || program.Type == elf.PT_DYNAMIC {
			return nil, invalid("dynamic")
		}
	}
	keep = true
	return &Executable{file: file}, nil
}

func (e *Executable) Close() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.file == nil {
		return nil
	}
	err := e.file.Close()
	e.file = nil
	return err
}

// Start replaces the command executable with this image in one explicit final
// ExtraFiles slot. Go therefore accounts for it during all descriptor remapping.
// The trusted bootstrap INHERITS its own image FD; it must close or mark it
// CLOEXEC before starting untrusted code, and must not forward that slot.
// This API does not sanitize other descriptors or qualify a worker sandbox.
// The caller supplies an explicit environment, absolute cwd and trusted procfs.
func (e *Executable) Start(cmd *exec.Cmd) error {
	if cmd == nil || cmd.Process != nil || cmd.Env == nil || !filepath.IsAbs(cmd.Dir) || len(cmd.ExtraFiles) > 32 {
		return invalid("command")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.file == nil {
		return invalid("closed")
	}
	duplicate, _, errno := syscall.Syscall(syscall.SYS_FCNTL, e.file.Fd(), syscall.F_DUPFD_CLOEXEC, 0)
	if errno != 0 {
		return invalid("duplicate")
	}
	held := os.NewFile(duplicate, "sepia-bootstrap-start")
	defer held.Close()
	slot := 3 + len(cmd.ExtraFiles)
	cmd.Path = fmt.Sprintf("/proc/self/fd/%d", slot)
	if len(cmd.Args) == 0 {
		cmd.Args = []string{cmd.Path}
	} else {
		cmd.Args = append([]string{cmd.Path}, cmd.Args[1:]...)
	}
	cmd.ExtraFiles = append(append([]*os.File{}, cmd.ExtraFiles...), held)
	return cmd.Start()
}
