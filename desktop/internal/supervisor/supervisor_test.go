package supervisor

// The server is this test binary, started as the carrier would be and told by its environment how
// to behave (desktop/internal/fakecarrier). These tests take a socket's name away: they run in the
// confinement alone, on a copy of the tree.

import (
	"bytes"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"sepia/carrier/instance"
	"sepia/desktop/internal/children"
	"sepia/desktop/internal/fakecarrier"
	"sepia/desktop/internal/proxy"
)

func TestMain(m *testing.M) {
	fakecarrier.Main()
	os.Exit(m.Run())
}

var spawner = children.NewSpawner()

type fakeWindow struct{ raised, reloads atomic.Int32 }

func (w *fakeWindow) Raise()  { w.raised.Add(1) }
func (w *fakeWindow) Reload() { w.reloads.Add(1) }

// fakeDialog is a modal dialog: a question waits for the answer the test gives. It counts the
// questions open at once.
type fakeDialog struct {
	open, most atomic.Int32
	asked      chan string
	answers    chan bool
	messages   chan string
}

func newDialog() *fakeDialog {
	return &fakeDialog{asked: make(chan string, 16), answers: make(chan bool, 16), messages: make(chan string, 16)}
}

func (d *fakeDialog) Question(title, message string) bool {
	now := d.open.Add(1)
	defer d.open.Add(-1)
	for {
		most := d.most.Load()
		if now <= most || d.most.CompareAndSwap(most, now) {
			break
		}
	}
	d.asked <- message
	return <-d.answers
}

func (d *fakeDialog) Message(title, message string) { d.messages <- message }

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}
func (b *syncBuffer) String() string { b.mu.Lock(); defer b.mu.Unlock(); return b.buf.String() }

// world is the user's environment of a test: a home, a runtime directory and a data root of its
// own, and the files the fake server writes.
type world struct {
	t                       *testing.T
	root, home, lines, note string
	env                     []string
	exits                   chan int
	window                  *fakeWindow
	dialog                  *fakeDialog
	log                     *syncBuffer
}

func newWorld(t *testing.T, fake ...string) *world {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	w := &world{t: t, root: root, home: filepath.Join(root, "home"), lines: filepath.Join(root, "lines"), note: filepath.Join(root, "note"), exits: make(chan int, 4), window: &fakeWindow{}, dialog: newDialog(), log: &syncBuffer{}}
	for _, folder := range []string{"home", "run", "data"} {
		os.Mkdir(filepath.Join(root, folder), 0o700)
	}
	t.Setenv("XDG_RUNTIME_DIR", filepath.Join(root, "run"))
	t.Setenv("XDG_DATA_HOME", filepath.Join(root, "data"))
	t.Setenv("HOME", w.home)
	w.env = append(os.Environ(), append([]string{"FAKE_CARRIER=1", "FAKE_LINES=" + w.lines, "FAKE_NOTE=" + w.note}, fake...)...)
	return w
}

func (w *world) supervisor(folders ...string) *Supervisor {
	w.t.Helper()
	self, _ := os.Executable()
	s, err := New(Options{
		Carrier: self, Environment: w.env, Base: w.home, Folders: folders, Proxy: proxy.New("system", "fr", "en"), Spawner: spawner,
		Window: w.window, Dialog: w.dialog, Log: w.log, Exit: func(code int) { w.exits <- code }, Save: func() {},
		AddressWaits: 10 * time.Second, TradeWaits: 5 * time.Second, StopWaits: time.Second, TakeOverWaits: time.Second, CloseWaits: time.Second,
	})
	if err != nil {
		w.t.Fatal(err)
	}
	w.t.Cleanup(s.Shutdown)
	return s
}

// running is a supervisor that holds the lock, its server ready.
func (w *world) running() *Supervisor {
	w.t.Helper()
	s := w.supervisor()
	if window, err := s.Begin(); !window || err != nil {
		w.t.Fatalf("the first desktop opens no window: %v", err)
	}
	go s.Run()
	waitFor(w.t, 10*time.Second, func() bool { return s.options.Proxy.State() == proxy.Ready }, "the server is ready")
	return s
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

func (w *world) exited(within time.Duration) int {
	w.t.Helper()
	select {
	case code := <-w.exits:
		return code
	case <-time.After(within):
		w.t.Fatalf("the desktop does not exit within %s", within)
		return -1
	}
}

func (w *world) question(within time.Duration) string {
	w.t.Helper()
	select {
	case text := <-w.dialog.asked:
		return text
	case <-time.After(within):
		w.t.Fatalf("no question within %s", within)
		return ""
	}
}

func (w *world) noQuestion(within time.Duration) {
	w.t.Helper()
	select {
	case text := <-w.dialog.asked:
		w.t.Fatalf("a question is asked: %q", text)
	case <-time.After(within):
	}
}

// lockIsFree says whether a later start takes the lock.
func lockIsFree(t *testing.T, dir string) bool {
	t.Helper()
	lock, held, err := instance.TakeLock(dir, true)
	if err != nil {
		t.Fatal(err)
	}
	if lock != nil {
		lock.Close()
	}
	return !held
}

func (s *Supervisor) tellServer(t *testing.T, line string) {
	t.Helper()
	if _, err := s.lines.Pipe.WriteString(line + "\n"); err != nil {
		t.Fatal(err)
	}
}

func notePid(w *world) string {
	read, _ := os.ReadFile(w.note)
	return strings.TrimSpace(string(read))
}

func alive(pid string) bool {
	stat, err := os.ReadFile("/proc/" + pid + "/stat")
	if err != nil || pid == "" {
		return false
	}
	fields := strings.Fields(string(stat[bytes.LastIndexByte(stat, ')')+1:]))
	return len(fields) > 0 && fields[0] != "Z" && fields[0] != "X"
}

func TestTheSocketIsBoundBeforeTheServerAndLetGoWithTheLock(t *testing.T) {
	w := newWorld(t)
	s := w.supervisor()
	if window, err := s.Begin(); !window || err != nil {
		t.Fatalf("Begin: %v %v", window, err)
	}
	if info, err := os.Lstat(filepath.Join(s.Dir(), instance.ReopenName)); err != nil || info.Mode()&os.ModeSocket == 0 {
		t.Fatalf("no socket of reopening before the server: %v", err)
	}
	if lockIsFree(t, s.Dir()) {
		t.Fatal("the lock is not held")
	}
	go s.Run()
	waitFor(t, 10*time.Second, func() bool { return s.options.Proxy.State() == proxy.Ready }, "the server is ready")
	pid := notePid(w)
	s.Shutdown()
	if !lockIsFree(t, s.Dir()) || alive(pid) {
		t.Errorf("after the shutdown the lock is held, or the server %s lives", pid)
	}
	if _, err := os.Lstat(filepath.Join(s.Dir(), instance.ReopenName)); err == nil {
		t.Error("the socket's name is left")
	}
}

func TestAnotherUserIsNotAnswered(t *testing.T) {
	w := newWorld(t)
	s := w.running()
	defer func(seen func(*net.UnixConn) (int, bool)) { instance.ConnectingUser = seen }(instance.ConnectingUser)
	instance.ConnectingUser = func(*net.UnixConn) (int, bool) { return os.Getuid() + 1, true }
	if answer := Ask(s.Dir(), "quit\n"); answer != "" {
		t.Errorf("another user's quit is answered %q", answer)
	}
	select {
	case code := <-w.exits:
		t.Errorf("another user's quit ends the desktop with %d", code)
	case <-time.After(300 * time.Millisecond):
	}
}

func TestASecondDesktopHandsItsFolderToTheFirstAndOpensNoWindow(t *testing.T) {
	w := newWorld(t)
	first := w.running()
	project := filepath.Join(w.root, "projet")
	os.Mkdir(project, 0o700)
	second := w.supervisor(project)
	window, err := second.Begin()
	if window || err != nil {
		t.Fatalf("the second desktop opens a window: %v", err)
	}
	waitFor(t, 5*time.Second, func() bool { read, _ := os.ReadFile(w.lines); return string(read) == "dossier\t"+project+"\n" }, "the first server is handed the folder")
	if w.window.raised.Load() == 0 {
		t.Error("the first window is not raised")
	}
	_ = first
}

func TestASecondDesktopNamingWhatIsNoFolderAsksNothingOfTheFirst(t *testing.T) {
	log := filepath.Join(t.TempDir(), "quits")
	w := newWorld(t, "FAKE_QUIT_LOG="+log)
	w.running()
	server := notePid(w)
	project := filepath.Join(w.root, "projet")
	os.Mkdir(project, 0o700)
	self, _ := os.Executable()
	missing := filepath.Join(w.root, "pas-là")
	second := w.supervisor(missing, self, project)
	window, err := second.Begin()
	if window || err != nil {
		t.Fatalf("the second desktop opens a window of its own: %v %v", window, err)
	}
	waitFor(t, 5*time.Second, func() bool { read, _ := os.ReadFile(w.lines); return string(read) == "dossier\t"+project+"\n" }, "the first server is handed the folder alone")
	for _, refused := range []string{missing, self} {
		if !strings.Contains(w.log.String(), refused+" n'est pas un dossier : il n'est pas proposé") {
			t.Errorf("%s is not said refused: %q", refused, w.log.String())
		}
	}
	w.noQuestion(300 * time.Millisecond)
	if quits := quitsRun(log); quits != 0 || !alive(server) {
		t.Errorf("self quit ran %d times, the first server lives: %v", quits, alive(server))
	}
}

func TestADesktopThatDidNotHandAFolderOnIsStillTheDesktopThatHoldsTheLock(t *testing.T) {
	dir := t.TempDir()
	listener := instance.ListenForReopens(dir)
	defer listener.Close()
	_, full, _ := os.Pipe()
	defer full.Close()
	_ = full.SetWriteDeadline(time.Now().Add(time.Second))
	for {
		if _, err := full.Write(make([]byte, 65536)); err != nil {
			break
		}
	}
	raised := make(chan struct{}, 4)
	go instance.ServeReopens(listener, &instance.Supervisor{Lines: &instance.LauncherLines{Pipe: full}, Window: func(answer func(string)) { raised <- struct{}{}; answer("ok") }})
	lock, held, err := instance.TakeLock(dir, true)
	if err != nil || held {
		t.Fatalf("the lock is not taken: %v %v", held, err)
	}
	defer lock.Close()
	log := &syncBuffer{}
	s := &Supervisor{dir: dir, options: Options{Folders: []string{t.TempDir()}, Log: log}}
	if window, err := s.Begin(); window || err != nil {
		t.Fatalf("a desktop whose server's input is full is not handed off to: %v %v", window, err)
	}
	if !strings.Contains(log.String(), "l'interface n'a pas reçu le dossier") {
		t.Errorf("what it answered of the folder is not said: %q", log.String())
	}
	if len(raised) == 0 {
		t.Error("its window is not raised")
	}
}

func TestATakeOverAnsweredNoBringsTheBrowserForwardWhatEverTheCommandLineNames(t *testing.T) {
	w := newWorld(t)
	missing := filepath.Join(w.root, "pas-là")
	s := w.supervisor(missing)
	b := holdAsABrowser(t, s.Dir(), "4242")
	defer b.end(s.Dir())
	if window, err := s.Begin(); !window || err != nil {
		t.Fatalf("a desktop beside a browser opens no window: %v", err)
	}
	go s.Run()
	w.question(5 * time.Second)
	w.dialog.answers <- false
	select {
	case <-b.opened:
	case <-time.After(5 * time.Second):
		t.Error("the browser's page is not brought forward")
	}
	if code := w.exited(5 * time.Second); code != 0 {
		t.Errorf("the desktop exits with %d", code)
	}
	if !strings.Contains(w.log.String(), missing+" n'est pas un dossier") {
		t.Errorf("the path is not said refused: %q", w.log.String())
	}
}

func TestADesktopThatAnswersOnceTheWindowIsThereIsHandedOffToWithoutAQuestion(t *testing.T) {
	w := newWorld(t)
	project := filepath.Join(w.root, "projet")
	os.Mkdir(project, 0o700)
	s := w.supervisor(project)
	// A desktop that took the lock and has not bound its socket yet: nothing answers the first look.
	lock, held, err := instance.TakeLock(s.Dir(), true)
	if err != nil || held {
		t.Fatalf("the lock is not taken: %v %v", held, err)
	}
	defer lock.Close()
	if window, err := s.Begin(); !window || err != nil {
		t.Fatalf("Begin: %v %v", window, err)
	}
	read, write, _ := os.Pipe()
	defer read.Close()
	listener := instance.ListenForReopens(s.Dir())
	defer listener.Close()
	go instance.ServeReopens(listener, &instance.Supervisor{Lines: &instance.LauncherLines{Pipe: write}, Window: func(answer func(string)) { answer("ok") }})
	go s.Run()
	if code := w.exited(5 * time.Second); code != 0 {
		t.Errorf("the desktop exits with %d", code)
	}
	w.noQuestion(100 * time.Millisecond)
	line := make([]byte, 4096)
	n, _ := read.Read(line)
	if string(line[:n]) != "dossier\t"+project+"\n" {
		t.Errorf("the desktop that answers is handed %q", line[:n])
	}
}

func TestQuitOnTheSocketWhileStartingExitsAndFreesTheLock(t *testing.T) {
	w := newWorld(t, "FAKE_GUI=never")
	s := w.supervisor()
	s.Begin()
	go s.Run()
	waitFor(t, 10*time.Second, func() bool { return notePid(w) != "" }, "the server is started")
	pid := notePid(w)
	if answer := Ask(s.Dir(), "quit\n"); answer != "ok" {
		t.Errorf("quit is answered %q", answer)
	}
	if code := w.exited(5 * time.Second); code != 0 {
		t.Errorf("the desktop exits with %d", code)
	}
	if !lockIsFree(t, s.Dir()) || alive(pid) {
		t.Errorf("after quit the lock is held, or the starting server %s lives", pid)
	}
}

func TestQuitWhileARestartQuestionIsOpenDoesNotWaitForItAndItsAnswerIsDropped(t *testing.T) {
	w := newWorld(t)
	s := w.running()
	s.tellServer(t, "exit\t3")
	if text := w.question(5 * time.Second); !strings.Contains(text, "statut 3") || !strings.Contains(text, "La relancer ?") {
		t.Errorf("the restart question is %q", text)
	}
	if answer := Ask(s.Dir(), "quit\n"); answer != "ok" {
		t.Errorf("quit is answered %q", answer)
	}
	if code := w.exited(5 * time.Second); code != 0 {
		t.Errorf("the desktop exits with %d", code)
	}
	if !lockIsFree(t, s.Dir()) {
		t.Error("the lock is held after quit")
	}
	before := notePid(w)
	w.dialog.answers <- true
	time.Sleep(500 * time.Millisecond)
	if s.options.Proxy.State() != proxy.Ended || notePid(w) != before {
		t.Errorf("an answer given once the desktop quits restarts the server (%v)", s.options.Proxy.State())
	}
}

func TestFutureServersReceiveTheLiveLanguageAndRunningOnesKeepTheirs(t *testing.T) {
	w := newWorld(t, "SEPIA_LANGUAGE=en", "LANG=fr_FR.UTF-8")
	environment := filepath.Join(w.root, "child-environment")
	w.env = append(w.env, "FAKE_ENV="+environment)
	s := w.running() // The desktop starts in French, independently of its inherited English.
	read := func(want string) {
		t.Helper()
		got, err := os.ReadFile(environment)
		if err != nil || strings.Count(string(got), "SEPIA_LANGUAGE=") != 1 || !strings.Contains(string(got), "SEPIA_LANGUAGE="+want+"\n") {
			t.Fatalf("child language %s: %s (%v)", want, got, err)
		}
	}
	read("fr")
	s.options.Proxy.SetLanguage("en")
	read("fr")
	s.tellServer(t, "exit\t3")
	w.question(5 * time.Second)
	w.dialog.answers <- true
	waitFor(t, 10*time.Second, func() bool { return s.options.Proxy.State() == proxy.Ready }, "new server ready")
	read("en")
}

func TestARestartReachesTheNewServerWhichReadsWhatCameMeanwhile(t *testing.T) {
	w := newWorld(t)
	s := w.running()
	front := s.options.Proxy
	firstOrigin := s.server[0]
	s.tellServer(t, "exit\t3")
	w.question(5 * time.Second)
	if front.State() != proxy.Ended || s.latest.Held() != "" {
		t.Fatalf("an ended server leaves the proxy %v and the address %q", front.State(), s.latest.Held())
	}
	project := filepath.Join(w.root, "projet")
	os.Mkdir(project, 0o700)
	if answer := Ask(s.Dir(), "window\t"+project+"\n"); answer != "ok" {
		t.Errorf("window while ended is answered %q", answer)
	}
	opener := fakeOpener(t)
	defer func(waits time.Duration) { instance.ReopenWaits = waits }(instance.ReopenWaits)
	instance.ReopenWaits = 300 * time.Millisecond
	if answer := Ask(s.Dir(), "open\n"); !strings.Contains(answer, "aucune adresse") {
		t.Errorf("open while ended is answered %q", answer)
	}
	w.dialog.answers <- true
	waitFor(t, 10*time.Second, func() bool { return front.State() == proxy.Ready }, "the restarted server is ready")
	if s.server[0] == firstOrigin {
		t.Error("the restarted server has the first's origin")
	}
	waitFor(t, 5*time.Second, func() bool {
		read, _ := os.ReadFile(w.lines)
		return strings.Contains(string(read), "dossier\t"+project+"\n")
	}, "the restarted server reads the folder handed while none ran")
	if read, _ := os.ReadFile(opener); len(read) != 0 {
		t.Errorf("open while ended opened %q", read)
	}
	// The page of the window reaches the new server with its key.
	code := front.Code()
	traded := ask(front, "POST", "/api/key", fmt.Sprintf(`{"code":%q}`, code), "")
	token := strings.TrimSuffix(strings.TrimPrefix(traded.Body.String(), `{"key":"`), `"}`)
	if answer := ask(front, "POST", "/api/answer", "{}", token); answer.Code != 404 {
		t.Errorf("the new server is reached with %d, where its 404 says the key was its own", answer.Code)
	}
}

func ask(p http.Handler, method, target, body, token string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, "http://wails"+target, strings.NewReader(body))
	request.Host = proxy.Host
	request.Header.Set("Content-Type", "application/json")
	if token != "" {
		request.Header.Set("X-Sepia-Key", token)
	}
	recorder := httptest.NewRecorder()
	p.ServeHTTP(recorder, request)
	return recorder
}

// fakeOpener puts an xdg-open first on the PATH that writes what it is handed to a file.
func fakeOpener(t *testing.T) string {
	t.Helper()
	bin := t.TempDir()
	file := filepath.Join(bin, "opened")
	os.WriteFile(filepath.Join(bin, "xdg-open"), []byte("#!/bin/sh\nprintf '%s\\n' \"$1\" >> "+file+"\n"), 0o700)
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	return file
}

func TestOpenWhileReadyOpensTheLatestAddressInTheBrowser(t *testing.T) {
	w := newWorld(t)
	s := w.running()
	opener := fakeOpener(t)
	waitFor(t, 5*time.Second, func() bool { return s.latest.Held() != "" }, "an address is kept")
	if answer := Ask(s.Dir(), "open\n"); answer != "ok" {
		t.Errorf("open is answered %q", answer)
	}
	s.OpenInBrowser()
	waitFor(t, 5*time.Second, func() bool {
		read, _ := os.ReadFile(opener)
		return strings.Count(string(read), s.server[0]+"/#") == 2
	}, "the browser is handed the latest address twice")
}

func TestAServerEndedBy143QuitsWithoutAQuestion(t *testing.T) {
	for _, status := range []string{"143", "130"} {
		w := newWorld(t)
		s := w.running()
		s.tellServer(t, "exit\t"+status)
		if code := w.exited(5 * time.Second); code != 0 {
			t.Errorf("%s: the desktop exits with %d", status, code)
		}
		w.noQuestion(200 * time.Millisecond)
		if !lockIsFree(t, s.Dir()) {
			t.Errorf("%s: the lock is held", status)
		}
	}
}

func TestAServerEndedBy143BeforeItsAddressQuitsWithoutAQuestion(t *testing.T) {
	for _, status := range []string{"143", "130"} {
		w := newWorld(t, "FAKE_GUI=never")
		s := w.supervisor()
		s.Begin()
		go s.Run()
		waitFor(t, 5*time.Second, func() bool { return notePid(w) != "" }, "the server started")
		s.tellServer(t, "exit\t"+status)
		if code := w.exited(5 * time.Second); code != 0 {
			t.Errorf("%s: the desktop exits with %d", status, code)
		}
		w.noQuestion(200 * time.Millisecond)
		if !lockIsFree(t, s.Dir()) {
			t.Errorf("%s: the lock is held", status)
		}
	}
}

func TestANoToTheRestartQuits(t *testing.T) {
	w := newWorld(t)
	s := w.running()
	s.tellServer(t, "exit\t3")
	w.question(5 * time.Second)
	w.dialog.answers <- false
	if code := w.exited(5 * time.Second); code != 0 {
		t.Errorf("the desktop exits with %d", code)
	}
}

func TestAServerEndedBeforeItsAddressIsAskedAboutWithItsWords(t *testing.T) {
	w := newWorld(t, "FAKE_GUI=exits")
	s := w.supervisor()
	s.Begin()
	go s.Run()
	text := w.question(10 * time.Second)
	if !strings.Contains(text, "statut 1") || !strings.Contains(text, "100 %% sûr") {
		t.Errorf("the question is %q", text)
	}
	w.dialog.answers <- false
	w.exited(5 * time.Second)
}

// TestTheRestartQuestionIsBoundedWhateverTheJournalHolds: the text the window is given, its tail
// included, takes fifteen rows of a dialog at most, for a journal of lines past the bound made of
// characters that do not show as themselves (a control or a format character, a combining mark)
// or drawn from another script (an ideograph, an emoji), as for one of letters.
func TestTheRestartQuestionIsBoundedWhateverTheJournalHolds(t *testing.T) {
	for _, kind := range []struct{ name, run string }{
		{"ASCII letters", "x"},
		{"a control character", "\x01"},
		{"a format character", "\u202e"},
		{"a combining mark", "\u0301"},
		{"CJK ideographs", "中"},
		{"emoji", "\U0001F600"},
	} {
		t.Run(kind.name, func(t *testing.T) {
			var journal strings.Builder
			for at := 1; at <= 6; at++ {
				fmt.Fprintf(&journal, "ligne %d du journal : %s\n", at, strings.Repeat(kind.run, 240))
			}
			says := filepath.Join(t.TempDir(), "says")
			if err := os.WriteFile(says, []byte(journal.String()), 0o600); err != nil {
				t.Fatal(err)
			}
			w := newWorld(t, "FAKE_GUI=exits", "FAKE_SAYS="+says)
			s := w.supervisor()
			s.Begin()
			go s.Run()
			text := w.question(10 * time.Second)
			if !strings.Contains(text, "La relancer ?") || !strings.Contains(text, "ligne 6 du journal : ") {
				t.Fatalf("the question is %q", text)
			}
			if rows := strings.Count(text, "\n") + 1; rows > 15 {
				t.Errorf("the question with its tail takes %d rows of a dialog:\n%s", rows, text)
			}
			w.dialog.answers <- false
			if code := w.exited(5 * time.Second); code != 0 {
				t.Errorf("the desktop exits with %d", code)
			}
		})
	}
}

func TestTwoQuestionsAtOnceAreAskedOneAfterTheOtherEachWithItsAnswer(t *testing.T) {
	w := newWorld(t, "FAKE_ATWORK=2")
	s := w.running()
	kept := make(chan bool, 1)
	go func() { kept <- s.BeforeClose() }()
	if text := w.question(5 * time.Second); !strings.HasPrefix(text, "2 session(s)") {
		t.Fatalf("the close question is %q", text)
	}
	s.tellServer(t, "exit\t3")
	w.noQuestion(500 * time.Millisecond)
	w.dialog.answers <- false
	if !<-kept {
		t.Error("a « Non » to the close question closes the window")
	}
	if text := w.question(5 * time.Second); !strings.Contains(text, "La relancer ?") {
		t.Fatalf("the restart question is %q", text)
	}
	w.dialog.answers <- true
	waitFor(t, 10*time.Second, func() bool { return s.options.Proxy.State() == proxy.Ready }, "the restart the answer asked for")
	if most := w.dialog.most.Load(); most != 1 {
		t.Errorf("%d questions were open at once", most)
	}
}

func TestCloseQuestionsUseTheLiveChoiceEvenWhenTheSystemDiffers(t *testing.T) {
	w := newWorld(t, "FAKE_ATWORK=2", "LANG=fr_FR.UTF-8")
	s := w.running()
	for _, row := range []struct{ language, fragment string }{{"en", "Quitting will stop them"}, {"fr", "quitter les arrête"}} {
		if err := s.options.Proxy.SetLanguage(row.language); err != nil {
			t.Fatal(err)
		}
		kept := make(chan bool, 1)
		go func() { kept <- s.BeforeClose() }()
		if text := w.question(5 * time.Second); !strings.Contains(text, row.fragment) {
			t.Fatalf("%s: %s", row.language, text)
		}
		w.dialog.answers <- false
		if !<-kept {
			t.Fatal("No closed the window")
		}
	}
}

func TestAQuestionWhosePremiseIsGoneIsNotAsked(t *testing.T) {
	w := newWorld(t, "FAKE_ATWORK=2")
	s := w.running()
	kept := make(chan bool, 1)
	go func() { kept <- s.BeforeClose() }()
	w.question(5 * time.Second)
	// The server ends while the close question is open: the restart question waits its turn.
	s.tellServer(t, "exit\t3")
	waitFor(t, 5*time.Second, func() bool { return s.options.Proxy.State() == proxy.Ended }, "the server's end is seen")
	w.dialog.answers <- true
	if <-kept {
		t.Error("a « Oui » once the server ended keeps the window")
	}
	w.noQuestion(500 * time.Millisecond)
	if !lockIsFree(t, s.Dir()) {
		t.Error("the lock is held")
	}
}

func TestAQuitByTheServerWhileTheCloseQuestionIsOpenDoesNotWaitForIt(t *testing.T) {
	w := newWorld(t, "FAKE_ATWORK=1")
	s := w.running()
	kept := make(chan bool, 1)
	go func() { kept <- s.BeforeClose() }()
	w.question(5 * time.Second)
	s.tellServer(t, "exit\t143")
	if code := w.exited(5 * time.Second); code != 0 {
		t.Errorf("the desktop exits with %d", code)
	}
	if !lockIsFree(t, s.Dir()) {
		t.Error("the lock is held")
	}
	w.dialog.answers <- true
	if <-kept {
		t.Error("the window is kept once the desktop quits")
	}
}

func TestASecondCloseWhileOneAsksKeepsTheWindowAndAsksNothing(t *testing.T) {
	w := newWorld(t, "FAKE_ATWORK=1")
	s := w.running()
	pid := notePid(w)
	kept := make(chan bool, 1)
	go func() { kept <- s.BeforeClose() }()
	if text := w.question(5 * time.Second); !strings.HasPrefix(text, "1 session(s)") {
		t.Fatalf("the close question is %q", text)
	}
	second := make(chan bool, 1)
	go func() { second <- s.BeforeClose() }()
	select {
	case keptToo := <-second:
		if !keptToo {
			t.Error("a second close while one asks closes the window")
		}
	case <-time.After(time.Second):
		t.Error("a second close waits for the one that asks")
	}
	w.noQuestion(300 * time.Millisecond)
	w.dialog.answers <- true
	if <-kept {
		t.Error("a « Oui » keeps the window")
	}
	if !lockIsFree(t, s.Dir()) || alive(pid) {
		t.Errorf("after the close the lock is held, or the server %s lives", pid)
	}
	w.dialog.answers <- false
	if s.BeforeClose() {
		t.Error("a close once the desktop quits keeps the window")
	}
}

func TestAnIdleServerClosesWithoutAQuestion(t *testing.T) {
	w := newWorld(t, "FAKE_ATWORK=0")
	s := w.running()
	if s.BeforeClose() {
		t.Error("an idle desktop keeps its window")
	}
	w.noQuestion(200 * time.Millisecond)
	if !lockIsFree(t, s.Dir()) {
		t.Error("the lock is held")
	}
}

// closing is a supervisor whose server is a handler of the test's own, for D2 alone.
func closing(t *testing.T, handler http.HandlerFunc) (*Supervisor, *fakeDialog) {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	dialog := newDialog()
	s := &Supervisor{options: Options{Dialog: dialog, Log: &syncBuffer{}, Proxy: proxy.New("system", "fr", "en"), CloseWaits: 500 * time.Millisecond}, server: [2]string{server.URL, "k"}}
	return s, dialog
}

// held keeps a request open until its client goes, 5 s at most: its body is read first, so that
// the server sees the client go.
func held(r *http.Request) {
	io.Copy(io.Discard, r.Body)
	select {
	case <-r.Context().Done():
	case <-time.After(5 * time.Second):
	}
}

func TestD2AsksWhenTheSnapshotSaysWorkOrCannotBeRead(t *testing.T) {
	line := func(text string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			io.Copy(io.Discard, r.Body)
			w.Write([]byte(text))
			w.(http.Flusher).Flush()
			held(r)
		}
	}
	cases := map[string]struct {
		handler http.HandlerFunc
		asked   string
	}{
		"work":              {line(`{"type":"snapshot","atWork":3}` + "\n"), "3 session(s)"},
		"idle":              {line(`{"type":"snapshot","atWork":0}` + "\n"), ""},
		"a cut line":        {func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(`{"type":"snapshot","atWork":0}`)) }, "pas pu être lu"},
		"no atWork":         {line(`{"type":"snapshot"}` + "\n"), "pas pu être lu"},
		"atWork as text":    {line(`{"type":"snapshot","atWork":"0"}` + "\n"), "pas pu être lu"},
		"atWork below zero": {line(`{"type":"snapshot","atWork":-1}` + "\n"), "pas pu être lu"},
		"atWork a fraction": {line(`{"type":"snapshot","atWork":0.5}` + "\n"), "pas pu être lu"},
		"no snapshot":       {line(`{"type":"other","atWork":0}` + "\n"), "pas pu être lu"},
		"too many pages": {func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusTooManyRequests)
			w.Write([]byte(`{"type":"snapshot","atWork":0}` + "\n"))
		}, "pas pu être lu"},
		"no answer":        {func(w http.ResponseWriter, r *http.Request) { held(r) }, "pas pu être lu"},
		"a stall mid-line": {line(`{"type":"snap`), "pas pu être lu"},
		"a line past bounds": {func(w http.ResponseWriter, r *http.Request) {
			w.Write([]byte(`{"type":"snapshot","atWork":0` + strings.Repeat(" ", MostSnapshot) + "}\n"))
		}, "pas pu être lu"},
	}
	for name, each := range cases {
		s, dialog := closing(t, each.handler)
		dialog.answers <- false
		started := time.Now()
		kept := s.BeforeClose()
		select {
		case text := <-dialog.asked:
			if each.asked == "" || !strings.Contains(text, each.asked) || !kept {
				t.Errorf("%s: asked %q, kept %v", name, text, kept)
			}
		default:
			if each.asked != "" || kept {
				t.Errorf("%s: not asked, kept %v", name, kept)
			}
		}
		if took := time.Since(started); took > 2*time.Second {
			t.Errorf("%s: the decision took %s", name, took)
		}
	}
}

func TestD2ReadsNothingOnceTheDesktopQuits(t *testing.T) {
	var read atomic.Int32
	s, dialog := closing(t, func(w http.ResponseWriter, r *http.Request) {
		read.Add(1)
		w.Write([]byte(`{"type":"snapshot","atWork":0}` + "\n"))
	})
	s.Shutdown()
	dialog.answers <- false
	if s.BeforeClose() || read.Load() != 0 {
		t.Errorf("a close once the desktop quits keeps the window, or reads the snapshot %d times", read.Load())
	}
}

func TestD2ClosesTheStreamItReads(t *testing.T) {
	closed := make(chan time.Time, 1)
	s, _ := closing(t, func(w http.ResponseWriter, r *http.Request) {
		io.Copy(io.Discard, r.Body)
		w.Write([]byte(`{"type":"snapshot","atWork":0}` + "\n"))
		w.(http.Flusher).Flush()
		select {
		case <-r.Context().Done():
			closed <- time.Now()
		case <-time.After(5 * time.Second):
		}
	})
	s.options.CloseWaits = 5 * time.Second
	read := time.Now()
	if s.BeforeClose() {
		t.Error("an idle server keeps the window")
	}
	select {
	case at := <-closed:
		if at.Sub(read) > time.Second {
			t.Errorf("the stream is closed %s after", at.Sub(read))
		}
	case <-time.After(3 * time.Second):
		t.Error("the stream is left open")
	}
}

// browser is an interface of a browser's launcher holding the lock: no window, `open` answered.
type browser struct {
	lock     *os.File
	listener interface{ Close() error }
	opened   chan struct{}
}

func holdAsABrowser(t *testing.T, dir, pid string) *browser {
	t.Helper()
	lock, held, err := instance.TakeLock(dir, true)
	if err != nil || held {
		t.Fatalf("the browser does not take the lock: %v %v", held, err)
	}
	lock.Truncate(0)
	lock.WriteAt([]byte(pid+"\n/agent\n"), 0)
	_, write, _ := os.Pipe()
	b := &browser{lock: lock, opened: make(chan struct{}, 4)}
	listener := instance.ListenForReopens(dir)
	b.listener = listener
	go instance.ServeReopens(listener, &instance.Supervisor{Lines: &instance.LauncherLines{Pipe: write}, Open: func(answer func(string)) { b.opened <- struct{}{}; answer("ok") }})
	return b
}

func (b *browser) end(dir string) {
	b.listener.Close()
	os.Remove(filepath.Join(dir, instance.ReopenName))
	b.lock.Close()
}

// endsOnQuit lets the browser go when `self quit` has run, as it ends its server: then calls after.
func endsOnQuit(t *testing.T, mark string, dir string, b *browser, after func()) {
	go func() {
		for {
			if _, err := os.Stat(mark); err == nil {
				b.end(dir)
				if after != nil {
					after()
				}
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
	}()
}

func quitsRun(log string) int {
	read, _ := os.ReadFile(log)
	return strings.Count(string(read), "self quit\n")
}

func TestATakeOverAnsweredNoBringsTheBrowserForwardAndQuits(t *testing.T) {
	w := newWorld(t)
	s := w.supervisor()
	b := holdAsABrowser(t, s.Dir(), "4242")
	defer b.end(s.Dir())
	if window, err := s.Begin(); !window || err != nil {
		t.Fatalf("a desktop beside a browser opens no window: %v", err)
	}
	go s.Run()
	if text := w.question(5 * time.Second); text != instance.Text("fr", TakeOverQuestion, nil) {
		t.Errorf("D1 is %q", text)
	}
	w.dialog.answers <- false
	select {
	case <-b.opened:
	case <-time.After(5 * time.Second):
		t.Error("the browser's page is not brought forward")
	}
	if code := w.exited(5 * time.Second); code != 0 {
		t.Errorf("the desktop exits with %d", code)
	}
}

func TestATakeOverAnsweredYesEndsTheBrowserAndTakesTheLock(t *testing.T) {
	log, mark := filepath.Join(t.TempDir(), "quits"), filepath.Join(t.TempDir(), "mark")
	w := newWorld(t, "FAKE_QUIT_LOG="+log, "FAKE_QUIT_MARK="+mark)
	s := w.supervisor()
	b := holdAsABrowser(t, s.Dir(), "4242")
	endsOnQuit(t, mark, s.Dir(), b, nil)
	s.Begin()
	go s.Run()
	w.question(5 * time.Second)
	w.dialog.answers <- true
	waitFor(t, 10*time.Second, func() bool { return s.options.Proxy.State() == proxy.Ready }, "the desktop's server is ready")
	if quits := quitsRun(log); quits != 1 {
		t.Errorf("self quit ran %d times", quits)
	}
	if !strings.Contains(w.log.String(), "self quit : terminé") {
		t.Errorf("what self quit said is not kept: %q", w.log.String())
	}
}

func TestATakeOverWhoseInterfaceDoesNotEndIsSaidAndExitsWith1(t *testing.T) {
	log := filepath.Join(t.TempDir(), "quits")
	w := newWorld(t, "FAKE_QUIT_LOG="+log)
	s := w.supervisor()
	b := holdAsABrowser(t, s.Dir(), "4242")
	defer b.end(s.Dir())
	s.Begin()
	go s.Run()
	w.question(5 * time.Second)
	w.dialog.answers <- true
	select {
	case text := <-w.dialog.messages:
		if !strings.Contains(text, "ne s’est pas arrêtée en 1 s") {
			t.Errorf("the message is %q", text)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no message is said")
	}
	if code := w.exited(5 * time.Second); code != 1 {
		t.Errorf("the desktop exits with %d", code)
	}
}

// beside is a second desktop of the same world, with a window, dialogs and an exit of its own.
func (w *world) beside() *world {
	other := *w
	other.exits, other.window, other.dialog, other.log = make(chan int, 4), &fakeWindow{}, newDialog(), &syncBuffer{}
	return &other
}

func TestTwoDesktopsInD1HandOffToTheOneThatTookTheLock(t *testing.T) {
	log, mark := filepath.Join(t.TempDir(), "quits"), filepath.Join(t.TempDir(), "mark")
	w := newWorld(t, "FAKE_QUIT_LOG="+log, "FAKE_QUIT_MARK="+mark)
	w2 := w.beside()
	first := w.supervisor()
	b := holdAsABrowser(t, first.Dir(), "4242")
	endsOnQuit(t, mark, first.Dir(), b, nil)
	second := w2.supervisor()
	first.Begin()
	second.Begin()
	go first.Run()
	go second.Run()
	w.question(5 * time.Second)
	w2.question(5 * time.Second)
	w.dialog.answers <- true
	waitFor(t, 10*time.Second, func() bool { return first.options.Proxy.State() == proxy.Ready }, "the first desktop's server is ready")
	pid := notePid(w)
	// The second « Oui » comes once the first desktop holds the lock: it looks again and hands off.
	w2.dialog.answers <- true
	if code := w2.exited(5 * time.Second); code != 0 {
		t.Errorf("the second desktop exits with %d", code)
	}
	if quits := quitsRun(log); quits != 1 || !alive(pid) {
		t.Errorf("self quit ran %d times, the first desktop's server lives: %v", quits, alive(pid))
	}
	if w.window.raised.Load() == 0 {
		t.Error("the first desktop's window is not raised")
	}
}

func TestATakeOverReadsAgainALockAThirdStartTook(t *testing.T) {
	log, mark := filepath.Join(t.TempDir(), "quits"), filepath.Join(t.TempDir(), "mark")
	w := newWorld(t, "FAKE_QUIT_LOG="+log, "FAKE_QUIT_MARK="+mark)
	s := w.supervisor()
	b := holdAsABrowser(t, s.Dir(), "4242")
	defer b.end(s.Dir())
	// The interface self quit ends is gone, and another start holds the lock at once: its pid is
	// another, and it has no window either.
	go func() {
		for {
			if _, err := os.Stat(mark); err == nil {
				b.lock.WriteAt([]byte("777\n/agent\n"), 0)
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
	}()
	s.Begin()
	go s.Run()
	w.question(5 * time.Second)
	w.dialog.answers <- true
	if text := w.question(5 * time.Second); text != instance.Text("fr", TakeOverQuestion, nil) {
		t.Errorf("the situation read again asks %q", text)
	}
	w.dialog.answers <- false
	select {
	case <-b.opened:
	case <-time.After(5 * time.Second):
		t.Error("the third start's page is not brought forward")
	}
	if code := w.exited(5 * time.Second); code != 0 {
		t.Errorf("the desktop exits with %d", code)
	}
}

var _ = syscall.Getpid
