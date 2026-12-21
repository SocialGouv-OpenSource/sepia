//go:build darwin || linux

package main

import (
	"os"
	"syscall"
)

const safeOpen = syscall.O_NOFOLLOW | syscall.O_NONBLOCK | syscall.O_NOCTTY

func ordinary(info os.FileInfo) bool { return info.IsDir() || info.Mode().IsRegular() }
func validName(name string) bool     { return true }

func sameVolume(parent, child os.FileInfo) bool {
	a, ok := parent.Sys().(*syscall.Stat_t)
	b, valid := child.Sys().(*syscall.Stat_t)
	return ok && valid && a.Dev == b.Dev
}

func oneLink(_ *os.File, info os.FileInfo) bool {
	stat, ok := info.Sys().(*syscall.Stat_t)
	return ok && stat.Nlink == 1
}
