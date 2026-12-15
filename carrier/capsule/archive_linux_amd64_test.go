//go:build linux && amd64

package capsule

import (
	"archive/tar"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"testing"
	"time"
	"unsafe"
)

type member struct {
	name string
	body []byte
	kind byte
	mode int64
	link string
}

func fixture(t *testing.T) []member {
	t.Helper()
	body := elfFixture()
	return []member{{name: "libexec/", kind: tar.TypeDir, mode: 0555}, {name: "libexec/bwrap", body: body, kind: tar.TypeReg, mode: 0555}, {name: "pkg/", kind: tar.TypeDir, mode: 0555}, {name: "pkg/main.js", body: []byte("qualified"), kind: tar.TypeReg, mode: 0444}}
}
func encoded(t *testing.T, members []member) []byte {
	t.Helper()
	var b bytes.Buffer
	w := tar.NewWriter(&b)
	for _, m := range members {
		h := &tar.Header{Name: m.name, Size: int64(len(m.body)), Mode: m.mode, Typeflag: m.kind, Linkname: m.link, Format: tar.FormatUSTAR}
		if e := w.WriteHeader(h); e != nil {
			t.Fatal(e)
		}
		if _, e := w.Write(m.body); e != nil {
			t.Fatal(e)
		}
	}
	if e := w.Close(); e != nil {
		t.Fatal(e)
	}
	return b.Bytes()
}
func stored(t *testing.T, b []byte) *os.File {
	t.Helper()
	p := filepath.Join(t.TempDir(), "runtime.tar")
	if e := os.WriteFile(p, b, 0600); e != nil {
		t.Fatal(e)
	}
	f, e := os.Open(p)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { f.Close() })
	return f
}
func outputRoot(t *testing.T) *os.Root {
	t.Helper()
	p := t.TempDir()
	if e := os.Chmod(p, 0700); e != nil {
		t.Fatal(e)
	}
	r, e := os.OpenRoot(p)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { r.Close() })
	t.Cleanup(func() {
		if e := filepath.WalkDir(p, func(name string, d fs.DirEntry, e error) error {
			if e != nil {
				return e
			}
			if d.IsDir() {
				return os.Chmod(name, 0700)
			}
			return nil
		}); e != nil {
			t.Error(e)
		}
	})
	return r
}

var limits = Limits{Entries: 100, Bytes: 32 << 20, Depth: 10}

func TestArchiveTaskProjectionRetainsOrdinaryRuntime(t *testing.T) {
	const prefix = "opt/sepia/libexec/"
	members := fixture(t)
	for _, name := range []string{"opt/", "opt/sepia/", prefix, prefix + "typescript/", prefix + "typescript/lib/", prefix + "pyright/", prefix + "gopls/"} {
		members = append(members, member{name: name, kind: tar.TypeDir, mode: 0555})
	}
	omitted := []string{prefix + "typescript/lib/tsc", prefix + "pyright/server", prefix + "gopls/gopls"}
	kept := []string{prefix + "typescript-old", prefix + "pyright2", prefix + "gopls-extra", prefix + "session-init", "pkg/gopls", "pyright"}
	for _, name := range append(kept, omitted...) {
		members = append(members, member{name: name, body: []byte(name), kind: tar.TypeReg, mode: 0444})
	}
	body := encoded(t, members)
	a, err := Snapshot(stored(t, body), sha256.Sum256(body), int64(len(body)), limits)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	task, full := outputRoot(t), outputRoot(t)
	if err := a.ExpandTask(task); err != nil {
		t.Fatal(err)
	}
	if err := a.Expand(full); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"typescript", "pyright", "gopls"} {
		if _, err := task.Stat(prefix + name); !errors.Is(err, fs.ErrNotExist) {
			t.Fatalf("task retained %s: %v", name, err)
		}
	}
	for _, root := range []*os.Root{task, full} {
		for _, name := range []string{"libexec/bwrap", "opt/sepia/libexec"} {
			if info, err := root.Stat(name); err != nil || info.Mode().Perm() != 0555 {
				t.Fatalf("missing or writable %s: %v", name, err)
			}
		}
		for _, name := range kept {
			if data, err := root.ReadFile(name); err != nil || string(data) != name {
				t.Fatalf("runtime lost %s: %v", name, err)
			}
		}
	}
	for _, name := range omitted {
		if data, err := full.ReadFile(name); err != nil || string(data) != name {
			t.Fatalf("ordinary runtime lost %s: %v", name, err)
		}
	}
	members = append(members, member{name: prefix + "gopls/bad", kind: tar.TypeReg, mode: 0777})
	body = encoded(t, members)
	if _, err := Snapshot(stored(t, body), sha256.Sum256(body), int64(len(body)), limits); !errors.Is(err, ErrArchive) {
		t.Fatal("omitted assets must still pass inspection", err)
	}
}

func TestArchiveSnapshotSurvivesInputReplacementAndClosesAuthority(t *testing.T) {
	m := append(fixture(t), member{name: "pkg/empty", kind: tar.TypeReg, mode: 0444})
	b := encoded(t, m)
	source := stored(t, b)
	a, e := Snapshot(source, sha256.Sum256(b), int64(len(b)), limits)
	if e != nil {
		t.Fatal(e)
	}
	defer a.Close()
	if e := os.WriteFile(source.Name(), []byte("replaced"), 0600); e != nil {
		t.Fatal(e)
	}
	d, e := a.Descriptor()
	if e != nil {
		t.Fatal(e)
	}
	defer d.Close()
	seals, _, errno := syscall.Syscall(syscall.SYS_FCNTL, d.Fd(), 1034, 0)
	if errno != 0 || seals&0x2f != 0x2f {
		t.Fatal("archive is not fully sealed")
	}
	if e := d.Chmod(0500); e == nil {
		t.Fatal("data archive became executable")
	}
	root := outputRoot(t)
	if e := a.Expand(root); e != nil {
		t.Fatal(e)
	}
	got, e := root.ReadFile("pkg/main.js")
	if e != nil || string(got) != "qualified" {
		t.Fatal("sealed runtime changed with its source")
	}
	if empty, e := root.ReadFile("pkg/empty"); e != nil || len(empty) != 0 {
		t.Fatal("empty member changed", e)
	}
	for _, name := range []string{"libexec", "pkg", "libexec/bwrap"} {
		info, e := root.Stat(name)
		if e != nil || info.Mode().Perm() != 0555 {
			t.Fatalf("runtime mode: %s %v", name, e)
		}
	}
	info, e := root.Stat("pkg/main.js")
	if e != nil || info.Mode().Perm() != 0444 {
		t.Fatal("data mode not normalized")
	}
	if e := a.Close(); e != nil {
		t.Fatal(e)
	}
	if _, e := a.Descriptor(); !errors.Is(e, ErrArchive) {
		t.Fatal("closed archive retained authority")
	}
	other, e := ReadSealed(d, sha256.Sum256(b), int64(len(b)), limits)
	if e != nil {
		t.Fatal(e)
	}
	other.Close()
}

func TestArchiveRequiresSealsDigestAndExactSize(t *testing.T) {
	b := encoded(t, fixture(t))
	source := stored(t, b)
	digest := sha256.Sum256(b)
	if a, e := ReadSealed(source, digest, int64(len(b)), limits); a != nil || !errors.Is(e, ErrArchive) {
		if a != nil {
			a.Close()
		}
		t.Fatal("ordinary archive passed inherited-FD admission")
	}
	for _, size := range []int64{0, int64(len(b)) - 1, int64(len(b)) + 1, maxArchiveBytes + 1} {
		if a, e := Snapshot(source, digest, size, limits); a != nil || !errors.Is(e, ErrArchive) {
			if a != nil {
				a.Close()
			}
			t.Fatalf("size admitted: %d %v", size, e)
		}
	}
	digest[0] ^= 1
	if a, e := Snapshot(source, digest, int64(len(b)), limits); a != nil || !errors.Is(e, ErrArchive) {
		if a != nil {
			a.Close()
		}
		t.Fatal("digest mismatch admitted")
	}
}

func TestArchiveRefusesNonClosedLayouts(t *testing.T) {
	for _, kind := range []string{"absolute", "parent", "unclean", "symlink", "hardlink", "fifo", "duplicate", "missing-parent", "privileged", "writable", "missing-launcher", "dynamic-launcher", "trailing"} {
		t.Run(kind, func(t *testing.T) {
			m := fixture(t)
			switch kind {
			case "absolute":
				m[3].name = "/outside"
			case "parent":
				m[3].name = "../outside"
			case "unclean":
				m[3].name = "pkg/./main.js"
			case "symlink":
				m[3] = member{name: "pkg/link", kind: tar.TypeSymlink, mode: 0444, link: "/outside"}
			case "hardlink":
				m[3] = member{name: "pkg/link", kind: tar.TypeLink, mode: 0444, link: "libexec/bwrap"}
			case "fifo":
				m[3] = member{name: "pkg/pipe", kind: tar.TypeFifo, mode: 0444}
			case "duplicate":
				m = append(m, m[3])
			case "missing-parent":
				m[3].name = "missing/main.js"
			case "privileged":
				m[3].mode = 04755
			case "writable":
				m[3].mode = 0644
			case "missing-launcher":
				m[1].name = "libexec/other"
			case "dynamic-launcher":
				binary.LittleEndian.PutUint32(m[1].body[64:], 2)
			}
			b := encoded(t, m)
			if kind == "trailing" {
				b = append(b, make([]byte, 512)...)
				b[len(b)-1] = 1
			}
			a, e := Snapshot(stored(t, b), sha256.Sum256(b), int64(len(b)), limits)
			if a != nil {
				a.Close()
			}
			if !errors.Is(e, ErrArchive) {
				t.Fatalf("unsafe archive admitted: %v", e)
			}
		})
	}
}

// Fixed ELF64 ET_EXEC fixture with one file-backed executable PT_LOAD.
// Structural admission does not attest bootstrap semantics: the trusted digest
// must identify the separately qualified bwrap build. This fixture is never run.
func elfFixture() []byte {
	b := make([]byte, 128)
	copy(b, []byte{0x7f, 'E', 'L', 'F', 2, 1, 1})
	p := binary.LittleEndian
	p.PutUint16(b[16:], 2)
	p.PutUint16(b[18:], 62)
	p.PutUint32(b[20:], 1)
	p.PutUint64(b[24:], 0x400078)
	p.PutUint64(b[32:], 64)
	p.PutUint16(b[52:], 64)
	p.PutUint16(b[54:], 56)
	p.PutUint16(b[56:], 1)
	p.PutUint32(b[64:], 1)
	p.PutUint32(b[68:], 5)
	p.PutUint64(b[80:], 0x400000)
	p.PutUint64(b[96:], 128)
	p.PutUint64(b[104:], 128)
	p.PutUint64(b[112:], 4096)
	return b
}

func TestArchiveRejectsUnterminatedAndHiddenHeaders(t *testing.T) {
	base := encoded(t, fixture(t))
	badPadding := append([]byte{}, base...)
	badPadding[len(base)-1025] = 1
	// An auxiliary PAX header is never a logical member returned by tar.Reader.
	var pax bytes.Buffer
	w := tar.NewWriter(&pax)
	h := &tar.Header{Name: "metadata", Mode: 0444, Typeflag: tar.TypeReg, Format: tar.FormatPAX, ModTime: time.Unix(1, 250000000)}
	if e := w.WriteHeader(h); e != nil {
		t.Fatal(e)
	}
	if e := w.Close(); e != nil {
		t.Fatal(e)
	}
	physical := pax.Bytes()
	if physical[156] != 'x' {
		t.Fatal("fixture did not emit a physical PAX header")
	}
	for name, b := range map[string][]byte{
		"no terminator": base[:len(base)-1024], "one zero block": base[:len(base)-512],
		"nonzero member padding": badPadding,
		"partial zero padding":   append(append([]byte{}, base...), 0),
		"hidden PAX":             append(append([]byte{}, physical[:1024]...), base...),
		"hidden PAX chain":       append(append(append([]byte{}, physical[:1024]...), physical[:1024]...), base...),
	} {
		t.Run(name, func(t *testing.T) {
			a, e := Snapshot(stored(t, b), sha256.Sum256(b), int64(len(b)), limits)
			if a != nil {
				a.Close()
			}
			if !errors.Is(e, ErrArchive) {
				t.Fatal("noncanonical physical tar admitted")
			}
		})
	}
	b := append(append([]byte{}, base...), make([]byte, 1024)...)
	a, e := Snapshot(stored(t, b), sha256.Sum256(b), int64(len(b)), limits)
	if e != nil {
		t.Fatal("complete zero padding refused", e)
	}
	a.Close()
}

func TestArchiveRequiresLoadableStaticBootstrap(t *testing.T) {
	for _, kind := range []string{"no-load", "no-programs", "non-executable", "unmapped-entry", "file-short", "memory-short", "address-overflow", "interpreter", "dynamic", "page-alignment", "invalid-alignment", "too-many-programs", "bad-program-offset"} {
		t.Run(kind, func(t *testing.T) {
			m := fixture(t)
			b := m[1].body
			p := binary.LittleEndian
			switch kind {
			case "no-load":
				p.PutUint32(b[64:], 4)
			case "no-programs":
				p.PutUint16(b[56:], 0)
			case "non-executable":
				p.PutUint32(b[68:], 4)
			case "unmapped-entry":
				p.PutUint64(b[24:], 0x500000)
			case "file-short":
				p.PutUint64(b[72:], 100)
			case "memory-short":
				p.PutUint64(b[104:], 127)
			case "address-overflow":
				p.PutUint64(b[80:], ^uint64(0)-63)
			case "interpreter", "dynamic":
				b = append(b, make([]byte, 56)...)
				m[1].body = b
				p.PutUint16(b[56:], 2)
				p.PutUint64(b[96:], uint64(len(b)))
				p.PutUint64(b[104:], uint64(len(b)))
				if kind == "interpreter" {
					p.PutUint32(b[120:], 3)
				} else {
					p.PutUint32(b[120:], 2)
				}
			case "page-alignment":
				p.PutUint64(b[72:], 1)
				p.PutUint64(b[96:], 127)
				p.PutUint64(b[112:], 1)
			case "invalid-alignment":
				p.PutUint64(b[112:], 3)
			case "too-many-programs":
				m[1].body = append(b, make([]byte, 1025*56)...)
				p.PutUint16(m[1].body[56:], 1025)
			case "bad-program-offset":
				p.PutUint64(b[32:], ^uint64(0))
			}
			archive := encoded(t, m)
			a, e := Snapshot(stored(t, archive), sha256.Sum256(archive), int64(len(archive)), limits)
			if a != nil {
				a.Close()
			}
			if !errors.Is(e, ErrArchive) {
				t.Fatal("unloadable bootstrap admitted")
			}
		})
	}
}

func TestArchiveInheritedFIFOIsRejectedWithoutBlocking(t *testing.T) {
	const flag = "SEPIA_CAPSULE_FIFO_HELPER"
	if os.Getenv(flag) == "1" {
		name := filepath.Join(t.TempDir(), "pipe")
		if e := syscall.Mkfifo(name, 0600); e != nil {
			t.Fatal(e)
		}
		fd, e := syscall.Open(name, syscall.O_RDONLY|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0)
		if e != nil {
			t.Fatal(e)
		}
		f := os.NewFile(uintptr(fd), "pipe")
		defer f.Close()
		a, e := ReadSealed(f, [32]byte{}, 1024, limits)
		if a != nil {
			a.Close()
		}
		if !errors.Is(e, ErrArchive) {
			t.Fatal("FIFO admitted")
		}
		return
	}
	exe, e := os.Executable()
	if e != nil {
		t.Fatal(e)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, exe, "-test.run=^TestArchiveInheritedFIFOIsRejectedWithoutBlocking$")
	cmd.Env = []string{flag + "=1", "TMPDIR=" + t.TempDir()}
	if out, e := cmd.CombinedOutput(); e != nil {
		t.Fatalf("inherited FIFO blocked or failed: %v %s", e, out)
	}
}

func TestArchiveRejectsIncompleteKernelSeals(t *testing.T) {
	b := encoded(t, fixture(t))
	digest := sha256.Sum256(b)
	for _, mask := range []uintptr{0, 1, 2, 4, 8, 0x0f, 0x27, 0x2b, 0x2d, 0x2e} {
		t.Run(fmt.Sprint(mask), func(t *testing.T) {
			name, _ := syscall.BytePtrFromString("capsule-test")
			fd, _, errno := syscall.Syscall(319, uintptr(unsafe.Pointer(name)), 0x13, 0)
			if errno != 0 {
				t.Fatal(errno)
			}
			f := os.NewFile(fd, "capsule-test")
			defer f.Close()
			if _, e := f.Write(b); e != nil {
				t.Fatal(e)
			}
			if e := f.Chmod(0400); e != nil {
				t.Fatal(e)
			}
			if _, _, errno := syscall.Syscall(syscall.SYS_FCNTL, fd, 1033, mask); errno != 0 {
				t.Fatal(errno)
			}
			actual, _, errno := syscall.Syscall(syscall.SYS_FCNTL, fd, 1034, 0)
			if errno != 0 || actual != mask {
				t.Fatalf("fixture seals differ: got %x want %x error %v", actual, mask, errno)
			}
			a, e := ReadSealed(f, digest, int64(len(b)), limits)
			if a != nil {
				a.Close()
			}
			if !errors.Is(e, ErrArchive) {
				t.Fatal("incomplete seals admitted")
			}
		})
	}
}

func TestArchiveProgramQualificationIgnoresSectionMetadata(t *testing.T) {
	b := elfFixture()
	// The kernel loads programs without a section table. An out-of-file section
	// table must not be read, allocated or decompressed by runtime admission.
	binary.LittleEndian.PutUint64(b[40:], 1<<50)
	binary.LittleEndian.PutUint16(b[58:], 64)
	binary.LittleEndian.PutUint16(b[60:], 2)
	binary.LittleEndian.PutUint16(b[62:], 1)
	m := fixture(t)
	m[1].body = b
	archive := encoded(t, m)
	a, e := Snapshot(stored(t, archive), sha256.Sum256(archive), int64(len(archive)), limits)
	if e != nil {
		t.Fatal("admission read unused section metadata", e)
	}
	a.Close()
}

func TestArchiveBudgetsAndPrivateExpansion(t *testing.T) {
	b := encoded(t, fixture(t))
	source := stored(t, b)
	digest := sha256.Sum256(b)
	for _, l := range []Limits{{}, {Entries: 3, Bytes: 32 << 20, Depth: 10}, {Entries: 100, Bytes: 1, Depth: 10}, {Entries: 100, Bytes: 32 << 20, Depth: 1}} {
		a, e := Snapshot(source, digest, int64(len(b)), l)
		if a != nil {
			a.Close()
		}
		if !errors.Is(e, ErrArchive) {
			t.Fatal("runtime budget ignored")
		}
	}
	a, e := Snapshot(source, digest, int64(len(b)), limits)
	if e != nil {
		t.Fatal(e)
	}
	defer a.Close()
	root := outputRoot(t)
	f, e := root.Create("existing")
	if e != nil {
		t.Fatal(e)
	}
	f.Close()
	if e := a.Expand(root); !errors.Is(e, ErrArchive) {
		t.Fatal("populated output admitted")
	}
	if e := root.Remove("existing"); e != nil {
		t.Fatal(e)
	}
	if e := root.Chmod(".", 0755); e != nil {
		t.Fatal(e)
	}
	if e := a.Expand(root); !errors.Is(e, ErrArchive) {
		t.Fatal("public output admitted")
	}
	if e := root.Chmod(".", 0700); e != nil {
		t.Fatal(e)
	}
	previous := syscall.Umask(0777)
	e = a.Expand(root)
	syscall.Umask(previous)
	if e != nil {
		t.Fatal(e)
	}
}

func TestArchiveDescriptionIsOwnedAndClosesWithArchive(t *testing.T) {
	body := encoded(t, fixture(t))
	expected := sha256.Sum256(body)
	limits := Limits{Entries: 4, Bytes: 1 << 20, Depth: 10}
	archive, err := Snapshot(stored(t, body), expected, int64(len(body)), limits)
	if err != nil {
		t.Fatal(err)
	}
	description, err := archive.Description()
	if err != nil || description.Digest != expected || description.Size != int64(len(body)) || description.Limits != limits || description.DataBytes != int64(len(elfFixture())+len("qualified")) {
		t.Fatal("incorrect description", description, err)
	}
	description.Digest[0] ^= 1
	description.Limits.Bytes = 0
	actual, err := archive.Description()
	if err != nil || actual.Digest != expected || actual.Limits != limits {
		t.Fatal("borrowed description", actual, err)
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := archive.Description(); err == nil {
		t.Fatal("closed archive described")
	}
	var absent *Archive
	if _, err := absent.Description(); err == nil {
		t.Fatal("nil archive described")
	}
}
