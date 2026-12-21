package main

import (
	"bytes"
	"crypto/sha512"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func project(t *testing.T) (*os.Root, string) {
	t.Helper()
	where := filepath.Join(t.TempDir(), "Projet Été")
	if err := os.Mkdir(where, 0700); err != nil {
		t.Fatal(err)
	}
	root, err := os.OpenRoot(where)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { root.Close() })
	return root, where
}

func TestProjectOperations(t *testing.T) {
	root, _ := project(t)
	name := "sous dossier/café.txt"
	run := func(r request) string {
		t.Helper()
		var reply bytes.Buffer
		if err := apply(root, r, &reply); err != nil {
			t.Fatal(r.Action, err)
		}
		return reply.String()
	}
	run(request{Action: "write", Path: name, Content: "première version"})
	if run(request{Action: "list", Path: "."}) != "sous dossier/\x00" {
		t.Fatal("folder was not listed")
	}
	first := run(request{Action: "read", Path: name})
	if first != "première version" {
		t.Fatal("text did not round-trip")
	}
	digest := sha512.Sum384([]byte(first))
	edit := request{Action: "edit", Path: name, Before: hex.EncodeToString(digest[:]), Content: "été"}
	run(edit)
	if apply(root, edit, io.Discard) == nil {
		t.Fatal("accepted a stale edit")
	}
	if run(request{Action: "read", Path: name}) != "été" {
		t.Fatal("short edit left old bytes")
	}
}

func TestRefusedTargets(t *testing.T) {
	root, where := project(t)
	original := filepath.Join(where, "original")
	if err := os.WriteFile(original, []byte("unchanged"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(original, filepath.Join(where, "alias")); err != nil {
		t.Fatal(err)
	}
	names := []string{"alias", "original", "/outside", "x/../original", "x/./y", "x\\y", "../outside", "C:/file", "file:stream"}
	// Windows runners may not grant symbolic link creation to ordinary users.
	if os.Symlink(filepath.Dir(where), filepath.Join(where, "outside")) == nil {
		names = append(names, "outside/file")
	}
	if os.Symlink("original", filepath.Join(where, "link")) == nil {
		names = append(names, "link")
	}
	for _, name := range names {
		for _, action := range []string{"read", "write", "edit"} {
			var reply bytes.Buffer
			if apply(root, request{Action: action, Path: name}, &reply) == nil || reply.Len() != 0 {
				t.Fatalf("%s unexpectedly permitted at %q", action, name)
			}
		}
	}
	if data, err := os.ReadFile(original); err != nil || string(data) != "unchanged" {
		t.Fatal("refusal changed the file")
	}
}
