package main

// What the carrier hands over to: node of the store on the launcher of the store, or the pi
// of the PATH, with the user's arguments.

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
)

func run(chosen Selection, data, store string, manifest *Manifest, hold *storeHold, gui *guiHold) error {
	if guiCommand(chosen) {
		return runGui(chosen, data, store, hold, gui)
	}
	arguments := piArguments(storePackage(store), chosen.Rest)
	env := environment(data, store, os.Environ())
	var program string
	var argv []string
	if chosen.selectsSystem() {
		found, err := systemPi()
		if err != nil {
			return err
		}
		if err := holdToTheTestedOne(found, manifest, env, chosen.untested()); err != nil {
			return err
		}
		program = found
		argv = append([]string{program}, arguments...)
	} else {
		program = storeNode(store)
		argv = append([]string{program, storeLauncher(store)}, arguments...)
	}
	// The lock of the store goes on into pi and into what pi starts. The program asked for its
	// version above did not get it: the descriptor was closed on exec until here.
	if err := hold.keepAcrossExec(); err != nil {
		return err
	}
	return syscall.Exec(program, argv, env)
}

// systemPi is the first `pi` of the PATH that is not this very file.
func systemPi() (string, error) {
	self, _ := os.Executable()
	selfInfo, _ := os.Stat(self)
	for _, dir := range filepath.SplitList(os.Getenv("PATH")) {
		if dir == "" || !filepath.IsAbs(dir) {
			continue
		}
		candidate := filepath.Join(dir, "pi")
		info, err := os.Stat(candidate)
		if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0o111 == 0 {
			continue
		}
		if selfInfo != nil && os.SameFile(info, selfInfo) {
			continue
		}
		return candidate, nil
	}
	return "", errors.New("--pi=system: no pi on the PATH")
}

// aVersion is what a pi answers to `--version`: one number of three parts, the fourth as a
// suffix. A program that answers anything else is no pi this can certify.
var aVersion = regexp.MustCompile(`^v?\d+\.\d+\.\d+([-+.][0-9A-Za-z.+-]*)?$`)

// holdToTheTestedOne asks the program what it is before handing it this package. The version
// that counts is the one the program answers about itself: a name on the PATH says nothing of
// what it runs, and a pi of another version runs this package's checks on code no gate has
// run.
func holdToTheTestedOne(program string, manifest *Manifest, env []string, untested bool) error {
	answer, err := askVersion(program, env)
	if err != nil {
		return fmt.Errorf("%s does not answer as a pi: %w", program, err)
	}
	tested := manifest.Carries["pi"]
	if answer == tested {
		return nil
	}
	if untested {
		fmt.Fprintf(os.Stderr, "sepia: %s answers pi %s, where this binary was certified on pi %s.\n  Nothing of that certification holds for this start.\n", program, answer, tested)
		return nil
	}
	return fmt.Errorf("%s answers pi %s, and this binary was certified on pi %s.\n  --pi=system-untested runs it for one start and says what is not held", program, answer, tested)
}

// versionWaits is how long the question of a version is given, and outputLingers how long its
// output may stay open once the program has ended or been ended: a program that answers and
// leaves another process holding its output is not waited for.
const (
	versionWaits  = 30 * time.Second
	outputLingers = 2 * time.Second
)

// askVersion runs the program once, with the same environment pi will get, and reads what it
// says of itself.
func askVersion(program string, env []string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), versionWaits)
	defer cancel()
	command := exec.CommandContext(ctx, program, "--version")
	command.Env = env
	command.Stdin = nil
	command.WaitDelay = outputLingers
	out, err := command.Output()
	if errors.Is(err, exec.ErrWaitDelay) {
		return "", errors.New("it ended and left a process holding its output, which a pi does not")
	}
	if err != nil {
		return "", err
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	answer := strings.TrimSpace(lines[0])
	if !aVersion.MatchString(answer) {
		return "", fmt.Errorf("--version answered %q", truncate(answer, 80))
	}
	return strings.TrimPrefix(answer, "v"), nil
}

func truncate(text string, most int) string {
	if len(text) <= most {
		return text
	}
	return text[:most] + "…"
}
