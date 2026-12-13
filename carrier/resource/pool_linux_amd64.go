//go:build linux && amd64

package resource

import (
	"errors"
	"os"
	"strings"
	"sync"
)

// Pool is a new, process-free cgroup domain. Its limits apply to all its leaves
// together. It grants no raw directory descriptor and never adopts an old name.
// The trusted caller keeps the delegation stable and owns every returned leaf.
type Pool struct {
	mu    sync.Mutex
	group *Group
}

func NewPool(parent *os.File, name string, limits Limits) (*Pool, error) {
	g, err := New(parent, name, limits)
	if err != nil {
		if g != nil {
			return &Pool{group: g}, err
		}
		return nil, err
	}
	p := &Pool{group: g}
	if err = write(g.root, "cgroup.subtree_control", "+cpu +memory +pids"); err == nil {
		err = p.verify()
	}
	if err != nil {
		if cleanup := p.Close(); cleanup != nil {
			return p, errors.Join(err, cleanup)
		}
		return nil, err
	}
	return p, nil
}

// verify does not require the aggregate domain to be empty: other admitted
// leaves may be running. Group.Start still requires an empty, unmodified leaf.
func (p *Pool) verify() error {
	g := p.group
	if g == nil || g.root == nil || g.directory == nil {
		return ErrUnavailable
	}
	held, err := g.directory.Stat()
	if err != nil {
		return ErrUnavailable
	}
	named, err := g.parent.Stat(g.name)
	if err != nil || !os.SameFile(held, named) {
		return ErrUnavailable
	}
	if kind, err := read(g.root, "cgroup.type"); err != nil || kind != "domain" {
		return ErrUnavailable
	}
	events, err := read(g.root, "cgroup.events")
	if err != nil {
		return ErrUnavailable
	}
	frozen := 0
	for _, line := range strings.Split(events, "\n") {
		if line == "frozen 0" {
			frozen++
		} else if strings.HasPrefix(line, "frozen ") {
			return ErrUnavailable
		}
	}
	if frozen != 1 {
		return ErrUnavailable
	}
	controls, err := read(g.root, "cgroup.subtree_control")
	if err != nil {
		return ErrUnavailable
	}
	fields := strings.Fields(controls)
	set := map[string]bool{}
	for _, field := range fields {
		set[field] = true
	}
	if len(fields) != 3 || !set["cpu"] || !set["memory"] || !set["pids"] {
		return ErrUnavailable
	}
	for _, control := range g.controls() {
		value, err := read(g.root, control[0])
		if err != nil || value != control[1] {
			return ErrUnavailable
		}
	}
	return nil
}

func (p *Pool) NewLeaf(name string, limits Limits) (*Group, error) {
	if p == nil {
		return nil, ErrUnavailable
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.verify(); err != nil {
		return nil, err
	}
	return New(p.group.directory, name, limits)
}

// Close refuses a populated domain or any remaining leaf, even an empty one.
// It never kills processes or recursively deletes another owner's resources.
func (p *Pool) Close() error {
	if p == nil {
		return nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.group == nil {
		return nil
	}
	if err := p.group.Close(); err != nil {
		return err
	}
	p.group = nil
	return nil
}
