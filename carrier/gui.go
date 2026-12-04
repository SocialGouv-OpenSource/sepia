package main

// `self gui`: the local interface, one per agent directory.
//
// A start takes a lock (flock) on `<XDG_RUNTIME_DIR>/sepia/gui-<digest>/lock`, the digest the
// sha256 of the agent directory's real path, read as the server reads it (carrier/instance,
// `RealAgent`) — the directory the server's own hold is kept in (`<agent>/sepia/holds/server`, gui/sessions.ts
// `holdServer`), so that one agent directory has one interface whoever starts it. Without
// XDG_RUNTIME_DIR the folder is `<data root>/run/gui-<digest>/`. The lock is taken before the
// store is touched, and its descriptor is kept across the exec into the store's node, as the
// store's hold is: the lock is held as long as the server lives, whatever ends it. A second
// start in the same folder of locks finds it held and is refused with 1, naming the pid that
// holds it; one under another XDG_RUNTIME_DIR or data root takes a lock of its own, and its
// server is the one refused, by the server's hold, once the store is verified and held.
//
// The launcher (`self launch`) takes the same lock first, and hands its open file description
// to the `self gui` it starts as descriptor 3, with SEPIA_GUI_LOCK_FD=3: that start checks that
// descriptor 3 is the lock file of its folder, takes the lock on it (the same description), and
// drops the variable before the exec. The start alone writes `pid\nagent\n` into the lock — the
// pid it keeps across the exec, which `self quit` reads — through the descriptor, at offset 0
// then cut to its length: one writer, whoever took the lock first.

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"

	"sepia/carrier/instance"
)

const (
	// launchedWord is the internal word the launcher starts `self gui` with: the server then
	// reads the folders the launcher hands it on its standard input.
	launchedWord = "--launched"

	// desktopWord is the internal word the desktop application starts `self gui` with: a free
	// port and the launcher's lines read, as under launchedWord, and no starting folder — the
	// draft takes the folder used last, the desktop being started from no project.
	desktopWord = "--desktop"

	// guiLockVariable names the descriptor the launcher hands its lock as; guiLockDescriptor is
	// the only value it takes. Both are the shared ones (carrier/instance): the desktop hands
	// its lock the same way.
	guiLockVariable   = instance.GuiLockVariable
	guiLockDescriptor = instance.GuiLockDescriptor
)

// guiCommand leaves the outer grammar unchanged: only self gui belongs to this path.
func guiCommand(chosen Selection) bool {
	return chosen.Own && len(chosen.Rest) > 0 && chosen.Rest[0] == "gui"
}

// guiLaunched says whether the launcher started this `self gui`.
func guiLaunched(chosen Selection) bool {
	return len(chosen.Rest) == 2 && chosen.Rest[1] == launchedWord
}

// guiDesktop says whether the desktop application started this `self gui`.
func guiDesktop(chosen Selection) bool {
	return len(chosen.Rest) == 2 && chosen.Rest[1] == desktopWord
}

// guiPort validates before the payload, data root or defaults are touched. The internal words
// stand alone: beside --port, beside each other or twice, they are refused.
func guiPort(chosen Selection) (string, error) {
	if chosen.selectsSystem() {
		return "", instance.Error("carrier.guiEmbedded", map[string]any{"value1": chosen.Mode})
	}
	words := chosen.Rest
	if len(words) == 1 || guiLaunched(chosen) || guiDesktop(chosen) {
		return "0", nil
	}
	usage := instance.Error("carrier.guiUsage", nil)
	if len(words) != 3 || words[1] != "--port" || words[2] == "" {
		return "", usage
	}
	for _, char := range words[2] {
		if char < '0' || char > '9' {
			return "", usage
		}
	}
	port, err := strconv.ParseUint(words[2], 10, 16)
	if err != nil {
		return "", usage
	}
	return strconv.FormatUint(port, 10), nil
}

// runGui becomes the store's Node. The directory hold and the user's lock belong to this
// process across exec; every later thread re-enters the carrier and takes an independent hold.
func runGui(chosen Selection, data, store string, hold *storeHold, gui *guiHold) error {
	port, err := guiPort(chosen)
	if err != nil {
		return err
	}
	if gui == nil {
		return instance.Error("carrier.guiLockNotHeld", nil)
	}
	launcher, err := os.Executable()
	if err != nil {
		return err
	}
	launcher, err = filepath.EvalSymlinks(launcher)
	if err != nil {
		return err
	}
	program := storeNode(store)
	argv := []string{program, filepath.Join(storePackage(store), "gui", "server.ts"), "--launcher", launcher, "--package-root", storePackage(store), "--port", port}
	if guiLaunched(chosen) {
		argv = append(argv, launchedWord)
	}
	if guiDesktop(chosen) {
		argv = append(argv, desktopWord)
	}
	if err := hold.keepAcrossExec(); err != nil {
		return err
	}
	if err := gui.keepAcrossExec(); err != nil {
		return err
	}
	return syscall.Exec(program, argv, environment(data, store, os.Environ()))
}

// guiHold is the lock of the user's interface, held as long as its descriptor is open.
type guiHold struct{ file *os.File }

// holdGui takes the lock of the user's interface for a `self gui` start, before anything of
// the store is touched, and writes into it the pid that will be the server's and the agent
// directory. A lock another process holds is an interface that runs: the start is refused
// with 1, and says where to add the folder instead.
func holdGui(data string) (*guiHold, error) {
	handed := os.Getenv(guiLockVariable)
	// The variable is the launcher's word to this start alone: nothing the server starts sees it.
	os.Unsetenv(guiLockVariable)
	cwd, err := os.Getwd()
	if err != nil {
		return nil, failed(78, instance.ProcessText("carrier.startFolderUnreadable", map[string]any{"value1": err}))
	}
	start, err := filepath.EvalSymlinks(cwd)
	if err != nil {
		return nil, failed(78, instance.ProcessText("carrier.startFolderUnreadable", map[string]any{"value1": err}))
	}
	agent, err := instance.RealAgent(data, os.Environ(), start)
	if err != nil {
		return nil, failed(78, instance.ProcessText("carrier.agentUnreadable", map[string]any{"value1": err}))
	}
	dir, err := instance.GuiFolder(data, agent, true)
	if err != nil {
		return nil, failed(78, err.Error())
	}
	lockPath := filepath.Join(dir, instance.LockName)
	var lock *os.File
	if handed != "" {
		lock, err = handedLock(handed, lockPath)
		if err != nil {
			return nil, failed(2, err.Error())
		}
	} else {
		lock, err = instance.OpenPrivate(lockPath, os.O_RDWR|os.O_CREATE)
		if err != nil {
			return nil, failed(78, err.Error())
		}
		switch err := instance.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err {
		case nil:
		case syscall.EWOULDBLOCK:
			pid := holderOf(lock)
			lock.Close()
			return nil, failed(1, anotherInterface(pid, agent, start))
		default:
			lock.Close()
			return nil, failed(78, instance.ProcessText("carrier.lockCannotTake", map[string]any{"value1": lockPath, "value2": err}))
		}
	}
	if err := writeHolder(lock, os.Getpid(), agent); err != nil {
		lock.Close()
		return nil, failed(78, instance.ProcessText("carrier.lockCannotDescribe", map[string]any{"value1": lockPath, "value2": err}))
	}
	return &guiHold{lock}, nil
}

// handedLock takes the lock the launcher handed as a descriptor: only descriptor 3, only the
// lock file of the user's folder — by its device and inode —, and the lock taken on it, which
// succeeds on the launcher's own description and on no other.
func handedLock(handed, lockPath string) (*os.File, error) {
	if handed != strconv.Itoa(guiLockDescriptor) {
		return nil, instance.Error("carrier.lockDescriptor", map[string]any{"value1": guiLockVariable, "value2": fmt.Sprintf("%q", handed), "value3": guiLockDescriptor})
	}
	var held syscall.Stat_t
	if err := syscall.Fstat(guiLockDescriptor, &held); err != nil {
		return nil, instance.Error("carrier.handedLockClosed", map[string]any{"value1": err})
	}
	named, err := os.Lstat(lockPath)
	if err != nil {
		return nil, instance.Error("carrier.handedLockMissing", map[string]any{"value1": lockPath, "value2": err})
	}
	if !named.Mode().IsRegular() || !isHeld(named, guiLockDescriptor) {
		return nil, instance.Error("carrier.handedLockWrong", map[string]any{"value1": guiLockDescriptor, "value2": lockPath})
	}
	if err := instance.Flock(guiLockDescriptor, syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return nil, instance.Error("carrier.handedLockNotOwned", map[string]any{"value1": lockPath, "value2": err})
	}
	syscall.CloseOnExec(guiLockDescriptor)
	return os.NewFile(guiLockDescriptor, lockPath), nil
}

// writeHolder writes `pid\nagent\n` into the lock through its descriptor: at offset 0, then the
// file cut to that length. Only the start that holds the lock writes it.
func writeHolder(lock *os.File, pid int, agent string) error {
	body := fmt.Sprintf("%d\n%s\n", pid, agent)
	if _, err := syscall.Pwrite(int(lock.Fd()), []byte(body), 0); err != nil {
		return err
	}
	return syscall.Ftruncate(int(lock.Fd()), int64(len(body)))
}

// holderOf is the pid a held lock names, or 0 when it names none yet.
func holderOf(lock *os.File) int {
	body := make([]byte, 64)
	n, _ := syscall.Pread(int(lock.Fd()), body, 0)
	if n <= 0 {
		return 0
	}
	first, _, _ := strings.Cut(string(body[:n]), "\n")
	pid, err := strconv.Atoi(strings.TrimSpace(first))
	if err != nil || pid <= 0 {
		return 0
	}
	return pid
}

// anotherInterface is what a second `self gui` says: the interface that runs for the agent
// directory — in the browser, a terminal or the desktop application, whichever holds the lock —,
// and how to add the folder it was started in to it.
func anotherInterface(pid int, agent, start string) string {
	who := instance.ProcessText("carrier.unknownPid", nil)
	if pid > 0 {
		who = "pid " + strconv.Itoa(pid)
	}
	return instance.ProcessText("carrier.anotherInterface", map[string]any{"value1": agent, "value2": who, "value3": start})
}

// keepAcrossExec lets the descriptor of the lock go on into the server the carrier becomes.
func (h *guiHold) keepAcrossExec() error {
	if _, _, errno := syscall.Syscall(syscall.SYS_FCNTL, h.file.Fd(), syscall.F_SETFD, 0); errno != 0 {
		return instance.WrappedError("carrier.lockCannotHand", map[string]any{"value1": errno}, errno)
	}
	return nil
}

func (h *guiHold) release() { h.file.Close() }
