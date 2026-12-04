package state

import (
	"bytes"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
	"time"
)

// dataRoot is a data root of the test's own, private as the carrier makes it.
func dataRoot(t *testing.T) string {
	t.Helper()
	data := filepath.Join(t.TempDir(), "sepia")
	if err := os.Mkdir(data, 0o700); err != nil {
		t.Fatal(err)
	}
	return data
}

// plant writes a file at the state's place, in a private folder.
func plant(t *testing.T, data, text string) {
	t.Helper()
	os.MkdirAll(Folder(data), 0o700)
	if err := os.WriteFile(Path(data), []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func readSaid(data string) (State, string) {
	var said bytes.Buffer
	return Read(data, &said), said.String()
}

func TestTheStateIsWrittenWholeAndReadBack(t *testing.T) {
	data := dataRoot(t)
	written := State{Theme: "dark", Language: "fr", Window: &Window{X: -20, Y: 30, Width: 1200, Height: 800, Maximised: true}}
	if err := Write(data, written); err != nil {
		t.Fatal(err)
	}
	got, said := readSaid(data)
	if !reflect.DeepEqual(got, written) || said != "" {
		t.Errorf("read back %+v %+v, said %q", got, got.Window, said)
	}
	for path, mode := range map[string]os.FileMode{Path(data): 0o600, Folder(data): 0o700 | os.ModeDir} {
		if info, err := os.Lstat(path); err != nil || info.Mode() != mode {
			t.Errorf("%s is %v, where %v is kept", path, info.Mode(), mode)
		}
	}
	if _, err := os.Lstat(filepath.Join(Folder(data), draftName)); err == nil {
		t.Error("the draft is left")
	}
	if err := Write(data, State{Theme: "light"}); err != nil {
		t.Fatal(err)
	}
	if got, _ := readSaid(data); got.Theme != "light" || got.Language != "system" || got.Window != nil {
		t.Errorf("the second write reads %+v", got)
	}
	if raw, _ := os.ReadFile(Path(data)); strings.Contains(string(raw), "language") {
		t.Errorf("the language of the system is written: %s", raw)
	}
}

func TestAFileThatIsNotThereIsTheDefault(t *testing.T) {
	got, said := readSaid(dataRoot(t))
	if !reflect.DeepEqual(got, State{Theme: "system", Language: "system"}) || said != "" {
		t.Errorf("%+v, said %q", got, said)
	}
}

func TestAFileThatIsNotTheUsersAloneIsNotRead(t *testing.T) {
	kept := `{"version":1,"theme":"dark"}`
	cases := map[string]func(t *testing.T, data string){
		"a link": func(t *testing.T, data string) {
			os.MkdirAll(Folder(data), 0o700)
			outside := filepath.Join(t.TempDir(), "outside.json")
			os.WriteFile(outside, []byte(kept), 0o600)
			os.Symlink(outside, Path(data))
		},
		"a fifo": func(t *testing.T, data string) {
			os.MkdirAll(Folder(data), 0o700)
			syscall.Mkfifo(Path(data), 0o600)
		},
		"a loose mode": func(t *testing.T, data string) {
			plant(t, data, kept)
			os.Chmod(Path(data), 0o644)
		},
		"a second name": func(t *testing.T, data string) {
			plant(t, data, kept)
			os.Link(Path(data), filepath.Join(data, "other"))
		},
		"a loose folder": func(t *testing.T, data string) {
			plant(t, data, kept)
			os.Chmod(Folder(data), 0o755)
		},
		"a file past its bound": func(t *testing.T, data string) {
			// Valid JSON cut at the bound as well: blanks after the object.
			plant(t, data, `{"version":1,"theme":"dark"}`+strings.Repeat(" ", MostFile))
		},
	}
	for name, make := range cases {
		data := dataRoot(t)
		make(t, data)
		done := make2(func() {
			got, said := readSaid(data)
			if got.Theme != "system" || said == "" {
				t.Errorf("%s is read as %+v, said %q", name, got, said)
			}
		})
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Fatalf("%s holds the read", name)
		}
	}
}

func make2(f func()) chan struct{} {
	done := make(chan struct{})
	go func() { f(); close(done) }()
	return done
}

func TestAFieldOutOfShapeIsDroppedAndSaidOnce(t *testing.T) {
	cases := []struct {
		file   string
		theme  string
		window bool
		lines  int
	}{
		{`{"version":1,"theme":"blue","window":{"x":1,"y":2,"width":3,"height":4,"maximised":false}}`, "system", true, 1},
		{`{"version":1,"theme":"dark","window":{"x":1,"y":2,"width":0,"height":4,"maximised":false}}`, "dark", false, 1},
		{`{"version":1,"theme":"dark","window":{"x":1,"y":2,"width":3,"height":4,"maximised":"yes"}}`, "dark", false, 1},
		{`{"version":1,"theme":"dark","window":{"x":1,"y":2,"width":3,"height":4,"maximised":false,"z":1}}`, "dark", false, 1},
		{`{"version":1,"theme":"dark","other":1,"more":2}`, "dark", false, 2},
		{`{"version":2,"theme":"dark"}`, "system", false, 1},
		{`{"theme":"dark"}`, "system", false, 1},
		{`[1]`, "system", false, 1},
	}
	for _, each := range cases {
		data := dataRoot(t)
		plant(t, data, each.file)
		got, said := readSaid(data)
		if got.Theme != each.theme || (got.Window != nil) != each.window || strings.Count(said, "\n") != each.lines {
			t.Errorf("%s is read as %+v, said %q", each.file, got, said)
		}
	}
}

// TestAKeptLanguageIsOneOfTheChoices: a choice of the closed list is read as it is, "" as the
// system's, and any other value is dropped and said once; the file is left as it is.
func TestAKeptLanguageIsOneOfTheChoices(t *testing.T) {
	t.Setenv("SEPIA_LANGUAGE", "fr")
	for _, each := range []struct {
		file, language string
		lines          int
	}{
		{`{"version":1,"theme":"dark","language":"fr"}`, "fr", 0},
		{`{"version":1,"theme":"dark","language":"en"}`, "en", 0},
		{`{"version":1,"theme":"dark","language":"system"}`, "system", 0},
		{`{"version":1,"theme":"dark","language":""}`, "system", 0},
		{`{"version":1,"theme":"dark"}`, "system", 0},
		{`{"version":1,"theme":"dark","language":"de"}`, "system", 1},
		{`{"version":1,"theme":"dark","language":"FR"}`, "system", 1},
		{`{"version":1,"theme":"dark","language":"fr-FR"}`, "system", 1},
		{`{"version":1,"theme":"dark","language":1}`, "system", 1},
		{`{"version":1,"theme":"dark","language":null}`, "system", 1},
		{`{"version":1,"theme":"dark","language":["fr"]}`, "system", 1},
	} {
		data := dataRoot(t)
		plant(t, data, each.file)
		got, said := readSaid(data)
		if got.Language != each.language || got.Theme != "dark" || strings.Count(said, "\n") != each.lines {
			t.Errorf("%s is read as %+v, said %q", each.file, got, said)
		}
		if each.lines == 1 && !strings.Contains(said, "langue") {
			t.Errorf("%s: what is said names no language: %q", each.file, said)
		}
		if raw, _ := os.ReadFile(Path(data)); string(raw) != each.file {
			t.Errorf("%s was written back as %s", each.file, raw)
		}
	}
}

func TestTheFileIsReplacedAndNeverWrittenThrough(t *testing.T) {
	data := dataRoot(t)
	plant(t, data, `{"version":1,"theme":"dark"}`)
	other := filepath.Join(data, "other")
	if err := os.Link(Path(data), other); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(t.TempDir(), "outside")
	os.WriteFile(outside, []byte("outside\n"), 0o600)
	if err := os.Symlink(outside, filepath.Join(Folder(data), draftName)); err != nil {
		t.Fatal(err)
	}
	if err := Write(data, State{Theme: "light"}); err != nil {
		t.Fatal(err)
	}
	if read, _ := os.ReadFile(other); string(read) != `{"version":1,"theme":"dark"}` {
		t.Errorf("the second name of the file was written: %q", read)
	}
	if read, _ := os.ReadFile(outside); string(read) != "outside\n" {
		t.Errorf("a link at the draft's place was written through: %q", read)
	}
	os.Remove(Path(data))
	os.Symlink(outside, Path(data))
	if err := Write(data, State{Theme: "dark"}); err != nil {
		t.Fatal(err)
	}
	if read, _ := os.ReadFile(outside); string(read) != "outside\n" {
		t.Errorf("a link at the file's place was written through: %q", read)
	}
	if got, _ := readSaid(data); got.Theme != "dark" {
		t.Errorf("the file read after a link was replaced is %+v", got)
	}
}

func TestAStateOutOfShapeIsNotWritten(t *testing.T) {
	data := dataRoot(t)
	for _, state := range []State{{Theme: "blue"}, {Theme: "dark", Language: "de"}, {Theme: "dark", Window: &Window{Width: -1, Height: 1}}} {
		if err := Write(data, state); err == nil {
			t.Errorf("%+v is written", state)
		}
	}
	loose := dataRoot(t)
	os.Chmod(loose, 0o755)
	if err := Write(loose, State{Theme: "dark"}); err == nil {
		t.Error("a state is written under a data root others may enter")
	}
}

// TestTheStateIsKeptBehindADataRootThatIsALink: a data root moved to another disk and linked back,
// as the carrier follows it for its stores: the file is written and read behind the link; what the
// link leads to is judged as a data root is.
func TestTheStateIsKeptBehindADataRootThatIsALink(t *testing.T) {
	t.Setenv("SEPIA_LANGUAGE", "fr")
	root := t.TempDir()
	moved := filepath.Join(root, "disque", "sepia")
	if err := os.MkdirAll(moved, 0o700); err != nil {
		t.Fatal(err)
	}
	data := filepath.Join(root, "sepia")
	if err := os.Symlink(moved, data); err != nil {
		t.Fatal(err)
	}
	kept := State{Theme: "dark", Language: "en", Window: &Window{X: 10, Y: 20, Width: 800, Height: 600}}
	if err := Write(data, kept); err != nil {
		t.Fatalf("the state is not written behind the link: %v", err)
	}
	if _, err := os.Stat(Path(moved)); err != nil {
		t.Fatalf("no file behind the link: %v", err)
	}
	var said bytes.Buffer
	if got := Read(data, &said); !reflect.DeepEqual(got, kept) || said.Len() > 0 {
		t.Fatalf("read back %+v, said %q", got, said.String())
	}
	if err := os.Chmod(moved, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := Write(data, kept); err == nil || !strings.Contains(err.Error(), "accessible au-delà de son propriétaire") {
		t.Fatalf("a data root that leads to a folder open to others is taken: %v", err)
	}
}
