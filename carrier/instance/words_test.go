package instance

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"testing"
)

func TestProcessChoiceAndFutureChildrenKeepTheirOwnLanguage(t *testing.T) {
	for _, row := range []struct {
		env  []string
		want string
	}{
		{[]string{"SEPIA_LANGUAGE=fr", "LC_ALL=C"}, "fr"},
		{[]string{"SEPIA_LANGUAGE=en", "LANG=fr_FR.UTF-8"}, "en"},
		{[]string{"SEPIA_LANGUAGE=system", "LANG=fr_FR.UTF-8"}, "fr"},
		{[]string{"SEPIA_LANGUAGE=invalid", "LANG=fr_FR.UTF-8"}, "en"},
	} {
		if got := ProcessLanguage(row.env); got != row.want {
			t.Fatalf("%v: %s", row.env, got)
		}
	}
	before := []string{"LANG=fr_FR.UTF-8", "SEPIA_LANGUAGE=fr", "OTHER=a", "SEPIA_LANGUAGE=system"}
	child := WithLanguage(before, "en")
	if !reflect.DeepEqual(child, []string{"LANG=fr_FR.UTF-8", "OTHER=a", "SEPIA_LANGUAGE=en"}) || before[1] != "SEPIA_LANGUAGE=fr" {
		t.Fatalf("%v / %v", before, child)
	}
	if got := WithLanguage([]string{"LC_ALL=C"}, "fr"); !reflect.DeepEqual(got, []string{"LC_ALL=C", "SEPIA_LANGUAGE=fr"}) {
		t.Fatalf("French future child: %v", got)
	}
	err := Error("desktop.addressCharacter", map[string]any{"character": "\\u0000"})
	fr, en := InLanguage(err, "fr"), InLanguage(err, "en")
	if !errors.Is(fr, err) || !errors.Is(en, err) || fr.Error() == en.Error() {
		t.Fatal("localized error lost identity or language")
	}
	t.Setenv("SEPIA_LANGUAGE", "en")
	outer := Error("desktop.lockFailed", map[string]any{"error": Error("desktop.noWindow", nil)})
	if got := InLanguage(outer, "fr").Error(); got != Text("fr", "desktop.lockFailed", map[string]any{"error": Text("fr", "desktop.noWindow", nil)}) {
		t.Fatalf("nested refusal did not follow its dialog: %s", got)
	}
}

func TestCataloguesHaveBothLanguagesAndNamedParameters(t *testing.T) {
	seen := map[string]bool{}
	for _, catalog := range catalogues {
		for key, text := range catalog {
			if seen[key] || text.EN == "" || text.FR == "" {
				t.Fatalf("missing or duplicate translation: %s", key)
			}
			seen[key] = true
			en, fr := placeholders.FindAllString(text.EN, -1), placeholders.FindAllString(text.FR, -1)
			sort.Strings(en)
			sort.Strings(fr)
			if !reflect.DeepEqual(en, fr) {
				t.Fatalf("parameters of %s: %v / %v", key, en, fr)
			}
		}
	}
	if Text("de", "desktop.open", nil) != "Open" || Text("fr", "desktop.open", nil) != "Ouvrir" {
		t.Fatal("English fallback or French")
	}
	if got := Text("en", "desktop.lockFailed", map[string]any{"error": "{tail} 100%"}); got != "The interface lock could not be acquired: {tail} 100%" {
		t.Fatal(got)
	}
	keys := regexp.MustCompile(`"(desktop\.[a-zA-Z]+)"`)
	err := filepath.WalkDir("../../desktop", func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() || filepath.Ext(path) != ".go" {
			return nil
		}
		read, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for _, match := range keys.FindAllSubmatch(read, -1) {
			if !seen[string(match[1])] {
				t.Errorf("%s names an absent translation: %s", path, match[1])
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
