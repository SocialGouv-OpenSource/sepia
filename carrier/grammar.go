package main

// The carrier's own words, read as a grammar and not as a prefix of the first argument: an
// empty or blank first word, `--`, a repeated `--pi=` and a word of the user's alike are
// decided here, and nothing of them reaches pi.
//
// The extension reads a shell line by the same list (extensions/shared/carrier.ts), and
// test/carrier-name.test.ts holds the two together: a rule that judged a line otherwise than
// this program runs it would be a rule about another program.

import (
	"fmt"
	"slices"
	"strings"
)

const (
	// selectsAPi starts the word that chooses which pi runs.
	selectsAPi = "--pi="
	// endOfItsOwn is the word after which nothing is the carrier's, as in any command line.
	endOfItsOwn = "--"
	// ownCommand starts the carrier's own commands: what it gives a store, not a pi.
	ownCommand = "self"
)

// piChoices are the values the word that selects a pi takes. `system-untested` runs a pi of
// another version than the one the gate certifies, for that start, and says so.
var piChoices = []string{"embedded", "system", "system-untested"}

// Selection is what the first words of a command line decided.
type Selection struct {
	// Mode is one of piChoices.
	Mode string
	// Own is set when the carrier's own command is asked for, and Rest is its arguments.
	Own bool
	// Rest is what pi is handed, or what the carrier's own command is handed.
	Rest []string
}

func (s Selection) untested() bool { return s.Mode == "system-untested" }

func (s Selection) selectsSystem() bool { return s.Mode == "system" || s.Mode == "system-untested" }

func parseArguments(args []string) (Selection, error) {
	chosen := ""
	for len(args) > 0 {
		word := args[0]
		switch {
		case word == endOfItsOwn:
			return Selection{Mode: modeOf(chosen), Rest: args[1:]}, nil
		case word == ownCommand:
			return Selection{Mode: modeOf(chosen), Own: true, Rest: args[1:]}, nil
		case word == strings.TrimSuffix(selectsAPi, "="):
			return Selection{}, notAWay(word)
		case strings.HasPrefix(word, selectsAPi):
			value := strings.TrimPrefix(word, selectsAPi)
			if !slices.Contains(piChoices, value) {
				return Selection{}, notAWay(word)
			}
			if chosen != "" {
				return Selection{}, fmt.Errorf("pi is chosen twice: --pi=%s and %s", chosen, word)
			}
			chosen = value
			args = args[1:]
		default:
			// The first word that is not the carrier's ends its own: everything from here is pi's.
			return Selection{Mode: modeOf(chosen), Rest: args}, nil
		}
	}
	return Selection{Mode: modeOf(chosen), Rest: args}, nil
}

func modeOf(chosen string) string {
	if chosen == "" {
		return "embedded"
	}
	return chosen
}

func notAWay(word string) error {
	return fmt.Errorf("%q is not a way to choose a pi: --pi=embedded, --pi=system or --pi=system-untested", word)
}

// piWords are the first words pi takes as its own commands: they start no session and load
// no package, so this package is not put in front of them.
var piWords = []string{"install", "remove", "uninstall", "update", "list", "config", "auth", "mcp"}

// piArguments puts this package in front of the user's words, unless they name one of pi's own
// commands, which take no session and load no package.
func piArguments(pkg string, user []string) []string {
	if len(user) > 0 && slices.Contains(piWords, user[0]) {
		return user
	}
	return append([]string{"-e", pkg}, user...)
}
