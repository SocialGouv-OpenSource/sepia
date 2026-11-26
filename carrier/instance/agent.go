package instance

// The folder of the user's interface for an agent directory: the agent directory read as the
// server reads it, made real, and the private folder named by its digest.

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
	"strings"
	"syscall"
	"unicode/utf8"
)

// RealAgent is the agent directory the server takes, by its real path (`agentAsWritten`). A
// part that is not there yet is kept as written behind the deepest folder that is, made real:
// the server makes the folder before it takes its real path, and the two agree.
func RealAgent(data string, env []string, base string) (string, error) {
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
// real. agent_test.go holds it against the server's own function, run by node.
func agentAsWritten(data string, env []string, base string) (string, error) {
	agent, _ := OwnAgentDirectory(data, env)
	home := FirstPairs(env)["HOME"]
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
	if err := PrivateFolder(apps); err != nil {
		return "", err
	}
	if !create {
		return apps, nil
	}
	if err := os.MkdirAll(apps, 0o700); err != nil {
		return "", fmt.Errorf("%s ne peut pas être fait : %v", apps, err)
	}
	if err := PrivateFolder(apps); err != nil {
		return "", err
	}
	return apps, nil
}

// GuiFolder is the folder of the user's interface for an agent directory, by its real path.
func GuiFolder(data, agent string, create bool) (string, error) {
	apps, err := usersFolders(data, create)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256([]byte(agent))
	dir := filepath.Join(apps, GuiFolderPrefix+hex.EncodeToString(sum[:]))
	if err := PrivateFolder(dir); err != nil {
		return "", err
	}
	if !create {
		return dir, nil
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", fmt.Errorf("%s ne peut pas être fait : %v", dir, err)
	}
	BetweenTheLooks(dir)
	// Another start may have made it, or made it loose, since the look above.
	if err := PrivateFolder(dir); err != nil {
		return "", err
	}
	return dir, nil
}
