package main

// The carrier's own words, read as a grammar: what it takes off the command line before pi
// sees it, and what it refuses.

import (
	"strings"
	"testing"
)

func TestWhatTheCarrierTakesOffTheCommandLine(t *testing.T) {
	cases := []struct {
		name string
		args []string
		want Selection
	}{
		{
			name: "nothing at all: the pi of the payload runs",
			args: nil,
			want: Selection{Mode: "embedded", Rest: []string{}},
		},
		{
			name: "the first word is pi's",
			args: []string{"-p", "hello"},
			want: Selection{Mode: "embedded", Rest: []string{"-p", "hello"}},
		},
		{
			name: "the payload is asked for",
			args: []string{"--pi=embedded", "auth", "status"},
			want: Selection{Mode: "embedded", Rest: []string{"auth", "status"}},
		},
		{
			name: "the pi of the PATH is asked for",
			args: []string{"--pi=system", "-p", "hello"},
			want: Selection{Mode: "system", Rest: []string{"-p", "hello"}},
		},
		{
			name: "a pi no gate has run is asked for",
			args: []string{"--pi=system-untested"},
			want: Selection{Mode: "system-untested", Rest: []string{}},
		},
		{
			name: "the end of the carrier's words: what follows is pi's, whatever it says",
			args: []string{"--", "self", "--pi=system"},
			want: Selection{Mode: "embedded", Rest: []string{"self", "--pi=system"}},
		},
		{
			name: "a pi chosen, then the end of its words",
			args: []string{"--pi=system", "--", "list"},
			want: Selection{Mode: "system", Rest: []string{"list"}},
		},
		{
			name: "its own command",
			args: []string{"self", "verify"},
			want: Selection{Mode: "embedded", Own: true, Rest: []string{"verify"}},
		},
		{
			name: "its own command, after a pi was chosen",
			args: []string{"--pi=system", "self", "gc"},
			want: Selection{Mode: "system", Own: true, Rest: []string{"gc"}},
		},
		{
			name: "an empty first word is pi's",
			args: []string{"", "hello"},
			want: Selection{Mode: "embedded", Rest: []string{"", "hello"}},
		},
		{
			name: "a blank first word is pi's",
			args: []string{"   ", "hello"},
			want: Selection{Mode: "embedded", Rest: []string{"   ", "hello"}},
		},
		{
			name: "a word of pi's that starts like one of the carrier's",
			args: []string{"--pizza", "hello"},
			want: Selection{Mode: "embedded", Rest: []string{"--pizza", "hello"}},
		},
		{
			name: "pi is named a second time, on the pi's side of the line",
			args: []string{"-p", "--pi=system"},
			want: Selection{Mode: "embedded", Rest: []string{"-p", "--pi=system"}},
		},
		{
			name: "a user's -e is pi's: the package the carrier adds comes first",
			args: []string{"-e", "./other", "-p", "hello"},
			want: Selection{Mode: "embedded", Rest: []string{"-e", "./other", "-p", "hello"}},
		},
	}
	for _, one := range cases {
		t.Run(one.name, func(t *testing.T) {
			got, err := parseArguments(one.args)
			if err != nil {
				t.Fatalf("refused: %v", err)
			}
			if got.Mode != one.want.Mode || got.Own != one.want.Own || !sameWords(got.Rest, one.want.Rest) {
				t.Fatalf("got %+v, want %+v", got, one.want)
			}
		})
	}
}

func TestWhatTheCarrierRefuses(t *testing.T) {
	cases := []struct {
		name string
		args []string
		want string
	}{
		{name: "a pi choice it does not know", args: []string{"--pi=bun"}, want: `"--pi=bun" is not a way to choose a pi`},
		{name: "the word alone", args: []string{"--pi"}, want: `"--pi" is not a way to choose a pi`},
		{name: "an empty choice", args: []string{"--pi="}, want: `"--pi=" is not a way to choose a pi`},
		{name: "two choices", args: []string{"--pi=system", "--pi=embedded"}, want: "pi is chosen twice: --pi=system and --pi=embedded"},
	}
	for _, one := range cases {
		t.Run(one.name, func(t *testing.T) {
			_, err := parseArguments(one.args)
			if err == nil || !strings.Contains(err.Error(), one.want) {
				t.Fatalf("want a refusal holding %q, got %v", one.want, err)
			}
		})
	}
}

func TestThisPackageGoesInFrontOfWhatStartsASession(t *testing.T) {
	cases := []struct {
		name string
		user []string
		want []string
	}{
		{
			name: "a prompt: the package is loaded",
			user: []string{"-p", "hello"},
			want: []string{"-e", "/store/pkg", "-p", "hello"},
		},
		{
			name: "nothing: the package is loaded",
			user: nil,
			want: []string{"-e", "/store/pkg"},
		},
		{
			name: "a command of pi's that takes no session",
			user: []string{"auth", "login"},
			want: []string{"auth", "login"},
		},
		{
			name: "another extension of the user's: the package still goes first",
			user: []string{"-e", "./other", "-p", "hello"},
			want: []string{"-e", "/store/pkg", "-e", "./other", "-p", "hello"},
		},
	}
	for _, one := range cases {
		t.Run(one.name, func(t *testing.T) {
			if got := piArguments("/store/pkg", one.user); !sameWords(got, one.want) {
				t.Fatalf("got %v, want %v", got, one.want)
			}
		})
	}
}

func TestAVersionIsOneNumberOfThreeParts(t *testing.T) {
	yes := []string{"1.5.2", "v1.5.2", "0.0.1", "1.5.2-rc.1", "1.5.2+build.3"}
	no := []string{"", "1.5", "pi 1.5.2", "a.b.c", "1.5.2 "}
	for _, answer := range yes {
		if !aVersion.MatchString(answer) {
			t.Errorf("%q was not read as a version", answer)
		}
	}
	for _, answer := range no {
		if aVersion.MatchString(answer) {
			t.Errorf("%q was read as a version", answer)
		}
	}
}

func sameWords(got, want []string) bool {
	if len(got) != len(want) {
		return false
	}
	for i := range got {
		if got[i] != want[i] {
			return false
		}
	}
	return true
}
