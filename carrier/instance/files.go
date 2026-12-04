package instance

// The files of an instance folder, kept for the user alone: a folder or a file judged by what it
// is before anything of it is touched, and the lock taken without waiting.

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

// ExitStatus is the status a program ended with, and -1 where it did not end: what it is that
// failed, when a picker does not answer.
func ExitStatus(err error) int {
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		return exit.ExitCode()
	}
	return -1
}

// RealFolder checks what a picker or the last-project file answered: an existing directory,
// named by the path the kernel reaches. A link to a folder is that folder.
func RealFolder(folder string) (string, error) {
	if folder == "" {
		return "", Error("carrier.noFolder", nil)
	}
	absolute, err := filepath.Abs(folder)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(absolute)
	if err != nil {
		return "", WrappedError("carrier.folderCannotOpen", map[string]any{"value1": folder, "value2": err}, err)
	}
	if !info.IsDir() {
		return "", Error("carrier.notFolder", map[string]any{"value1": folder})
	}
	return filepath.EvalSymlinks(absolute)
}

// BetweenTheLooks is called between the making of an instance folder and the look at it
// again: a test makes the folder loose there.
var BetweenTheLooks = func(dir string) {}

// PrivateFolder refuses what is not a private folder: a link leads elsewhere, and a bit for
// the group or the others would give the one-time addresses of the journal away. What is not
// there is nothing yet.
func PrivateFolder(path string) error {
	info, err := os.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return privateKind(path, info, true)
}

// DataRootFolder refuses a data root that is not a private folder, as PrivateFolder does, but
// follows a link at its place and judges what it leads to: the data root is where the user keeps
// their data, which may be moved to another disk and linked back, and the carrier follows such a
// link for its stores (carrier/hold.go). What is not there is nothing yet.
func DataRootFolder(path string) error {
	info, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return privateKind(path, info, true)
}

func privateKind(path string, info fs.FileInfo, folder bool) error {
	what := Error("carrier.fileKind", nil)
	chmod := "chmod 600"
	if folder {
		what = Error("carrier.folderKind", nil)
		chmod = "chmod 700"
	}
	if info.Mode()&fs.ModeSymlink != 0 {
		return Error("carrier.privateLink", map[string]any{"value1": path, "value2": what})
	}
	if folder && !info.IsDir() || !folder && !info.Mode().IsRegular() {
		return Error("carrier.privateWrongKind", map[string]any{"value1": path, "value2": what})
	}
	if info.Mode().Perm()&0o077 != 0 {
		return Error("carrier.privateLoose", map[string]any{"value1": path, "value2": fmt.Sprintf("%04o", info.Mode().Perm()), "value3": chmod, "value4": path})
	}
	return nil
}

// OpenPrivate opens a file the launcher keeps for the user, and judges it by the descriptor it
// opened (`openOwn`); what it refuses is left as it is, and nothing is started.
func OpenPrivate(path string, flags int) (*os.File, error) {
	file, err := OpenOwn(path, flags)
	var refused *NotOwn
	if errors.As(err, &refused) {
		return nil, WrappedError("carrier.privateStopped", map[string]any{"value1": refused.parts["what"], "value2": refused.parts["remedy"]}, refused)
	}
	return file, err
}

// NotOwn is a file OpenOwn refuses: what it is, and what gives it back to the user.
type NotOwn struct {
	What, Remedy string
	parts        map[string]any
}

func (refused *NotOwn) Error() string {
	if refused.parts == nil {
		return refused.What + refused.Remedy
	}
	return ProcessText("carrier.notOwn", refused.parts)
}
func (refused *NotOwn) Unwrap() error {
	if refused.parts == nil {
		return nil
	}
	return Error("carrier.notOwn", refused.parts)
}

func notOwn(what, remedy string, params map[string]any) *NotOwn {
	explanation := Error(what, params)
	var fix any = ""
	if remedy != "" {
		fix = Error(remedy, params)
	}
	return &NotOwn{What: explanation.Error(), Remedy: fmt.Sprint(fix), parts: map[string]any{"what": explanation, "remedy": fix}}
}

// OpenOwn opens a file the launcher keeps for the user, and judges it by the descriptor it
// opened: a link at its place is not followed, a fifo or a device does not block the open, and
// what is not a regular file of this user's alone, under this one name, is refused (*notOwn). A
// second name (a hard link) makes another file the one written: a key of ~/.ssh, a .bashrc.
// Nothing is changed by the name: a mode or a length is set through the descriptor.
func OpenOwn(path string, flags int) (*os.File, error) {
	file, err := os.OpenFile(path, flags|NoFollow|syscall.O_NONBLOCK|syscall.O_CLOEXEC, 0o600)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return nil, err
	}
	var refused *NotOwn
	switch held, _ := info.Sys().(*syscall.Stat_t); {
	case !info.Mode().IsRegular():
		refused = notOwn("carrier.notRegular", "", map[string]any{"value1": path})
	// A second name is said before a mode: `chmod` on this name would change the other name's file.
	case held == nil || held.Nlink != 1:
		links := uint64(0)
		if held != nil {
			links = uint64(held.Nlink)
		}
		refused = notOwn("carrier.hardLinked", "carrier.removeName", map[string]any{"value1": path, "value2": links})
	case info.Mode().Perm()&0o077 != 0:
		refused = notOwn("carrier.looseFile", "carrier.chmodFile", map[string]any{"value1": path, "value2": fmt.Sprintf("%04o", info.Mode().Perm())})
	}
	if refused != nil {
		file.Close()
		return nil, refused
	}
	return file, nil
}

// TakeLock opens the lock of an instance folder and takes it without waiting. held says
// whether the lock is held: one another process holds is an interface of this user's that
// lives. Without `create`, a lock that is not there is one nobody holds.
func TakeLock(dir string, create bool) (lock *os.File, held bool, err error) {
	lockPath := filepath.Join(dir, LockName)
	flags := os.O_RDWR
	if create {
		flags |= os.O_CREATE
	}
	lock, err = OpenPrivate(lockPath, flags)
	if !create && errors.Is(err, fs.ErrNotExist) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	switch err := Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err {
	case nil:
		return lock, false, nil
	case syscall.EWOULDBLOCK:
		lock.Close()
		return nil, true, nil
	default:
		lock.Close()
		return nil, false, err
	}
}

// Flock takes or lets go of a lock (flock) on a descriptor, asked again when a signal cuts the
// call.
func Flock(fd, how int) error {
	for {
		err := syscall.Flock(fd, how)
		if err != syscall.EINTR {
			return err
		}
	}
}
