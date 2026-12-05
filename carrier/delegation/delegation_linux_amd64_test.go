//go:build linux && amd64

package delegation

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/godbus/dbus/v5"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestAutomaticDelegationOnlyResolvesExplicitAuto(t *testing.T) {
	calls := 0
	acquire := func() (string, error) { calls++; return "/sys/fs/cgroup/owned.scope", nil }
	raw := []byte(`{"version":1,"cgroup":"/sys/fs/cgroup/explicit","projects":[],"provider":{}}`)
	out, e := resolve(raw, acquire)
	if e != nil || string(out) != string(raw) || calls != 0 {
		t.Fatal("manual authority changed")
	}
	raw = []byte(`{"version":1,"cgroup":"auto","projects":[],"provider":{}}`)
	out, e = resolve(raw, acquire)
	var fields map[string]any
	json.Unmarshal(out, &fields)
	if e != nil || calls != 1 || fields["cgroup"] != "/sys/fs/cgroup/owned.scope" {
		t.Fatal("auto not resolved")
	}
	for _, raw := range []string{`null`, `{}`, `{"cgroup":3}`, `{"cgroup":"auto","version":2,"provider":{},"projects":[]}`, `{"cgroup":"auto","version":1,"provider":{},"projects":[],"extra":1}`} {
		before := calls
		if _, e := resolve([]byte(raw), acquire); e == nil || calls != before {
			t.Fatal("invalid deployment acquired scope")
		}
	}
	if _, e := resolve([]byte(`{"version":1,"cgroup":"auto","projects":[],"provider":{}}`), func() (string, error) { return "", errors.New("no manager") }); e == nil {
		t.Fatal("fallback after refusal")
	}
	if _, e := Acquire(nil); e == nil {
		t.Fatal("nil lifetime")
	}
}
func TestScopePlanMovesOnlyOwnerWithFiniteBudgets(t *testing.T) {
	p := map[string]any{}
	for _, v := range scopeProperties(42) {
		if _, ok := p[v.Name]; ok {
			t.Fatal("duplicate property")
		}
		p[v.Name] = v.Value.Value()
	}
	want := map[string]any{"Description": "Sepia strict runtime", "PIDs": []uint32{42}, "Delegate": true, "CollectMode": "inactive-or-failed", "MemoryMax": uint64(4 << 30), "MemorySwapMax": uint64(0), "TasksMax": uint64(1024), "CPUQuotaPerSecUSec": uint64(2_000_000), "CPUQuotaPeriodUSec": uint64(100_000), "RuntimeMaxUSec": uint64(3_600_000_000), "TimeoutStopUSec": uint64(30_000_000)}
	if !reflect.DeepEqual(p, want) {
		t.Fatal("scope authority differs", p)
	}
	unit := "sepia-strict-" + strings.Repeat("a", 32) + ".scope"
	if !validPath("/user.slice/"+unit, unit) {
		t.Fatal("owned path refused")
	}
	for _, v := range []string{"relative/" + unit, "/user.slice/../" + unit, "/user.slice/other.scope", "/user.slice\n/" + unit} {
		if validPath(v, unit) {
			t.Fatal("unowned path")
		}
	}
	if validPath("/user.slice/other.scope", "other.scope") {
		t.Fatal("adopted name")
	}
}

type fakeHierarchy struct {
	values map[string]string
	events []string
	fail   string
	stuck  bool
}

func (f *fakeHierarchy) read(n string) (string, error) {
	if f.fail == "read:"+n {
		return "", errors.New("read")
	}
	return f.values[n], nil
}
func (f *fakeHierarchy) mkdir(n string) error {
	f.events = append(f.events, "mkdir:"+n)
	if f.fail == "mkdir" {
		return errors.New("exists")
	}
	return nil
}
func (f *fakeHierarchy) write(n, v string) error {
	f.events = append(f.events, "write:"+n+":"+v)
	if f.fail == n {
		return errors.New("write")
	}
	if n == "owner/cgroup.procs" {
		f.values[n] = v
		if !f.stuck {
			f.values["cgroup.procs"] = ""
		}
	}
	if n == "cgroup.subtree_control" {
		f.values[n] = "cpu memory pids"
	}
	return nil
}
func fixture() *fakeHierarchy {
	return &fakeHierarchy{values: map[string]string{"cgroup.procs": "42", "cgroup.type": "domain", "cgroup.controllers": "cpu memory pids", "memory.max": "4294967296", "memory.swap.max": "0", "pids.max": "1024", "cpu.max": "200000 100000"}}
}
func TestDelegationNeverMovesOthersOrEnablesAncestor(t *testing.T) {
	good := fixture()
	if e := initialize(good, 42); e != nil {
		t.Fatal(e)
	}
	if strings.Join(good.events, "|") != "mkdir:owner|write:owner/cgroup.procs:42|write:cgroup.subtree_control:+cpu +memory +pids" {
		t.Fatal(good.events)
	}
	for _, key := range []string{"cgroup.procs", "cgroup.type", "cgroup.controllers", "memory.max", "memory.swap.max", "pids.max", "cpu.max"} {
		f := fixture()
		f.values[key] = "bad"
		if initialize(f, 42) == nil || len(f.events) != 0 {
			t.Fatal("changed unowned hierarchy", key)
		}
	}
	f := fixture()
	f.values["cgroup.procs"] = "42\n43"
	if initialize(f, 42) == nil || len(f.events) != 0 {
		t.Fatal("moved peers")
	}
	for _, failure := range []string{"read:cgroup.procs", "read:cgroup.controllers", "read:cgroup.type", "mkdir", "owner/cgroup.procs", "cgroup.subtree_control", "read:cgroup.subtree_control"} {
		f := fixture()
		f.fail = failure
		if initialize(f, 42) == nil {
			t.Fatal("ignored failure", failure)
		}
	}
	f = fixture()
	f.stuck = true
	if initialize(f, 42) == nil || len(f.events) != 2 {
		t.Fatal("enabled root with peers")
	}
}

type fakeObject struct {
	dbus.BusObject
	invoke func(context.Context, string, ...interface{}) *dbus.Call
}

func (f fakeObject) CallWithContext(ctx context.Context, m string, flags dbus.Flags, args ...interface{}) *dbus.Call {
	return f.invoke(ctx, m, args...)
}

type fakeBus struct {
	object fakeObject
	names  []string
}

func (f fakeBus) Names() []string                               { return f.names }
func (f fakeBus) BusObject() dbus.BusObject                     { return f.object }
func (f fakeBus) Object(string, dbus.ObjectPath) dbus.BusObject { return f.object }
func TestScopeProtocolRejectsForeignIdentityAndUnconfirmedAuthority(t *testing.T) {
	for _, scenario := range []string{"ok", "pid", "uid", "names", "start", "lookup", "delegate", "transient", "group", "failed", "pending"} {
		t.Run(scenario, func(t *testing.T) {
			started := false
			prepared := false
			unit := ""
			fake := fakeBus{names: []string{":fixture"}}
			if scenario == "names" {
				fake.names = nil
			}
			fake.object.invoke = func(ctx context.Context, m string, args ...interface{}) *dbus.Call {
				if ctx.Err() != nil {
					return &dbus.Call{Err: ctx.Err()}
				}
				reply := func(v interface{}) *dbus.Call { return &dbus.Call{Body: []interface{}{v}} }
				switch m {
				case "org.freedesktop.DBus.GetConnectionUnixProcessID":
					p := uint32(os.Getpid())
					if scenario == "pid" {
						p++
					}
					return reply(p)
				case "org.freedesktop.DBus.GetConnectionUnixUser":
					u := uint32(os.Getuid())
					if scenario == "uid" {
						u++
					}
					return reply(u)
				case manager + ".Manager.StartTransientUnit":
					if scenario == "start" {
						return &dbus.Call{Err: errors.New("start")}
					}
					started = true
					unit = args[0].(string)
					if args[1] != "fail" || !reflect.DeepEqual(args[2], scopeProperties(uint32(os.Getpid()))) || len(args[3].([]auxiliary)) != 0 {
						t.Fatal("wrong scope request")
					}
					return reply(dbus.ObjectPath("/job/1"))
				case manager + ".Manager.GetUnit":
					if scenario == "lookup" {
						return &dbus.Call{Err: errors.New("lookup")}
					}
					if args[0] != unit {
						t.Fatal("queried another unit")
					}
					return reply(dbus.ObjectPath("/owned"))
				case "org.freedesktop.DBus.Properties.Get":
					switch args[1] {
					case "ActiveState":
						state := "active"
						if scenario == "failed" {
							state = "failed"
						}
						if scenario == "pending" {
							state = "activating"
						}
						return reply(dbus.MakeVariant(state))
					case "ControlGroup":
						if scenario == "group" {
							return reply(dbus.MakeVariant(uint32(3)))
						}
						return reply(dbus.MakeVariant("/user.slice/" + unit))
					case "Delegate":
						return reply(dbus.MakeVariant(scenario != "delegate"))
					case "Transient":
						return reply(dbus.MakeVariant(scenario != "transient"))
					}
				}
				t.Fatal("unexpected method", m, args)
				return nil
			}
			ctx, cancel := context.WithTimeout(context.Background(), 60*time.Millisecond)
			defer cancel()
			path, e := acquireScope(ctx, fake, func(relative, n string, pid uint32) (string, error) {
				prepared = true
				if !validPath(relative, n) || pid != uint32(os.Getpid()) {
					t.Fatal("foreign authority")
				}
				return "/sys/fs/cgroup" + relative, nil
			})
			if scenario == "ok" {
				if e != nil || !prepared || !started || path != "/sys/fs/cgroup/user.slice/"+unit {
					t.Fatal("good scope refused", e)
				}
			} else {
				if e == nil || prepared {
					t.Fatal("unconfirmed scope admitted", scenario)
				}
				if (scenario == "pid" || scenario == "uid" || scenario == "names") && started {
					t.Fatal("foreign PID moved")
				}
			}
		})
	}
}

func TestUnifiedMembershipAcceptsHybridButNotAmbiguousHierarchy(t *testing.T) {
	for _, body := range []string{"0::/owned\n", "1:net_cls:/\n0::/owned\n"} {
		if unifiedPath(body) != "/owned" {
			t.Fatal("valid hybrid refused")
		}
	}
	for _, body := range []string{"1:net_cls:/owned\n", "0::/owned\n0::/other", "bad"} {
		if unifiedPath(body) != "" {
			t.Fatal("ambiguous membership")
		}
	}
}

func TestDelegationControlReadsAreBoundedAndNeverFollowLinks(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "small"), []byte(" value\n"), 0600)
	os.WriteFile(filepath.Join(dir, "large"), []byte(strings.Repeat("x", 4097)), 0600)
	os.Symlink("small", filepath.Join(dir, "alias"))
	root, e := os.OpenRoot(dir)
	if e != nil {
		t.Fatal(e)
	}
	defer root.Close()
	if v, e := read(root, "small"); e != nil || v != "value" {
		t.Fatal("regular read", e)
	}
	for _, n := range []string{"large", "alias"} {
		if _, e := read(root, n); e == nil {
			t.Fatal("unsafe read", n)
		}
	}
	if write(root, "alias", "changed") == nil {
		t.Fatal("symlink write")
	}
	if v, _ := os.ReadFile(filepath.Join(dir, "small")); string(v) != " value\n" {
		t.Fatal("target changed")
	}
	if write(root, "small", "kept") != nil {
		t.Fatal("regular write")
	}
}
