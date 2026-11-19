package main

// What pi starts with. The carrier REPLACES the pairs it decides and never appends a second
// one: node takes the first copy of a duplicated name, so an appended pair could be the one
// that is ignored.
//
// What loads code before pi's first line leaves the environment, by family and not by name,
// since a list of the names seen today meets the next one:
//
//   - LD_*, read by the dynamic loader that starts node: LD_PRELOAD and LD_AUDIT load a
//     library of the caller's choosing into node, LD_LIBRARY_PATH chooses the C library
//     itself, and glibc reads a dozen more. GCONV_PATH, where glibc loads the modules of a
//     character set from, goes with them.
//   - NODE_*, read by node: NODE_OPTIONS carries `--require`, `--import` and 280 other flags,
//     NODE_PATH and NODE_PRESERVE_SYMLINKS change which file a module is, NODE_COMPILE_CACHE
//     is code compiled outside the store, NODE_REPL_EXTERNAL_MODULE a module run in place of
//     the REPL. Three of the family are kept, below.
//   - OPENSSL_*, read by the OpenSSL node is built with: OPENSSL_CONF is a configuration whose
//     `nodejs_conf` section loads a provider module into node at its start, OPENSSL_MODULES
//     and OPENSSL_ENGINES the folders such modules are loaded from.
//   - JITI_*, read by jiti, which compiles what pi loads: its file cache lives outside the
//     store, and a file of it is code pi runs that nobody verified.
//
// PI_PACKAGE_DIR leaves too: it makes pi read a package beside the one that runs, and a
// version report name another pi than the one that is running.
//
// What bash takes from its environment and runs leaves as well: pi hands every line to
// `bash -c`, and the engine judges the words of the line, not code that comes with the
// environment. bash 5.2 and 5.3 run, around such a line:
//
//   - BASH_FUNC_*, the functions bash imports (`BASH_FUNC_<name>%%`): one named as a program
//     runs in its place, `command_not_found_handle` for a name that is not found.
//   - PS4, which bash expands before each command it traces: SHELLOPTS of the environment or a
//     `set -x` of the line turns the trace on.
//   - BASH_ENV whose value holds a `$`, a backquote or a backslash: bash expands the value
//     before it reads the file it names, which runs what a substitution holds, and the engine
//     keeps no file for such a value (started-by-itself.ts), which leaves the file bash reads
//     one the agent writes unasked. A plain BASH_ENV stays: the engine keeps the file it
//     names, and its content is the user's configuration, as a bashrc is.
//
// and around what an interactive shell that a line starts reads: PS0, PS1, PS2 and
// PROMPT_COMMAND, and ENV, the file an interactive shell of POSIX reads first, under a value
// it expands. SHELLOPTS and BASHOPTS stay: the engine reads the options bash starts with, and
// none of them runs anything by itself.
//
// The certificates node trusts and the proxy it takes are data, not code, and a user behind a
// proxy of their company needs them: NODE_EXTRA_CA_CERTS, NODE_USE_SYSTEM_CA and
// NODE_USE_ENV_PROXY are kept of their family, and SSL_CERT_FILE and SSL_CERT_DIR belong to
// none. NODE_TLS_REJECT_UNAUTHORIZED leaves with its family: what it turns off, a certificate
// given by NODE_EXTRA_CA_CERTS or the system's store gives without turning anything off.
//
// What leaves the environment also leaves the lines pi runs for the agent, which inherit it:
// a user whose tools need LD_LIBRARY_PATH or NODE_OPTIONS gives them in pi's shell prefix.
//
// jiti reads JITI_FS_CACHE through JSON.parse and keeps its cache for every value but `0`,
// `false` and `null` — `off`, `no` and the empty string leave it ON. It is set to `0` here,
// and node's compile cache is disabled the same way.
//
// The PATH is the caller's behind the store's `bin`, which holds the ripgrep and the fd of the
// payload: pi starts the `rg` and the `fd` of its agent directory's `bin` when that folder
// holds them, and the first of the PATH otherwise.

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
	"PATH",
	"PI_OFFLINE",
	"PI_CODING_AGENT_DIR",
	"JITI_FS_CACHE",
	"NODE_DISABLE_COMPILE_CACHE",
}

// familiesThatLoadCode are the prefixes of the names read to load code before pi.
var familiesThatLoadCode = []string{"LD_", "NODE_", "OPENSSL_", "JITI_"}

// keptOfTheirFamily are names of those families that load no code: the certificates node
// trusts besides its own, and whether its own HTTP clients take the proxy of the environment.
var keptOfTheirFamily = []string{"NODE_EXTRA_CA_CERTS", "NODE_USE_SYSTEM_CA", "NODE_USE_ENV_PROXY"}

// namesThatLoadCode are the names of no family that make glibc or pi load something else.
var namesThatLoadCode = []string{"GCONV_PATH", "PI_PACKAGE_DIR"}

// functionsOfBash is the prefix of the functions bash imports, and namesBashRuns the names of
// the code bash expands or reads around a line.
const functionsOfBash = "BASH_FUNC_"

var namesBashRuns = []string{"PS0", "PS1", "PS2", "PS4", "PROMPT_COMMAND", "ENV"}

// dropped says whether a pair leaves the environment.
func dropped(name, value string) bool {
	if slices.Contains(decidedByTheCarrier, name) || slices.Contains(namesThatLoadCode, name) {
		return true
	}
	if strings.HasPrefix(name, functionsOfBash) || slices.Contains(namesBashRuns, name) {
		return true
	}
	if name == "BASH_ENV" && strings.ContainsAny(value, "$`\\") {
		return true
	}
	for _, family := range familiesThatLoadCode {
		if strings.HasPrefix(name, family) {
			return !slices.Contains(keptOfTheirFamily, name)
		}
	}
	return false
}

// pathWhenUnset is the search path glibc's exec functions take when PATH is not set
// (confstr(_CS_PATH)): a caller with no PATH keeps the programs it would have found.
const pathWhenUnset = "/bin:/usr/bin"

// environment is what pi starts with: `from` — the caller's environment — with the names
// above taken out, and the ones the carrier decides put back once.
//
// pi is offline unless PI_CLAW_ONLINE is set, and the switch is here rather than in the
// package because pi asks for the model catalogs before it loads any package when it is
// started over RPC. The agent directory is the binary's own, under its data root, unless the
// caller named one.
func environment(data, store string, from []string) []string {
	env := make([]string, 0, len(from)+5)
	seen := firstPairs(from)
	for _, pair := range from {
		name, value, _ := strings.Cut(pair, "=")
		if dropped(name, value) {
			continue
		}
		env = append(env, pair)
	}
	env = append(env, "PATH="+searchPath(store, seen))
	env = append(env, "JITI_FS_CACHE=0", "NODE_DISABLE_COMPILE_CACHE=1")
	if seen["PI_CLAW_ONLINE"] == "" {
		env = append(env, "PI_OFFLINE=1")
	} else if value, set := seen["PI_OFFLINE"]; set {
		env = append(env, "PI_OFFLINE="+value)
	}
	agent, _ := agentDirectory(data, seen)
	return append(env, "PI_CODING_AGENT_DIR="+agent)
}

// searchPath is the store's `bin` in front of the caller's PATH, which keeps its entries and
// their order — an empty one included, which names the working directory — but the store's
// `bin` itself, said once.
func searchPath(store string, seen map[string]string) string {
	bin := storeBin(store)
	given, set := seen["PATH"]
	if !set {
		given = pathWhenUnset
	}
	entries := []string{bin}
	for _, entry := range strings.Split(given, string(os.PathListSeparator)) {
		if entry != bin {
			entries = append(entries, entry)
		}
	}
	return strings.Join(entries, string(os.PathListSeparator))
}

// agentDirectory is the agent directory pi is handed, and whether it is the binary's own: the
// caller's, when it named one, is the caller's to set up.
func agentDirectory(data string, seen map[string]string) (string, bool) {
	if named := seen["PI_CODING_AGENT_DIR"]; named != "" {
		return named, false
	}
	return defaultAgentDir(data), true
}

// ownAgentDirectory is agentDirectory for an environment as the process has it.
func ownAgentDirectory(data string, from []string) (string, bool) {
	return agentDirectory(data, firstPairs(from))
}

// firstPairs is the value of each name of an environment: the first of its pairs, which is the
// one node and pi read.
func firstPairs(from []string) map[string]string {
	seen := make(map[string]string, len(from))
	for _, pair := range from {
		name, value, _ := strings.Cut(pair, "=")
		if _, twice := seen[name]; !twice {
			seen[name] = value
		}
	}
	return seen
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
func storeBin(store string) string       { return filepath.Join(store, "bin") }
func storeLauncher(store string) string  { return filepath.Join(store, "pkg", "bin", "pi-store") }
