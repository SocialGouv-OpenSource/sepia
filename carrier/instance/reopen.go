package instance

// The socket of reopening: what a second start asks the supervisor of an instance, over a socket
// of the instance folder that answers the user's own processes alone.

import (
	"bytes"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf8"
)

// ListenForReopens makes the socket a second shortcut knocks at while this launcher
// supervises the folder: the address it holds lives here, in memory, and nowhere a process of
// the project reads. The socket of a supervisor that is gone is taken away before the listen.
func ListenForReopens(dir string) *net.UnixListener {
	path := filepath.Join(dir, ReopenName)
	_ = os.Remove(path)
	short, done, err := ShortSocketPath(dir)
	if err != nil {
		fmt.Fprintf(os.Stderr, "sepia: un second raccourci ne pourra pas rouvrir l'adresse tout seul (%v) ; il dira où en est l'interface à la place.\n", err)
		return nil
	}
	defer done()
	// The socket is made private as bind makes it: a chmod of the socket's descriptor would
	// change the socket's own inode and not the entry bind writes, and a chmod by name would
	// be a second look. The umask is the process's, for the time of the bind alone.
	previous := syscall.Umask(0o177)
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: short, Net: "unix"})
	syscall.Umask(previous)
	if err != nil {
		fmt.Fprintf(os.Stderr, "sepia: un second raccourci ne pourra pas rouvrir l'adresse tout seul (%v) ; il dira où en est l'interface à la place.\n", err)
		return nil
	}
	// The listener removes no file at its close: the supervisor takes the socket away itself.
	listener.SetUnlinkOnClose(false)
	return listener
}

// ShortSocketPath names the socket of an instance folder through a descriptor of the folder
// (`/proc/self/fd/N/reopen`): an address of a unix socket holds 108 bytes, and the folder may
// lie deeper than that. The kernel follows the descriptor to the folder it was opened on.
func ShortSocketPath(dir string) (string, func(), error) {
	fd, err := syscall.Open(dir, oPath|syscall.O_DIRECTORY|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0)
	if err != nil {
		return "", func() {}, err
	}
	return fmt.Sprintf("/proc/self/fd/%d/%s", fd, ReopenName), func() { syscall.Close(fd) }, nil
}

// A Supervisor is what answers the socket of reopening of an instance: the browser launcher
// (`self launch`) or the desktop. Lines is the server's standard input. Open answers `open`,
// Window `window` and Quit `quit`, once the folder a request names, if any, is on the server's
// input; each says its fixed answer through `answer`, once, and never the folder nor an address.
// A supervisor without Window answers `window` NoWindow, and one without Quit answers `quit`
// UnknownRequest, before any folder of the request is looked at: it has no window to raise, and
// it never holds the lock without a live server.
type Supervisor struct {
	Lines  *LauncherLines
	Open   func(answer func(string))
	Window func(answer func(string))
	Quit   func(answer func(string))
}

// ServeReopens answers each request of a second start, each in a goroutine of its own, until
// the listener is closed. What connects is told by the kernel, and only this user's processes
// are answered.
func ServeReopens(listener *net.UnixListener, supervisor *Supervisor) {
	for {
		conn, err := listener.AcceptUnix()
		if err != nil {
			return
		}
		go AnswerReopen(conn, supervisor)
	}
}

// LauncherLines is the server's standard input: the folders of later shortcuts, one line
// each, `dossier\t<real path>\n`, written one at a time.
type LauncherLines struct {
	sync.Mutex
	Pipe *os.File
}

// Send hands the server a folder, within a second: a server that reads nothing does not hold
// the launcher.
func (lines *LauncherLines) Send(folder string) error {
	lines.Lock()
	defer lines.Unlock()
	_ = lines.Pipe.SetWriteDeadline(time.Now().Add(time.Second))
	_, err := lines.Pipe.WriteString("dossier\t" + folder + "\n")
	return err
}

// The words a request starts with.
const (
	openRequest   = "open"
	windowRequest = "window"
	quitRequest   = "quit"
)

// readRequest reads what a second start asks, within maxReopenRequest bytes and a second:
// `open\n`, `window\n` or `quit\n`, or `open\t<path>\n` or `window\t<path>\n` and nothing
// after. ok is false for anything else.
func readRequest(conn *net.UnixConn) (kind, folder string, ok bool) {
	_ = conn.SetReadDeadline(time.Now().Add(time.Second))
	heard := make([]byte, 0, 512)
	chunk := make([]byte, 1024)
	for !bytes.Contains(heard, []byte("\n")) && len(heard) <= maxReopenRequest {
		n, err := conn.Read(chunk)
		heard = append(heard, chunk[:n]...)
		if err != nil {
			break
		}
	}
	if len(heard) > maxReopenRequest {
		return "", "", false
	}
	text := string(heard)
	switch text {
	case openRequest + "\n", windowRequest + "\n", quitRequest + "\n":
		return strings.TrimSuffix(text, "\n"), "", true
	}
	kind, path, found := strings.Cut(text, "\t")
	path, ended := strings.CutSuffix(path, "\n")
	if kind != openRequest && kind != windowRequest {
		return "", "", false
	}
	if !found || !ended || path == "" || strings.ContainsAny(path, "\x00\n") {
		return "", "", false
	}
	return kind, path, true
}

// AskedFolder checks the folder a second shortcut names: an absolute path, then the folder the
// kernel reaches, of the shape the server's line takes (gui/launch.ts) and its check keeps
// (gui/folders.ts, `check`): UTF-8, no control character, MaxFolder bytes at most. Whether the
// folder may serve (one of sepia's, one too wide) is the server's word alone.
func AskedFolder(path string) (string, bool) {
	if !filepath.IsAbs(path) {
		return "", false
	}
	real, err := RealFolder(path)
	if err != nil || len(real) > MaxFolder || !utf8.ValidString(real) || strings.IndexFunc(real, isControl) >= 0 {
		return "", false
	}
	return real, true
}

// isControl is a control character as the server's check refuses one: U+0000 to U+001F and
// U+007F to U+009F.
func isControl(char rune) bool {
	return char < 0x20 || char >= 0x7f && char <= 0x9f
}

// AnswerReopen answers one request of a second start: what the supervisor has no handler for
// is refused at once, the folder the request names is handed to the server, then the
// supervisor's handler answers. It answers "ok", or a fixed text, and never the address nor the
// folder. The folder is said nowhere: not in the answer, not in the journal, not on the
// supervisor's outputs.
func AnswerReopen(conn *net.UnixConn, supervisor *Supervisor) {
	defer conn.Close()
	if uid, ok := ConnectingUser(conn); !ok || uid != os.Getuid() {
		return
	}
	kind, asked, ok := readRequest(conn)
	if !ok {
		fmt.Fprintln(conn, UnknownRequest)
		return
	}
	handle := map[string]func(answer func(string)){openRequest: supervisor.Open, windowRequest: supervisor.Window, quitRequest: supervisor.Quit}[kind]
	if handle == nil {
		fmt.Fprintln(conn, map[string]string{openRequest: UnknownRequest, windowRequest: NoWindow, quitRequest: UnknownRequest}[kind])
		return
	}
	if asked != "" {
		real, ok := AskedFolder(asked)
		if !ok {
			fmt.Fprintln(conn, RefusedFolder)
			return
		}
		if err := supervisor.Lines.Send(real); err != nil {
			fmt.Fprintln(conn, "l'interface n'a pas reçu le dossier")
			return
		}
		fmt.Println("dossier transmis à l’interface")
	}
	// The connection is closed with the answer: a supervisor that quits answers before it ends,
	// and a second answer reaches no one.
	handle(func(text string) {
		fmt.Fprintln(conn, text)
		conn.Close()
	})
}

// OpenLatest is the answer to `open` of a supervisor that keeps the latest address the server
// printed: it waits for one within ReopenWaits, then hands it to the desktop's browser itself.
// failed is told, in the supervisor's own words, that the browser could not be started or
// ended badly: never what the opener said, which quotes the address.
func OpenLatest(latest *CurrentAddress, failed func(why string)) func(answer func(string)) {
	return func(answer func(string)) {
		for waited := time.Now().Add(ReopenWaits); latest.Held() == ""; {
			if time.Now().After(waited) {
				answer("le lanceur de l'interface n'a encore aucune adresse à rouvrir")
				return
			}
			time.Sleep(LaunchPolls)
		}
		// The reply is "ok" once the browser is started; what it says is never forwarded, since
		// its words quote the address, and a later failure is said by the supervisor in a fixed text.
		if err := OpenAddress(latest.Held(), func(status string) { failed(status) }); err != nil {
			answer(fmt.Sprintf("l'interface tourne, et son adresse n'a pas pu être ouverte (%s)", err))
			failed(err.Error())
			return
		}
		answer("ok")
	}
}

// ConnectingUser is who connects to the socket of a second shortcut. A variable, since a test
// puts another user in the kernel's place.
var ConnectingUser = peerUser

// peerUser is who connects, as the kernel says it: not what the connection claims.
func peerUser(conn *net.UnixConn) (int, bool) {
	raw, err := conn.SyscallConn()
	if err != nil {
		return 0, false
	}
	uid := 0
	readErr := error(nil)
	if err := raw.Control(func(fd uintptr) {
		cred, err := syscall.GetsockoptUcred(int(fd), syscall.SOL_SOCKET, syscall.SO_PEERCRED)
		if err != nil {
			readErr = err
			return
		}
		uid = int(cred.Uid)
	}); err != nil {
		return 0, false
	}
	return uid, readErr == nil
}

// OpenAddress hands an address to the desktop's browser, and returns once xdg-open is
// started: it is reaped apart, so that a browser that runs in the foreground holds nothing of
// the launcher. What xdg-open says is never read: its words quote the address, and the code
// in it is the key of the interface. A failure is told to failed by its status alone.
//
// Known limit, deferred: the address is in the command line of xdg-open and of a browser it
// starts, which another local user may read in /proc where it is mounted without hidepid, and
// the loopback the interface listens on is reachable by that user too. Handing the code to
// the browser by another way than its command line is a change of design, older than this lot.
func OpenAddress(address string, failed func(status string)) error {
	program, err := exec.LookPath("xdg-open")
	if err != nil {
		return errors.New("xdg-open est absent")
	}
	opener := exec.Command(program, address)
	if err := opener.Start(); err != nil {
		return errors.New("xdg-open n'a pas pu être lancé")
	}
	go func() {
		if err := opener.Wait(); err != nil && failed != nil {
			failed(fmt.Sprintf("statut %d", ExitStatus(err)))
		}
	}()
	return nil
}

// WithoutName is an environment without the pairs of one name.
func WithoutName(env []string, name string) []string {
	kept := make([]string, 0, len(env))
	for _, pair := range env {
		if key, _, _ := strings.Cut(pair, "="); key != name {
			kept = append(kept, pair)
		}
	}
	return kept
}
