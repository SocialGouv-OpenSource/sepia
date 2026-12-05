//go:build linux && amd64

package workerpolicy

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"runtime"
	"syscall"
	"testing"
	"time"
	"unsafe"
)

func must(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}
func helper(t *testing.T, role string) *exec.Cmd {
	t.Helper()
	binary, e := os.Executable()
	must(t, e)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)
	cmd := exec.CommandContext(ctx, binary, "-test.run=^TestWorkerPolicyHelper$")
	cmd.Env = []string{"SEPIA_POLICY_ROLE=" + role, "SEPIA_POLICY_TMP=" + t.TempDir(), "GOMAXPROCS=2"}
	cmd.Dir = "/"
	return cmd
}
func TestWorkerPolicyKeepsFileThreadsAndChildExec(t *testing.T) {
	out, e := helper(t, "ordinary").CombinedOutput()
	if e != nil {
		t.Fatalf("worker: %v %s", e, out)
	}
}
func TestWorkerPolicyDeniesNetworkAndNamespaceExpansion(t *testing.T) {
	out, e := helper(t, "denials").CombinedOutput()
	if e != nil {
		t.Fatalf("policy: %v %s", e, out)
	}
}
func TestWorkerPolicyKillsWrongX32ABI(t *testing.T) {
	out, e := helper(t, "x32").CombinedOutput()
	var exit *exec.ExitError
	if !errors.As(e, &exit) || exit.Sys().(syscall.WaitStatus).Signal() != syscall.SIGSYS {
		t.Fatalf("x32: %v %s", e, out)
	}
}
func TestWorkerPolicyHelper(t *testing.T) {
	role := os.Getenv("SEPIA_POLICY_ROLE")
	if role == "" {
		return
	}
	if role == "inherited" {
		_, _, e := syscall.Syscall(syscall.SYS_SOCKET, syscall.AF_INET, syscall.SOCK_STREAM, 0)
		if e != syscall.EPERM {
			t.Fatalf("child network: %v", e)
		}
		return
	}
	// These safe calls must be available before the filter to make denial evidence.
	fd, e := syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM, 0)
	must(t, e)
	must(t, syscall.Close(fd))
	_, _, errno := syscall.Syscall6(syscall.SYS_PRCTL, 4, 0, 0, 0, 0, 0)
	if errno != 0 {
		t.Fatal(errno)
	}
	_, _, errno = syscall.Syscall6(syscall.SYS_PRCTL, 4, 1, 0, 0, 0, 0)
	if errno != 0 {
		t.Fatal(errno)
	}
	// Keep a distinct OS thread alive before installation. Threads created after
	// Apply could inherit a filter and would not prove TSYNC worked.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ready, check, finished := make(chan error, 1), make(chan struct{}), make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		fd, err := syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM, 0)
		if err == nil {
			err = syscall.Close(fd)
		}
		ready <- err
		<-check
		fd, err = syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM, 0)
		if fd >= 0 {
			syscall.Close(fd)
		}
		if err != syscall.EPERM {
			finished <- errors.New("preexisting thread has no policy")
		} else {
			finished <- nil
		}
	}()
	must(t, <-ready)
	must(t, Apply())
	close(check)
	must(t, <-finished)
	if role == "x32" {
		syscall.RawSyscall(0x40000000|syscall.SYS_GETPID, 0, 0, 0)
		t.Fatal("wrong ABI survived")
	}
	if role == "ordinary" {
		file, e := os.CreateTemp(os.Getenv("SEPIA_POLICY_TMP"), "worker-")
		must(t, e)
		_, e = file.WriteString("synthetic")
		must(t, e)
		must(t, file.Sync())
		must(t, file.Close())
		binary, e := os.Executable()
		must(t, e)
		child := exec.Command(binary, "-test.run=^TestWorkerPolicyHelper$")
		child.Env = []string{"SEPIA_POLICY_ROLE=inherited"}
		child.Dir = "/"
		if out, e := child.CombinedOutput(); e != nil {
			t.Fatalf("child: %v %s", e, out)
		}
		return
	}
	for _, family := range []int{syscall.AF_INET, syscall.AF_INET6, syscall.AF_NETLINK, syscall.AF_PACKET} {
		if fd, e := syscall.Socket(family, syscall.SOCK_STREAM, 0); e != syscall.EPERM {
			if fd >= 0 {
				syscall.Close(fd)
			}
			t.Fatalf("family %d: %v", family, e)
		}
	}
	fd, e = syscall.Socket(syscall.AF_UNIX, syscall.SOCK_STREAM, 0)
	must(t, e)
	enabled := int32(1)
	_, _, errno = syscall.RawSyscall(syscall.SYS_IOCTL, uintptr(fd), 0x5421, uintptr(unsafe.Pointer(&enabled)))
	if errno != 0 {
		t.Fatalf("nonblocking stdio: %v", errno)
	}
	var termios [44]byte
	_, _, errno = syscall.RawSyscall(syscall.SYS_IOCTL, uintptr(fd), 0x802c542a, uintptr(unsafe.Pointer(&termios[0])))
	if errno != syscall.ENOTTY {
		t.Fatalf("terminal inspection: %v", errno)
	}
	must(t, syscall.Close(fd))
	_, _, errno = syscall.RawSyscall(999999, 0, 0, 0)
	if errno != syscall.EPERM {
		t.Fatalf("unknown syscall: %v", errno)
	}
	_, _, errno = syscall.RawSyscall(435, 0, 0, 0)
	if errno != syscall.ENOSYS {
		t.Fatalf("clone3 fallback: %v", errno)
	}
	_, _, errno = syscall.RawSyscall6(syscall.SYS_PRCTL, 4, 0, 0, 0, 0, 0)
	if errno != syscall.EPERM {
		t.Fatalf("prctl: %v", errno)
	}
	_, _, errno = syscall.RawSyscall(syscall.SYS_IOCTL, 0, 0x5412, 0)
	if errno != syscall.EPERM {
		t.Fatalf("terminal injection request: %v", errno)
	}
	binary, e := os.Executable()
	must(t, e)
	child := exec.Command(binary, "-test.run=^TestWorkerPolicyHelper$")
	child.Env = []string{"SEPIA_POLICY_ROLE=inherited"}
	child.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER}
	if e := child.Run(); !errors.Is(e, syscall.EPERM) {
		t.Fatalf("new namespace: %v", e)
	}
}

func TestWorkerPolicyFitsPrestartPipe(t *testing.T) {
	read, write, e := os.Pipe()
	must(t, e)
	defer read.Close()
	defer write.Close()
	size, _, errno := syscall.Syscall(syscall.SYS_FCNTL, write.Fd(), 1032, 0)
	if errno != 0 || len(Filter()) > int(size) {
		t.Fatalf("filter %d exceeds actual pipe %d: %v", len(Filter()), size, errno)
	}
}
