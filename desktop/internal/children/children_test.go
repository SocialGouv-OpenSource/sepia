package children

// The children are this test binary itself, started as the carrier would be (`self gui
// --desktop`) and told by its environment how to behave as a server (desktop/internal/fakecarrier).

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
	"unicode/utf8"

	"sepia/carrier/instance"
	"sepia/desktop/internal/bridge"
	"sepia/desktop/internal/fakecarrier"
)

func TestMain(m *testing.M) {
	if os.Getenv("FAKE_DESKTOP") == "1" && len(os.Args) == 1 {
		fakeDesktop()
	}
	fakecarrier.Main()
	os.Exit(m.Run())
}

// fakeDesktop is a desktop of the test's own: it starts the server, says its pid, and waits to be
// killed outright.
func fakeDesktop() {
	b := &bench{latest: &instance.CurrentAddress{}, env: os.Environ()}
	b.dir = os.Getenv("FAKE_BENCH")
	b.lock, _ = os.OpenFile(filepath.Join(b.dir, "lock"), os.O_RDWR|os.O_CREATE, 0o600)
	b.input, b.write, _ = os.Pipe()
	b.journal, _ = os.OpenFile(filepath.Join(b.dir, "journal"), os.O_RDWR|os.O_APPEND|os.O_CREATE, 0o600)
	child, err := Start(NewSpawner(), b.options())
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(3)
	}
	fmt.Println(child.Pid)
	select {}
}

// codeInClear is a code of the server as it prints it.
var codeInClear = regexp.MustCompile(`#[A-Za-z0-9_-]{43,}`)

// bench is what a start of the desktop gives the server: a lock, the one input pipe, a journal.
type bench struct {
	dir     string
	lock    *os.File
	input   *os.File
	write   *os.File
	journal *os.File
	latest  *instance.CurrentAddress
	env     []string
}

func newBench(t *testing.T, env ...string) *bench {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	lock, err := os.OpenFile(filepath.Join(dir, "lock"), os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	input, write, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	journal, err := os.OpenFile(filepath.Join(dir, "journal"), os.O_RDWR|os.O_APPEND|os.O_CREATE, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { lock.Close(); input.Close(); write.Close(); journal.Close() })
	base := []string{"FAKE_CARRIER=1", "PATH=" + os.Getenv("PATH"), "HOME=" + dir}
	return &bench{dir: dir, lock: lock, input: input, write: write, journal: journal, latest: &instance.CurrentAddress{}, env: append(base, env...)}
}

func (b *bench) options() Options {
	self, _ := os.Executable()
	return Options{Carrier: self, Dir: b.dir, Environment: b.env, Lock: b.lock, Input: b.input, Journal: b.journal, Latest: b.latest, AddressWaits: 10 * time.Second, TradeWaits: 5 * time.Second, StopWaits: 2 * time.Second}
}

func (b *bench) start(t *testing.T, spawner *Spawner) *Child {
	t.Helper()
	child, err := Start(spawner, b.options())
	if err != nil {
		t.Fatalf("the server does not start: %v\n%s", err, Tail(b.journal))
	}
	t.Cleanup(child.Stop)
	return child
}

func (b *bench) tell(t *testing.T, line string) {
	t.Helper()
	if _, err := b.write.WriteString(line + "\n"); err != nil {
		t.Fatal(err)
	}
}

func waitFor(t *testing.T, within time.Duration, condition func() bool, what string) {
	t.Helper()
	deadline := time.Now().Add(within)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("not within %s: %s", within, what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func journalText(t *testing.T, b *bench) string {
	t.Helper()
	read, err := os.ReadFile(filepath.Join(b.dir, "journal"))
	if err != nil {
		t.Fatal(err)
	}
	return string(read)
}

var spawner = NewSpawner()

func TestTheServerIsHandedTheLockAsDescriptor3AndTheVariableOnce(t *testing.T) {
	b := newBench(t, "SEPIA_GUI_LOCK_FD=7", "OTHER=1", "SEPIA_GUI_LOCK_FD=9")
	envFile := filepath.Join(b.dir, "env")
	b.env = append(b.env, "FAKE_ENV="+envFile, "FAKE_DIR="+b.dir)
	b.start(t, spawner)
	said, err := os.ReadFile(envFile)
	if err != nil {
		t.Fatal(err)
	}
	var variables []string
	for _, line := range strings.Split(string(said), "\n") {
		if strings.HasPrefix(line, instance.GuiLockVariable+"=") {
			variables = append(variables, line)
		}
	}
	if len(variables) != 1 || variables[0] != "SEPIA_GUI_LOCK_FD=3" {
		t.Errorf("the server is handed %v", variables)
	}
	var lock syscall.Stat_t
	syscall.Fstat(int(b.lock.Fd()), &lock)
	if !strings.Contains(string(said), fmt.Sprintf("fd3=%d:%d\n", lock.Dev, lock.Ino)) {
		t.Errorf("descriptor 3 of the server is not the lock: %s", said)
	}
	if !strings.Contains(string(said), "OTHER=1\n") {
		t.Error("the desktop's environment is not handed on")
	}
	if args := Command(b.options()).Args[1:]; strings.Join(args, " ") != "self gui --desktop" {
		t.Errorf("the server is started with %v", args)
	}
}

func TestTheCodeIsTradedAndNoCodeIsInTheJournal(t *testing.T) {
	b := newBench(t)
	child := b.start(t, spawner)
	if !strings.HasPrefix(child.Key(), fakecarrier.FakeKey) || !strings.HasPrefix(child.Origin(), "http://127.0.0.1:") {
		t.Fatalf("origin %q, key %q", child.Origin(), child.Key())
	}
	// The address the server says after the trade is kept as the latest, for the browser.
	waitFor(t, 5*time.Second, func() bool { return strings.Count(journalText(t, b), "http://127.0.0.1:") == 2 }, "the server says a later address")
	later := b.latest.Held()
	code := later[strings.Index(later, "#")+1:]
	body, _ := json.Marshal(map[string]string{"code": code})
	request, _ := http.NewRequest("POST", child.Origin()+"/api/key", bytes.NewReader(body))
	request.Header.Set("Origin", child.Origin())
	request.Header.Set("Content-Type", "application/json")
	answer, err := http.DefaultClient.Do(request)
	if err != nil || answer.StatusCode != 200 {
		t.Fatalf("the second trade: %v %v", answer, err)
	}
	answer.Body.Close()
	waitFor(t, 5*time.Second, func() bool { return b.latest.Held() != later }, "the next address is kept")
	text := journalText(t, b)
	if strings.Count(text, "http://127.0.0.1:") != 3 || codeInClear.MatchString(text) {
		t.Errorf("the journal holds a code in clear, or not the three addresses: %q", text)
	}
}

func TestALateAddressIsWaitedForAndOneSaidTwiceTradedOnce(t *testing.T) {
	for _, mode := range []string{"late", "twice"} {
		b := newBench(t, "FAKE_GUI="+mode)
		if child := b.start(t, spawner); !strings.HasPrefix(child.Key(), fakecarrier.FakeKey) {
			t.Errorf("%s: key %q", mode, child.Key())
		}
	}
}

func TestAServerWithoutAnAddressOrAKeyIsStopped(t *testing.T) {
	for _, mode := range []string{"never", "bad-key"} {
		b := newBench(t, "FAKE_GUI="+mode, "FAKE_NOTE="+filepath.Join(t.TempDir(), "pid"))
		options := b.options()
		options.AddressWaits = time.Second
		_, err := Start(spawner, options)
		if err == nil {
			t.Fatalf("%s: the server is taken", mode)
		}
		pid := pidIn(t, b.env)
		if alive(pid) {
			t.Errorf("%s: the server %d lives on after %v", mode, pid, err)
		}
	}
}

func pidIn(t *testing.T, env []string) int {
	t.Helper()
	for _, pair := range env {
		if file, ok := strings.CutPrefix(pair, "FAKE_NOTE="); ok {
			read, _ := os.ReadFile(file)
			pid, _ := strconv.Atoi(strings.TrimSpace(string(read)))
			return pid
		}
	}
	t.Fatal("no note")
	return 0
}

// alive says whether a process is there and not a zombie.
func alive(pid int) bool {
	stat, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if err != nil {
		return false
	}
	fields := strings.Fields(string(stat[bytes.LastIndexByte(stat, ')')+1:]))
	return len(fields) > 0 && fields[0] != "Z" && fields[0] != "X"
}

func TestAServerThatEndsFirstSaysTheTailOfItsJournal(t *testing.T) {
	b := newBench(t, "FAKE_GUI=exits")
	_, err := Start(spawner, b.options())
	var ended *Ended
	if !errors.As(err, &ended) || ended.Status != 1 || !strings.Contains(ended.Tail, "100 % sûr") {
		t.Fatalf("the end is told as %#v", err)
	}
}

func TestExitedKeepsTheStatusAndClearsTheLatestAddress(t *testing.T) {
	for _, status := range []int{143, 130, 3} {
		b := newBench(t)
		child := b.start(t, spawner)
		waitFor(t, 5*time.Second, func() bool { return b.latest.Held() != "" }, "an address is kept")
		b.tell(t, fmt.Sprintf("exit\t%d", status))
		select {
		case <-child.Exited():
		case <-time.After(5 * time.Second):
			t.Fatal("the server's end is not seen")
		}
		if child.Status() != status || b.latest.Held() != "" {
			t.Errorf("an end with %d is seen as %d, the latest address %q", status, child.Status(), b.latest.Held())
		}
	}
}

func TestOneInputPipeServesEveryChild(t *testing.T) {
	b := newBench(t)
	lines := filepath.Join(b.dir, "lines")
	b.env = append(b.env, "FAKE_LINES="+lines)
	first := b.start(t, spawner)
	b.tell(t, "dossier\t/first")
	waitFor(t, 5*time.Second, func() bool { read, _ := os.ReadFile(lines); return string(read) == "dossier\t/first\n" }, "the first server reads its line")
	b.tell(t, "exit\t3")
	<-first.Exited()
	// A folder handed while no server runs waits in the pipe for the next one.
	b.tell(t, "dossier\t/between")
	second := b.start(t, spawner)
	waitFor(t, 5*time.Second, func() bool {
		read, _ := os.ReadFile(lines)
		return strings.HasSuffix(string(read), "dossier\t/between\n")
	}, "the next server reads the line written while none ran")
	if text := journalText(t, b); strings.Count(text, "http://127.0.0.1:") > 2 || strings.Contains(text, strings.TrimPrefix(first.Origin(), "http://")) {
		t.Errorf("the journal of the second server holds the first's: %q", text)
	}
	_ = second
}

func TestTheGroupOfTheServerIsKilledWhenItEnds(t *testing.T) {
	b := newBench(t)
	grandchildFile := filepath.Join(b.dir, "grandchild")
	b.env = append(b.env, "FAKE_GRANDCHILD="+grandchildFile)
	child := b.start(t, spawner)
	b.tell(t, "orphan")
	<-child.Exited()
	read, _ := os.ReadFile(grandchildFile)
	grandchild, _ := strconv.Atoi(string(read))
	if grandchild == 0 {
		t.Fatal("no grandchild")
	}
	waitFor(t, 2*time.Second, func() bool { return !alive(grandchild) }, fmt.Sprintf("the process %d the server left in its group ends with it", grandchild))
}

// present says whether a pid still names a process, a zombie included: one not reaped yet.
func present(pid int) bool {
	_, err := os.Stat(fmt.Sprintf("/proc/%d", pid))
	return err == nil
}

func TestNoSignalReachesTheServersPidOnceItIsReaped(t *testing.T) {
	b := newBench(t)
	holderFile := filepath.Join(b.dir, "holder")
	b.env = append(b.env, "FAKE_GRANDCHILD="+holderFile)
	var mu sync.Mutex
	var sent []string
	var server int
	signalled = func(pid int, signal syscall.Signal) {
		mu.Lock()
		defer mu.Unlock()
		if pid == server || pid == -server {
			sent = append(sent, fmt.Sprintf("%d %v reaped=%v", pid, signal, !present(server)))
		}
	}
	t.Cleanup(func() { signalled = func(int, syscall.Signal) {} })
	child, err := Start(spawner, b.options())
	if err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	server = child.Pid
	mu.Unlock()
	// The server ends while a process of a session of its own holds its outputs: its end is told
	// once they are drained, a second later, and it is reaped before that.
	b.tell(t, "detach")
	waitFor(t, 5*time.Second, func() bool { return !present(child.Pid) }, "the server is reaped")
	t.Cleanup(func() {
		read, _ := os.ReadFile(holderFile)
		if holder, _ := strconv.Atoi(string(read)); holder > 0 {
			syscall.Kill(holder, syscall.SIGKILL)
		}
	})
	select {
	case <-child.Exited():
		t.Fatal("the end is told before the outputs are drained: the test sees nothing")
	default:
	}
	child.Stop()
	mu.Lock()
	defer mu.Unlock()
	for _, signal := range sent {
		if strings.HasSuffix(signal, "reaped=true") {
			t.Errorf("a signal is sent once the server is reaped: %s (all: %q)", signal, sent)
		}
	}
	if len(sent) != 1 || !strings.HasPrefix(sent[0], fmt.Sprintf("-%d killed", child.Pid)) {
		t.Errorf("the group is not killed once, before the server is reaped: %q", sent)
	}
}

func TestStopKillsAServerThatDoesNotEndWhenTold(t *testing.T) {
	b := newBench(t, "FAKE_GUI=stubborn", "FAKE_NOTE="+filepath.Join(t.TempDir(), "pid"))
	options := b.options()
	options.StopWaits = 300 * time.Millisecond
	child, err := Start(spawner, options)
	if err != nil {
		t.Fatal(err)
	}
	stopped := make(chan struct{})
	go func() { child.Stop(); close(stopped) }()
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("Stop does not return")
	}
	if alive(child.Pid) {
		t.Errorf("the server %d lives on", child.Pid)
	}
}

func TestAServerEndsWithItsDesktop(t *testing.T) {
	bench := t.TempDir()
	self, _ := os.Executable()
	desktop := exec.Command(self)
	desktop.Env = append(os.Environ(), "FAKE_DESKTOP=1", "FAKE_CARRIER=1", "FAKE_BENCH="+bench)
	out, _ := desktop.StdoutPipe()
	if err := desktop.Start(); err != nil {
		t.Fatal(err)
	}
	line, err := bufio.NewReader(out).ReadString('\n')
	server, _ := strconv.Atoi(strings.TrimSpace(line))
	if err != nil || server == 0 {
		desktop.Process.Kill()
		t.Fatalf("the desktop says no server: %q %v", line, err)
	}
	desktop.Process.Kill()
	desktop.Wait()
	waitFor(t, 2*time.Second, func() bool { return !alive(server) }, fmt.Sprintf("the server %d ends with its desktop", server))
}

// TestTheTailReadsItsBoundAlone: lines longer than a fifth of the bound, so that the bound holds
// fewer than five of them.
func TestTheTailReadsItsBoundAlone(t *testing.T) {
	journal, err := os.OpenFile(filepath.Join(t.TempDir(), "journal"), os.O_RDWR|os.O_APPEND|os.O_CREATE, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer journal.Close()
	for at := 0; at < 10; at++ {
		fmt.Fprintf(journal, "line %d %s\n", at, strings.Repeat("x", 19993))
	}
	lines := strings.Split(Tail(journal), "\n")
	if len(lines) != 3 || !strings.HasPrefix(lines[0], "line 7 ") || !strings.HasPrefix(lines[2], "line 9 ") {
		t.Errorf("the tail is %d lines, from %.10q", len(lines), lines[0])
	}
}

func TestTheTailIsBoundedAndReadThroughTheDescriptor(t *testing.T) {
	dir := t.TempDir()
	name := filepath.Join(dir, "journal")
	journal, err := os.OpenFile(name, os.O_RDWR|os.O_APPEND|os.O_CREATE, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer journal.Close()
	// A journal far larger than the bound, made of a hole, then lines past the bound.
	if err := journal.Truncate(8 << 20); err != nil {
		t.Fatal(err)
	}
	for at := 0; at < 40; at++ {
		fmt.Fprintf(journal, "line %d \x1b[2J %s\n", at, strings.Repeat("é", 2000))
	}
	// Another file at the journal's name is not the journal.
	os.Rename(name, name+".moved")
	os.WriteFile(name, []byte("another file\n"), 0o600)
	tail := Tail(journal)
	lines := strings.Split(tail, "\n")
	if len(lines) != TailLines || !strings.HasPrefix(lines[len(lines)-1], "line 39 ") || strings.Contains(tail, "another") {
		t.Fatalf("the tail is %d lines: %.200q", len(lines), tail)
	}
	for _, line := range lines {
		if count := len([]rune(line)); count > TailWidth+len(`\x1b`) || strings.Contains(line, "\x1b") {
			t.Errorf("a line of %d characters, or not spelled out: %.80q", count, line)
		}
	}
	if rows := strings.Count(bridge.DialogText(tail), "\n") + 1; rows > 15 {
		t.Errorf("the tail takes %d rows of a dialog", rows)
	}
	empty, _ := os.CreateTemp(dir, "empty")
	if Tail(empty) != "" {
		t.Error("an empty journal has a tail")
	}
}

// TestTheTailIsBoundedAsADialogShowsIt: the bound of a line of the tail is on what the dialog
// draws. A line is spelled out, then cut between two of its own characters where it passes
// TailWidth characters, whole spellings only: a control character (four characters once spelled
// out) and a format character (six) take no more of a dialog than a letter, and a combining mark,
// an ideograph and an emoji, which show as themselves, are cut as a letter is. A cut line ends in
// `…` and is TailWidth characters at most, so five lines take two rows of MostRun each at most,
// whatever the journal holds.
func TestTheTailIsBoundedAsADialogShowsIt(t *testing.T) {
	for _, kind := range []struct{ name, run string }{
		{"ASCII letters", "x"},
		{"a control character", "\x01"},
		{"a format character", "\u202e"},
		{"a combining mark", "\u0301"},
		{"CJK ideographs", "中"},
		{"emoji", "\U0001F600"},
	} {
		t.Run(kind.name, func(t *testing.T) {
			journal, err := os.OpenFile(filepath.Join(t.TempDir(), "journal"), os.O_RDWR|os.O_APPEND|os.O_CREATE, 0o600)
			if err != nil {
				t.Fatal(err)
			}
			defer journal.Close()
			// One line more than the tail keeps, each past the bound.
			for at := 1; at <= TailLines+1; at++ {
				fmt.Fprintf(journal, "ligne %d du journal : %s\n", at, strings.Repeat(kind.run, TailWidth))
			}
			tail := Tail(journal)
			lines := strings.Split(tail, "\n")
			if len(lines) != TailLines {
				t.Fatalf("the tail is %d lines: %.60q", len(lines), tail)
			}
			// What one of the line's characters is once spelled out, and how many characters that takes.
			spelled := bridge.Printable(kind.run)
			width := utf8.RuneCountInString(spelled)
			for at, line := range lines {
				// The line's head, then as many characters spelled out as fit before the `…` that ends a cut line.
				head := fmt.Sprintf("ligne %d du journal : ", at+2)
				want := head + strings.Repeat(spelled, (TailWidth-1-utf8.RuneCountInString(head))/width) + "…"
				if line != want {
					t.Errorf("line %d is %d characters ending %q: %d ending %q were looked for", at+2, utf8.RuneCountInString(line), end(line), utf8.RuneCountInString(want), end(want))
				}
			}
			if rows := strings.Count(bridge.DialogText(tail), "\n") + 1; rows > TailLines*((TailWidth+bridge.MostRun-1)/bridge.MostRun) {
				t.Errorf("the tail takes %d rows of a dialog", rows)
			}
		})
	}
}

// end is how a line ends, for what is said of one that is not as expected.
func end(line string) string {
	chars := []rune(line)
	if len(chars) > 8 {
		return string(chars[len(chars)-8:])
	}
	return line
}

func TestChildrenAreForkedFromOneThreadThatLivesOn(t *testing.T) {
	var mu sync.Mutex
	var threads []int
	forkedFrom = func(thread int) { mu.Lock(); threads = append(threads, thread); mu.Unlock() }
	defer func() { forkedFrom = func(int) {} }()
	own := NewSpawner()
	for range 2 {
		b := newBench(t)
		b.start(t, own)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(threads) != 2 || threads[0] != threads[1] {
		t.Errorf("the children are forked from threads %v", threads)
	}
	if _, err := os.Stat(fmt.Sprintf("/proc/self/task/%d", threads[0])); err != nil {
		t.Errorf("the thread that forked them is gone: %v", err)
	}
}

var _ = io.EOF
