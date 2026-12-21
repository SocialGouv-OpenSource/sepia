package main

import (
	"os"
	"strings"
	"syscall"
)

// os.Root opens relative to the parent with O_NOFOLLOW_ANY on Windows.
const safeOpen = 0

// Windows volume mount points are reparse points, rejected by ordinary.
func sameVolume(_, _ os.FileInfo) bool { return true }

func ordinary(info os.FileInfo) bool {
	attrs, ok := info.Sys().(*syscall.Win32FileAttributeData)
	return ok && attrs.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT == 0 &&
		(info.IsDir() || info.Mode().IsRegular())
}

func validName(name string) bool {
	return !strings.HasSuffix(name, ".") && !strings.HasSuffix(name, " ") && !strings.Contains(name, "~")
}

func oneLink(f *os.File, _ os.FileInfo) bool {
	var info syscall.ByHandleFileInformation
	return syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &info) == nil && info.NumberOfLinks == 1
}
