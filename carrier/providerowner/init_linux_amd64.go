//go:build linux && amd64

package providerowner

import (
	"os"
	"runtime"
	"syscall"
	"unsafe"
)

// PrepareInit runs only as PID 1 in the fresh user/PID/mount namespaces created
// by Run. Binding parent death to PID 1 lets the kernel reap all descendants,
// including when the external native owner cannot run its cleanup code.
func PrepareInit() error {
	runtime.LockOSThread()
	if os.Getpid() != 1 {
		return ErrRefused
	}
	life := os.NewFile(3, "provider-life")
	info, err := life.Stat()
	if err != nil || info.Mode()&(os.ModeSocket|os.ModeNamedPipe) == 0 {
		return ErrRefused
	}
	prctl := func(option, arg uintptr) error {
		_, _, e := syscall.Syscall6(syscall.SYS_PRCTL, option, arg, 0, 0, 0, 0)
		if e != 0 {
			return e
		}
		return nil
	}
	if prctl(1, uintptr(syscall.SIGKILL)) != nil {
		return ErrRefused
	}
	// Cover the death-before-prctl race without trusting a PID from another namespace.
	var ready syscall.FdSet
	ready.Bits[0] = 1 << 3
	timeout := syscall.Timeval{}
	n, err := syscall.Select(4, &ready, nil, nil, &timeout)
	if err != nil || n != 0 {
		return ErrRefused
	}
	if syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, "") != nil {
		return ErrRefused
	}
	if syscall.Mount("proc", "/proc", "proc", syscall.MS_NOSUID|syscall.MS_NODEV|syscall.MS_NOEXEC, "") != nil {
		return ErrRefused
	}
	// The SDK must not rewrite its limits or migrate into an owner's sibling leaf.
	if syscall.Mount("/sys/fs/cgroup", "/sys/fs/cgroup", "", syscall.MS_BIND|syscall.MS_REC, "") != nil {
		return ErrRefused
	}
	// A delegated leaf may itself be a submount. A top-level remount alone
	// leaves that leaf writable; apply the attributes recursively and fail closed
	// on kernels without mount_setattr (Linux 5.12+).
	path, err := syscall.BytePtrFromString("/sys/fs/cgroup")
	if err != nil {
		return ErrRefused
	}
	attr := struct{ Set, Clear, Propagation, UsernsFD uint64 }{Set: 1 | 2 | 4 | 8}
	const sysMountSetattr = 442
	const atRecursive = 0x8000
	atFDCWD := -100
	if _, _, e := syscall.Syscall6(sysMountSetattr, uintptr(atFDCWD), uintptr(unsafe.Pointer(path)), atRecursive, uintptr(unsafe.Pointer(&attr)), unsafe.Sizeof(attr), 0); e != 0 {
		return ErrRefused
	}
	// No subsequent exec (including a root-uid deployment) may regain capabilities.
	for capability := uintptr(0); capability < 64; capability++ {
		err := prctl(24, capability)
		if err == syscall.EINVAL {
			break
		}
		if err != nil || capability == 63 {
			return ErrRefused
		}
	}
	header := struct {
		Version uint32
		PID     int32
	}{0x20080522, 0}
	data := [2]struct{ Effective, Permitted, Inheritable uint32 }{}
	if _, _, e := syscall.Syscall(syscall.SYS_CAPSET, uintptr(unsafe.Pointer(&header)), uintptr(unsafe.Pointer(&data)), 0); e != 0 {
		return ErrRefused
	}
	if prctl(38, 1) != nil {
		return ErrRefused
	}
	if sealNamespaces() != nil {
		return ErrRefused
	}
	// ExtraFiles supplies a non-CLOEXEC lifetime pipe. Retain the File object until
	// exec/exit; a finalizer must not close fd3 while the SDK uses it.
	retainedLife = life
	return nil
}

var retainedLife *os.File

func Init() int {
	if PrepareInit() != nil {
		return 78
	}
	const node = "/mnt/opt/sepia/node"
	if syscall.Exec(node, []string{node, "--max-old-space-size=256", "/mnt/opt/sepia/pkg/supervisor/provider-host.mjs"}, []string{}) != nil {
		return 78
	}
	return 78
}
