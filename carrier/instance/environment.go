package instance

// Where the binary keeps its data and the agent directory pi is handed: the carrier reads them
// for every start, and the desktop for the lock of the user's interface.

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// AgentDirectory is the agent directory pi is handed, and whether it is the binary's own: the
// caller's, when it named one, is the caller's to set up.
func AgentDirectory(data string, seen map[string]string) (string, bool) {
	if named := seen["PI_CODING_AGENT_DIR"]; named != "" {
		return named, false
	}
	return DefaultAgentDir(data), true
}

// OwnAgentDirectory is AgentDirectory for an environment as the process has it.
func OwnAgentDirectory(data string, from []string) (string, bool) {
	return AgentDirectory(data, FirstPairs(from))
}

// FirstPairs is the value of each name of an environment: the first of its pairs, which is the
// one node and pi read.
func FirstPairs(from []string) map[string]string {
	seen := make(map[string]string, len(from))
	for _, pair := range from {
		name, value, _ := strings.Cut(pair, "=")
		if _, twice := seen[name]; !twice {
			seen[name] = value
		}
	}
	return seen
}

// DataRoot is where the binary keeps its stores and its agent directory:
// `${XDG_DATA_HOME:-$HOME/.local/share}/sepia`. A data root is an absolute path: a store is
// a place a session runs code from, and a relative one would be a place of the caller's
// choosing.
func DataRoot() (string, error) {
	if named := os.Getenv("XDG_DATA_HOME"); named != "" {
		if !filepath.IsAbs(named) {
			return "", errors.New("XDG_DATA_HOME is " + named + ", which is not an absolute path")
		}
		return filepath.Join(named, "sepia"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", errors.New("there is no home directory to keep a store in: " + err.Error())
	}
	if !filepath.IsAbs(home) {
		return "", errors.New("the home directory is " + home + ", which is not an absolute path")
	}
	return filepath.Join(home, ".local", "share", "sepia"), nil
}

// DefaultAgentDir is the binary's own agent directory, under its data root.
func DefaultAgentDir(data string) string { return filepath.Join(data, "agent") }
