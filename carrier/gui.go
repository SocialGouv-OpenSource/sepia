package main

// `self gui`: the local interface, one per agent directory.
//
// A start takes a lock (flock) on `<XDG_RUNTIME_DIR>/sepia/gui-<digest>/lock`, the digest the
// sha256 of the agent directory's real path, read as the server reads it (`agentAsWritten`) —
// the directory the server's own hold is kept in (`<agent>/sepia/holds/server`, gui/sessions.ts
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
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"unicode/utf8"
)

const (
	// launchedWord is the internal word the launcher starts `self gui` with: the server then
	// reads the folders the launcher hands it on its standard input.
	launchedWord = "--launched"

	// guiLockVariable names the descriptor the launcher hands its lock as; guiLockDescriptor is
	// the only value it takes.
	guiLockVariable   = "SEPIA_GUI_LOCK_FD"
	guiLockDescriptor = 3

	// guiFolderPrefix starts the name of the folder of a user's interface, beside the
	// per-folder instances older launchers made.
	guiFolderPrefix = "gui-"
)

// guiCommand leaves the outer grammar unchanged: only self gui belongs to this path.
func guiCommand(chosen Selection) bool {
	return chosen.Own && len(chosen.Rest) > 0 && chosen.Rest[0] == "gui"
}

// guiLaunched says whether the launcher started this `self gui`.
func guiLaunched(chosen Selection) bool {
	return len(chosen.Rest) == 2 && chosen.Rest[1] == launchedWord
}

// guiPort validates before the payload, data root or defaults are touched.
func guiPort(chosen Selection) (string, error) {
	if chosen.selectsSystem() {
		return "", fmt.Errorf("self gui exige --pi=embedded ; le mode --pi=%s est refusé", chosen.Mode)
	}
	words := chosen.Rest
	if len(words) == 1 || guiLaunched(chosen) {
		return "0", nil
	}
	usage := fmt.Errorf("usage : sepia self gui [--port N], avec N entre 0 et 65535")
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
		return errors.New("the lock of the user's interface is not held")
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
	if err := hold.keepAcrossExec(); err != nil {
		return err
	}
	if err := gui.keepAcrossExec(); err != nil {
		return err
	}
	return syscall.Exec(program, argv, environment(data, store, os.Environ()))
}

// realAgent is the agent directory the server takes, by its real path (`agentAsWritten`). A
// part that is not there yet is kept as written behind the deepest folder that is, made real:
// the server makes the folder before it takes its real path, and the two agree.
func realAgent(data string, env []string, base string) (string, error) {
	agent, err := agentAsWritten(data, env, base)
	if err != nil {
		return "", err
	}
	return realBeside(agent)
}

// agentAsWritten is the agent directory the server takes, as it reads it before it makes it
// (gui/sessions.ts, `agentDirectoryOf`): the one the carrier hands pi (environment.go), `~` and
// `~/` read from HOME — the user's home of the account database where HOME is unset or empty,
// as node's `userInfo()` gives it —, a file URL read as node's `fileURLToPath` reads it on
// Linux (`fileURLPath`), a relative one read from `base`, the folder the server starts in made
// real. gui_test.go holds it against the server's own function, run by node.
func agentAsWritten(data string, env []string, base string) (string, error) {
	agent, _ := ownAgentDirectory(data, env)
	home := firstPairs(env)["HOME"]
	if home == "" && (agent == "~" || strings.HasPrefix(agent, "~/")) {
		account, err := user.Current()
		if err != nil {
			return "", fmt.Errorf("le dossier d'agent %s nomme le dossier personnel, que ni HOME ni la base des comptes ne donnent : %v", agent, err)
		}
		home = account.HomeDir
	}
	switch {
	case agent == "~":
		agent = home
	case strings.HasPrefix(agent, "~/"):
		agent = filepath.Join(home, agent[2:])
	case strings.HasPrefix(agent, "file://"):
		path, err := fileURLPath(agent)
		if err != nil {
			return "", fmt.Errorf("le dossier d'agent %s n'est pas lisible : %v", agent, err)
		}
		agent = path
	}
	if !filepath.IsAbs(agent) {
		agent = filepath.Join(base, agent)
	}
	return filepath.Clean(agent), nil
}

// fileURLPath reads a file URL as node's `fileURLToPath` reads it on Linux, through the WHATWG
// parser: a tab or a line end anywhere and blanks or control characters at the end are taken
// out, a backslash is a slash, the host is empty or `localhost`, an encoded slash is refused, and
// the path decoded must be UTF-8.
func fileURLPath(named string) (string, error) {
	cleaned := strings.Map(func(char rune) rune {
		if char == '\t' || char == '\n' || char == '\r' {
			return -1
		}
		return char
	}, named)
	cleaned = strings.TrimRightFunc(cleaned, func(char rune) bool { return char <= ' ' })
	cleaned = strings.ReplaceAll(cleaned, "\\", "/")
	parsed, err := url.Parse(cleaned)
	if err != nil {
		return "", err
	}
	if host := strings.ToLower(parsed.Host); host != "" && host != "localhost" {
		return "", fmt.Errorf("l'hôte %q d'une URL de fichier n'est pas celui de cette machine", parsed.Host)
	}
	if strings.Contains(strings.ToLower(parsed.EscapedPath()), "%2f") {
		return "", errors.New("une URL de fichier ne porte pas de barre oblique encodée")
	}
	if !utf8.ValidString(parsed.Path) {
		return "", errors.New("le chemin d'une URL de fichier n'est pas de l'UTF-8")
	}
	if parsed.Path == "" {
		// `file://` alone is the root.
		return "/", nil
	}
	return parsed.Path, nil
}

// realBeside is the real path of a place that may not be there yet: its deepest folder that
// is, made real, then the rest as written.
func realBeside(target string) (string, error) {
	rest := []string{}
	at := target
	for {
		real, err := filepath.EvalSymlinks(at)
		if err == nil {
			return filepath.Join(append([]string{real}, rest...)...), nil
		}
		if !errors.Is(err, fs.ErrNotExist) && !errors.Is(err, syscall.ENOTDIR) || at == filepath.Dir(at) {
			return "", err
		}
		rest = append([]string{filepath.Base(at)}, rest...)
		at = filepath.Dir(at)
	}
}

// usersFolders is the folder of the user's instances: `<XDG_RUNTIME_DIR>/sepia`, or
// `<data root>/run` where no runtime directory is set. Private to the user, never reached
// through a link; made when `create` is set.
func usersFolders(data string, create bool) (string, error) {
	apps := filepath.Join(data, "run")
	if root := os.Getenv("XDG_RUNTIME_DIR"); root != "" {
		if !filepath.IsAbs(root) {
			return "", fmt.Errorf("XDG_RUNTIME_DIR est %s, qui n'est pas un chemin absolu", root)
		}
		apps = filepath.Join(root, "sepia")
	}
	if err := privateFolder(apps); err != nil {
		return "", err
	}
	if !create {
		return apps, nil
	}
	if err := os.MkdirAll(apps, 0o700); err != nil {
		return "", fmt.Errorf("%s ne peut pas être fait : %v", apps, err)
	}
	if err := privateFolder(apps); err != nil {
		return "", err
	}
	return apps, nil
}

// guiFolder is the folder of the user's interface for an agent directory, by its real path.
func guiFolder(data, agent string, create bool) (string, error) {
	apps, err := usersFolders(data, create)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256([]byte(agent))
	dir := filepath.Join(apps, guiFolderPrefix+hex.EncodeToString(sum[:]))
	if err := privateFolder(dir); err != nil {
		return "", err
	}
	if !create {
		return dir, nil
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", fmt.Errorf("%s ne peut pas être fait : %v", dir, err)
	}
	betweenTheLooks(dir)
	// Another start may have made it, or made it loose, since the look above.
	if err := privateFolder(dir); err != nil {
		return "", err
	}
	return dir, nil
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
		return nil, failed(78, "le dossier de départ ne peut pas être lu : "+err.Error())
	}
	start, err := filepath.EvalSymlinks(cwd)
	if err != nil {
		return nil, failed(78, "le dossier de départ ne peut pas être lu : "+err.Error())
	}
	agent, err := realAgent(data, os.Environ(), start)
	if err != nil {
		return nil, failed(78, "le dossier d'agent ne peut pas être lu : "+err.Error())
	}
	dir, err := guiFolder(data, agent, true)
	if err != nil {
		return nil, failed(78, err.Error())
	}
	lockPath := filepath.Join(dir, lockName)
	var lock *os.File
	if handed != "" {
		lock, err = handedLock(handed, lockPath)
		if err != nil {
			return nil, failed(2, err.Error())
		}
	} else {
		lock, err = openPrivate(lockPath, os.O_RDWR|os.O_CREATE)
		if err != nil {
			return nil, failed(78, err.Error())
		}
		switch err := flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err {
		case nil:
		case syscall.EWOULDBLOCK:
			pid := holderOf(lock)
			lock.Close()
			return nil, failed(1, anotherInterface(pid, agent, start))
		default:
			lock.Close()
			return nil, failed(78, fmt.Sprintf("le verrou %s ne peut pas être pris : %v", lockPath, err))
		}
	}
	if err := writeHolder(lock, os.Getpid(), agent); err != nil {
		lock.Close()
		return nil, failed(78, fmt.Sprintf("le verrou %s ne dit pas l'interface : %v", lockPath, err))
	}
	return &guiHold{lock}, nil
}

// handedLock takes the lock the launcher handed as a descriptor: only descriptor 3, only the
// lock file of the user's folder — by its device and inode —, and the lock taken on it, which
// succeeds on the launcher's own description and on no other.
func handedLock(handed, lockPath string) (*os.File, error) {
	if handed != strconv.Itoa(guiLockDescriptor) {
		return nil, fmt.Errorf("%s=%q : le lanceur ne passe son verrou que comme descripteur %d", guiLockVariable, handed, guiLockDescriptor)
	}
	var held syscall.Stat_t
	if err := syscall.Fstat(guiLockDescriptor, &held); err != nil {
		return nil, fmt.Errorf("le verrou passé par le lanceur n'est pas ouvert : %v", err)
	}
	named, err := os.Lstat(lockPath)
	if err != nil {
		return nil, fmt.Errorf("le verrou %s n'est pas là : %v", lockPath, err)
	}
	if !named.Mode().IsRegular() || !isHeld(named, guiLockDescriptor) {
		return nil, fmt.Errorf("le descripteur %d n'est pas le verrou %s", guiLockDescriptor, lockPath)
	}
	if err := flock(guiLockDescriptor, syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return nil, fmt.Errorf("le verrou %s passé par le lanceur n'est pas le sien : %v", lockPath, err)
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
// directory, and how to add the folder it was started in to it.
func anotherInterface(pid int, agent, start string) string {
	who := "pid inconnu"
	if pid > 0 {
		who = "pid " + strconv.Itoa(pid)
	}
	return fmt.Sprintf("une interface tourne déjà pour le dossier d'agent %s (%s) — une seule par dossier d'agent. Ajoutez ce dossier depuis sa page : « Dossier » puis tapez %s. Ou quittez-la (Ctrl+C dans son terminal, ou « Quitter sepia »).", agent, who, start)
}

// keepAcrossExec lets the descriptor of the lock go on into the server the carrier becomes.
func (h *guiHold) keepAcrossExec() error {
	if _, _, errno := syscall.Syscall(syscall.SYS_FCNTL, h.file.Fd(), syscall.F_SETFD, 0); errno != 0 {
		return fmt.Errorf("the lock of the user's interface cannot be handed to the server: %w", errno)
	}
	return nil
}

func (h *guiHold) release() { h.file.Close() }
