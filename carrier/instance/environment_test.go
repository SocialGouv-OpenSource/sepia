package instance

// The data root and the agent directory of the binary, as the carrier and the desktop read them.

import (
	"strings"
	"testing"
)

func TestTheAgentDirectoryOfTheBinaryIsItsOwn(t *testing.T) {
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
		if dir, own := OwnAgentDirectory("/data", one.from); dir != one.dir || own != one.own {
			t.Errorf("%s: the agent directory is %q, its own %v; want %q, %v", one.name, dir, own, one.dir, one.own)
		}
	}
}

func TestAStoreIsKeptUnderAnAbsolutePath(t *testing.T) {
	t.Setenv("XDG_DATA_HOME", "relative/place")
	if _, err := DataRoot(); err == nil || !strings.Contains(err.Error(), "not an absolute path") {
		t.Fatalf("a relative XDG_DATA_HOME answered %v", err)
	}
	t.Setenv("XDG_DATA_HOME", "/absolute/place")
	if data, err := DataRoot(); err != nil || data != "/absolute/place/sepia" {
		t.Fatalf("the data root is %q, %v", data, err)
	}
}
