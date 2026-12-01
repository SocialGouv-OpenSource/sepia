// Package children starts the one server of the user's interface, `sepia self gui --desktop`, as
// the desktop's child, watches it end, and ends it. The child dies with the desktop: it is
// started with SIGTERM at its parent's death, from a goroutine locked to a thread that lives as
// long as the process (the kernel sends that signal when the thread that forked ends, not the
// process), and the carrier keeps the signal across its exec into node. It is handed the lock of
// the interface as descriptor 3, and the one input pipe the desktop keeps for every child it
// starts. Its one-time address is read from its output, the code traded for the key with the
// server's exact Host and Origin, and the key held in memory: neither is in an argument, the
// environment, a file or a log. Both outputs go to the journal through the carrier's own reading
// (carrier/instance), every code cut, and the latest address the server prints is held in memory.
package children

import (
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
	"runtime"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"sepia/carrier/instance"
	"sepia/desktop/internal/bridge"
	"sepia/desktop/internal/loopback"
)

// address is a one-time address of the local interface, a whole line as gui/server.ts prints it:
// the origin, and the code a page trades once for its key.
var address = regexp.MustCompile(`^(http://127\.0\.0\.1:[0-9]{1,5})/#([A-Za-z0-9_-]{43,})$`)

// forkedFrom is told the thread each child is forked from: a test holds it.
var forkedFrom = func(thread int) {}

// signalled is told each signal sent to a server or its group, before it is sent: a test holds it.
var signalled = func(pid int, signal syscall.Signal) {}

// Spawner forks every child from one goroutine locked to its thread for the life of the process.
type Spawner struct {
	requests chan spawn
}

type spawn struct {
	command *exec.Cmd
	started chan error
}

// NewSpawner starts the goroutine that forks the children. It never returns, and never unlocks
// its thread: a locked goroutine that ends takes its thread with it, and the children forked from
// that thread would be sent their signal.
func NewSpawner() *Spawner {
	spawner := &Spawner{requests: make(chan spawn)}
	go func() {
		runtime.LockOSThread()
		for request := range spawner.requests {
			forkedFrom(syscall.Gettid())
			request.started <- request.command.Start()
		}
	}()
	return spawner
}

func (spawner *Spawner) start(command *exec.Cmd) error {
	started := make(chan error, 1)
	spawner.requests <- spawn{command: command, started: started}
	return <-started
}

// Options say how the server is started.
type Options struct {
	// Carrier is the absolute path of the carrier, the `sepia` beside the desktop.
	Carrier string
	// Dir is the folder the server starts in: the base the lock's folder was computed from, which
	// decides the agent directory where PI_CODING_AGENT_DIR is relative.
	Dir string
	// Environment is the desktop's own as it started, before the window set its variables: the
	// carrier replaces what node reads.
	Environment []string
	// Lock is the lock of the interface, handed as descriptor 3.
	Lock *os.File
	// Input is the read end of the one input pipe of every child: the folders of later starts,
	// written while no server runs, wait there for the next one.
	Input *os.File
	// Journal is the journal of the instance folder, opened for reading and appending: emptied at
	// each start, its tail read through this descriptor alone.
	Journal *os.File
	// Latest is the latest one-time address the server printed, cleared once it has ended.
	Latest *instance.CurrentAddress
	// AddressWaits bounds the wait for the first address: a first start extracts the store.
	AddressWaits time.Duration
	// TradeWaits bounds the trade of the code.
	TradeWaits time.Duration
	// StopWaits bounds the wait for a child told to end before its group is killed.
	StopWaits time.Duration
	// Started is told the child as soon as it is started, before its address: a supervisor that
	// quits meanwhile stops it.
	Started func(*Child)
}

// Child is the server: its origin and its key, held in memory.
type Child struct {
	Pid    int
	origin string
	key    string

	stopWaits time.Duration
	exited    chan struct{}
	state     *os.ProcessState
	once      sync.Once
	// gone is set, under mu, once the server has ended and before it is reaped: until then its pid
	// and its group's number are its own, a zombie's at worst, and no other process's.
	mu   sync.Mutex
	gone bool
}

// Origin is the server's origin, `http://127.0.0.1:<port>`.
func (child *Child) Origin() string { return child.origin }

// Key is the server's key.
func (child *Child) Key() string { return child.key }

// Exited is closed once the server has ended, its group killed and the latest address cleared.
func (child *Child) Exited() <-chan struct{} { return child.exited }

// Status is the status the server ended with once Exited is closed: -1 for one ended by a signal.
func (child *Child) Status() int {
	if child.state == nil {
		return -1
	}
	return child.state.ExitCode()
}

// Ended is a server that ended before it was ready: its status, and the tail of its journal.
type Ended struct {
	Status int
	Tail   string
}

func (ended *Ended) Error() string {
	return fmt.Sprintf("l'interface s'est arrêtée avant de donner son adresse (statut %d)", ended.Status)
}

// LockVariable is the variable the server is told its lock's descriptor by, with its one value.
var LockVariable = fmt.Sprintf("%s=%d", instance.GuiLockVariable, instance.GuiLockDescriptor)

// Command is the command the server is started with: `<carrier> self gui --desktop` in Dir, the
// desktop's environment with the lock's variable set once to 3, the lock as descriptor 3 and the
// input pipe on its input, in a process group of its own, sent SIGTERM at the desktop's death.
func Command(options Options) *exec.Cmd {
	command := exec.Command(options.Carrier, "self", "gui", "--desktop")
	command.Dir = options.Dir
	// os/exec hands a program the last value of a name an environment gives twice: the lock's
	// variable, written last, is the one the server reads, whatever the desktop inherited.
	command.Env = append(slices.Clip(options.Environment), LockVariable)
	command.Stdin = options.Input
	command.ExtraFiles = []*os.File{options.Lock}
	command.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGTERM}
	return command
}

// Start starts the server, waits for its first address and trades its code. A server that ends
// first is an *Ended; one that gives no address in time, or no key, is stopped.
func Start(spawner *Spawner, options Options) (*Child, error) {
	if !filepath.IsAbs(options.Carrier) {
		return nil, fmt.Errorf("le programme sepia n'est pas nommé par un chemin absolu : %q", options.Carrier)
	}
	// The journal is the one of this server: what the one before said is gone. It is opened to
	// append, so that its writes start again at its beginning.
	if err := options.Journal.Truncate(0); err != nil {
		return nil, fmt.Errorf("le journal de l'interface ne peut pas être vidé : %v", err)
	}
	outRead, outWrite, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	errRead, errWrite, err := os.Pipe()
	if err != nil {
		outRead.Close()
		outWrite.Close()
		return nil, err
	}
	command := Command(options)
	command.Stdout = outWrite
	command.Stderr = errWrite
	startErr := spawner.start(command)
	// The input pipe stays open: it is every child's, and the next one reads what this one left.
	outWrite.Close()
	errWrite.Close()
	if startErr != nil {
		outRead.Close()
		errRead.Close()
		return nil, fmt.Errorf("l'interface ne peut pas être lancée : %v", startErr)
	}
	child := &Child{Pid: command.Process.Pid, stopWaits: options.StopWaits, exited: make(chan struct{})}
	reading := &instance.ServerOutput{Journal: options.Journal, Latest: options.Latest, First: make(chan string, 1)}
	drained := make(chan struct{})
	var both sync.WaitGroup
	both.Add(2)
	go func() {
		defer both.Done()
		defer outRead.Close()
		reading.Read(outRead, true)
	}()
	go func() {
		defer both.Done()
		defer errRead.Close()
		reading.Read(errRead, false)
	}()
	go func() {
		both.Wait()
		close(drained)
	}()
	go func() {
		// Whatever its status, what the server left in its group ends with it, killed while the
		// server is not reaped: its group's number is then no other process's. Every signal after
		// that is refused (send), so that none reaches a process that was given the pid since.
		unreaped := endedUnreaped(child.Pid)
		if !unreaped {
			// The wait that leaves the server unreaped failed: it is reaped first, as a wait does.
			_ = command.Wait()
		}
		child.mu.Lock()
		signalled(-child.Pid, syscall.SIGKILL)
		_ = syscall.Kill(-child.Pid, syscall.SIGKILL)
		child.gone = true
		child.mu.Unlock()
		if unreaped {
			_ = command.Wait()
		}
		child.state = command.ProcessState
		// What it printed last is read before its address is forgotten: an address read after
		// would be a dead server's. A process that left the group may hold the outputs open.
		select {
		case <-drained:
		case <-time.After(time.Second):
		}
		options.Latest.Clear()
		close(child.exited)
	}()
	if options.Started != nil {
		options.Started(child)
	}
	var first string
	select {
	case first = <-reading.First:
	case <-child.exited:
		return nil, &Ended{Status: child.Status(), Tail: Tail(options.Journal)}
	case <-time.After(options.AddressWaits):
		child.Stop()
		return nil, fmt.Errorf("l'interface n'a donné aucune adresse en %s : elle est arrêtée", options.AddressWaits)
	}
	found := address.FindStringSubmatch(first)
	if found == nil {
		child.Stop()
		return nil, errors.New("l'interface a donné une adresse d'une forme inattendue : elle est arrêtée")
	}
	key, err := trade(found[1], found[2], options.TradeWaits)
	if err != nil {
		child.Stop()
		return nil, fmt.Errorf("l'interface n'a pas donné sa clé (%v) : elle est arrêtée", err)
	}
	child.origin, child.key = found[1], key
	return child, nil
}

// trade exchanges the one-time code for the key, with the server's exact Host and Origin.
func trade(origin, code string, waits time.Duration) (string, error) {
	body, _ := json.Marshal(map[string]string{"code": code})
	request, err := http.NewRequest(http.MethodPost, origin+"/api/key", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	request.Header.Set("Origin", origin)
	request.Header.Set("Content-Type", "application/json")
	timed := loopback.Client()
	timed.Timeout = waits
	answer, err := timed.Do(request)
	if err != nil {
		return "", errors.New("le serveur ne répond pas")
	}
	defer answer.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(answer.Body, 64*1024))
	if err != nil {
		return "", err
	}
	var got struct {
		Key string `json:"key"`
	}
	if answer.StatusCode != http.StatusOK || json.Unmarshal(raw, &got) != nil || got.Key == "" || strings.ContainsAny(got.Key, "\r\n") {
		return "", fmt.Errorf("statut %d", answer.StatusCode)
	}
	return got.Key, nil
}

// endedUnreaped waits until the server has ended, and leaves it unreaped (waitid with WNOWAIT).
// It answers false when that wait failed.
func endedUnreaped(pid int) bool {
	var info [128]byte // a siginfo_t
	for {
		_, _, errno := syscall.Syscall6(syscall.SYS_WAITID, 1 /* P_PID */, uintptr(pid), uintptr(unsafe.Pointer(&info[0])), syscall.WEXITED|syscall.WNOWAIT, 0, 0)
		if errno != syscall.EINTR {
			return errno == 0
		}
	}
}

// Stop ends the server: SIGTERM to it (it ends its threads, then itself), then SIGKILL to its
// process group once StopWaits has passed. A server that has already ended is sent nothing. It
// returns once the server has ended and its group been killed.
func (child *Child) Stop() {
	child.once.Do(func() {
		if !child.send(child.Pid, syscall.SIGTERM) {
			return
		}
		select {
		case <-child.exited:
			return
		case <-time.After(child.stopWaits):
		}
		child.send(-child.Pid, syscall.SIGKILL)
		child.send(child.Pid, syscall.SIGKILL)
	})
	<-child.exited
}

// send signals the server (pid) or its group (-pid) while the server has not ended: it answers
// false, and sends nothing, once it has.
func (child *Child) send(pid int, signal syscall.Signal) bool {
	child.mu.Lock()
	defer child.mu.Unlock()
	if child.gone {
		return false
	}
	signalled(pid, signal)
	_ = syscall.Kill(pid, signal)
	return true
}

// The bounds of the journal's tail a question shows: its lines, each of two rows of a dialog at
// most once folded (bridge.DialogText), so that the question with its tail fits a screen of 768
// pixels. TailWidth is in characters as the dialog shows them, what does not show as itself
// spelled out (bridge.Shown): a line of control characters takes no more of the dialog than a
// line of letters. TailLines lines take ten rows for a script of one cell a character, fifteen at
// most for a script drawn at most two cells a character (CJK, hangul, emoji), whose rows GTK
// breaks by itself.
const (
	TailBytes = 64 * 1024
	TailLines = 5
	TailWidth = 3 * bridge.MostRun / 2
)

// Tail is the end of the journal, as a question shows it: read through the descriptor the
// journal is written with, never by its name, within its last TailBytes; the text from its first
// line end on when it was cut, its last TailLines lines, each spelled out and cut at TailWidth
// characters (bridge.Shown). The journal is already written with every code cut.
func Tail(journal *os.File) string {
	info, err := journal.Stat()
	if err != nil {
		return ""
	}
	from := info.Size() - TailBytes
	if from < 0 {
		from = 0
	}
	read := make([]byte, info.Size()-from)
	n, err := journal.ReadAt(read, from)
	if err != nil && !errors.Is(err, io.EOF) {
		return ""
	}
	read = read[:n]
	if from > 0 {
		if at := bytes.IndexByte(read, '\n'); at >= 0 {
			read = read[at+1:]
		} else {
			read = nil
		}
	}
	text := strings.TrimRight(string(read), "\n")
	if text == "" {
		return ""
	}
	lines := strings.Split(text, "\n")
	if len(lines) > TailLines {
		lines = lines[len(lines)-TailLines:]
	}
	for at, line := range lines {
		lines[at] = bridge.Shown(line, TailWidth)
	}
	return strings.Join(lines, "\n")
}
