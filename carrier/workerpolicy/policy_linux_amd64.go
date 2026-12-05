//go:build linux && amd64

// Package workerpolicy defines the fixed kernel syscall boundary for the first
// qualified Linux amd64 print/RPC runtime. It is not a filesystem, credential,
// resource or network-address policy; those require the surrounding launcher.
package workerpolicy

import (
	"bytes"
	"encoding/binary"
	"errors"
	"runtime"
	"syscall"
	"unsafe"
)

var ErrPolicy = errors.New("worker syscall policy unavailable")

const Revision = "linux-amd64-print-rpc-v1"
const allow = uint32(0x7fff0000)
const kill = uint32(0x80000000)
const denied = uint32(0x00050000) | uint32(syscall.EPERM)

// Normal file, memory, process and local IPC operations. Every name refers to
// the amd64 syscall table, not a libc API. New syscalls remain denied by default.
// Special cases (clone, clone3, socket/socketpair, ioctl and prctl) are below.
var ordinary = []uint32{
	0, 1, 2, 3, 4, 5, 6, 7, 8, // read/write/open/close/stat/fstat/lstat/poll/lseek
	9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24, // memory, signals, positional/vector I/O, access/pipe/select/yield
	25, 26, 27, 28, 32, 33, 34, 35, 36, 37, 38, 39, 40, // remap/sync/advice, dup, timing, pid, sendfile
	42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 54, 55, // operations on permitted sockets only
	57, 58, 59, 60, 61, 62, 63, // fork/vfork/execve/exit/wait4/kill/uname
	72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, // descriptor and file operations
	96, 97, 98, 99, 100, 102, 104, 107, 108, 109, 110, 111, 112, 115, 121, 124, // time/resources and identity queries, process groups
	127, 128, 129, 130, 131, 132, 137, 138, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, // signals, timestamps, fs stats, scheduling, mlock
	158, 160, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, // TLS, rlimit, tid, readahead, xattrs, tkill/time/futex/affinity
	217, 218, 219, 222, 223, 224, 225, 226, 228, 229, 230, 231, 232, 233, 234, 235, // directory, tid, restart, timers, epoll, tgkill, utimes
	247, 253, 254, 255, 257, 258, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, // waitid/inotify and *at paths
	273, 274, 275, 276, 277, 278, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293, 294, 295, 296, 297, 299, // robust-list/splice/timerfd/eventfd/accept4/vector I/O
	302, 306, 307, 309, 314, 315, 316, 318, 324, 325, 326, 327, 328, 329, 330, 331, 332, 334, // prlimit/syncfs/sendmmsg/getcpu/scheduling/renameat2/random/membarrier/pkeys/statx/rseq
	436, 437, 439, 441, 452, // close_range/openat2/faccessat2/epoll_pwait2/fchmodat2
}

func ret(action uint32) syscall.SockFilter  { return syscall.SockFilter{Code: 0x06, K: action} }
func load(offset uint32) syscall.SockFilter { return syscall.SockFilter{Code: 0x20, K: offset} }
func eq(value uint32, no uint8) syscall.SockFilter {
	return syscall.SockFilter{Code: 0x15, Jf: no, K: value}
}
func program() []syscall.SockFilter {
	code := []syscall.SockFilter{load(4), {Code: 0x15, Jt: 1, K: 0xc000003e}, ret(kill), load(0), {Code: 0x45, Jf: 1, K: 0x40000000}, ret(kill)}
	// The argument is an integer; classic BPF never dereferences a user pointer.
	restrict := func(number, offset uint32, values ...uint32) {
		block := []syscall.SockFilter{load(offset)}
		for _, value := range values {
			block = append(block, eq(value, 1), ret(allow))
		}
		block = append(block, ret(denied))
		code = append(code, eq(number, uint8(len(block))))
		code = append(code, block...)
	}
	restrict(41, 16, syscall.AF_UNIX)                                                                                       // socket(domain,...)
	restrict(53, 16, syscall.AF_UNIX)                                                                                       // socketpair(domain,...)
	restrict(16, 24, 0x5401, 0x5413, 0x541b, 0x5421, 0x802c542a)                                                            // ioctl: TCGETS,TIOCGWINSZ,FIONREAD,FIONBIO,TCGETS2; no terminal mutation/injection
	restrict(157, 16, 3, 15, 16, 21, 23, 39)                                                                                // prctl: GET_DUMPABLE,SET/GET_NAME,GET_SECCOMP,CAPBSET_READ,GET_NO_NEW_PRIVS
	code = append(code, eq(56, 4), load(16), syscall.SockFilter{Code: 0x45, Jt: 1, K: 0x7e020080}, ret(allow), ret(denied)) // clone: no new namespaces
	// clone3's structure is a pointer: force the documented libc fallback instead
	// of pretending BPF can authorize the pointed-to flags.
	code = append(code, eq(435, 1), ret(0x00050000|uint32(syscall.ENOSYS)))
	for _, number := range ordinary {
		code = append(code, eq(number, 1), ret(allow))
	}
	return append(code, ret(denied))
}

// Filter returns a fresh classic-BPF byte program for an immutable launcher.
// It must be installed after namespace/mount/capability setup, before worker exec.
func Filter() []byte {
	var encoded bytes.Buffer
	_ = binary.Write(&encoded, binary.LittleEndian, program())
	return encoded.Bytes()
}

// Apply applies the policy to every thread in this process, including subsequent
// children/execs. Only a trusted bootstrap or isolated test child may call this;
// it is irreversible. A failed operation is never a request to execute unfiltered.
func Apply() error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	_, _, errno := syscall.RawSyscall6(syscall.SYS_PRCTL, 38, 1, 0, 0, 0, 0) // PR_SET_NO_NEW_PRIVS
	if errno != 0 {
		return ErrPolicy
	}
	code := program()
	filter := syscall.SockFprog{Len: uint16(len(code)), Filter: &code[0]}
	result, _, errno := syscall.RawSyscall(317, 1, 1, uintptr(unsafe.Pointer(&filter))) // SET_MODE_FILTER, TSYNC
	runtime.KeepAlive(code)
	// TSYNC may return an offending thread id without errno; that is failure too.
	if errno != 0 || result != 0 {
		return ErrPolicy
	}
	return nil
}
