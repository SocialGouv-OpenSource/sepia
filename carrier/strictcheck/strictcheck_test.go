package strictcheck

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"syscall"
	"testing"

	"sepia/carrier/instance"
)

// layout is a data root and a project a strict launch would accept, under a folder of the test's own.
type layout struct {
	root, data, project string
	host                Host
}

func newLayout(t *testing.T) *layout {
	t.Helper()
	root := t.TempDir()
	l := &layout{root: root, data: filepath.Join(root, "data", "sepia"), project: filepath.Join(root, "project")}
	for _, dir := range []string{l.data, l.project} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	l.writeConfig(t, []byte(`{"version":1,"cgroup":"/sys/fs/cgroup/owned","projects":[],"provider":{}}`))
	l.host = Host{
		DataRoot: func() (string, error) { return l.data, nil },
		Getwd:    func() (string, error) { return l.project, nil },
		Visible:  func(string) bool { return true },
	}
	return l
}

func (l *layout) config() string { return filepath.Join(l.data, ConfigName) }

func (l *layout) writeConfig(t *testing.T, body []byte) {
	t.Helper()
	os.Remove(l.config())
	if err := os.WriteFile(l.config(), body, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(l.config(), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestPreflightPassesAPrivateDeployment(t *testing.T) {
	l := newLayout(t)
	ready, code := Preflight(l.host)
	if code != OK {
		t.Fatalf("refused a private deployment: %s", code)
	}
	data, _ := filepath.EvalSymlinks(l.data)
	project, _ := filepath.EvalSymlinks(l.project)
	if ready.Data != data || ready.Project != project || !strings.Contains(string(ready.Config), `"version":1`) {
		t.Fatalf("preflight handed %+v", ready)
	}
}

func TestPreflightReachesEachRefusalAlone(t *testing.T) {
	fail := errors.New("synthetic")
	cases := []struct {
		want   Code
		change func(t *testing.T, l *layout)
	}{
		{DataRootUnresolved, func(t *testing.T, l *layout) { l.host.DataRoot = func() (string, error) { return "", fail } }},
		{DataRootMissing, func(t *testing.T, l *layout) {
			absent := filepath.Join(l.root, "absent")
			l.host.DataRoot = func() (string, error) { return absent, nil }
		}},
		{DataRootNotPrivate, func(t *testing.T, l *layout) { chmod(t, l.data, 0o750) }},
		{ProjectUnresolved, func(t *testing.T, l *layout) { l.host.Getwd = func() (string, error) { return "", fail } }},
		{ProjectMissing, func(t *testing.T, l *layout) {
			absent := filepath.Join(l.root, "gone")
			l.host.Getwd = func() (string, error) { return absent, nil }
		}},
		{DataRootHidden, func(t *testing.T, l *layout) {
			hidden, _ := filepath.EvalSymlinks(l.data)
			l.host.Visible = func(p string) bool { return p != hidden }
		}},
		{ProjectHidden, func(t *testing.T, l *layout) {
			hidden, _ := filepath.EvalSymlinks(l.project)
			l.host.Visible = func(p string) bool { return p != hidden }
		}},
		{ConfigMissing, func(t *testing.T, l *layout) {
			if err := os.Remove(l.config()); err != nil {
				t.Fatal(err)
			}
		}},
		{ConfigNotPrivate, func(t *testing.T, l *layout) { chmod(t, l.config(), 0o640) }},
		{ConfigNotPrivate, func(t *testing.T, l *layout) {
			target := filepath.Join(l.root, "elsewhere.json")
			if err := os.Rename(l.config(), target); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(target, l.config()); err != nil {
				t.Fatal(err)
			}
		}},
		{ConfigNotPrivate, func(t *testing.T, l *layout) {
			if err := os.Link(l.config(), filepath.Join(l.root, "second-name.json")); err != nil {
				t.Fatal(err)
			}
		}},
		{ConfigNotPrivate, func(t *testing.T, l *layout) {
			if err := os.Remove(l.config()); err != nil {
				t.Fatal(err)
			}
			if err := syscall.Mkfifo(l.config(), 0o600); err != nil {
				t.Fatal(err)
			}
		}},
		{ConfigNotPrivate, func(t *testing.T, l *layout) {
			if err := os.Remove(l.config()); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(l.config(), 0o700); err != nil {
				t.Fatal(err)
			}
		}},
		{ConfigTooLarge, func(t *testing.T, l *layout) { l.writeConfig(t, make([]byte, ConfigLimit+1)) }},
	}
	for i, c := range cases {
		t.Run(fmt.Sprintf("%d-%s", i, c.want), func(t *testing.T) {
			l := newLayout(t)
			c.change(t, l)
			if _, got := Preflight(l.host); got != c.want {
				t.Fatalf("want %s, got %s", c.want, got)
			}
		})
	}
}

func TestPreflightReadsADeploymentFileAtItsBound(t *testing.T) {
	l := newLayout(t)
	l.writeConfig(t, make([]byte, ConfigLimit))
	ready, code := Preflight(l.host)
	if code != OK || len(ready.Config) != ConfigLimit {
		t.Fatalf("a file of exactly the bound: %s, %d bytes", code, len(ready.Config))
	}
}

func TestPreflightNamesAnUnreadableDeploymentFile(t *testing.T) {
	l := newLayout(t)
	chmod(t, l.config(), 0o200)
	if f, err := os.Open(l.config()); err == nil {
		f.Close()
		t.Skip("this process keeps capabilities over its own files: a mode cannot make one unreadable")
	}
	if _, got := Preflight(l.host); got != ConfigUnreadable {
		t.Fatalf("want %s, got %s", ConfigUnreadable, got)
	}
}

func TestPreflightKeepsTheOrderOfALaunch(t *testing.T) {
	cases := []struct {
		want   Code
		change func(t *testing.T, l *layout)
	}{
		// The data root is judged before the project, and both before the deployment file.
		{DataRootNotPrivate, func(t *testing.T, l *layout) {
			chmod(t, l.data, 0o750)
			l.host.Getwd = func() (string, error) { return "", errors.New("synthetic") }
			os.Remove(l.config())
		}},
		// Both paths are resolved before either is judged visible.
		{ProjectMissing, func(t *testing.T, l *layout) {
			l.host.Visible = func(string) bool { return false }
			absent := filepath.Join(l.root, "gone")
			l.host.Getwd = func() (string, error) { return absent, nil }
		}},
		{DataRootHidden, func(t *testing.T, l *layout) { l.host.Visible = func(string) bool { return false } }},
		{ProjectHidden, func(t *testing.T, l *layout) {
			project, _ := filepath.EvalSymlinks(l.project)
			l.host.Visible = func(p string) bool { return p != project }
			os.Remove(l.config())
		}},
	}
	for i, c := range cases {
		t.Run(fmt.Sprintf("%d-%s", i, c.want), func(t *testing.T) {
			l := newLayout(t)
			c.change(t, l)
			if _, got := Preflight(l.host); got != c.want {
				t.Fatalf("want %s, got %s", c.want, got)
			}
		})
	}
}

func explicit([]byte) (bool, error)  { return false, nil }
func automatic([]byte) (bool, error) { return true, nil }

func statuses(r Report) []string {
	var out []string
	for _, c := range r.Checks {
		out = append(out, c.ID+":"+string(c.Status)+":"+string(c.Code))
	}
	return out
}

func TestInspectReportsEveryCheckInOrder(t *testing.T) {
	l := newLayout(t)
	report := Inspect(l.host, Inspection{Receipt: func() bool { return true }, Cgroup: explicit})
	want := []string{"data_root:ok:OK", "project:ok:OK", "host_paths:ok:OK", "config:ok:OK", "runtime_receipt:ok:OK", "runtime_archive:skip:RUNTIME_ARCHIVE_AT_LAUNCH", "config_shape:ok:OK", "cgroup:skip:CGROUP_PATH_AT_LAUNCH", "deployment:skip:DEPLOYMENT_AT_LAUNCH"}
	if got := statuses(report); !reflect.DeepEqual(got, want) || !report.Passed() || report.Version != 1 {
		t.Fatalf("report %v", got)
	}
	var ids []string
	for _, c := range report.Checks {
		ids = append(ids, c.ID)
	}
	if !reflect.DeepEqual(ids, CheckIDs) {
		t.Fatalf("ids %v", ids)
	}
}

func TestInspectDoesNotProbeAnAutomaticCgroup(t *testing.T) {
	l := newLayout(t)
	report := Inspect(l.host, Inspection{Receipt: func() bool { return true }, Cgroup: automatic})
	if got := statuses(report)[7]; got != "cgroup:skip:CGROUP_AUTO_NOT_PROBED" || !report.Passed() {
		t.Fatalf("auto cgroup: %s", got)
	}
}

func TestInspectStopsAtTheFirstRefusal(t *testing.T) {
	l := newLayout(t)
	os.Remove(l.config())
	asked := false
	report := Inspect(l.host, Inspection{Receipt: func() bool { return true }, Cgroup: func([]byte) (bool, error) { asked = true; return false, nil }})
	want := []string{"data_root:ok:OK", "project:ok:OK", "host_paths:ok:OK", "config:refused:CONFIG_MISSING", "runtime_receipt:skip:NOT_REACHED", "runtime_archive:skip:NOT_REACHED", "config_shape:skip:NOT_REACHED", "cgroup:skip:NOT_REACHED", "deployment:skip:NOT_REACHED"}
	if got := statuses(report); !reflect.DeepEqual(got, want) || report.Passed() || asked {
		t.Fatalf("report %v, shape asked %v", got, asked)
	}
}

func TestInspectRefusesABadReceiptAndABadShape(t *testing.T) {
	l := newLayout(t)
	report := Inspect(l.host, Inspection{Receipt: func() bool { return false }, Cgroup: explicit})
	if got := statuses(report); got[4] != "runtime_receipt:refused:RUNTIME_RECEIPT" || got[6] != "config_shape:skip:NOT_REACHED" || report.Passed() {
		t.Fatalf("receipt: %v", got)
	}
	report = Inspect(l.host, Inspection{Receipt: func() bool { return true }, Cgroup: func([]byte) (bool, error) { return false, errors.New("shape") }})
	if got := statuses(report); got[6] != "config_shape:refused:CONFIG_SCHEMA" || got[7] != "cgroup:skip:NOT_REACHED" || report.Passed() {
		t.Fatalf("shape: %v", got)
	}
}

// snapshot is every entry under root by what a write would change: kind, mode, size, times of
// content and status, inode and names. Access times are left out: a read may change them.
func snapshot(t *testing.T, root string) map[string]string {
	t.Helper()
	entries := map[string]string{}
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		info, err := os.Lstat(path)
		if err != nil {
			return err
		}
		st := info.Sys().(*syscall.Stat_t)
		entries[path] = fmt.Sprintf("%v %d %d %d.%d %d.%d %d", info.Mode(), info.Size(), st.Ino, st.Mtim.Sec, st.Mtim.Nsec, st.Ctim.Sec, st.Ctim.Nsec, st.Nlink)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return entries
}

func TestInspectWritesNothing(t *testing.T) {
	for _, cgroup := range []func([]byte) (bool, error){explicit, automatic} {
		l := newLayout(t)
		before := snapshot(t, l.root)
		Inspect(l.host, Inspection{Receipt: func() bool { return true }, Cgroup: cgroup})
		if after := snapshot(t, l.root); !reflect.DeepEqual(before, after) {
			t.Fatalf("a check changed the data root or the project:\n%v\n%v", before, after)
		}
	}
	l := newLayout(t)
	os.Remove(l.config())
	before := snapshot(t, l.root)
	Inspect(l.host, Inspection{Receipt: func() bool { return true }, Cgroup: explicit})
	if after := snapshot(t, l.root); !reflect.DeepEqual(before, after) {
		t.Fatal("a refused check made the deployment file or changed the data root")
	}
}

func TestReportsAndRefusalsNameNoPath(t *testing.T) {
	l := newLayout(t)
	chmod(t, l.config(), 0o644)
	report := Inspect(l.host, Inspection{Receipt: func() bool { return true }, Cgroup: explicit})
	var decoded Report
	if err := json.Unmarshal(report.JSON(), &decoded); err != nil || !reflect.DeepEqual(decoded, report) {
		t.Fatalf("report JSON: %v", err)
	}
	if strings.Count(string(report.JSON()), "\n") != 1 || !strings.HasSuffix(string(report.JSON()), "\n") {
		t.Fatal("the report is not one line")
	}
	for _, text := range []string{string(report.JSON()), report.Lines("en"), report.Lines("fr"), Refusal("en", ConfigNotPrivate), Refusal("fr", ConfigNotPrivate)} {
		if strings.Contains(text, l.root) {
			t.Fatalf("a path was said: %s", text)
		}
	}
	if !strings.Contains(report.Lines("en"), "config: refused, CONFIG_NOT_PRIVATE") || !strings.Contains(report.Lines("fr"), "config : refusée, CONFIG_NOT_PRIVATE") {
		t.Fatalf("lines: %s", report.Lines("en"))
	}
	for _, language := range []string{"en", "fr"} {
		refusal := Refusal(language, ConfigNotPrivate)
		if !strings.HasPrefix(refusal, "SEPIA_SANDBOX_UNAVAILABLE") || !strings.Contains(refusal, "CONFIG_NOT_PRIVATE") {
			t.Fatalf("refusal: %s", refusal)
		}
	}
}

func TestEveryCodeIsExplainedInBothLanguages(t *testing.T) {
	seen := map[Code]bool{}
	for _, code := range append([]Code{OK}, Codes...) {
		if seen[code] {
			t.Fatalf("duplicate code %s", code)
		}
		seen[code] = true
		key := "sandbox.code." + string(code)
		for _, language := range []string{"en", "fr"} {
			if instance.Text(language, key, nil) == key {
				t.Fatalf("%s has no %s explanation", code, language)
			}
		}
	}
	// Every refusal of the preflight belongs to a check of the report.
	var mapped []string
	for code := range preflightCheck {
		mapped = append(mapped, string(code))
	}
	sort.Strings(mapped)
	if len(mapped) != 11 {
		t.Fatalf("preflight codes %v", mapped)
	}
}

func TestOnlySelfStrictCheckIsACheck(t *testing.T) {
	if !CheckCommand([]string{"self", "strict", "check"}) {
		t.Fatal("self strict check is not a check")
	}
	for _, args := range [][]string{nil, {"self", "strict"}, {"self", "strict", "check", "--now"}, {"self", "strict", "verify"}, {"self", "gui"}, {"strict", "check"}, {"--mode", "json", "-p", "--", "self strict check"}} {
		if CheckCommand(args) {
			t.Fatalf("%v taken for a check", args)
		}
	}
}

func chmod(t *testing.T, path string, mode os.FileMode) {
	t.Helper()
	if err := os.Chmod(path, mode); err != nil {
		t.Fatal(err)
	}
}

func TestResultExitMapsOnlyInternalStatusesBack(t *testing.T) {
	for internal, want := range map[int]int{0: 0, 1: 0, 2: 0, 3: 0, 78: 0, 82: 0, 83: 1, 84: 2, 85: 3, 86: 0, 130: 0} {
		if got := ResultExit(internal); got != want {
			t.Fatalf("internal %d became %d", internal, got)
		}
	}
}

func TestSignalExitIsTheSignalsStatus(t *testing.T) {
	if SignalExit(syscall.SIGINT) != 130 || SignalExit(syscall.SIGTERM) != 143 {
		t.Fatal("signal statuses")
	}
}
