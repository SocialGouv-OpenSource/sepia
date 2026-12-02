// Package state is the desktop's own file, `<data root>/desktop/state.json`: the theme and the
// language the page chose and the window's place, kept for the next start. The data root is no
// folder a session may work in, and the engine refuses an agent's write there. The file is the
// user's alone: read through a descriptor that follows no link and does not wait on a fifo,
// judged by that descriptor (a regular file of one name, of mode 0600, in a folder of mode 0700),
// bounded; and replaced whole, never written in place.
package state

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"

	"sepia/carrier/instance"
)

// MostFile bounds the file read.
const MostFile = 64 * 1024

// Version is the version of the file's shape.
const Version = 1

// The bounds of the window's place, in pixels.
const (
	mostSide  = 100_000
	mostPlace = 1_000_000
)

// Window is the window's place and size, and whether it was maximised.
type Window struct {
	X         int  `json:"x"`
	Y         int  `json:"y"`
	Width     int  `json:"width"`
	Height    int  `json:"height"`
	Maximised bool `json:"maximised"`
}

// State is what the file keeps. Window is nil when no place is kept. Language is the choice of
// language (carrier/instance/language.go): "system", "en" or "fr", and "" is the system's too,
// which the file does not write.
type State struct {
	Theme    string  `json:"theme"`
	Language string  `json:"language,omitempty"`
	Window   *Window `json:"window,omitempty"`
}

// languageChoice says whether a choice of language is one the file keeps: the closed list of
// carrier/instance/language.go, "" being the system's.
func languageChoice(choice string) bool {
	return choice == "" || choice == "system" || choice == "en" || choice == "fr"
}

// Folder is the folder of the desktop's file under a data root.
func Folder(data string) string { return filepath.Join(data, "desktop") }

// Path is the desktop's file under a data root.
func Path(data string) string { return filepath.Join(Folder(data), "state.json") }

// draftName is the name the file is written under before it takes its place.
const draftName = "state.json.draft"

// Read reads the file: what it does not keep, or keeps out of shape, is the default (the theme and
// the language of the system, no place), each field dropped said once on said, and the file left
// as it is. A file that is not there is the default, and nothing is said.
func Read(data string, said io.Writer) State {
	kept := State{Theme: "system", Language: "system"}
	if err := instance.PrivateFolder(Folder(data)); err != nil {
		fmt.Fprintf(said, "sepia-desktop: l'état de la fenêtre n'est pas lu : %v\n", err)
		return kept
	}
	file, err := instance.OpenPrivate(Path(data), os.O_RDONLY)
	if errors.Is(err, fs.ErrNotExist) {
		return kept
	}
	if err != nil {
		fmt.Fprintf(said, "sepia-desktop: l'état de la fenêtre n'est pas lu : %v\n", err)
		return kept
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, MostFile+1))
	if err != nil || len(raw) > MostFile {
		fmt.Fprintf(said, "sepia-desktop: l'état de la fenêtre n'est pas lu : %s passe %d octets, ou ne se lit pas\n", Path(data), MostFile)
		return kept
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil {
		fmt.Fprintf(said, "sepia-desktop: l'état de la fenêtre n'est pas lu : %s n'est pas un objet JSON\n", Path(data))
		return kept
	}
	var version int
	if err := strict(fields["version"], &version); err != nil || version != Version {
		fmt.Fprintf(said, "sepia-desktop: l'état de la fenêtre n'est pas lu : %s n'est pas de la version %d\n", Path(data), Version)
		return kept
	}
	for name, value := range fields {
		switch name {
		case "version":
		case "theme":
			var theme string
			if strict(value, &theme) != nil || theme != "system" && theme != "light" && theme != "dark" {
				fmt.Fprintf(said, "sepia-desktop: le thème gardé n'a pas la forme attendue : il est laissé de côté\n")
				continue
			}
			kept.Theme = theme
		case "language":
			var language string
			if strict(value, &language) != nil || !languageChoice(language) {
				fmt.Fprintf(said, "sepia-desktop: la langue gardée n'a pas la forme attendue : elle est laissée de côté\n")
				continue
			}
			if language != "" {
				kept.Language = language
			}
		case "window":
			var window Window
			if strict(value, &window) != nil || !placed(window) {
				fmt.Fprintf(said, "sepia-desktop: la place gardée de la fenêtre n'a pas la forme attendue : elle est laissée de côté\n")
				continue
			}
			kept.Window = &window
		default:
			fmt.Fprintf(said, "sepia-desktop: le champ %q de l'état de la fenêtre est inconnu : il est laissé de côté\n", name)
		}
	}
	return kept
}

// strict decodes a value of one field: every key known, nothing after it, and no null, which
// json leaves the zero value of every type for.
func strict(value json.RawMessage, into any) error {
	if value == nil {
		return errors.New("absent")
	}
	if string(bytes.TrimSpace(value)) == "null" {
		return errors.New("null")
	}
	decoder := json.NewDecoder(bytes.NewReader(value))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(into); err != nil {
		return err
	}
	if decoder.More() {
		return errors.New("more than one value")
	}
	return nil
}

// placed says whether a window's place is one a screen may hold.
func placed(window Window) bool {
	return window.Width > 0 && window.Width <= mostSide && window.Height > 0 && window.Height <= mostSide &&
		window.X >= -mostPlace && window.X <= mostPlace && window.Y >= -mostPlace && window.Y <= mostPlace
}

// Write replaces the file whole: the state is written to a draft of its own, made anew and
// synced, then renamed over the file, so that a reader sees the file before or after, and a
// second name of the file, or a link at its place, is never written through.
func Write(data string, state State) error {
	if state.Theme != "system" && state.Theme != "light" && state.Theme != "dark" || !languageChoice(state.Language) || state.Window != nil && !placed(*state.Window) {
		return errors.New("l'état de la fenêtre n'a pas la forme attendue")
	}
	if err := instance.DataRootFolder(data); err != nil {
		return err
	}
	folder := Folder(data)
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return fmt.Errorf("%s ne peut pas être fait : %v", folder, err)
	}
	if err := instance.PrivateFolder(folder); err != nil {
		return err
	}
	body, err := json.MarshalIndent(struct {
		Version int `json:"version"`
		State
	}{Version, state}, "", "\t")
	if err != nil {
		return err
	}
	draft := filepath.Join(folder, draftName)
	// A draft a write that was cut left is taken away by its name: a link there is the link. The
	// draft is then made anew (O_EXCL), which no link at its name passes.
	if err := os.Remove(draft); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("%s ne peut pas être retiré : %v", draft, err)
	}
	file, err := os.OpenFile(draft, os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_CLOEXEC, 0o600)
	if err != nil {
		return fmt.Errorf("%s ne peut pas être écrit : %v", draft, err)
	}
	_, err = file.Write(append(body, '\n'))
	if err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return fmt.Errorf("%s ne peut pas être écrit : %v", draft, err)
	}
	if err := os.Rename(draft, Path(data)); err != nil {
		return fmt.Errorf("%s ne peut pas prendre sa place : %v", draft, err)
	}
	if held, err := os.Open(folder); err == nil {
		_ = held.Sync()
		held.Close()
	}
	return nil
}
