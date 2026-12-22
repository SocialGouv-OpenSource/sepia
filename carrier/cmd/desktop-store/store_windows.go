package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

func component(name string) bool {
	// Reject device aliases, alternate streams, ambiguous Win32 paths and
	// UNC/device namespaces before an OS call can contact a remote server.
	// Windows versions disagree about device names with extensions.
	// Apply IsLocal to the stem as well, keeping leading-dot files valid.
	stem, _, _ := strings.Cut(name, ".")
	stem = strings.TrimRight(stem, " ")
	if stem != "" && (!filepath.IsLocal(stem) || strings.EqualFold(stem, "COM0") || strings.EqualFold(stem, "LPT0")) {
		return false
	}
	return filepath.IsLocal(name) && name != "." && !strings.ContainsAny(name, "<>:\"/\\|?*") &&
		strings.TrimRight(name, " .") == name
}

const share = windows.FILE_SHARE_READ | windows.FILE_SHARE_WRITE | windows.FILE_SHARE_DELETE

func volumeRoot(volume string) (*os.File, error) {
	if len(volume) != 3 || volume[1:] != ":\\" {
		return nil, unsafeDir
	}
	path, err := windows.UTF16PtrFromString(volume)
	if err != nil || windows.GetDriveType(path) != windows.DRIVE_FIXED {
		return nil, unsafeDir
	}
	h, err := windows.CreateFile(path, windows.FILE_READ_ATTRIBUTES|windows.FILE_TRAVERSE, share, nil, windows.OPEN_EXISTING,
		windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(h), volume), nil
}

func currentUser() (*windows.SID, error) {
	u, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return nil, err
	}
	return u.User.Sid, nil
}

// Grant only the interactive user. Creation and DACL assignment are one
// operation. A directory transmits this ACL to files created by Node too.
func descriptor(directory bool) (*windows.SECURITY_DESCRIPTOR, error) {
	user, err := currentUser()
	if err != nil {
		return nil, err
	}
	inherit := ""
	if directory {
		inherit = "OICI"
	}
	sid := user.String()
	return windows.SecurityDescriptorFromString("O:" + sid + "D:P(A;" + inherit + ";FA;;;" + sid + ")")
}

func owned(h windows.Handle, dir bool) bool {
	user, err := currentUser()
	if err != nil {
		return false
	}
	sd, err := windows.GetSecurityInfo(h, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return false
	}
	owner, _, err := sd.Owner()
	if err != nil || owner == nil || !owner.Equals(user) {
		return false
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount != 1 {
		return false
	}
	var ace *windows.ACCESS_ALLOWED_ACE
	if windows.GetAce(acl, 0, &ace) != nil || ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
		return false
	}
	const inherit = windows.OBJECT_INHERIT_ACE | windows.CONTAINER_INHERIT_ACE
	if dir && (ace.Header.AceFlags&inherit != inherit || ace.Header.AceFlags&windows.NO_PROPAGATE_INHERIT_ACE != 0) {
		return false
	}
	return (*windows.SID)(unsafe.Pointer(&ace.SidStart)).Equals(user)
}

// Resolve a single component relative to the preceding handle. Never
// reopen an assembled path or permit a filesystem reparse.
func openAt(parent *os.File, name string, dir, private bool, mode access) (*os.File, error) {
	n, err := windows.NewNTUnicodeString(name)
	if err != nil {
		return nil, err
	}
	oa := windows.OBJECT_ATTRIBUTES{RootDirectory: windows.Handle(parent.Fd()), ObjectName: n,
		Attributes: windows.OBJ_CASE_INSENSITIVE | windows.OBJ_DONT_REPARSE}
	oa.Length = uint32(unsafe.Sizeof(oa))
	disposition := uint32(windows.FILE_OPEN)
	rights := uint32(windows.FILE_GENERIC_READ)
	options := uint32(windows.FILE_NON_DIRECTORY_FILE)
	sharing := uint32(share)
	if dir {
		options = windows.FILE_DIRECTORY_FILE
		rights = windows.SYNCHRONIZE | windows.FILE_TRAVERSE | windows.FILE_READ_ATTRIBUTES
		if private {
			rights |= windows.READ_CONTROL
		}
	}
	if mode == appendFile {
		// Match Go's O_APPEND. FILE_WRITE_DATA would allow overwriting
		// existing bytes when the handle is initially positioned at zero.
		rights |= windows.FILE_GENERIC_WRITE &^ windows.FILE_WRITE_DATA
		sharing = windows.FILE_SHARE_READ
		options |= windows.FILE_WRITE_THROUGH
	} else if mode != readOnly {
		oa.SecurityDescriptor, err = descriptor(dir)
		if err != nil {
			return nil, err
		}
		disposition = windows.FILE_OPEN_IF
		if !dir {
			rights |= windows.FILE_GENERIC_WRITE
			sharing &^= windows.FILE_SHARE_DELETE
			if mode == newFile {
				disposition = windows.FILE_CREATE
				rights |= windows.DELETE
				options |= windows.FILE_WRITE_THROUGH
			}
		}
	}
	var h windows.Handle
	err = windows.NtCreateFile(&h, rights, &oa, &windows.IO_STATUS_BLOCK{}, nil, windows.FILE_ATTRIBUTE_NORMAL, sharing,
		disposition, options|windows.FILE_SYNCHRONOUS_IO_NONALERT|windows.FILE_OPEN_REPARSE_POINT, 0, 0)
	if status, ok := err.(windows.NTStatus); ok {
		return nil, status.Errno()
	}
	if err != nil {
		return nil, err
	}
	f := os.NewFile(uintptr(h), name)
	var info windows.ByHandleFileInformation
	typ, err := windows.GetFileType(h)
	if err != nil || typ != windows.FILE_TYPE_DISK || windows.GetFileInformationByHandle(h, &info) != nil ||
		info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || (info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0) != dir ||
		(private && (!owned(h, dir) || (!dir && info.NumberOfLinks != 1))) {
		f.Close()
		if dir {
			return nil, unsafeDir
		}
		return nil, unsafeFile
	}
	return f, nil
}

func childDir(parent *os.File, name string, create, private bool) (*os.File, error) {
	d, err := openAt(parent, name, true, private, readOnly)
	if create && os.IsNotExist(err) {
		return openAt(parent, name, true, true, newFile)
	}
	return d, err
}

func open(parent *os.File, name string, mode access, public bool) (*os.File, error) {
	return openAt(parent, name, false, !public, mode)
}

func version(f *os.File, public bool) (stamp, error) {
	h := windows.Handle(f.Fd())
	var st windows.ByHandleFileInformation
	if err := windows.GetFileInformationByHandle(h, &st); err != nil {
		return stamp{}, err
	}
	if st.FileAttributes&(windows.FILE_ATTRIBUTE_DIRECTORY|windows.FILE_ATTRIBUTE_REPARSE_POINT) != 0 ||
		(!public && (st.NumberOfLinks != 1 || !owned(h, false))) {
		return stamp{}, unsafeFile
	}
	var times struct {
		Created, Accessed, Written, Changed int64
		Attributes                          uint32
	}
	if err := windows.GetFileInformationByHandleEx(h, windows.FileBasicInfo, (*byte)(unsafe.Pointer(&times)), uint32(unsafe.Sizeof(times))); err != nil {
		return stamp{}, err
	}
	size := int64(st.FileSizeHigh)<<32 | int64(st.FileSizeLow)
	if size < 0 {
		return stamp{}, unsafeFile
	}
	return stamp{fmt.Sprintf("%x.%x.%x.%x.%x.%x", st.VolumeSerialNumber, st.FileIndexHigh, st.FileIndexLow,
		size, times.Written, times.Changed), size}, nil
}

func tryLock(file *os.File) error {
	err := windows.LockFileEx(windows.Handle(file.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &windows.Overlapped{})
	if err == windows.ERROR_LOCK_VIOLATION {
		return busy
	}
	return err
}

func discard(d *os.File, tmp string, f *os.File) {
	remove := byte(1)
	_ = windows.NtSetInformationFile(windows.Handle(f.Fd()), &windows.IO_STATUS_BLOCK{}, &remove, 1, windows.FileDispositionInformation)
}

// FILE_RENAME_INFORMATION points at the held parent. Rename by handle
// keeps even the source tied to the exact temporary file just synced.
func publish(d *os.File, tmp string, f *os.File, name string, replace bool) error {
	n, err := windows.UTF16FromString(name)
	if err != nil || len(n) > 256 {
		return unsafeFile
	}
	var rename struct {
		Replace uint32
		Parent  windows.Handle
		Length  uint32
		Name    [255]uint16
	}
	if replace {
		rename.Replace = windows.FILE_RENAME_REPLACE_IF_EXISTS
	}
	rename.Parent = windows.Handle(d.Fd())
	rename.Length = uint32(copy(rename.Name[:], n[:len(n)-1])) * 2
	err = windows.NtSetInformationFile(windows.Handle(f.Fd()), &windows.IO_STATUS_BLOCK{}, (*byte)(unsafe.Pointer(&rename)),
		uint32(unsafe.Offsetof(rename.Name))+rename.Length, windows.FileRenameInformation)
	if err != nil {
		return err
	}
	return f.Sync()
}
