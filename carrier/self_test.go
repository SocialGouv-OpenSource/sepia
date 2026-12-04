package main

// What the carrier says of its own commands: the list it gives when it is told none, the list it
// gives for a word it does not know and the list of the package comment are one, and each
// command of it is one the carrier knows.

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

// ownWords runs the carrier's main on `self` and these words, and answers its error output.
func ownWords(t *testing.T, words ...string) string {
	t.Helper()
	root := t.TempDir()
	command := exec.Command(os.Args[0], append([]string{"-test.run=^TestGuiMainProcess$", "--", "self"}, words...)...)
	command.Env = []string{"GUI_MAIN_PROBE=1", "PATH=/usr/bin:/bin", "HOME=" + root, "TMPDIR=" + root, "LANG=C.UTF-8", "PI_OFFLINE=1", "XDG_DATA_HOME=" + root}
	var errors strings.Builder
	command.Stderr = &errors
	command.Run()
	return errors.String()
}

// listed reads a list written "a, b, c or d" at the end of a line.
func listed(t *testing.T, line string, after string) []string {
	t.Helper()
	at := strings.Index(line, after)
	if at < 0 {
		t.Fatalf("no %q in %q", after, line)
	}
	text := strings.TrimSpace(strings.SplitN(line[at+len(after):], "\n", 2)[0])
	return regexp.MustCompile(`, | or `).Split(text, -1)
}

func TestTheCarrierSaysItsOwnCommandsOneWay(t *testing.T) {
	told := listed(t, ownWords(t), "sepia self: ")
	if unknown := listed(t, ownWords(t, "GUI"), `"GUI" is not known: `); strings.Join(unknown, " ") != strings.Join(told, " ") {
		t.Fatalf("a word the carrier does not know is answered with %q, where it lists %q", unknown, told)
	}
	source, err := os.ReadFile("main.go")
	if err != nil {
		t.Fatal(err)
	}
	comment := regexp.MustCompile(`(?m)^//\s+self …\s+its own commands: (.*)$`).FindStringSubmatch(string(source))
	if comment == nil || comment[1] != strings.Join(told, ", ") {
		t.Fatalf("the package comment says %q of its own commands, where the carrier lists %q", comment, told)
	}
	for _, word := range told {
		if said := ownWords(t, word); strings.Contains(said, "is not known") {
			t.Fatalf("`self %s`, which the carrier lists, is not known: %s", word, said)
		}
	}
}

// A start refused before it starts anything names what it does not start: the local interface
// for `self gui`, pi for anything else.
func TestARefusalBeforeTheStartNamesWhatIsNotStarted(t *testing.T) {
	t.Setenv("SEPIA_LANGUAGE", "en")
	m, raw := smallManifest(t)
	gui := whatStarts(Selection{Mode: "embedded", Own: true, Rest: []string{"gui", "--port", "0"}})
	if gui != "the local interface" || whatStarts(Selection{Mode: "embedded", Rest: []string{"-p", "x"}}) != "pi" || whatStarts(Selection{Mode: "embedded", Own: true, Rest: []string{"gc"}}) != "pi" {
		t.Fatalf("a GUI start starts %q", gui)
	}
	names := func(t *testing.T, err error, code int, starts string) {
		t.Helper()
		var ending *exitError
		if !errors.As(err, &ending) || ending.code != code || !strings.Contains(err.Error(), "; "+starts+" is not started") || (starts != "pi" && strings.Contains(err.Error(), "pi is not started")) {
			t.Fatalf("a start of %s was refused with %v", starts, err)
		}
	}
	for _, starts := range []string{"pi", gui} {
		t.Run(starts+": a file under the name of the store", func(t *testing.T) {
			data := filepath.Join(t.TempDir(), "sepia")
			t.Cleanup(func() { writableAgain(data) })
			if err := os.WriteFile(filepath.Join(storesFolderOf(t, data), m.id), nil, 0o600); err != nil {
				t.Fatal(err)
			}
			_, _, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), starts)
			names(t, err, 65, starts)
		})
		t.Run(starts+": a store that does not hold", func(t *testing.T) {
			data := filepath.Join(t.TempDir(), "sepia")
			t.Cleanup(func() { writableAgain(data) })
			store, hold, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), starts)
			if err != nil {
				t.Fatal(err)
			}
			hold.release()
			if err := os.Chmod(store, 0o755); err != nil {
				t.Fatal(err)
			}
			_, _, err = prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), starts)
			names(t, err, 65, starts)
		})
		t.Run(starts+": a store another process holds locked", func(t *testing.T) {
			data := filepath.Join(t.TempDir(), "sepia")
			t.Cleanup(func() { writableAgain(data) })
			store, hold, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), starts)
			if err != nil {
				t.Fatal(err)
			}
			hold.release()
			lockedExclusively(t, store)
			said := waiting
			waiting = func(string) {}
			lockWaits = 100 * time.Millisecond
			t.Cleanup(func() { waiting, lockWaits = said, time.Minute })
			_, _, err = prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), starts)
			names(t, err, 75, starts)
		})
	}
}
