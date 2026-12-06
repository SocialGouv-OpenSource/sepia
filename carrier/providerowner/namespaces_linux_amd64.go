//go:build linux && amd64

package providerowner

import (
	"runtime"
	"syscall"
	"unsafe"
)

// sealNamespaces prevents a capability-free SDK from acquiring fresh capabilities
// in a new user namespace and mounting a writable alias of its cgroup. The filter
// survives exec/fork; TSYNC also covers the native init's existing Go threads.
func sealNamespaces() error {
	const allow = 0x7fff0000
	const denied = 0x00050000 | uint32(syscall.EPERM)
	const unavailable = 0x00050000 | uint32(syscall.ENOSYS)
	const namespaceFlags = syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS | syscall.CLONE_NEWCGROUP | syscall.CLONE_NEWPID | syscall.CLONE_NEWNET | syscall.CLONE_NEWIPC | syscall.CLONE_NEWUTS
	filters := []syscall.SockFilter{
		{Code: 0x20, K: 4},                 // seccomp_data.arch
		{Code: 0x15, Jt: 1, K: 0xc000003e}, // AUDIT_ARCH_X86_64
		{Code: 0x06, K: 0x80000000},        // kill unknown ABI
		{Code: 0x20, K: 0},                 // syscall number
		{Code: 0x35, Jf: 1, K: 0x40000000}, // reject x32 ABI too
		{Code: 0x06, K: denied},
		{Code: 0x15, Jf: 1, K: syscall.SYS_UNSHARE},
		{Code: 0x06, K: denied},
		{Code: 0x15, Jf: 1, K: 308}, // setns
		{Code: 0x06, K: denied},
		{Code: 0x15, Jf: 1, K: 435},  // clone3's indirect flags cannot be inspected by cBPF
		{Code: 0x06, K: unavailable}, // libc falls back to clone for ordinary threads
		{Code: 0x15, Jt: 1, K: syscall.SYS_CLONE},
		{Code: 0x06, K: allow},
		{Code: 0x20, K: 16}, // clone flags, low 32 bits of args[0]
		{Code: 0x45, Jf: 1, K: namespaceFlags},
		{Code: 0x06, K: denied},
		{Code: 0x06, K: allow},
	}
	program := syscall.SockFprog{Len: uint16(len(filters)), Filter: &filters[0]}
	// seccomp(SET_MODE_FILTER, FILTER_FLAG_TSYNC, program).
	result, _, e := syscall.Syscall(317, 1, 1, uintptr(unsafe.Pointer(&program)))
	runtime.KeepAlive(filters)
	if e != 0 {
		return e
	}
	if result != 0 {
		return ErrRefused
	} // TSYNC returns a refusing thread ID on failure.
	return nil
}
