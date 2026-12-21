// desktop-project gives Pi's built-in file tools descriptor-relative operations.
// The worker starts here in the project (or a subdirectory for a child). Paths
// are relative to that directory. There is no shell, path lookup or daemon.
package main

import (
	"bytes"
	"crypto/sha512"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

const (
	maxFile  = 16 << 20
	maxNames = 10000
)

var refused = errors.New("project operation refused")

type request struct {
	Action  string
	Path    string // slash-delimited, relative
	Content string
	Before  string // SHA-384 of the bytes read by Pi for this edit
}

func main() {
	var q request
	in, err := io.ReadAll(io.LimitReader(os.Stdin, 6*maxFile+16385))
	if err != nil || len(in) > 6*maxFile+16384 || !utf8.Valid(in) || json.Unmarshal(in, &q) != nil {
		os.Exit(1)
	}
	root, err := os.OpenRoot(".")
	if err != nil {
		os.Exit(1)
	}
	err = apply(root, q, os.Stdout)
	root.Close()
	if err != nil {
		// Never echo input, file contents or tool arguments to stderr.
		os.Exit(1)
	}
}

// Each directory is pinned separately. Even an in-tree symbolic link could
// lead to a file denied by the user's rules. Check a component before opening
// it, then check the opened object and name again before descending.
func descend(parent *os.Root, name string, create bool) (*os.Root, error) {
	before, err := parent.Lstat(name)
	if errors.Is(err, os.ErrNotExist) && create {
		if err = parent.Mkdir(name, 0700); err == nil {
			before, err = parent.Lstat(name)
		}
	}
	if err != nil || !before.IsDir() || !ordinary(before) {
		return nil, refused
	}
	here, err := parent.Stat(".")
	if err != nil || !sameVolume(here, before) {
		return nil, refused
	}
	child, err := parent.OpenRoot(name)
	if err != nil {
		return nil, refused
	}
	opened, err := child.Stat(".")
	linked, linkErr := parent.Lstat(name)
	if err != nil || linkErr != nil || !os.SameFile(opened, before) || !os.SameFile(opened, linked) || !ordinary(opened) {
		child.Close()
		return nil, refused
	}
	return child, nil
}

func apply(root *os.Root, q request, out io.Writer) error {
	if !fs.ValidPath(q.Path) || len(q.Path) > 8192 || len(q.Content) > maxFile ||
		strings.ContainsAny(q.Path, "\\:\x00") || strings.Count(q.Path, "/") > 128 {
		return refused
	}
	parts := strings.Split(q.Path, "/")
	if q.Path == "." {
		parts = nil
	}
	for _, name := range parts {
		if !filepath.IsLocal(name) || !validName(name) {
			return refused
		}
	}
	if q.Action != "list" && len(parts) == 0 {
		return refused
	}
	dir := root
	for i, name := range parts {
		if i == len(parts)-1 && q.Action != "list" {
			return file(dir, name, q, out)
		}
		child, err := descend(dir, name, q.Action == "write")
		if err != nil {
			return err
		}
		defer child.Close()
		dir = child
	}
	f, err := dir.Open(".")
	if err != nil {
		return refused
	}
	defer f.Close()
	entries, err := f.ReadDir(maxNames + 1)
	if (err != nil && err != io.EOF) || len(entries) > maxNames {
		return refused
	}
	var result bytes.Buffer
	for _, entry := range entries {
		name := entry.Name()
		if !utf8.ValidString(name) || strings.ContainsAny(name, "\r\n") || !validName(name) {
			continue
		}
		info, err := entry.Info()
		if err != nil || !ordinary(info) {
			continue
		}
		result.WriteString(name)
		if info.IsDir() {
			result.WriteByte('/')
		}
		result.WriteByte(0)
		if result.Len() > maxFile {
			return refused
		}
	}
	_, err = result.WriteTo(out)
	return err
}

func file(dir *os.Root, name string, q request, out io.Writer) error {
	before, err := dir.Lstat(name)
	flags := os.O_RDONLY
	switch q.Action {
	case "read":
	case "edit":
		flags = os.O_RDWR
	case "write":
		flags = os.O_WRONLY
		if errors.Is(err, os.ErrNotExist) {
			flags |= os.O_CREATE | os.O_EXCL
		}
	default:
		return refused
	}
	if flags&os.O_CREATE == 0 && (err != nil || !before.Mode().IsRegular() || !ordinary(before)) {
		return refused
	}
	// No O_TRUNC. Check the descriptor and its identity before changing a byte.
	f, err := dir.OpenFile(name, flags|safeOpen, 0600)
	if err != nil {
		return refused
	}
	defer f.Close()
	opened, err := f.Stat()
	if err != nil || !opened.Mode().IsRegular() || !ordinary(opened) || !oneLink(f, opened) ||
		opened.Size() > maxFile || (before != nil && !os.SameFile(before, opened)) {
		return refused
	}
	current := func() bool {
		linked, err := dir.Lstat(name)
		return err == nil && ordinary(linked) && os.SameFile(linked, opened)
	}
	here, err := dir.Stat(".")
	if err != nil || !sameVolume(here, opened) || !current() {
		return refused
	}
	if q.Action == "read" || q.Action == "edit" {
		data, err := io.ReadAll(io.LimitReader(f, maxFile+1))
		if err != nil || int64(len(data)) != opened.Size() || !current() {
			return refused
		}
		if q.Action == "read" {
			_, err = out.Write(data)
			return err
		}
		digest := sha512.Sum384(data)
		if hex.EncodeToString(digest[:]) != q.Before {
			return refused
		}
	}
	if _, err := f.WriteAt([]byte(q.Content), 0); err != nil {
		return err
	}
	if f.Truncate(int64(len(q.Content))) != nil || f.Sync() != nil || !current() {
		return refused
	}
	return nil
}
