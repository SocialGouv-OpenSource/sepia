// desktop-store is a private pipe protocol for Sepia's bundled Node. Each
// request has its own process. No service, socket or inherited credentials.
package main

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const maxBytes = 256 << 20
const writerLock = ".sepia-writer.lock"

var (
	unsafeDir  = errors.New("UNSAFE_DIRECTORY")
	unsafeFile = errors.New("UNSAFE_FILE")
	stale      = errors.New("WRITER_STALE")
	busy       = errors.New("WRITER_BUSY")
	tooLarge   = errors.New("TOO_LARGE")
	badRequest = errors.New("INVALID")
)

type request struct {
	op, root, path, mode, expected string
	limit, length                  int64
}

func parse(args []string) (request, error) {
	if len(args) != 7 {
		return request{}, badRequest
	}
	r := request{op: args[0], root: args[1], path: args[2], mode: args[3], expected: args[4]}
	limit, err := strconv.ParseInt(args[5], 10, 64)
	if err != nil || limit < 0 || limit > maxBytes {
		return r, badRequest
	}
	n, err := strconv.ParseInt(args[6], 10, 64)
	if err != nil || n < 0 || n > limit {
		return r, badRequest
	}
	r.limit, r.length = limit, n
	return r, nil
}

// Expose a closed set of status codes. Never echo file contents, arguments,
// OS diagnostics containing paths or the server's environment.
func main() {
	r, err := parse(os.Args[1:])
	if err == nil && (r.op == "read" || r.op == "public") {
		// File contents belong only on the parent's private IPC channel.
		// In particular, never dump them to a terminal or a log file.
		info, statErr := os.Stdout.Stat()
		if statErr != nil || info.Mode()&(os.ModeNamedPipe|os.ModeSocket) == 0 {
			err = badRequest
		}
	}
	if err == nil {
		err = r.run(os.Stdin, os.Stdout)
	}
	if err == nil {
		return
	}
	code := "IO"
	switch {
	case errors.Is(err, os.ErrNotExist):
		code = "NOT_FOUND"
	case errors.Is(err, os.ErrExist):
		code = "EXISTS"
	case err == unsafeDir || err == unsafeFile || err == stale || err == busy || err == tooLarge || err == badRequest:
		code = err.Error()
	}
	fmt.Fprint(os.Stderr, code)
	os.Exit(1)
}

func (r request) run(in io.Reader, out io.Writer) error {
	isFolder := r.op == "mkdir" || r.op == "local"
	public := r.op == "local" || r.op == "public"
	if !clean(r.path) {
		return badRequest
	}
	folder, name := filepath.Dir(r.path), filepath.Base(r.path)
	if isFolder {
		folder = r.path
	} else if !component(name) || strings.EqualFold(name, writerLock) {
		return badRequest
	}
	if public {
		r.root = ""
	} else if !clean(r.root) || (folder != r.root && !strings.HasPrefix(folder, r.root+string(filepath.Separator))) {
		return unsafeDir
	}
	d, err := walk(folder, r.root, r.op == "mkdir")
	if err != nil {
		return err
	}
	defer d.Close()
	if isFolder {
		return nil
	}

	switch r.op {
	case "hold":
		lock, err := acquire(d, name, false)
		if err != nil {
			return err
		}
		defer lock.Close()
		if _, err = io.WriteString(out, "held\n"); err != nil {
			return err
		}
		// The lifetime of the pipe is the lifetime of the lock. Never
		// unlink a lock, even on a normal exit or a suspected stale lease.
		_, err = io.Copy(io.Discard, in)
		return err
	case "public", "read", "check", "version":
		return r.read(d, name, public, out)
	case "create", "put", "append", "replace":
		lock, err := acquire(d, writerLock, true)
		if err != nil {
			return err
		}
		defer lock.Close()
		return r.commit(d, name, in, out)
	default:
		return badRequest
	}
}

func clean(path string) bool {
	return filepath.IsAbs(path) && filepath.Clean(path) == path && filepath.Dir(path) != path
}

// Walk from the volume root, opening only one component relative to a
// pinned directory each time. The private root and every descendant must
// be private even if another user owns some ancestors (e.g. /Users).
func walk(path, root string, create bool) (*os.File, error) {
	volume := filepath.VolumeName(path) + string(filepath.Separator)
	d, err := volumeRoot(volume)
	if err != nil {
		return nil, err
	}
	at := volume
	private := false
	for _, part := range strings.Split(strings.TrimPrefix(path, volume), string(filepath.Separator)) {
		if !component(part) {
			d.Close()
			return nil, unsafeDir
		}
		at = filepath.Join(at, part)
		private = private || at == root
		next, err := childDir(d, part, create && private, private)
		d.Close()
		if err != nil {
			return nil, err
		}
		d = next
	}
	if root != "" && !private {
		d.Close()
		return nil, unsafeDir
	}
	return d, nil
}

type access int

const (
	readOnly access = iota
	lockFile
	newFile
	appendFile
)

func acquire(d *os.File, name string, wait bool) (*os.File, error) {
	file, err := open(d, name, lockFile, false)
	if err != nil {
		return nil, err
	}
	until := time.Now().Add(time.Second)
	for {
		err = tryLock(file)
		if err == nil {
			return file, nil
		}
		if err != busy || !wait || time.Now().After(until) {
			file.Close()
			return nil, err
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// A stamp includes native file identity, size, last write and change time.
// Appends preserve identity (the GUI tracks it across a resume), while
// replacement and publication always allocate a fresh identity.
type stamp struct {
	id   string
	size int64
}

func current(d *os.File, name string) (stamp, error) {
	f, err := open(d, name, readOnly, false)
	if errors.Is(err, os.ErrNotExist) {
		return stamp{}, nil
	}
	if err != nil {
		return stamp{}, err
	}
	defer f.Close()
	return version(f, false)
}

func (r request) read(d *os.File, name string, public bool, out io.Writer) error {
	f, err := open(d, name, readOnly, public)
	if err != nil {
		return err
	}
	defer f.Close()
	before, err := version(f, public)
	if err != nil {
		return err
	}
	if r.op == "check" {
		return nil
	}
	from, n := int64(0), before.size
	if r.op == "version" {
		n = 0
	}
	if n > r.limit {
		switch r.mode {
		case "cut":
			n = r.limit
		case "tail":
			from, n = n-r.limit, r.limit
		default:
			return tooLarge
		}
	}
	if _, err = fmt.Fprintf(out, "%s %d %d\n", before.id, from, n); err != nil {
		return err
	}
	if n > 0 {
		if _, err = io.CopyN(out, io.NewSectionReader(f, from, n), n); err != nil {
			return err
		}
	}
	after, err := version(f, public)
	if err != nil || before != after {
		return stale
	}
	if !public {
		linked, err := current(d, name)
		if err != nil || linked != before {
			return stale
		}
	}
	return nil
}

// The length is sent separately. EOF from a dying writer must not publish
// a truncated record as a successful commit.
func (r request) commit(d *os.File, name string, in io.Reader, out io.Writer) error {
	old, err := current(d, name)
	if err != nil {
		return err
	}
	exists := old.id != ""
	if r.expected != "any" && r.expected != old.id && !(r.expected == "initial" && old.size == 0) {
		return stale
	}
	if (r.op == "append" || r.op == "replace") && !exists {
		return stale
	}
	if r.op == "create" && exists {
		return os.ErrExist
	}
	if r.op == "append" {
		return r.append(d, name, old, in, out)
	}
	tmp := ".sepia-" + rand.Text() + ".tmp"
	f, err := open(d, tmp, newFile, false)
	if err != nil {
		return err
	}
	published := false
	defer func() {
		if !published {
			discard(d, tmp, f)
		}
		f.Close()
	}()
	if _, err := io.CopyN(f, in, r.length); err != nil {
		return err
	}
	if err := f.Sync(); err != nil {
		return err
	}
	made, err := f.Stat()
	if err != nil {
		return err
	}
	linked, err := current(d, name)
	if err != nil || linked != old {
		return stale
	}
	if err = publish(d, tmp, f, name, exists); err != nil {
		return err
	}
	published = true
	if err = f.Close(); err != nil {
		return err
	}
	return r.acknowledge(name, made, out)
}

func (r request) acknowledge(name string, made os.FileInfo, out io.Writer) error {
	// The original directory may have moved during publication. Acknowledge
	// only the exact file reachable through the caller's original path.
	again, err := walk(filepath.Dir(r.path), r.root, false)
	if err != nil {
		return stale
	}
	defer again.Close()
	saved, err := open(again, name, readOnly, false)
	if err != nil {
		return stale
	}
	defer saved.Close()
	info, err := saved.Stat()
	if err != nil || !os.SameFile(info, made) || info.Size() != made.Size() {
		return stale
	}
	now, err := version(saved, false)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintln(out, now.id)
	return err
}

// Append one complete record to the same checked descriptor. Wait for
// all input before the first write, including the optional missing newline.
func (r request) append(d *os.File, name string, old stamp, in io.Reader, out io.Writer) error {
	if old.size > r.limit-r.length {
		return tooLarge
	}
	record := make([]byte, r.length+1)
	if _, err := io.ReadFull(in, record[1:]); err != nil {
		return err
	}
	f, err := open(d, name, appendFile, false)
	if err != nil {
		return err
	}
	defer f.Close()
	before, err := version(f, false)
	if err != nil || before != old {
		return stale
	}
	var last [1]byte
	if old.size > 0 {
		if _, err := f.ReadAt(last[:], old.size-1); err != nil {
			return err
		}
	}
	if old.size > 0 && last[0] != '\n' {
		if old.size+r.length == r.limit {
			return tooLarge
		}
		record[0] = '\n'
	} else {
		record = record[1:]
	}
	if _, err := f.Write(record); err != nil {
		return err
	}
	if err := f.Sync(); err != nil {
		return err
	}
	made, err := f.Stat()
	if err != nil || made.Size() != old.size+int64(len(record)) {
		return stale
	}
	if err = f.Close(); err != nil {
		return err
	}
	return r.acknowledge(name, made, out)
}
