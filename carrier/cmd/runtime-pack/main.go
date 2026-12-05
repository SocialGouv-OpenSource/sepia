//go:build linux && amd64

// Command runtime-pack assembles an offline, deterministic runtime capsule from
// trusted build inputs. It never executes inspected files or runs ldd. Runtime
// admission authenticates its final digest separately.
package main

import (
	"archive/tar"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
)

type file struct {
	Source string `json:"source"`
	SHA256 string `json:"sha256"`
	Size   int64  `json:"size"`
	Mode   int64  `json:"mode"`
	body   []byte
}
type packer struct {
	files   map[string]file
	dirs    map[string]bool
	bytes   int64
	payload string
}

var errInput = errors.New("runtime input cannot be represented within the capsule contract")

const maxBytes = 1 << 30

func canonical(name string) bool {
	return name != "" && name != "." && path.Clean(name) == name && !path.IsAbs(name) && !strings.HasPrefix(name, "../") && !strings.ContainsAny(name, "\x00\\")
}
func (p *packer) directory(name string) error {
	if !canonical(name) {
		return errInput
	}
	if _, ok := p.files[name]; ok {
		return errInput
	}
	if p.dirs[name] {
		return nil
	}
	parent := path.Dir(name)
	if parent != "." {
		if err := p.directory(parent); err != nil {
			return err
		}
	}
	if len(p.dirs)+len(p.files) >= 65536 {
		return errInput
	}
	p.dirs[name] = true
	return nil
}
func readRegular(source string) ([]byte, os.FileMode, error) {
	// Build inputs and their directory topology are controller-owned and stable.
	f, err := os.OpenFile(source, os.O_RDONLY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, 0, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() < 0 || info.Size() > 256<<20 {
		return nil, 0, errInput
	}
	body, err := io.ReadAll(io.LimitReader(f, info.Size()+1))
	if err != nil || int64(len(body)) != info.Size() {
		return nil, 0, errInput
	}
	return body, info.Mode(), nil
}
func (p *packer) add(source, name string) error {
	if !canonical(name) || p.dirs[name] {
		return errInput
	}
	source, err := filepath.Abs(source)
	if err != nil {
		return err
	}
	source, err = filepath.EvalSymlinks(source)
	if err != nil {
		return err
	}
	body, mode, err := readRegular(source)
	if err != nil {
		return err
	}
	digest := sha256.Sum256(body)
	sum := hex.EncodeToString(digest[:])
	if previous, ok := p.files[name]; ok {
		if previous.SHA256 != sum {
			return errInput
		}
		return nil
	}
	if len(p.files)+len(p.dirs) >= 65536 || int64(len(body)) > maxBytes-p.bytes {
		return errInput
	}
	if parent := path.Dir(name); parent != "." {
		if err := p.directory(parent); err != nil {
			return err
		}
	}
	permissions := int64(0444)
	if mode.Perm()&0111 != 0 {
		permissions = 0555
	}
	p.files[name] = file{Source: source, SHA256: sum, Size: int64(len(body)), Mode: permissions, body: body}
	p.bytes += int64(len(body))
	dependencies, err := elfDependencies(body)
	if err != nil {
		return fmt.Errorf("ELF dependency metadata: %s: %w", name, err)
	}
	if dependencies == nil {
		return nil
	}
	if dependencies.interpreter != "" {
		if err := p.add(dependencies.interpreter, strings.TrimPrefix(dependencies.interpreter, "/")); err != nil {
			return fmt.Errorf("interpreter %s: %w", dependencies.interpreter, err)
		}
	}
	roots := []string{}
	for _, root := range dependencies.paths {
		root = strings.ReplaceAll(strings.ReplaceAll(root, "${ORIGIN}", filepath.Dir(source)), "$ORIGIN", filepath.Dir(source))
		if !filepath.IsAbs(root) || strings.Contains(root, "$") {
			return fmt.Errorf("unsupported search root %q: %w", root, errInput)
		}
		roots = append(roots, root)
	}
	roots = append(roots, "/lib/x86_64-linux-gnu", "/usr/lib/x86_64-linux-gnu", "/lib64", "/usr/lib64", "/lib", "/usr/lib")
	for _, needed := range dependencies.needed {
		if strings.ContainsAny(needed, "/\\") || needed == "" {
			return fmt.Errorf("unsupported dependency name %q: %w", needed, errInput)
		}
		found := ""
		for _, root := range roots {
			candidate := filepath.Join(root, needed)
			if info, e := os.Stat(candidate); e == nil && info.Mode().IsRegular() {
				found = candidate
				break
			}
		}
		if found == "" {
			return fmt.Errorf("missing runtime dependency %s", needed)
		}
		guest := strings.TrimPrefix(found, "/")
		// Keep the relative layout of payload-native libraries used via $ORIGIN.
		if rel, e := filepath.Rel(p.payload, found); e == nil && rel != ".." && !strings.HasPrefix(rel, "../") {
			guest = path.Join("opt/sepia", filepath.ToSlash(rel))
		}
		if err := p.add(found, guest); err != nil {
			return fmt.Errorf("dependency %s: %w", found, err)
		}
	}
	return nil
}

type dependency struct {
	interpreter   string
	needed, paths []string
}
type segment struct {
	kind             uint32
	off, vaddr, size uint64
}

func elfDependencies(body []byte) (*dependency, error) {
	if len(body) < 4 || string(body[:4]) != "\x7fELF" {
		return nil, nil
	}
	if len(body) < 64 || string(body[:7]) != "\x7fELF\x02\x01\x01" {
		return nil, errInput
	}
	le := binary.LittleEndian
	// Multi-platform npm packages carry foreign prebuilds as inert data.
	// Only the amd64 objects can be loaded by this runtime's kernel/loader.
	if le.Uint16(body[18:]) != 62 {
		return nil, nil
	}
	if le.Uint16(body[54:]) != 56 {
		return nil, errInput
	}
	at := le.Uint64(body[32:])
	count := uint64(le.Uint16(body[56:]))
	size := uint64(len(body))
	if count == 0 || count > 1024 || at > size || count*56 > size-at {
		return nil, errInput
	}
	segments := []segment{}
	result := &dependency{}
	var dynamic []byte
	for i := uint64(0); i < count; i++ {
		h := body[at+i*56 : at+(i+1)*56]
		s := segment{le.Uint32(h), le.Uint64(h[8:]), le.Uint64(h[16:]), le.Uint64(h[32:])}
		if s.off > size || s.size > size-s.off {
			return nil, errInput
		}
		segments = append(segments, s)
		if s.kind == 3 {
			value, e := cstring(body[s.off:s.off+s.size], 0)
			if e != nil || !path.IsAbs(value) || path.Clean(value) != value {
				return nil, errInput
			}
			result.interpreter = value
		}
		if s.kind == 2 {
			if dynamic != nil || s.size > 8<<20 || s.size%16 != 0 {
				return nil, errInput
			}
			dynamic = body[s.off : s.off+s.size]
		}
	}
	var table, tableSize uint64
	needs := []uint64{}
	paths := []uint64{}
	terminated := dynamic == nil
	for i := 0; i < len(dynamic); i += 16 {
		tag, value := le.Uint64(dynamic[i:]), le.Uint64(dynamic[i+8:])
		if tag == 0 {
			terminated = true
			break
		}
		switch tag {
		case 1:
			needs = append(needs, value)
		case 5:
			table = value
		case 10:
			tableSize = value
		case 15, 29:
			paths = append(paths, value)
		}
	}
	if !terminated {
		return nil, errInput
	}
	if len(needs) == 0 && len(paths) == 0 {
		return result, nil
	}
	if tableSize == 0 || tableSize > 16<<20 || len(needs) > 1024 {
		return nil, errInput
	}
	var stringsTable []byte
	for _, s := range segments {
		if s.kind == 1 && table >= s.vaddr && table-s.vaddr <= s.size && tableSize <= s.size-(table-s.vaddr) {
			start := s.off + table - s.vaddr
			stringsTable = body[start : start+tableSize]
			break
		}
	}
	if stringsTable == nil {
		return nil, errInput
	}
	for _, offset := range needs {
		value, e := cstring(stringsTable, offset)
		if e != nil {
			return nil, e
		}
		result.needed = append(result.needed, value)
	}
	for _, offset := range paths {
		value, e := cstring(stringsTable, offset)
		if e != nil {
			return nil, e
		}
		// glibc decompose_rpath ignores an entirely empty tag; an empty
		// component of a nonempty tag still denotes cwd and is refused above.
		if value != "" {
			result.paths = append(result.paths, strings.Split(value, ":")...)
		}
	}
	return result, nil
}
func cstring(body []byte, offset uint64) (string, error) {
	if offset >= uint64(len(body)) {
		return "", errInput
	}
	end := offset
	for end < uint64(len(body)) && end-offset <= 4096 {
		if body[end] == 0 {
			return string(body[offset:end]), nil
		}
		end++
	}
	return "", errInput
}
func (p *packer) write(output string) error {
	f, err := os.OpenFile(output, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer f.Close()
	hash := sha256.New()
	w := tar.NewWriter(io.MultiWriter(f, hash))
	names := make([]string, 0, len(p.files)+len(p.dirs))
	for name := range p.dirs {
		names = append(names, name)
	}
	for name := range p.files {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		header := &tar.Header{Name: name, Mode: 0555, Typeflag: tar.TypeDir, Format: tar.FormatUSTAR}
		item, regular := p.files[name]
		if regular {
			header.Mode = item.Mode
			header.Typeflag = tar.TypeReg
			header.Size = item.Size
		}
		if err := w.WriteHeader(header); err != nil {
			return err
		}
		if regular {
			if _, err := w.Write(item.body); err != nil {
				return err
			}
		}
	}
	if err := w.Close(); err != nil {
		return err
	}
	if err := f.Sync(); err != nil {
		return err
	}
	info, err := f.Stat()
	if err != nil {
		return err
	}
	manifest := struct {
		Schema    int             `json:"schema"`
		SHA256    string          `json:"sha256"`
		Size      int64           `json:"size"`
		DataBytes int64           `json:"dataBytes"`
		Entries   int             `json:"entries"`
		Files     map[string]file `json:"files"`
	}{1, hex.EncodeToString(hash.Sum(nil)), info.Size(), p.bytes, len(names), p.files}
	encoded, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return err
	}
	receipt, err := os.OpenFile(output+".json", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer receipt.Close()
	if _, err := receipt.Write(append(encoded, '\n')); err != nil {
		return err
	}
	return receipt.Sync()
}
func build(payload, launcher, output string, extra []string) error {
	root, err := filepath.Abs(payload)
	if err != nil {
		return err
	}
	p := &packer{files: map[string]file{}, dirs: map[string]bool{}, payload: root}
	for _, name := range []string{"proc", "dev", "tmp", "run", "home/worker", "project", "session", "agent", "libexec", "mnt"} {
		if err := p.directory(name); err != nil {
			return err
		}
	}
	if err := p.add(launcher, "libexec/bwrap"); err != nil {
		return fmt.Errorf("static launcher: %w", err)
	}
	err = filepath.WalkDir(root, func(source string, item os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		rel, e := filepath.Rel(root, source)
		if e != nil {
			return e
		}
		if rel == "." {
			return nil
		}
		name := path.Join("opt/sepia", filepath.ToSlash(rel))
		if item.IsDir() {
			return p.directory(name)
		}
		if err := p.add(source, name); err != nil {
			return fmt.Errorf("payload member %s: %w", name, err)
		}
		return nil
	})
	if err != nil {
		return err
	}
	for _, source := range extra {
		if !filepath.IsAbs(source) {
			return errInput
		}
		if err := p.add(source, strings.TrimPrefix(filepath.Clean(source), "/")); err != nil {
			return fmt.Errorf("explicit tool %s: %w", source, err)
		}
	}
	return p.write(output)
}
func main() {
	if len(os.Args) < 4 {
		fmt.Fprintln(os.Stderr, "usage: runtime-pack PAYLOAD STATIC_BWRAP NEW_ARCHIVE [ABSOLUTE_TOOL...]")
		os.Exit(2)
	}
	if err := build(os.Args[1], os.Args[2], os.Args[3], os.Args[4:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
