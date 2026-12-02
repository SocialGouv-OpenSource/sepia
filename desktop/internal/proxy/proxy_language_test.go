package proxy

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// rootTagOf is the root tag of a document, from `<html` to its `>`.
func rootTagOf(t *testing.T, document string) (start, end int) {
	t.Helper()
	start = strings.Index(document, "<html")
	if start < 0 || strings.Count(document, "<html") != 1 {
		t.Fatalf("the document has %d roots", strings.Count(document, "<html"))
	}
	close := strings.Index(document[start:], ">")
	if close < 0 {
		t.Fatalf("the document's root never closes")
	}
	return start, start + close + 1
}

// inLanguage is a document whose root says it is in language, whichever of English and French it said: the
// page's root is written in English, the views' in French until they are translated. Only the root is read:
// an element of the page may say its own language (the selector's « Français »).
func inLanguage(t *testing.T, document, language string) string {
	t.Helper()
	start, end := rootTagOf(t, document)
	root := document[start:end]
	said := ""
	for _, written := range []string{`lang="en"`, `lang="fr"`} {
		if n := strings.Count(root, written); n == 1 && said == "" {
			said = written
		} else if n != 0 {
			t.Fatalf("the document's root says its language more than once: %s", root)
		}
	}
	if said == "" {
		t.Fatalf("the document's root says no language: %s", root)
	}
	return document[:start] + strings.Replace(root, said, `lang="`+language+`"`, 1) + document[end:]
}

// themedOnce says whether a themed document holds one root, given the theme and the language its root says.
func themedOnce(t *testing.T, document, theme, language string) bool {
	t.Helper()
	start, end := rootTagOf(t, document)
	root := document[start:end]
	return strings.Count(document, `data-theme="`) == 1 && strings.Contains(root, `data-theme="`+theme+`"`) && strings.Contains(root, `lang="`+language+`"`)
}

func TestThePagesDocumentIsThemedWhateverItsLanguage(t *testing.T) {
	index, err := os.ReadFile(filepath.Join("..", "..", "..", "gui", "page", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	for _, language := range []string{"en", "fr"} {
		p, fake := readyProxy(t)
		fake.document = inLanguage(t, string(index), language)
		answer := ask(p, "GET", "/", "", nil)
		if answer.Code != 200 || !themedOnce(t, answer.Body.String(), "dark", language) {
			t.Errorf("%s: the page's document answers %d: %.300s", language, answer.Code, answer.Body)
		}
	}
}

func TestEveryViewIsThemedWhateverItsLanguage(t *testing.T) {
	entries, err := views.ReadDir("views")
	if err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, entry := range entries {
		if !strings.HasSuffix(entry.Name(), ".html") {
			continue
		}
		seen++
		raw, err := views.ReadFile("views/" + entry.Name())
		if err != nil {
			t.Fatal(err)
		}
		for _, language := range []string{"en", "fr"} {
			body, ok := themed([]byte(inLanguage(t, string(raw), language)), "light", "system", "en")
			if !ok || !themedOnce(t, string(body), "light", language) {
				t.Errorf("%s in %s: %v %.300s", entry.Name(), language, ok, body)
			}
		}
	}
	if seen != 4 {
		t.Errorf("%d views, where the proxy has four", seen)
	}
}

// rootOf is the root a themed document opens with, under a desktop whose system speaks English.
func rootOf(theme, choice string) string {
	return `<html data-theme="` + theme + `" data-language="` + choice + `" data-language-system="en"`
}

// TestTheChoiceOfLanguageIsWrittenOnEveryDocument: the page's document and each of the four views
// carry the choice kept beside the theme, once, at the anchor: "system" where none is kept, or where
// what was kept is out of shape.
func TestTheChoiceOfLanguageIsWrittenOnEveryDocument(t *testing.T) {
	index, err := os.ReadFile(filepath.Join("..", "..", "..", "gui", "page", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	for _, each := range []struct{ kept, written string }{
		{"fr", "fr"}, {"en", "en"}, {"system", "system"}, {"", "system"}, {"de", "system"}, {"FR", "system"}, {`fr" onload="x`, "system"},
	} {
		root := rootOf("light", each.written)
		p := New("light", each.kept, "en")
		starting := ask(p, "GET", "/", "", nil)
		if strings.Count(starting.Body.String(), root) != 1 || strings.Count(starting.Body.String(), "data-language=") != 1 {
			t.Errorf("kept %q: the starting view opens %.200s", each.kept, starting.Body)
		}
		fake := newFakeServer(t, serverKey)
		fake.document = string(index)
		if err := p.Ready(fake.URL, serverKey); err != nil {
			t.Fatal(err)
		}
		ready := ask(p, "GET", "/", "", nil)
		if ready.Code != 200 || ready.Body.String() != strings.Replace(string(index), Anchor, root, 1) {
			t.Errorf("kept %q: the page's document answers %d: %.300s", each.kept, ready.Code, ready.Body)
		}
		fake.document = "<html><body>x</body></html>"
		if broken := ask(p, "GET", "/", "", nil); broken.Code != 502 || strings.Count(broken.Body.String(), root) != 1 {
			t.Errorf("kept %q: the broken view opens %.200s", each.kept, broken.Body)
		}
		p.End()
		if ended := ask(p, "GET", "/", "", nil); strings.Count(ended.Body.String(), root) != 1 {
			t.Errorf("kept %q: the ended view opens %.200s", each.kept, ended.Body)
		}
	}
	entries, err := views.ReadDir("views")
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if !strings.HasSuffix(entry.Name(), ".html") {
			continue
		}
		raw, _ := views.ReadFile("views/" + entry.Name())
		for _, choice := range []string{"system", "en", "fr"} {
			body, ok := themed(raw, "dark", choice, "en")
			if !ok || strings.Count(string(body), rootOf("dark", choice)) != 1 || strings.Count(string(body), "data-language=") != 1 || strings.Contains(string(body), Anchor) {
				t.Errorf("%s in %s: %v %.300s", entry.Name(), choice, ok, body)
			}
		}
	}
}

// TestAChoiceSetWhileTheWindowRunsIsTheNextDocuments: SetLanguage keeps a choice of the closed list
// for the next document the proxy serves, and refuses any other, the choice before kept.
func TestAChoiceSetWhileTheWindowRunsIsTheNextDocuments(t *testing.T) {
	p, fake := readyProxy(t)
	fake.document = "<html data-theme-anchor lang=\"fr\"><body>x</body></html>"
	for _, choice := range []string{"fr", "en", "system"} {
		if err := p.SetLanguage(choice); err != nil {
			t.Fatal(err)
		}
		if answer := ask(p, "GET", "/", "", nil); strings.Count(answer.Body.String(), rootOf("dark", choice)) != 1 {
			t.Errorf("set %q: %s", choice, answer.Body)
		}
	}
	p.SetLanguage("fr")
	for _, refused := range []string{"", "de", "Fr", "fr ", `fr" x="`} {
		if err := p.SetLanguage(refused); err == nil {
			t.Errorf("%q is set", refused)
		}
	}
	if answer := ask(p, "GET", "/", "", nil); strings.Count(answer.Body.String(), rootOf("dark", "fr")) != 1 {
		t.Errorf("a refused choice moved the one kept: %s", answer.Body)
	}
}

// TestTheSystemsLanguageIsTheDesktopsNotWebKits: « Système » in the window is what the desktop
// resolves of the environment it started in, as the carrier and the server do, written on the page
// and every view; the environments here are ones where WebKitGTK's navigator.languages says the
// other language (smoke (24)).
func TestTheSystemsLanguageIsTheDesktopsNotWebKits(t *testing.T) {
	index, err := os.ReadFile(filepath.Join("..", "..", "..", "gui", "page", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	for _, each := range []struct {
		environment []string
		system      string
	}{
		{[]string{"LANG=fr_FR.UTF-8", "LANGUAGE=en"}, "en"},
		{[]string{"LANG=en_US.UTF-8", "LC_MESSAGES=fr_FR.UTF-8"}, "fr"},
		{[]string{"LANG=C.UTF-8"}, "en"},
		{[]string{"LANG=C.UTF-8", "LANGUAGE=fr"}, "en"},
		{[]string{"LANG=fr_XX.UTF-8"}, "fr"},
		{nil, "en"},
	} {
		var said bytes.Buffer
		system := SystemLanguage(each.environment, &said)
		if system != each.system || said.Len() != 0 {
			t.Errorf("%q: the system speaks %q, said %q", each.environment, system, said.String())
		}
		attribute := `data-language-system="` + each.system + `"`
		p := New("light", "system", system)
		if starting := ask(p, "GET", "/", "", nil).Body.String(); strings.Count(starting, attribute) != 1 {
			t.Errorf("%q: the starting view opens %.200s", each.environment, starting)
		}
		fake := newFakeServer(t, serverKey)
		fake.document = string(index)
		p.Ready(fake.URL, serverKey)
		if page := ask(p, "GET", "/", "", nil).Body.String(); strings.Count(page, attribute) != 1 || strings.Count(page, "data-language-system=") != 1 {
			t.Errorf("%q: the page opens %.300s", each.environment, page)
		}
		entries, _ := views.ReadDir("views")
		for _, entry := range entries {
			if !strings.HasSuffix(entry.Name(), ".html") {
				continue
			}
			raw, _ := views.ReadFile("views/" + entry.Name())
			if body, ok := themed(raw, "light", "system", system); !ok || strings.Count(string(body), attribute) != 1 {
				t.Errorf("%q: %s opens %.200s", each.environment, entry.Name(), body)
			}
		}
	}
	for _, out := range []string{"", "de", "FR", `fr" x="`} {
		if body := ask(New("light", "system", out), "GET", "/", "", nil).Body.String(); strings.Count(body, `data-language-system="en"`) != 1 {
			t.Errorf("a language of the system %q is written: %.200s", out, body)
		}
	}
}
