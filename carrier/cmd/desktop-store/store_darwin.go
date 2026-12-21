package main

import (
	"syscall"
	"unsafe"

	"golang.org/x/sys/unix"
)

func localDisk(fd int) bool {
	var st unix.Statfs_t
	return unix.Fstatfs(fd, &st) == nil && st.Flags&unix.MNT_LOCAL != 0
}

// POSIX mode alone does not rule out an ACL inherited from a parent.
// Darwin fgetattrlist packs ATTR_CMN_EXTENDED_SECURITY as an attrreference
// (offset, length) after the total length. Only an absent ACL is admitted.
// See XNU bsd/vfs/vfs_attrlist.c, attrlist_pack_variable.
func noACL(fd int) bool {
	var st unix.Statfs_t
	if unix.Fstatfs(fd, &st) != nil || st.Flags&unix.MNT_IGNORE_OWNERSHIP != 0 {
		return false
	}
	attrs := unix.Attrlist{Bitmapcount: unix.ATTR_BIT_MAP_COUNT, Commonattr: unix.ATTR_CMN_EXTENDED_SECURITY}
	// Room for the full filesec, including up to 128 entries.
	var reply [1024]uint32
	_, _, errno := syscall.Syscall6(syscall.SYS_FGETATTRLIST, uintptr(fd),
		uintptr(unsafe.Pointer(&attrs)), uintptr(unsafe.Pointer(&reply)), unsafe.Sizeof(reply), 0, 0)
	return errno == 0 && reply[0] == 12 && reply[2] == 0
}

func renameExclusive(at int, from, to string) error {
	return unix.RenameatxNp(at, from, at, to, unix.RENAME_EXCL)
}
