package languageassets

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"os"
	"path/filepath"
	"testing"
)

func packed(t *testing.T, headers []*tar.Header) []byte {
	t.Helper()
	var buf bytes.Buffer
	g := gzip.NewWriter(&buf)
	w := tar.NewWriter(g)
	for _, h := range headers {
		if e := w.WriteHeader(h); e != nil {
			t.Fatal(e)
		}
		if h.Typeflag == tar.TypeReg && h.Size > 0 {
			if _, e := w.Write(bytes.Repeat([]byte("x"), int(h.Size))); e != nil {
				t.Fatal(e)
			}
		}
	}
	if e := w.Close(); e != nil {
		t.Fatal(e)
	}
	if e := g.Close(); e != nil {
		t.Fatal(e)
	}
	return buf.Bytes()
}
func TestLanguageAssetsRejectArchiveIdentityAndUnsafeEntries(t *testing.T) {
	good := &tar.Header{Name: "package/dist/pyright-langserver.js", Typeflag: tar.TypeReg, Size: 1, Mode: 0600}
	if ExtractPyright(bytes.NewReader(packed(t, []*tar.Header{good})), filepath.Join(t.TempDir(), "target")) == nil {
		t.Fatal("unpinned archive accepted")
	}
	for _, name := range []string{"package/../escape", "package//absolute", "package/dist/../evil", "dist/no-prefix", "package/dist/evil\\name", "package/dist/evil\nname"} {
		h := *good
		h.Name = name
		if extract(packed(t, []*tar.Header{&h}), filepath.Join(t.TempDir(), "target")) == nil {
			t.Fatalf("unsafe name accepted: %q", name)
		}
	}
	for _, kind := range []byte{tar.TypeSymlink, tar.TypeLink, tar.TypeDir, tar.TypeFifo} {
		h := *good
		h.Typeflag = kind
		h.Size = 0
		h.Linkname = "../../escape"
		if extract(packed(t, []*tar.Header{&h}), filepath.Join(t.TempDir(), "target")) == nil {
			t.Fatalf("entry kind accepted: %v", kind)
		}
	}
	skipped := *good
	skipped.Name = "package/install.js"
	if extract(packed(t, []*tar.Header{&skipped, &skipped}), filepath.Join(t.TempDir(), "target")) == nil {
		t.Fatal("duplicate excluded entry accepted")
	}
	if extract(packed(t, []*tar.Header{good, good}), filepath.Join(t.TempDir(), "target")) == nil {
		t.Fatal("duplicate accepted")
	}
	if extract(packed(t, []*tar.Header{good}), t.TempDir()) == nil {
		t.Fatal("existing output accepted")
	}
}
func TestLanguageAssetsKeepOnlyServerAndLicense(t *testing.T) {
	names := []string{"package/dist/pyright-langserver.js", "package/dist/typeshed-fallback/stdlib/os/__init__.pyi", "package/LICENSE.txt", "package/package.json", "package/install.js", "package/dist/pyright-langserver.js.map"}
	var headers []*tar.Header
	for _, name := range names {
		headers = append(headers, &tar.Header{Name: name, Typeflag: tar.TypeReg, Mode: 0600, Size: 1})
	}
	target := filepath.Join(t.TempDir(), "target")
	if e := extract(packed(t, headers), target); e != nil {
		t.Fatal(e)
	}
	for i, name := range names {
		_, e := os.Stat(filepath.Join(target, name[len("package/"):]))
		if i < 4 && e != nil || i >= 4 && !os.IsNotExist(e) {
			t.Fatalf("selection %s: %v", name, e)
		}
	}
}
func TestLanguageAssetsVerifiedPinnedArchive(t *testing.T) {
	source := os.Getenv("SEPIA_TEST_PYRIGHT_ARCHIVE")
	if source == "" {
		t.Skip("pinned release input required")
	}
	f, e := os.Open(source)
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	target := filepath.Join(t.TempDir(), "target")
	if e = ExtractPyright(f, target); e != nil {
		t.Fatal(e)
	}
	if info, e := os.Stat(filepath.Join(target, "dist/pyright-langserver.js")); e != nil || info.Size() < 1000 {
		t.Fatal("server missing", e)
	}
}
