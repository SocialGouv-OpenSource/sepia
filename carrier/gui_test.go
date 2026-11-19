package main

import (
	"archive/tar"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestGuiExecProcess(t *testing.T) {
	if os.Getenv("GUI_EXEC_PROBE") != "1" {
		return
	}
	body := "#!/bin/sh\nprintf '%s\\n' \"$0\" \"$@\" \"$PWD\" \"$PI_CODING_AGENT_DIR\" \"$JITI_FS_CACHE\" \"${NODE_OPTIONS-unset}\" \"${BASH_ENV-unset}\" \"$PATH\" > \"$OBSERVE\"\nexec /bin/sleep 60\n"
	raw, _ := json.Marshal(map[string]any{"format": 1, "mtime": 946684800, "pieceSize": testPieceSize, "entries": []Entry{{Path: "node", Kind: kindFile, Mode: "0555", Size: int64(len(body)), Pieces: pieces(body)}}})
	m, err := parseManifest(raw)
	if err != nil {
		t.Fatal(err)
	}
	data := os.Getenv("XDG_DATA_HOME")
	store, hold, err := prepare(m, raw, archiveOpener(archiveOf([]member{{name: "node", flag: tar.TypeReg, body: body}})), data, time.Now(), whatStarts(Selection{Mode: "embedded", Own: true, Rest: []string{"gui"}}))
	if err != nil {
		t.Fatal(err)
	}
	err = run(Selection{Mode: "embedded", Own: true, Rest: []string{"gui", "--port", "4321"}}, data, store, m, hold)
	t.Fatal(err)
}

func TestGuiExecAndDirectoryHold(t *testing.T) {
	root := t.TempDir()
	data := filepath.Join(root, "data with spaces")
	observe := filepath.Join(root, "observed")
	command := exec.Command(os.Args[0], "-test.run=^TestGuiExecProcess$")
	command.Args[0] = "/not/the/carrier"
	command.Dir = root
	command.Env = []string{"GUI_EXEC_PROBE=1", "OBSERVE=" + observe, "PATH=/usr/bin:/bin", "HOME=" + root, "TMPDIR=" + root, "LANG=C.UTF-8", "PI_OFFLINE=1", "XDG_DATA_HOME=" + data, "NODE_OPTIONS=--invalid-probe", "BASH_ENV=$(false)"}
	command.Stderr = os.Stderr
	if err := command.Start(); err != nil {
		t.Fatal(err)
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
	want := []string{storeNode(store), filepath.Join(storePackage(store), "gui/server.ts"), "--launcher", self, "--package-root", storePackage(store), "--port", "4321", root, filepath.Join(data, "agent"), "0", "unset", "unset", storeBin(store) + ":/usr/bin:/bin"}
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
	if done, err := gc(data); err != nil || len(done.removed) > 0 || !there(t, store) {
		t.Fatalf("idle GUI loses its store hold: %v %v", done, err)
	}
	command.Process.Kill()
	command.Wait()
	if done, err := gc(data); err != nil || there(t, store) {
		t.Fatalf("ended GUI still holds its store: %v %v", done, err)
	}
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
				if _, err := os.Stat(filepath.Join(root, "pi-claw")); !os.IsNotExist(err) {
					t.Fatal("invalid GUI arguments reach data initialization")
				}
			})
		}
	}
}
