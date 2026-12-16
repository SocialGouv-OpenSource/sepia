//go:build linux && amd64

package sessiond

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

func (f checkpointTest) operatorRequest(action string) CheckpointRequest {
	return CheckpointRequest{ID: sessionA, Project: f.source.Name(), Selection: f.files, Action: action}
}

func (f checkpointTest) operate(t *testing.T, r CheckpointRequest, status string) CheckpointReport {
	t.Helper()
	report, err := f.v.OperateCheckpoint(t.Context(), f.source, r)
	must(t, err)
	if report.Status != status {
		t.Fatalf("%s: got status %q, want %q", r.Action, report.Status, status)
	}
	return report
}

func (f checkpointTest) refuseOperator(t *testing.T, r CheckpointRequest, want error) {
	t.Helper()
	report, err := f.v.OperateCheckpoint(t.Context(), f.source, r)
	if !errors.Is(err, want) || !reflect.DeepEqual(report, CheckpointReport{}) {
		t.Fatalf("%s: expected %v and empty report, got %v and status %q", r.Action, want, err, report.Status)
	}
}

func TestCheckpointOperatorRequests(t *testing.T) {
	f := newCheckpointTest(t)
	r := f.operatorRequest("restore")
	r.Confirm = true
	r.Pair = strings.Repeat("a", 96)
	r.Epoch = strings.Repeat("d", 96)
	r.Revision = strings.Repeat("b", 96)
	r.Access.Digests = []string{"absent", "absent", "absent", "absent"}
	for i := range 24 {
		r.Files = append(r.Files, fmt.Sprintf("%096x", i))
	}
	// A valid request for a missing pair reaches the slot check.
	f.refuseOperator(t, r, ErrStale)
	for kind, change := range map[string]func(*CheckpointRequest){
		"task":                    func(r *CheckpointRequest) { r.ID = "task-" + strings.Repeat("1", 59) },
		"project":                 func(r *CheckpointRequest) { r.Project = "../project" },
		"epoch":                   func(r *CheckpointRequest) { r.Epoch = "" },
		"pair":                    func(r *CheckpointRequest) { r.Pair = "" },
		"revision":                func(r *CheckpointRequest) { r.Revision = strings.Repeat("G", 96) },
		"unconfirmed":             func(r *CheckpointRequest) { r.Confirm = false },
		"empty":                   func(r *CheckpointRequest) { r.Files = nil },
		"too many":                func(r *CheckpointRequest) { r.Files = append(r.Files, strings.Repeat("f", 96)) },
		"duplicate":               func(r *CheckpointRequest) { r.Files = []string{r.Files[0], r.Files[0]} },
		"file name":               func(r *CheckpointRequest) { r.Files = []string{"modified"} },
		"rules":                   func(r *CheckpointRequest) { r.Access.Digests = r.Access.Digests[:3] },
		"oversized":               func(r *CheckpointRequest) { r.Access.Allowed = make([]string, 4097) },
		"unconfirmed enable":      func(r *CheckpointRequest) { *r = f.operatorRequest("enable") },
		"unconfirmed disable":     func(r *CheckpointRequest) { *r = f.operatorRequest("disable") },
		"unknown":                 func(r *CheckpointRequest) { *r = f.operatorRequest("import") },
		"paths with policy":       func(r *CheckpointRequest) { *r = f.operatorRequest("paths"); r.Access.Allowed = []string{"modified"} },
		"paths with confirmation": func(r *CheckpointRequest) { *r = f.operatorRequest("paths"); r.Confirm = true },
		"review with files":       func(r *CheckpointRequest) { r.Action = "review"; r.Confirm = false; r.Revision = "" },
	} {
		t.Run(kind, func(t *testing.T) { q := r; change(&q); f.refuseOperator(t, q, ErrUnsafe) })
	}
	slots, err := os.ReadDir(filepath.Join(f.v.path, "slots"))
	must(t, err)
	if len(slots) != 0 {
		t.Fatal("invalid request allocated a slot")
	}
}

func TestCheckpointOperatorDiscovery(t *testing.T) {
	f := newCheckpointTest(t)
	probe := f.operatorRequest("paths")
	probe.ID = "session_c_0000003"
	disabled := func(r CheckpointRequest) {
		t.Helper()
		if got := f.operate(t, r, "paths"); !reflect.DeepEqual(got, CheckpointReport{Status: "paths"}) {
			t.Fatal("unexpected checkpoint on a disabled slot")
		}
	}
	disabled(probe)
	enable := f.operatorRequest("enable")
	enable.Confirm = true
	if !f.operate(t, enable, "enabled").Enabled {
		t.Fatal("missing opt-in")
	}
	f.refuseOperator(t, enable, ErrStale)
	paths := f.operatorRequest("paths")
	empty := f.operate(t, paths, "paths")
	if !empty.Enabled || empty.Pair != "" || len(empty.Paths) != 0 {
		t.Fatal("invented history before first capture")
	}
	l := f.lease(t)
	f.refuseOperator(t, paths, ErrBusy)
	must(t, l.Close())
	// Both reservations fit after the first probe. A full vault still
	// answers discovery for an unallocated project without taking a slot.
	b, err := f.v.Acquire(sessionB)
	must(t, err)
	must(t, b.Close())
	paths.ID = sessionB
	disabled(paths)
	if _, err := os.Lstat(filepath.Join(f.v.path, "slots", sessionB, "control/workspace")); !os.IsNotExist(err) {
		t.Fatal("probe imported a workspace")
	}
	disabled(probe)
	enable.ID = probe.ID
	f.refuseOperator(t, enable, ErrCapacity)
}

// Exercise opt-in before publishing a real, operator-visible generation.
func operatorPair(t *testing.T, before, after map[string]string) checkpointTest {
	t.Helper()
	limits := provisionLimits()
	limits.Workspace.Entries = 300
	v, err := OpenVault(vault(t), limits)
	must(t, err)
	t.Cleanup(func() { v.Close() })
	source, err := os.Open(vault(t))
	must(t, err)
	t.Cleanup(func() { source.Close() })
	f := checkpointTest{v: v, source: source, work: filepath.Join(v.path, "slots", sessionA, "control/workspace")}
	put := func(root, name, data string) {
		file := filepath.Join(root, name)
		must(t, os.MkdirAll(filepath.Dir(file), 0700))
		must(t, os.WriteFile(file, []byte(data), 0600))
	}
	for name, data := range before {
		put(source.Name(), name, data)
		f.files = append(f.files, name)
	}
	enable := f.operatorRequest("enable")
	enable.Confirm = true
	f.operate(t, enable, "enabled")
	w := f.prepare(t)
	must(t, w.root.Mkdir("pending", 0700))
	for name, data := range after {
		put(filepath.Join(f.work, "pending"), name, data)
	}
	parent, err := w.root.Open(".")
	must(t, err)
	defer parent.Close()
	dir, err := w.root.Open("pending")
	must(t, err)
	defer dir.Close()
	must(t, w.exchangeGeneration(parent, dir))
	must(t, w.publishCheckpoint(parent))
	must(t, w.lease.Close())
	return f
}

func TestCheckpointOperatorPaths(t *testing.T) {
	for _, n := range []int{128, 129} {
		files := map[string]string{}
		for i := range n {
			files[fmt.Sprintf("file%03d.txt", i)] = "synthetic payload"
		}
		f := operatorPair(t, nil, files)
		status := "paths"
		if n > 128 {
			status = "limited"
		}
		got := f.operate(t, f.operatorRequest("paths"), status)
		if !got.Enabled || !checkpointID(got.Pair) || got.Revision != "" || len(got.Changes) != 0 {
			t.Fatal("discovery must return the pair without an authorized review")
		}
		body, err := json.Marshal(got)
		must(t, err)
		if strings.Contains(string(body), "synthetic payload") {
			t.Fatal("discovery disclosed contents")
		}
		if n > 128 {
			if got.Paths != nil {
				t.Fatal("oversized discovery yielded a partial selection")
			}
		} else if len(got.Paths) != n || !slices.IsSorted(got.Paths) {
			t.Fatal("did not return the complete bounded list")
		}
	}
}

func TestCheckpointOperatorSelection(t *testing.T) {
	f := operatorPair(t, map[string]string{"x/y/old": "archived contents", "x/y/leave": "ignored", "file": "before"}, map[string]string{"file": "now", "created": "brand-new", "profiles.json": "hidden"})
	paths := f.operate(t, f.operatorRequest("paths"), "paths")
	if !slices.Equal(paths.Paths, []string{"created", "file", "x/y/leave", "x/y/old"}) {
		t.Fatal("wrong eligible paths")
	}
	q := f.operatorRequest("review")
	q.Pair, q.Epoch = paths.Pair, paths.Epoch
	q.Access.Digests = []string{"absent", "absent", "absent", "absent"}
	for _, allow := range [][]string{{"x", "x/y"}, {"x/y/old"}, {"x", "x/y/old"}, {"x/y", "x/y/old"}} {
		q.Access.Allowed = allow
		hidden := f.operate(t, q, "review")
		if hidden.Blocked != 5 || len(hidden.Changes) != 0 || len(hidden.Paths) != 0 {
			t.Fatal("missing file or ancestor grant disclosed a change")
		}
	}
	q.Access.Allowed = []string{"created", "file", "x", "x/y", "x/y/old"}
	review := f.operate(t, q, "review")
	if review.Blocked != 2 || len(review.Changes) != 3 || review.Pair != q.Pair || !checkpointID(review.Revision) {
		t.Fatal("wrong filtered preview")
	}
	modified, removed := review.Changes[1], review.Changes[2]
	if modified.Path != "file" || removed.Path != "x/y/old" || !slices.Equal(removed.CreateParents, []string{"x", "x/y"}) {
		t.Fatal("selection missing paths or parents")
	}
	q.Action = "restore"
	q.Confirm = true
	q.Files = []string{removed.ID, modified.ID}
	q.Revision = review.Revision
	stale := q
	stale.Pair = strings.Repeat("0", 96)
	f.refuseOperator(t, stale, ErrStale)
	result := f.operate(t, q, "restored")
	if !result.Enabled || result.Pair == q.Pair || !checkpointID(result.Pair) || !slices.Equal(result.Restored, q.Files) {
		t.Fatal("wrong restore receipt")
	}
	f.refuseOperator(t, q, ErrStale)
	for file, want := range map[string]string{"file": "before", "x/y/old": "archived contents", "created": "brand-new", "profiles.json": "hidden"} {
		expectCheckpointFile(t, filepath.Join(f.work, "current", file), want)
	}
	if _, err := os.Stat(filepath.Join(f.work, "current/x/y/leave")); !os.IsNotExist(err) {
		t.Fatal("restored a denied sibling")
	}
	disable := f.operatorRequest("disable")
	disable.Confirm = true
	disable.Revision = q.Pair
	f.refuseOperator(t, disable, ErrStale)
	disable.Revision = result.Pair
	if f.operate(t, disable, "disabled").Enabled {
		t.Fatal("opt-in remained active")
	}
}

func TestCheckpointOperatorAncestor(t *testing.T) {
	f := operatorPair(t, map[string]string{"a": "initial"}, map[string]string{"a": "edited"})
	dir := filepath.Join(f.source.Name(), ".pi")
	file := filepath.Join(dir, "sepia/permissions.json")
	must(t, os.MkdirAll(filepath.Dir(file), 0700))
	must(t, os.WriteFile(file, []byte("{}"), 0600))
	paths := f.operate(t, f.operatorRequest("paths"), "paths")
	digest, err := ruleDigest(file)
	must(t, err)
	q := f.operatorRequest("review")
	q.Pair, q.Epoch = paths.Pair, paths.Epoch
	q.Access = ReviewPolicy{Digests: []string{"absent", digest, "absent", "absent"}, Allowed: []string{"a"}}
	review := f.operate(t, q, "review")
	must(t, os.Rename(dir, dir+".old"))
	// Use an explicit directory timestamp even on coarse test filesystems.
	must(t, os.Chtimes(dir+".old", time.Unix(1, 0), time.Unix(1, 0)))
	must(t, os.Rename(dir+".old", dir))
	q.Action, q.Confirm, q.Revision, q.Files = "restore", true, review.Revision, []string{review.Changes[0].ID}
	f.refuseOperator(t, q, ErrStale)
	q.Epoch = f.operate(t, f.operatorRequest("paths"), "paths").Epoch
	if q.Epoch == paths.Epoch {
		t.Fatal("unobserved rule directory move")
	}
	f.refuseOperator(t, q, ErrStale)
	expectCheckpointFile(t, filepath.Join(f.work, "current/a"), "edited")
}

func TestCheckpointOperatorPolicy(t *testing.T) {
	const name = ".pi/sepia/permissions.json"
	f := operatorPair(t, map[string]string{"file": "before", name: "{ }"}, map[string]string{"file": "after", name: "{}"})
	agent := filepath.Join(filepath.Dir(f.v.path), "agent/sepia/permissions.json")
	project := filepath.Join(f.source.Name(), name)
	must(t, os.MkdirAll(filepath.Dir(agent), 0700))
	must(t, os.WriteFile(agent, []byte("{  }"), 0600))
	must(t, os.WriteFile(project, []byte("{   }"), 0600))
	q := f.operatorRequest("review")
	observed := f.operate(t, f.operatorRequest("paths"), "paths")
	q.Pair, q.Epoch = observed.Pair, observed.Epoch
	q.Access.Allowed = []string{"file"}
	for _, file := range []string{agent, project, filepath.Join(f.work, "current", name), filepath.Join(f.work, "previous", name)} {
		digest, err := ruleDigest(file)
		must(t, err)
		q.Access.Digests = append(q.Access.Digests, digest)
	}
	review := f.operate(t, q, "review")
	if len(review.Changes) != 1 || review.Changes[0].Path != "file" {
		t.Fatal("expected one authorized file")
	}
	for i := range q.Access.Digests {
		stale := q
		stale.Access.Digests = slices.Clone(q.Access.Digests)
		stale.Access.Digests[i] = "absent"
		f.refuseOperator(t, stale, ErrStale)
	}
	q.Action = "restore"
	q.Confirm = true
	q.Revision = review.Revision
	q.Files = []string{review.Changes[0].ID}
	// The same file is still authorized. Even a whitespace-only policy
	// rewrite invalidates both the old evidence and the old confirmation.
	must(t, os.WriteFile(project, []byte("{    }"), 0600))
	f.refuseOperator(t, q, ErrStale)
	digest, err := ruleDigest(project)
	must(t, err)
	q.Access.Digests[1] = digest
	q.Epoch = f.operate(t, f.operatorRequest("paths"), "paths").Epoch
	f.refuseOperator(t, q, ErrStale)
	// Reinstating precisely the same rules is still a new policy decision.
	must(t, os.WriteFile(project+".new", []byte("{   }"), 0600))
	must(t, os.Rename(project+".new", project))
	q.Access.Digests[1], err = ruleDigest(project)
	must(t, err)
	q.Epoch = observed.Epoch
	f.refuseOperator(t, q, ErrStale)
	q.Epoch = f.operate(t, f.operatorRequest("paths"), "paths").Epoch
	if q.Epoch == observed.Epoch {
		t.Fatal("lost rules replacement")
	}
	f.refuseOperator(t, q, ErrStale)
	expectCheckpointFile(t, filepath.Join(f.work, "current/file"), "after")
}
