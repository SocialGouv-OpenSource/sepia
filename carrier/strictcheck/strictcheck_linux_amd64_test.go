//go:build linux && amd64

package strictcheck

import (
	"context"
	"os/exec"
	"strconv"
	"testing"

	"sepia/carrier/bootstrap"
	"sepia/carrier/delegation"
)

// The shape a check reports is the one the delegation step of a launch reads, never a copy of it.
func TestClassifyReadsTheShapeResolveReadsWithoutAcquiring(t *testing.T) {
	cases := []struct {
		raw  string
		auto bool
		ok   bool
	}{
		{`{"version":1,"cgroup":"auto","projects":[],"provider":{}}`, true, true},
		{`{"version":1,"cgroup":"/sys/fs/cgroup/owned","projects":[],"provider":{}}`, false, true},
		{`{"cgroup":"/sys/fs/cgroup/owned"}`, false, true},
		{`not json`, false, false},
		{`null`, false, false},
		{`[]`, false, false},
		{`{"version":1,"cgroup":7,"projects":[],"provider":{}}`, false, false},
		{`{"version":2,"cgroup":"auto","projects":[],"provider":{}}`, false, false},
		{`{"version":1,"cgroup":"auto","projects":[],"provider":{},"extra":1}`, false, false},
		{`{"version":1,"cgroup":"auto","provider":{}}`, false, false},
	}
	for _, c := range cases {
		auto, err := delegation.Classify([]byte(c.raw))
		if auto != c.auto || (err == nil) != c.ok {
			t.Fatalf("%s: auto %v, error %v", c.raw, auto, err)
		}
	}
}

func exitOf(t *testing.T, code int) error {
	t.Helper()
	cmd := exec.Command("/bin/sh", "-c", "exit "+strconv.Itoa(code))
	cmd.Env = []string{}
	return cmd.Run()
}

// The statuses every hop is asked about: a plain 1–3 (Node failing to load, a Go panic) must stay a
// refusal; only the host's internal 83–85 are results.
var probedStatuses = []int{0, 1, 2, 3, 4, 78, 79, 82, 83, 84, 85, 86, 130, 143}

func TestHeadlessExitAdmitsOnlyResultStatuses(t *testing.T) {
	for _, code := range probedStatuses {
		err := exitOf(t, code)
		want := 0
		if code >= 83 && code <= 85 {
			want = code
		}
		if got := bootstrap.HeadlessExit(err); got != want {
			t.Fatalf("exit %d became %d", code, got)
		}
		// The admission statuses stay FailureExit's own: neither admits the other's.
		if code >= 83 && code <= 85 && bootstrap.FailureExit(err) != 0 {
			t.Fatalf("exit %d taken for an admission refusal", code)
		}
	}
	if bootstrap.HeadlessExit(context.Canceled) != 0 {
		t.Fatal("cancellation classified as a headless result")
	}
}

// What Init ends with once its host ended, and whether it names its stage: the bootstrap's hop.
func TestBootstrapPassesOnlyItsHostsStatuses(t *testing.T) {
	for _, code := range probedStatuses {
		err := exitOf(t, code)
		want := 78
		switch {
		case code == 0:
			want = 0
		case code >= 79 && code <= 85:
			want = code
		}
		if got := bootstrap.HostStatus(err, false); got != want {
			t.Fatalf("host exit %d became %d", code, got)
		}
		// A cancelled start is the refusal whatever its host ended with: the carrier reads the signal.
		if got := bootstrap.HostStatus(err, true); got != 78 {
			t.Fatalf("cancelled host exit %d became %d", code, got)
		}
		if got, want := bootstrap.ReportsStage(bootstrap.HostStatus(err, false)), want == 78; got != want {
			t.Fatalf("host exit %d: stage named %v", code, got)
		}
	}
	if bootstrap.HostStatus(nil, false) != 0 || bootstrap.ReportsStage(0) {
		t.Fatal("a host that ended well is a failure")
	}
}

// The carrier's hop: only the internal statuses become 1–3.
func TestCarrierReadsResultsOnlyFromInternalStatuses(t *testing.T) {
	for _, code := range probedStatuses {
		want := 0
		if code >= 83 && code <= 85 {
			want = code - 82
		}
		if got := ResultExit(bootstrap.HeadlessExit(exitOf(t, code))); got != want {
			t.Fatalf("host exit %d reached the user as %d", code, got)
		}
	}
}
