//go:build linux && amd64

// Package resource owns a finite, delegated cgroup v2 worker budget. It never
// discovers or enables host controllers, moves an existing process, or relaxes
// another group's limits. The caller provisions a private delegated subtree.
package resource

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"syscall"
)

var ErrUnavailable = errors.New("worker resource budget unavailable")
var ErrBusy = errors.New("worker resource budget still populated")

type Limits struct {
	MemoryBytes    int64
	Pids           int
	CPUQuotaMicros int
}

// Group owns exactly one freshly created leaf. Parent and worker groups must be
// within the same writable delegation. CPU is CFS bandwidth, not a total-work
// allowance; pids.max counts threads. Persistent storage needs a separate bound.
type Group struct {
	mu        sync.Mutex
	parent    *os.Root
	root      *os.Root
	directory *os.File
	name      string
	limits    Limits
	started   bool
}

func New(parent *os.File, name string, limits Limits) (*Group, error) {
	if parent == nil || !validName(name) || limits.MemoryBytes < 16<<20 || limits.MemoryBytes > 1<<40 || limits.MemoryBytes%4096 != 0 || limits.Pids < 16 || limits.Pids > 65536 || limits.CPUQuotaMicros < 1000 || limits.CPUQuotaMicros > 6_400_000 {
		return nil, ErrUnavailable
	}
	raw, err := parent.SyscallConn()
	if err != nil {
		return nil, ErrUnavailable
	}
	var duplicate int
	var failure error
	err = raw.Control(func(fd uintptr) {
		n, _, e := syscall.Syscall(syscall.SYS_FCNTL, fd, syscall.F_DUPFD_CLOEXEC, 0)
		if e != 0 {
			failure = e
			return
		}
		duplicate = int(n)
	})
	if err != nil || failure != nil {
		return nil, ErrUnavailable
	}
	held := os.NewFile(uintptr(duplicate), "resource-parent")
	defer held.Close()
	var fs syscall.Statfs_t
	if syscall.Fstatfs(int(held.Fd()), &fs) != nil || fs.Type != 0x63677270 {
		return nil, ErrUnavailable
	}
	provisioned, err := os.OpenRoot(fmt.Sprintf("/proc/self/fd/%d", held.Fd()))
	if err != nil {
		return nil, ErrUnavailable
	}
	keep := false
	defer func() {
		if !keep {
			provisioned.Close()
		}
	}()
	kind, err := read(provisioned, "cgroup.type")
	if err != nil || kind != "domain" {
		return nil, ErrUnavailable
	}
	controls, err := read(provisioned, "cgroup.subtree_control")
	if err != nil {
		return nil, ErrUnavailable
	}
	set := map[string]bool{}
	for _, controller := range strings.Fields(controls) {
		set[controller] = true
	}
	if !set["memory"] || !set["cpu"] || !set["pids"] {
		return nil, ErrUnavailable
	}
	if err := provisioned.Mkdir(name, 0700); err != nil {
		return nil, ErrUnavailable
	}
	group := &Group{parent: provisioned, name: name, limits: limits}
	keep = true
	fail := func(cause error) (*Group, error) {
		if cleanup := group.Close(); cleanup != nil {
			return group, errors.Join(ErrUnavailable, cause, cleanup)
		}
		return nil, errors.Join(ErrUnavailable, cause)
	}
	// This is our new leaf under an exclusive private delegation, never an
	// adopted name. Normalize only this object, independent of the caller's umask.
	if err := provisioned.Chmod(name, 0700); err != nil {
		return fail(err)
	}
	directory, err := provisioned.Open(name)
	if err != nil {
		return fail(err)
	}
	group.directory = directory
	root, err := os.OpenRoot(fmt.Sprintf("/proc/self/fd/%d", directory.Fd()))
	if err != nil {
		return fail(err)
	}
	group.root = root

	var setup error
	for _, control := range group.controls() {
		if err := write(root, control[0], control[1]); err != nil {
			setup = err
			break
		}
	}
	if setup == nil {
		setup = group.verify()
	}
	if setup != nil {
		return fail(setup)
	}
	return group, nil
}

func validName(name string) bool {
	if len(name) < 1 || len(name) > 80 {
		return false
	}
	for _, c := range name {
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '_') {
			return false
		}
	}
	return true
}
func (g *Group) controls() [][2]string {
	return [][2]string{{"memory.max", strconv.FormatInt(g.limits.MemoryBytes, 10)}, {"memory.swap.max", "0"}, {"memory.oom.group", "1"}, {"pids.max", strconv.Itoa(g.limits.Pids)}, {"cpu.max", strconv.Itoa(g.limits.CPUQuotaMicros) + " 100000"}}
}
func read(root *os.Root, name string) (string, error) {
	file, err := root.OpenFile(name, os.O_RDONLY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return "", err
	}
	defer file.Close()
	b, err := io.ReadAll(io.LimitReader(file, 4097))
	if err != nil || len(b) > 4096 {
		return "", ErrUnavailable
	}
	return strings.TrimSpace(string(b)), nil
}
func write(root *os.Root, name, value string) error {
	file, err := root.OpenFile(name, os.O_WRONLY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return err
	}
	n, err := file.WriteString(value)
	closed := file.Close()
	if err != nil {
		return err
	}
	if n != len(value) {
		return io.ErrShortWrite
	}
	return closed
}
func (g *Group) empty() error {
	value, err := read(g.root, "cgroup.events")
	if err != nil {
		return err
	}
	populated := ""
	for _, line := range strings.Split(value, "\n") {
		fields := strings.Fields(line)
		if len(fields) == 2 && fields[0] == "populated" {
			if populated != "" {
				return ErrUnavailable
			}
			populated = fields[1]
		}
	}
	if populated == "1" {
		return ErrBusy
	}
	if populated != "0" {
		return ErrUnavailable
	}
	return nil
}
func (g *Group) verify() error {
	// A frozen child can stall Go's exec handshake before a usable owner handle
	// returns. Delegation ancestors must also stay unfrozen under trusted control.
	events, err := read(g.root, "cgroup.events")
	if err != nil {
		return ErrUnavailable
	}
	frozen := ""
	for _, line := range strings.Split(events, "\n") {
		fields := strings.Fields(line)
		if len(fields) == 2 && fields[0] == "frozen" {
			if frozen != "" {
				return ErrUnavailable
			}
			frozen = fields[1]
		}
	}
	if frozen != "0" {
		return ErrUnavailable
	}
	if kind, err := read(g.root, "cgroup.type"); err != nil || kind != "domain" {
		return ErrUnavailable
	}
	if children, err := read(g.root, "cgroup.subtree_control"); err != nil || children != "" {
		return ErrUnavailable
	}
	for _, control := range g.controls() {
		value, err := read(g.root, control[0])
		if err != nil || value != control[1] {
			return ErrUnavailable
		}
	}
	return g.empty()
}

// Start holds the cgroup FD until the trusted starter finishes clone/exec. Go
// uses clone3 CLONE_INTO_CGROUP; unsupported kernels refuse, without migration or
// unbounded startup. The FD is never delegated in ExtraFiles. The starter is
// control code, exactly cmd.Start or immutable.Executable.Start, not worker data.
// An error must mean no child was successfully started; arbitrary callbacks that
// spawn and then report an unrelated error violate this contract.
func (g *Group) Start(cmd *exec.Cmd, start func(*exec.Cmd) error) error {
	if g == nil || cmd == nil || start == nil {
		return ErrUnavailable
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.root == nil || g.directory == nil || g.started || cmd.Process != nil {
		return ErrUnavailable
	}
	if err := g.verify(); err != nil {
		return err
	}
	before := cmd.SysProcAttr
	attributes := syscall.SysProcAttr{}
	if before != nil {
		attributes = *before
	}
	if attributes.UseCgroupFD {
		return ErrUnavailable
	}
	attributes.UseCgroupFD = true
	attributes.CgroupFD = int(g.directory.Fd())
	cmd.SysProcAttr = &attributes
	defer func() { cmd.SysProcAttr = before }()

	err := start(cmd)
	if err == nil || cmd.Process != nil {
		g.started = true
	}
	return err
}

// Close never signals or moves a process. A populated or changed leaf is retained
// for retry. The native owner calls this only after verified direct init reap.
func (g *Group) Close() error {
	if g == nil {
		return nil
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.parent == nil {
		return nil
	}
	// Before root opens, Start cannot have run. Kernel rmdir still rejects any
	// populated leaf. Retain the parent/name on failure so cleanup can be retried.
	// The delegation is exclusive and stable; workers never receive its path/FD.
	if g.root != nil {
		if err := g.empty(); err != nil {
			return err
		}
	}
	if g.directory != nil {
		held, err := g.directory.Stat()
		if err != nil {
			return err
		}
		named, err := g.parent.Stat(g.name)
		if err != nil || !os.SameFile(held, named) {
			return ErrUnavailable
		}
	}
	if err := g.parent.Remove(g.name); err != nil {
		return err
	}
	if g.root != nil {
		g.root.Close()
	}
	if g.directory != nil {
		g.directory.Close()
	}
	g.parent.Close()
	g.root = nil
	g.directory = nil
	g.parent = nil
	return nil
}
