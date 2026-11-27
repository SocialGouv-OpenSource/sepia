package main

// The desktop launcher: what the .desktop entry runs (`self launch`), and the desktop action
// that ends the servers the shortcut started (`self quit`).
//
// `self launch` asks the desktop for a project folder — zenity, then kdialog — prefilled with
// the last one chosen, kept in the binary's data root. Without a picker it says so and takes
// the last folder; it never takes the home directory without having asked. It then starts the
// local interface with that folder as its starting folder, or hands the folder to the one that
// runs:
//
//   - One instance per user: the lock of `self gui` (gui.go), on
//     `<XDG_RUNTIME_DIR>/sepia/gui-<digest of the agent directory>/lock`, held by the launcher
//     for as long as it supervises the server, and handed to the server itself as descriptor 3,
//     so that the lock is held while the server lives even if the launcher is killed outright.
//     The server alone writes into the lock. A lock that cannot be taken is a server that lives:
//     the shortcut asks the launcher that supervises, over a socket of the instance folder,
//     with the folder picked (`open\t<folder>\n`, or `open\n` when the picker was cancelled),
//     and that launcher hands the folder to the server on its standard input — a proposal the
//     user accepts on the page, never a folder added — and opens the address it holds; the
//     address and the folder are said to no one. Where no launcher answers — a server started
//     in a terminal, or a launcher killed whose server kept living on the lock it was handed —,
//     the shortcut says so. The socket, its grammar and the reading of the server's output are
//     carrier/instance's, shared with the desktop application, which supervises the same lock:
//     the launcher answers `window` « pas de fenêtre », having none, and `quit` as an unknown
//     request, never holding its lock without a live server.
//   - The server's output goes to `journal` (0600) in the same folder (0700), with the code of
//     every one-time address cut: the code is the key that answers the dialogs of the
//     interface, and the journal is readable by whatever the folder's project runs. The
//     address itself lives in the launcher's memory alone. A folder or a journal that another
//     user could read is refused.
//   - The launcher stays while the server runs and forwards SIGINT and SIGTERM to it, which
//     ends the threads then the server.
//
// `self quit` walks the folders of `<XDG_RUNTIME_DIR>/sepia/` and of `<data root>/run/` — the
// per-user one, a server started in a terminal included, and the per-folder ones older
// launchers made — and ends every server whose lock names one of this user's processes that is
// the local interface: the pid is read again
// from /proc at the moment it is acted on, and anything else the lock names is left, said. A
// held lock that names no live server — the desktop between two servers — is asked to quit on
// its folder's socket (`quit\n`) first.
//
// An agent's shell can run neither word: `bash(sepia self:*)` is denied in every mode
// (extensions/permissions/index.ts), and a line that starts the carrier starts another agent
// (extensions/permissions/engine.ts, AGENT_PROGRAMS).
//
// What the user reads is French; the words of the code and of the tests are English.

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"sepia/carrier/instance"
)

// lastProject is the file of the data root that keeps the last folder the user opened.
const lastProject = "last-project"

var (
	// launchWaits bounds the wait for the first address a server prints: a first start
	// extracts the store, which takes seconds; a start that answers nothing is ended.
	launchWaits = time.Minute

	// quitWaits bounds the wait for a server to end once it is asked to. SIGTERM ends the
	// threads then the server; one that outlives it is left, said.
	quitWaits = 10 * time.Second
	quitPolls = 100 * time.Millisecond
)

// startGuiCommand is the command the launcher starts: this binary, `self gui --launched`,
// which takes a free port, starts in the folder picked and reads the folders of later
// shortcuts on its standard input.
var startGuiCommand = func(self string) *exec.Cmd { return exec.Command(self, "self", "gui", launchedWord) }

// launch is `self launch`: the word the desktop entry runs.
func launch() int {
	// The folder is asked before anything is made: a launch the user cancels leaves nothing.
	data, err := instance.DataRoot()
	if err != nil {
		return say(err.Error())
	}
	real, cancelled, err := pickFolder(data)
	if err != nil {
		return say(err.Error())
	}
	base := real
	if cancelled {
		if base, err = os.Getwd(); err != nil {
			base = "/"
		}
	}
	agent, err := instance.RealAgent(data, os.Environ(), base)
	if err != nil {
		return say("le dossier d'agent ne peut pas être lu : " + err.Error())
	}
	if cancelled {
		// A cancel makes nothing: it opens the page of the interface that runs, if one does.
		return reopenIfRunning(data, agent)
	}
	dir, err := instance.GuiFolder(data, agent, true)
	if err != nil {
		return say(err.Error())
	}
	lock, held, err := instance.TakeLock(dir, true)
	if err != nil {
		return say(err.Error())
	}
	if held {
		return reopen(dir, real)
	}
	return start(lock, dir, real, data)
}

// reopenIfRunning is what a cancelled picker does: it asks the interface that runs to open its
// page, and makes nothing where none runs.
func reopenIfRunning(data, agent string) int {
	dir, err := instance.GuiFolder(data, agent, false)
	if err == nil {
		if _, held, lockErr := instance.TakeLock(dir, false); lockErr == nil && held {
			return reopen(dir, "")
		}
	}
	fmt.Println("annulé.")
	return 0
}

// pickFolder asks the desktop for a project folder — zenity, then kdialog — prefilled with
// the last one chosen. A picker that answers 1 with nothing is a user who cancelled; anything
// else is a failure of the picker, said before the next one is asked. Without a picker it says
// so and takes the last folder; it never takes the home directory without having asked.
func pickFolder(data string) (real string, cancelled bool, err error) {
	last := readLastProject(data)
	failed := []string{}
	for _, picker := range pickers {
		program, lookErr := exec.LookPath(picker.program)
		if lookErr != nil {
			continue
		}
		out, runErr := exec.Command(program, picker.words(last)...).Output()
		if runErr != nil {
			// The picker answers 1 with nothing when the user cancels. Everything else is a
			// failure of the picker, said before the next one is asked.
			if status := instance.ExitStatus(runErr); status == 1 && len(strings.TrimSpace(string(out))) == 0 && !pickerComplained(runErr) {
				return "", true, nil
			}
			fmt.Fprintf(os.Stderr, "sepia: le sélecteur %s a échoué (%s) ; j'essaie le suivant.\n", picker.program, pickerFailure(runErr, out))
			failed = append(failed, picker.program)
			continue
		}
		folder, folderErr := instance.RealFolder(strings.TrimSpace(string(out)))
		if folderErr != nil {
			return "", false, fmt.Errorf("%s a répondu %q : %v", picker.program, truncate(strings.TrimSpace(string(out)), 200), folderErr)
		}
		return folder, false, nil
	}
	if len(failed) > 0 {
		if last == "" {
			return "", false, fmt.Errorf("le sélecteur de dossier a échoué (%s), et aucun dossier n'a été ouvert avant : je ne prends pas le dossier maison sans demander. Installez zenity ou kdialog, ou lancez `sepia self gui` dans un terminal, dans le dossier du projet", strings.Join(failed, ", "))
		}
		return "", false, fmt.Errorf("le sélecteur de dossier a échoué (%s) : je ne prends pas un autre dossier à sa place. Lancez `sepia self gui` dans un terminal, dans le dossier du projet, ou réparez le sélecteur", strings.Join(failed, ", "))
	}
	if last == "" {
		return "", false, errors.New("aucun sélecteur de dossier (zenity ou kdialog) n'a été trouvé, et aucun dossier n'a été ouvert avant : je ne prends pas le dossier maison sans demander. Installez zenity ou kdialog, ou lancez `sepia self gui` dans un terminal, dans le dossier du projet")
	}
	fmt.Printf("aucun sélecteur de dossier trouvé : j'ouvre le dernier dossier utilisé : %s\n", last)
	folder, folderErr := instance.RealFolder(last)
	if folderErr != nil {
		return "", false, fmt.Errorf("le dernier dossier utilisé ne peut pas être ouvert : %v", folderErr)
	}
	return folder, false, nil
}

// pickerComplained says whether a picker that answered 1 said, on its error output, that it
// could not work: zenity without a display answers 1 with nothing on its output, as a cancel
// does, and says "cannot open display" in a Gtk-WARNING. A Gtk-Message alone is a cancel.
func pickerComplained(err error) bool {
	var exit *exec.ExitError
	if !errors.As(err, &exit) {
		return false
	}
	for _, line := range strings.Split(string(exit.Stderr), "\n") {
		if strings.Contains(strings.ToLower(line), "cannot open display") || strings.Contains(line, "WARNING") || strings.Contains(line, "CRITICAL") {
			return true
		}
	}
	return false
}

// pickerFailure says what a picker that did not answer did: its status, and its own words.
func pickerFailure(err error, out []byte) string {
	parts := []string{}
	if said := strings.TrimSpace(string(out)); said != "" {
		parts = append(parts, "sortie : "+truncate(said, 200))
	}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		if said := strings.TrimSpace(string(exit.Stderr)); said != "" {
			parts = append(parts, "erreur : "+truncate(said, 200))
		}
	}
	parts = append(parts, err.Error())
	return strings.Join(parts, " — ")
}

// pickers are the desktop's folder pickers, in the order the launcher asks them.
var pickers = []struct {
	program string
	words   func(last string) []string
}{
	{"zenity", func(last string) []string {
		words := []string{"--file-selection", "--directory", "--title", "sepia — dossier du projet à ouvrir"}
		if last != "" {
			words = append(words, "--filename="+last+string(filepath.Separator))
		}
		return words
	}},
	{"kdialog", func(last string) []string {
		start := last
		if start == "" {
			start, _ = os.UserHomeDir()
		}
		return []string{"--getexistingdirectory", start, "--title", "sepia — dossier du projet à ouvrir"}
	}},
}

// readLastProject reads the last folder the user opened: the first line of the file the data
// root keeps. A link at the place of the file is not followed, and anything else it holds is
// ignored: the file is a comfort, not a path to what a project of a session may have planted.
func readLastProject(data string) string {
	if err := instance.DataRootFolder(data); err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le dernier dossier utilisé n'est pas lu : %v\n", err)
		return ""
	}
	file, err := os.OpenFile(filepath.Join(data, lastProject), os.O_RDONLY|instance.NoFollow|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0)
	if err != nil {
		return ""
	}
	defer file.Close()
	if info, err := file.Stat(); err != nil || !info.Mode().IsRegular() {
		return ""
	}
	body, err := readBounded(file, 4096)
	if err != nil {
		return ""
	}
	line, _, _ := strings.Cut(string(body), "\n")
	return strings.TrimSpace(line)
}

// beforeTheLastProjectIsWritten is called between the look at the last-project file and the
// write: a test puts a link there.
var beforeTheLastProjectIsWritten = func(file string) {}

// keepLastProject remembers the folder opened: a comfort, whose loss is said and changes
// nothing else. What is not a private regular file of one name at the place of the file is
// refused, said, and left as it is — its mode included —, and the write itself does not follow
// a link put there since the look.
func keepLastProject(data, real string) {
	if err := instance.DataRootFolder(data); err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le dernier dossier utilisé n'est pas retenu : %v\n", err)
		return
	}
	if err := os.MkdirAll(data, 0o700); err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le dernier dossier utilisé n'est pas retenu : %v\n", err)
		return
	}
	if err := instance.DataRootFolder(data); err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le dernier dossier utilisé n'est pas retenu : %v\n", err)
		return
	}
	file := filepath.Join(data, lastProject)
	beforeTheLastProjectIsWritten(file)
	// Opened without following a link and without waiting on a fifo, then judged by the
	// descriptor; its length is set through it, never by the name.
	written, err := instance.OpenOwn(file, os.O_WRONLY|os.O_CREATE)
	var refused *instance.NotOwn
	if errors.As(err, &refused) {
		fmt.Fprintf(os.Stderr, "sepia: le dernier dossier utilisé n'est pas retenu : %s, et il est laissé tel quel%s\n", refused.What, refused.Remedy)
		return
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le dernier dossier utilisé n'est pas retenu : %v\n", err)
		return
	}
	defer written.Close()
	if err := written.Truncate(0); err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le dernier dossier utilisé n'est pas retenu : %v\n", err)
		return
	}
	if _, err := written.WriteString(real + "\n"); err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le dernier dossier utilisé n'est pas retenu : %v\n", err)
	}
}

// readBounded reads at most limit bytes of an open file: what the launcher reads of its own
// files is a line or two, and a file that says more is not read further.
func readBounded(file *os.File, limit int64) ([]byte, error) {
	return io.ReadAll(io.LimitReader(file, limit))
}

// reopen is what a second shortcut does while the user's interface lives: it asks the
// launcher that supervises, handing it the folder picked — empty for a cancelled picker —, and
// that launcher hands the folder to the server and opens the address it holds. The address
// itself is said to no one: it is the key that answers the dialogs of the interface.
func reopen(dir, real string) int {
	short, done, err := instance.ShortSocketPath(dir)
	if err != nil {
		return say(fmt.Sprintf("une interface sepia tourne déjà, mais son dossier %s ne peut pas être ouvert : %v", dir, err))
	}
	if _, err := os.Lstat(filepath.Join(dir, instance.ReopenName)); errors.Is(err, fs.ErrNotExist) {
		// No launcher ever listened beside this lock: the server was started in a terminal.
		done()
		tellTheDesktop(terminalInstance(real))
		return 1
	}
	conn, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: short, Net: "unix"})
	done()
	if err != nil {
		fmt.Printf("une interface sepia tourne déjà, mais le lanceur qui garde son adresse ne répond plus (%v). Quittez-la — l'action « Quitter sepia » du raccourci, ou `sepia self quit` — puis relancez le raccourci.\n", err)
		return 1
	}
	defer conn.Close()
	request := "open\n"
	if real != "" {
		request = "open\t" + real + "\n"
	}
	if _, err := conn.Write([]byte(request)); err != nil {
		return say(fmt.Sprintf("une interface sepia tourne déjà, et sa réouverture n'a pas pu être demandée : %v", err))
	}
	_ = conn.SetReadDeadline(time.Now().Add(instance.ReopenWaits))
	reply, err := io.ReadAll(io.LimitReader(conn, 4096))
	if err != nil && len(reply) == 0 {
		return say(fmt.Sprintf("une interface sepia tourne déjà, et sa réouverture n'a pas répondu : %v", err))
	}
	said := strings.TrimSpace(string(reply))
	if said != "ok" {
		return say(fmt.Sprintf("une interface sepia tourne déjà, et son adresse n'a pas été rouverte : %s", truncate(said, 200)))
	}
	if real != "" {
		fmt.Println("sepia tourne déjà ; le dossier choisi est transmis à l'interface, dont la page le propose s'il peut servir, et j'ouvre la dernière adresse à usage unique.")
	} else {
		fmt.Println("sepia tourne déjà ; j'ouvre la dernière adresse à usage unique.")
	}
	return 0
}

// terminalInstance is what a shortcut says of an interface started in a terminal: it has no
// launcher to hand the folder to, and its address was printed once, in that terminal.
func terminalInstance(real string) string {
	if real == "" {
		return "une interface sepia tourne déjà, lancée dans un terminal : son adresse est dans ce terminal."
	}
	return fmt.Sprintf("une interface sepia tourne déjà, lancée dans un terminal : ajoutez %s depuis sa page (« Dossier » → tapez le chemin).", real)
}

// start starts the interface of the folder and supervises it: its output goes to the
// journal, the first address it prints is opened, and the launcher ends when it does,
// forwarding what it is given. The lock is handed to the server too, so that even a launcher
// killed outright leaves it held while the server lives. Nothing the launcher waits on can
// hold the loop below: the browser is started and reaped apart, and the output is read by
// goroutines of their own.
func start(lock *os.File, dir, real, data string) int {
	journalPath := filepath.Join(dir, instance.JournalName)
	// Judged by the descriptor before anything of it is touched: emptied once it is known to
	// be this user's private file.
	journal, err := instance.OpenPrivate(journalPath, os.O_WRONLY|os.O_CREATE)
	if err != nil {
		lock.Close()
		return say(err.Error())
	}
	defer journal.Close()
	if err := journal.Truncate(0); err != nil {
		lock.Close()
		return say(err.Error())
	}
	self, err := os.Executable()
	if err != nil {
		lock.Close()
		return say("le programme à lancer n'est pas trouvé : " + err.Error())
	}
	// The server's two outputs are pipes of the launcher's own, read to their end whatever
	// the server's exit: both go through the reading that cuts the code of an address.
	outRead, outWrite, err := os.Pipe()
	if err != nil {
		lock.Close()
		return say(err.Error())
	}
	errRead, errWrite, err := os.Pipe()
	if err != nil {
		outRead.Close()
		outWrite.Close()
		lock.Close()
		return say(err.Error())
	}
	// The folders of later shortcuts go to the server on its standard input, one line each.
	inRead, inWrite, err := os.Pipe()
	if err != nil {
		outRead.Close()
		outWrite.Close()
		errRead.Close()
		errWrite.Close()
		lock.Close()
		return say(err.Error())
	}
	defer inWrite.Close()
	// The launcher answers a second shortcut while it supervises: the address it holds is
	// opened by itself, and nothing of it is written where a process of the project reads. The
	// socket is there before the server starts: a shortcut that comes while it starts finds the
	// launcher that supervises it, its folder waits on the server's input, and its `open` waits
	// for the first address.
	latest := &instance.CurrentAddress{}
	if reopens := instance.ListenForReopens(dir); reopens != nil {
		defer func() {
			reopens.Close()
			_ = os.Remove(filepath.Join(dir, instance.ReopenName))
		}()
		go instance.ServeReopens(reopens, &instance.Supervisor{Lines: &instance.LauncherLines{Pipe: inWrite}, Open: instance.OpenLatest(latest, openerFailed)})
	}
	child := startGuiCommand(self)
	child.Dir = real
	child.Stdin = inRead
	child.Stdout = outWrite
	child.Stderr = errWrite
	child.ExtraFiles = []*os.File{lock}
	child.Env = append(instance.WithoutName(os.Environ(), guiLockVariable), fmt.Sprintf("%s=%d", guiLockVariable, guiLockDescriptor))
	// The launcher holds the lock while it supervises, and the server is handed the descriptor
	// as one of its extra files: the launcher's own descriptor keeps its close-on-exec flag,
	// so nothing else the launcher runs afterwards holds the lock.
	startErr := child.Start()
	inRead.Close()
	outWrite.Close()
	errWrite.Close()
	if startErr != nil {
		outRead.Close()
		errRead.Close()
		lock.Close()
		return say(fmt.Sprintf("l'interface de %s ne peut pas être lancée : %v", real, startErr))
	}
	// The server writes its pid into the lock itself (gui.go): one writer.
	pid := child.Process.Pid
	keepLastProject(data, real)

	// What the server prints goes to the journal with the code of every address cut, and the
	// reading of its output holds the last address itself: the code is the key that answers
	// the dialogs of the interface, and the journal is readable by whatever the folder's
	// project runs. The first address is told to the loop below without waiting.
	reading := &instance.ServerOutput{Journal: journal, Latest: latest, First: make(chan string, 1)}
	teeDone := make(chan struct{})
	go func() {
		defer close(teeDone)
		defer outRead.Close()
		reading.Read(outRead, true)
	}()
	go func() {
		defer errRead.Close()
		reading.Read(errRead, false)
	}()

	sigs := make(chan os.Signal, 2)
	signal.Notify(sigs, syscall.SIGINT, syscall.SIGTERM)
	defer signal.Stop(sigs)
	stopped := make(chan error, 1)
	go func() { stopped <- child.Wait() }()

	var openFailed atomic.Bool
	var address string
	forwarded := false
	deadline := time.Now().Add(launchWaits)
	for address == "" && !forwarded {
		select {
		case address = <-reading.First:
		case err := <-stopped:
			lock.Close()
			return endedWithoutAddress(journalPath, real, err)
		case <-sigs:
			forwarded = true
			fmt.Fprintf(os.Stderr, "sepia: j'arrête l'interface de %s\n", real)
			if err := child.Process.Signal(syscall.SIGTERM); err != nil {
				fmt.Fprintf(os.Stderr, "sepia: le serveur %d n'a pas pu être arrêté : %v\n", pid, err)
			}
		case <-time.After(time.Until(deadline)):
			lock.Close()
			return unaddressed(child, journalPath, real, stopped)
		}
	}
	if address != "" {
		// The address itself is never printed: what `self launch` writes goes to the desktop's
		// journal when the shortcut runs it, and the code is the key of the interface.
		fmt.Printf("sepia écoute pour %s : %s\n", real, instance.Redacted(address))
		if err := instance.OpenAddress(address, func(status string) {
			openFailed.Store(true)
			openerFailed(status)
		}); err != nil {
			openFailed.Store(true)
			openerFailed(err.Error())
		}
	}
	// ended is the tee's channel: nilled once it has closed, so that the select below stops
	// watching it. A select case on a nil channel never fires.
	var ended <-chan struct{} = teeDone
	for {
		select {
		case err := <-stopped:
			lock.Close()
			code := 0
			if openFailed.Load() {
				code = 1
			}
			return endOf(code, err, journalPath, real)
		case <-sigs:
			// Said once, above; the server ends the threads then itself.
			_ = child.Process.Signal(syscall.SIGTERM)
		case <-ended:
			ended = nil
			if !forwarded {
				// The output is over while the child lives: it left a process behind, and
				// what it still holds is the session. The launcher stays with it.
				_ = child.Process.Signal(syscall.SIGTERM)
			}
		}
	}
}

// endOf is the launcher's answer once the server ended: its status, and what a server that
// ended badly said.
func endOf(code int, err error, journalPath, real string) int {
	if err == nil {
		return code
	}
	if code == 0 {
		code = 1
	}
	fmt.Fprintf(os.Stderr, "sepia: l'interface de %s s'est arrêtée (%v) ; ce qu'elle dit est dans %s\n", real, err, journalPath)
	return code
}

// endedWithoutAddress is what the launcher says when the server ended before it printed an
// address: the last of what it said, and nothing opened.
func endedWithoutAddress(journalPath, real string, err error) int {
	said := fmt.Sprintf("l'interface de %s ne s'est pas lancée (%v) ; dernières lignes de %s :\n%s", real, err, journalPath, tail(journalPath, 5))
	return say(said)
}

// unaddressed ends a server that printed nothing within the wait given to it, and says so.
func unaddressed(child *exec.Cmd, journalPath, real string, stopped chan error) int {
	_ = child.Process.Signal(syscall.SIGTERM)
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if child.Process.Signal(syscall.Signal(0)) != nil {
			return endedWithoutAddress(journalPath, real, <-stopped)
		}
		time.Sleep(instance.LaunchPolls)
	}
	_ = child.Process.Kill()
	return endedWithoutAddress(journalPath, real, <-stopped)
}

// tail reads the last lines of a file, for what a refusal says of a server that did not start.
func tail(path string, most int) string {
	body, err := os.ReadFile(path)
	if err != nil {
		return "(illisible : " + err.Error() + ")"
	}
	lines := strings.Split(strings.TrimRight(string(body), "\n"), "\n")
	if len(lines) > most {
		lines = lines[len(lines)-most:]
	}
	return strings.Join(lines, "\n")
}

// tellTheDesktop is how a launcher started by the desktop says what went wrong: a dialog of
// zenity, else a notification, else its error output alone. A variable, since a test reads it.
var tellTheDesktop = func(text string) {
	fmt.Fprintf(os.Stderr, "sepia: %s\n", text)
	for _, shown := range [][]string{{"zenity", "--error", "--no-markup", "--text", text}, {"notify-send", "sepia", text}} {
		program, err := exec.LookPath(shown[0])
		if err != nil {
			continue
		}
		notice := exec.Command(program, shown[1:]...)
		if notice.Start() == nil {
			go func() { _ = notice.Wait() }()
			return
		}
	}
}

// openerFailed says that the browser could not open the address, in words of the launcher's
// own: never the address, never what the opener said of it, and no folder.
func openerFailed(why string) {
	tellTheDesktop(fmt.Sprintf("l'ouverture par xdg-open a échoué (%s) : l'interface sepia tourne, mais le navigateur ne l'a pas ouverte. Quittez sepia (l'action « Quitter sepia » du raccourci), puis lancez `sepia self gui` dans un terminal, dans le dossier du projet : il y affiche l'adresse à ouvrir.", why))
}

// quit is `self quit`: the desktop action. It ends every interface of this user's — the one
// the shortcut started, one started in a terminal, and the per-folder ones older launchers
// started —, and nothing else, and answers 1 when something live was left.
func quit() int {
	places := []string{}
	if root := os.Getenv("XDG_RUNTIME_DIR"); root != "" && filepath.IsAbs(root) {
		places = append(places, filepath.Join(root, "sepia"))
	} else if root != "" {
		fmt.Fprintf(os.Stderr, "sepia: XDG_RUNTIME_DIR est %s, qui n'est pas un chemin absolu : il n'est pas parcouru.\n", root)
	}
	if data, err := instance.DataRoot(); err == nil {
		places = append(places, filepath.Join(data, "run"))
	}
	left, seen := 0, false
	for _, apps := range places {
		info, err := os.Lstat(apps)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		seen = true
		if err != nil {
			fmt.Fprintf(os.Stderr, "sepia: %v\n", err)
			left++
			continue
		}
		if !info.IsDir() {
			fmt.Fprintf(os.Stderr, "sepia: %s n'est pas un dossier : rien n'y est quitté.\n", apps)
			left++
			continue
		}
		if info.Mode().Perm()&0o077 != 0 {
			fmt.Fprintf(os.Stderr, "sepia: %s est accessible au-delà de son propriétaire (mode %04o) : les serveurs sont quittés tel quel, et rien d'autre n'y est touché.\n", apps, info.Mode().Perm())
		}
		entries, err := os.ReadDir(apps)
		if err != nil {
			fmt.Fprintf(os.Stderr, "sepia: %v\n", err)
			left++
			continue
		}
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			left += endOfOne(filepath.Join(apps, entry.Name()))
		}
	}
	if !seen {
		fmt.Println("rien à quitter : aucune interface n'a été lancée.")
		return 0
	}
	if left > 0 {
		fmt.Fprintf(os.Stderr, "sepia: %d instance(s) n'ont pas été quittées, dites ci-dessus pourquoi.\n", left)
		return 1
	}
	return 0
}

// endOfOne ends the server an instance folder's lock names, and answers 1 when something
// live was left there. A held lock that names no live server of this user's — no pid, one
// that ended, one that is no interface or another user's — is a supervisor that keeps the lock
// between two servers, as the desktop does while it starts one and once one ended: it is asked to
// quit on the folder's socket first (`askedToQuit`), and what follows is said only where it does
// not answer "ok". A live server is ended by SIGTERM, and its supervisor ends with it.
func endOfOne(dir string) int {
	lockPath := filepath.Join(dir, instance.LockName)
	if _, err := os.Lstat(lockPath); errors.Is(err, fs.ErrNotExist) {
		return 0
	} else if err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le verrou %s ne peut pas être regardé : %v\n", lockPath, err)
		return 1
	}
	// Read through the descriptor it was judged by: a fifo or a device at the place of the
	// lock does not hold quit, and a lock says a pid and a folder, a few bytes.
	held, err := instance.OpenPrivate(lockPath, os.O_RDONLY)
	if err != nil {
		fmt.Fprintf(os.Stderr, "sepia: le verrou %s ne peut pas être lu : %v\n", lockPath, err)
		return 1
	}
	body, err := readBounded(held, 8192)
	if err != nil {
		held.Close()
		fmt.Fprintf(os.Stderr, "sepia: le verrou %s ne peut pas être lu : %v\n", lockPath, err)
		return 1
	}
	// A lock nobody holds names a server that ended — killed, out of memory, a start that failed
	// after it wrote its pid —: the pid it says may be another process's by now, and nothing is sent.
	free := instance.Flock(int(held.Fd()), syscall.LOCK_SH|syscall.LOCK_NB) == nil
	held.Close()
	if free {
		fmt.Printf("déjà terminé : %s (le verrou n'est plus tenu)\n", lockPath)
		return 0
	}
	lines := strings.Split(strings.TrimRight(string(body), "\n"), "\n")
	where := lockPath
	if len(lines) > 1 && strings.TrimSpace(lines[1]) != "" {
		where = strings.TrimSpace(lines[1])
	}
	// leave is every way out of a held lock that names no live server of this user's: its
	// supervisor is asked to quit, and what quit leaves is said where it does not.
	leave := func(code int, out *os.File, said string) int {
		if askedToQuit(dir, where) {
			return 0
		}
		fmt.Fprint(out, said)
		return code
	}
	pid, err := strconv.Atoi(strings.TrimSpace(lines[0]))
	if err != nil || pid <= 0 {
		return leave(1, os.Stderr, fmt.Sprintf("sepia: le verrou %s ne dit pas de pid (%q) : je n'y touche pas.\n", lockPath, truncate(lines[0], 80)))
	}
	// Known limit, deferred: what follows reads the pid from /proc and signals by number, so a
	// pid taken by another process between the reads and the signal would be signalled
	// unjudged. A pidfd (pidfd_open, pidfd_send_signal) names the process instead of the
	// number, and would close that gap; deferred to the round that touches `self quit` again.
	if !alive(pid) {
		return leave(0, os.Stdout, fmt.Sprintf("déjà terminé : %s (pid %d)\n", where, pid))
	}
	cmdline, err := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", pid))
	if err != nil {
		// It ended between the look and this read, or what it is cannot be read: whose it is
		// is said by its owner, as far as the kernel tells it.
		if uid, ok := processUid(pid); ok && uid != os.Getuid() {
			return leave(1, os.Stderr, fmt.Sprintf("sepia: je n'y touche pas : le pid %d que le verrou %s nomme n'est pas de cet utilisateur.\n", pid, lockPath))
		}
		// Neither its command line nor its owner can be read: the kernel is asked again, and
		// only a pid that is gone is said to be over. /proc mounted with hidepid hides another
		// user's process, which the kernel answers EPERM of.
		switch probe := signalProbe(pid); probe {
		case syscall.ESRCH:
			return leave(0, os.Stdout, fmt.Sprintf("déjà terminé : %s (pid %d)\n", where, pid))
		case syscall.EPERM:
			return leave(1, os.Stderr, fmt.Sprintf("sepia: je n'y touche pas : le pid %d que le verrou %s nomme n'est pas de cet utilisateur.\n", pid, lockPath))
		default:
			return leave(1, os.Stderr, fmt.Sprintf("sepia: je n'y touche pas : le pid %d que le verrou %s nomme vit, et ce qu'il est ne peut pas être lu (%v).\n", pid, lockPath, err))
		}
	}
	if !looksLikeSepiaServer(strings.Split(string(cmdline), "\x00")) {
		return leave(1, os.Stderr, fmt.Sprintf("sepia: je n'y touche pas : le pid %d que le verrou %s nomme n'est pas une interface sepia (%s).\n", pid, lockPath, truncate(strings.Join(strings.Fields(strings.ReplaceAll(string(cmdline), "\x00", " ")), " "), 120)))
	}
	if uid, ok := processUid(pid); !ok || uid != os.Getuid() {
		return leave(1, os.Stderr, fmt.Sprintf("sepia: je n'y touche pas : le pid %d que le verrou %s nomme n'est pas de cet utilisateur.\n", pid, lockPath))
	}
	// A live server of this user's: SIGTERM ends its threads, then the server, and its
	// supervisor ends with it. No `quit` is sent: the browser launcher has none.
	fmt.Printf("sepia quitte : %s (pid %d)\n", where, pid)
	if err := syscall.Kill(pid, syscall.SIGTERM); err != nil {
		return leave(0, os.Stdout, fmt.Sprintf("déjà terminé : %s (pid %d)\n", where, pid))
	}
	deadline := time.Now().Add(quitWaits)
	for {
		if !alive(pid) {
			fmt.Printf("terminé : %s (pid %d)\n", where, pid)
			return 0
		}
		if time.Now().After(deadline) {
			fmt.Fprintf(os.Stderr, "sepia: l'interface %s (pid %d) ne s'est pas terminée en %s : je la laisse.\n", where, pid, quitWaits)
			return 1
		}
		time.Sleep(quitPolls)
	}
}

// askedToQuit sends `quit` on the socket of an instance folder, with the checks a second
// shortcut dials it with (`reopen`): the desktop answers it by stopping a server if it has one,
// letting go of the lock and ending, and says "ok" before it ends. It answers whether the
// supervisor said "ok"; no socket, a connection refused or another answer — the browser
// launcher's refusal — leave what quit says otherwise.
func askedToQuit(dir, where string) bool {
	if _, err := os.Lstat(filepath.Join(dir, instance.ReopenName)); err != nil {
		return false
	}
	short, done, err := instance.ShortSocketPath(dir)
	if err != nil {
		return false
	}
	conn, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: short, Net: "unix"})
	done()
	if err != nil {
		return false
	}
	defer conn.Close()
	if _, err := conn.Write([]byte("quit\n")); err != nil {
		return false
	}
	_ = conn.SetReadDeadline(time.Now().Add(instance.ReopenWaits))
	reply, _ := io.ReadAll(io.LimitReader(conn, 4096))
	if strings.TrimSpace(string(reply)) != "ok" {
		return false
	}
	fmt.Printf("terminé : %s (son superviseur a quitté)\n", where)
	return true
}

// signalProbe is how a pid is asked whether it runs. A variable, since a test answers for the
// kernel: EPERM is what the kernel says of a live process this user may not signal.
var signalProbe = func(pid int) error { return syscall.Kill(pid, syscall.Signal(0)) }

// alive says whether a process still runs: EPERM is a live process this user may not signal,
// not one that is gone. The pid may have been taken by another process since the lock was
// written: what the pid names is looked at again before it is acted on, in
// looksLikeSepiaServer, and only this user's is ended.
func alive(pid int) bool {
	switch err := signalProbe(pid); err {
	case nil, syscall.EPERM:
		return true
	default:
		return false
	}
}

// looksLikeSepiaServer says whether a command line is the one the local interface has when
// it runs: the node of a store, on gui/server.ts of that store's package. launch_test.go
// holds it against what runGui starts.
func looksLikeSepiaServer(cmdline []string) bool {
	for len(cmdline) > 0 && cmdline[len(cmdline)-1] == "" {
		cmdline = cmdline[:len(cmdline)-1]
	}
	return len(cmdline) >= 2 && filepath.Base(cmdline[0]) == "node" && strings.HasSuffix(cmdline[1], "/gui/server.ts")
}

// processUid is who owns a process: what quit is asked to end must be this user's. A
// variable, since a test puts another owner under a pid of its own.
var processUid = uidOf

// uidOf reads the real uid of a process from /proc: what quit is asked to end must be this
// user's.
func uidOf(pid int) (int, bool) {
	body, err := os.ReadFile(fmt.Sprintf("/proc/%d/status", pid))
	if err != nil {
		return 0, false
	}
	for _, line := range strings.Split(string(body), "\n") {
		if fields := strings.Fields(line); len(fields) >= 2 && fields[0] == "Uid:" {
			value, err := strconv.Atoi(fields[1])
			if err != nil {
				return 0, false
			}
			return value, true
		}
	}
	return 0, false
}
