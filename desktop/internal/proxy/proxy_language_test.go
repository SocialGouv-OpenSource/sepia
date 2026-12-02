package proxy

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// inLanguage is a document whose root says it is in language, where it said French.
func inLanguage(t *testing.T, document, language string) string {
	t.Helper()
	if strings.Count(document, `lang="fr"`) != 1 {
		t.Fatalf("the document says its language %d times", strings.Count(document, `lang="fr"`))
	}
	return strings.Replace(document, `lang="fr"`, `lang="`+language+`"`, 1)
}

// themedOnce says whether a themed document holds one root, given the theme and the language.
func themedOnce(document, theme, language string) bool {
	return strings.Count(document, "<html") == 1 && strings.Count(document, `data-theme="`+theme+`"`) == 1 && strings.Count(document, `lang="`+language+`"`) == 1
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
		if answer.Code != 200 || !themedOnce(answer.Body.String(), "dark", language) {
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
			body, ok := themed([]byte(inLanguage(t, string(raw), language)), "light")
			if !ok || !themedOnce(string(body), "light", language) {
				t.Errorf("%s in %s: %v %.300s", entry.Name(), language, ok, body)
			}
		}
	}
	if seen != 4 {
		t.Errorf("%d views, where the proxy has four", seen)
	}
}
