package main

// The comfort files of the binary's own agent directory: written once where it has none, from
// the store, and never over anything that stands under their names.

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"sepia/carrier/instance"
)

const (
	shippedSettings    = `{"defaultProjectTrust":"ask"}` + "\n"
	shippedKeybindings = `{"app.thinking.cycle":["alt+t"]}` + "\n"
)

// storeWithConfig is a store of a test that holds the package's config folder.
func storeWithConfig(t *testing.T) string {
	t.Helper()
	store := t.TempDir()
	config := filepath.Join(storePackage(store), "config")
	if err := os.MkdirAll(config, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]string{"settings.json": shippedSettings, "keybindings.json": shippedKeybindings} {
		if err := os.WriteFile(filepath.Join(config, name), []byte(body), 0o444); err != nil {
			t.Fatal(err)
		}
	}
	return store
}

func permOf(t *testing.T, path string) os.FileMode {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func TestTheComfortFilesAreWrittenWhereTheAgentDirectoryHasNone(t *testing.T) {
	store := storeWithConfig(t)
	data := t.TempDir()
	agent := instance.DefaultAgentDir(data)

	if warnings := startDefaults(data, []string{"HOME=/home/someone"}, store); len(warnings) != 0 {
		t.Fatalf("warnings: %v", warnings)
	}
	for name, want := range map[string]string{"settings.json": shippedSettings, "keybindings.json": shippedKeybindings} {
		body, err := os.ReadFile(filepath.Join(agent, name))
		if err != nil || string(body) != want {
			t.Fatalf("%s holds %q, %v; want the store's %q", name, body, err, want)
		}
		if mode := permOf(t, filepath.Join(agent, name)); mode != 0o600 {
			t.Fatalf("%s has mode %04o, not 0600", name, mode)
		}
	}
	if mode := permOf(t, agent); mode != 0o700 {
		t.Fatalf("the agent directory has mode %04o, not 0700", mode)
	}
}

// Whatever stands under the name of a comfort file is the user's: a file they changed or
// emptied, a link — to a file or to nothing — and nothing is written through it.
func TestWhatStandsUnderTheNameOfAComfortFileIsLeftAsItIs(t *testing.T) {
	store := storeWithConfig(t)
	data := t.TempDir()
	agent := instance.DefaultAgentDir(data)
	if err := os.MkdirAll(agent, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(agent, "settings.json"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	elsewhere := filepath.Join(t.TempDir(), "keybindings.json")
	if err := os.Symlink(elsewhere, filepath.Join(agent, "keybindings.json")); err != nil {
		t.Fatal(err)
	}

	if warnings := startDefaults(data, nil, store); len(warnings) != 0 {
		t.Fatalf("warnings: %v", warnings)
	}
	if body, err := os.ReadFile(filepath.Join(agent, "settings.json")); err != nil || len(body) != 0 {
		t.Fatalf("the user's empty settings hold %q, %v", body, err)
	}
	if _, err := os.Lstat(elsewhere); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("a file was written where a link of the agent directory leads: %v", err)
	}
	if target, err := os.Readlink(filepath.Join(agent, "keybindings.json")); err != nil || target != elsewhere {
		t.Fatalf("the link is %q, %v", target, err)
	}
	if mode := permOf(t, agent); mode != 0o755 {
		t.Fatalf("the user's agent directory went from mode 0755 to %04o", mode)
	}
}

// An agent directory the caller names is the caller's to set up.
func TestNothingIsWrittenInAnAgentDirectoryTheCallerNames(t *testing.T) {
	store := storeWithConfig(t)
	data := t.TempDir()
	named := t.TempDir()

	if warnings := startDefaults(data, []string{"PI_CODING_AGENT_DIR=" + named}, store); len(warnings) != 0 {
		t.Fatalf("warnings: %v", warnings)
	}
	for _, folder := range []string{named, instance.DefaultAgentDir(data)} {
		entries, _ := os.ReadDir(folder)
		if len(entries) != 0 {
			t.Fatalf("%s holds %v", folder, entries)
		}
	}
}

// A comfort file that cannot be written is said, and the start goes on.
func TestAComfortFileThatCannotBeWrittenIsSaid(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("the rights of a folder do not hold for root")
	}
	store := storeWithConfig(t)
	data := t.TempDir()
	agent := instance.DefaultAgentDir(data)
	if err := os.Mkdir(agent, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(agent, 0o700) })

	warnings := startDefaults(data, nil, store)
	if len(warnings) != 2 || !strings.Contains(warnings[0].Error(), "settings.json is not written") || !strings.Contains(warnings[1].Error(), "keybindings.json is not written") {
		t.Fatalf("warnings: %v", warnings)
	}
}
