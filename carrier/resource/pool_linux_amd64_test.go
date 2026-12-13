//go:build linux && amd64

package resource

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestPoolRefusesOrdinaryFilesystem(t *testing.T) {
	f, e := os.Open(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	if p, e := NewPool(f, "tasks", budget); p != nil || !errors.Is(e, ErrUnavailable) {
		t.Fatal("ordinary directory admitted", e)
	}
	if _, e := (*Pool)(nil).NewLeaf("child", budget); !errors.Is(e, ErrUnavailable) {
		t.Fatal(e)
	}
	if _, e := (&Pool{}).NewLeaf("child", budget); !errors.Is(e, ErrUnavailable) {
		t.Fatal(e)
	}
}

func TestPoolLiveAggregateLimitsAndRetirement(t *testing.T) {
	name := os.Getenv("SEPIA_TEST_CGROUP")
	if name == "" {
		t.Skip("requires explicitly delegated disposable cgroup")
	}
	parent, e := os.Open(name)
	if e != nil {
		t.Fatal(e)
	}
	defer parent.Close()
	p, e := NewPool(parent, "task-pool", budget)
	if e != nil {
		t.Fatal(e)
	}
	defer func() {
		if e := p.Close(); e != nil {
			t.Error(e)
		}
	}()
	if _, e := NewPool(parent, "task-pool", budget); !errors.Is(e, ErrUnavailable) {
		t.Fatal("adopted pool", e)
	}
	a, e := p.NewLeaf("a", budget)
	if e != nil {
		t.Fatal(e)
	}
	defer a.Close()
	b, e := p.NewLeaf("b", budget)
	if e != nil {
		t.Fatal(e)
	}
	defer b.Close()
	if e := p.Close(); e == nil {
		t.Fatal("pool removed with retained leaves")
	}
	for _, control := range p.group.controls() {
		body, e := os.ReadFile(filepath.Join(name, "task-pool", control[0]))
		if e != nil || string(body) != control[1]+"\n" {
			t.Fatalf("aggregate limit missing %s: %v", control[0], e)
		}
	}
	// Changing an aggregate limit closes admission, even while leaves exist.
	if e := write(p.group.root, "pids.max", "33"); e != nil {
		t.Fatal(e)
	}
	if _, e := p.NewLeaf("changed", budget); !errors.Is(e, ErrUnavailable) {
		t.Fatal("changed pool admitted", e)
	}
	if e := write(p.group.root, "pids.max", "32"); e != nil {
		t.Fatal(e)
	}
	if e := write(p.group.root, "cgroup.freeze", "1"); e != nil {
		t.Fatal(e)
	}
	if _, e := p.NewLeaf("frozen", budget); !errors.Is(e, ErrUnavailable) {
		t.Fatal("frozen pool admitted", e)
	}
	if e := write(p.group.root, "cgroup.freeze", "0"); e != nil {
		t.Fatal(e)
	}
	if e := a.Close(); e != nil {
		t.Fatal(e)
	}
	if e := b.Close(); e != nil {
		t.Fatal(e)
	}
	if e := p.Close(); e != nil {
		t.Fatal(e)
	}
	if _, e := p.NewLeaf("closed", budget); !errors.Is(e, ErrUnavailable) {
		t.Fatal("closed pool admitted", e)
	}
}
