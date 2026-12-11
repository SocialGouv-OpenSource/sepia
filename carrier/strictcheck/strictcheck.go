// Package strictcheck holds what the strict carrier checks on the host before it starts its
// bootstrap: the data root, the project, and the private deployment file. A launch and
// `sepia self strict check` call the same Preflight, in the same order, so a check says exactly
// what a launch would refuse. Nothing here writes, starts a process, opens a bus or loads a
// credential, and no refusal carries a path or the content of a file: only a code of a closed set.
package strictcheck

import (
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"

	"sepia/carrier/instance"
)

// Code names why the strict carrier refuses to start. The set is closed: every refusal of a
// launch carries one of these, and each has an English and a French explanation in the
// carrier's catalog under "sandbox.code.<code>".
type Code string

const (
	OK Code = "OK"

	// Preflight, in the order a launch meets them.
	DataRootUnresolved Code = "DATA_ROOT_UNRESOLVED"
	DataRootMissing    Code = "DATA_ROOT_MISSING"
	DataRootNotPrivate Code = "DATA_ROOT_NOT_PRIVATE"
	ProjectUnresolved  Code = "PROJECT_UNRESOLVED"
	ProjectMissing     Code = "PROJECT_MISSING"
	DataRootHidden     Code = "DATA_ROOT_HIDDEN"
	ProjectHidden      Code = "PROJECT_HIDDEN"
	ConfigMissing      Code = "CONFIG_MISSING"
	ConfigNotPrivate   Code = "CONFIG_NOT_PRIVATE"
	ConfigUnreadable   Code = "CONFIG_UNREADABLE"
	ConfigTooLarge     Code = "CONFIG_TOO_LARGE"

	// After the preflight, in a launch's order.
	RuntimeReceipt   Code = "RUNTIME_RECEIPT"
	RuntimeArchive   Code = "RUNTIME_ARCHIVE"
	BootstrapImage   Code = "BOOTSTRAP_IMAGE"
	ConfigSchema     Code = "CONFIG_SCHEMA"
	CgroupDelegation Code = "CGROUP_DELEGATION"
	BootstrapFailed  Code = "BOOTSTRAP_FAILED"

	// What a check does not decide, and leaves to a launch.
	NotReached             Code = "NOT_REACHED"
	RuntimeArchiveAtLaunch Code = "RUNTIME_ARCHIVE_AT_LAUNCH"
	CgroupAutoNotProbed    Code = "CGROUP_AUTO_NOT_PROBED"
	CgroupPathAtLaunch     Code = "CGROUP_PATH_AT_LAUNCH"
	DeploymentAtLaunch     Code = "DEPLOYMENT_AT_LAUNCH"
)

// Codes is the closed set, in the order a launch meets the refusals, then the codes of a skip.
var Codes = []Code{
	DataRootUnresolved, DataRootMissing, DataRootNotPrivate, ProjectUnresolved, ProjectMissing,
	DataRootHidden, ProjectHidden, ConfigMissing, ConfigNotPrivate, ConfigUnreadable, ConfigTooLarge,
	RuntimeReceipt, RuntimeArchive, BootstrapImage, ConfigSchema, CgroupDelegation, BootstrapFailed,
	NotReached, RuntimeArchiveAtLaunch, CgroupAutoNotProbed, CgroupPathAtLaunch, DeploymentAtLaunch,
}

// ConfigLimit is the largest private deployment file a launch reads.
const ConfigLimit = 1 << 20

// ConfigName is the private deployment file, under the data root.
const ConfigName = "sandbox.json"

// Host is what the preflight asks of the machine besides the file system: the data root as the
// carrier names it, the working directory, and whether the bootstrap's mounts leave a path
// visible. The strict carrier passes instance.DataRoot, os.Getwd and bootstrap.HostPathVisible.
type Host struct {
	DataRoot func() (string, error)
	Getwd    func() (string, error)
	Visible  func(string) bool
}

// Preflighted is what a preflight that passed hands the launch: the real data root, the real
// project, and the bytes of the deployment file.
type Preflighted struct {
	Data, Project string
	Config        []byte
}

// Preflight makes the host checks of a strict launch, in its order, and stops at the first
// refusal. It reads the deployment file and writes nothing.
func Preflight(h Host) (Preflighted, Code) {
	var out Preflighted
	data, err := h.DataRoot()
	if err != nil {
		return out, DataRootUnresolved
	}
	data, err = filepath.EvalSymlinks(data)
	if err != nil {
		return out, DataRootMissing
	}
	if instance.PrivateFolder(data) != nil {
		return out, DataRootNotPrivate
	}
	project, err := h.Getwd()
	if err != nil {
		return out, ProjectUnresolved
	}
	project, err = filepath.EvalSymlinks(project)
	if err != nil {
		return out, ProjectMissing
	}
	// The mount used by the bootstrap must not hide an authority or the project.
	if !h.Visible(data) {
		return out, DataRootHidden
	}
	if !h.Visible(project) {
		return out, ProjectHidden
	}
	raw, code := readConfig(filepath.Join(data, ConfigName))
	if code != OK {
		return out, code
	}
	return Preflighted{Data: data, Project: project, Config: raw}, OK
}

// readConfig opens the deployment file without following a final link and without waiting on a
// pipe, judges it by its descriptor (a private regular file with one name), and reads at most one
// byte past the bound. OpenPrivate never creates the file.
func readConfig(path string) ([]byte, Code) {
	config, err := instance.OpenPrivate(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK)
	if err != nil {
		var refused *instance.NotOwn
		switch {
		case errors.Is(err, fs.ErrNotExist):
			return nil, ConfigMissing
		case errors.As(err, &refused), errors.Is(err, syscall.ELOOP):
			return nil, ConfigNotPrivate
		default:
			return nil, ConfigUnreadable
		}
	}
	raw, err := io.ReadAll(io.LimitReader(config, ConfigLimit+1))
	config.Close()
	if err != nil {
		return nil, ConfigUnreadable
	}
	if len(raw) > ConfigLimit {
		return nil, ConfigTooLarge
	}
	return raw, OK
}

// Status is the state of one check of a report.
type Status string

const (
	Passed  Status = "ok"
	Refused Status = "refused"
	Skipped Status = "skip"
)

// Check is one line of a report. ID and Code come from closed sets: a report never holds a path.
type Check struct {
	ID     string `json:"id"`
	Status Status `json:"status"`
	Code   Code   `json:"code"`
}

// Report is what `sepia self strict check` prints on its standard output.
type Report struct {
	Version int     `json:"version"`
	Checks  []Check `json:"checks"`
}

// The identifiers of the checks, in a launch's order.
const (
	CheckDataRoot       = "data_root"
	CheckProject        = "project"
	CheckHostPaths      = "host_paths"
	CheckConfig         = "config"
	CheckRuntimeReceipt = "runtime_receipt"
	CheckRuntimeArchive = "runtime_archive"
	CheckConfigShape    = "config_shape"
	CheckCgroup         = "cgroup"
	CheckDeployment     = "deployment"
)

// CheckIDs are the checks of a report, in order.
var CheckIDs = []string{CheckDataRoot, CheckProject, CheckHostPaths, CheckConfig, CheckRuntimeReceipt, CheckRuntimeArchive, CheckConfigShape, CheckCgroup, CheckDeployment}

// preflightCheck says which check of a report a preflight refusal belongs to.
var preflightCheck = map[Code]string{
	DataRootUnresolved: CheckDataRoot, DataRootMissing: CheckDataRoot, DataRootNotPrivate: CheckDataRoot,
	ProjectUnresolved: CheckProject, ProjectMissing: CheckProject,
	DataRootHidden: CheckHostPaths, ProjectHidden: CheckHostPaths,
	ConfigMissing: CheckConfig, ConfigNotPrivate: CheckConfig, ConfigUnreadable: CheckConfig, ConfigTooLarge: CheckConfig,
}

// Inspection is what a check needs of the strict build itself: whether its embedded receipt
// describes its embedded runtime, and how the delegation step reads the cgroup of a deployment
// file without acquiring anything (auto is the explicit "auto" sentinel).
type Inspection struct {
	Receipt func() bool
	Cgroup  func(raw []byte) (auto bool, err error)
}

// Inspect runs the checks of `sepia self strict check`: the same Preflight a launch runs, the
// receipt, then the deployment file's shape as the delegation step reads it. It stops at the
// first refusal, as a launch does: every later check is skipped as not reached. What only a launch
// decides (the runtime archive's authentication, a cgroup, the deployment's full schema) is a skip
// with its own code. It writes nothing, acquires no scope and contacts no bus.
func Inspect(h Host, in Inspection) Report {
	report := Report{Version: 1}
	refused := false
	add := func(id string, status Status, code Code) {
		if refused {
			report.Checks = append(report.Checks, Check{ID: id, Status: Skipped, Code: NotReached})
			return
		}
		if status == Refused {
			refused = true
		}
		report.Checks = append(report.Checks, Check{ID: id, Status: status, Code: code})
	}
	ready, code := Preflight(h)
	failed := preflightCheck[code]
	for _, id := range []string{CheckDataRoot, CheckProject, CheckHostPaths, CheckConfig} {
		if id == failed {
			add(id, Refused, code)
		} else {
			add(id, Passed, OK)
		}
	}
	if in.Receipt() {
		add(CheckRuntimeReceipt, Passed, OK)
	} else {
		add(CheckRuntimeReceipt, Refused, RuntimeReceipt)
	}
	add(CheckRuntimeArchive, Skipped, RuntimeArchiveAtLaunch)
	auto := false
	if !refused {
		var err error
		if auto, err = in.Cgroup(ready.Config); err != nil {
			add(CheckConfigShape, Refused, ConfigSchema)
		} else {
			add(CheckConfigShape, Passed, OK)
		}
	} else {
		add(CheckConfigShape, Skipped, NotReached)
	}
	if auto {
		add(CheckCgroup, Skipped, CgroupAutoNotProbed)
	} else {
		add(CheckCgroup, Skipped, CgroupPathAtLaunch)
	}
	add(CheckDeployment, Skipped, DeploymentAtLaunch)
	return report
}

// Passed says whether every check passed or was skipped: the status a check exits 0 with.
func (r Report) Passed() bool {
	for _, c := range r.Checks {
		if c.Status != Passed && c.Status != Skipped {
			return false
		}
	}
	return true
}

// JSON is the report as one line: version, then the checks, each of a closed id, status and code.
func (r Report) JSON() []byte {
	raw, err := json.Marshal(r)
	if err != nil {
		// A report holds strings of closed sets and an int: it always encodes.
		panic(err)
	}
	return append(raw, '\n')
}

// Lines are the report as the user reads it, one line a check then a verdict, in language.
func (r Report) Lines(language string) string {
	text := ""
	for _, c := range r.Checks {
		params := map[string]any{"id": c.ID, "code": string(c.Code), "reason": instance.Text(language, "sandbox.code."+string(c.Code), nil)}
		switch c.Status {
		case Passed:
			text += instance.Text(language, "sandbox.checkPassed", params) + "\n"
		case Refused:
			text += instance.Text(language, "sandbox.checkRefused", params) + "\n"
		default:
			text += instance.Text(language, "sandbox.checkSkipped", params) + "\n"
		}
	}
	if r.Passed() {
		return text + instance.Text(language, "sandbox.checkReady", nil) + "\n"
	}
	return text + instance.Text(language, "sandbox.checkNotReady", nil) + "\n"
}

// Refusal is the text a launch writes on its error output when it refuses with code: the fixed
// unavailability message, then the code and its explanation. It names no path.
func Refusal(language string, code Code) string {
	return instance.Text(language, "sandbox.unavailable", nil) + " " + instance.Text(language, "sandbox.unavailableCode", map[string]any{"code": string(code), "reason": instance.Text(language, "sandbox.code."+string(code), nil)})
}

// CheckCommand says whether args are `self strict check`, which the strict carrier answers before
// anything of a launch. Any other word after `self strict` is a launch's, and refused there.
func CheckCommand(args []string) bool {
	return len(args) == 3 && args[0] == "self" && args[1] == "strict" && args[2] == "check"
}

// ResultExit maps the internal status the authenticated host ends a headless print session with
// (83, 84, 85, admitted by bootstrap.HeadlessExit) back to the status the user reads: 1 a model
// error, 2 a blocked call, 3 an incomplete stream. Any other status is no result: 0.
func ResultExit(internal int) int {
	if internal >= 83 && internal <= 85 {
		return internal - 82
	}
	return 0
}

// SignalExit is the status of a process a signal ended: 130 for SIGINT, 143 for SIGTERM.
func SignalExit(received os.Signal) int {
	if received == syscall.SIGINT {
		return 130
	}
	return 143
}
