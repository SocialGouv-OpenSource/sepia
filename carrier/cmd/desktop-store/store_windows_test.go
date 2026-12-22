package main

import (
	"io"
	"os"
	"path/filepath"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Check what the filesystem actually grants, independently of the DACL
// requested at creation. Report only the failed property of this test folder.
func TestPrivateDirectoryContract(t *testing.T) {
	parent, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal("test parent unavailable")
	}
	dir := filepath.Join(parent, "Données privées")
	create := (request{op: "mkdir", path: dir, root: dir}).run(nil, io.Discard)
	user, err := currentUser()
	if err != nil {
		t.Fatal("current user unavailable")
	}
	sd, err := windows.GetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal("cannot read security descriptor")
	}
	if owner, _, err := sd.Owner(); err != nil || owner == nil || !owner.Equals(user) {
		t.Error("unexpected owner")
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount != 1 {
		t.Fatal("expected exactly one access control entry")
	}
	var ace *windows.ACCESS_ALLOWED_ACE
	if windows.GetAce(acl, 0, &ace) != nil || ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
		t.Fatal("missing allow entry")
	}
	if !(*windows.SID)(unsafe.Pointer(&ace.SidStart)).Equals(user) {
		t.Error("unexpected grantee")
	}
	const inherit = windows.OBJECT_INHERIT_ACE | windows.CONTAINER_INHERIT_ACE
	if ace.Header.AceFlags&inherit != inherit || ace.Header.AceFlags&windows.NO_PROPAGATE_INHERIT_ACE != 0 {
		t.Error("owner-only grant does not propagate to files and folders")
	}
	if create != nil {
		t.Fatal("handle validation failed")
	}
}

func TestWindowsDACL(t *testing.T) {
	r := fixture(t)
	// Unmodified Node/Pi writes must inherit the private DACL.
	if err := os.WriteFile(r.path, []byte("node"), 0600); err != nil {
		t.Fatal(err)
	}
	r.op = "read"
	if _, err := invoke(r, ""); err != nil {
		t.Fatal(err)
	}
	// Even an owner-only directory must reject an ACL that would
	// leave future files without an inheritable grant.
	sd, err := descriptor(false)
	if err != nil {
		t.Fatal(err)
	}
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if err := windows.SetNamedSecurityInfo(filepath.Dir(r.path), windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION,
		nil, nil, acl, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := invoke(r, ""); err == nil {
		t.Fatal("a non-inheriting DACL was accepted")
	}
}

func TestWindowsComponent(t *testing.T) {
	for _, name := range []string{"con.txt", "file:stream", "file.", "name ", "LPT1", "Com0", "LpT² .txt", "CONOUT$.dat"} {
		if component(name) {
			t.Fatal("ambiguous component", name)
		}
	}
	for _, name := range []string{".sepia-writer.lock", "texte été.txt", "context.md"} {
		if !component(name) {
			t.Fatal("ordinary component refused", name)
		}
	}
}
