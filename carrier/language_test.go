package main

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestCarrierMessagesFollowTheProcessChoice(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XDG_DATA_HOME", filepath.Join(root, "data"))
	t.Setenv("XDG_RUNTIME_DIR", filepath.Join(root, "run"))
	t.Setenv("LC_ALL", "fr_FR.UTF-8")
	for _, row := range []struct{ choice, cancel, gui, title, terminal, quit, or string }{
		{"en", "cancelled.", "requires --pi=embedded", "project folder", "already running", "nothing to quit", " or "},
		{"fr", "annulé.", "exige --pi=embedded", "dossier du projet", "tourne déjà", "rien à quitter", " ou "},
		{"invalid", "cancelled.", "requires --pi=embedded", "project folder", "already running", "nothing to quit", " or "},
	} {
		t.Run(row.choice, func(t *testing.T) {
			t.Setenv("SEPIA_LANGUAGE", row.choice)
			out, _ := captureOutput(t, func() { reopenIfRunning(filepath.Join(root, "data"), filepath.Join(root, "agent")) })
			if !strings.Contains(out, row.cancel) {
				t.Fatal(out)
			}
			_, err := guiPort(Selection{Mode: "system", Own: true, Rest: []string{"gui"}})
			if err == nil || !strings.Contains(err.Error(), row.gui) {
				t.Fatal(err)
			}
			for _, picker := range pickers {
				if !strings.Contains(strings.Join(picker.words(root), " "), row.title) {
					t.Fatal(picker.words(root))
				}
			}
			if got := terminalInstance(root); !strings.Contains(got, row.terminal) || !strings.Contains(got, root) {
				t.Fatal(got)
			}
			out, _ = captureOutput(t, func() {
				if quit() != 0 {
					t.Fatal("empty quit failed")
				}
			})
			if !strings.Contains(out, row.quit) {
				t.Fatal(out)
			}
			if !strings.Contains(ownCommandList(), row.or) {
				t.Fatal(ownCommandList())
			}
			wantStart := "the local interface"
			if row.choice == "fr" {
				wantStart = "l’interface locale"
			}
			if got := whatStarts(Selection{Own: true, Rest: []string{"gui"}}); got != wantStart {
				t.Fatal(got)
			}
		})
	}
}

func TestCarrierProcessLanguageReachesSelfCommands(t *testing.T) {
	for _, row := range []struct{ lang, want string }{{"en", "is not known"}, {"fr", "est inconnu"}} {
		root := t.TempDir()
		env := []string{"SEPIA_LANGUAGE=" + row.lang, "LANG=C.UTF-8", "PATH=/usr/bin:/bin", "HOME=" + root, "TMPDIR=" + root, "PI_OFFLINE=1", "XDG_DATA_HOME=" + root}
		said, code := mainProbe(t, root, env, nil, "self", "unknown-command")
		if code != 2 || !strings.Contains(said, row.want) || !strings.Contains(said, "unknown-command") {
			t.Fatalf("%s: %d %q", row.lang, code, said)
		}
	}
}
