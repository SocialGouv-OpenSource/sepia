//go:build linux && amd64

// Package delegation acquires a new systemd user scope for this launcher alone.
// It never adopts a unit, migrates another PID, or enables an ancestor controller.
package delegation

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/godbus/dbus/v5"
)

var ErrUnavailable = errors.New("SEPIA_DELEGATION_UNAVAILABLE")

const manager = "org.freedesktop.systemd1"
const managerPath = dbus.ObjectPath("/org/freedesktop/systemd1")

type property struct {
	Name  string
	Value dbus.Variant
}
type auxiliary struct {
	Name       string
	Properties []property
}

// Resolve only replaces the explicit auto sentinel. No session/HTTP argument can
// choose a unit, PID, bus, executable or resource budget.
func Resolve(ctx context.Context, raw []byte) ([]byte, error) {
	return resolve(raw, func() (string, error) { return Acquire(ctx) })
}

// errClassified ends a classification where Resolve would acquire a scope.
var errClassified = errors.New("classification acquires no scope")

// Classify applies Resolve's own validation and reports whether the file asks for the explicit
// auto sentinel, without acquiring anything: no bus is contacted and nothing is written.
func Classify(raw []byte) (auto bool, err error) {
	_, err = resolve(raw, func() (string, error) { auto = true; return "", errClassified })
	if auto {
		return true, nil
	}
	return false, err
}

func resolve(raw []byte, acquire func() (string, error)) ([]byte, error) {
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil || fields == nil {
		return nil, ErrUnavailable
	}
	var value string
	if json.Unmarshal(fields["cgroup"], &value) != nil {
		return nil, ErrUnavailable
	}
	if value != "auto" {
		return raw, nil
	}
	if len(fields) != 4 || string(fields["version"]) != "1" || fields["projects"] == nil || fields["provider"] == nil {
		return nil, ErrUnavailable
	}
	path, err := acquire()
	if err != nil {
		return nil, ErrUnavailable
	}
	fields["cgroup"], err = json.Marshal(path)
	if err != nil {
		return nil, err
	}
	return json.Marshal(fields)
}

func scopeProperties(pid uint32) []property {
	return []property{
		{"Description", dbus.MakeVariant("Sepia strict runtime")},
		{"PIDs", dbus.MakeVariant([]uint32{pid})},
		{"Delegate", dbus.MakeVariant(true)},
		{"CollectMode", dbus.MakeVariant("inactive-or-failed")},
		{"MemoryMax", dbus.MakeVariant(uint64(4 << 30))},
		{"MemorySwapMax", dbus.MakeVariant(uint64(0))},
		{"TasksMax", dbus.MakeVariant(uint64(1024))},
		{"CPUQuotaPerSecUSec", dbus.MakeVariant(uint64(2_000_000))},
		{"CPUQuotaPeriodUSec", dbus.MakeVariant(uint64(100_000))},
		{"RuntimeMaxUSec", dbus.MakeVariant(uint64(3_600_000_000))},
		{"TimeoutStopUSec", dbus.MakeVariant(uint64(30_000_000))},
	}
}

// Acquire runs before any PID namespace or worker is started. systemd owns scope
// cleanup after its last process exits; the bootstrap owns descendant lifetime.
// A failed acquisition never retries through an unconstrained execution path.
func Acquire(parent context.Context) (result string, failure error) {
	stage := "context"
	defer func() {
		if failure != nil {
			failure = fmt.Errorf("%w: %s: %v", ErrUnavailable, stage, failure)
		}
	}()
	if parent == nil {
		return "", ErrUnavailable
	}
	ctx, cancel := context.WithTimeout(parent, 10*time.Second)
	defer cancel()
	stage = "connect"
	address := fmt.Sprintf("/run/user/%d/bus", os.Getuid())
	raw, err := (&net.Dialer{}).DialContext(ctx, "unix", address)
	if err != nil {
		return "", ErrUnavailable
	}
	defer raw.Close()
	deadline, _ := ctx.Deadline()
	raw.SetDeadline(deadline)
	conn, err := dbus.NewConn(raw)
	if err != nil {
		return "", ErrUnavailable
	}
	defer conn.Close()
	stage = "authenticate"
	if conn.Auth([]dbus.Auth{dbus.AuthExternal(strconv.Itoa(os.Getuid()))}) != nil || conn.Hello() != nil {
		return "", ErrUnavailable
	}
	return acquireScope(ctx, conn, prepare)
}

type scopeBus interface {
	Names() []string
	BusObject() dbus.BusObject
	Object(string, dbus.ObjectPath) dbus.BusObject
}

func acquireScope(ctx context.Context, conn scopeBus, prepareScope func(string, string, uint32) (string, error)) (result string, failure error) {
	stage := "bus-identity"
	defer func() {
		if failure != nil {
			failure = fmt.Errorf("%w: %s: %v", ErrUnavailable, stage, failure)
		}
	}()
	var pid, uid uint32
	bus := conn.BusObject()
	names := conn.Names()
	if len(names) == 0 {
		return "", ErrUnavailable
	}
	stage = "owner-pid"
	if bus.CallWithContext(ctx, "org.freedesktop.DBus.GetConnectionUnixProcessID", 0, names[0]).Store(&pid) != nil || pid != uint32(os.Getpid()) {
		return "", ErrUnavailable
	}
	stage = "manager-uid"
	if bus.CallWithContext(ctx, "org.freedesktop.DBus.GetConnectionUnixUser", 0, manager).Store(&uid) != nil || uid != uint32(os.Getuid()) {
		return "", ErrUnavailable
	}
	nonce := make([]byte, 16)
	if _, err := rand.Read(nonce); err != nil {
		return "", ErrUnavailable
	}
	unit := "sepia-strict-" + hex.EncodeToString(nonce) + ".scope"
	object := conn.Object(manager, managerPath)
	var job dbus.ObjectPath
	stage = "create-scope"
	if object.CallWithContext(ctx, manager+".Manager.StartTransientUnit", 0, unit, "fail", scopeProperties(pid), []auxiliary{}).Store(&job) != nil {
		return "", ErrUnavailable
	}
	stage = "scope-state"
	for ctx.Err() == nil {
		var path dbus.ObjectPath
		if object.CallWithContext(ctx, manager+".Manager.GetUnit", 0, unit).Store(&path) == nil {
			target := conn.Object(manager, path)
			get := func(iface, key string) (dbus.Variant, error) {
				var v dbus.Variant
				e := target.CallWithContext(ctx, "org.freedesktop.DBus.Properties.Get", 0, manager+"."+iface, key).Store(&v)
				return v, e
			}
			active, e := get("Unit", "ActiveState")
			if e == nil && active.Value() == "active" {
				stage = "scope-properties"
				group, e := get("Scope", "ControlGroup")
				if e != nil {
					return "", ErrUnavailable
				}
				delegated, e := get("Scope", "Delegate")
				if e != nil || delegated.Value() != true {
					return "", ErrUnavailable
				}
				transient, e := get("Unit", "Transient")
				if e != nil || transient.Value() != true {
					return "", ErrUnavailable
				}
				relative, ok := group.Value().(string)
				if !ok {
					return "", ErrUnavailable
				}
				stage = "hierarchy"
				return prepareScope(relative, unit, pid)
			}
			if e == nil && active.Value() == "failed" {
				return "", ErrUnavailable
			}
		}
		select {
		case <-ctx.Done():
		case <-time.After(20 * time.Millisecond):
		}
	}
	return "", ErrUnavailable
}

func validPath(relative, unit string) bool {
	return strings.HasPrefix(unit, "sepia-strict-") && len(unit) == len("sepia-strict-")+32+len(".scope") && strings.HasSuffix(unit, ".scope") &&
		filepath.IsAbs(relative) && filepath.Clean(relative) == relative && filepath.Base(relative) == unit && !strings.ContainsAny(relative, "\x00\r\n")
}

// os.Root resolves in-root symlinks before OpenFile; O_NOFOLLOW alone does not
// preserve the final-component contract. Check kind and opened inode as well.
func openControl(root *os.Root, name string, flags int) (*os.File, error) {
	before, e := root.Lstat(name)
	if e != nil || !before.Mode().IsRegular() {
		return nil, ErrUnavailable
	}
	f, e := root.OpenFile(name, flags|syscall.O_NOFOLLOW, 0)
	if e != nil {
		return nil, e
	}
	after, e := f.Stat()
	if e != nil || !os.SameFile(before, after) {
		f.Close()
		return nil, ErrUnavailable
	}
	return f, nil
}
func read(root *os.Root, name string) (string, error) {
	f, e := openControl(root, name, os.O_RDONLY)
	if e != nil {
		return "", e
	}
	defer f.Close()
	b, e := io.ReadAll(io.LimitReader(f, 4097))
	if e != nil || len(b) > 4096 {
		return "", ErrUnavailable
	}
	return strings.TrimSpace(string(b)), nil
}
func write(root *os.Root, name, value string) error {
	f, e := openControl(root, name, os.O_WRONLY)
	if e != nil {
		return e
	}
	n, e := f.WriteString(value)
	c := f.Close()
	if e != nil || c != nil || n != len(value) {
		return ErrUnavailable
	}
	return nil
}
func hasControllers(s string) bool {
	set := map[string]bool{}
	for _, v := range strings.Fields(s) {
		set[v] = true
	}
	return set["cpu"] && set["memory"] && set["pids"]
}

// A host may expose a legacy controller alongside its unified v2 hierarchy.
func unifiedPath(body string) string {
	var result string
	for _, line := range strings.Split(strings.TrimSpace(body), "\n") {
		if strings.HasPrefix(line, "0::") {
			if result != "" {
				return ""
			}
			result = strings.TrimPrefix(line, "0::")
		}
	}
	return result
}
func prepare(relative, unit string, pid uint32) (result string, failure error) {
	stage := "path"
	defer func() {
		if failure != nil {
			failure = fmt.Errorf("%w: %s: %v", ErrUnavailable, stage, failure)
		}
	}()
	if !validPath(relative, unit) || pid != uint32(os.Getpid()) {
		return "", ErrUnavailable
	}
	stage = "membership"
	self, err := os.ReadFile("/proc/self/cgroup")
	if err != nil || unifiedPath(string(self)) != relative {
		return "", ErrUnavailable
	}
	path := "/sys/fs/cgroup" + relative
	stage = "open-group"
	fd, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_DIRECTORY, 0)
	if err != nil {
		return "", ErrUnavailable
	}
	defer fd.Close()
	stage = "filesystem"
	var stat syscall.Statfs_t
	if syscall.Fstatfs(int(fd.Fd()), &stat) != nil || stat.Type != 0x63677270 {
		return "", ErrUnavailable
	}
	stage = "open-root"
	root, err := os.OpenRoot(fmt.Sprintf("/proc/self/fd/%d", fd.Fd()))
	if err != nil {
		return "", ErrUnavailable
	}
	defer root.Close()
	stage = "initialize"
	if err = initialize(kernelHierarchy{root}, pid); err != nil {
		return "", err
	}
	return path, nil
}

type hierarchy interface {
	read(string) (string, error)
	write(string, string) error
	mkdir(string) error
}
type kernelHierarchy struct{ root *os.Root }

func (h kernelHierarchy) read(n string) (string, error) { return read(h.root, n) }
func (h kernelHierarchy) write(n, v string) error       { return write(h.root, n, v) }
func (h kernelHierarchy) mkdir(n string) error          { return h.root.Mkdir(n, 0700) }
func initialize(root hierarchy, pid uint32) (failure error) {
	stage := "owner-only"
	defer func() {
		if failure != nil {
			failure = fmt.Errorf("%w: %s", ErrUnavailable, stage)
		}
	}()
	id := strconv.FormatUint(uint64(pid), 10)
	procs, e := root.read("cgroup.procs")
	if e != nil || procs != id {
		return ErrUnavailable
	}
	stage = "controllers"
	controllers, e := root.read("cgroup.controllers")
	if e != nil || !hasControllers(controllers) {
		return ErrUnavailable
	}
	stage = "domain"
	kind, e := root.read("cgroup.type")
	if e != nil || kind != "domain" {
		return ErrUnavailable
	}
	stage = "budgets"
	for name, want := range map[string]string{"memory.max": "4294967296", "memory.swap.max": "0", "pids.max": "1024", "cpu.max": "200000 100000"} {
		got, e := root.read(name)
		if e != nil || got != want {
			return ErrUnavailable
		}
	}
	stage = "create-owner"
	if root.mkdir("owner") != nil {
		return ErrUnavailable
	}
	stage = "move-owner"
	if root.write("owner/cgroup.procs", id) != nil {
		return ErrUnavailable
	}
	stage = "empty-parent"
	if procs, e = root.read("cgroup.procs"); e != nil || procs != "" {
		return ErrUnavailable
	}
	stage = "enable"
	if root.write("cgroup.subtree_control", "+cpu +memory +pids") != nil {
		return ErrUnavailable
	}
	stage = "verify"
	enabled, e := root.read("cgroup.subtree_control")
	if e != nil || !hasControllers(enabled) {
		return ErrUnavailable
	}
	return nil
}
