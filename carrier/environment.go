package main

// What pi starts with. The carrier REPLACES the pairs it decides and never appends a second
// one: node takes the first copy of a duplicated name, so an appended pair could be the one
// that is ignored.
//
// Three kinds of name leave the environment:
//
//   - what loads code before pi's first line: node reads `--require`, `--import`, `--loader`
//     and 280 other flags from NODE_OPTIONS, and a start that carries one runs a program of
//     the caller's choosing before any of this package's checks is loaded;
//   - the caches, which live outside the store and are read as code by jiti and by node:
//     `<temporary directory>/jiti` and `<temporary directory>/node-compile-cache` are places
//     the agent writes;
//   - `PI_PACKAGE_DIR`, which makes pi read a package beside the one that runs, and which
//     makes a version report name another pi than the one that is running.
//
// jiti reads JITI_FS_CACHE through JSON.parse and keeps its cache for every value but `0`,
// `false` and `null` — `off`, `no` and the empty string leave it ON. It is set to `0` here,
// and node's compile cache is disabled the same way.

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// decidedByTheCarrier are the names the carrier writes itself: a pair the caller set is
// dropped first.
var decidedByTheCarrier = []string{
	"PI_OFFLINE",
	"PI_CODING_AGENT_DIR",
	"JITI_FS_CACHE",
	"NODE_DISABLE_COMPILE_CACHE",
}

// loadsCodeBeforePi are the names that make node or pi run something else first.
var loadsCodeBeforePi = []string{
	"NODE_OPTIONS",
	"NODE_PATH",
	"NODE_COMPILE_CACHE",
	"NODE_REPL_EXTERNAL_MODULE",
	"PI_PACKAGE_DIR",
}

// dropped says whether a name leaves the environment. Every JITI_* goes, not only the cache:
// jiti reads a family of them, and a list of the ones seen today would meet the next one.
func dropped(name string) bool {
	if strings.HasPrefix(name, "JITI_") {
		return true
	}
	for _, known := range decidedByTheCarrier {
		if name == known {
			return true
		}
	}
	return contains(loadsCodeBeforePi, name)
}

func contains(names []string, name string) bool {
	return slices.Contains(names, name)
}

// environment is what pi starts with: `from` — the caller's environment — with the names
// above taken out, and the ones the carrier decides put back once.
//
// pi is offline unless PI_CLAW_ONLINE is set, and the switch is here rather than in the
// package because pi asks for the model catalogs before it loads any package when it is
// started over RPC. The agent directory is the binary's own, under its data root, unless the
// caller named one.
func environment(data string, from []string) []string {
	env := make([]string, 0, len(from)+4)
	seen := make(map[string]string, len(from))
	for _, pair := range from {
		name, value, _ := strings.Cut(pair, "=")
		if _, twice := seen[name]; !twice {
			seen[name] = value
		}
		if dropped(name) {
			continue
		}
		env = append(env, pair)
	}
	env = append(env, "JITI_FS_CACHE=0", "NODE_DISABLE_COMPILE_CACHE=1")
	if seen["PI_CLAW_ONLINE"] == "" {
		env = append(env, "PI_OFFLINE=1")
	} else if value, set := seen["PI_OFFLINE"]; set {
		env = append(env, "PI_OFFLINE="+value)
	}
	agent := seen["PI_CODING_AGENT_DIR"]
	if agent == "" {
		agent = defaultAgentDir(data)
	}
	return append(env, "PI_CODING_AGENT_DIR="+agent)
}

// dataRoot is where the binary keeps its stores and its agent directory:
// `${XDG_DATA_HOME:-$HOME/.local/share}/pi-claw`. A data root is an absolute path: a store is
// a place a session runs code from, and a relative one would be a place of the caller's
// choosing.
func dataRoot() (string, error) {
	if named := os.Getenv("XDG_DATA_HOME"); named != "" {
		if !filepath.IsAbs(named) {
			return "", errors.New("XDG_DATA_HOME is " + named + ", which is not an absolute path")
		}
		return filepath.Join(named, "pi-claw"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", errors.New("there is no home directory to keep a store in: " + err.Error())
	}
	if !filepath.IsAbs(home) {
		return "", errors.New("the home directory is " + home + ", which is not an absolute path")
	}
	return filepath.Join(home, ".local", "share", "pi-claw"), nil
}

func storesDir(data string) string       { return filepath.Join(data, "store") }
func storeDir(data, id string) string    { return filepath.Join(data, "store", id) }
func defaultAgentDir(data string) string { return filepath.Join(data, "agent") }
func storeNode(store string) string      { return filepath.Join(store, "node") }
func storePackage(store string) string   { return filepath.Join(store, "pkg") }
func storeLauncher(store string) string  { return filepath.Join(store, "pkg", "bin", "pi-store") }
