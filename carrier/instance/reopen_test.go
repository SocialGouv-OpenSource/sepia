package instance

// The grammar of the socket of reopening, held on a supervisor of the test's own: what each
// request reaches, what a supervisor without a handler answers, and that an answer leaves before
// its handler goes on.

import (
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// served is a supervisor of the test's own listening in a folder of the test's: what each handler
// saw, in order, and what the server's input got.
type served struct {
	sync.Mutex
	dir   string
	heard []string
	input *os.File
}

func (s *served) note(what string) {
	s.Lock()
	defer s.Unlock()
	s.heard = append(s.heard, what)
}

func (s *served) seen() []string {
	s.Lock()
	defer s.Unlock()
	return append([]string(nil), s.heard...)
}

// serve listens for reopens in a folder of the test's own, with the handlers a supervisor gives:
// each handler notes its word, then answers what `answers` says for it.
func serve(t *testing.T, kinds map[string]string) *served {
	t.Helper()
	dir := t.TempDir()
	read, write, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { read.Close(); write.Close() })
	s := &served{dir: dir, input: read}
	handler := func(kind, answer string) func(func(string)) {
		return func(say func(string)) {
			s.note(kind)
			say(answer)
		}
	}
	supervisor := &Supervisor{Lines: &LauncherLines{Pipe: write}}
	if answer, ok := kinds[openRequest]; ok {
		supervisor.Open = handler(openRequest, answer)
	}
	if answer, ok := kinds[windowRequest]; ok {
		supervisor.Window = handler(windowRequest, answer)
	}
	if answer, ok := kinds[quitRequest]; ok {
		supervisor.Quit = handler(quitRequest, answer)
	}
	listener := ListenForReopens(dir)
	if listener == nil {
		t.Fatal("the socket of reopening is not made")
	}
	t.Cleanup(func() { listener.Close() })
	go ServeReopens(listener, supervisor)
	return s
}

// ask writes a request and answers the reply.
func ask(t *testing.T, dir, request string) string {
	t.Helper()
	short, done, err := ShortSocketPath(dir)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: short, Net: "unix"})
	done()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, err := conn.Write([]byte(request)); err != nil {
		t.Fatal(err)
	}
	conn.CloseWrite()
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	reply, _ := io.ReadAll(conn)
	return strings.TrimSpace(string(reply))
}

// inputOf reads what the server's input holds now, without waiting for more.
func inputOf(t *testing.T, input *os.File) string {
	t.Helper()
	_ = input.SetReadDeadline(time.Now().Add(100 * time.Millisecond))
	body := make([]byte, 8192)
	n, _ := input.Read(body)
	return string(body[:n])
}

// TestReopenTakesWindowAndQuit: `window` and `window\t<folder>` reach the supervisor's Window,
// the folder on the server's input first; `quit` reaches its Quit; `open` its Open, as before.
func TestReopenTakesWindowAndQuit(t *testing.T) {
	s := serve(t, map[string]string{openRequest: "ok", windowRequest: "ok", quitRequest: "ok"})
	folder, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, step := range []struct{ request, answer, heard, input string }{
		{"window\n", "ok", windowRequest, ""},
		{"window\t" + folder + "\n", "ok", windowRequest, "dossier\t" + folder + "\n"},
		{"open\n", "ok", openRequest, ""},
		{"open\t" + folder + "\n", "ok", openRequest, "dossier\t" + folder + "\n"},
		{"quit\n", "ok", quitRequest, ""},
	} {
		before := len(s.seen())
		if reply := ask(t, s.dir, step.request); reply != step.answer {
			t.Fatalf("%q is answered %q", step.request, reply)
		}
		if seen := s.seen(); len(seen) != before+1 || seen[before] != step.heard {
			t.Fatalf("%q reached %q", step.request, seen[before:])
		}
		if got := inputOf(t, s.input); got != step.input {
			t.Fatalf("%q put %q on the server's input, where %q is", step.request, got, step.input)
		}
	}
	for _, request := range []string{"quit\t" + folder + "\n", "QUIT\n", "quit", "quit\n\n", "window\t\n", "window " + folder + "\n", "window\t" + folder, "windows\n"} {
		if reply := ask(t, s.dir, request); reply != UnknownRequest {
			t.Fatalf("%q is answered %q", request, reply)
		}
	}
	if seen := s.seen(); len(seen) != 5 {
		t.Fatalf("a refused request reached the supervisor: %q", seen)
	}
	if got := inputOf(t, s.input); got != "" {
		t.Fatalf("a refused request reached the server: %q", got)
	}
}

// TestReopenRefusesWhatASupervisorHasNoHandlerFor: a supervisor without a window answers
// `window` NoWindow, and one that does not quit by the socket answers `quit` UnknownRequest,
// before the folder of the request is looked at: nothing reaches the server.
func TestReopenRefusesWhatASupervisorHasNoHandlerFor(t *testing.T) {
	s := serve(t, map[string]string{openRequest: "ok"})
	folder, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for request, answer := range map[string]string{
		"window\n":                       NoWindow,
		"window\t" + folder + "\n":       NoWindow,
		"window\t/no/such/folder/here\n": NoWindow,
		"quit\n":                         UnknownRequest,
	} {
		if reply := ask(t, s.dir, request); reply != answer {
			t.Fatalf("%q is answered %q, where %q is", request, reply, answer)
		}
	}
	if seen := s.seen(); len(seen) != 0 {
		t.Fatalf("a request without its handler reached the supervisor: %q", seen)
	}
	if got := inputOf(t, s.input); got != "" {
		t.Fatalf("a request without its handler reached the server: %q", got)
	}
	if NoWindow == UnknownRequest || NoWindow == RefusedFolder {
		t.Fatalf("NoWindow says what another answer says: %q", NoWindow)
	}
}

// TestAnAnswerLeavesBeforeItsHandlerGoesOn: a supervisor that quits answers "ok", then ends; the
// one that asked reads the answer and the end of the connection without waiting for the rest of
// the handler.
func TestAnAnswerLeavesBeforeItsHandlerGoesOn(t *testing.T) {
	dir := t.TempDir()
	read, write, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer read.Close()
	defer write.Close()
	release := make(chan struct{})
	t.Cleanup(func() { close(release) })
	listener := ListenForReopens(dir)
	if listener == nil {
		t.Fatal("the socket of reopening is not made")
	}
	defer listener.Close()
	go ServeReopens(listener, &Supervisor{Lines: &LauncherLines{Pipe: write}, Quit: func(answer func(string)) {
		answer("ok")
		answer("a second answer")
		<-release
	}})
	began := time.Now()
	if reply := ask(t, dir, "quit\n"); reply != "ok" {
		t.Fatalf("quit is answered %q", reply)
	}
	if took := time.Since(began); took > 3*time.Second {
		t.Fatalf("the answer waited for the handler: %s", took)
	}
}

// TestAClearedAddressOpensNothing: an address cleared is none held, and `open` answers that no
// address is there once its wait is over: it never opens the address of a server that ended.
func TestAClearedAddressOpensNothing(t *testing.T) {
	bin := t.TempDir()
	opened := filepath.Join(bin, "opened")
	if err := os.WriteFile(filepath.Join(bin, "xdg-open"), []byte("#!/bin/sh\nprintf '%s\\n' \"$@\" >> "+opened+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	previous := ReopenWaits
	ReopenWaits = 300 * time.Millisecond
	t.Cleanup(func() { ReopenWaits = previous })
	latest := &CurrentAddress{}
	latest.Hold("http://127.0.0.1:41111/#" + aCode)
	latest.Clear()
	if held := latest.Held(); held != "" {
		t.Fatalf("a cleared address is still held: %q", held)
	}
	var said []string
	OpenLatest(latest, func(why string) { said = append(said, why) })(func(text string) { said = append(said, text) })
	if len(said) != 1 || said[0] != "le lanceur de l'interface n'a encore aucune adresse à rouvrir" {
		t.Fatalf("open after a clear answers %q", said)
	}
	if _, err := os.Stat(opened); !os.IsNotExist(err) {
		t.Fatalf("open after a clear opened an address")
	}
}

func TestOpenLatestKeepsItsWireReasonFrenchAndItsDiagnosticLocal(t *testing.T) {
	for _, kind := range []string{"absent", "cannot-start", "success"} {
		for _, lang := range []string{"en", "fr"} {
			t.Run(kind+"/"+lang, func(t *testing.T) {
				bin := t.TempDir()
				t.Setenv("PATH", bin)
				t.Setenv("SEPIA_LANGUAGE", lang)
				if kind != "absent" {
					body := "#!/missing-sepia-test-interpreter\n"
					if kind == "success" {
						body = "#!/bin/sh\nexit 0\n"
					}
					if err := os.WriteFile(filepath.Join(bin, "xdg-open"), []byte(body), 0700); err != nil {
						t.Fatal(err)
					}
				}
				latest := &CurrentAddress{}
				latest.Hold("http://127.0.0.1:9/#synthetic-address-never-contacted")
				var wire, diagnostic string
				OpenLatest(latest, func(why string) { diagnostic = why })(func(reply string) { wire = reply })
				if kind == "success" {
					if wire != "ok" || diagnostic != "" {
						t.Fatalf("success: %q / %q", wire, diagnostic)
					}
					return
				}
				key := "carrier.openerAbsent"
				if kind == "cannot-start" {
					key = "carrier.openerNotStarted"
				}
				want := "l'interface tourne, et son adresse n'a pas pu être ouverte (" + Text("fr", key, nil) + ")"
				if wire != want {
					t.Fatalf("wire changed with %s: %q", lang, wire)
				}
				if diagnostic != Text(lang, key, nil) {
					t.Fatalf("local diagnostic: %q", diagnostic)
				}
				for _, display := range []string{"en", "fr"} {
					if got := ReopenText(display, wire); !strings.Contains(got, Text(display, key, nil)) {
						t.Fatalf("display %s: %q", display, got)
					}
				}
			})
		}
	}
}
