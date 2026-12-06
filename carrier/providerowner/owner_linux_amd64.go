//go:build linux && amd64

// Package providerowner supplies a native deadline and kernel budgets around the
// fixed trusted SDK helper. It never parses or logs credential/request bytes.
package providerowner

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"os"
	"os/exec"
	"runtime"
	"sepia/carrier/resource"
	"syscall"
	"time"
)

var ErrRefused = errors.New("provider owner refused")

// Run receives executable authority from the authenticated host, never from a
// model request. The public controller fixes Node/script/arguments itself.
func Run(ctx context.Context, parent *os.File, program string, args []string, input, output *os.File, limit time.Duration) (result error) {
	if parent == nil || input == nil || output == nil || limit < 10*time.Millisecond || limit > 300*time.Second {
		return ErrRefused
	}
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return ErrRefused
	}
	group, err := resource.New(parent, "provider-"+hex.EncodeToString(nonce[:]), resource.Limits{MemoryBytes: 512 << 20, Pids: 64, CPUQuotaMicros: 100000})
	if err != nil {
		if group != nil {
			group.Close()
		}
		return ErrRefused
	}
	defer func() { result = errors.Join(result, group.Close()) }()
	life, owner, err := os.Pipe()
	if err != nil {
		return ErrRefused
	}
	defer life.Close()
	defer owner.Close()
	child := exec.Command(program, args...)
	child.Env = []string{}
	child.Dir = "/"
	child.Stdin = input
	child.Stdout = output
	child.ExtraFiles = []*os.File{life}
	// Parent death follows this locked OS thread, which lives until native reap.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	child.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWPID | syscall.CLONE_NEWNS, UidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}}, GidMappingsEnableSetgroups: false}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err = group.Start(child, (*exec.Cmd).Start); err != nil {
		return ErrRefused
	}
	life.Close()
	done := make(chan error, 1)
	go func() { done <- child.Wait() }()
	deadline := time.NewTimer(limit)
	defer deadline.Stop()
	select {
	case err = <-done:
	case <-ctx.Done():
		err = ctx.Err()
		group.KillAll()
		child.Process.Kill()
		<-done
	case <-deadline.C:
		err = context.DeadlineExceeded
		group.KillAll()
		child.Process.Kill()
		<-done
	}
	// Even a successful SDK exit cannot leave a descendant holding its authority.
	killErr := group.KillAll()
	owner.Close()
	for i := 0; i < 100; i++ {
		if e := group.Close(); e == nil {
			return errors.Join(err, killErr)
		}
		time.Sleep(10 * time.Millisecond)
	}
	return ErrRefused
}
