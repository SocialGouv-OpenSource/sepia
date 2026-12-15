//go:build linux && amd64

// Package capsule holds an authenticated, non-executable runtime archive.
// Expanding it does not by itself make a filesystem immutable: the namespace
// owner must remount the private output read-only before starting any worker.
package capsule

import (
	"archive/tar"
	"crypto/sha256"
	"debug/elf"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"strings"
	"sync"
	"syscall"
	"unicode/utf8"
	"unsafe"
)

var ErrArchive = errors.New("unqualified runtime archive")

const requiredSeals = 0x2f
const maxArchiveBytes int64 = 2 << 30

type Limits struct {
	Entries int
	Bytes   int64
	Depth   int
}

type entry struct {
	name         string
	mode         os.FileMode
	size, offset int64
	directory    bool
}

type Archive struct {
	mu          sync.Mutex
	file        *os.File
	entries     []entry
	bytes       int64
	description Description
}

// Description is the immutable admission identity, suitable for a trusted
// init's argv. It contains no archive contents, paths or provider credentials.
type Description struct {
	Digest    [32]byte
	Size      int64
	Limits    Limits
	DataBytes int64
}

func (a *Archive) Description() (Description, error) {
	if a == nil {
		return Description{}, ErrArchive
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.file == nil {
		return Description{}, ErrArchive
	}
	return a.description, nil
}

func valid(l Limits, size int64) bool {
	return l.Entries > 0 && l.Entries <= 65536 && l.Bytes > 0 && l.Bytes <= 1<<30 && l.Depth > 0 && l.Depth <= 64 && size > 0 && size <= maxArchiveBytes
}

// Snapshot authorizes only the copied, sealed bytes against a controller-owned
// digest. The input can change; there is no pathname or unsealed fallback.
func Snapshot(source *os.File, expected [32]byte, size int64, limits Limits) (*Archive, error) {
	if source == nil || !valid(limits, size) {
		return nil, ErrArchive
	}
	info, err := source.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() != size {
		return nil, ErrArchive
	}
	name, _ := syscall.BytePtrFromString("sepia-runtime")
	fd, _, errno := syscall.Syscall(319, uintptr(unsafe.Pointer(name)), 0x0b, 0) // CLOEXEC|ALLOW_SEALING|NOEXEC_SEAL
	if errno != 0 {
		return nil, ErrArchive
	}
	f := os.NewFile(fd, "sepia-runtime")
	defer f.Close()
	if n, err := io.Copy(f, io.NewSectionReader(source, 0, size)); err != nil || n != size {
		return nil, ErrArchive
	}
	if err := f.Chmod(0400); err != nil {
		return nil, ErrArchive
	}
	if _, _, e := syscall.Syscall(syscall.SYS_FCNTL, f.Fd(), 1033, requiredSeals); e != 0 {
		return nil, ErrArchive
	}
	return ReadSealed(f, expected, size, limits)
}

// ReadSealed duplicates a borrowed descriptor and validates its kernel seals,
// digest and closed archive grammar. This is also the namespace-init boundary.
func ReadSealed(source *os.File, expected [32]byte, size int64, limits Limits) (*Archive, error) {
	if source == nil || !valid(limits, size) {
		return nil, ErrArchive
	}
	raw, err := source.SyscallConn()
	if err != nil {
		return nil, ErrArchive
	}
	var file *os.File
	var opened error
	err = raw.Control(func(fd uintptr) {
		duplicate, _, errno := syscall.Syscall(syscall.SYS_FCNTL, fd, syscall.F_DUPFD_CLOEXEC, 0)
		if errno != 0 {
			opened = errno
			return
		}
		file = os.NewFile(duplicate, "sepia-runtime")
	})
	if err != nil || opened != nil {
		return nil, ErrArchive
	}
	keep := false
	defer func() {
		if !keep {
			file.Close()
		}
	}()
	seals, _, errno := syscall.Syscall(syscall.SYS_FCNTL, file.Fd(), 1034, 0)
	info, err := file.Stat()
	if errno != 0 || seals&requiredSeals != requiredSeals || err != nil || !info.Mode().IsRegular() || info.Size() != size || info.Mode().Perm() != 0400 {
		return nil, ErrArchive
	}
	hash := sha256.New()
	if n, err := io.Copy(hash, io.NewSectionReader(file, 0, size)); err != nil || n != size {
		return nil, ErrArchive
	}
	if string(hash.Sum(nil)) != string(expected[:]) {
		return nil, ErrArchive
	}
	entries, bytes, err := inspect(file, size, limits)
	if err != nil {
		return nil, err
	}
	keep = true
	return &Archive{file: file, entries: entries, bytes: bytes, description: Description{Digest: expected, Size: size, Limits: limits, DataBytes: bytes}}, nil
}

type counted struct {
	io.Reader
	n int64
}

func (c *counted) Read(p []byte) (int, error) { n, e := c.Reader.Read(p); c.n += int64(n); return n, e }

func inspect(file *os.File, size int64, limits Limits) ([]entry, int64, error) {
	if size%512 != 0 {
		return nil, 0, ErrArchive
	}
	input := &counted{Reader: io.NewSectionReader(file, 0, size)}
	reader := tar.NewReader(input)
	seen := map[string]bool{".": true}
	entries := []entry{}
	var bytes int64
	bootstrap := false
	var nextHeader int64
	block := make([]byte, 512)
	padding := make([]byte, 32<<10)
	for {
		// Inspect every physical header before tar.Reader can consume extensions.
		// This format accepts only USTAR regular files and directories; no PAX,
		// GNU long names, sparse records, or hidden metadata members.
		if _, err := file.ReadAt(block, nextHeader); err != nil {
			return nil, 0, ErrArchive
		}
		zero := true
		for _, b := range block {
			if b != 0 {
				zero = false
				break
			}
		}
		if zero {
			if size-nextHeader < 1024 {
				return nil, 0, ErrArchive
			}
			if !zeroTail(io.NewSectionReader(file, nextHeader, size-nextHeader), padding) {
				return nil, 0, ErrArchive
			}
			break
		}
		if block[156] != tar.TypeReg && block[156] != tar.TypeDir {
			return nil, 0, ErrArchive
		}
		h, err := reader.Next()
		if err != nil {
			return nil, 0, ErrArchive
		}
		if input.n != nextHeader+512 {
			return nil, 0, ErrArchive
		}
		directory := h.Typeflag == tar.TypeDir
		if !directory && h.Typeflag != tar.TypeReg {
			return nil, 0, ErrArchive
		}
		name := h.Name
		if directory {
			name = strings.TrimSuffix(name, "/")
		}
		if name == "" || name == "." || name == ".." || len(name) > 4096 || !utf8.ValidString(name) || path.IsAbs(name) || path.Clean(name) != name || strings.HasPrefix(name, "../") || strings.ContainsAny(name, "\x00\\") {
			return nil, 0, ErrArchive
		}
		if _, exists := seen[name]; exists || !seen[path.Dir(name)] {
			return nil, 0, ErrArchive
		}
		if strings.Count(name, "/")+1 > limits.Depth || len(entries) >= limits.Entries {
			return nil, 0, ErrArchive
		}
		if h.Linkname != "" || len(h.Xattrs) != 0 || h.Devmajor != 0 || h.Devminor != 0 {
			return nil, 0, ErrArchive
		}
		if h.Format != tar.FormatUSTAR {
			return nil, 0, ErrArchive
		}
		if h.Mode != 0444 && h.Mode != 0555 {
			return nil, 0, ErrArchive
		}
		if directory && (h.Mode != 0555 || h.Size != 0) {
			return nil, 0, ErrArchive
		}
		if h.Size < 0 || h.Size > limits.Bytes-bytes {
			return nil, 0, ErrArchive
		}
		seen[name] = directory
		e := entry{name: name, mode: os.FileMode(h.Mode), size: h.Size, offset: input.n, directory: directory}
		nextHeader = e.offset + (h.Size+511)/512*512
		if nextHeader > size-1024 {
			return nil, 0, ErrArchive
		}
		if !zeroTail(io.NewSectionReader(file, e.offset+e.size, nextHeader-e.offset-e.size), padding) {
			return nil, 0, ErrArchive
		}
		if name == "libexec/bwrap" {
			if directory || h.Mode != 0555 || h.Size > 16<<20 || !staticELF(io.NewSectionReader(file, e.offset, e.size)) {
				return nil, 0, ErrArchive
			}
			bootstrap = true
		}
		entries = append(entries, e)
		bytes += h.Size
	}
	if !bootstrap {
		return nil, 0, ErrArchive
	}
	return entries, bytes, nil
}

func zeroTail(reader io.Reader, buffer []byte) bool {
	for {
		n, err := reader.Read(buffer)
		for _, b := range buffer[:n] {
			if b != 0 {
				return false
			}
		}
		if err == io.EOF {
			return true
		}
		if err != nil {
			return false
		}
	}
}

func staticELF(reader *io.SectionReader) bool {
	// Execution uses program headers, not section metadata. Do not hand section
	// tables to a general parser: compressed sections can expand independently
	// of the authenticated member's physical byte bound.
	header := make([]byte, 64)
	if _, err := reader.ReadAt(header, 0); err != nil {
		return false
	}
	le := binary.LittleEndian
	if string(header[:7]) != "\x7fELF\x02\x01\x01" || le.Uint16(header[16:]) != uint16(elf.ET_EXEC) || le.Uint16(header[18:]) != uint16(elf.EM_X86_64) || le.Uint32(header[20:]) != 1 || le.Uint16(header[52:]) != 64 || le.Uint16(header[54:]) != 56 {
		return false
	}
	entry := le.Uint64(header[24:])
	offset := le.Uint64(header[32:])
	count := uint64(le.Uint16(header[56:]))
	if count == 0 || count > 1024 || offset < 64 || offset > uint64(reader.Size()) || count*56 > uint64(reader.Size())-offset {
		return false
	}
	entryLoaded := false
	program := make([]byte, 56)
	for i := uint64(0); i < count; i++ {
		if _, err := reader.ReadAt(program, int64(offset+i*56)); err != nil {
			return false
		}
		kind := elf.ProgType(le.Uint32(program))
		flags := elf.ProgFlag(le.Uint32(program[4:]))
		off := le.Uint64(program[8:])
		vaddr := le.Uint64(program[16:])
		filesz := le.Uint64(program[32:])
		memsz := le.Uint64(program[40:])
		align := le.Uint64(program[48:])
		if kind == elf.PT_INTERP || kind == elf.PT_DYNAMIC {
			return false
		}
		if kind != elf.PT_LOAD {
			continue
		}
		if filesz > memsz || off > uint64(reader.Size()) || filesz > uint64(reader.Size())-off || vaddr+memsz < vaddr {
			return false
		}
		if off%4096 != vaddr%4096 || (align > 1 && (align&(align-1) != 0 || off%align != vaddr%align)) {
			return false
		}
		if flags&elf.PF_X != 0 && entry >= vaddr && entry-vaddr < filesz {
			entryLoaded = true
		}
	}
	return entryLoaded
}

func (a *Archive) Close() error {
	if a == nil {
		return nil
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.file == nil {
		return nil
	}
	err := a.file.Close()
	a.file = nil
	return err
}

// Descriptor returns a separately owned read-only reference, still kernel sealed.
func (a *Archive) Descriptor() (*os.File, error) {
	if a == nil {
		return nil, ErrArchive
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.file == nil {
		return nil, ErrArchive
	}
	return os.Open(fmt.Sprintf("/proc/self/fd/%d", a.file.Fd()))
}

// Expand writes only to an empty, private, owner-provisioned root. Partial output
// stays private on error. No source path, symlink or special object is recreated.
// The caller must mount the completed filesystem read-only before execution.
func (a *Archive) Expand(output *os.Root) error {
	return a.expand(output, false)
}

// ExpandTask applies the same checks to the same fully validated archive. Only
// private file-editing tasks omit the language servers from their own tmpfs.
func (a *Archive) ExpandTask(output *os.Root) error {
	return a.expand(output, true)
}

func languageAsset(name string) bool {
	relative, ok := strings.CutPrefix(name, "opt/sepia/libexec/")
	if !ok {
		return false
	}
	component, _, _ := strings.Cut(relative, "/")
	return component == "typescript" || component == "pyright" || component == "gopls"
}

func (a *Archive) expand(output *os.Root, task bool) error {
	if a == nil || output == nil {
		return ErrArchive
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.file == nil {
		return ErrArchive
	}
	info, err := output.Stat(".")
	if err != nil || !info.IsDir() || info.Mode().Perm() != 0700 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Getuid()) {
		return ErrArchive
	}
	dir, err := output.Open(".")
	if err != nil {
		return err
	}
	names, readErr := dir.Readdirnames(1)
	dir.Close()
	if len(names) != 0 || (readErr != nil && readErr != io.EOF) {
		return ErrArchive
	}
	buffer := make([]byte, 32<<10)
	for _, e := range a.entries {
		if task && languageAsset(e.name) {
			continue
		}
		if e.directory {
			if err := output.Mkdir(e.name, 0700); err != nil {
				return err
			}
			if err := output.Chmod(e.name, 0700); err != nil {
				return err
			}
			continue
		}
		f, err := output.OpenFile(e.name, os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0600)
		if err != nil {
			return err
		}
		// Hide File.ReadFrom so CopyBuffer reuses one buffer for the whole archive.
		n, err := io.CopyBuffer(struct{ io.Writer }{f}, io.NewSectionReader(a.file, e.offset, e.size), buffer)
		if err == nil && n != e.size {
			err = ErrArchive
		}
		if err == nil {
			err = f.Chmod(e.mode)
		}
		if err == nil {
			err = f.Sync()
		}
		closed := f.Close()
		if err != nil {
			return err
		}
		if closed != nil {
			return closed
		}
	}
	for i := len(a.entries) - 1; i >= 0; i-- {
		e := a.entries[i]
		if e.directory && !(task && languageAsset(e.name)) {
			if err := output.Chmod(e.name, e.mode); err != nil {
				return err
			}
		}
	}
	return nil
}
