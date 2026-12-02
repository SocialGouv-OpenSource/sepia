package instance

// The language sepia speaks: the user's explicit choice, else the system's, else English. The
// rules, and the rows every reader is held to, are test/fixtures/language-table.json;
// extensions/shared/language.ts reads the same table, and test/language.test.ts holds the two
// readers to each other on generated environments.

import (
	"fmt"
	"strings"
)

// Languages are the languages sepia speaks; English is the base, which every text has.
var Languages = []string{"en", "fr"}

// spoken is the language of a name of the environment (fr_CA.UTF-8, fr_BE@euro, fr), by its
// letters before '_', '.' or '@' as written, lower case as gettext names its catalog folders; ""
// when it is no language sepia speaks.
func spoken(name string) string {
	primary := name
	if cut := strings.IndexAny(name, "_.@"); cut >= 0 {
		primary = name[:cut]
	}
	for _, language := range Languages {
		if primary == language {
			return language
		}
	}
	return ""
}

// isTheCLocale says whether a locale is the C locale: C or POSIX before any encoding or modifier.
func isTheCLocale(locale string) bool {
	name := locale
	if cut := strings.IndexAny(locale, ".@"); cut >= 0 {
		name = locale[:cut]
	}
	return name == "C" || name == "POSIX"
}

// lookup is the value of a variable in an environment of NAME=value entries, from the first entry
// of the name as getenv reads it; "" when it is unset or empty, which the language reads alike.
func lookup(environment []string, name string) string {
	for _, entry := range environment {
		if value, found := strings.CutPrefix(entry, name+"="); found {
			return value
		}
	}
	return ""
}

// LanguageOf is the language for a choice under an environment. An explicit "en" or "fr" wins;
// "system" or "" reads the environment as gettext does: the locale of messages is the first
// non-empty of LC_ALL, LC_MESSAGES, LANG; with none, or the C locale, English, and LANGUAGE is
// not read; else a non-empty LANGUAGE, read in order, its first entry sepia speaks, or English
// when it names none; else the locale's own language, or English. Any other choice is refused.
func LanguageOf(choice string, environment []string) (string, error) {
	switch choice {
	case "en", "fr":
		return choice, nil
	case "", "system":
	default:
		return "", fmt.Errorf("the language choice %q is none of system, en, fr", choice)
	}
	locale := ""
	for _, name := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		if value := lookup(environment, name); value != "" {
			locale = value
			break
		}
	}
	if locale == "" || isTheCLocale(locale) {
		return "en", nil
	}
	if list := lookup(environment, "LANGUAGE"); list != "" {
		for _, entry := range strings.Split(list, ":") {
			if language := spoken(entry); language != "" {
				return language, nil
			}
		}
		return "en", nil
	}
	if language := spoken(locale); language != "" {
		return language, nil
	}
	return "en", nil
}
