// Package instance is what the supervisors of the user's interface share: the carrier's
// launcher (`sepia self launch`), `sepia self gui`, and the desktop application. It holds the
// folder of an instance and its lock, the reading of the server's output, the socket of
// reopening and its grammar, and the data root they are found from. The carrier and the desktop
// import it; nothing of it is copied.
//
// What the user reads is French; the words of the code and of the tests are English.
package instance

import (
	"regexp"
	"syscall"
	"time"
)

// The files of an instance folder.
const (
	JournalName = "journal"
	LockName    = "lock"
	ReopenName  = "reopen"

	// NoFollow keeps a write or a read from going through a link put at the place of a file
	// the launcher keeps for the user.
	NoFollow = syscall.O_NOFOLLOW

	// maxLine is what a line of the server's output may hold before it is said cut: a bound
	// keeps one line of a thread's log from filling the memory of the launcher, and the rest
	// of the output is read all the same.
	maxLine = 1 << 20

	// oPath is Linux's O_PATH (the same on x86 and arm), which the syscall package does not
	// name: a descriptor that opens nothing, through which a path is looked up.
	oPath = 0x200000
)

const (
	// GuiLockVariable names the descriptor a supervisor hands its lock to `self gui` as;
	// GuiLockDescriptor is the only value it takes.
	GuiLockVariable   = "SEPIA_GUI_LOCK_FD"
	GuiLockDescriptor = 3

	// GuiFolderPrefix starts the name of the folder of a user's interface, beside the
	// per-folder instances older launchers made.
	GuiFolderPrefix = "gui-"
)

var (
	// SepiaAddress is a one-time address of the local interface, as gui/server.ts prints it:
	// the origin it listens on, and the code a page trades once for its key. Its test holds the
	// shape against the source of the server.
	SepiaAddress = regexp.MustCompile(`^http://127\.0\.0\.1:[0-9]+/#[A-Za-z0-9_-]+$`)

	// LaunchPolls is how often a wait on the server's address looks again.
	LaunchPolls = 100 * time.Millisecond

	// ReopenWaits bounds what a second shortcut waits for the supervisor: the one that keeps
	// the address answers, or the shortcut gives up and says where it stands.
	ReopenWaits = 10 * time.Second
)

// What a second start asks the supervisor, and what the supervisor hands the server: one line
// each, of a folder of at most MaxFolder bytes.
const (
	// maxReopenRequest bounds what the supervisor reads of a second start: `window\t`, a path,
	// a line end.
	maxReopenRequest = 4110
	// MaxFolder bounds the path a request names, as the server bounds a typed path.
	MaxFolder = 4096
	// UnknownRequest, RefusedFolder and NoWindow are the supervisor's fixed answers to a
	// request it does not take: never the request itself. NoWindow is the browser launcher's
	// answer to `window`: it has no window to raise.
	UnknownRequest = "demande inconnue"
	RefusedFolder  = "dossier refusé"
	NoWindow       = "pas de fenêtre"
)
