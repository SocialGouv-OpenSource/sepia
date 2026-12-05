//go:build linux && amd64

package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"

	"sepia/carrier/capsule"
)

func executable() []byte {
	b := make([]byte, 128)
	copy(b, []byte{127, 'E', 'L', 'F', 2, 1, 1})
	le := binary.LittleEndian
	le.PutUint16(b[16:], 2)
	le.PutUint16(b[18:], 62)
	le.PutUint32(b[20:], 1)
	le.PutUint64(b[24:], 0x400078)
	le.PutUint64(b[32:], 64)
	le.PutUint16(b[52:], 64)
	le.PutUint16(b[54:], 56)
	le.PutUint16(b[56:], 1)
	le.PutUint32(b[64:], 1)
	le.PutUint32(b[68:], 5)
	le.PutUint64(b[80:], 0x400000)
	le.PutUint64(b[96:], 128)
	le.PutUint64(b[104:], 128)
	le.PutUint64(b[112:], 4096)
	return b
}
func dynamic() []byte {
	b := append(executable(), make([]byte, 512-128)...)
	le := binary.LittleEndian
	le.PutUint16(b[56:], 2)
	le.PutUint64(b[96:], 512)
	le.PutUint64(b[104:], 512)
	le.PutUint32(b[120:], 2)
	le.PutUint64(b[128:], 256)
	le.PutUint64(b[152:], 80)
	for i, pair := range [][2]uint64{{5, 0x400180}, {10, 64}, {1, 0}, {29, 16}, {0, 0}} {
		le.PutUint64(b[256+16*i:], pair[0])
		le.PutUint64(b[264+16*i:], pair[1])
	}
	copy(b[384:], "libfixture.so\x00")
	copy(b[400:], "$ORIGIN\x00")
	return b
}
func TestRuntimePackReadsBoundedProgramDependencyMetadata(t *testing.T) {
	body := dynamic()
	result, e := elfDependencies(body)
	if e != nil || len(result.needed) != 1 || result.needed[0] != "libfixture.so" || len(result.paths) != 1 || result.paths[0] != "$ORIGIN" {
		t.Fatalf("dependencies: %+v %v", result, e)
	}
	for _, kind := range []string{"abi", "program-count", "program-offset", "segment-end", "missing-terminator", "string-table-size", "string-table-address", "needed-offset", "unterminated-name"} {
		t.Run(kind, func(t *testing.T) {
			b := dynamic()
			le := binary.LittleEndian
			switch kind {
			case "abi":
				b[4] = 1
			case "program-count":
				le.PutUint16(b[56:], 65535)
			case "program-offset":
				le.PutUint64(b[32:], ^uint64(0))
			case "segment-end":
				le.PutUint64(b[96:], 1024)
			case "missing-terminator":
				le.PutUint64(b[320:], 1)
			case "string-table-size":
				le.PutUint64(b[280:], 17<<20)
			case "string-table-address":
				le.PutUint64(b[264:], ^uint64(0))
			case "needed-offset":
				le.PutUint64(b[296:], 65)
			case "unterminated-name":
				for i := 384; i < 448; i++ {
					b[i] = 'x'
				}
			}
			if _, e := elfDependencies(b); e == nil {
				t.Fatal("malformed ELF accepted")
			}
		})
	}

	large := append(dynamic(), make([]byte, (17<<20)+512-512)...)
	binary.LittleEndian.PutUint64(large[96:], uint64(len(large)))
	binary.LittleEndian.PutUint64(large[104:], uint64(len(large)))
	binary.LittleEndian.PutUint64(large[280:], 17<<20)
	if _, err := elfDependencies(large); err == nil {
		t.Fatal("oversized mapped string table admitted")
	}
	foreign := dynamic()
	binary.LittleEndian.PutUint16(foreign[18:], 183)
	if d, e := elfDependencies(foreign); e != nil || d != nil {
		t.Fatal("foreign prebuild must remain opaque", e)
	}
	body = dynamic()
	body[400] = 0
	result, e = elfDependencies(body)
	if e != nil || len(result.paths) != 0 {
		t.Fatal("empty whole runpath not ignored", e)
	}
}
func TestRuntimePackIsDeterministicAndAdmittedByCapsule(t *testing.T) {
	root := t.TempDir()
	payload := filepath.Join(root, "payload")
	if e := os.MkdirAll(filepath.Join(payload, "pkg"), 0700); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(filepath.Join(payload, "pkg/main.js"), []byte("console.log('runtime')"), 0444); e != nil {
		t.Fatal(e)
	}
	launcher := filepath.Join(root, "bwrap")
	if e := os.WriteFile(launcher, executable(), 0555); e != nil {
		t.Fatal(e)
	}
	first, second := filepath.Join(root, "one.tar"), filepath.Join(root, "two.tar")
	for _, out := range []string{first, second} {
		if e := build(payload, launcher, out, nil); e != nil {
			t.Fatal(e)
		}
	}
	one, e := os.ReadFile(first)
	if e != nil {
		t.Fatal(e)
	}
	two, e := os.ReadFile(second)
	if e != nil {
		t.Fatal(e)
	}
	if !bytes.Equal(one, two) {
		t.Fatal("nondeterministic archive")
	}
	f, e := os.Open(first)
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	a, e := capsule.Snapshot(f, sha256.Sum256(one), int64(len(one)), capsule.Limits{Entries: 100, Bytes: 1 << 20, Depth: 10})
	if e != nil {
		t.Fatal(e)
	}
	defer a.Close()
	if e := os.WriteFile(first, []byte("previous output"), 0600); e != nil {
		t.Fatal(e)
	}
	if e := build(payload, launcher, first, nil); e == nil {
		t.Fatal("existing output overwritten")
	}
	kept, e := os.ReadFile(first)
	if e != nil || string(kept) != "previous output" {
		t.Fatal("failed build changed existing output", e)
	}
}
func TestRuntimePackRefusesConflictingNamesAndRelativeLookup(t *testing.T) {
	root := t.TempDir()
	one, two := filepath.Join(root, "one"), filepath.Join(root, "two")
	if e := os.WriteFile(one, []byte("first"), 0444); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(two, []byte("second"), 0444); e != nil {
		t.Fatal(e)
	}
	p := &packer{files: map[string]file{}, dirs: map[string]bool{}, payload: root}
	if e := p.add(one, "pkg/file"); e != nil {
		t.Fatal(e)
	}
	if e := p.add(two, "pkg/file"); e == nil {
		t.Fatal("collision admitted")
	}
	for _, name := range []string{"../outside", "/outside", "pkg/../outside", "pkg\\file", "."} {
		if e := p.add(one, name); e == nil {
			t.Fatal("unsafe name admitted", name)
		}
	}
	t.Chdir(root)
	if e := os.WriteFile(filepath.Join(root, "libfixture.so"), executable(), 0555); e != nil {
		t.Fatal(e)
	}
	b := dynamic()
	copy(b[400:], ".\x00")
	input := filepath.Join(root, "relative-elf")
	if e := os.WriteFile(input, b, 0555); e != nil {
		t.Fatal(e)
	}
	if e := p.add(input, "program"); e == nil {
		t.Fatal("relative search path admitted")
	}
}
