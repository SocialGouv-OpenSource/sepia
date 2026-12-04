//go:build linux && amd64

// Package isolation qualifies individual Linux facilities. A successful preflight
// is not a production sandbox policy or an authorization to launch project code.
package isolation

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

var ErrUnavailable = errors.New("isolation capabilities unavailable")

// Facts are observations of the diagnostic child, not durable authority or a
// certificate for subsequent launches. Every worker must enforce its own policy.
type Facts struct {
	Namespaces          map[string]string `json:"namespaces"`
	NoNewPrivileges     bool              `json:"no_new_privileges"`
	CapabilitiesDropped bool              `json:"capabilities_dropped"`
	MarkerDenied        bool              `json:"marker_denied"`
	NestedUserDenied    bool              `json:"nested_user_denied"`
	PrivateEnvironment  bool              `json:"private_environment"`
	PrivateWritable     bool              `json:"private_writable"`
	ProbeReadOnly       bool              `json:"probe_read_only"`
}

var namespaceNames = [...]string{"mnt", "user", "pid", "net", "ipc", "uts", "cgroup"}

// Preflight executes only the trusted static diagnostic binary, never a project
// command. Both absolute executable paths must come from the supervisor's trusted,
// immutable local runtime installation, not a worker or PATH. Its process deadline
// does not promise to interrupt blocked kernel I/O during path inspection. It has no ordinary-exec
// fallback. Missing options/kernel facilities, timeout and malformed evidence all
// refuse qualification. This diagnostic filter is NOT the future worker policy.
func Preflight(ctx context.Context, launcher, probe string) (Facts, error) {
	if ctx == nil {
		return Facts{}, refusal("context")
	}
	if err := ctx.Err(); err != nil {
		return Facts{}, errors.Join(ErrUnavailable, err)
	}
	for _, path := range []string{launcher, probe} {
		if !filepath.IsAbs(path) {
			return Facts{}, refusal("executable-path")
		}
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0o111 == 0 || info.Mode()&(os.ModeSetuid|os.ModeSetgid) != 0 {
			return Facts{}, refusal("executable")
		}
	}
	parent, err := namespaces()
	if err != nil {
		return Facts{}, refusal("parent-namespaces")
	}
	_, _, errno := syscall.RawSyscall(syscall.SYS_GETPPID, 0, 0, 0)
	if errno != 0 {
		return Facts{}, refusal("parent-seccomp-marker")
	}
	filter, writer, err := os.Pipe()
	if err != nil {
		return Facts{}, refusal("filter-pipe")
	}
	defer filter.Close()
	_, err = writer.Write(diagnosticFilter())
	closeErr := writer.Close()
	if err != nil || closeErr != nil {
		return Facts{}, refusal("filter-write")
	}
	args := []string{
		"--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup",
		"--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL", "--die-with-parent", "--new-session", "--clearenv",
		"--ro-bind", probe, "/probe", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--dir", "/home/worker",
		"--setenv", "HOME", "/home/worker", "--setenv", "TMPDIR", "/tmp", "--setenv", "LANG", "C",
		"--chdir", "/home/worker", "--seccomp", "3", "--", "/probe",
	}
	bounded, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(bounded, launcher, args...)
	cmd.Env = []string{}
	cmd.Dir = "/"
	cmd.ExtraFiles = []*os.File{filter}
	cmd.WaitDelay = time.Second
	output := &boundedOutput{}
	cmd.Stdout = output
	// No inherited stdin or terminal; diagnostic stderr never becomes user text.
	cmd.Stderr = io.Discard
	if err := cmd.Run(); err != nil {
		if bounded.Err() != nil {
			return Facts{}, errors.Join(ErrUnavailable, bounded.Err())
		}
		return Facts{}, refusal("namespace-launch")
	}
	if err := bounded.Err(); err != nil {
		return Facts{}, errors.Join(ErrUnavailable, err)
	}
	var facts Facts
	decoder := json.NewDecoder(bytes.NewReader(output.Bytes()))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&facts); err != nil {
		return Facts{}, refusal("probe-response")
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		return Facts{}, refusal("probe-trailing-response")
	}
	if err := validate(facts, parent); err != nil {
		return Facts{}, err
	}
	if err := bounded.Err(); err != nil {
		return Facts{}, errors.Join(ErrUnavailable, err)
	}
	return facts, nil
}

func refusal(stage string) error { return fmt.Errorf("%w: %s", ErrUnavailable, stage) }

type boundedOutput struct{ bytes.Buffer }

func (b *boundedOutput) Write(p []byte) (int, error) {
	if len(p) > 8192-b.Len() {
		return 0, refusal("probe-output-limit")
	}
	return b.Buffer.Write(p)
}

func namespaces() (map[string]string, error) {
	result := make(map[string]string, len(namespaceNames))
	for _, name := range namespaceNames {
		value, err := os.Readlink("/proc/self/ns/" + name)
		if err != nil || value == "" {
			return nil, refusal("namespace-observation")
		}
		result[name] = value
	}
	return result, nil
}

func validate(facts Facts, parent map[string]string) error {
	if len(facts.Namespaces) != len(namespaceNames) {
		return refusal("namespace-count")
	}
	for _, name := range namespaceNames {
		if !namespaceIdentity(name, facts.Namespaces[name]) || !namespaceIdentity(name, parent[name]) || facts.Namespaces[name] == parent[name] {
			return refusal("namespace-" + name)
		}
	}
	if !facts.NoNewPrivileges {
		return refusal("no-new-privileges")
	}
	if !facts.CapabilitiesDropped {
		return refusal("capabilities")
	}
	if !facts.MarkerDenied {
		return refusal("seccomp-marker")
	}
	if !facts.NestedUserDenied {
		return refusal("nested-user-namespace")
	}
	if !facts.PrivateEnvironment {
		return refusal("environment")
	}
	if !facts.PrivateWritable {
		return refusal("private-writes")
	}
	if !facts.ProbeReadOnly {
		return refusal("read-only-runtime")
	}
	return nil
}

func namespaceIdentity(name, value string) bool {
	prefix := name + ":["
	if !strings.HasPrefix(value, prefix) || !strings.HasSuffix(value, "]") {
		return false
	}
	number := value[len(prefix) : len(value)-1]
	inode, err := strconv.ParseUint(number, 10, 64)
	return err == nil && inode != 0 && strconv.FormatUint(inode, 10) == number
}

// Observe runs only in the trusted diagnostic executable. Reading these fixed
// proc paths does not inventory host processes. No personal configuration is read.
func Observe() (Facts, error) {
	facts := Facts{}
	var err error
	facts.Namespaces, err = namespaces()
	if err != nil {
		return Facts{}, err
	}
	status, err := os.ReadFile("/proc/self/status")
	if err != nil {
		return Facts{}, refusal("status")
	}
	fields := map[string]string{}
	for _, line := range strings.Split(string(status), "\n") {
		key, value, ok := strings.Cut(line, ":")
		if ok {
			fields[key] = strings.TrimSpace(value)
		}
	}
	facts.NoNewPrivileges = fields["NoNewPrivs"] == "1"
	facts.CapabilitiesDropped = true
	for _, key := range []string{"CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"} {
		if fields[key] != "0000000000000000" {
			facts.CapabilitiesDropped = false
		}
	}
	_, _, errno := syscall.RawSyscall(syscall.SYS_GETPPID, 0, 0, 0)
	facts.MarkerDenied = errno == syscall.EACCES && fields["Seccomp"] == "2"
	facts.PrivateEnvironment = len(os.Environ()) == 4 && os.Getenv("HOME") == "/home/worker" && os.Getenv("TMPDIR") == "/tmp" && os.Getenv("LANG") == "C" && os.Getenv("PWD") == "/home/worker"
	// Refuse direct/misconfigured invocation before any fork or private-file write.
	if !facts.MarkerDenied || !facts.NoNewPrivileges || !facts.CapabilitiesDropped || !facts.PrivateEnvironment {
		return Facts{}, refusal("diagnostic-boundary")
	}
	self, selfErr := os.Stat("/proc/self/exe")
	target, targetErr := os.Stat("/probe")
	if selfErr != nil || targetErr != nil || !target.Mode().IsRegular() || !os.SameFile(self, target) {
		return Facts{}, refusal("diagnostic-identity")
	}
	file, err := os.OpenFile("/probe", os.O_WRONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	// An executable can refuse writes with ETXTBSY or EACCES before EROFS.
	// Verify the mount flag as well; a write refusal alone proves no isolation.
	var filesystem syscall.Statfs_t
	statErr := syscall.Statfs("/probe", &filesystem)
	facts.ProbeReadOnly = err != nil && statErr == nil && filesystem.Flags&1 != 0 // ST_RDONLY
	if file != nil {
		file.Close()
	}

	if !facts.ProbeReadOnly {
		return Facts{}, refusal("diagnostic-mount")
	}

	// unshare(CLONE_NEWUSER) is not a valid capability probe from a multithreaded
	// Go runtime: EINVAL can mean threads, not confinement. Ask fork/exec to create
	// a new user namespace before the new Go runtime exists instead.
	nestedContext, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	nested := exec.CommandContext(nestedContext, "/probe", "--nested-user-probe")
	nested.Env = []string{}
	nested.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER}
	err = nested.Run()
	facts.NestedUserDenied = errors.Is(err, syscall.EPERM) || errors.Is(err, syscall.ENOSPC)
	if !facts.NestedUserDenied {
		return Facts{}, refusal("diagnostic-nested-user")
	}
	facts.PrivateWritable = true
	for _, dir := range []string{"/home/worker", "/tmp"} {
		file, err := os.CreateTemp(dir, "sepia-probe-")
		if err != nil {
			facts.PrivateWritable = false
			continue
		}
		name := file.Name()
		if _, err := file.WriteString("synthetic"); err != nil {
			facts.PrivateWritable = false
		}
		if file.Close() != nil {
			facts.PrivateWritable = false
		}
		if os.Remove(name) != nil {
			facts.PrivateWritable = false
		}
	}
	return facts, nil
}

// A fixed amd64 capability probe: validate the ABI and deny only getppid with
// EACCES as an observable marker. Everything else is allowed by this filter.
// This must never be reused as a worker security policy.
func diagnosticFilter() []byte {
	instructions := []syscall.SockFilter{
		{Code: 0x20, K: 4},                 // seccomp_data.arch
		{Code: 0x15, Jt: 1, K: 0xc000003e}, // AUDIT_ARCH_X86_64
		{Code: 0x06, K: 0x80000000},        // SECCOMP_RET_KILL_PROCESS
		{Code: 0x20, K: 0},                 // seccomp_data.nr
		{Code: 0x15, Jf: 1, K: syscall.SYS_GETPPID},
		{Code: 0x06, K: 0x00050000 | uint32(syscall.EACCES)},
		{Code: 0x06, K: 0x7fff0000}, // SECCOMP_RET_ALLOW (diagnostic only)
	}
	var buffer bytes.Buffer
	_ = binary.Write(&buffer, binary.LittleEndian, instructions)
	return buffer.Bytes()
}
