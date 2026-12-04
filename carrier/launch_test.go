package main

// What the launcher does, driven with fakes: a picker that answers what the test chooses, an
// opener that records what it is given, and a server that prints an address and stays until
// it is ended, under the command line the real interface has. The launcher runs in this test
// process; the fakes are programs of the test's own, put first on a PATH the test controls;
// the runtime directory and the data root are throwaway ones, under the temporary folder of
// the test. Nothing outside it is written.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"sepia/carrier/instance"
)

// fakeProgram writes a program of the test's own, first on the PATH of the test.
func fakeProgram(t *testing.T, bin, name, body string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\n"+body), 0o755); err != nil {
		t.Fatal(err)
	}
}

// openerWroteAll ends every fake opener: one line more in the file that counts the openers
// which wrote all they write into the folder of the test. The launcher starts an opener apart
// and never waits for it, so the test does, before it ends (openersEnded): an opener that
// outlives its test writes into the folder the end of that test is removing, or ends badly
// there once its files are gone — a failure the launcher tells the desktop, that is, the
// test after.
const openerWroteAll = `printf 'ended\n' >> "$FAKE_OPENER_ENDED"`

// launchPlace builds the place a test of the launcher runs in: a PATH that holds a picker
// and an opener of the test's own, a throwaway runtime directory and data root, and a
// project folder to open.
func launchPlace(t *testing.T) (root, proj string) {
	t.Helper()
	// These existing assertions describe the French launcher.
	t.Setenv("SEPIA_LANGUAGE", "fr")
	root = t.TempDir()
	bin := filepath.Join(root, "bin")
	if err := os.MkdirAll(bin, 0o700); err != nil {
		t.Fatal(err)
	}
	fakeProgram(t, bin, "zenity", `printf '%s\n' "$FAKE_FOLDER"`)
	fakeProgram(t, bin, "xdg-open", `printf '%s\n' "$@" >> "$FAKE_OPENER"
if [ -n "$FAKE_OPENER_FDS" ]; then /bin/ls -l /proc/self/fd > "$FAKE_OPENER_FDS"; fi
`+openerWroteAll+"\n")
	t.Setenv("PATH", bin)
	t.Setenv("XDG_RUNTIME_DIR", filepath.Join(root, "run"))
	t.Setenv("XDG_DATA_HOME", filepath.Join(root, "data"))
	proj = filepath.Join(root, "proj")
	if err := os.MkdirAll(proj, 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("FAKE_FOLDER", proj)
	t.Setenv("FAKE_OPENER", filepath.Join(root, "opened"))
	t.Setenv("FAKE_OPENER_FDS", filepath.Join(root, "opener-fds"))
	t.Setenv("FAKE_OPENER_ENDED", filepath.Join(root, "opener-ended"))
	return root, proj
}

// withFakeServer replaces the command the launcher starts with one of the test's own: a
// script that notes that it started, prints an address, and stays until it is ended, under
// the command line the real interface has — node on gui/server.ts of a store — so that quit
// can see it. bash, since it needs `exec -a`; the file tail follows exists in the test.
func withFakeServer(t *testing.T, root string) {
	t.Helper()
	withServerScript(t, root, "printf '%s\\n' \"$FAKE_ADDRESS\"\n")
}

// withSilentServer is a server of the test's own that notes that it started and prints
// nothing: what a start that answers no address is judged against.
func withSilentServer(t *testing.T, root string) {
	t.Helper()
	withServerScript(t, root, "")
}

// withServerScript puts the script of a fake server on the command the launcher starts. The
// script notes that it started before it prints anything: the launcher opens an address as
// soon as it is printed, and a test that saw the address opened finds the line of FAKE_STARTED
// written, whether it then counts the servers started or ends this one.
func withServerScript(t *testing.T, root, before string) {
	t.Helper()
	path := filepath.Join(root, "pkg", "gui", "server.ts")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("// the file tail follows\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	script := filepath.Join(root, "fake-server.sh")
	// What the launcher hands the server on its input is kept, read apart: it holds neither
	// the outputs nor the lock.
	body := "if [ -n \"$FAKE_STDIN\" ]; then /bin/cat <&0 >> \"$FAKE_STDIN\" 2>/dev/null 3>&- & fi\n"
	body += "if [ -n \"$FAKE_STARTED\" ]; then printf '%s\\n' \"${SEPIA_GUI_LOCK_FD-unset}\" > \"$FAKE_STARTED.variable\"; fi\n"
	body += "echo \"$(pwd)\" >> \"$FAKE_STARTED\"\n"
	body += before
	if before != "" && !strings.HasSuffix(body, "\n") {
		body += "\n"
	}
	body += "exec -a node /usr/bin/tail \"" + path + "\" -f\n"
	if err := os.WriteFile(script, []byte("#!/bin/bash\n"+body), 0o755); err != nil {
		t.Fatal(err)
	}
	// The server is this test binary, which takes the user's lock as `self gui` does, then
	// becomes the script (gui_test.go, TestFakeGuiProcess).
	t.Setenv("FAKE_GUI_PROBE", "1")
	t.Setenv("FAKE_GUI_SCRIPT", script)
	t.Setenv("FAKE_STDIN", filepath.Join(root, "stdin"))
	previous := startGuiCommand
	startGuiCommand = func(string) *exec.Cmd { return exec.Command(os.Args[0], "-test.run=^TestFakeGuiProcess$") }
	t.Cleanup(func() { startGuiCommand = previous })
}

// waitFor is how a test waits for a condition, and fails the test when it does not come.
func waitFor(t *testing.T, what string, until func() bool) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); !until(); {
		if time.Now().After(deadline) {
			t.Fatalf("%s does not happen: nothing after 5 s", what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// runsAsTheInterface says whether the pid a lock names runs as the interface: its command line
// is the one quit judges. The fake is the test binary, then the script, then tail under the
// interface's name; while it execs, its command line reads empty. A server still starting is
// not the interface yet.
func runsAsTheInterface(pid int) bool {
	cmdline, err := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", pid))
	return err == nil && looksLikeSepiaServer(strings.Split(string(cmdline), "\x00"))
}

// waitRunsAsTheInterface waits for the server a pid names to be the interface. What reads its
// command line — a test, or quit itself — waits for it: the lock names the pid from the
// server's start, and the program's name comes with its last exec.
func waitRunsAsTheInterface(t *testing.T, pid int) {
	t.Helper()
	waitFor(t, fmt.Sprintf("pid %d to run as the interface", pid), func() bool { return runsAsTheInterface(pid) })
}

// openedAddresses waits for the fake opener to have been called that many times and for as
// many openers to have written all they write, and answers the last address it was handed: a
// test waits for what the launcher opened before it ends, since what it runs apart answers
// after it. An opener started after that call — by a knock on the socket answered "ok" — is
// waited for by openersEnded.
func openedAddresses(t *testing.T, howMany int) string {
	t.Helper()
	var last string
	waitFor(t, fmt.Sprintf("the opener called %d time(s)", howMany), func() bool {
		body, err := os.ReadFile(os.Getenv("FAKE_OPENER"))
		if err != nil {
			return false
		}
		lines := strings.Split(strings.TrimSpace(string(body)), "\n")
		if len(lines) < howMany {
			return false
		}
		last = lines[len(lines)-1]
		return true
	})
	openersEnded(t, howMany)
	return last
}

// openersEnded waits for that many openers to have written all they write into the folder of
// the test (openerWroteAll). A test ends only once every opener the launcher started for it
// did: nothing else waits for an opener.
func openersEnded(t *testing.T, howMany int) {
	t.Helper()
	waitFor(t, fmt.Sprintf("%d opener(s) to have written all they write", howMany), func() bool {
		body, err := os.ReadFile(os.Getenv("FAKE_OPENER_ENDED"))
		return err == nil && strings.Count(string(body), "\n") >= howMany
	})
}

// readLock reads the pid and the folder a lock names.
func readLock(t *testing.T, dir string) (int, string) {
	t.Helper()
	body, err := os.ReadFile(filepath.Join(dir, instance.LockName))
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimRight(string(body), "\n"), "\n")
	pid, err := strconv.Atoi(strings.TrimSpace(lines[0]))
	if err != nil {
		t.Fatalf("the lock does not name a pid: %q", body)
	}
	where := ""
	if len(lines) > 1 {
		where = strings.TrimSpace(lines[1])
	}
	return pid, where
}

// instanceFolder is the instance folder a test expects: the user's, named by the digest of the
// real path of the agent directory the server takes from that folder.
func instanceFolder(t *testing.T, apps, proj string) string {
	t.Helper()
	sum := sha256.Sum256([]byte(agentOf(t, proj)))
	return filepath.Join(apps, instance.GuiFolderPrefix+hex.EncodeToString(sum[:]))
}

// agentOf is the real path of the agent directory a server started in a folder takes.
func agentOf(t *testing.T, proj string) string {
	t.Helper()
	data, err := instance.DataRoot()
	if err != nil {
		t.Fatal(err)
	}
	agent, err := instance.RealAgent(data, os.Environ(), proj)
	if err != nil {
		t.Fatal(err)
	}
	return agent
}

// captureOutput runs what prints, and answers what it said on both outputs.
func captureOutput(t *testing.T, run func()) (string, string) {
	t.Helper()
	plainOut, plainErr := os.Stdout, os.Stderr
	readOut, writeOut, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	readErr, writeErr, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stdout, os.Stderr = writeOut, writeErr
	outDone := make(chan string, 1)
	go func() {
		body, _ := io.ReadAll(readOut)
		outDone <- string(body)
	}()
	errDone := make(chan string, 1)
	go func() {
		body, _ := io.ReadAll(readErr)
		errDone <- string(body)
	}()
	run()
	writeOut.Close()
	writeErr.Close()
	os.Stdout, os.Stderr = plainOut, plainErr
	return <-outDone, <-errDone
}

// launcherWords runs the carrier's main on `self` and these words, and answers what it said
// and the status it ended with.
func launcherWords(t *testing.T, words ...string) (string, int) {
	t.Helper()
	root := t.TempDir()
	command := exec.Command(os.Args[0], append([]string{"-test.run=^TestGuiMainProcess$", "--", "self"}, words...)...)
	command.Env = []string{"GUI_MAIN_PROBE=1", "SEPIA_LANGUAGE=fr", "PATH=/usr/bin:/bin", "HOME=" + root, "TMPDIR=" + root, "LANG=C.UTF-8", "PI_OFFLINE=1", "XDG_DATA_HOME=" + root, "XDG_RUNTIME_DIR=" + filepath.Join(root, "run")}
	var said strings.Builder
	command.Stdout = &said
	command.Stderr = &said
	err := command.Run()
	code := 0
	if err != nil {
		code = command.ProcessState.ExitCode()
	}
	return said.String(), code
}

// launchWithin runs a launch that must answer: one that starts a second server and supervises
// it would never return, and the test says so instead of waiting for the end of the run.
func launchWithin(t *testing.T, limit time.Duration) int {
	t.Helper()
	done := make(chan int, 1)
	go func() { done <- launch() }()
	select {
	case code := <-done:
		return code
	case <-time.After(limit):
		t.Fatalf("the launch did not answer within %s: it supervises a server of its own", limit)
		return -1
	}
}

// TestLaunchStartsAndOpens: a first shortcut for a folder starts a server, opens the address
// it printed, keeps the journal private and the lock named, and remembers the folder.
func TestLaunchStartsAndOpens(t *testing.T) {
	root, proj := launchPlace(t)
	address := "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01"
	t.Setenv("FAKE_ADDRESS", address)
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)

	// The journal of a run before is emptied: what it held is not this run's.
	apps := filepath.Join(root, "run", "sepia")
	if err := os.MkdirAll(instanceFolder(t, apps, proj), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(instanceFolder(t, apps, proj), instance.JournalName), []byte(strings.Repeat("LIGNE-D-AVANT\n", 50)), 0o600); err != nil {
		t.Fatal(err)
	}
	done := make(chan int, 1)
	go func() { done <- launch() }()
	if opened := openedAddresses(t, 1); opened != address {
		t.Fatalf("the address opened is %q, where the server printed %q", opened, address)
	}

	entries, err := os.ReadDir(apps)
	if err != nil || len(entries) != 1 {
		t.Fatalf("one instance folder is expected under %s: %v %v", apps, entries, err)
	}
	dir := filepath.Join(apps, entries[0].Name())
	if dir != instanceFolder(t, apps, proj) {
		t.Fatalf("the instance folder is %s, where the digest of %s names %s", dir, proj, instanceFolder(t, apps, proj))
	}
	if permOf(t, apps) != 0o700 || permOf(t, dir) != 0o700 {
		t.Fatalf("the instance folders are not private: %04o %04o", permOf(t, apps), permOf(t, dir))
	}
	if got := permOf(t, filepath.Join(dir, instance.ReopenName)); got != 0o600 {
		t.Fatalf("the socket a second shortcut knocks at is not private: %04o", got)
	}
	journal := filepath.Join(dir, instance.JournalName)
	if permOf(t, journal) != 0o600 {
		t.Fatalf("the journal %s is not private: %04o", journal, permOf(t, journal))
	}
	// The code of an address is the key that answers the dialogs of the interface: the journal
	// is readable by whatever the folder's project runs, and holds no code. The shape stays,
	// so that the journal says what the server printed.
	if body, err := os.ReadFile(journal); err != nil {
		t.Fatal(err)
	} else if strings.Contains(string(body), address) {
		t.Fatalf("the journal holds the address whole: %q", body)
	} else if strings.Contains(string(body), "LIGNE-D-AVANT") {
		t.Fatalf("the journal holds what a run before wrote: %q", body)
	} else if !strings.Contains(string(body), instance.Redacted(address)) {
		t.Fatalf("the journal does not hold the shape of the address, code cut: %q", body)
	}
	pid, where := readLock(t, dir)
	if where != agentOf(t, proj) {
		t.Fatalf("the lock names %q, where the agent directory is %q", where, agentOf(t, proj))
	}
	if !alive(pid) {
		t.Fatalf("the lock names pid %d, which does not run", pid)
	}
	waitRunsAsTheInterface(t, pid)
	if body, err := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", pid)); err != nil || !looksLikeSepiaServer(strings.Split(string(body), "\x00")) {
		t.Fatalf("the lock names %d, whose command line is not the interface's: %v", pid, err)
	}
	if link, err := os.Readlink(fmt.Sprintf("/proc/%d/fd/3", pid)); err != nil || !strings.HasSuffix(link, instance.LockName) {
		t.Fatalf("the lock is not handed to the server: %q, %v", link, err)
	}
	// What the launcher runs afterwards holds no lock: the close-on-exec flag of its own
	// descriptor is left as it is, and xdg-open, and whatever it execs, inherits nothing.
	var fds []byte
	waitFor(t, "the opener saying its descriptors", func() bool {
		fds, _ = os.ReadFile(filepath.Join(root, "opener-fds"))
		return strings.Contains(string(fds), " -> ")
	})
	if strings.Contains(string(fds), instance.LockName) {
		t.Fatalf("what opens the address holds the lock: %q", fds)
	}
	if last := readLastProject(filepath.Join(root, "data", "sepia")); last != proj {
		t.Fatalf("the last project is %q, where %q was opened", last, proj)
	}
	started, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
	if err != nil || len(strings.Split(strings.TrimSpace(string(started)), "\n")) != 1 {
		t.Fatalf("the fake server was not started once: %q, %v", started, err)
	}

	syscall.Kill(pid, syscall.SIGTERM)
	if code := <-done; code != 1 {
		t.Fatalf("launch answered %d, where the server was ended by a signal", code)
	}
}

// TestLaunchReopensTheLastAddress: a second shortcut for a folder whose server lives asks the
// launcher that supervises, and that launcher opens the last address it holds — not the first,
// which the page used — and no second server is started.
func TestLaunchReopensTheLastAddress(t *testing.T) {
	root, _ := launchPlace(t)
	first := "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01"
	fresh := "http://127.0.0.1:41112/#Zy98Xw76Vu54Ts32Rq10Po98Nm76Lk54Ji32Hg10FEDCBA"
	t.Setenv("FAKE_ADDRESS", first)
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	done := make(chan int, 1)
	go func() { done <- launch() }()
	waitFor(t, "the server started", func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		return err == nil
	})
	openedAddresses(t, 1)

	// Before the page used it, a second shortcut opens the first address: the launcher holds it
	// from the moment it was printed.
	if code := launchWithin(t, 15*time.Second); code != 0 {
		t.Fatalf("a second launch answered %d, where the server of the folder lives", code)
	}
	if opened := openedAddresses(t, 2); opened != first {
		t.Fatalf("the second launch opened %q, where the address held is %q", opened, first)
	}

	// The page used the first address, and the server printed a fresh one, as it does at every
	// trade of a code: the line goes through the pipe the launcher reads. A line after it says
	// so: the journal receives an address before the launcher holds it, and that line only
	// once the address is held.
	apps := filepath.Join(root, "run", "sepia")
	entries, _ := os.ReadDir(apps)
	journal := filepath.Join(apps, entries[0].Name(), instance.JournalName)
	printed := filepath.Join(root, "pkg", "gui", "server.ts")
	file, err := os.OpenFile(printed, os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	freshPrinted := "FRESH-ADDRESS-PRINTED"
	if _, err := file.WriteString(fresh + "\n" + freshPrinted + "\n"); err != nil {
		t.Fatal(err)
	}
	file.Close()
	waitFor(t, "the fresh address through the pipe", func() bool {
		body, err := os.ReadFile(journal)
		return err == nil && strings.Contains(string(body), instance.Redacted(fresh)) && strings.Contains(string(body), freshPrinted)
	})

	if code := launchWithin(t, 15*time.Second); code != 0 {
		t.Fatalf("a third launch answered %d, where the server of the folder lives", code)
	}
	if opened := openedAddresses(t, 3); opened != fresh {
		t.Fatalf("the second launch opened %q, where the fresh address is %q", opened, fresh)
	}
	started, _ := os.ReadFile(os.Getenv("FAKE_STARTED"))
	if len(strings.Split(strings.TrimSpace(string(started)), "\n")) != 1 {
		t.Fatalf("a second server was started: %q", started)
	}
	pid, _ := readLock(t, filepath.Join(apps, entries[0].Name()))
	syscall.Kill(pid, syscall.SIGTERM)
	<-done
}

// TestLaunchSaysWhereTheLauncherThatHoldsIsGone: a lock held while no launcher answers — one
// killed, its server kept living on the lock it was handed — is a shortcut that says so,
// starts nothing, and gives no address away.
func TestLaunchSaysWhereTheLauncherThatHoldsIsGone(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	apps := filepath.Join(root, "run", "sepia")
	dir := instanceFolder(t, apps, proj)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	// A lock another description of this process holds: the flock of an open file description
	// of its own, as the server a launcher handed it to would hold.
	held, err := os.OpenFile(filepath.Join(dir, instance.LockName), os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer held.Close()
	if err := syscall.Flock(int(held.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		t.Fatal(err)
	}
	// The socket of a launcher killed outright stays, and nothing listens on it.
	if listener := instance.ListenForReopens(dir); listener == nil {
		t.Fatal("no socket of a launcher")
	} else {
		listener.Close()
	}
	t.Cleanup(func() {
		entries, _ := os.ReadDir(apps)
		for _, entry := range entries {
			if body, err := os.ReadFile(filepath.Join(apps, entry.Name(), instance.LockName)); err == nil {
				if pid, err := strconv.Atoi(strings.SplitN(string(body), "\n", 2)[0]); err == nil && pid > 0 {
					_ = syscall.Kill(pid, syscall.SIGTERM)
				}
			}
		}
	})
	code := 0
	said, _ := captureOutput(t, func() { code = launch() })
	if code == 0 {
		t.Fatalf("launch answered 0 where the launcher that holds the address does not answer")
	}
	if strings.Contains(said, "http://") {
		t.Fatalf("the launch said an address where its launcher is gone: %q", said)
	}
	if !strings.Contains(said, "tourne déjà") {
		t.Fatalf("the launch does not say the interface runs: %q", said)
	}
	if _, err := os.Stat(os.Getenv("FAKE_STARTED")); !os.IsNotExist(err) {
		t.Fatalf("a server was started where the lock is held by a launcher that is gone")
	}
}

// TestTheJournalKeepsUpWithTheServer: the launcher reads what the server prints for as long
// as it runs — the journal keeps every line, whatever the addresses the launcher has to hold.
func TestTheJournalKeepsUpWithTheServer(t *testing.T) {
	root, proj := launchPlace(t)
	first := "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01"
	t.Setenv("FAKE_ADDRESS", first)
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	// The fake server prints the first address, then ten more, as a page load is, then a line
	// that is no address at all.
	withServerScript(t, root, `printf '%s\n' "$FAKE_ADDRESS"
for i in 1 2 3 4 5 6 7 8 9 10; do printf 'http://127.0.0.1:4112%d/#Zy98Xw76Vu54Ts32Rq10Po98Nm76Lk54Ji32Hg10%d\n' "$i" "$i"; done
printf 'voila une ligne qui dit tout, et qui n est pas une adresse\n'`)
	done := make(chan int, 1)
	go func() { done <- launch() }()
	if opened := openedAddresses(t, 1); opened != first {
		t.Fatalf("the address opened is %q, where the server printed %q", opened, first)
	}
	apps := filepath.Join(root, "run", "sepia")
	entries, _ := os.ReadDir(apps)
	journal := filepath.Join(apps, entries[0].Name(), instance.JournalName)
	waitFor(t, "the last line of the server in the journal", func() bool {
		body, err := os.ReadFile(journal)
		return err == nil && strings.Contains(string(body), "pas une adresse")
	})
	if pid, _ := readLock(t, filepath.Join(apps, entries[0].Name())); !alive(pid) {
		t.Fatalf("the server was ended where the launcher was only reading")
	}
	pid, _ := readLock(t, instanceFolder(t, apps, proj))
	syscall.Kill(pid, syscall.SIGTERM)
	<-done
}

// TestTheJournalKeepsWhatALineTooLongCannotEnd: a line of the server longer than what a line
// may hold is said cut, and the reading goes on — the address after it is opened, and the
// server is not taken for gone.
func TestTheJournalKeepsWhatALineTooLongCannotEnd(t *testing.T) {
	root, proj := launchPlace(t)
	address := "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01"
	t.Setenv("FAKE_ADDRESS", address)
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withServerScript(t, root, fmt.Sprintf("/usr/bin/head -c %d /dev/zero | /usr/bin/tr '\\0' 'x'\nprintf '\\n'\nprintf '%s\\n'\n", 2<<20, address))
	done := make(chan int, 1)
	go func() { done <- launch() }()
	if opened := openedAddresses(t, 1); opened != address {
		t.Fatalf("the address after a line too long is not opened: %q", opened)
	}
	apps := filepath.Join(root, "run", "sepia")
	entries, _ := os.ReadDir(apps)
	if pid, _ := readLock(t, filepath.Join(apps, entries[0].Name())); !alive(pid) {
		t.Fatalf("the server was ended for a line it printed")
	}
	pid, _ := readLock(t, instanceFolder(t, apps, proj))
	syscall.Kill(pid, syscall.SIGTERM)
	<-done
}

// TestLaunchAnotherFolderGoesToTheRunningInstance: a shortcut for another folder starts no
// server: the launcher that supervises hands the folder, by its real path, to the server on its
// standard input, and opens the page.
func TestLaunchAnotherFolderGoesToTheRunningInstance(t *testing.T) {
	root, proj := launchPlace(t)
	other := filepath.Join(root, "other")
	if err := os.MkdirAll(other, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(other, filepath.Join(root, "other-link")); err != nil {
		t.Fatal(err)
	}
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	done := make(chan int, 1)
	go func() { done <- launch() }()
	waitFor(t, "the first server started", func() bool {
		body, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		return err == nil && len(strings.Split(strings.TrimSpace(string(body)), "\n")) == 1
	})
	openedAddresses(t, 1)
	if variable, _ := os.ReadFile(os.Getenv("FAKE_STARTED") + ".variable"); strings.TrimSpace(string(variable)) != "unset" {
		t.Fatalf("the server sees the variable that named the lock: %q", variable)
	}

	t.Setenv("FAKE_FOLDER", filepath.Join(root, "other-link"))
	code := 0
	said, _ := captureOutput(t, func() { code = launchWithin(t, 15*time.Second) })
	if code != 0 {
		t.Fatalf("a launch for another folder answered %d, where the user's interface lives", code)
	}
	// The folder is handed on, and the server's check alone says whether the page proposes it.
	if !strings.Contains(said, "le dossier choisi est transmis") || strings.Contains(said, "proposé") {
		t.Fatalf("the second shortcut says %q", said)
	}
	openedAddresses(t, 2)
	waitFor(t, "the folder on the server's input", func() bool {
		body, _ := os.ReadFile(os.Getenv("FAKE_STDIN"))
		return string(body) == "dossier\t"+other+"\n"
	})
	started, _ := os.ReadFile(os.Getenv("FAKE_STARTED"))
	if lines := strings.Split(strings.TrimSpace(string(started)), "\n"); len(lines) != 1 || lines[0] != proj {
		t.Fatalf("the servers started are %q, where one is started, in %s", started, proj)
	}
	apps := filepath.Join(root, "run", "sepia")
	if entries, err := os.ReadDir(apps); err != nil || len(entries) != 1 {
		t.Fatalf("one instance folder is expected under %s: %v %v", apps, entries, err)
	}
	pid, _ := readLock(t, instanceFolder(t, apps, proj))
	syscall.Kill(pid, syscall.SIGTERM)
	<-done
}

// TestLaunchTakesAStaleLock: a lock left by a start that died, naming nothing that runs, is
// taken: the folder gets its server.
func TestLaunchTakesAStaleLock(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	apps := filepath.Join(root, "run", "sepia")
	dir := instanceFolder(t, apps, proj)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, instance.LockName), []byte("999999\n/stale\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	done := make(chan int, 1)
	go func() { done <- launch() }()
	waitFor(t, "the server started", func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		return err == nil
	})
	openedAddresses(t, 1)
	pid, where := readLock(t, dir)
	if where != agentOf(t, proj) {
		t.Fatalf("the lock names %q, where the agent directory is %q", where, agentOf(t, proj))
	}
	if pid == 999999 {
		t.Fatalf("the lock still names the dead pid")
	}
	if !alive(pid) {
		t.Fatalf("the lock names pid %d, which does not run", pid)
	}
	syscall.Kill(pid, syscall.SIGTERM)
	<-done
}

// TestLaunchRefusesWhatAnotherUserCouldRead: a runtime folder, an instance folder or a
// journal that another user could read is refused, and nothing is started. Each launch runs
// apart and is waited for a moment: what must be refused is said quickly, and a mutant that
// would start a server is seen by what it started and left behind, which the end of the test
// ends.
func TestLaunchRefusesWhatAnotherUserCouldRead(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	apps := filepath.Join(root, "run", "sepia")
	dir := instanceFolder(t, apps, proj)
	// A server refuses a loose folder by itself too: what the launcher owes is to start none.
	started := func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		_, probed := os.ReadFile(os.Getenv("FAKE_STARTED") + ".probe")
		return err == nil || probed == nil
	}
	opened := func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_OPENER"))
		return err == nil
	}
	refused := func(why string) {
		t.Helper()
		done := make(chan int, 1)
		go func() { done <- launch() }()
		select {
		case code := <-done:
			if code == 0 {
				t.Fatalf("launch answered 0 where %s", why)
			}
		case <-time.After(3 * time.Second):
			t.Fatalf("launch does not answer where %s: it started something", why)
		}
		if started() || opened() {
			t.Fatalf("something was started or opened where %s", why)
		}
	}
	// Whatever a mutant left behind is ended: a server that runs is what the refusal owes not
	// to start.
	t.Cleanup(func() {
		entries, _ := os.ReadDir(apps)
		for _, entry := range entries {
			if body, err := os.ReadFile(filepath.Join(apps, entry.Name(), instance.LockName)); err == nil {
				if pid, err := strconv.Atoi(strings.SplitN(string(body), "\n", 2)[0]); err == nil && pid > 0 {
					_ = syscall.Kill(pid, syscall.SIGTERM)
				}
			}
		}
	})

	// The folder of the instances, readable by the group.
	if err := os.MkdirAll(apps, 0o750); err != nil {
		t.Fatal(err)
	}
	refused(fmt.Sprintf("%s is readable by the group", apps))
	if err := os.Chmod(apps, 0o700); err != nil {
		t.Fatal(err)
	}

	// A journal left readable by others.
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, instance.JournalName), []byte("http://127.0.0.1:1/#x\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	refused(fmt.Sprintf("the journal of %s is readable by others", dir))

	// Made loose between the making of the instance folder and the look at it again. The
	// journal of the phase before is taken away: what the phase observes is the look the hook
	// steps between, not what that journal says of itself.
	if err := os.Remove(filepath.Join(dir, instance.JournalName)); err != nil {
		t.Fatal(err)
	}
	previousHook := instance.BetweenTheLooks
	loosened := false
	instance.BetweenTheLooks = func(made string) {
		if made == dir && !loosened {
			loosened = true
			_ = os.Chmod(dir, 0o755)
		}
	}
	t.Cleanup(func() { instance.BetweenTheLooks = previousHook })
	refused("the instance folder was made loose since it was looked at")
	instance.BetweenTheLooks = previousHook
	// The folder is private again, and with it the journal of the phase before: what the next
	// phase observes is the look the hook stepped between, nothing else.
	_ = os.Chmod(dir, 0o700)
	_ = os.Chmod(filepath.Join(dir, instance.JournalName), 0o600)

	// A link at the place of the folder of instances.
	if err := os.RemoveAll(apps); err != nil {
		t.Fatal(err)
	}
	elsewhere := filepath.Join(root, "elsewhere")
	if err := os.MkdirAll(elsewhere, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(elsewhere, apps); err != nil {
		t.Fatal(err)
	}
	refused(fmt.Sprintf("%s is a link", apps))
}

// TestLaunchWithoutPickerTakesTheLastFolder: without zenity or kdialog the launcher says so
// and takes the last folder chosen, and refuses rather than take the home directory.
func TestLaunchWithoutPickerTakesTheLastFolder(t *testing.T) {
	root, proj := launchPlace(t)
	// No picker on the PATH: the bin of the place holds the opener alone.
	other := filepath.Join(root, "other")
	if err := os.MkdirAll(other, 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	if err := os.Remove(filepath.Join(root, "bin", "zenity")); err != nil {
		t.Fatal(err)
	}

	if code := launch(); code == 0 {
		t.Fatalf("launch answered 0 with no picker and no folder to take")
	}
	if _, err := os.Stat(os.Getenv("FAKE_STARTED")); !os.IsNotExist(err) {
		t.Fatalf("a server was started with no picker and no folder to take")
	}

	data := filepath.Join(root, "data", "sepia")
	if err := os.MkdirAll(data, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(data, lastProject), []byte(proj+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	done := make(chan int, 1)
	go func() { done <- launch() }()
	waitFor(t, "the server started", func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		return err == nil
	})
	openedAddresses(t, 1)
	// The fake server notes where it was started: the last folder, not the home directory.
	started, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
	if err != nil || !strings.HasSuffix(strings.TrimSpace(string(started)), proj) {
		t.Fatalf("the server was started in %q, where the last folder is %q", started, proj)
	}
	pid, _ := readLock(t, instanceFolder(t, filepath.Join(root, "run", "sepia"), proj))
	syscall.Kill(pid, syscall.SIGTERM)
	<-done
}

// TestLaunchRefusesWhatThePickerAnswersWrong: a picker that answers something that is not a
// folder to open is refused before anything is made or started.
func TestLaunchRefusesWhatThePickerAnswersWrong(t *testing.T) {
	root, _ := launchPlace(t)
	t.Setenv("FAKE_FOLDER", filepath.Join(root, "nothing"))
	if code := launch(); code == 0 {
		t.Fatalf("launch answered 0 where the picker answered a folder that is not there")
	}
	if _, err := os.Stat(filepath.Join(root, "run", "sepia")); !os.IsNotExist(err) {
		t.Fatalf("an instance folder was made where the picker answered nothing openable")
	}
}

// TestLaunchTellsAPickerFailureFromACancel: a picker that answers 1 with nothing is a user
// who cancelled, and anything else is a failure of the picker, said, before the next one is
// asked.
func TestLaunchTellsAPickerFailureFromACancel(t *testing.T) {
	root, proj := launchPlace(t)
	bin := filepath.Join(root, "bin")
	// zenity is there and fails, loudly: kdialog is asked next, and answers.
	fakeProgram(t, bin, "zenity", `echo "cannot open display" >&2; exit 3`)
	fakeProgram(t, bin, "kdialog", `printf '%s\n' "$FAKE_FOLDER"`)
	real, cancelled, err := pickFolder(filepath.Join(root, "data", "sepia"))
	if err != nil || cancelled {
		t.Fatalf("the failure of zenity was not told from a cancel: %q, %v, %v", real, cancelled, err)
	}
	if real != proj {
		t.Fatalf("the folder of the next picker is %q, where %q was answered", real, proj)
	}

	// Both fail: the failures are said, and the launch ends in an error that names them.
	fakeProgram(t, bin, "kdialog", `echo "kdialog: broken" >&2; exit 2`)
	real, cancelled, err = pickFolder(filepath.Join(root, "data", "sepia"))
	if err == nil || cancelled {
		t.Fatalf("a launcher that failed in every picker is not said: %q, %v, %v", real, cancelled, err)
	}
	if !strings.Contains(err.Error(), "a échoué") || !strings.Contains(err.Error(), "zenity") || !strings.Contains(err.Error(), "kdialog") {
		t.Fatalf("the error does not say which pickers failed: %v", err)
	}

	// A cancel is what it was: 1, and nothing said.
	fakeProgram(t, bin, "zenity", `exit 1`)
	if _, cancelled, err := pickFolder(filepath.Join(root, "data", "sepia")); err != nil || !cancelled {
		t.Fatalf("the cancel of the user is not known as one: %v, %v", cancelled, err)
	}
	fakeProgram(t, bin, "zenity", `echo "Gtk-Message: 14:00:28.789: GtkDialog mapped without a transient parent." >&2; exit 1`)
	if _, cancelled, err := pickFolder(filepath.Join(root, "data", "sepia")); err != nil || !cancelled {
		t.Fatalf("a cancel with a Gtk-Message is not known as one: %v, %v", cancelled, err)
	}

	// zenity without a display answers 1 with nothing on its output too, and says why on its
	// error output: a failure, and the next picker is asked.
	fakeProgram(t, bin, "zenity", `echo "(zenity:1696034): Gtk-WARNING **: 14:00:28.789: cannot open display: " >&2; exit 1`)
	fakeProgram(t, bin, "kdialog", `printf '%s\n' "$FAKE_FOLDER"`)
	if real, cancelled, err := pickFolder(filepath.Join(root, "data", "sepia")); err != nil || cancelled || real != proj {
		t.Fatalf("zenity without a display was taken for a cancel: %q, %v, %v", real, cancelled, err)
	}
}

// TestLaunchRefusesALastProjectThatIsALink: a link at the place of the last-project file is
// not written through, and not read through — what a project of a session may have planted
// does not choose the folder the next shortcut opens, and nothing of the user's is truncated.
func TestLaunchRefusesALastProjectThatIsALink(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	apps := filepath.Join(root, "run", "sepia")
	t.Cleanup(func() {
		entries, _ := os.ReadDir(apps)
		for _, entry := range entries {
			if body, err := os.ReadFile(filepath.Join(apps, entry.Name(), instance.LockName)); err == nil {
				if pid, err := strconv.Atoi(strings.SplitN(string(body), "\n", 2)[0]); err == nil && pid > 0 {
					_ = syscall.Kill(pid, syscall.SIGTERM)
				}
			}
		}
	})
	data := filepath.Join(root, "data", "sepia")
	if err := os.MkdirAll(data, 0o700); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "precious")
	if err := os.WriteFile(target, []byte("ce qui est dedans reste\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, filepath.Join(data, lastProject)); err != nil {
		t.Fatal(err)
	}

	// Written: a link at the place of the file is not written through.
	done := make(chan int, 1)
	go func() { done <- launch() }()
	openedAddresses(t, 1)
	if body, err := os.ReadFile(target); err != nil || string(body) != "ce qui est dedans reste\n" {
		t.Fatalf("the target of the link was written through: %q, %v", body, err)
	}
	pid, _ := readLock(t, instanceFolder(t, apps, proj))
	syscall.Kill(pid, syscall.SIGTERM)
	<-done

	// The link is left as it is; it is taken away here, so that what the phase after observes
	// is the look its hook steps between, and not what this phase planted.
	if err := os.Remove(filepath.Join(data, lastProject)); err != nil {
		t.Fatal(err)
	}

	// Written, again, where a link is put in the place of the file between the look and the
	// write: the write itself does not follow it.
	previousHook := beforeTheLastProjectIsWritten
	swapped := false
	beforeTheLastProjectIsWritten = func(file string) {
		if !swapped {
			swapped = true
			_ = os.Remove(file)
			_ = os.Symlink(target, file)
		}
	}
	t.Cleanup(func() { beforeTheLastProjectIsWritten = previousHook })
	done = make(chan int, 1)
	go func() { done <- launch() }()
	openedAddresses(t, 2)
	if body, err := os.ReadFile(target); err != nil || string(body) != "ce qui est dedans reste\n" {
		t.Fatalf("the target of the link put in the place of the file was written through: %q, %v", body, err)
	}
	pid, _ = readLock(t, instanceFolder(t, apps, proj))
	syscall.Kill(pid, syscall.SIGTERM)
	<-done

	// Read: without a picker, a link at the place of the file is not what the next shortcut
	// opens, and no server is started behind the user's back.
	if err := os.Remove(filepath.Join(root, "bin", "zenity")); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, []byte(proj+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	done = make(chan int, 1)
	go func() { done <- launch() }()
	select {
	case code := <-done:
		if code == 0 {
			t.Fatalf("launch answered 0 where the last project is a link and no picker is there")
		}
	case <-time.After(3 * time.Second):
		t.Fatalf("launch does not answer where the last project is a link and no picker is there: it started a server")
	}
	started, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
	if err != nil || len(strings.Split(strings.TrimSpace(string(started)), "\n")) != 2 {
		t.Fatalf("a server was started on what a link said: %q, %v", started, err)
	}
}

// TestALastProjectThatIsNoRegularFileIsRefused: a fifo at the place of the last-project file
// is refused, said, and left — not opened, where the write would wait for a reader.
func TestALastProjectThatIsNoRegularFileIsRefused(t *testing.T) {
	root, proj := launchPlace(t)
	data := filepath.Join(root, "data", "sepia")
	if err := os.MkdirAll(data, 0o700); err != nil {
		t.Fatal(err)
	}
	// A private mode: what is no regular file is refused for that alone.
	if err := syscall.Mkfifo(filepath.Join(data, lastProject), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(filepath.Join(data, lastProject), 0o600); err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() { keepLastProject(data, proj); close(done) }()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatalf("keepLastProject does not answer where the file is a fifo: it opened it")
	}
	// A fifo a process reads from is opened at once: nothing is written into it all the same.
	// A raw descriptor: an os.File of a fifo would wait in Go's poller for data that never comes.
	holder, err := syscall.Open(filepath.Join(data, lastProject), syscall.O_RDWR|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.Close(holder)
	_, reasons := captureOutput(t, func() { keepLastProject(data, proj) })
	if got, _ := syscall.Read(holder, make([]byte, 64)); got > 0 {
		t.Fatalf("keepLastProject wrote %d bytes into a fifo", got)
	}
	// Refused for what it is, before anything is tried on it.
	if !strings.Contains(reasons, "n'est pas un fichier ordinaire") {
		t.Fatalf("a fifo at the place of the last project is not said: %q", reasons)
	}

}

// TestLaunchRefusesAJournalThatIsALink: a link at the place of the journal is not written
// through, whatever it leads to: nothing is started.
func TestLaunchRefusesAJournalThatIsALink(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	dir := instanceFolder(t, filepath.Join(root, "run", "sepia"), proj)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "precious")
	if err := os.WriteFile(target, []byte("ce qui est dedans reste\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, filepath.Join(dir, instance.JournalName)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if body, err := os.ReadFile(filepath.Join(dir, instance.LockName)); err == nil {
			if pid, err := strconv.Atoi(strings.SplitN(string(body), "\n", 2)[0]); err == nil && pid > 0 {
				_ = syscall.Kill(pid, syscall.SIGTERM)
			}
		}
	})
	done := make(chan int, 1)
	go func() { done <- launch() }()
	select {
	case code := <-done:
		if code == 0 {
			t.Fatalf("launch answered 0 where the journal is a link")
		}
	case <-time.After(3 * time.Second):
		t.Fatalf("launch does not answer where the journal is a link: it started a server")
	}
	if body, err := os.ReadFile(target); err != nil || string(body) != "ce qui est dedans reste\n" {
		t.Fatalf("the target of the link was written through: %q, %v", body, err)
	}
}

// TestQuitSaysWhatItMayNotSignal: a pid that lives and that this user may not signal is said
// to be of another user, and left — it is not said to be over.
func TestQuitSaysWhatItMayNotSignal(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78Stranger")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	done := make(chan int, 1)
	go func() { done <- launch() }()
	waitFor(t, "the server started", func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		return err == nil
	})
	openedAddresses(t, 1)
	apps := filepath.Join(root, "run", "sepia")
	pid, _ := readLock(t, instanceFolder(t, apps, proj))
	waitRunsAsTheInterface(t, pid)

	previousProbe := signalProbe
	previousUid := processUid
	signalProbe = func(int) error { return syscall.EPERM }
	processUid = func(int) (int, bool) { return 0, true }
	code := 0
	said, reasons := captureOutput(t, func() { code = quit() })
	signalProbe = previousProbe
	processUid = previousUid
	if code != 1 {
		t.Fatalf("quit answered %d, where the pid the lock names may not be signalled", code)
	}
	if !alive(pid) {
		t.Fatalf("the server was ended where it is said to be another user's")
	}
	if !strings.Contains(reasons, "n'est pas de cet utilisateur") {
		t.Fatalf("quit does not say the pid it leaves: %q", said+reasons)
	}

	syscall.Kill(pid, syscall.SIGTERM)
	<-done
}

// TestTheLauncherTakesNoArgument: the words of the shortcut and of the action are closed,
// and `self quit` says what it did when there is nothing to quit.
func TestTheLauncherTakesNoArgument(t *testing.T) {
	said, code := launcherWords(t, "launch", "extra")
	if code != 2 || !strings.Contains(said, "usage") {
		t.Fatalf("`self launch extra` answers %d with %q", code, said)
	}
	said, code = launcherWords(t, "quit", "extra")
	if code != 2 || !strings.Contains(said, "usage") {
		t.Fatalf("`self quit extra` answers %d with %q", code, said)
	}
	said, code = launcherWords(t, "quit")
	if code != 0 || !strings.Contains(said, "rien à quitter") {
		t.Fatalf("`self quit` with nothing launched answers %d with %q", code, said)
	}
}

// TestTheLauncherRequiresARuntimeDirectory: a runtime directory that is not an absolute path
// ends the launcher before anything is asked or started.
func TestTheLauncherRequiresARuntimeDirectory(t *testing.T) {
	launchPlace(t)
	t.Setenv("XDG_RUNTIME_DIR", "relative/path")
	if code := launch(); code == 0 {
		t.Fatalf("launch answered 0 where XDG_RUNTIME_DIR is relative")
	}
}

// TestQuitVisitsTheFolderOfTheDataRoot: without a runtime directory the user's interface keeps
// its lock under the data root, and quit ends it there too.
func TestQuitVisitsTheFolderOfTheDataRoot(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("XDG_RUNTIME_DIR", "")
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	done := make(chan int, 1)
	go func() { done <- launch() }()
	openedAddresses(t, 1)
	fallback := filepath.Join(root, "data", "sepia", "run")
	pid, _ := readLock(t, instanceFolder(t, fallback, proj))
	waitRunsAsTheInterface(t, pid)
	if _, err := os.Lstat(filepath.Join(root, "run", "sepia")); !os.IsNotExist(err) {
		t.Fatalf("a runtime folder was made where none is set: %v", err)
	}
	code := 0
	said, _ := captureOutput(t, func() { code = quit() })
	if code != 0 || alive(pid) || !strings.Contains(said, "terminé") {
		t.Fatalf("quit answered %d (%q), and the server under the data root runs: %v", code, said, alive(pid))
	}
	<-done
}

// TestQuitEndsOnlyTheServersOfTheShortcut: the action ends the server the shortcut started,
// leaves what a lock names that is not one of them or is another user's, and answers 1 when
// something live was left.
func TestQuitEndsOnlyTheServersOfTheShortcut(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	done := make(chan int, 1)
	go func() { done <- launch() }()
	waitFor(t, "the server started", func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		return err == nil
	})
	openedAddresses(t, 1)
	apps := filepath.Join(root, "run", "sepia")
	pid, _ := readLock(t, instanceFolder(t, apps, proj))
	waitRunsAsTheInterface(t, pid)

	// A live process that is not the interface, under a lock of the shape the shortcut
	// writes, and a lock that names nothing that runs.
	stranger := exec.Command("/usr/bin/tail", "-f", "/dev/null")
	if err := stranger.Start(); err != nil {
		t.Fatal(err)
	}
	foreign := filepath.Join(apps, strings.Repeat("ab", 32))
	if err := os.MkdirAll(foreign, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(foreign, instance.LockName), []byte(fmt.Sprintf("%d\n/stranger\n", stranger.Process.Pid)), 0o600); err != nil {
		t.Fatal(err)
	}
	strangersLock := holdLock(t, filepath.Join(foreign, instance.LockName))
	ended := exec.Command("/bin/sh", "-c", "exit 0")
	if err := ended.Run(); err != nil {
		t.Fatal(err)
	}
	stale := filepath.Join(apps, strings.Repeat("cd", 32))
	if err := os.MkdirAll(stale, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(stale, instance.LockName), []byte(fmt.Sprintf("%d\n/stale\n", ended.Process.Pid)), 0o600); err != nil {
		t.Fatal(err)
	}

	code := 0
	said, reasons := captureOutput(t, func() { code = quit() })
	if code != 1 {
		t.Fatalf("quit answered %d, where a live stranger is left", code)
	}
	if alive(pid) {
		t.Fatalf("the server of %s still runs after quit", proj)
	}
	if !alive(stranger.Process.Pid) {
		t.Fatalf("the stranger the lock names was ended")
	}
	if !strings.Contains(said, "sepia quitte : "+agentOf(t, proj)) || !strings.Contains(said, "terminé") {
		t.Fatalf("quit said %q", said)
	}
	if !strings.Contains(reasons, "je n'y touche pas") {
		t.Fatalf("quit does not say why it leaves the stranger: %q", reasons)
	}

	if again := quitStatus(t); again != 1 {
		t.Fatalf("a second quit answered %d, where the stranger lives", again)
	}
	if !alive(stranger.Process.Pid) {
		t.Fatalf("the stranger the lock names was ended")
	}
	strangersLock.Close()
	if err := os.RemoveAll(foreign); err != nil {
		t.Fatal(err)
	}
	if again := quitStatus(t); again != 0 {
		t.Fatalf("quit answered %d, where only the ended server is left named", again)
	}

	stranger.Process.Kill()
	stranger.Wait()
	<-done
}

// quitStatus runs quit with its output captured away, and answers its status.
func quitStatus(t *testing.T) int {
	t.Helper()
	code := 0
	captureOutput(t, func() { code = quit() })
	return code
}

// TestLooksLikeSepiaServer: the command line the local interface has when it runs is known,
// and anything else a lock could name is refused.
func TestLooksLikeSepiaServer(t *testing.T) {
	store := filepath.Join("usr", "local", "share", "sepia", "store", strings.Repeat("a", 64))
	running := []string{filepath.Join(store, "node"), filepath.Join(store, "pkg", "gui", "server.ts"), "--launcher", "/usr/bin/sepia", "--package-root", filepath.Join(store, "pkg"), "--port", "0"}
	if !looksLikeSepiaServer(running) {
		t.Fatalf("the command line the interface runs under is not known: %q", running)
	}
	if !looksLikeSepiaServer(append(running, "")) {
		t.Fatalf("a command line that ends with an empty word is still the interface's")
	}
	for _, other := range [][]string{
		{"tail", "-f", "/dev/null"},
		{filepath.Join(store, "node")},
		{filepath.Join(store, "node"), filepath.Join(store, "pkg", "other.ts")},
		{"bash", "-c", "node gui/server.ts"},
		{"/bin/sh"},
		{},
	} {
		if looksLikeSepiaServer(other) {
			t.Fatalf("%q is taken for the interface", other)
		}
	}
}

// TestQuitLeavesWhatIsNotItsUser: the action ends nothing of another owner, and says so.
func TestQuitLeavesWhatIsNotItsUser(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78Stranger")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	done := make(chan int, 1)
	go func() { done <- launch() }()
	waitFor(t, "the server started", func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		return err == nil
	})
	openedAddresses(t, 1)
	apps := filepath.Join(root, "run", "sepia")
	pid, _ := readLock(t, instanceFolder(t, apps, proj))
	waitRunsAsTheInterface(t, pid)

	previous := processUid
	processUid = func(int) (int, bool) { return 0, true }
	code := 0
	said, reasons := captureOutput(t, func() { code = quit() })
	processUid = previous
	if code != 1 {
		t.Fatalf("quit answered %d, where the server is said to be another user's", code)
	}
	if !alive(pid) {
		t.Fatalf("the server was ended where it is said to be another user's")
	}
	if !strings.Contains(reasons, "n'est pas de cet utilisateur") {
		t.Fatalf("quit does not say the owner it read: %q", said+reasons)
	}

	syscall.Kill(pid, syscall.SIGTERM)
	<-done
}

// TestLaunchEndsWhatPrintsNothing: a server that answers no address within the wait given is
// ended, nothing is opened, and the launcher refuses.
func TestLaunchEndsWhatPrintsNothing(t *testing.T) {
	root, _ := launchPlace(t)
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withSilentServer(t, root)
	waited := launchWaits
	launchWaits = 300 * time.Millisecond
	t.Cleanup(func() { launchWaits = waited })

	done := make(chan int, 1)
	go func() { done <- launch() }()
	waitFor(t, "the silent server started", func() bool {
		_, err := os.ReadFile(os.Getenv("FAKE_STARTED"))
		return err == nil
	})
	select {
	case code := <-done:
		if code == 0 {
			t.Fatalf("launch answered 0 where the server printed no address")
		}
	case <-time.After(15 * time.Second):
		t.Fatalf("launch does not end a server that prints nothing")
	}
	if _, err := os.ReadFile(os.Getenv("FAKE_OPENER")); err == nil {
		t.Fatalf("an address was opened where the server printed none")
	}
	if entries, err := os.ReadDir(filepath.Join(root, "run", "sepia")); err == nil {
		for _, entry := range entries {
			if pid, _ := readLock(t, filepath.Join(root, "run", "sepia", entry.Name())); alive(pid) {
				t.Fatalf("the silent server %d still runs", pid)
			}
		}
	}
}

// aCode is a code as secret() of gui/server.ts makes it: 32 bytes in base64url, 43 characters.
const aCode = "Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01Uv2"

// TestTheCodeIsSaidNowhere: neither what the launcher prints, nor the reply to a second
// shortcut, nor the journal holds the code — not even when the opener fails and quotes the
// address in its own words, as xdg-open does. The failure is told in a fixed text, with the
// way out.
func TestTheCodeIsSaidNowhere(t *testing.T) {
	root, proj := launchPlace(t)
	bin := filepath.Join(root, "bin")
	fakeProgram(t, bin, "xdg-open", `printf '%s\n' "$@" >> "$FAKE_OPENER"
echo "xdg-open: no method available for opening '$1'" >&2
echo "opening '$1' failed"
`+openerWroteAll+`
exit 4`)
	address := "http://127.0.0.1:41111/#" + aCode
	t.Setenv("FAKE_ADDRESS", address)
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withServerScript(t, root, "printf '%s\\n' \"$FAKE_ADDRESS\"\nprintf 'sur stderr : %s\\n' \"$FAKE_ADDRESS\" >&2\n")
	apps := filepath.Join(root, "run", "sepia")
	var told []string
	previous := tellTheDesktop
	tellTheDesktop = func(text string) { told = append(told, text) }
	t.Cleanup(func() { tellTheDesktop = previous })
	said, reasons := captureOutput(t, func() {
		done := make(chan int, 1)
		go func() { done <- launch() }()
		openedAddresses(t, 1)
		_ = launchWithin(t, 15*time.Second)
		openedAddresses(t, 2)
		waitFor(t, "both failures told", func() bool { return len(told) >= 2 })
		pid, _ := readLock(t, instanceFolder(t, apps, proj))
		syscall.Kill(pid, syscall.SIGTERM)
		<-done
	})
	journal, err := os.ReadFile(filepath.Join(instanceFolder(t, apps, proj), instance.JournalName))
	if err != nil {
		t.Fatal(err)
	}
	for where, text := range map[string]string{"stdout": said, "stderr": reasons, "the journal": string(journal), "the desktop": strings.Join(told, "\n")} {
		if strings.Contains(text, aCode[:20]) {
			t.Fatalf("%s holds the code: %q", where, text)
		}
	}
	if !strings.Contains(string(journal), "sur stderr") {
		t.Fatalf("what the server wrote on its error output is not in the journal: %q", journal)
	}
	if !strings.Contains(strings.Join(told, "\n"), "statut 4") || !strings.Contains(strings.Join(told, "\n"), "sepia self gui") {
		t.Fatalf("the failure of the opener is not told with its status and the way out: %q", told)
	}
}

// TestABlockingOpenerHoldsNothing: an opener that runs the browser in the foreground holds
// neither the reading of the server's output, nor the address the launcher holds, nor what
// the launcher is told: the journal keeps up, a second shortcut opens the last address, and a
// signal reaches the server while the first opener still runs.
func TestABlockingOpenerHoldsNothing(t *testing.T) {
	root, proj := launchPlace(t)
	bin := filepath.Join(root, "bin")
	// The first opener is the browser that runs in the foreground: past what it writes, it sleeps.
	fakeProgram(t, bin, "xdg-open", `printf '%s\n' "$@" >> "$FAKE_OPENER"
n=$(/usr/bin/wc -l < "$FAKE_OPENER")
`+openerWroteAll+`
if [ "$n" -eq 1 ]; then exec /usr/bin/sleep 20; fi`)
	first := "http://127.0.0.1:41111/#FIRSTb12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St0"
	t.Setenv("FAKE_ADDRESS", first)
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	more := ""
	for i := 0; i < 10; i++ {
		more += fmt.Sprintf("printf '%%s\\n' 'http://127.0.0.1:4112%d/#NEXT%039d'\n", i, i)
	}
	last := fmt.Sprintf("http://127.0.0.1:41129/#NEXT%039d", 9)
	withServerScript(t, root, "printf '%s\\n' \"$FAKE_ADDRESS\"\n/usr/bin/sleep 1\n"+more+"echo MARKER-AFTER-TEN\n")
	done := make(chan int, 1)
	go func() { done <- launch() }()
	openedAddresses(t, 1)
	apps := filepath.Join(root, "run", "sepia")
	dir := instanceFolder(t, apps, proj)
	waitFor(t, "the marker in the journal while the opener runs", func() bool {
		body, err := os.ReadFile(filepath.Join(dir, instance.JournalName))
		return err == nil && strings.Contains(string(body), "MARKER-AFTER-TEN")
	})
	if code := launchWithin(t, 5*time.Second); code != 0 {
		t.Fatalf("a second launch answered %d while the first opener runs", code)
	}
	if opened := openedAddresses(t, 2); opened != last {
		t.Fatalf("the second launch opened %q, where the last address is %q", opened, last)
	}
	// The launcher runs in this process: the signal it is given is the one it forwards.
	syscall.Kill(os.Getpid(), syscall.SIGTERM)
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		pid, _ := readLock(t, dir)
		syscall.Kill(pid, syscall.SIGTERM)
		<-done
		t.Fatalf("a signal is not forwarded while the opener runs")
	}
}

// TestALastProjectThatIsAFifoIsNotWaitedOn: a fifo at the place of the last-project file is
// not read: the launcher does not wait on it for a writer.
func TestALastProjectThatIsAFifoIsNotWaitedOn(t *testing.T) {
	root, _ := launchPlace(t)
	data := filepath.Join(root, "data", "sepia")
	if err := os.MkdirAll(data, 0o700); err != nil {
		t.Fatal(err)
	}
	fifo := filepath.Join(data, lastProject)
	if err := syscall.Mkfifo(fifo, 0o600); err != nil {
		t.Fatal(err)
	}
	done := make(chan string, 1)
	go func() { done <- readLastProject(data) }()
	select {
	case got := <-done:
		if got != "" {
			t.Fatalf("a fifo was read as the last project: %q", got)
		}
		// A fifo a process holds open with a folder written in it is no last project either.
		holder, err := os.OpenFile(fifo, os.O_RDWR, 0)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := holder.WriteString(root + "\n"); err != nil {
			t.Fatal(err)
		}
		fed := make(chan string, 1)
		go func() { fed <- readLastProject(data) }()
		select {
		case got := <-fed:
			holder.Close()
			if got != "" {
				t.Fatalf("what a fifo was fed was read as the last project: %q", got)
			}
		case <-time.After(2 * time.Second):
			// Closing the fifo's last writer ends what waits on it.
			holder.Close()
			<-fed
			t.Fatalf("readLastProject reads a fifo a process holds, and waits on it")
		}
	case <-time.After(2 * time.Second):
		if writer, err := os.OpenFile(fifo, os.O_WRONLY, 0); err == nil {
			writer.Close()
		}
		<-done
		t.Fatalf("readLastProject waits on a fifo")
	}
}

// TestALastProjectInALooseFolderIsNotRead: a data folder another user could write is no place
// the next shortcut takes its folder from.
func TestALastProjectInALooseFolderIsNotRead(t *testing.T) {
	root, proj := launchPlace(t)
	data := filepath.Join(root, "data", "sepia")
	if err := os.MkdirAll(data, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(data, lastProject), []byte(proj+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := readLastProject(data); got != proj {
		t.Fatalf("the last project of a private folder is not read: %q", got)
	}
	if err := os.Chmod(data, 0o777); err != nil {
		t.Fatal(err)
	}
	var got string
	captureOutput(t, func() { got = readLastProject(data) })
	if got != "" {
		t.Fatalf("the last project of a folder others may write was read: %q", got)
	}
}

// TestTheLastProjectIsKeptBehindADataRootThatIsALink: a data root moved to another disk and
// linked back, as the carrier follows it for its stores: the last project is written and read
// behind the link; what the link leads to is judged, a folder open to others, or no folder,
// refused.
func TestTheLastProjectIsKeptBehindADataRootThatIsALink(t *testing.T) {
	root, proj := launchPlace(t)
	moved := filepath.Join(root, "disque", "sepia")
	if err := os.MkdirAll(moved, 0o700); err != nil {
		t.Fatal(err)
	}
	data := filepath.Join(root, "lien-sepia")
	if err := os.Symlink(moved, data); err != nil {
		t.Fatal(err)
	}
	_, reasons := captureOutput(t, func() { keepLastProject(data, proj) })
	if body, err := os.ReadFile(filepath.Join(moved, lastProject)); err != nil || string(body) != proj+"\n" {
		t.Fatalf("the last project is not kept behind the link: %q, %v, said %q", body, err, reasons)
	}
	if got := readLastProject(data); got != proj {
		t.Fatalf("the last project is not read behind the link: %q", got)
	}
	if err := os.Chmod(moved, 0o755); err != nil {
		t.Fatal(err)
	}
	var got string
	_, reasons = captureOutput(t, func() { got = readLastProject(data) })
	if got != "" || !strings.Contains(reasons, "accessible au-delà de son propriétaire") {
		t.Fatalf("a data root that leads to a folder open to others is read: %q, said %q", got, reasons)
	}
	file := filepath.Join(root, "un-fichier")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(data); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(file, data); err != nil {
		t.Fatal(err)
	}
	_, reasons = captureOutput(t, func() { keepLastProject(data, proj) })
	if !strings.Contains(reasons, "n'est pas un dossier") {
		t.Fatalf("a data root that leads to a file is taken: %q", reasons)
	}
}

// TestTheLastProjectIsKeptPrivateAndWhole: a last-project file left loose is made private
// again through its descriptor, and what it held before is gone.
func TestTheLastProjectIsKeptPrivateAndWhole(t *testing.T) {
	root, proj := launchPlace(t)
	data := filepath.Join(root, "data", "sepia")
	if err := os.MkdirAll(data, 0o700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(data, lastProject)
	if err := os.WriteFile(file, []byte(strings.Repeat("ancien contenu bien plus long que le dossier\n", 20)), 0o600); err != nil {
		t.Fatal(err)
	}
	keepLastProject(data, proj)
	if got := permOf(t, file); got != 0o600 {
		t.Fatalf("the last project is left with mode %04o", got)
	}
	if body, err := os.ReadFile(file); err != nil || string(body) != proj+"\n" {
		t.Fatalf("the last project holds %q, %v", body, err)
	}

	// A file open to others at its place is refused and left as it is, its mode included: the
	// launcher does not make another's file its own.
	if err := os.Chmod(file, 0o644); err != nil {
		t.Fatal(err)
	}
	_, reasons := captureOutput(t, func() { keepLastProject(data, "/ailleurs") })
	if got := permOf(t, file); got != 0o644 {
		t.Fatalf("the mode of a file open to others at the place of the last project was changed: %04o", got)
	}
	if body, err := os.ReadFile(file); err != nil || string(body) != proj+"\n" {
		t.Fatalf("a file open to others at the place of the last project was written: %q, %v", body, err)
	}
	if !strings.Contains(reasons, "accessible au-delà de son propriétaire") {
		t.Fatalf("the refusal is not said: %q", reasons)
	}
}

// TestNoFileOfTwoNamesIsWritten: a second name (a hard link) at the place of the lock, of the
// journal or of the last-project file makes another file the one written — a key of ~/.ssh, a
// .bashrc —: the launcher, `self gui` and keepLastProject refuse it, say it, and write nothing.
func TestNoFileOfTwoNamesIsWritten(t *testing.T) {
	const kept = "ce qui est dedans reste\n"
	planted := func(t *testing.T, root, at string) string {
		t.Helper()
		target := filepath.Join(root, "precious")
		if err := os.WriteFile(target, []byte(kept), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Link(target, at); err != nil {
			t.Fatal(err)
		}
		return target
	}
	untouched := func(t *testing.T, target string) {
		t.Helper()
		if body, err := os.ReadFile(target); err != nil || string(body) != kept {
			t.Fatalf("the file of the other name was written: %q, %v", body, err)
		}
		if got := permOf(t, target); got != 0o600 {
			t.Fatalf("the mode of the file of the other name was changed: %04o", got)
		}
	}
	refused := func(t *testing.T, what string) {
		t.Helper()
		done := make(chan int, 1)
		go func() { done <- launch() }()
		select {
		case code := <-done:
			if code == 0 {
				t.Fatalf("launch answered 0 where the %s has two names", what)
			}
		case <-time.After(3 * time.Second):
			t.Fatalf("launch does not answer where the %s has two names: it started a server", what)
		}
		if started, err := os.ReadFile(os.Getenv("FAKE_STARTED")); err == nil {
			t.Fatalf("a server was started where the %s has two names: %q", what, started)
		}
	}
	for _, name := range []string{instance.LockName, instance.JournalName} {
		t.Run(name, func(t *testing.T) {
			root, proj := launchPlace(t)
			t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
			t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
			withFakeServer(t, root)
			dir := instanceFolder(t, filepath.Join(root, "run", "sepia"), proj)
			if err := os.MkdirAll(dir, 0o700); err != nil {
				t.Fatal(err)
			}
			target := planted(t, root, filepath.Join(dir, name))
			refused(t, name)
			untouched(t, target)
		})
	}
	t.Run("self gui", func(t *testing.T) {
		root, proj := launchPlace(t)
		dir := instanceFolder(t, filepath.Join(root, "run", "sepia"), proj)
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		target := planted(t, root, filepath.Join(dir, instance.LockName))
		t.Chdir(proj)
		data, err := instance.DataRoot()
		if err != nil {
			t.Fatal(err)
		}
		if gui, err := holdGui(data); err == nil || !strings.Contains(err.Error(), "lien dur") {
			if gui != nil {
				gui.release()
			}
			t.Fatalf("self gui took a lock of two names: %v", err)
		}
		untouched(t, target)
	})
	t.Run(lastProject, func(t *testing.T) {
		root, proj := launchPlace(t)
		data := filepath.Join(root, "data", "sepia")
		if err := os.MkdirAll(data, 0o700); err != nil {
			t.Fatal(err)
		}
		target := planted(t, root, filepath.Join(data, lastProject))
		_, reasons := captureOutput(t, func() { keepLastProject(data, proj) })
		untouched(t, target)
		if !strings.Contains(reasons, "lien dur") {
			t.Fatalf("the refusal is not said: %q", reasons)
		}
	})
	// A second name of a file open to others is said as a second name: the advice for a mode
	// (`chmod 600` on this name) would change the other name's file.
	t.Run(lastProject+" open to others", func(t *testing.T) {
		root, proj := launchPlace(t)
		data := filepath.Join(root, "data", "sepia")
		if err := os.MkdirAll(data, 0o700); err != nil {
			t.Fatal(err)
		}
		target := planted(t, root, filepath.Join(data, lastProject))
		if err := os.Chmod(target, 0o644); err != nil {
			t.Fatal(err)
		}
		_, reasons := captureOutput(t, func() { keepLastProject(data, proj) })
		if body, err := os.ReadFile(target); err != nil || string(body) != kept || permOf(t, target) != 0o644 {
			t.Fatalf("the file of the other name was changed: %q, %v, %04o", body, err, permOf(t, target))
		}
		if !strings.Contains(reasons, "porte 2 noms") || strings.Contains(reasons, "chmod") {
			t.Fatalf("a second name of a file open to others is not said as one: %q", reasons)
		}
	})
}

// holdLock holds a lock as a live interface does: until the file answered is closed.
func holdLock(t *testing.T, path string) *os.File {
	t.Helper()
	file, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { file.Close() })
	return file
}

// TestQuitSendsNothingUnderALockNobodyHolds: a lock nobody holds names a server that ended; the
// pid it says may be another process's by now, even one that looks like an interface: quit says
// it over and signals nothing. Held, the same lock is quit.
func TestQuitSendsNothingUnderALockNobodyHolds(t *testing.T) {
	root, _ := launchPlace(t)
	decoy := filepath.Join(root, "decoy")
	if err := os.MkdirAll(filepath.Join(decoy, "gui"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("/bin/sh", filepath.Join(decoy, "node")); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(decoy, "gui", "server.ts"), []byte("trap 'kill $!; exit 0' TERM\n/bin/sleep 30 &\nwait\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	process := exec.Command(filepath.Join(decoy, "node"), filepath.Join(decoy, "gui", "server.ts"))
	if err := process.Start(); err != nil {
		t.Fatal(err)
	}
	// Reaped as it ends: a zombie would still answer the kernel's probe.
	reaped := make(chan struct{})
	go func() { process.Wait(); close(reaped) }()
	t.Cleanup(func() { process.Process.Kill(); <-reaped })
	waitFor(t, "the decoy runs as an interface", func() bool {
		cmdline, err := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", process.Process.Pid))
		return err == nil && looksLikeSepiaServer(strings.Split(string(cmdline), "\x00"))
	})
	dir := filepath.Join(root, "run", "sepia", instance.GuiFolderPrefix+strings.Repeat("ab", 32))
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, instance.LockName), []byte(fmt.Sprintf("%d\n/ancien\n", process.Process.Pid)), 0o600); err != nil {
		t.Fatal(err)
	}
	code := 0
	said, reasons := captureOutput(t, func() { code = quit() })
	if code != 0 || !strings.Contains(said, "déjà terminé") || strings.Contains(said, "sepia quitte") {
		t.Fatalf("quit answered %d with %q %q under a lock nobody holds", code, said, reasons)
	}
	if !alive(process.Process.Pid) {
		t.Fatalf("quit signalled the pid a lock nobody holds names")
	}
	held := holdLock(t, filepath.Join(dir, instance.LockName))
	said, _ = captureOutput(t, func() { code = quit() })
	held.Close()
	if !strings.Contains(said, "sepia quitte") {
		t.Fatalf("quit left the interface a held lock names: %q", said)
	}
}

// TestQuitUnderHidepid: a pid whose command line and owner cannot be read, which the kernel
// says lives (EPERM), is another user's: left, said, and quit answers 1.
func TestQuitUnderHidepid(t *testing.T) {
	root, _ := launchPlace(t)
	dir := filepath.Join(root, "run", "sepia", strings.Repeat("ef", 32))
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, instance.LockName), []byte("999999999\n/ailleurs\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	defer holdLock(t, filepath.Join(dir, instance.LockName)).Close()
	previousProbe, previousUid := signalProbe, processUid
	signalProbe = func(int) error { return syscall.EPERM }
	processUid = func(int) (int, bool) { return 0, false }
	code := 0
	said, reasons := captureOutput(t, func() { code = quit() })
	signalProbe, processUid = previousProbe, previousUid
	if code != 1 || strings.Contains(said, "déjà terminé") || !strings.Contains(reasons, "n'est pas de cet utilisateur") {
		t.Fatalf("quit answered %d with %q %q, where the pid lives and is hidden", code, said, reasons)
	}
}

// TestQuitDoesNotWaitOnAFifoLock: a fifo at the place of a lock is said and left; quit does
// not wait on it for a writer.
func TestQuitDoesNotWaitOnAFifoLock(t *testing.T) {
	root, _ := launchPlace(t)
	dir := filepath.Join(root, "run", "sepia", strings.Repeat("0f", 32))
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	fifo := filepath.Join(dir, instance.LockName)
	if err := syscall.Mkfifo(fifo, 0o600); err != nil {
		t.Fatal(err)
	}
	done := make(chan int, 1)
	go func() { done <- quitStatus(t) }()
	select {
	case code := <-done:
		if code != 1 {
			t.Fatalf("quit answered %d where a lock is a fifo", code)
		}
	case <-time.After(3 * time.Second):
		if writer, err := os.OpenFile(fifo, os.O_WRONLY, 0); err == nil {
			writer.Close()
		}
		<-done
		t.Fatalf("quit waits on a fifo at the place of a lock")
	}
}

// supervised starts a launcher with a fake server for the test, and answers the instance
// folder, what the server got on its input so far, and how to end it.
func supervised(t *testing.T) (root, proj, dir string, input func() string) {
	t.Helper()
	root, proj = launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	done := make(chan int, 1)
	go func() { done <- launch() }()
	openedAddresses(t, 1)
	dir = instanceFolder(t, filepath.Join(root, "run", "sepia"), proj)
	t.Cleanup(func() {
		if pid, _ := readLock(t, dir); pid > 0 {
			syscall.Kill(pid, syscall.SIGTERM)
		}
		<-done
	})
	input = func() string {
		body, _ := os.ReadFile(os.Getenv("FAKE_STDIN"))
		return string(body)
	}
	return root, proj, dir, input
}

// knock writes a request to the socket of a second shortcut, then waits for the answer, and
// answers it with the time it took.
func knock(t *testing.T, dir string, request []byte, closeAfter bool) (string, time.Duration) {
	t.Helper()
	short, done, err := instance.ShortSocketPath(dir)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: short, Net: "unix"})
	done()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	began := time.Now()
	// Written apart: the launcher stops reading a request past its bound, and a write of more
	// ends with the connection.
	go func() {
		_, _ = conn.Write(request)
		if closeAfter {
			conn.CloseWrite()
		}
	}()
	_ = conn.SetReadDeadline(time.Now().Add(15 * time.Second))
	reply, _ := io.ReadAll(conn)
	return strings.TrimSpace(string(reply)), time.Since(began)
}

// TestReopenAnswersOnlyItsUser: a connection the kernel says is another user's is answered
// nothing, and nothing of it reaches the server or the browser.
func TestReopenAnswersOnlyItsUser(t *testing.T) {
	root, _, dir, input := supervised(t)
	other := filepath.Join(root, "other")
	if err := os.MkdirAll(other, 0o700); err != nil {
		t.Fatal(err)
	}
	previous := instance.ConnectingUser
	instance.ConnectingUser = func(*net.UnixConn) (int, bool) { return os.Getuid() + 1, true }
	reply, _ := knock(t, dir, []byte("open\t"+other+"\n"), false)
	instance.ConnectingUser = previous
	if reply != "" || input() != "" {
		t.Fatalf("another user is answered %q, and the server got %q", reply, input())
	}
	if body, _ := os.ReadFile(os.Getenv("FAKE_OPENER")); len(strings.Split(strings.TrimSpace(string(body)), "\n")) != 1 {
		t.Fatalf("another user's knock opened the page: %q", body)
	}
	if reply, _ := knock(t, dir, []byte("open\t"+other+"\n"), false); reply != "ok" {
		t.Fatalf("the user is answered %q", reply)
	}
	waitFor(t, "the folder on the server's input", func() bool { return input() == "dossier\t"+other+"\n" })
	// The opener of that `open` was started apart, after the one openedAddresses waited for.
	openersEnded(t, 2)
}

// TestReopenRefusesAnUnknownRequest: anything but `open\n` and `open\t<absolute folder>\n` is a
// fixed refusal, and nothing reaches the server nor the browser.
func TestReopenRefusesAnUnknownRequest(t *testing.T) {
	root, _, dir, input := supervised(t)
	file := filepath.Join(root, "a-file")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	other := filepath.Join(root, "other")
	if err := os.MkdirAll(other, 0o700); err != nil {
		t.Fatal(err)
	}
	// Folders that stand, of a shape the server's line or its check refuses: no UTF-8, a
	// control character. Each is refused here, as the server would, and not handed on.
	shapes := map[string]string{}
	for _, name := range []string{"\xff\xfe", "tab\there", "esc\x1b[31m", "del\x7f", "c1\u0085", "c1\u009b"} {
		folder := filepath.Join(root, name)
		if err := os.MkdirAll(folder, 0o700); err != nil {
			t.Fatal(err)
		}
		shapes["open\t"+folder+"\n"] = instance.RefusedFolder
	}
	// At the edges of what the server's check takes: kept.
	for _, name := range []string{"nbsp\u00a0ok", "é", "space ok", "\u202e"} {
		folder := filepath.Join(root, name)
		if err := os.MkdirAll(folder, 0o700); err != nil {
			t.Fatal(err)
		}
		want, err := filepath.EvalSymlinks(folder)
		if err != nil {
			t.Fatal(err)
		}
		if real, ok := instance.AskedFolder(folder); !ok || real != want {
			t.Fatalf("%q is refused, where the server takes it", folder)
		}
	}
	for request, answer := range shapes {
		if reply, _ := knock(t, dir, []byte(request), true); reply != answer {
			t.Fatalf("%q is answered %q, where %q is", request, reply, answer)
		}
	}
	for request, answer := range map[string]string{
		"hello\n":                      instance.UnknownRequest,
		"OPEN\n":                       instance.UnknownRequest,
		"open":                         instance.UnknownRequest,
		"open\t\n":                     instance.UnknownRequest,
		"open\n\n":                     instance.UnknownRequest,
		"open\t" + other:               instance.UnknownRequest,
		"open\t" + other + "\nmore\n":  instance.UnknownRequest,
		"open\t" + other + "\x00x\n":   instance.UnknownRequest,
		"open " + other + "\n":         instance.UnknownRequest,
		"open\tproj\n":                 instance.RefusedFolder,
		"open\t.\n":                    instance.RefusedFolder,
		"open\t~/proj\n":               instance.RefusedFolder,
		"open\t" + file + "\n":         instance.RefusedFolder,
		"open\t" + root + "/missing\n": instance.RefusedFolder,
	} {
		if reply, _ := knock(t, dir, []byte(request), true); reply != answer {
			t.Fatalf("%q is answered %q, where %q is", request, reply, answer)
		}
	}
	if got := input(); got != "" {
		t.Fatalf("a refused request reached the server: %q", got)
	}
	if body, _ := os.ReadFile(os.Getenv("FAKE_OPENER")); len(strings.Split(strings.TrimSpace(string(body)), "\n")) != 1 {
		t.Fatalf("a refused request opened the page: %q", body)
	}
	if reply, _ := knock(t, dir, []byte("open\n"), false); reply != "ok" {
		t.Fatalf("`open` is answered %q", reply)
	}
	openedAddresses(t, 2)
	if got := input(); got != "" {
		t.Fatalf("`open` handed the server a folder: %q", got)
	}
}

// TestReopenBoundsWhatItReads: a request longer than a folder's line is refused once it passes
// the bound, without waiting for its end; one that never ends is refused within a second or
// so; a folder whose path takes the whole bound is taken.
func TestReopenBoundsWhatItReads(t *testing.T) {
	root, _, dir, input := supervised(t)
	// A request that goes on past the bound is refused at the bound, well before the second a
	// request is given: what follows it is not read.
	if reply, took := knock(t, dir, []byte("open\t/"+strings.Repeat("a", 1<<20)), false); reply != instance.UnknownRequest || took > 800*time.Millisecond {
		t.Fatalf("a request of a megabyte is answered %q after %s", reply, took)
	}
	if reply, took := knock(t, dir, []byte("open\t/x"), false); reply != instance.UnknownRequest || took > 3*time.Second {
		t.Fatalf("a request that never ends is answered %q after %s", reply, took)
	}
	// A folder of the longest path the kernel takes (PATH_MAX, its NUL included), made in
	// parts of 200, the last of 1 to 201 characters whatever the length of the test's folder.
	longest := instance.MaxFolder - 1
	deep := root
	for len(deep)+203 <= longest {
		deep = filepath.Join(deep, strings.Repeat("d", 200))
	}
	deep = filepath.Join(deep, strings.Repeat("e", longest-len(deep)-1))
	if err := os.MkdirAll(deep, 0o700); err != nil {
		t.Fatal(truncate(err.Error(), 200))
	}
	if len(deep) != longest {
		t.Fatalf("the deep folder is %d bytes", len(deep))
	}
	if reply, _ := knock(t, dir, []byte("open\t"+deep+"\n"), false); reply != "ok" {
		t.Fatalf("a folder of %d bytes is answered %q", len(deep), reply)
	}
	waitFor(t, "the deep folder on the server's input", func() bool { return input() == "dossier\t"+deep+"\n" })
	// The opener of that `open` was started apart, after the one openedAddresses waited for.
	openersEnded(t, 2)
}

// TestTheFolderIsSaidNowhere: the folder a second shortcut hands the interface reaches the
// server's input alone: not the answer, not the journal, not what either launcher prints, not
// the desktop. The supervising launcher says a folder went, not which.
func TestTheFolderIsSaidNowhere(t *testing.T) {
	t.Setenv("SEPIA_LANGUAGE", "fr")
	var told []string
	previous := tellTheDesktop
	tellTheDesktop = func(text string) { told = append(told, text) }
	t.Cleanup(func() { tellTheDesktop = previous })
	var root, proj, dir string
	var input func() string
	secret := ""
	said, reasons := captureOutput(t, func() {
		root, proj, dir, input = supervised(t)
		secret = filepath.Join(root, "dossier-tres-prive-42")
		if err := os.MkdirAll(secret, 0o700); err != nil {
			t.Fatal(err)
		}
		t.Setenv("FAKE_FOLDER", secret)
		if code := launchWithin(t, 15*time.Second); code != 0 {
			t.Fatalf("the second launch answered %d", code)
		}
		waitFor(t, "the folder on the server's input", func() bool { return input() == "dossier\t"+secret+"\n" })
		// The second shortcut opened the page again: that opener is waited for before the test ends.
		openedAddresses(t, 2)
	})
	_ = proj
	journal, err := os.ReadFile(filepath.Join(dir, instance.JournalName))
	if err != nil {
		t.Fatal(err)
	}
	for where, text := range map[string]string{"stdout": said, "stderr": reasons, "the journal": string(journal), "the desktop": strings.Join(told, "\n")} {
		if strings.Contains(text, "dossier-tres-prive-42") {
			t.Fatalf("%s holds the folder: %q", where, text)
		}
	}
	if !strings.Contains(said, "dossier transmis à l’interface") {
		t.Fatalf("the launcher does not say a folder went to the interface: %q", said)
	}
}

// TestATerminalInstanceIsSaid: an interface started in a terminal holds the user's lock and has
// no launcher to hand a folder to: the shortcut says so — where to add the folder —, starts
// nothing, and answers 1.
func TestATerminalInstanceIsSaid(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	var told []string
	previous := tellTheDesktop
	tellTheDesktop = func(text string) { told = append(told, text) }
	t.Cleanup(func() { tellTheDesktop = previous })
	// The terminal's server: the lock taken as `self gui` takes it, in this process.
	data, err := instance.DataRoot()
	if err != nil {
		t.Fatal(err)
	}
	held, err := holdGui(data)
	if err != nil {
		t.Fatal(err)
	}
	defer held.release()
	if code := launch(); code != 1 {
		t.Fatalf("launch answered %d where a terminal's interface holds the lock", code)
	}
	if want := terminalInstance(proj); len(told) != 1 || told[0] != want || !strings.Contains(want, "lancée dans un terminal : ajoutez "+proj+" depuis sa page") {
		t.Fatalf("the desktop is told %q, where %q is said", told, want)
	}
	if _, err := os.Stat(os.Getenv("FAKE_STARTED")); !os.IsNotExist(err) {
		t.Fatalf("a server was started beside the terminal's")
	}
	if _, err := os.Stat(os.Getenv("FAKE_OPENER")); !os.IsNotExist(err) {
		t.Fatalf("a page was opened for the terminal's interface")
	}
}

// TestACancelledPickerOpensThePage: a picker cancelled while the user's interface runs opens
// its page and hands it no folder; where none runs, it makes nothing.
func TestACancelledPickerOpensThePage(t *testing.T) {
	root, _, _, input := supervised(t)
	fakeProgram(t, filepath.Join(root, "bin"), "zenity", "exit 1")
	if code := launchWithin(t, 15*time.Second); code != 0 {
		t.Fatalf("a cancelled launch answered %d where the interface runs", code)
	}
	openedAddresses(t, 2)
	if got := input(); got != "" {
		t.Fatalf("a cancelled launch handed the server a folder: %q", got)
	}
}

// TestTheLauncherStartsTheServerLaunched: the server the launcher starts is `self gui
// --launched`, the word the carrier passes on to the server so that it reads its input.
func TestTheLauncherStartsTheServerLaunched(t *testing.T) {
	if got := startGuiCommand("/bin/sepia").Args; !sameWords(got, []string{"/bin/sepia", "self", "gui", launchedWord}) {
		t.Fatalf("the launcher starts %q", got)
	}
	if port, err := guiPort(Selection{Mode: "embedded", Own: true, Rest: []string{"gui", launchedWord}}); err != nil || port != "0" {
		t.Fatalf("self gui %s answers %q, %v", launchedWord, port, err)
	}
}

// TestReopenWindowIsRefusedByTheBrowserLauncher: the browser launcher has no window to raise: it
// answers `window` with its fixed text, hands the server no folder, and opens no page — a second
// desktop then knows a browser interface holds the lock.
func TestReopenWindowIsRefusedByTheBrowserLauncher(t *testing.T) {
	root, _, dir, input := supervised(t)
	other := filepath.Join(root, "other")
	if err := os.MkdirAll(other, 0o700); err != nil {
		t.Fatal(err)
	}
	for _, request := range []string{"window\n", "window\t" + other + "\n"} {
		if reply, _ := knock(t, dir, []byte(request), true); reply != instance.NoWindow {
			t.Fatalf("%q is answered %q, where %q is", request, reply, instance.NoWindow)
		}
	}
	if got := input(); got != "" {
		t.Fatalf("`window` handed the browser launcher's server a folder: %q", got)
	}
	if body, _ := os.ReadFile(os.Getenv("FAKE_OPENER")); len(strings.Split(strings.TrimSpace(string(body)), "\n")) != 1 {
		t.Fatalf("`window` opened a page: %q", body)
	}
}

// TestReopenQuitIsRefusedByTheBrowserLauncher: the browser launcher never holds its lock
// without a live server, and `quit` is no word of its: it answers the unknown request's text,
// and the server and its lock live on.
func TestReopenQuitIsRefusedByTheBrowserLauncher(t *testing.T) {
	root, _, dir, input := supervised(t)
	for _, request := range []string{"quit\n", "quit\t" + root + "\n"} {
		if reply, _ := knock(t, dir, []byte(request), true); reply != instance.UnknownRequest {
			t.Fatalf("%q is answered %q, where %q is", request, reply, instance.UnknownRequest)
		}
	}
	pid, _ := readLock(t, dir)
	if !alive(pid) || !lockHeld(t, filepath.Join(dir, instance.LockName)) {
		t.Fatalf("`quit` ended the browser launcher's server or let go of its lock")
	}
	if got := input(); got != "" {
		t.Fatalf("`quit` handed the server a folder: %q", got)
	}
	if reply, _ := knock(t, dir, []byte("open\n"), false); reply != "ok" {
		t.Fatalf("the launcher no longer answers `open` after a `quit`: %q", reply)
	}
	// The opener of that `open` was started apart, after the one openedAddresses waited for.
	openersEnded(t, 2)
}

// TestTheReopenSocketIsThereBeforeTheServer: the launcher makes the socket of reopening before
// it makes the command of the server, which comes before the server starts: a shortcut that
// comes while the server starts finds the launcher that supervises it.
func TestTheReopenSocketIsThereBeforeTheServer(t *testing.T) {
	root, proj := launchPlace(t)
	t.Setenv("FAKE_ADDRESS", "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01")
	t.Setenv("FAKE_STARTED", filepath.Join(root, "started"))
	withFakeServer(t, root)
	dir := instanceFolder(t, filepath.Join(root, "run", "sepia"), proj)
	var there atomic.Bool
	fake := startGuiCommand
	startGuiCommand = func(self string) *exec.Cmd {
		info, err := os.Lstat(filepath.Join(dir, instance.ReopenName))
		there.Store(err == nil && info.Mode()&os.ModeSocket != 0)
		return fake(self)
	}
	done := make(chan int, 1)
	go func() { done <- launch() }()
	openedAddresses(t, 1)
	pid, _ := readLock(t, dir)
	syscall.Kill(pid, syscall.SIGTERM)
	<-done
	if !there.Load() {
		t.Fatalf("the socket of reopening was not there when the server's command was made")
	}
}

// fakeDesktop listens on the socket of an instance folder as a desktop does between two servers:
// it answers `quit` "ok" and counts it; nothing else is asked of it here.
func fakeDesktop(t *testing.T, dir string) *atomic.Int32 {
	t.Helper()
	read, write, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { read.Close(); write.Close() })
	listener := instance.ListenForReopens(dir)
	if listener == nil {
		t.Fatal("the socket of the fake desktop is not made")
	}
	t.Cleanup(func() { listener.Close() })
	quits := &atomic.Int32{}
	go instance.ServeReopens(listener, &instance.Supervisor{Lines: &instance.LauncherLines{Pipe: write}, Quit: func(answer func(string)) {
		quits.Add(1)
		answer("ok")
	}})
	return quits
}

// heldInstance makes an instance folder whose lock says `body`, held by the test.
func heldInstance(t *testing.T, root, name, body string) string {
	t.Helper()
	dir := filepath.Join(root, "run", "sepia", instance.GuiFolderPrefix+strings.Repeat(name, 32))
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, instance.LockName), []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	holdLock(t, filepath.Join(dir, instance.LockName))
	return dir
}

// TestQuitAsksTheSupervisorWhereNoServerLives: a held lock that names no pid, a pid that ended,
// or a pid that is no interface is a supervisor between two servers: quit sends `quit` on the
// folder's socket, and its "ok" is the instance ended.
func TestQuitAsksTheSupervisorWhereNoServerLives(t *testing.T) {
	stranger := exec.Command("/usr/bin/tail", "-f", "/dev/null")
	if err := stranger.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { stranger.Process.Kill(); stranger.Wait() })
	ended := exec.Command("/bin/sh", "-c", "exit 0")
	if err := ended.Run(); err != nil {
		t.Fatal(err)
	}
	for _, held := range []struct{ name, body string }{
		{"starting, no pid written yet", ""},
		{"a lock that says no pid", "rien\n/ailleurs\n"},
		{"a server that ended", fmt.Sprintf("%d\n/fini\n", ended.Process.Pid)},
		{"a pid that is no interface", fmt.Sprintf("%d\n/autre\n", stranger.Process.Pid)},
	} {
		t.Run(held.name, func(t *testing.T) {
			root, _ := launchPlace(t)
			dir := heldInstance(t, root, "ab", held.body)
			quits := fakeDesktop(t, dir)
			code := 0
			said, reasons := captureOutput(t, func() { code = quit() })
			if code != 0 || quits.Load() != 1 || !strings.Contains(said, "son superviseur a quitté") {
				t.Fatalf("quit answered %d with %q %q, and sent %d quit, where a desktop holds the lock between two servers", code, said, reasons, quits.Load())
			}
			if !alive(stranger.Process.Pid) {
				t.Fatalf("the process the lock names was ended")
			}
		})
	}
}

// TestQuitSendsNoQuitWhereAServerLives: a held lock that names a live server of this user's has
// it ended by SIGTERM, its supervisor ending with it: no `quit` is sent, even where one would be
// answered.
func TestQuitSendsNoQuitWhereAServerLives(t *testing.T) {
	root, _ := launchPlace(t)
	server := filepath.Join(root, "pkg", "gui", "server.ts")
	if err := os.MkdirAll(filepath.Dir(server), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(server, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	process := exec.Command("/bin/bash", "-c", "exec -a node /usr/bin/tail \""+server+"\" -f")
	if err := process.Start(); err != nil {
		t.Fatal(err)
	}
	reaped := make(chan struct{})
	go func() { process.Wait(); close(reaped) }()
	t.Cleanup(func() { process.Process.Kill(); <-reaped })
	waitFor(t, "the server runs as an interface", func() bool {
		cmdline, err := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", process.Process.Pid))
		return err == nil && looksLikeSepiaServer(strings.Split(string(cmdline), "\x00"))
	})
	dir := heldInstance(t, root, "cd", fmt.Sprintf("%d\n/vivant\n", process.Process.Pid))
	quits := fakeDesktop(t, dir)
	code := 0
	said, reasons := captureOutput(t, func() { code = quit() })
	if code != 0 || !strings.Contains(said, "sepia quitte") || quits.Load() != 0 {
		t.Fatalf("quit answered %d with %q %q and sent %d quit, where a live server is named", code, said, reasons, quits.Load())
	}
	select {
	case <-reaped:
	case <-time.After(5 * time.Second):
		t.Fatalf("the server the lock names was not ended")
	}
}

// TestQuitKeepsItsAnswersWhereQuitIsRefused: where no supervisor answers `quit` "ok" — no
// socket, or the browser launcher's refusal —, quit says what it said before.
func TestQuitKeepsItsAnswersWhereQuitIsRefused(t *testing.T) {
	ended := exec.Command("/bin/sh", "-c", "exit 0")
	if err := ended.Run(); err != nil {
		t.Fatal(err)
	}
	for _, refusing := range []bool{false, true} {
		t.Run(fmt.Sprintf("socket=%v", refusing), func(t *testing.T) {
			root, _ := launchPlace(t)
			gone := heldInstance(t, root, "ab", fmt.Sprintf("%d\n/fini\n", ended.Process.Pid))
			nameless := heldInstance(t, root, "cd", "rien\n")
			if refusing {
				for _, dir := range []string{gone, nameless} {
					read, write, err := os.Pipe()
					if err != nil {
						t.Fatal(err)
					}
					t.Cleanup(func() { read.Close(); write.Close() })
					listener := instance.ListenForReopens(dir)
					t.Cleanup(func() { listener.Close() })
					go instance.ServeReopens(listener, &instance.Supervisor{Lines: &instance.LauncherLines{Pipe: write}, Open: func(answer func(string)) { answer("ok") }})
				}
			}
			code := 0
			said, reasons := captureOutput(t, func() { code = quit() })
			if code != 1 || !strings.Contains(said, fmt.Sprintf("déjà terminé : /fini (pid %d)", ended.Process.Pid)) || !strings.Contains(reasons, "ne dit pas de pid") || strings.Contains(said, "son superviseur a quitté") {
				t.Fatalf("quit answered %d with %q %q, where no supervisor quits", code, said, reasons)
			}
		})
	}
}
