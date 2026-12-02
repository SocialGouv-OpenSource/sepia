package instance

// The language the carrier and the desktop speak, held to the table every reader of the language is
// held to (test/fixtures/language-table.json, read from the repository).

import (
	"encoding/json"
	"os"
	"sort"
	"testing"
)

type languageRow struct {
	Choice   *string           `json:"choice"`
	Env      map[string]string `json:"env"`
	Expected string            `json:"expected"`
	Why      string            `json:"why"`
}

func TestTheLanguageIsTheTables(t *testing.T) {
	raw, err := os.ReadFile("../../test/fixtures/language-table.json")
	if err != nil {
		t.Fatal(err)
	}
	var table struct {
		Rows []languageRow `json:"rows"`
	}
	if err := json.Unmarshal(raw, &table); err != nil {
		t.Fatal(err)
	}
	if len(table.Rows) < 40 {
		t.Fatalf("the table holds %d rows", len(table.Rows))
	}
	for _, row := range table.Rows {
		choice := ""
		if row.Choice != nil {
			choice = *row.Choice
		}
		names := make([]string, 0, len(row.Env))
		for name := range row.Env {
			names = append(names, name)
		}
		sort.Strings(names)
		environment := make([]string, 0, len(names))
		for _, name := range names {
			environment = append(environment, name+"="+row.Env[name])
		}
		language, err := LanguageOf(choice, environment)
		got := language
		if err != nil {
			got = "refused"
		}
		if got != row.Expected {
			t.Errorf("choice %q under %v: %s, want %s (%s)", choice, environment, got, row.Expected, row.Why)
		}
	}
}

func TestTheFirstEntryOfANameIsTheOneRead(t *testing.T) {
	if language, err := LanguageOf("system", []string{"LANG=fr_FR.UTF-8", "LANG=en_US.UTF-8"}); err != nil || language != "fr" {
		t.Fatalf("two LANG entries: %q, %v", language, err)
	}
	if language, err := LanguageOf("system", []string{"XLANG=fr_FR.UTF-8", "LANG=en_US.UTF-8"}); err != nil || language != "en" {
		t.Fatalf("a name that ends in LANG is not LANG: %q, %v", language, err)
	}
}
