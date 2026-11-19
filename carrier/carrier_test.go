package main

// The manifest, the extraction and the verification, on a payload small enough to read:
// every forged archive is refused, naming the entry, and leaves nothing behind; a store made
// from the right archive holds, and what changes it is named.

import (
	"archive/tar"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type member struct {
	name   string
	flag   byte
	body   string
	target string
}

func archiveOf(members []member) []byte {
	var out bytes.Buffer
	w := tar.NewWriter(&out)
	for _, m := range members {
		h := &tar.Header{Name: m.name, Typeflag: m.flag, Mode: 0o644, Linkname: m.target, Format: tar.FormatPAX}
		if m.flag == tar.TypeReg {
			h.Size = int64(len(m.body))
		}
		if err := w.WriteHeader(h); err != nil {
			panic(err)
		}
		if m.flag == tar.TypeReg {
			w.Write([]byte(m.body))
		}
	}
	w.Close()
	return out.Bytes()
}

func sum(body string) string {
	h := sha256.Sum256([]byte(body))
	return hex.EncodeToString(h[:])
}

const testPieceSize = 4

// pieces splits a body the way scripts/payload.mjs does, in pieces of testPieceSize bytes.
func pieces(body string) []string {
	if body == "" {
		return []string{sum("")}
	}
	var pieces []string
	for at := 0; at < len(body); at += testPieceSize {
		end := min(at+testPieceSize, len(body))
		pieces = append(pieces, sum(body[at:end]))
	}
	return pieces
}

// smallManifest is a folder and files.
func smallManifest(t *testing.T) (*Manifest, []byte) {
	t.Helper()
	entries := []Entry{
		{Path: "bin", Kind: kindDir, Mode: "0555"},
		{Path: "bin/run", Kind: kindFile, Mode: "0555", Size: 9, Pieces: pieces("bin/run!!")},
		{Path: "data.txt", Kind: kindFile, Mode: "0444", Size: 9, Pieces: pieces("some data")},
		// A file in pieces, the last one short: five bytes are two pieces of four.
		{Path: "five", Kind: kindFile, Mode: "0444", Size: 5, Pieces: pieces("abcde")},
		// A file of one piece, which is every file of a payload under four megabytes.
		{Path: "small", Kind: kindFile, Mode: "0444", Size: 3, Pieces: pieces("abc")},
	}
	raw, err := json.Marshal(map[string]any{"format": 1, "mtime": 946684800, "pieceSize": testPieceSize, "carries": map[string]string{"pi": "1.5.2"}, "entries": entries})
	if err != nil {
		t.Fatal(err)
	}
	m, err := parseManifest(raw)
	if err != nil {
		t.Fatalf("the manifest of the test is refused: %v", err)
	}
	return m, raw
}

func goodArchive() []byte {
	members := []member{
		{name: "bin/", flag: tar.TypeDir},
		{name: "bin/run", flag: tar.TypeReg, body: "bin/run!!"},
		{name: "data.txt", flag: tar.TypeReg, body: "some data"},
		{name: "five", flag: tar.TypeReg, body: "abcde"},
		{name: "small", flag: tar.TypeReg, body: "abc"},
	}
	return archiveOf(members)
}

func TestAManifestIsHeldToWhatItSays(t *testing.T) {
	cases := []struct {
		name string
		body map[string]any
		want string
	}{
		{
			name: "a format nothing knows",
			body: map[string]any{"format": 2, "pieceSize": 4, "entries": []Entry{}},
			want: "format 2 is not known",
		},
		{
			name: "no piece at all",
			body: map[string]any{"format": 1, "pieceSize": 0, "entries": []Entry{}},
			want: "a piece of 0 bytes",
		},
		{
			name: "a file whose pieces are not as many as its size",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []Entry{{Path: "f", Kind: kindFile, Mode: "0444", Size: 9, Pieces: pieces("abcde")}}},
			want: "9 bytes are 3 pieces of 4, not the 2 it lists",
		},
		{
			name: "a piece that is no sha256",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []Entry{{Path: "f", Kind: kindFile, Mode: "0444", Size: 1, Pieces: []string{"ab"}}}},
			want: "a piece is not a sha256",
		},
		{
			name: "a file with a mode a store never gives",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []Entry{{Path: "f", Kind: kindFile, Mode: "0644", Size: 1, Pieces: pieces("a")}}},
			want: "a file is 0444 or 0555",
		},
		{
			name: "a name that is not in its simplest form",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []Entry{{Path: "a/../f", Kind: kindFile, Mode: "0444", Size: 1, Pieces: pieces("a")}}},
			want: "is not in its simplest form",
		},
		{
			name: "an entry of the manifest's own name",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []Entry{{Path: manifestName, Kind: kindFile, Mode: "0444", Size: 1, Pieces: pieces("a")}}},
			want: "the name is the manifest's own",
		},
		{
			name: "a link that stays inside the store by its text",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []map[string]any{{"path": "l", "kind": "link", "target": "f"}, {"path": "f", "kind": "file", "mode": "0444", "size": 1, "pieces": pieces("a")}}},
			want: `manifest entry "l": a link, and a store holds files and folders only`,
		},
		{
			name: "two links that each stay inside by their text and lead out together",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []map[string]any{
				{"path": "x", "kind": "dir", "mode": "0555"},
				{"path": "x/M", "kind": "link", "target": ".."},
				{"path": "x/L", "kind": "link", "target": "M/../.."},
			}},
			want: `manifest entry "x/M": a link, and a store holds files and folders only`,
		},
		{
			name: "an entry whose folder is not listed",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []Entry{{Path: "no/f", Kind: kindFile, Mode: "0444", Size: 1, Pieces: pieces("a")}}},
			want: `"no" is no folder of the manifest`,
		},
		{
			name: "an entry listed twice",
			body: map[string]any{"format": 1, "pieceSize": 4, "entries": []Entry{
				{Path: "f", Kind: kindFile, Mode: "0444", Size: 1, Pieces: pieces("a")},
				{Path: "f", Kind: kindFile, Mode: "0444", Size: 1, Pieces: pieces("a")},
			}},
			want: "listed twice",
		},
	}
	for _, one := range cases {
		t.Run(one.name, func(t *testing.T) {
			raw, err := json.Marshal(one.body)
			if err != nil {
				t.Fatal(err)
			}
			_, err = parseManifest(raw)
			if err == nil || !strings.Contains(err.Error(), one.want) {
				t.Fatalf("want a refusal holding %q, got %v", one.want, err)
			}
		})
	}
}

func TestTheIdOfAStoreIsTheHashOfItsManifest(t *testing.T) {
	_, raw := smallManifest(t)
	m, err := parseManifest(raw)
	if err != nil {
		t.Fatal(err)
	}
	if m.id != sum(string(raw)) {
		t.Fatalf("the id is %s, not the sha256 of the manifest %s", m.id, sum(string(raw)))
	}
}

func TestAnArchiveIsHeldToTheManifest(t *testing.T) {
	m, raw := smallManifest(t)
	cases := []struct {
		name   string
		member []member
		want   string
	}{
		{
			name:   "an entry the manifest does not list",
			member: append([]member{{name: "extra", flag: tar.TypeReg, body: "x"}}, memberOf(goodArchive())...),
			want:   `archive entry "extra" is refused: the manifest does not list it`,
		},
		{
			name:   "an entry that comes twice",
			member: append(memberOf(goodArchive()), member{name: "data.txt", flag: tar.TypeReg, body: "some data"}),
			want:   `archive entry "data.txt" is refused: it comes twice`,
		},
		{
			name:   "a file whose size is not the manifest's",
			member: replace(goodArchive(), member{name: "data.txt", flag: tar.TypeReg, body: "some dat"}),
			want:   `archive entry "data.txt" is refused: 8 bytes, the manifest says 9`,
		},
		{
			name:   "a file whose pieces are not the manifest's",
			member: replace(goodArchive(), member{name: "data.txt", flag: tar.TypeReg, body: "some datA"}),
			want:   `archive entry "data.txt" is refused: its pieces are not the manifest's`,
		},
		{
			name:   "a file in pieces, one of them not the manifest's",
			member: replace(goodArchive(), member{name: "five", flag: tar.TypeReg, body: "abcdE"}),
			want:   `archive entry "five" is refused: its pieces are not the manifest's`,
		},
		{
			name:   "a link in the place of a file",
			member: replace(goodArchive(), member{name: "bin/run", flag: tar.TypeSymlink, target: "../data.txt"}),
			want:   `archive entry "bin/run" is refused: of kind "link" in the archive, a file in the manifest`,
		},
		{
			name:   "an entry of another kind",
			member: replace(goodArchive(), member{name: "bin/run", flag: tar.TypeDir}),
			want:   `archive entry "bin/run" is refused: of kind "dir" in the archive, a file in the manifest`,
		},
		{
			name:   "an archive that lacks an entry",
			member: without(goodArchive(), "five"),
			want:   `the archive lacks "five", which the manifest lists`,
		},
		{
			name:   "an entry whose name is not in its simplest form",
			member: append(memberOf(goodArchive()), member{name: "bin/../data.txt", flag: tar.TypeReg, body: "some data"}),
			want:   `is refused: a name that is not in its simplest form`,
		},
	}
	for _, one := range cases {
		t.Run(one.name, func(t *testing.T) {
			stores := t.TempDir()
			held, err := extract(m, raw, bytes.NewReader(archiveOf(one.member)), rootOf(t, stores))
			if err == nil || held != nil || !strings.Contains(err.Error(), one.want) {
				t.Fatalf("want a refusal holding %q, got %v", one.want, err)
			}
			if left := entriesIn(t, stores); len(left) != 0 {
				t.Fatalf("a refused extraction left %v behind", left)
			}
		})
	}
}

func TestAStoreMadeFromTheArchiveHolds(t *testing.T) {
	m, raw := smallManifest(t)
	stores := t.TempDir()
	t.Cleanup(func() { writableAgain(stores) })
	extracted(t, m, raw, stores)
	store := filepath.Join(stores, m.id)
	if problems := verifyStore(store, m, raw); len(problems) != 0 {
		t.Fatalf("the store it made does not hold: %v", problems)
	}
	if info, err := os.Lstat(store); err != nil || info.Mode().Perm() != 0o555 {
		t.Fatalf("the store is not a folder of mode 0555: %v %v", info, err)
	}
	if body, err := os.ReadFile(filepath.Join(store, "data.txt")); err != nil || string(body) != "some data" {
		t.Fatalf("the file of the store is %q, %v", body, err)
	}
}

func TestWhatChangesTheStoreIsNamed(t *testing.T) {
	m, raw := smallManifest(t)
	cases := []struct {
		name    string
		change  func(store string) error
		want    string
		restore bool
	}{
		{
			name: "a byte of a file",
			change: func(store string) error {
				path := filepath.Join(store, "data.txt")
				if err := os.Chmod(path, 0o644); err != nil {
					return err
				}
				defer os.Chmod(path, 0o444)
				return os.WriteFile(path, []byte("some datA"), 0o644)
			},
			want: `"data.txt": its piece 2, at byte 8, is not the manifest's`,
		},
		{
			name: "a byte of a file of one piece",
			change: func(store string) error {
				path := filepath.Join(store, "small")
				if err := os.Chmod(path, 0o644); err != nil {
					return err
				}
				defer os.Chmod(path, 0o444)
				return os.WriteFile(path, []byte("abd"), 0o644)
			},
			want: `"small": its content is not the manifest's`,
		},
		{
			name: "a byte of the second piece of a file",
			change: func(store string) error {
				path := filepath.Join(store, "five")
				os.Chmod(path, 0o644)
				defer os.Chmod(path, 0o444)
				return os.WriteFile(path, []byte("abcdE"), 0o644)
			},
			want: `"five": its piece 1, at byte 4, is not the manifest's`,
		},
		{
			name:   "a file put beside the others",
			change: func(store string) error { return os.WriteFile(filepath.Join(store, "extra"), []byte("x"), 0o444) },
			want:   `"extra": not in the manifest`,
		},
		{
			name:   "a file taken away",
			change: func(store string) error { return os.Remove(filepath.Join(store, "data.txt")) },
			want:   `"data.txt": missing`,
		},
		{
			name: "a mode that is not the manifest's",
			change: func(store string) error {
				return os.Chmod(filepath.Join(store, "data.txt"), 0o555)
			},
			want: `"data.txt": has mode 0555, the manifest says 0444`,
		},
		{
			name: "a link in the place of a file",
			change: func(store string) error {
				path := filepath.Join(store, "data.txt")
				if err := os.Remove(path); err != nil {
					return err
				}
				return os.Symlink("five", path)
			},
			want: `"data.txt": is a link to "five", the manifest says a file`,
		},
		{
			name: "a file of the store that is a folder now",
			change: func(store string) error {
				path := filepath.Join(store, "data.txt")
				if err := os.Remove(path); err != nil {
					return err
				}
				return os.Mkdir(path, 0o555)
			},
			want: `"data.txt": is a folder, the manifest says a file`,
		},
	}
	for _, one := range cases {
		t.Run(one.name, func(t *testing.T) {
			stores := t.TempDir()
			t.Cleanup(func() { writableAgain(stores) })
			extracted(t, m, raw, stores)
			store := filepath.Join(stores, m.id)
			openForWriting(store)
			if err := one.change(store); err != nil {
				t.Fatal(err)
			}
			closeForReading(store)
			problems := verifyStore(store, m, raw)
			if len(problems) == 0 {
				t.Fatalf("the change was not seen")
			}
			said := ""
			for _, p := range problems {
				said += p.String() + "\n"
			}
			if !strings.Contains(said, one.want) {
				t.Fatalf("want a problem holding %q, got %q", one.want, said)
			}
		})
	}
}

func TestAStartThatLosesTheRaceKeepsTheStoreOfTheOther(t *testing.T) {
	m, raw := smallManifest(t)
	stores := t.TempDir()
	t.Cleanup(func() { writableAgain(stores) })
	extracted(t, m, raw, stores)
	held, err := extract(m, raw, bytes.NewReader(goodArchive()), rootOf(t, stores))
	if err != errLostRace || held != nil {
		t.Fatalf("a second extraction of the same store answered %v", err)
	}
	if left := entriesIn(t, stores); len(left) != 1 || left[0] != m.id {
		t.Fatalf("the stores are %v, not the one of the first start", left)
	}
}

// extracted extracts the good archive in a folder of stores of a test, and lets go of the store.
func extracted(t *testing.T, m *Manifest, raw []byte, stores string) {
	t.Helper()
	held, err := extract(m, raw, bytes.NewReader(goodArchive()), rootOf(t, stores))
	if err != nil {
		t.Fatalf("the extraction of the right archive failed: %v", err)
	}
	held.release()
}

// archiveOpener gives an archive as the carrier opens its payload.
func archiveOpener(archive []byte) func() (io.Reader, error) {
	return func() (io.Reader, error) { return bytes.NewReader(archive), nil }
}

// rootOf opens a folder of a test as the carrier opens its folder of stores.
func rootOf(t *testing.T, folder string) *os.Root {
	t.Helper()
	root, err := os.OpenRoot(folder)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { root.Close() })
	return root
}

// writableAgain gives back the right to write on every folder under a folder of a test, so
// that the test's cleanup can remove what a store closed.
func writableAgain(folder string) {
	filepath.WalkDir(folder, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.IsDir() {
			os.Chmod(p, 0o700)
		}
		return nil
	})
}

// openForWriting gives back the right to write in every folder of a store, so that a test can
// put a file there; `closeForReading` puts the store back as a start finds it.
func openForWriting(store string) {
	filepath.WalkDir(store, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.IsDir() {
			os.Chmod(p, 0o755)
		}
		return nil
	})
}

func closeForReading(store string) {
	filepath.WalkDir(store, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.IsDir() {
			os.Chmod(p, 0o555)
		}
		return nil
	})
}

func entriesIn(t *testing.T, folder string) []string {
	t.Helper()
	entries, err := os.ReadDir(folder)
	if err != nil {
		t.Fatal(err)
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	return names
}

// memberOf reads back the members of an archive this file made.
func memberOf(archive []byte) []member {
	var members []member
	reader := tar.NewReader(bytes.NewReader(archive))
	for {
		header, err := reader.Next()
		if err != nil {
			break
		}
		body := ""
		if header.Typeflag == tar.TypeReg {
			var out bytes.Buffer
			out.ReadFrom(reader)
			body = out.String()
		}
		members = append(members, member{name: header.Name, flag: header.Typeflag, body: body, target: header.Linkname})
	}
	return members
}

func replace(archive []byte, with member) []member {
	members := memberOf(archive)
	for i, one := range members {
		if one.name == with.name {
			members[i] = with
			return members
		}
	}
	return append(members, with)
}

func without(archive []byte, name string) []member {
	var kept []member
	for _, one := range memberOf(archive) {
		if one.name != name {
			kept = append(kept, one)
		}
	}
	return kept
}
