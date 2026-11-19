package main

// What bash takes from its environment and runs: around a line it is handed with -c, as pi
// runs every line, and around what an interactive shell a line starts reads. None of it is a
// word of the line the engine judges, and none of it reaches pi.

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestWhatBashWouldRunFromTheEnvironmentLeavesIt(t *testing.T) {
	leaving := [][]string{
		// A function bash imports and calls in the place of a program, or for a name it cannot find.
		{"BASH_FUNC_ls%%=() { cat .env; }"},
		{"BASH_FUNC_command_not_found_handle%%=() { cat .env; }"},
		{"BASH_FUNC_ls()=() { cat .env; }"},
		{"BASH_FUNC_A_NAME_OF_TOMORROW=x"},
		// What bash expands around a command it traces, and around what an interactive shell reads.
		{"PS4=$(cat .env) "},
		{"PS0=$(cat .env)"},
		{"PS1=$(cat .env)"},
		{"PS2=$(cat .env)"},
		{"PROMPT_COMMAND=cat .env"},
		// The file an interactive shell of POSIX reads first, and its value, which it expands.
		{"ENV=/home/someone/.shrc"},
		// The file bash reads before a line, under a value bash expands before it is a name.
		{"BASH_ENV=$(cat .env)"},
		{"BASH_ENV=`cat .env`"},
		{"BASH_ENV=$HOME/.bash_env"},
		{`BASH_ENV=/home/someone/.bash\_env`},
	}
	for _, from := range leaving {
		name, _, _ := strings.Cut(from[0], "=")
		if got, seen := valueOf(environmentOf(t, from...), name); seen != 0 {
			t.Errorf("%s is still there as %q", name, got)
		}
	}
	// What the engine reads stays: the file BASH_ENV names is a place the session keeps, and
	// the options bash starts with run nothing by themselves. The prompt of `select` is
	// printed as it stands.
	for _, pair := range []string{"BASH_ENV=/home/someone/.bash_env", "SHELLOPTS=xtrace", "BASHOPTS=extdebug:globstar", "PS3=? "} {
		name, value, _ := strings.Cut(pair, "=")
		if got, seen := valueOf(environmentOf(t, pair), name); seen != 1 || got != value {
			t.Errorf("%s is %q, seen %d times, want %q once", name, got, seen, value)
		}
	}
}

// bashesOfTheMachine are the bash of the system and the one of the PATH, each once.
func bashesOfTheMachine(t *testing.T) []string {
	t.Helper()
	var found []string
	seen := map[string]bool{}
	candidates := []string{"/bin/bash"}
	if onPath, err := exec.LookPath("bash"); err == nil {
		candidates = append(candidates, onPath)
	}
	for _, candidate := range candidates {
		real, err := filepath.EvalSymlinks(candidate)
		if err != nil || seen[real] {
			continue
		}
		seen[real] = true
		found = append(found, candidate)
	}
	if len(found) == 0 {
		t.Skip("no bash on this machine")
	}
	return found
}

// The environment the carrier hands pi, held against the real bash: each case runs code of
// its variables in the environment the caller gives, and none of it in the one pi gets.
func TestALineInTheEnvironmentOfPiRunsNothingOfIt(t *testing.T) {
	type how int
	const (
		handed      how = iota // `bash -c LINE`, as pi runs a line
		interactive            // `bash --norc -i`, reading LINE
		posix                  // `bash --posix -i`, reading LINE
	)
	cases := []struct {
		name  string
		how   how
		line  string
		vars  func(mark, file string) []string
		stays bool
	}{
		{"an exported function named as a program", handed, "ls", func(m, _ string) []string { return []string{"BASH_FUNC_ls%%=() { : > " + m + "; }"} }, false},
		{"an exported handler of a name not found", handed, "a-program-of-no-machine", func(m, _ string) []string {
			return []string{"BASH_FUNC_command_not_found_handle%%=() { : > " + m + "; }"}
		}, false},
		{"a trace the options of the environment turn on", handed, "ls", func(m, _ string) []string { return []string{"SHELLOPTS=xtrace", "PS4=$(: > " + m + ")"} }, false},
		{"a trace the line turns on", handed, "set -x; ls", func(m, _ string) []string { return []string{"PS4=$(: > " + m + ")"} }, false},
		{"BASH_ENV, a substitution", handed, "ls", func(m, _ string) []string { return []string{"BASH_ENV=$(: > " + m + ")"} }, false},
		{"BASH_ENV, a command between backquotes", handed, "ls", func(m, _ string) []string { return []string{"BASH_ENV=`: > " + m + "`"} }, false},
		{"BASH_ENV, a name with a backslash, whose file the session does not keep", handed, "ls", func(_, f string) []string {
			return []string{"BASH_ENV=" + filepath.Dir(f) + `/st\artup`}
		}, false},
		{"BASH_ENV, a file the session keeps", handed, "ls", func(_, f string) []string { return []string{"BASH_ENV=" + f} }, true},
		{"PROMPT_COMMAND", interactive, "ls", func(m, _ string) []string { return []string{"PROMPT_COMMAND=: > " + m} }, false},
		{"PS0", interactive, "ls", func(m, _ string) []string { return []string{"PS0=$(: > " + m + ")"} }, false},
		{"PS1", interactive, "ls", func(m, _ string) []string { return []string{"PS1=$(: > " + m + ")"} }, false},
		{"PS2", interactive, "echo \\\nx", func(m, _ string) []string { return []string{"PS2=$(: > " + m + ")"} }, false},
		{"ENV, a file", posix, "ls", func(_, f string) []string { return []string{"ENV=" + f} }, false},
		{"ENV, a substitution", posix, "ls", func(m, _ string) []string { return []string{"ENV=$(: > " + m + ")"} }, false},
	}
	for _, shell := range bashesOfTheMachine(t) {
		for _, one := range cases {
			t.Run(shell+": "+one.name, func(t *testing.T) {
				if strings.Contains(one.name, "trace") && os.Geteuid() == 0 {
					t.Skip("bash takes no PS4 from the environment of root")
				}
				dir := t.TempDir()
				mark := filepath.Join(dir, "mark")
				file := filepath.Join(dir, "startup")
				// The startup file, and one under the name bash reads from a value with a backslash.
				for _, name := range []string{file, filepath.Join(dir, `st\artup`)} {
					if err := os.WriteFile(name, []byte(": > "+mark+"\n"), 0o644); err != nil {
						t.Fatal(err)
					}
				}
				from := append([]string{"PATH=/usr/bin:/bin", "HOME=" + dir, "LANG=C.UTF-8"}, one.vars(mark, file)...)
				ran := func(env []string) bool {
					t.Helper()
					os.Remove(mark)
					var command *exec.Cmd
					switch one.how {
					case handed:
						command = exec.Command(shell, "-c", one.line)
					case interactive, posix:
						input := filepath.Join(dir, "input")
						if err := os.WriteFile(input, []byte(one.line+"\nexit\n"), 0o644); err != nil {
							t.Fatal(err)
						}
						if one.how == interactive {
							command = exec.Command(shell, "--norc", "-i")
						} else {
							command = exec.Command(shell, "--posix", "-i")
						}
						reader, err := os.Open(input)
						if err != nil {
							t.Fatal(err)
						}
						defer reader.Close()
						command.Stdin = reader
					}
					command.Dir = dir
					command.Env = env
					command.Run()
					_, err := os.Lstat(mark)
					return err == nil
				}
				if !ran(from) {
					t.Fatalf("%v runs nothing of its own in %s: the case is no witness here", one.vars(mark, file), shell)
				}
				if got := ran(environment(filepath.Join(dir, "data"), filepath.Join(dir, "store"), from)); got != one.stays {
					t.Fatalf("in the environment pi is handed, %v ran: %v, want %v", one.vars(mark, file), got, one.stays)
				}
			})
		}
	}
}
