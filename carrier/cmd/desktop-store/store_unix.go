//go:build darwin || linux

package main

import (
	"fmt"
	"os"

	"golang.org/x/sys/unix"
)

const noFollow = unix.O_CLOEXEC | unix.O_NONBLOCK | unix.O_NOFOLLOW | unix.O_NOCTTY

func component(name string) bool                 { return name != "" && name != "." && name != ".." }
func volumeRoot(volume string) (*os.File, error) { return os.Open(volume) }

func childDir(parent *os.File, name string, create, private bool) (*os.File, error) {
	at := int(parent.Fd())
	flags := unix.O_DIRECTORY | unix.O_RDONLY | noFollow
	fd, err := unix.Openat(at, name, flags, 0)
	if err == unix.ENOENT && create {
		if err = unix.Mkdirat(at, name, 0700); err != nil && err != unix.EEXIST {
			return nil, err
		}
		fd, err = unix.Openat(at, name, flags, 0)
	}
	if err != nil {
		return nil, err
	}
	var st unix.Stat_t
	if !localDisk(fd) || private && (unix.Fstat(fd, &st) != nil || !owned(fd, st)) {
		unix.Close(fd)
		return nil, unsafeDir
	}
	return os.NewFile(uintptr(fd), name), nil
}

func owned(fd int, st unix.Stat_t) bool {
	return st.Uid == uint32(os.Geteuid()) && st.Mode&0077 == 0 && noACL(fd)
}

func open(parent *os.File, name string, mode access, public bool) (*os.File, error) {
	flags := unix.O_RDONLY | noFollow
	if mode == appendFile {
		flags = unix.O_RDWR | noFollow | unix.O_APPEND
	} else if mode != readOnly {
		flags = unix.O_RDWR | noFollow | unix.O_CREAT
		if mode == newFile {
			flags |= unix.O_EXCL
		}
	}
	// Avoid opening existing devices and FIFOs. Revalidate the actual
	// opened descriptor before touching any content.
	var looked unix.Stat_t
	at := int(parent.Fd())
	if err := unix.Fstatat(at, name, &looked, unix.AT_SYMLINK_NOFOLLOW); err != nil {
		if err != unix.ENOENT || mode == readOnly {
			return nil, err
		}
	} else if looked.Mode&unix.S_IFMT != unix.S_IFREG {
		return nil, unsafeFile
	}
	fd, err := unix.Openat(at, name, flags, 0600)
	if err != nil {
		return nil, err
	}
	f := os.NewFile(uintptr(fd), name)
	if _, err := version(f, public); err != nil {
		f.Close()
		return nil, err
	}
	return f, nil
}

func version(f *os.File, public bool) (stamp, error) {
	var st unix.Stat_t
	fd := int(f.Fd())
	if err := unix.Fstat(fd, &st); err != nil {
		return stamp{}, err
	}
	if st.Mode&unix.S_IFMT != unix.S_IFREG || st.Size < 0 || !public && (st.Nlink != 1 || !owned(fd, st)) {
		return stamp{}, unsafeFile
	}
	return stamp{fmt.Sprintf("%x.%x.%x.%x.%x.%x.%x", st.Dev, st.Ino, st.Size, st.Ctim.Sec, st.Ctim.Nsec, st.Mtim.Sec, st.Mtim.Nsec), st.Size}, nil
}

func tryLock(file *os.File) error {
	err := unix.Flock(int(file.Fd()), unix.LOCK_EX|unix.LOCK_NB)
	if err == unix.EWOULDBLOCK {
		return busy
	}
	return err
}

func discard(d *os.File, tmp string, f *os.File) {
	_ = unix.Unlinkat(int(d.Fd()), tmp, 0)
}

func publish(d *os.File, tmp string, f *os.File, name string, replace bool) error {
	at := int(d.Fd())
	linked, err := current(d, tmp)
	if err != nil {
		return err
	}
	made, err := version(f, false)
	if err != nil || made != linked {
		return stale
	}
	if replace {
		err = unix.Renameat(at, tmp, at, name)
	} else {
		err = renameExclusive(at, tmp, name)
	}
	if err != nil {
		return err
	}
	return d.Sync()
}
