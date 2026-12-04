package main

import (
	"archive/tar"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"sepia/carrier/instance"
)

func TestStoreErrorsFollowLanguageAndKeepTheirCauses(t *testing.T) {
	for _, lang := range []string{"en", "fr"} {
		t.Run(lang, func(t *testing.T) {
			t.Setenv("SEPIA_LANGUAGE", lang)
			_, err := parseManifest([]byte(`{"format":7}`))
			want := "manifest format 7 is not known"
			if lang == "fr" {
				want = "format 7 du manifeste est inconnu"
			}
			if err == nil || !strings.Contains(err.Error(), want) {
				t.Fatalf("manifest: %v", err)
			}
			m, raw := smallManifest(t)
			_, err = extract(m, raw, bytes.NewReader(archiveOf(nil)), rootOf(t, t.TempDir()))
			want = "the archive lacks"
			if lang == "fr" {
				want = "l’archive ne contient pas"
			}
			if err == nil || !strings.Contains(err.Error(), want) {
				t.Fatalf("archive: %v", err)
			}
			cause := &os.PathError{Op: "open", Path: "synthetic-missing", Err: os.ErrPermission}
			err = unusable("synthetic-data", cause)
			var end *exitError
			var path *os.PathError
			if !errors.As(err, &end) || end.code != 78 || !errors.Is(err, os.ErrPermission) || !errors.As(err, &path) || path != cause {
				t.Fatalf("lost cause/status: %v", err)
			}
			want = "the data root synthetic-data cannot be used"
			if lang == "fr" {
				want = "racine de données synthetic-data est inutilisable"
			}
			if !strings.Contains(err.Error(), want) {
				t.Fatal(err)
			}
			other := "fr"
			if lang == "fr" {
				other = "en"
			}
			translated := instance.InLanguage(err, other)
			if !errors.Is(translated, os.ErrPermission) || !errors.As(translated, &end) || end.code != 78 {
				t.Fatalf("relocalizing lost cause: %v", translated)
			}
			if translated.Error() == err.Error() {
				t.Fatal("error was frozen before rendering")
			}
		})
	}
}

func TestStoreVerificationAndStartDiagnosticsUseOneLanguage(t *testing.T) {
	for _, lang := range []string{"en", "fr"} {
		t.Run(lang, func(t *testing.T) {
			t.Setenv("SEPIA_LANGUAGE", lang)
			m, raw := smallManifest(t)
			data := t.TempDir()
			t.Cleanup(func() { writableAgain(data) })
			store, held, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
			if err != nil {
				t.Fatal(err)
			}
			held.release()
			out, diagnostic := captureOutput(t, func() {
				if verifySelf(store, m, raw) != 0 {
					t.Fatal("valid store refused")
				}
			})
			if out == "" || diagnostic != "" {
				t.Fatalf("valid verify: %q %q", out, diagnostic)
			}
			openForWriting(store)
			if err := os.Remove(filepath.Join(store, "small")); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink("five", filepath.Join(store, "small")); err != nil {
				t.Fatal(err)
			}
			closeForReading(store)
			out, diagnostic = captureOutput(t, func() {
				if verifySelf(store, m, raw) != 1 {
					t.Fatal("changed store passed")
				}
			})
			want := `"small": is a link to "five", the manifest says a file`
			if lang == "fr" {
				want = `"small" : est un lien vers "five", le manifeste indique un fichier`
			}
			if diagnostic != "" || !strings.Contains(out, want) {
				t.Fatalf("verify stdout %q stderr %q", out, diagnostic)
			}
			_, _, err = prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
			var end *exitError
			if !errors.As(err, &end) || end.code != 65 {
				t.Fatal(err)
			}
			out, diagnostic = captureOutput(t, func() { say(err.Error()) })
			if out != "" || !strings.Contains(diagnostic, want) || !strings.Contains(diagnostic, "sepia self gc") {
				t.Fatalf("start stdout %q stderr %q", out, diagnostic)
			}
			other := "fr"
			if lang == "fr" {
				other = "en"
			}
			translated := instance.InLanguage(err, other).Error()
			otherDetail := `"small": is a link to "five", the manifest says a file`
			if other == "fr" {
				otherDetail = `"small" : est un lien vers "five", le manifeste indique un fichier`
			}
			if translated == err.Error() || !strings.Contains(translated, otherDetail) {
				t.Fatal("refusal was frozen")
			}
			// Categories are compared before any rendering and cannot depend on language.
			if kindOf(0) != "file" || kindOf(os.ModeDir) != "folder" || kindOf(os.ModeSymlink) != "link" || kindOfTar(tar.TypeDir) != "dir" {
				t.Fatal("validation IDs changed")
			}
		})
	}
}

func TestStoreNestedErrorsKeepArchiveAndJSONIdentity(t *testing.T) {
	t.Setenv("SEPIA_LANGUAGE", "en")
	_, err := parseManifest([]byte("{"))
	var syntax *json.SyntaxError
	if !errors.As(err, &syntax) || !errors.As(instance.InLanguage(err, "fr"), &syntax) {
		t.Fatalf("JSON cause: %v", err)
	}
	m, raw := smallManifest(t)
	_, err = extract(m, raw, bytes.NewReader([]byte("broken")), rootOf(t, t.TempDir()))
	if !errors.Is(err, io.ErrUnexpectedEOF) || !errors.Is(instance.InLanguage(err, "fr"), io.ErrUnexpectedEOF) {
		t.Fatalf("archive cause: %v", err)
	}
	_, err = extract(m, raw, bytes.NewReader(archiveOf(replace(goodArchive(), member{name: "bin/run", flag: tar.TypeSymlink, target: "../data.txt"}))), rootOf(t, t.TempDir()))
	fr := instance.InLanguage(err, "fr").Error()
	if !strings.Contains(fr, `de type "lien" dans l’archive, mais fichier dans le manifeste`) {
		t.Fatal(fr)
	}
	_, err = extract(m, raw, bytes.NewReader(archiveOf(replace(goodArchive(), member{name: "small", flag: 'Z'}))), rootOf(t, t.TempDir()))
	if err == nil || !strings.Contains(err.Error(), `of kind "type \"Z\"" in the archive`) || !strings.Contains(instance.InLanguage(err, "fr").Error(), `de type "type \"Z\"" dans l’archive`) {
		t.Fatalf("unknown archive kind lost its quoted byte: %v", err)
	}
	for _, row := range []struct{ name, want string }{{"", "vide"}, {"/absolute", "absolu"}, {"a\x00b", "NUL"}, {"a/../b", "forme la plus simple"}, {"..", `contenant ".."`}} {
		err := badName(row.name)
		if err == nil || !strings.Contains(instance.InLanguage(err, "fr").Error(), row.want) {
			t.Fatalf("name %q: %v", row.name, err)
		}
	}
	stores := t.TempDir()
	t.Cleanup(func() { writableAgain(stores) })
	extracted(t, m, raw, stores)
	_, err = extract(m, raw, bytes.NewReader(goodArchive()), rootOf(t, stores))
	if err != errLostRace || !errors.Is(instance.InLanguage(err, "fr"), errLostRace) {
		t.Fatalf("race sentinel: %v", err)
	}
}

func TestStoreOptionsVersionsAndDefaultsAreLocalized(t *testing.T) {
	for _, lang := range []string{"en", "fr"} {
		t.Run(lang, func(t *testing.T) {
			t.Setenv("SEPIA_LANGUAGE", lang)
			root := t.TempDir()
			env := []string{"SEPIA_LANGUAGE=" + lang, "HOME=" + root, "XDG_DATA_HOME=" + root, "PATH=/usr/bin:/bin", "LANG=C.UTF-8", "PI_OFFLINE=1"}
			said, code := mainProbe(t, root, env, nil, "--pi=wrong")
			want := "is not a way to choose a pi"
			if lang == "fr" {
				want = "ne permet pas de choisir un pi"
			}
			if code != 2 || !strings.Contains(said, want) {
				t.Fatalf("main: %d %q", code, said)
			}
			program := filepath.Join(root, "synthetic-pi")
			if err := os.WriteFile(program, []byte("#!/bin/sh\nprintf '9.8.7\\n'\n"), 0700); err != nil {
				t.Fatal(err)
			}
			m, _ := smallManifest(t)
			err := holdToTheTestedOne(program, m, env, false)
			want = "was certified on pi 1.5.2"
			if lang == "fr" {
				want = "a été certifié avec pi 1.5.2"
			}
			if err == nil || !strings.Contains(err.Error(), want) || !strings.Contains(err.Error(), "9.8.7") {
				t.Fatal(err)
			}
			out, diagnostic := captureOutput(t, func() {
				if err := holdToTheTestedOne(program, m, env, true); err != nil {
					t.Fatal(err)
				}
			})
			if out != "" || !strings.Contains(diagnostic, want) {
				t.Fatalf("version stdout %q stderr %q", out, diagnostic)
			}
			warnings := comfortDefaults(filepath.Join(root, "agent"), filepath.Join(root, "absent-store"))
			want = "cannot be read"
			if lang == "fr" {
				want = "ne peut pas être lue"
			}
			if len(warnings) != 2 || !strings.Contains(warnings[0].Error(), want) || !errors.Is(warnings[0], os.ErrNotExist) {
				t.Fatalf("defaults: %v", warnings)
			}
		})
	}
}

func TestStoreCatalogCoversLiteralReferencesAndNestedKinds(t *testing.T) {
	for _, name := range []string{"manifest.go", "extract.go", "hold.go", "verify.go", "gc.go", "defaults.go", "run.go", "grammar.go", "main.go", "store_words.go"} {
		source, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		for _, match := range regexp.MustCompile(`store(?:Error|Cause|Text)\("([^"\n]+)"(?:,|\))`).FindAllStringSubmatch(string(source), -1) {
			key := "store." + match[1]
			for _, lang := range []string{"en", "fr"} {
				if instance.Text(lang, key, nil) == key {
					t.Fatalf("missing %s %s in %s", lang, key, name)
				}
			}
		}
	}
	for _, flag := range []byte{tar.TypeReg, tar.TypeDir, tar.TypeSymlink, tar.TypeLink, tar.TypeChar, tar.TypeBlock, tar.TypeFifo, '?'} {
		for _, lang := range []string{"en", "fr"} {
			said := instance.InLanguage(archiveDescription(flag), lang).Error()
			if strings.Contains(said, "store.") || strings.Contains(said, "{value") {
				t.Fatal(said)
			}
		}
	}
}

func TestStoreGCReportsItsHeldStoreInBothLanguages(t *testing.T) {
	for _, lang := range []string{"en", "fr"} {
		t.Run(lang, func(t *testing.T) {
			t.Setenv("SEPIA_LANGUAGE", lang)
			root := t.TempDir()
			t.Setenv("HOME", root)
			t.Setenv("XDG_DATA_HOME", root)
			data := filepath.Join(root, "sepia")
			t.Cleanup(func() { writableAgain(data) })
			m, raw := smallManifest(t)
			store, held, err := prepare(m, raw, archiveOpener(goodArchive()), data, time.Now(), "pi")
			if err != nil {
				t.Fatal(err)
			}
			defer held.release()
			out, diagnostic := captureOutput(t, func() {
				if code := self([]string{"gc"}); code != 1 {
					t.Fatalf("gc status: %d", code)
				}
			})
			want := "in use: a pi runs from it"
			if lang == "fr" {
				want = "utilisé : un pi s’exécute depuis ce magasin"
			}
			if out != "" || !strings.Contains(diagnostic, want) || !strings.Contains(diagnostic, store) {
				t.Fatalf("stdout %q stderr %q", out, diagnostic)
			}
			if _, err := os.Stat(store); err != nil {
				t.Fatal("gc removed a held store", err)
			}
		})
	}
}

func TestStoreRefusalKeepsAllCausesWhileBoundingPrintedDetails(t *testing.T) {
	t.Setenv("SEPIA_LANGUAGE", "en")
	first := &os.PathError{Op: "open", Path: "synthetic-first", Err: os.ErrNotExist}
	last := &os.PathError{Op: "open", Path: "synthetic-last", Err: os.ErrPermission}
	problems := []problem{{"entry-00", first}}
	for i := 1; i < 20; i++ {
		problems = append(problems, problem{fmt.Sprintf("entry-%02d", i), errors.New("synthetic additional error")})
	}
	problems = append(problems, problem{"entry-20", last})
	err := refusal("synthetic-store", problems, "pi")
	translated := instance.InLanguage(err, "fr")
	var end *exitError
	if !errors.As(translated, &end) || end.code != 65 || !errors.Is(translated, os.ErrNotExist) {
		t.Fatalf("first cause or exit code was lost: %v", translated)
	}
	if strings.Contains(translated.Error(), "entry-20") {
		t.Fatal("display cap was lost")
	}
	if !errors.Is(translated, os.ErrPermission) {
		t.Fatalf("the display cap also dropped the final structured cause")
	}
}
