// Package supervisor is the desktop as the supervisor of the one interface of an agent
// directory, the twin of `sepia self launch`: it takes the interface's lock (carrier/instance),
// answers the socket of reopening of its folder, starts the server with the lock as descriptor 3,
// restarts it when the user asks, and quits. A second desktop hands its folders to the first and
// opens no window; a desktop that finds a browser's or a terminal's interface asks the user before
// it ends that one (D1). Closing the window asks first when a session works or waits for an
// answer (D2). Every native question goes through one ask(), one at a time.
//
// Nothing of it imports Wails: the window and its dialogs are interfaces the desktop's main
// package gives it.
package supervisor

import (
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"sepia/carrier/instance"
	"sepia/desktop/internal/bridge"
	"sepia/desktop/internal/children"
	"sepia/desktop/internal/proxy"
)

// Window is what the supervisor asks of the window.
type Window interface {
	// Raise shows the window and brings it out of its icon.
	Raise()
	// Reload loads the main frame again at `wails://wails/`, where the proxy draws its state.
	Reload()
}

// Dialog asks the user natively. Its texts are spelled out, every `%` written twice.
type Dialog interface {
	Question(title, message string) bool
	Message(title, message string)
}

// Options say what the supervisor supervises, and with what.
type Options struct {
	// Carrier is the absolute path of the `sepia` beside the desktop.
	Carrier string
	// Environment is the desktop's as it started, handed to the server and to `self quit`.
	Environment []string
	// Base is the folder the server starts in, made real: the base the lock's folder is computed
	// from, and the one the server reads a relative agent directory from.
	Base string
	// Folders are the folders the desktop's command line names: proposals of the server.
	Folders []string
	Proxy   *proxy.Proxy
	Spawner *children.Spawner
	Window  Window
	Dialog  Dialog
	// Log is the desktop's own error output.
	Log io.Writer
	// Exit ends the process: os.Exit, once the supervisor has let everything go.
	Exit func(code int)
	// Save writes the desktop's state file before an exit.
	Save func()
	// AddressWaits, TradeWaits and StopWaits bound the server's start, its trade and its end.
	AddressWaits, TradeWaits, StopWaits time.Duration
	// TakeOverWaits bounds the wait for an interface told to end by `self quit` (D1).
	TakeOverWaits time.Duration
	// CloseWaits bounds the read of the attention snapshot before the window closes (D2).
	CloseWaits time.Duration
}

// Defaults are the bounds of a desktop the user runs.
var Defaults = Options{AddressWaits: 2 * time.Minute, TradeWaits: 10 * time.Second, StopWaits: 10 * time.Second, TakeOverWaits: 12 * time.Second, CloseWaits: 2 * time.Second}

// Supervisor supervises the interface of the agent directory the desktop starts for.
type Supervisor struct {
	options Options
	dir     string

	mu       sync.Mutex
	lock     *os.File
	listener *net.UnixListener
	input    *os.File
	lines    *instance.LauncherLines
	journal  *os.File
	latest   *instance.CurrentAddress
	// child is the server started last, nil before; server is its origin and key once ready.
	child  *children.Child
	server [2]string
	// takeOver says that the lock was held by another interface when the desktop started.
	takeOver bool

	quitting atomic.Bool
	closing  atomic.Bool
	askMu    sync.Mutex
	letGo    sync.Once
}

// New computes the folder of the interface: the data root, the agent directory as the server
// reads it from Base, made real, and its folder, made private.
func New(options Options) (*Supervisor, error) {
	if !filepath.IsAbs(options.Carrier) {
		return nil, instance.Error("desktop.carrierAbsolute", map[string]any{"path": fmt.Sprintf("%q", options.Carrier)})
	}
	data, err := instance.DataRoot()
	if err != nil {
		return nil, err
	}
	agent, err := instance.RealAgent(data, options.Environment, options.Base)
	if err != nil {
		return nil, instance.Error("desktop.agentRead", map[string]any{"error": err})
	}
	dir, err := instance.GuiFolder(data, agent, true)
	if err != nil {
		return nil, err
	}
	return &Supervisor{options: options, dir: dir, latest: &instance.CurrentAddress{}}, nil
}

// Dir is the folder of the interface.
func (s *Supervisor) Dir() string { return s.dir }

// Quitting says whether the desktop has decided to quit.
func (s *Supervisor) Quitting() bool { return s.quitting.Load() }

// Begin is the look before any window. It takes the lock, or hands the folders to the desktop
// that holds it and answers false: that desktop raised its window, and this one opens none.
// Where another interface holds the lock, the window opens and Run asks the user (D1).
func (s *Supervisor) Begin() (bool, error) {
	lock, held, err := instance.TakeLock(s.dir, true)
	if err != nil {
		return false, err
	}
	if !held {
		return true, s.hold(lock)
	}
	if s.handOff() {
		return false, nil
	}
	s.takeOver = true
	return true, nil
}

// hold makes the lock this desktop's: the one input pipe of every server, the journal, and the
// socket of reopening, bound before any server starts, with the folders of the command line
// waiting on the pipe for the first server.
func (s *Supervisor) hold(lock *os.File) error {
	journal, err := instance.OpenPrivate(filepath.Join(s.dir, instance.JournalName), os.O_RDWR|os.O_APPEND|os.O_CREATE)
	if err != nil {
		lock.Close()
		return err
	}
	input, write, err := os.Pipe()
	if err != nil {
		lock.Close()
		journal.Close()
		return err
	}
	s.mu.Lock()
	s.lock, s.journal, s.input = lock, journal, input
	s.lines = &instance.LauncherLines{Pipe: write}
	s.listener = instance.ListenForReopens(s.dir)
	s.mu.Unlock()
	if s.listener != nil {
		go instance.ServeReopens(s.listener, &instance.Supervisor{Lines: s.lines, Open: instance.OpenLatest(s.latest, s.openerFailed), Window: s.raise, Quit: s.quitAsked})
	}
	for _, real := range s.proposals() {
		if err := s.lines.Send(real); err != nil {
			fmt.Fprintln(s.options.Log, s.text("desktop.folderSend", map[string]any{"error": err}))
		}
	}
	return nil
}

// proposals are the folders of the command line a server may be handed, made real as the socket
// of reopening checks them (instance.AskedFolder). One that is not is said on the error output
// and left out.
func (s *Supervisor) proposals() []string {
	var kept []string
	for _, folder := range s.options.Folders {
		if real, ok := instance.AskedFolder(folder); ok {
			kept = append(kept, real)
		} else {
			fmt.Fprintln(s.options.Log, s.text("desktop.notFolder", map[string]any{"path": bridge.Printable(folder)}))
		}
	}
	return kept
}

// Run supervises, once the window is there: it asks D1 first where another interface held the
// lock, then starts the server, and starts it again each time the user asks. It returns once the
// desktop quits.
func (s *Supervisor) Run() {
	if s.takeOver && !s.takeLockOver() {
		return
	}
	for !s.quitting.Load() {
		child, err := children.Start(s.options.Spawner, children.Options{
			Carrier: s.options.Carrier, Dir: s.options.Base, Environment: instance.WithLanguage(s.options.Environment, s.options.Proxy.SpokenLanguage()),
			Lock: s.lock, Input: s.input, Journal: s.journal, Latest: s.latest,
			AddressWaits: s.options.AddressWaits, TradeWaits: s.options.TradeWaits, StopWaits: s.options.StopWaits,
			Started: s.started,
		})
		if s.quitting.Load() {
			return
		}
		var why string
		if err == nil {
			if err := s.ready(child); err != nil {
				child.Stop()
				why = instance.InLanguage(err, s.options.Proxy.SpokenLanguage()).Error()
			} else {
				<-child.Exited()
				if s.quitting.Load() {
					return
				}
				s.ended()
				if endedByTheUser(child.Status()) {
					s.quit(0, nil)
					return
				}
				why = s.endOf(child.Status())
			}
		} else {
			s.ended()
			var ended *children.Ended
			if errors.As(err, &ended) {
				if endedByTheUser(ended.Status) {
					s.quit(0, nil)
					return
				}
				why = s.text("desktop.beforeAddress", map[string]any{"reason": s.endOf(ended.Status)})
			} else {
				why = instance.InLanguage(err, s.options.Proxy.SpokenLanguage()).Error()
			}
		}
		question := s.text("desktop.stopped", map[string]any{"reason": why})
		if tail := children.Tail(s.journal); tail != "" {
			question += s.text("desktop.journal", map[string]any{"tail": tail})
		}
		yes, asked := s.ask(s.staying, question+s.text("desktop.restart", nil))
		if !asked {
			return
		}
		if !yes {
			s.quit(0, nil)
			return
		}
		s.options.Proxy.Starting()
		s.options.Window.Reload()
	}
}

// endedByTheUser says whether a server's status is `self quit`'s or the end of the session's
// (SIGTERM, SIGINT): the desktop then quits without asking, before the server's address as after.
func endedByTheUser(status int) bool {
	return status == 143 || status == 130
}

// endOf says how a server ended.
func (s *Supervisor) text(key string, params map[string]any) string {
	language := instance.ProcessLanguage(s.options.Environment)
	if s.options.Proxy != nil {
		language = s.options.Proxy.SpokenLanguage()
	}
	return instance.Text(language, key, params)
}

func (s *Supervisor) endOf(status int) string {
	if status < 0 {
		return s.text("desktop.signal", nil)
	}
	return s.text("desktop.status", map[string]any{"status": status})
}

// started is told each server as soon as it starts: a desktop that quits meanwhile stops it.
func (s *Supervisor) started(child *children.Child) {
	s.mu.Lock()
	s.child, s.server = child, [2]string{}
	s.mu.Unlock()
	if s.quitting.Load() {
		go child.Stop()
	}
}

// ready installs the server's origin and key in the proxy, the step every start goes through,
// and draws the page.
func (s *Supervisor) ready(child *children.Child) error {
	if err := s.options.Proxy.Ready(child.Origin(), child.Key()); err != nil {
		return err
	}
	s.mu.Lock()
	s.server = [2]string{child.Origin(), child.Key()}
	s.mu.Unlock()
	s.options.Window.Reload()
	return nil
}

// ended drops the server: the proxy's origin, key and page token, and the page drawn again on the
// ended view. The latest address was cleared when the server was reaped.
func (s *Supervisor) ended() {
	s.mu.Lock()
	s.server = [2]string{}
	s.mu.Unlock()
	s.options.Proxy.End()
	s.options.Window.Reload()
}

// staying is the premise of every question but D2's: the desktop has not decided to quit.
func (s *Supervisor) staying() bool { return !s.quitting.Load() }

// ask asks one question at a time: the mutex is held over the whole dialog, so that two callers
// never wait on the one channel the window's dialogs answer on. Its premise is read again when its
// turn comes and once it is answered: a question whose premise is gone is not asked, and an answer
// whose premise is gone is dropped (asked false).
func (s *Supervisor) ask(premise func() bool, question string) (yes, asked bool) {
	s.askMu.Lock()
	defer s.askMu.Unlock()
	if !premise() {
		return false, false
	}
	yes = s.options.Dialog.Question("sepia", bridge.DialogText(question))
	if !premise() {
		return false, false
	}
	return yes, true
}

// tell says something, one dialog at a time as ask does.
func (s *Supervisor) tell(premise func() bool, message string) {
	s.askMu.Lock()
	defer s.askMu.Unlock()
	if premise() {
		s.options.Dialog.Message("sepia", bridge.DialogText(message))
	}
}

// raise answers `window`: the folder the request named is already on the server's input.
func (s *Supervisor) raise(answer func(string)) {
	s.options.Window.Raise()
	answer("ok")
}

// quitAsked answers `quit`, in any state: the desktop lets everything go, answers, and exits.
func (s *Supervisor) quitAsked(answer func(string)) {
	s.quit(0, func() { answer("ok") })
}

// openerFailed says on the desktop's error output that the browser could not be started.
func (s *Supervisor) openerFailed(why string) {
	fmt.Fprintln(s.options.Log, s.text("desktop.browserFailed", map[string]any{"reason": bridge.Printable(why)}))
}

// OpenInBrowser opens the latest address of the server in the desktop's browser: a page on the
// same server, beside the window. Nothing is opened while no server is ready.
func (s *Supervisor) OpenInBrowser() {
	if address := s.latest.Held(); address != "" {
		if err := instance.OpenAddress(address, s.openerFailed); err != nil {
			s.openerFailed(err.Error())
		}
	}
}

// Shutdown lets everything go, once: the state file written, the server stopped (SIGTERM, then
// its group killed past StopWaits), the socket closed and its name taken away, the lock freed.
func (s *Supervisor) Shutdown() {
	s.letGo.Do(func() {
		s.quitting.Store(true)
		if s.options.Save != nil {
			s.options.Save()
		}
		s.mu.Lock()
		child, listener, lock := s.child, s.listener, s.lock
		s.mu.Unlock()
		if child != nil {
			child.Stop()
		}
		if listener != nil {
			listener.Close()
			// The name is this desktop's while it holds the lock: no other supervisor binds it
			// before it has taken the lock.
			_ = os.Remove(filepath.Join(s.dir, instance.ReopenName))
		}
		if lock != nil {
			lock.Close()
		}
	})
}

// quit is a quit decided outside the window (`quit` on the socket, the server's 143 or 130, a
// « Non »): it does not wait for a question that may be open, lets everything go, then exits.
func (s *Supervisor) quit(code int, answered func()) {
	s.quitting.Store(true)
	s.Shutdown()
	if answered != nil {
		answered()
	}
	s.options.Exit(code)
}

// handOff asks whoever holds the lock for its window by the bare request, whose answer says who
// holds it whatever a folder is: « ok » is a desktop, which raised its window. The folders of the
// command line are then handed to it, and what it answers of one other than « ok » is said: a
// folder it refused or did not hand on leaves it the desktop that holds the lock. Anything else —
// the browser launcher's NoWindow, no socket, a refused connection — answers false.
func (s *Supervisor) handOff() bool {
	if Ask(s.dir, "window\n") != "ok" {
		return false
	}
	for _, real := range s.proposals() {
		s.told(real, Ask(s.dir, "window\t"+real+"\n"))
	}
	return true
}

// bringForward asks a browser's launcher for its page: one `open` for each folder that may be
// proposed, or one bare where there is none.
func (s *Supervisor) bringForward() {
	folders := s.proposals()
	if len(folders) == 0 {
		s.told("", Ask(s.dir, "open\n"))
	}
	for _, real := range folders {
		s.told(real, Ask(s.dir, "open\t"+real+"\n"))
	}
}

// told says on the error output what the interface that holds the lock answered other than « ok »
// to a request, with the folder it named.
func (s *Supervisor) told(folder, answer string) {
	if answer == "ok" {
		return
	}
	if answer == "" {
		answer = s.text("desktop.noReply", nil)
	}
	if folder == "" {
		fmt.Fprintln(s.options.Log, s.text("desktop.alreadyReply", map[string]any{"answer": bridge.Printable(answer)}))
		return
	}
	fmt.Fprintln(s.options.Log, s.text("desktop.alreadyFolder", map[string]any{"path": bridge.Printable(folder), "answer": bridge.Printable(answer)}))
}

// Ask sends one request to the socket of reopening of an instance folder and answers its answer,
// "" when no socket answers.
func Ask(dir, request string) string {
	short, done, err := instance.ShortSocketPath(dir)
	if err != nil {
		return ""
	}
	defer done()
	conn, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: short, Net: "unix"})
	if err != nil {
		return ""
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(instance.ReopenWaits + 2*time.Second))
	if _, err := conn.Write([]byte(request)); err != nil {
		return ""
	}
	answer, _ := io.ReadAll(io.LimitReader(conn, 4096))
	return strings.TrimSpace(string(answer))
}
