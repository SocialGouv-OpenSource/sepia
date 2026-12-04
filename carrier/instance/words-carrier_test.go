package instance

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestCarrierCatalogueReferencesExist(t *testing.T) {
	keys := regexp.MustCompile(`"(carrier\.[a-zA-Z]+)"`)
	err := filepath.WalkDir("..", func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() || filepath.Ext(path) != ".go" || strings.HasSuffix(path, "words-carrier.go") {
			return nil
		}
		body, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for _, key := range keys.FindAllSubmatch(body, -1) {
			if _, ok := carrierWords[string(key[1])]; !ok {
				t.Errorf("%s names an absent translation: %s", path, key[1])
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestInstanceErrorsCanFollowALiveChoiceWithoutLosingTheirCause(t *testing.T) {
	t.Setenv("SEPIA_LANGUAGE", "en")
	t.Setenv("LC_ALL", "fr_FR.UTF-8")
	_, err := RealFolder(filepath.Join(t.TempDir(), "absent"))
	if err == nil || !strings.Contains(err.Error(), "cannot be opened") || !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("English cause: %v", err)
	}
	fr := InLanguage(err, "fr")
	if !strings.Contains(fr.Error(), "n'est pas ouvrable") || !errors.Is(fr, err) || !errors.Is(fr, os.ErrNotExist) {
		t.Fatalf("French cause: %v", fr)
	}
	path := filepath.Join(t.TempDir(), "private")
	if err := os.WriteFile(path, []byte("synthetic"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, 0644); err != nil {
		t.Fatal(err)
	}
	_, err = OpenPrivate(path, os.O_RDONLY)
	var refused *NotOwn
	if !errors.As(err, &refused) || !strings.Contains(err.Error(), "owner") {
		t.Fatalf("English private refusal: %v", err)
	}
	fr = InLanguage(err, "fr")
	if !errors.As(fr, &refused) || !strings.Contains(fr.Error(), "propriétaire") || !strings.Contains(fr.Error(), "chmod 600") {
		t.Fatalf("French private refusal: %v", fr)
	}
	err = PrivateFolder(path)
	if err == nil || !strings.Contains(err.Error(), "not a folder") {
		t.Fatal(err)
	}
	if got := InLanguage(err, "fr").Error(); !strings.Contains(got, "n'est pas un dossier") {
		t.Fatal(got)
	}
}

func TestReopenRepliesAreTranslatedOnlyForPresentation(t *testing.T) {
	for _, row := range []struct{ reply, en, fr string }{
		{NoWindow, "no window", NoWindow},
		{RefusedFolder, "folder refused", RefusedFolder},
		{UnknownRequest, "unknown request", UnknownRequest},
		{"l'interface n'a pas reçu le dossier", "the interface did not receive the folder", "l'interface n'a pas reçu le dossier"},
		{"le lanceur de l'interface n'a encore aucune adresse à rouvrir", "the interface launcher has no address to reopen yet", "le lanceur de l'interface n'a encore aucune adresse à rouvrir"},
		{"l'interface tourne, et son adresse n'a pas pu être ouverte (xdg-open est absent)", "the interface is running, and its address could not be opened (xdg-open is absent)", "l'interface tourne, et son adresse n'a pas pu être ouverte (xdg-open est absent)"},
		{"unknown supervisor {reason} 100%", "unknown supervisor {reason} 100%", "unknown supervisor {reason} 100%"},
	} {
		if got := ReopenText("en", row.reply); got != row.en {
			t.Fatal(got)
		}
		if got := ReopenText("fr", row.reply); got != row.fr {
			t.Fatal(got)
		}
	}
}

func TestReopenProtocolWordsStayIndependentOfLanguage(t *testing.T) {
	for _, lang := range []string{"en", "fr"} {
		t.Setenv("SEPIA_LANGUAGE", lang)
		if UnknownRequest != "demande inconnue" || RefusedFolder != "dossier refusé" || NoWindow != "pas de fenêtre" {
			t.Fatal("wire protocol changed")
		}
	}
}
