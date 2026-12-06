//go:build linux && amd64

package resource

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"
)

// Receipt identifies only a leaf created by this owner. It is persisted in the
// private lifecycle marker, never accepted from a worker or a process inventory.
type Receipt struct {
	Version       int
	Path          string
	Device, Inode uint64
}

func (g *Group) Receipt() ([]byte, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.directory == nil {
		return nil, ErrUnavailable
	}
	path, err := os.Readlink(fmt.Sprintf("/proc/self/fd/%d", g.directory.Fd()))
	if err != nil {
		return nil, err
	}
	info, err := g.directory.Stat()
	if err != nil {
		return nil, err
	}
	s := info.Sys().(*syscall.Stat_t)
	return json.Marshal(Receipt{1, path, uint64(s.Dev), s.Ino})
}

// Reconcile never signals a process. Only absence, or removal of the exact empty
// leaf certified by the private receipt, establishes completed resource cleanup.
func Reconcile(body []byte, name string) error {
	var proof Receipt
	if len(body) > 4096 || json.Unmarshal(body, &proof) != nil || proof.Version != 1 || !validName(name) || filepath.Base(proof.Path) != name || !strings.HasPrefix(proof.Path, "/sys/fs/cgroup/") || filepath.Clean(proof.Path) != proof.Path || proof.Device == 0 || proof.Inode == 0 {
		return ErrUnavailable
	}
	info, err := os.Lstat(proof.Path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil || !info.IsDir() {
		return ErrUnavailable
	}
	s, ok := info.Sys().(*syscall.Stat_t)
	if !ok || uint64(s.Dev) != proof.Device || s.Ino != proof.Inode {
		return ErrUnavailable
	}
	held, err := os.Open(proof.Path)
	if err != nil {
		return ErrUnavailable
	}
	defer held.Close()
	actual, err := held.Stat()
	var fs syscall.Statfs_t
	if err != nil || !os.SameFile(info, actual) || syscall.Fstatfs(int(held.Fd()), &fs) != nil || fs.Type != 0x63677270 {
		return ErrUnavailable
	}
	root, err := os.OpenRoot(fmt.Sprintf("/proc/self/fd/%d", held.Fd()))
	if err != nil {
		return err
	}
	defer root.Close()
	g := &Group{root: root}
	if err = g.empty(); err != nil {
		return err
	}
	parent, err := os.OpenRoot(filepath.Dir(proof.Path))
	if err != nil {
		return err
	}
	defer parent.Close()
	named, err := parent.Lstat(name)
	if err != nil || !os.SameFile(info, named) {
		return ErrUnavailable
	}
	return parent.Remove(name)
}

// KillAll is reserved for this freshly created group's native lifetime owner.
// cgroup.kill includes descendants; Close still requires verified empty state.
func (g *Group) KillAll() error {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.root == nil || g.directory == nil {
		return ErrUnavailable
	}
	held, err := g.directory.Stat()
	if err != nil {
		return err
	}
	named, err := g.parent.Lstat(g.name)
	if err != nil || !os.SameFile(held, named) {
		return ErrUnavailable
	}
	return write(g.root, "cgroup.kill", "1")
}
