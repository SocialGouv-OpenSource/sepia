// The Linux build exercises the helper protocol in tests. Production
// Linux still uses Sepia's original /proc/self/fd and directory flock.
package main

import "golang.org/x/sys/unix"

func localDisk(fd int) bool { return true }
func noACL(fd int) bool {
	_, err := unix.Fgetxattr(fd, "system.posix_acl_access", nil)
	return err == unix.ENODATA || err == unix.ENOTSUP
}
func renameExclusive(at int, from, to string) error {
	return unix.Renameat2(at, from, at, to, unix.RENAME_NOREPLACE)
}
