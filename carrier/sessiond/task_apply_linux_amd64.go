//go:build linux && amd64

package sessiond

import (
	"bytes"
	"crypto/sha256"
	"io"
	"os"
	"path"
	"syscall"
	mem "unsafe"
)

// Pin the configured root and each parent independently. Do not follow links,
// cross a child mount, or open a device to find out what kind of inode it is.
func reviewDir(fd int, name string, resolve uint64) (*os.File, error) {
	p, err := syscall.BytePtrFromString(name)
	if err != nil {
		return nil, ErrUnsafe
	}
	how := [3]uint64{syscall.O_CLOEXEC | syscall.O_RDONLY | syscall.O_DIRECTORY, 0, resolve}
	n, _, e := syscall.Syscall6(437, uintptr(fd), uintptr(mem.Pointer(p)), uintptr(mem.Pointer(&how)), mem.Sizeof(how), 0, 0)
	if e != 0 {
		return nil, ErrUnsafe
	}
	return os.NewFile(n, name), nil
}
func openProject(name string, device, inode uint64) (*os.File, error) {
	if name == "/" || !path.IsAbs(name) || path.Clean(name) != name {
		return nil, ErrUnsafe
	}
	f, err := reviewDir(-100, name, 0x04)
	if err != nil {
		return nil, err
	}
	var st syscall.Stat_t
	if syscall.Fstat(int(f.Fd()), &st) != nil || st.Dev != device || st.Ino != inode || st.Uid != uint32(os.Getuid()) {
		f.Close()
		return nil, ErrStale
	}
	return f, nil
}

type hostVersion struct {
	Parent, Directory uint64
	Exists            bool
	Device, Inode     uint64
	Mode              uint32
	Change, Modified  syscall.Timespec
	Digest            [32]byte
}

func (v hostVersion) sameParent(w hostVersion) bool {
	return v.Parent == w.Parent && v.Directory == w.Directory
}

func hostParent(project *os.File, name string) (*os.File, hostVersion, error) {
	var version hostVersion
	if !reviewablePath(name) {
		return nil, version, ErrUnsafe
	}
	d, err := reviewDir(int(project.Fd()), path.Dir(name), 0x0f)
	if err != nil {
		return nil, version, err
	}
	var st syscall.Stat_t
	if syscall.Fstat(int(d.Fd()), &st) != nil || st.Uid != uint32(os.Getuid()) || st.Mode&0022 != 0 {
		d.Close()
		return nil, version, ErrUnsafe
	}
	version.Parent, version.Directory = st.Dev, st.Ino
	return d, version, nil
}

// An existing writable descriptor can outlive a rename. A Linux read lease
// fails in its presence and blocks a new writer until we finish. Recheck
// before discarding the old name, including any pending lease break.
func reserveOriginal(project *os.File, c *TaskChange) (*os.File, error) {
	if !c.host.Exists {
		return nil, nil
	}
	d, v, err := hostParent(project, c.Path)
	if err != nil {
		return nil, err
	}
	defer d.Close()
	if !v.sameParent(c.host) {
		return nil, ErrStale
	}
	held, err := pinLeaf(d, path.Base(c.Path))
	if err != nil {
		return nil, ErrStale
	}
	defer held.Close()
	var st syscall.Stat_t
	if syscall.Fstat(int(held.Fd()), &st) != nil || st.Dev != c.host.Device || st.Ino != c.host.Inode || st.Ctim != c.host.Change || st.Mode != c.host.Mode {
		return nil, ErrStale
	}
	f, err := os.OpenFile(fdPath(held), os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, ErrBusy
	}
	if _, _, e := syscall.Syscall(syscall.SYS_FCNTL, f.Fd(), syscall.F_SETLEASE, syscall.F_RDLCK); e != 0 {
		f.Close()
		return nil, ErrBusy
	}
	return f, nil
}

func intact(f *os.File) bool {
	if f == nil {
		return false
	}
	lease, _, e := syscall.Syscall(syscall.SYS_FCNTL, f.Fd(), syscall.F_GETLEASE, 0)
	return e == 0 && lease == syscall.F_RDLCK
}

func pinLeaf(d *os.File, name string) (*os.File, error) {
	p, err := syscall.BytePtrFromString(name)
	if err != nil {
		return nil, ErrUnsafe
	}
	how := [3]uint64{pathOnly | syscall.O_CLOEXEC, 0, 0x0f} // beneath, no symlinks or mount crossing
	n, _, e := syscall.Syscall6(437, d.Fd(), uintptr(mem.Pointer(p)), uintptr(mem.Pointer(&how)), mem.Sizeof(how), 0, 0)
	if e != 0 {
		return nil, e
	}
	return os.NewFile(n, name), nil
}

func readVersion(d *os.File, v hostVersion, name string, data []byte, mode os.FileMode, missing bool) (hostVersion, error) {
	held, err := pinLeaf(d, name)
	if missing && err == syscall.ENOENT {
		return v, nil
	}
	if err != nil {
		return v, ErrStale
	}
	defer held.Close()
	n := int(held.Fd())
	var stat, after syscall.Stat_t
	if missing || syscall.Fstat(n, &stat) != nil || stat.Mode != syscall.S_IFREG|uint32(mode) || stat.Nlink != 1 ||
		stat.Uid != uint32(os.Getuid()) || stat.Gid != uint32(os.Getgid()) || stat.Dev != v.Parent || stat.Size != int64(len(data)) {
		return v, ErrStale
	}
	// Replacing a file must not discard an ACL or other extended attributes.
	if count, err := syscall.Listxattr(fdPath(held), nil); err != nil || count != 0 {
		return v, ErrUnsafe
	}
	file, err := os.OpenFile(fdPath(held), os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return v, ErrUnsafe
	}
	defer file.Close()
	body, err := io.ReadAll(io.LimitReader(file, int64(len(data))+1))
	if err != nil || !bytes.Equal(body, data) || syscall.Fstat(n, &after) != nil || stat.Ctim != after.Ctim || stat.Mtim != after.Mtim {
		return v, ErrStale
	}
	v.Exists = true
	v.Device = stat.Dev
	v.Inode = stat.Ino
	v.Mode = stat.Mode
	v.Modified = stat.Mtim
	v.Change = stat.Ctim
	v.Digest = sha256.Sum256(body)
	return v, nil
}

func (c *TaskChange) side(applied bool) ([]byte, bool) {
	if applied {
		return c.after, c.Kind == "delete"
	}
	return c.before, c.Kind == "add"
}

func observeProject(project *os.File, c *TaskChange, applied bool) (hostVersion, error) {
	d, v, err := hostParent(project, c.Path)
	if err != nil {
		return v, err
	}
	defer d.Close()
	data, missing := c.side(applied)
	return readVersion(d, v, path.Base(c.Path), data, c.mode, missing)
}

func moveExclusive(d *os.File, from, to string) error {
	return transferExclusive(d, from, d, to)
}
func transferExclusive(d *os.File, from string, dest *os.File, to string) error {
	a, err := syscall.BytePtrFromString(from)
	if err != nil {
		return ErrUnsafe
	}
	b, err := syscall.BytePtrFromString(to)
	if err != nil {
		return ErrUnsafe
	}
	_, _, errno := syscall.Syscall6(316, d.Fd(), uintptr(mem.Pointer(a)), dest.Fd(), uintptr(mem.Pointer(b)), 1, 0) // RENAME_NOREPLACE
	if errno != 0 {
		return errno
	}
	return nil
}

func stageFile(d *os.File, name string, data []byte, mode os.FileMode) (hostVersion, error) {
	var empty hostVersion
	n, err := syscall.Openat(int(d.Fd()), name, syscall.O_WRONLY|syscall.O_CREAT|syscall.O_EXCL|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return empty, err
	}
	f := os.NewFile(uintptr(n), name)
	defer f.Close()
	if _, err = f.Write(data); err != nil {
		return empty, err
	}
	if err = f.Chmod(mode); err != nil {
		return empty, err
	}
	if err = f.Sync(); err != nil {
		return empty, err
	}
	info, err := f.Stat()
	if err != nil {
		return empty, err
	}
	st := info.Sys().(*syscall.Stat_t)
	return hostVersion{Device: st.Dev, Inode: st.Ino, Exists: true}, nil
}

// Existing names move inside an owner-only staging directory. Its pinned
// descriptor protects both internal names against other users and workers.
// Like the vault, it assumes no malicious process sharing the operator UID.
// Both moves refuse replacement. A writer racing either step keeps its bytes,
// at the target or in the retained sibling named by the durable intent.
// No automatic retry or rollback overwrites a newly occupied destination.
func commitChange(project *os.File, projectName string, c *TaskChange, undo bool, tag string, lease *os.File, prepare func() error) (hostVersion, error) {
	d, base, err := hostParent(project, c.Path)
	if err != nil {
		return base, err
	}
	defer d.Close()
	if !base.sameParent(c.host) {
		return base, ErrStale
	}
	// Also serialize cooperating writers using other vaults for this project.
	if err = syscall.Flock(int(d.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return base, ErrBusy
	}
	checkParent := func() bool {
		info, err := project.Stat()
		if err != nil {
			return false
		}
		st := info.Sys().(*syscall.Stat_t)
		live, err := openProject(projectName, st.Dev, st.Ino)
		if err != nil {
			return false
		}
		defer live.Close()
		again, v, err := hostParent(live, c.Path)
		if err != nil {
			return false
		}
		again.Close()
		return base.sameParent(v)
	}
	target := path.Base(c.Path)
	folder, old, next := ".sepia-"+tag, "old", "new"
	before, absent := c.side(undo)
	after, remove := c.side(!undo)
	if !checkParent() || !absent && !intact(lease) {
		return base, ErrStale
	}
	first, e := readVersion(d, base, target, before, c.mode, absent)
	if e != nil || first != c.host {
		return base, ErrStale
	}
	// Persist the intent only once every no-effect precondition has passed.
	if err = prepare(); err != nil {
		return base, err
	}
	if !checkParent() {
		return base, ErrStale
	}
	if err = syscall.Mkdirat(int(d.Fd()), folder, 0700); err != nil {
		return base, err
	}
	stage, err := reviewDir(int(d.Fd()), folder, 0x0f)
	if err != nil {
		return base, err
	}
	defer stage.Close()
	var private syscall.Stat_t
	if syscall.Fstat(int(stage.Fd()), &private) != nil || private.Uid != uint32(os.Getuid()) || private.Mode&0777 != 0700 || d.Sync() != nil {
		return base, ErrUnsafe
	}
	placed := func() bool {
		active, e := reviewDir(int(d.Fd()), folder, 0x0f)
		if e != nil {
			return false
		}
		defer active.Close()
		var now syscall.Stat_t
		return syscall.Fstat(int(active.Fd()), &now) == nil && now.Dev == private.Dev && now.Ino == private.Ino && now.Mode == private.Mode && checkParent()
	}
	if !placed() {
		return base, ErrStale
	}
	var staged hostVersion
	validStage := func() bool {
		now, e := readVersion(stage, base, next, after, c.mode, false)
		return e == nil && now.Inode == staged.Inode && now.Device == staged.Device && placed()
	}
	if !remove {
		staged, err = stageFile(stage, next, after, c.mode)
		if err != nil {
			return base, err
		}
		// Reject inherited ACLs and group ownership before moving the original.
		if !validStage() {
			return base, ErrStale
		}
	}
	current, err := readVersion(d, base, target, before, c.mode, absent)
	if err != nil || current != c.host || stage.Sync() != nil || !placed() {
		return base, ErrStale
	}
	if !absent {
		if !intact(lease) {
			return base, ErrBusy
		}
		if err = transferExclusive(d, target, stage, old); err != nil {
			return base, err
		}
		moved, e := readVersion(stage, base, old, before, c.mode, false)
		moved.Change = current.Change // A rename updates ctime.
		if e != nil || moved != current || stage.Sync() != nil || d.Sync() != nil || !placed() {
			if placed() {
				_ = transferExclusive(stage, old, d, target)
			}
			return base, ErrStale
		}
		current, err = readVersion(stage, base, old, before, c.mode, false)
		if err != nil || current.Inode != c.host.Inode {
			return base, ErrStale
		}
	}
	if !remove {
		if !validStage() {
			return base, ErrStale
		}
		if err = transferExclusive(stage, next, d, target); err != nil {
			return base, err
		}
	}
	if err = d.Sync(); err != nil {
		return base, err
	}
	installed, err := readVersion(d, base, target, after, c.mode, remove)
	if err != nil || !placed() || !remove && (installed.Inode != staged.Inode || installed.Device != staged.Device) {
		return base, ErrStale
	}
	if !absent {
		saved, e := readVersion(stage, base, old, before, c.mode, false)
		if e != nil || saved != current || !intact(lease) || !placed() {
			return base, ErrStale
		}
		if err = syscall.Unlinkat(int(stage.Fd()), old); err != nil {
			return base, err
		}
		if err = d.Sync(); err != nil {
			return base, err
		}
	}
	if stage.Sync() != nil || !placed() {
		return base, ErrStale
	}
	// Only an empty directory may be removed, never walk a sibling recursively.
	leaf, err := syscall.BytePtrFromString(folder)
	if err != nil {
		return base, err
	}
	if _, _, e := syscall.Syscall(syscall.SYS_UNLINKAT, d.Fd(), uintptr(mem.Pointer(leaf)), 0x200); e != 0 {
		return base, e
	}
	if err = d.Sync(); err != nil {
		return base, err
	}
	if final, e := observeProject(project, c, !undo); e != nil || final != installed || !checkParent() {
		return base, ErrStale
	}
	return installed, nil
}
