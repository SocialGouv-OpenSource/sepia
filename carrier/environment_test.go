package main

// The environment pi starts with: what leaves it, what the carrier decides, and that nothing
// is said twice — node takes the first copy of a duplicated name, so an appended pair would
// be a pair nothing reads.

import (
	"strings"
	"testing"
)

func environmentOf(t *testing.T, from ...string) []string {
	t.Helper()
	return environment("/data", "/store", from)
}

func valueOf(env []string, name string) (string, int) {
	seen := 0
	value := ""
	for _, pair := range env {
		key, found, _ := strings.Cut(pair, "=")
		if key == name {
			seen++
			value = found
		}
	}
	return value, seen
}

func TestWhatWouldLoadCodeBeforePiLeavesTheEnvironment(t *testing.T) {
	leaving := []string{
		// node's
		"NODE_OPTIONS=--require=./evil.cjs",
		"NODE_PATH=/somewhere",
		"NODE_COMPILE_CACHE=/somewhere",
		"NODE_REPL_EXTERNAL_MODULE=./evil.mjs",
		"NODE_PRESERVE_SYMLINKS=1",
		"NODE_TLS_REJECT_UNAUTHORIZED=0",
		"NODE_A_NAME_OF_TOMORROW=1",
		// the dynamic loader's, and glibc's
		"LD_PRELOAD=/somewhere/mark.so",
		"LD_AUDIT=/somewhere/mark.so",
		"LD_LIBRARY_PATH=/somewhere",
		"LD_A_NAME_OF_TOMORROW=1",
		"GCONV_PATH=/somewhere",
		// OpenSSL's
		"OPENSSL_CONF=/somewhere/openssl.cnf",
		"OPENSSL_MODULES=/somewhere",
		"OPENSSL_ENGINES=/somewhere",
		"OPENSSL_A_NAME_OF_TOMORROW=1",
		// pi's and jiti's
		"PI_PACKAGE_DIR=/somewhere/else",
		"JITI_FS_CACHE=false",
		"JITI_CACHE=/somewhere",
		"JITI_DEBUG=1",
	}
	kept := map[string]string{
		"HOME":              "/home/someone",
		"PI_CLAW_ONLINE":    "",
		"ANTHROPIC_API_KEY": "not-printed",
		"SOME_OTHER_THING":  "stays",
		// What loads no code and a user behind a proxy of their company needs.
		"NODE_EXTRA_CA_CERTS": "/ca.pem",
		"NODE_USE_SYSTEM_CA":  "1",
		"NODE_USE_ENV_PROXY":  "1",
		"SSL_CERT_FILE":       "/ca.pem",
		"SSL_CERT_DIR":        "/certs",
	}
	from := leaving
	for name, value := range kept {
		from = append(from, name+"="+value)
	}
	env := environmentOf(t, from...)
	for _, pair := range leaving {
		name, _, _ := strings.Cut(pair, "=")
		got, seen := valueOf(env, name)
		if name == "JITI_FS_CACHE" {
			// It goes, and comes back as the one value jiti reads as off.
			if seen != 1 || got != "0" {
				t.Errorf("JITI_FS_CACHE is %q, seen %d times", got, seen)
			}
			continue
		}
		if seen != 0 {
			t.Errorf("%s is still there as %q", name, got)
		}
	}
	for name, value := range kept {
		if name == "PI_CLAW_ONLINE" {
			continue // empty, and it decides PI_OFFLINE below
		}
		if got, seen := valueOf(env, name); seen != 1 || got != value {
			t.Errorf("%s is %q, seen %d times", name, got, seen)
		}
	}
}

func TestTheSwitchesTheCarrierDecides(t *testing.T) {
	env := environmentOf(t,
		"PI_OFFLINE=0",
		"JITI_FS_CACHE=false",
		"NODE_DISABLE_COMPILE_CACHE=",
		"PI_CODING_AGENT_DIR=/somebody/elses",
	)
	for name, want := range map[string]string{
		"JITI_FS_CACHE":              "0",
		"NODE_DISABLE_COMPILE_CACHE": "1",
		// The caller named an agent directory: it is the one used, and it is said once.
		"PI_CODING_AGENT_DIR": "/somebody/elses",
		// pi is offline, and the caller's "0" — which pi also reads as offline — is not the pair it gets.
		"PI_OFFLINE": "1",
	} {
		if got, seen := valueOf(env, name); seen != 1 || got != want {
			t.Errorf("%s is %q, seen %d times, want %q once", name, got, seen, want)
		}
	}
}

func TestTheAgentDirectoryOfTheBinaryIsItsOwn(t *testing.T) {
	env := environmentOf(t, "HOME=/home/someone")
	if got, seen := valueOf(env, "PI_CODING_AGENT_DIR"); seen != 1 || got != "/data/agent" {
		t.Fatalf("the agent directory is %q, seen %d times", got, seen)
	}
	cases := []struct {
		name string
		from []string
		dir  string
		own  bool
	}{
		{"none named", []string{"HOME=/home/someone"}, "/data/agent", true},
		{"one named empty", []string{"PI_CODING_AGENT_DIR="}, "/data/agent", true},
		{"one named", []string{"PI_CODING_AGENT_DIR=/somebody/elses"}, "/somebody/elses", false},
		{"two named: the first is the one read", []string{"PI_CODING_AGENT_DIR=/first", "PI_CODING_AGENT_DIR=/second"}, "/first", false},
	}
	for _, one := range cases {
		if dir, own := ownAgentDirectory("/data", one.from); dir != one.dir || own != one.own {
			t.Errorf("%s: the agent directory is %q, its own %v; want %q, %v", one.name, dir, own, one.dir, one.own)
		}
		if got, _ := valueOf(environmentOf(t, one.from...), "PI_CODING_AGENT_DIR"); got != one.dir {
			t.Errorf("%s: pi is handed %q, where the carrier takes %q", one.name, got, one.dir)
		}
	}
}

// pi starts the rg and the fd of its agent directory's bin when that folder holds them, and
// the first of the PATH otherwise: the store's own are first on the PATH pi is handed.
func TestTheProgramsOfTheStoreAreFirstOnThePath(t *testing.T) {
	cases := []struct {
		name string
		from []string
		want string
	}{
		{"the caller's PATH, behind them", []string{"PATH=/usr/bin:/bin"}, "/store/bin:/usr/bin:/bin"},
		{"no PATH: glibc's own", []string{"HOME=/home/someone"}, "/store/bin:/bin:/usr/bin"},
		{"an empty PATH, which names the working directory, keeps naming it", []string{"PATH="}, "/store/bin:"},
		{"a PATH that holds them already: said once", []string{"PATH=/usr/bin:/store/bin:/bin"}, "/store/bin:/usr/bin:/bin"},
		{"two PATHs: the first is the one read", []string{"PATH=/first", "PATH=/second"}, "/store/bin:/first"},
	}
	for _, one := range cases {
		got, seen := valueOf(environmentOf(t, one.from...), "PATH")
		if seen != 1 || got != one.want {
			t.Errorf("%s: PATH is %q, seen %d times, want %q once", one.name, got, seen, one.want)
		}
	}
}

func TestTheOnlineSwitchLeavesPiAsTheCallerSetIt(t *testing.T) {
	env := environmentOf(t, "PI_CLAW_ONLINE=1")
	if _, seen := valueOf(env, "PI_OFFLINE"); seen != 0 {
		t.Fatal("PI_OFFLINE was set for a caller that asked for the network")
	}
	env = environmentOf(t, "PI_CLAW_ONLINE=1", "PI_OFFLINE=0")
	if got, seen := valueOf(env, "PI_OFFLINE"); seen != 1 || got != "0" {
		t.Fatalf("PI_OFFLINE is %q, seen %d times", got, seen)
	}
}

func TestAStoreIsKeptUnderAnAbsolutePath(t *testing.T) {
	t.Setenv("XDG_DATA_HOME", "relative/place")
	if _, err := dataRoot(); err == nil || !strings.Contains(err.Error(), "not an absolute path") {
		t.Fatalf("a relative XDG_DATA_HOME answered %v", err)
	}
	t.Setenv("XDG_DATA_HOME", "/absolute/place")
	if data, err := dataRoot(); err != nil || data != "/absolute/place/pi-claw" {
		t.Fatalf("the data root is %q, %v", data, err)
	}
}
