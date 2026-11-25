package main

import (
	"archive/tar"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestGuiExecProcess(t *testing.T) {
	if os.Getenv("GUI_EXEC_PROBE") != "1" {
		return
	}
	body := "#!/bin/sh\nprintf '%s\\n' \"$0\" \"$@\" \"$PWD\" \"$PI_CODING_AGENT_DIR\" \"$JITI_FS_CACHE\" \"${NODE_OPTIONS-unset}\" \"${BASH_ENV-unset}\" \"$PATH\" \"${SEPIA_GUI_LOCK_FD-unset}\" > \"$OBSERVE\"\nexec /bin/sleep 60\n"
	raw, _ := json.Marshal(map[string]any{"format": 1, "mtime": 946684800, "pieceSize": testPieceSize, "entries": []Entry{{Path: "node", Kind: kindFile, Mode: "0555", Size: int64(len(body)), Pieces: pieces(body)}}})
	m, err := parseManifest(raw)
	if err != nil {
		t.Fatal(err)
	}
	data := os.Getenv("XDG_DATA_HOME")
	words := []string{"gui", "--port", "4321"}
	if os.Getenv("GUI_EXEC_LAUNCHED") == "1" {
		words = []string{"gui", launchedWord}
	}
	gui, err := holdGui(data)
	if err != nil {
		t.Fatal(err)
	}
	store, hold, err := prepare(m, raw, archiveOpener(archiveOf([]member{{name: "node", flag: tar.TypeReg, body: body}})), data, time.Now(), whatStarts(Selection{Mode: "embedded", Own: true, Rest: []string{"gui"}}))
	if err != nil {
		t.Fatal(err)
	}
	err = run(Selection{Mode: "embedded", Own: true, Rest: words}, data, store, m, hold, gui)
	t.Fatal(err)
}

// TestGuiExecAndDirectoryHold: `self gui` becomes the store's node, holding the store and the
// user's lock across the exec — started in a terminal, it takes the lock itself; started by the
// launcher, it takes the one handed as descriptor 3 — and writes its pid and the agent
// directory into the lock, the variable that named the descriptor dropped.
func TestGuiExecAndDirectoryHold(t *testing.T) {
	for _, launched := range []bool{false, true} {
		t.Run(fmt.Sprintf("launched=%v", launched), func(t *testing.T) { guiExecAndHolds(t, launched) })
	}
}

func guiExecAndHolds(t *testing.T, launched bool) {
	root := t.TempDir()
	data := filepath.Join(root, "data with spaces")
	observe := filepath.Join(root, "observed")
	runtime := filepath.Join(root, "rt")
	if err := os.MkdirAll(runtime, 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("XDG_RUNTIME_DIR", runtime)
	command := exec.Command(os.Args[0], "-test.run=^TestGuiExecProcess$")
	command.Args[0] = "/not/the/carrier"
	command.Dir = root
	command.Env = []string{"GUI_EXEC_PROBE=1", "OBSERVE=" + observe, "PATH=/usr/bin:/bin", "HOME=" + root, "TMPDIR=" + root, "LANG=C.UTF-8", "PI_OFFLINE=1", "XDG_DATA_HOME=" + data, "XDG_RUNTIME_DIR=" + runtime, "NODE_OPTIONS=--invalid-probe", "BASH_ENV=$(false)"}
	command.Stderr = os.Stderr
	agent, err := realAgent(data, command.Env, root)
	if err != nil {
		t.Fatal(err)
	}
	dir, err := guiFolder(data, agent, true)
	if err != nil {
		t.Fatal(err)
	}
	lockPath := filepath.Join(dir, lockName)
	if launched {
		handed, err := os.OpenFile(lockPath, os.O_RDWR|os.O_CREATE, 0o600)
		if err != nil {
			t.Fatal(err)
		}
		if err := syscall.Flock(int(handed.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
			t.Fatal(err)
		}
		command.ExtraFiles = []*os.File{handed}
		command.Env = append(command.Env, "GUI_EXEC_LAUNCHED=1", "SEPIA_GUI_LOCK_FD=3")
		// The launcher's description goes on in the server alone once the launcher lets go.
		t.Cleanup(func() { handed.Close() })
	}
	if err := command.Start(); err != nil {
		t.Fatal(err)
	}
	if launched {
		command.ExtraFiles[0].Close()
	}
	t.Cleanup(func() { command.Process.Kill(); command.Wait(); writableAgain(data) })
	deadline := time.Now().Add(10 * time.Second)
	var lines []string
	for {
		if body, err := os.ReadFile(observe); err == nil && len(body) > 0 {
			lines = strings.Split(strings.TrimSpace(string(body)), "\n")
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("GUI exec produces no observation")
		}
		time.Sleep(10 * time.Millisecond)
	}
	store := filepath.Dir(lines[0])
	self, _ := os.Executable()
	self, _ = filepath.EvalSymlinks(self)
	want := []string{storeNode(store), filepath.Join(storePackage(store), "gui/server.ts"), "--launcher", self, "--package-root", storePackage(store), "--port", "4321", root, filepath.Join(data, "agent"), "0", "unset", "unset", storeBin(store) + ":/usr/bin:/bin", "unset"}
	if launched {
		want = []string{storeNode(store), filepath.Join(storePackage(store), "gui/server.ts"), "--launcher", self, "--package-root", storePackage(store), "--port", "0", launchedWord, root, filepath.Join(data, "agent"), "0", "unset", "unset", storeBin(store) + ":/usr/bin:/bin", "unset"}
	}
	if !sameWords(lines, want) {
		t.Fatalf("GUI exec: got %q, want %q", lines, want)
	}
	for {
		exe, _ := os.Readlink(fmt.Sprintf("/proc/%d/exe", command.Process.Pid))
		if filepath.Base(exe) == "sleep" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("GUI exec leaves a supervisor")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if body, err := os.ReadFile(lockPath); err != nil || string(body) != fmt.Sprintf("%d\n%s\n", command.Process.Pid, agent) {
		t.Fatalf("the lock does not name the server and its agent directory: %q, %v", body, err)
	}
	if lockHeld(t, lockPath) != true {
		t.Fatalf("the user's lock is not held across the exec")
	}
	if done, err := gc(data); err != nil || len(done.removed) > 0 || !there(t, store) {
		t.Fatalf("idle GUI loses its store hold: %v %v", done, err)
	}
	command.Process.Kill()
	command.Wait()
	if lockHeld(t, lockPath) {
		t.Fatalf("an ended GUI still holds the user's lock")
	}
	if done, err := gc(data); err != nil || there(t, store) {
		t.Fatalf("ended GUI still holds its store: %v %v", done, err)
	}
}

// lockHeld says whether another description holds a lock file.
func lockHeld(t *testing.T, lockPath string) bool {
	t.Helper()
	file, err := os.OpenFile(lockPath, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	return syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) == syscall.EWOULDBLOCK
}

func TestGuiMainProcess(t *testing.T) {
	if os.Getenv("GUI_MAIN_PROBE") != "1" {
		return
	}
	for i, word := range os.Args {
		if word == "--" {
			os.Args = append([]string{os.Args[0]}, os.Args[i+1:]...)
			main()
			return
		}
	}
}

func TestGuiArgumentsBeforeStartup(t *testing.T) {
	valid := [][]string{{"self", "gui"}, {"--pi=embedded", "self", "gui"}, {"self", "gui", "--port", "0"}, {"self", "gui", "--port", "65535"}, {"self", "gui", "--port", "00080"}}
	invalid := [][]string{{"--pi=system", "self", "gui"}, {"--pi=system-untested", "self", "gui"}, {"self", "gui", "--port"}, {"self", "gui", "--port", "65536"}, {"self", "gui", "--port", "9999999999999999999999999"}, {"self", "gui", "--port", "-1"}, {"self", "gui", "--port", "+1"}, {"self", "gui", "--port", "1.0"}, {"self", "gui", "--port", ""}, {"self", "gui", "--port", " 1"}, {"self", "gui", "--port", "١"}, {"self", "gui", "--port=1"}, {"self", "gui", "--port", "1", "--port", "2"}, {"self", "gui", "extra"}, {"self", "gui", "--"}, {"self", "--", "gui"}}
	for _, group := range []struct {
		lines  [][]string
		status int
	}{{valid, 70}, {invalid, 2}} {
		for _, args := range group.lines {
			t.Run(strings.Join(args, " "), func(t *testing.T) {
				root := t.TempDir()
				command := exec.Command(os.Args[0], append([]string{"-test.run=^TestGuiMainProcess$", "--"}, args...)...)
				command.Env = []string{"GUI_MAIN_PROBE=1", "PATH=/usr/bin:/bin", "HOME=" + root, "TMPDIR=" + root, "LANG=C.UTF-8", "PI_OFFLINE=1", "XDG_DATA_HOME=" + root}
				out, err := command.CombinedOutput()
				if err == nil || command.ProcessState.ExitCode() != group.status {
					t.Fatalf("GUI status: got %v (%s), want %d", err, out, group.status)
				}
				if group.status == 2 && args[1] != "--" && !strings.Contains(string(out), "gui") {
					t.Fatalf("no GUI diagnostic: %s", out)
				}
				// A valid start takes the user's lock first, under the data root without a runtime
				// directory, and stops at the payload before the store is touched.
				reached := filepath.Join(root, "sepia")
				if group.status != 2 {
					reached = storesDir(reached)
				}
				if _, err := os.Stat(reached); !os.IsNotExist(err) {
					t.Fatal("invalid GUI arguments reach data initialization")
				}
			})
		}
	}
}

// mainProbe runs the carrier's main on these words in a folder, with an environment of the
// test's own and the files handed as descriptors from 3, and answers what it said and its status.
func mainProbe(t *testing.T, dir string, env []string, files []*os.File, words ...string) (string, int) {
	t.Helper()
	command := exec.Command(os.Args[0], append([]string{"-test.run=^TestGuiMainProcess$", "--"}, words...)...)
	command.Dir = dir
	command.Env = append([]string{"GUI_MAIN_PROBE=1"}, env...)
	command.ExtraFiles = files
	out, err := command.CombinedOutput()
	code := 0
	if err != nil {
		code = command.ProcessState.ExitCode()
	}
	return string(out), code
}

// guiPlace is a throwaway data root and runtime directory, set for the test process as well,
// with a project folder to start in.
func guiPlace(t *testing.T) (root, proj string, env []string) {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	proj = filepath.Join(root, "proj")
	if err := os.MkdirAll(filepath.Join(root, "rt"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(proj, 0o700); err != nil {
		t.Fatal(err)
	}
	env = []string{"PATH=/usr/bin:/bin", "HOME=" + root, "TMPDIR=" + root, "LANG=C.UTF-8", "PI_OFFLINE=1", "XDG_DATA_HOME=" + root, "XDG_RUNTIME_DIR=" + filepath.Join(root, "rt")}
	t.Setenv("HOME", root)
	t.Setenv("XDG_DATA_HOME", root)
	t.Setenv("XDG_RUNTIME_DIR", filepath.Join(root, "rt"))
	t.Setenv("PI_CODING_AGENT_DIR", "")
	return root, proj, env
}

// userLock is the lock file of the user's interface in a guiPlace.
func userLock(t *testing.T, root string) string {
	t.Helper()
	data := filepath.Join(root, "sepia")
	agent, err := realAgent(data, os.Environ(), root)
	if err != nil {
		t.Fatal(err)
	}
	dir, err := guiFolder(data, agent, true)
	if err != nil {
		t.Fatal(err)
	}
	return filepath.Join(dir, lockName)
}

// TestASecondGuiIsRefusedBeforeTheStore: while an interface holds the user's lock, a second
// `self gui` ends with 1, names the pid that holds it and the folder to add, and touches
// nothing of the store; once the lock is let go, the same start goes on to the payload.
func TestASecondGuiIsRefusedBeforeTheStore(t *testing.T) {
	root, proj, env := guiPlace(t)
	held, err := holdGui(filepath.Join(root, "sepia"))
	if err != nil {
		t.Fatal(err)
	}
	said, code := mainProbe(t, proj, env, nil, "self", "gui")
	if code != 1 {
		t.Fatalf("a second self gui answered %d (%s), where an interface runs", code, said)
	}
	for _, words := range []string{"une interface tourne déjà pour le dossier d'agent " + agentOf(t, proj) + " ", fmt.Sprintf("(pid %d)", os.Getpid()), "une seule par dossier d'agent", "tapez " + proj + ".", "Quitter sepia"} {
		if !strings.Contains(said, words) {
			t.Fatalf("a second self gui does not say %q: %q", words, said)
		}
	}
	if _, err := os.Lstat(storesDir(filepath.Join(root, "sepia"))); !os.IsNotExist(err) {
		t.Fatalf("a refused self gui touched the folder of stores: %v", err)
	}
	held.release()
	if said, code := mainProbe(t, proj, env, nil, "self", "gui"); code != 70 {
		t.Fatalf("self gui answered %d (%s) once the lock was let go, where the binary has no payload", code, said)
	}
}

// TestTheHandedLockIsChecked: a start handed a descriptor takes it as the user's lock only
// when it is descriptor 3, the lock file of the user's folder by its device and inode, and a
// description the lock is taken on; anything else ends the start with 2, store untouched.
func TestTheHandedLockIsChecked(t *testing.T) {
	root, proj, env := guiPlace(t)
	lockPath := userLock(t, root)
	open := func() *os.File {
		file, err := os.OpenFile(lockPath, os.O_RDWR|os.O_CREATE, 0o600)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { file.Close() })
		return file
	}
	other, err := os.Create(filepath.Join(root, "other"))
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	mine := open()
	if err := syscall.Flock(int(mine.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		t.Fatal(err)
	}
	stranger := open()
	for _, refused := range []struct {
		why   string
		value string
		files []*os.File
	}{
		{"another file as descriptor 3", "3", []*os.File{other}},
		{"the lock file through another description", "3", []*os.File{stranger}},
		{"another descriptor named", "4", []*os.File{mine, mine}},
		{"no descriptor 3", "3", nil},
	} {
		said, code := mainProbe(t, proj, append(env, guiLockVariable+"="+refused.value), refused.files, "self", "gui", launchedWord)
		if code != 2 {
			t.Fatalf("%s: self gui answered %d (%s)", refused.why, code, said)
		}
		if _, err := os.Lstat(storesDir(filepath.Join(root, "sepia"))); !os.IsNotExist(err) {
			t.Fatalf("%s: the store was touched", refused.why)
		}
	}
	// The launcher's own description: taken, the pid of the start written, then the payload.
	if said, code := mainProbe(t, proj, append(env, guiLockVariable+"=3"), []*os.File{mine}, "self", "gui", launchedWord); code != 70 {
		t.Fatalf("self gui handed the launcher's lock answered %d (%s)", code, said)
	}
	if body, _ := os.ReadFile(lockPath); !strings.HasSuffix(string(body), "\n"+filepath.Join(root, "sepia", "agent")+"\n") {
		t.Fatalf("the handed lock does not name the agent directory: %q", body)
	}
}

// TestOneWriterOfTheLock: the start that holds the lock writes it whole, from its start, and
// cuts what a longer text left behind.
func TestOneWriterOfTheLock(t *testing.T) {
	root, _, _ := guiPlace(t)
	lockPath := userLock(t, root)
	if err := os.WriteFile(lockPath, []byte("999999\n"+strings.Repeat("/a/longer/path", 40)+"\nmore\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	held, err := holdGui(filepath.Join(root, "sepia"))
	if err != nil {
		t.Fatal(err)
	}
	defer held.release()
	if body, _ := os.ReadFile(lockPath); string(body) != fmt.Sprintf("%d\n%s\n", os.Getpid(), filepath.Join(root, "sepia", "agent")) {
		t.Fatalf("the lock holds %q", body)
	}
}

// TestTheAgentDirectoryIsReadAsTheServerReadsIt: the key of the user's lock is the agent
// directory the server takes — `~`, `~/x`, a file URL, a relative one from the starting
// folder, through links, not there yet — by its real path.
func TestTheAgentDirectoryIsReadAsTheServerReadsIt(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "real", "agents"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(root, "real"), filepath.Join(root, "link")); err != nil {
		t.Fatal(err)
	}
	data := filepath.Join(root, "data")
	for named, want := range map[string]string{
		"":                                     filepath.Join(data, "agent"),
		"~":                                    root,
		"~/link/agents":                        filepath.Join(root, "real", "agents"),
		"file://" + root + "/link/agents/x":    filepath.Join(root, "real", "agents", "x"),
		"link/agents/new/deeper":               filepath.Join(root, "real", "agents", "new", "deeper"),
		filepath.Join(root, "link", "missing"): filepath.Join(root, "real", "missing"),
	} {
		env := []string{"HOME=" + root}
		if named != "" {
			env = append(env, "PI_CODING_AGENT_DIR="+named)
		}
		if got, err := realAgent(data, env, root); err != nil || got != want {
			t.Fatalf("PI_CODING_AGENT_DIR=%q is read as %q (%v), where the server reads %q", named, got, err, want)
		}
	}
}

// TestTheAgentDirectoryIsHeldAgainstTheServer: the agent directory the carrier keys the user's
// lock by is the one the server's own function reads (gui/sessions.ts, `agentDirectoryOf`, run by
// node) from the environment the carrier hands it — HOME unset or empty under `~`, file URLs
// node's parser reads otherwise than Go's —; what one refuses, the other refuses too.
func TestTheAgentDirectoryIsHeldAgainstTheServer(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Fatalf("node is needed to hold the carrier against the server: %v", err)
	}
	sessions, err := filepath.Abs(filepath.Join("..", "gui", "sessions.ts"))
	if err != nil {
		t.Fatal(err)
	}
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	data := filepath.Join(root, "data")
	type reading struct {
		Env   map[string]string `json:"env"`
		Unset []string          `json:"unset"`
		Base  string            `json:"base"`
	}
	named := []string{
		"", "~", "~/", "~/x/y", "~x", "relative/x", "./x", "../x", root + "/abs/x/../y",
		"file://" + root + "/a", "file://" + root + "/a\\b", "file:///a b", "file:///a%20b", "file://localhost/a",
		"file://LOCALHOST/a", "file://host/a", "file:///a%2Fb", "file:///a%2fb", "file:///a/%2e%2e/b", "file:///a/%2E%2E/b",
		"file:///a/../b", "file:///a/./b", "file:///a//b", "file:///a?q#f", "file:///a\tb", "file:///a\nb", "file:///a\rb",
		"file:///a ", "file:///a\x01", "file:///%ff", "file:///%zz", "file:///é", "file:///%C3%A9", "file:///a%00b",
		"file:/a", "file:///", "file://", "file:////a", "file://\\a", "file:///a\\..\\b", "file:///a;b", "file:///a%3Fb",
	}
	homes := []struct {
		set   bool
		value string
	}{{true, root}, {false, ""}, {true, ""}}
	var cases []reading
	var expected []string
	// The carrier reads the environment it runs with: its own HOME is the one each case gives.
	previous, had := os.LookupEnv("HOME")
	t.Cleanup(func() {
		if had {
			os.Setenv("HOME", previous)
		} else {
			os.Unsetenv("HOME")
		}
	})
	for _, each := range named {
		for _, home := range homes {
			env := []string{}
			if home.set {
				env = append(env, "HOME="+home.value)
				os.Setenv("HOME", home.value)
			} else {
				os.Unsetenv("HOME")
			}
			if each != "" {
				env = append(env, "PI_CODING_AGENT_DIR="+each)
			}
			handed, _ := ownAgentDirectory(data, env)
			reading := reading{Env: map[string]string{"PI_CODING_AGENT_DIR": handed}, Base: root}
			if home.set {
				reading.Env["HOME"] = home.value
			} else {
				reading.Unset = append(reading.Unset, "HOME")
			}
			cases = append(cases, reading)
			got, err := agentAsWritten(data, env, root)
			if err != nil {
				got = "refused"
			}
			expected = append(expected, got)
		}
	}
	script := `const { agentDirectoryOf } = await import(process.argv[1]);
let input = ""; for await (const chunk of process.stdin) input += chunk;
const answers = JSON.parse(input).map(({ env, unset, base }) => {
	const environment = { ...process.env, ...env }; for (const name of unset ?? []) delete environment[name];
	try { return agentDirectoryOf(environment, base); } catch { return "refused"; }
});
process.stdout.write(JSON.stringify(answers));`
	command := exec.Command(node, "--input-type=module", "-e", script, "file://"+sessions)
	body, err := json.Marshal(cases)
	if err != nil {
		t.Fatal(err)
	}
	command.Stdin = strings.NewReader(string(body))
	out, err := command.Output()
	if err != nil {
		t.Fatalf("node did not read the cases: %v", err)
	}
	var answers []string
	if err := json.Unmarshal(out, &answers); err != nil || len(answers) != len(cases) {
		t.Fatalf("node answered %q (%v)", out, err)
	}
	for i, answer := range answers {
		if answer != "refused" {
			answer = filepath.Clean(answer)
		}
		if answer != expected[i] {
			t.Errorf("PI_CODING_AGENT_DIR=%q, HOME %v: the carrier reads %q, the server %q", cases[i].Env["PI_CODING_AGENT_DIR"], cases[i].Env["HOME"], expected[i], answer)
		}
	}
}

// TestFakeGuiProcess is the server the launcher's tests start: it takes the user's lock as
// `self gui` does — the launcher's, handed as descriptor 3 —, then becomes the script of the
// test, holding the lock across the exec.
func TestFakeGuiProcess(t *testing.T) {
	if os.Getenv("FAKE_GUI_PROBE") != "1" {
		return
	}
	// That a server was started at all, before anything of it may refuse.
	if started := os.Getenv("FAKE_STARTED"); started != "" {
		if file, err := os.OpenFile(started+".probe", os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0o600); err == nil {
			file.WriteString("started\n")
			file.Close()
		}
	}
	data, err := dataRoot()
	if err != nil {
		t.Fatal(err)
	}
	gui, err := holdGui(data)
	if err != nil {
		var ending *exitError
		if errors.As(err, &ending) {
			fmt.Fprintln(os.Stderr, "sepia: "+ending.message)
			os.Exit(ending.code)
		}
		t.Fatal(err)
	}
	if err := gui.keepAcrossExec(); err != nil {
		t.Fatal(err)
	}
	script := os.Getenv("FAKE_GUI_SCRIPT")
	t.Fatal(syscall.Exec("/bin/bash", []string{"/bin/bash", script}, os.Environ()))
}
