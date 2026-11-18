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
	return environment("/data", from)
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
		"NODE_OPTIONS=--require=./evil.cjs",
		"NODE_PATH=/somewhere",
		"NODE_COMPILE_CACHE=/somewhere",
		"NODE_REPL_EXTERNAL_MODULE=./evil.mjs",
		"PI_PACKAGE_DIR=/somewhere/else",
		"JITI_FS_CACHE=false",
		"JITI_CACHE=/somewhere",
		"JITI_DEBUG=1",
	}
	kept := map[string]string{
		"HOME":                "/home/someone",
		"PATH":                "/usr/bin:/bin",
		"PI_CLAW_ONLINE":      "",
		"ANTHROPIC_API_KEY":   "not-printed",
		"NODE_EXTRA_CA_CERTS": "/ca.pem",
		"SOME_OTHER_THING":    "stays",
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
