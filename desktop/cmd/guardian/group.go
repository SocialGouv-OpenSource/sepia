//go:build darwin || linux

package main

import (
	"errors"
	"os"
	"syscall"
)

func arm() (func(), error) {
	// fork(detached) makes the engine a session and group leader. This
	// process keeps the group ID occupied until the final signal. Never
	// target the desktop's own group or a numeric PID after it was reaped.
	group := syscall.Getpgrp()
	if group <= 1 || group != os.Getppid() {
		return nil, errors.New("engine has no dedicated group")
	}
	return func() { _ = syscall.Kill(-group, syscall.SIGKILL) }, nil
}
