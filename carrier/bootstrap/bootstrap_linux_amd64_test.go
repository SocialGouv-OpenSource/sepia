//go:build linux && amd64

package bootstrap

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"sepia/carrier/capsule"
	"strconv"
	"strings"
	"testing"
)

func TestBootstrapPacketIsBoundedAndClosed(t *testing.T) {
	p := Packet{InitSHA256: strings.Repeat("a", 64), InitSize: 1, Configuration: json.RawMessage(`{"version":1}`)}
	raw, _ := json.Marshal(p)
	if _, e := Decode(bytes.NewReader(raw)); e != nil {
		t.Fatal(e)
	}
	for _, b := range [][]byte{append(raw, raw...), []byte(`{}`), bytes.Repeat([]byte("x"), (2<<20)+1), bytes.Replace(raw, []byte(`"Data":`), []byte(`"unknown":1,"Data":`), 1)} {
		if _, e := Decode(bytes.NewReader(b)); e == nil {
			t.Fatal("accepted invalid packet")
		}
	}
	for _, change := range []func(*Packet){func(p *Packet) { p.InitSize = 0 }, func(p *Packet) { p.InitSHA256 = "bad" }, func(p *Packet) { p.Configuration = nil }, func(p *Packet) { p.Args = make([]string, 9) }} {
		q := p
		change(&q)
		b, _ := json.Marshal(q)
		if _, e := Decode(bytes.NewReader(b)); e == nil {
			t.Fatal("accepted invalid authority")
		}
	}
	if e := Start(context.Background(), nil, nil, p, nil, nil, nil); e == nil {
		t.Fatal("missing sealed authorities")
	}
}
func TestBootstrapCannotStartInHostNamespace(t *testing.T) {
	if os.Getpid() == 1 {
		t.Skip("test needs a non-init host")
	}
	if Init() != 78 {
		t.Fatal("admitted ordinary host invocation")
	}
}

func TestBootstrapLibraryUnionRejectsConflictingCopies(t *testing.T) {
	for _, same := range []bool{false, true} {
		base := t.TempDir()
		for _, d := range []string{"lib64", "lib/x86_64-linux-gnu"} {
			if e := os.MkdirAll(filepath.Join(base, d), 0700); e != nil {
				t.Fatal(e)
			}
		}
		os.WriteFile(filepath.Join(base, "lib64/libsame.so"), []byte("first"), 0444)
		other := "second"
		if same {
			other = "first"
		}
		os.WriteFile(filepath.Join(base, "lib/x86_64-linux-gnu/libsame.so"), []byte(other), 0444)
		root, e := os.OpenRoot(base)
		if e != nil {
			t.Fatal(e)
		}
		e = mergeLibraries(root)
		if same && e != nil {
			t.Fatal(e)
		}
		if !same && e == nil {
			t.Fatal("conflicting library accepted")
		}
		if same {
			a, _ := root.Stat("lib64/libsame.so")
			b, _ := root.Stat("host-libraries/libsame.so")
			if !os.SameFile(a, b) {
				t.Fatal("union is not linked to the authenticated source")
			}
		}
		root.Close()
	}
}

func TestBootstrapAuthoritiesStayOutsideOvermounts(t *testing.T) {
	for _, name := range []string{"/mnt", "/mnt/project", "/proc", "/proc/self", "/lib", "/lib/sepia", "/lib64/data", "/usr/lib", "/usr/lib/x86_64-linux-gnu/project", "/etc/ld.so.cache", "/etc/ld.so.preload", "relative", "/tmp/../usr/lib/data", "/tmp/bad\n"} {
		if HostPathVisible(name) {
			t.Errorf("shadowed or noncanonical authority accepted: %q", name)
		}
	}
	for _, name := range []string{"/home/test/project", "/tmp/project", "/usr/library", "/mnt2/project", "/etc/ld.so.cache-backup"} {
		if !HostPathVisible(name) {
			t.Errorf("visible authority refused: %q", name)
		}
	}
}

func TestBootstrapKeepsOnlyAuthenticatedAdmissionExitStatuses(t *testing.T) {
	for _, code := range []int{0, 1, 78, 79, 80, 81, 82, 83, 130} {
		cmd := exec.Command("/bin/sh", "-c", "exit "+strconv.Itoa(code))
		cmd.Env = []string{}
		got := FailureExit(cmd.Run())
		want := 0
		if code >= 79 && code <= 82 {
			want = code
		}
		if got != want {
			t.Fatalf("exit %d became %d", code, got)
		}
	}
	if FailureExit(context.Canceled) != 0 {
		t.Fatal("cancellation classified as admission")
	}
}

func TestBootstrapHostBudgetIncludesBackingAndAllocation(t *testing.T) {
	d := capsule.Description{Size: 600 << 20, DataBytes: 600 << 20, Limits: capsule.Limits{Entries: 30000}}
	if n, e := hostRuntimeBudget(d); e != nil || n != 1536<<20 {
		t.Fatalf("valid budget %d %v", n, e)
	}
	for _, bad := range []capsule.Description{
		{Size: 700 << 20, DataBytes: 700 << 20, Limits: capsule.Limits{Entries: 30000}},
		{Size: 1, DataBytes: -1, Limits: capsule.Limits{Entries: 1}},
		{Size: -1, DataBytes: 1, Limits: capsule.Limits{Entries: 1}},
		{Size: 1, DataBytes: 1, Limits: capsule.Limits{Entries: 65537}},
		{Size: 1, DataBytes: 1, Limits: capsule.Limits{Entries: -1}},
	} {
		if _, e := hostRuntimeBudget(bad); e == nil {
			t.Fatalf("oversized or invalid host budget admitted: %+v", bad)
		}
	}
}
