// Package bridge holds what the bindings of the window are handed to what they may do, and the
// texts the desktop shows or writes of what others gave it. The page in the main frame checks
// every value before it calls a binding (gui/page/desktop.js); any script of that frame reaches
// the bindings all the same, so each argument is hostile and is checked here again. Nothing of
// this package imports Wails or needs cgo.
package bridge

import (
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The bounds of what the bindings are handed or give back, in characters, as the page bounds
// them (BOUNDS of gui/page/desktop.js).
const (
	MostTag   = 80
	MostTitle = 120
	MostBody  = 300
	MostURL   = 2048
	MostPath  = 4096
	MostCode  = 512
)

// ExternalURL holds an address the page asks the desktop to open to the rule of the page's links
// (link() of gui/page/dom.js): http or https, a host, no user name or password, and nothing that
// does not show as itself, within MostURL. It answers the address as the parser makes it.
func ExternalURL(raw string) (string, error) {
	if len(raw) == 0 || utf8.RuneCountInString(raw) > MostURL || !utf8.ValidString(raw) {
		return "", errors.New("adresse refusée")
	}
	for _, char := range raw {
		if char <= ' ' || notShown(char) {
			return "", fmt.Errorf("adresse refusée : elle contient %s", spelledOut(char))
		}
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return "", errors.New("adresse refusée : elle ne se lit pas")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", errors.New("adresse refusée : seules http et https s'ouvrent")
	}
	if parsed.User != nil {
		return "", errors.New("adresse refusée : elle porte un nom d'utilisateur")
	}
	if parsed.Opaque != "" || parsed.Hostname() == "" {
		return "", errors.New("adresse refusée : elle ne nomme pas d'hôte")
	}
	return parsed.String(), nil
}

// Note is a notification as the desktop sends it: its tag, the thread the tag names ("" for the
// tag of no thread), a title and a body spelled out, the body's markup escaped.
type Note struct {
	Tag, Thread, Title, Body string
}

// tagPrefix starts the tag of a thread's notification, as the page writes it: `sepia-<id>`.
const tagPrefix = "sepia-"

// Notification holds what the page asks the desktop to notify to its bounds, a tag of the page's
// shape (`sepia`, or `sepia-<id>` of a thread), spells out what does not show as itself, and
// escapes the markup a notification server reads in a body. A text past its bound is refused,
// as the page refuses it.
func Notification(tag, title, body string) (Note, error) {
	for _, text := range []struct {
		text string
		most int
	}{{tag, MostTag}, {title, MostTitle}, {body, MostBody}} {
		if !utf8.ValidString(text.text) || utf8.RuneCountInString(text.text) > text.most {
			return Note{}, errors.New("notification refusée : un texte passe sa borne")
		}
	}
	if title == "" {
		return Note{}, errors.New("notification refusée : sans titre")
	}
	thread := ""
	if tag != "sepia" {
		id, ok := strings.CutPrefix(tag, tagPrefix)
		if !ok || id == "" || !shownAsItself(id) {
			return Note{}, errors.New("notification refusée : son étiquette n'est pas celle d'un fil")
		}
		thread = id
	}
	return Note{Tag: tag, Thread: thread, Title: Printable(title), Body: escapedMarkup(Printable(body))}, nil
}

// escapedMarkup escapes what the markup of a notification body reads.
func escapedMarkup(text string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace(text)
}

// notShown says whether a character does not show as itself, as printable() of
// extensions/shared/visible.ts reads it: controls, format characters, the code points a renderer
// draws as nothing, line and paragraph separators.
func notShown(char rune) bool {
	return unicode.In(char, unicode.Cc, unicode.Cf, unicode.Zl, unicode.Zp, unicode.Other_Default_Ignorable_Code_Point, unicode.Variation_Selector)
}

// shownAsItself says whether every character of a valid text shows as itself.
func shownAsItself(text string) bool {
	return utf8.ValidString(text) && strings.IndexFunc(text, notShown) < 0
}

// spelledOut writes a character by its code point, as printable() does.
func spelledOut(char rune) string {
	switch {
	case char < 0x100:
		return fmt.Sprintf(`\x%02x`, char)
	case char <= 0xffff:
		return fmt.Sprintf(`\u%04x`, char)
	}
	return fmt.Sprintf(`\u{%x}`, char)
}

// Printable spells out every character that does not show as itself, and a byte that is no
// UTF-8 as U+FFFD.
func Printable(text string) string {
	var out strings.Builder
	for _, char := range strings.ToValidUTF8(text, "�") {
		if notShown(char) {
			out.WriteString(spelledOut(char))
		} else {
			out.WriteRune(char)
		}
	}
	return out.String()
}

// Theme holds a theme the page chose to the themes the page draws.
func Theme(theme string) (string, error) {
	switch theme {
	case "system", "light", "dark":
		return theme, nil
	}
	return "", errors.New("thème refusé")
}

// Language holds a choice of language the page made to the closed list of the choices
// (carrier/instance/language.go): the system's, English or French; "" is no choice the page makes.
func Language(choice string) (string, error) {
	switch choice {
	case "system", "en", "fr":
		return choice, nil
	}
	return "", errors.New("langue refusée : ni system, ni en, ni fr")
}

// Code holds what the desktop hands the page for its key to the shape the page checks: "" when
// the interface is not ready, else base64url within MostCode.
func Code(code string) bool {
	if len(code) > MostCode {
		return false
	}
	for _, char := range code {
		if !(char >= 'A' && char <= 'Z' || char >= 'a' && char <= 'z' || char >= '0' && char <= '9' || char == '-' || char == '_') {
			return false
		}
	}
	return true
}

// PickedFolder holds what the system's folder dialog answered to what the page writes as it is:
// "" (cancelled), or an absolute path of valid text within MostPath whose every character shows as
// itself. The server checks the folder as it checks a typed path.
func PickedFolder(path string) (string, error) {
	if path == "" {
		return "", nil
	}
	if !filepath.IsAbs(path) || utf8.RuneCountInString(path) > MostPath || !shownAsItself(path) {
		return "", errors.New("le dossier choisi ne s'écrit pas tel quel : tapez son chemin")
	}
	return path, nil
}

// MostRun bounds a run of characters without a space that a native dialog shows on one line: GTK's
// message dialog wraps its text at spaces alone, and grows as wide as its longest run (a path, a
// line of a journal), past the screen.
const MostRun = 80

// DialogText is a text the native dialog of the window shows: spelled out, every run of more than
// MostRun characters without a space broken into lines of MostRun, then every `%` written twice,
// since the dialog reads its text as a format of printf.
func DialogText(text string) string {
	lines := strings.Split(text, "\n")
	for at, line := range lines {
		lines[at] = folded(Printable(line))
	}
	return strings.ReplaceAll(strings.Join(lines, "\n"), "%", "%%")
}

// folded breaks every run of more than MostRun characters without a space into lines of MostRun.
func folded(line string) string {
	var out strings.Builder
	run := 0
	for _, char := range line {
		if char == ' ' {
			run = 0
		} else {
			if run == MostRun {
				out.WriteByte('\n')
				run = 0
			}
			run++
		}
		out.WriteRune(char)
	}
	return out.String()
}

// Shown is a line of someone else's output as a native dialog shows it, bounded by what it draws:
// every character that does not show as itself spelled out (Printable), and the line cut between
// two of its characters where it passes most characters, a spelling never cut, `…` ending a line
// that was cut, which is most characters at most. The spelling comes before the cut: a control
// character is four characters once spelled out and a format character six, so a line cut in the
// characters of the journal grew four times in the dialog.
func Shown(line string, most int) string {
	line = strings.ToValidUTF8(line, "\uFFFD")
	var out strings.Builder
	used := 0
	for len(line) > 0 {
		char, size := utf8.DecodeRuneInString(line)
		line = line[size:]
		shown := Printable(string(char))
		width := utf8.RuneCountInString(shown)
		// The character takes its spelling, and the `…` that ends the line where others follow it.
		follows := 0
		if len(line) > 0 {
			follows = 1
		}
		if used+width+follows > most {
			return out.String() + "…"
		}
		out.WriteString(shown)
		used += width
	}
	return out.String()
}

// MostFolders bounds the folders one command line hands the desktop.
const MostFolders = 8

// FoldersOf reads the folders a command line names: every word that is not an option, relative
// ones from the directory the command was run in. Options are passed over.
func FoldersOf(args []string, workingDirectory string) ([]string, error) {
	var folders []string
	for _, word := range args {
		if word == "" || strings.HasPrefix(word, "-") {
			continue
		}
		if strings.ContainsRune(word, 0) {
			return nil, errors.New("un dossier nommé avec un octet nul est refusé")
		}
		if !filepath.IsAbs(word) {
			if !filepath.IsAbs(workingDirectory) {
				return nil, fmt.Errorf("%s est relatif, et le dossier d'où il est nommé n'est pas connu", Printable(word))
			}
			word = filepath.Join(workingDirectory, word)
		}
		folders = append(folders, filepath.Clean(word))
		if len(folders) > MostFolders {
			return nil, fmt.Errorf("plus de %d dossiers à la fois sont refusés", MostFolders)
		}
	}
	return folders, nil
}
