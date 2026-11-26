package main

// The parent-death signal a starter sets survives the carrier's exec into node: the desktop
// starts `sepia self gui` with SIGTERM at its own death, and a server that outlived a killed
// desktop would keep its threads, and their pi, running for nobody.
//
// The carrier's path is run in a process of its own, as main runs it: on the main goroutine
// (TestMain), through holdGui, prepare and run, into a store whose node is a script that execs
// sleep. The lock of the user's interface and the data root lie under the test's own folder.
// Before the exec the probe moves the main goroutine to another thread where the scheduler lets
// it: the carrier's work before its exec (pieces hashed in workers, files read) moves it the same
// way, and the probe makes that move certain instead of likely. Pinned, the goroutine cannot move.

import (
	"archive/tar"
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestMain(m *testing.M) {
	switch {
	case os.Getenv("CARRIER_PDEATH_PROBE") == "1":
		pdeathProbe()
	case os.Getenv("CARRIER_PDEATH_STARTER") != "":
		pdeathStarter()
	}
	os.Exit(m.Run())
}

// pdeathStarter starts the probe as the desktop starts the carrier: from a goroutine locked to
// its thread for good, in a process group of its own, with SIGTERM at its death when asked. It
// prints the probe's pid, then waits to be killed.
func pdeathStarter() {
	pid := make(chan int)
	go func() {
		runtime.LockOSThread()
		probe := exec.Command(os.Args[0], "-test.run=^$")
		probe.Env = append(os.Environ(), "CARRIER_PDEATH_PROBE=1", "CARRIER_PDEATH_STARTER=")
		probe.Stderr = os.Stderr
		probe.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
		if os.Getenv("CARRIER_PDEATH_STARTER") == "signal" {
			probe.SysProcAttr.Pdeathsig = syscall.SIGTERM
		}
		if err := probe.Start(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(3)
		}
		pid <- probe.Process.Pid
		_ = probe.Wait()
		select {}
	}()
	fmt.Println(<-pid)
	select {}
}

// pdeathProbe is the carrier's path into node, on the main goroutine.
func pdeathProbe() {
	body := "#!/bin/sh\nexec /bin/sleep 120\n"
	raw, _ := json.Marshal(map[string]any{"format": 1, "mtime": 946684800, "pieceSize": testPieceSize, "entries": []Entry{{Path: "node", Kind: kindFile, Mode: "0555", Size: int64(len(body)), Pieces: pieces(body)}}})
	m, err := parseManifest(raw)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(3)
	}
	data := os.Getenv("XDG_DATA_HOME")
	chosen := Selection{Mode: "embedded", Own: true, Rest: []string{"gui", "--port", "0"}}
	// As main does it: the lock of the user's interface first, before the store is touched.
	gui, err := holdGui(data)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(3)
	}
	store, hold, err := prepare(m, raw, archiveOpener(archiveOf([]member{{name: "node", flag: tar.TypeReg, body: body}})), data, time.Now(), whatStarts(chosen))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(3)
	}
	wanderOffTheMainThread()
	err = run(chosen, data, store, m, hold, gui)
	fmt.Fprintln(os.Stderr, err)
	os.Exit(3)
}

// wanderOffTheMainThread moves the calling goroutine to another thread where the scheduler may:
// one processor, a goroutine that spins, and a blocking call each time, after which the
// processor is the spinner's and the goroutine resumes on whichever thread takes it next.
func wanderOffTheMainThread() {
	runtime.GOMAXPROCS(1)
	go func() {
		for {
		}
	}()
	for range 200 {
		if syscall.Gettid() != syscall.Getpid() {
			return
		}
		pause := syscall.Timespec{Nsec: 2_000_000}
		_ = syscall.Nanosleep(&pause, nil)
	}
}

// startedProbe starts a starter, and answers the probe's pid once the probe has exec'd into
// sleep, with the starter to kill.
func startedProbe(t *testing.T, signal bool) (probe int, starter *exec.Cmd) {
	t.Helper()
	root := t.TempDir()
	data := filepath.Join(root, "data")
	runtimeDir := filepath.Join(root, "run")
	how := "none"
	if signal {
		how = "signal"
	}
	starter = exec.Command(os.Args[0], "-test.run=^$")
	starter.Env = []string{"CARRIER_PDEATH_STARTER=" + how, "PATH=/usr/bin:/bin", "HOME=" + root, "TMPDIR=" + root, "LANG=C.UTF-8", "PI_OFFLINE=1", "XDG_DATA_HOME=" + data, "XDG_RUNTIME_DIR=" + runtimeDir}
	starter.Stderr = os.Stderr
	out, err := starter.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := starter.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = starter.Process.Kill(); _ = starter.Wait(); writableAgain(data) })
	line, err := bufio.NewReader(out).ReadString('\n')
	if err != nil {
		t.Fatalf("the starter says no pid: %v", err)
	}
	probe, err = strconv.Atoi(strings.TrimSpace(line))
	if err != nil {
		t.Fatalf("the starter says %q", line)
	}
	t.Cleanup(func() { _ = syscall.Kill(probe, syscall.SIGKILL) })
	deadline := time.Now().Add(20 * time.Second)
	for {
		if exe, _ := os.Readlink(fmt.Sprintf("/proc/%d/exe", probe)); filepath.Base(exe) == "sleep" {
			return probe, starter
		}
		if time.Now().After(deadline) {
			t.Fatal("the probe never exec'd into the store's node")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// running says whether a pid runs: a process that ended and waits to be reaped has ended.
func running(pid int) bool {
	stat, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if err != nil {
		return false
	}
	fields := strings.Fields(string(stat[strings.LastIndexByte(string(stat), ')')+1:]))
	return len(fields) > 0 && fields[0] != "Z" && fields[0] != "X"
}

func TestAServerEndsWithTheStarterThatAskedForIt(t *testing.T) {
	probe, starter := startedProbe(t, true)
	if err := starter.Process.Signal(syscall.SIGKILL); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for running(probe) {
		if time.Now().After(deadline) {
			t.Fatal("the store's node outlives the starter that asked for SIGTERM at its death: the carrier's exec dropped the signal")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestAServerOutlivesAStarterThatAskedForNothing(t *testing.T) {
	probe, starter := startedProbe(t, false)
	if err := starter.Process.Signal(syscall.SIGKILL); err != nil {
		t.Fatal(err)
	}
	time.Sleep(time.Second)
	if !running(probe) {
		t.Fatal("the store's node ended with a starter that asked for no signal")
	}
}
