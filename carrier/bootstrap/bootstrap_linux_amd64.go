//go:build linux && amd64

// Package bootstrap starts only an authenticated, read-only host runtime. It is
// distinct from the worker sandbox: the host retains storage and provider authority.
package bootstrap

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"path/filepath"
	"runtime"
	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"strings"
	"syscall"
	"time"
)

var ErrBootstrap = errors.New("SEPIA_BOOTSTRAP_REFUSED")

// The strict packager rejects loaders with any other compiled-in search root.
// Broad roots precede their mountpoints; the union preserves the multiarch directory.
var hostLibraryRoots = [...]string{"/lib", "/usr/lib", "/lib64", "/lib/x86_64-linux-gnu", "/usr/lib/x86_64-linux-gnu"}

// HostPathVisible accepts canonical authority paths that survive our overmounts.
func HostPathVisible(name string) bool {
	if !filepath.IsAbs(name) || filepath.Clean(name) != name || strings.ContainsAny(name, "\x00\r\n") {
		return false
	}
	roots := append([]string{"/mnt", "/proc", "/etc/ld.so.cache", "/etc/ld.so.preload"}, hostLibraryRoots[:]...)
	for _, root := range roots {
		if name == root || strings.HasPrefix(name, root+"/") {
			return false
		}
	}
	return true
}

// Packet is supplied by the carrier from embedded build receipts and private
// deployment settings. No worker, HTTP request or environment supplies artifacts.
type Packet struct {
	Runtime                 capsule.Description
	InitSHA256              string
	InitSize                int64
	Data, Project, Language string
	Args                    []string
	Configuration           json.RawMessage
}

func Decode(r io.Reader) (Packet, error) {
	var p Packet
	body, err := io.ReadAll(io.LimitReader(r, 2<<20+1))
	if err != nil || len(body) > 2<<20 {
		return p, ErrBootstrap
	}
	d := json.NewDecoder(bytes.NewReader(body))
	d.DisallowUnknownFields()
	if d.Decode(&p) != nil || d.Decode(new(any)) != io.EOF || (len(p.Configuration) == 0 || bytes.Equal(p.Configuration, []byte("null"))) || len(p.Args) > 8 || p.InitSize < 1 || len(p.InitSHA256) != 64 {
		return p, ErrBootstrap
	}
	return p, nil
}

// Start keeps the parent lifetime separate from the bounded input packet. The
// executable and archive already carry kernel seals before the namespace starts.
// After a successful process start, ownership of archive transfers to the child;
// callers must not reuse it. Failed starts leave caller ownership unchanged.
func Start(ctx context.Context, image *immutable.Executable, archive *capsule.Archive, p Packet, stdin, stdout, stderr *os.File) error {
	if ctx == nil || image == nil || archive == nil {
		return ErrBootstrap
	}
	identity, err := archive.Description()
	if err != nil {
		return err
	}
	p.Runtime = identity
	raw, err := json.Marshal(p)
	if err != nil || len(raw) > 2<<20 {
		return ErrBootstrap
	}
	input, write, err := os.Pipe()
	if err != nil {
		return err
	}
	defer input.Close()
	defer write.Close()
	life, owner, err := os.Pipe()
	if err != nil {
		return err
	}
	defer life.Close()
	defer owner.Close()
	fd, err := archive.Descriptor()
	if err != nil {
		return err
	}
	defer fd.Close()
	cmd := &exec.Cmd{Args: []string{"sepia-public-bootstrap"}, Env: []string{}, Dir: "/", Stdin: stdin, Stdout: stdout, Stderr: stderr, ExtraFiles: []*os.File{fd, input, life}}
	cmd.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS | syscall.CLONE_NEWPID, UidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}}, GidMappingsEnableSetgroups: false}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err = image.Start(cmd); err != nil {
		return err
	}
	// exec has duplicated the sealed descriptor into the private child.
	fd.Close()
	archive.Close()
	sent := make(chan error, 1)
	go func() { _, e := write.Write(raw); write.Close(); sent <- e }()
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err = <-done:
	case <-ctx.Done():
		owner.Close()
		select {
		case err = <-done:
		case <-time.After(35 * time.Second):
			cmd.Process.Kill()
			err = <-done
		}
		return errors.Join(ctx.Err(), err)
	}
	write.Close()
	return errors.Join(err, <-sent)
}

// FailureExit accepts only the fixed admission statuses emitted by authenticated
// host code. Unknown failures and cancellation retain the bootstrap refusal.
func FailureExit(err error) int {
	var exit *exec.ExitError
	if errors.As(err, &exit) && exit.ExitCode() >= 79 && exit.ExitCode() <= 82 {
		return exit.ExitCode()
	}
	return 0
}

// resultStatus says whether code is one of the internal statuses the authenticated host ends a
// headless print session with (hostExit of supervisor/headless-result.ts): 83 a model error, 84 a
// call blocked for want of an approval, 85 an incomplete or unknown stream. No other program here
// ends with them; a plain 1–3 (Node failing to load, a Go panic) is no such status.
func resultStatus(code int) bool { return code >= 83 && code <= 85 }

// HeadlessExit accepts only those internal result statuses, and returns them unchanged: the
// strict carrier maps them back to 1–3. Every other failure keeps the bootstrap refusal.
func HeadlessExit(err error) int {
	var exit *exec.ExitError
	if errors.As(err, &exit) && resultStatus(exit.ExitCode()) {
		return exit.ExitCode()
	}
	return 0
}

// HostStatus is the status Init ends with once its host has ended with err: an admission or a
// headless result status passes, unless the start was cancelled; any other end is the refusal.
func HostStatus(err error, cancelled bool) int {
	if !cancelled {
		if code := FailureExit(err); code != 0 {
			return code
		}
		if code := HeadlessExit(err); code != 0 {
			return code
		}
	}
	if err != nil || cancelled {
		return 78
	}
	return 0
}

// ReportsStage says whether Init names the stage it failed at for code: every failure but the
// statuses its host ends with on purpose.
func ReportsStage(code int) bool {
	return code != 0 && (code < 79 || code > 82) && !resultStatus(code)
}

// hostRuntimeBudget includes both extracted pages and the authenticated backing
// archive kept for session controllers. Two pages per entry bound file rounding
// and directory overhead; the limit is capacity, not preallocated memory.
func hostRuntimeBudget(d capsule.Description) (int64, error) {
	const limit int64 = 1536 << 20
	if d.Size <= 0 || d.Size > limit || d.DataBytes < 0 || d.DataBytes > limit || d.Limits.Entries <= 0 || d.Limits.Entries > 65536 || d.Size+d.DataBytes+int64(d.Limits.Entries)*8192 > limit {
		return 0, ErrBootstrap
	}
	return limit, nil
}

// Init is the static helper entry. It cannot run as an ordinary host process.
// A direct invocation without a sealed archive and private packet/life pipes fails.
func Init() (code int) {
	stage := "INPUT"
	defer func() {
		if ReportsStage(code) {
			os.Stderr.WriteString("SEPIA_BOOTSTRAP_" + stage + "\n")
		}
	}()
	runtime.LockOSThread()
	if os.Getpid() != 1 || len(os.Args) != 1 {
		return 78
	}
	input := os.NewFile(3, "runtime")
	defer input.Close()
	packetInput := os.NewFile(4, "packet")
	defer packetInput.Close()
	ownerInput := os.NewFile(5, "owner")
	defer ownerInput.Close()
	for _, f := range []*os.File{packetInput, ownerInput} {
		info, e := f.Stat()
		if e != nil || info.Mode()&os.ModeNamedPipe == 0 {
			return 78
		}
	}
	for n := 3; n <= 6; n++ {
		syscall.CloseOnExec(n)
	}
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer cancel()
	go func() { var b [1]byte; ownerInput.Read(b[:]); cancel() }()
	// Parent death or a truncated packet must end even before Node is launched.
	go func() { <-ctx.Done(); time.Sleep(30 * time.Second); os.Exit(78) }()
	timer := time.AfterFunc(5*time.Second, func() { os.Exit(78) })
	p, err := Decode(packetInput)
	timer.Stop()
	if err != nil {
		return 78
	}
	stage = "ARCHIVE"
	archive, err := capsule.ReadSealed(input, p.Runtime.Digest, p.Runtime.Size, p.Runtime.Limits)
	if err != nil {
		return 78
	}
	defer archive.Close()
	description, err := archive.Description()
	if err != nil {
		return 78
	}
	mountBytes, err := hostRuntimeBudget(description)
	if err != nil {
		return 78
	}
	stage = "MOUNT"
	if ctx.Err() != nil || syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, "") != nil {
		return 78
	}
	if syscall.Mount("proc", "/proc", "proc", syscall.MS_NOSUID|syscall.MS_NODEV|syscall.MS_NOEXEC, "") != nil {
		return 78
	}
	target, e := os.Lstat("/mnt")
	if e != nil || !target.IsDir() {
		return 78
	}
	// tmpfs also accounts hard links against nr_inodes. Each archived member
	// contributes at most two union entries (broad root and multiarch root).
	if syscall.Mount("sepia-host-runtime", "/mnt", "tmpfs", syscall.MS_NOSUID|syscall.MS_NODEV, fmt.Sprintf("mode=0700,size=%d,nr_inodes=%d", mountBytes, 3*p.Runtime.Limits.Entries+32)) != nil {
		return 78
	}
	root, err := os.OpenRoot("/mnt")
	if err != nil {
		return 78
	}
	defer root.Close()
	stage = "EXPAND"
	if archive.Expand(root) != nil {
		return 78
	}
	// Keep one sealed backing on PID 1's fixed descriptor 3. Host controllers
	// reopen that descriptor in this private PID/proc namespace and revalidate
	// its kernel seals, digest and archive grammar. Workers enter another PID
	// namespace; no ordinary path or mutable backing copy is published.
	archive.Close()
	empty, err := root.OpenFile(".loader-empty", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0444)
	if err != nil {
		return 78
	}
	if empty.Close() != nil {
		return 78
	}
	stage = "LIBRARY_CLOSURE"
	if mergeLibraries(root) != nil {
		return 78
	}
	stage = "READ_ONLY"
	if root.Chmod(".", 0555) != nil || syscall.Mount("", "/mnt", "", syscall.MS_REMOUNT|syscall.MS_RDONLY|syscall.MS_NOSUID|syscall.MS_NODEV, "") != nil {
		return 78
	}
	var fs syscall.Statfs_t
	if syscall.Statfs("/mnt", &fs) != nil || fs.Flags&1 == 0 {
		return 78
	}
	// Cover the host loader/library directories in this private namespace too.
	// Provider subprocesses use Node's execPath and must resolve the same closure.
	stage = "LIBRARIES"
	for _, dir := range hostLibraryRoots {
		// Every search root is covered, including roots absent from the archive.
		// The same union handles /lib -> /usr/lib aliases without hiding a dependency.
		if syscall.Mount("/mnt/host-libraries", dir, "", syscall.MS_BIND, "") != nil || syscall.Mount("", dir, "", syscall.MS_BIND|syscall.MS_REMOUNT|syscall.MS_RDONLY|syscall.MS_NOSUID|syscall.MS_NODEV, "") != nil {
			return 78
		}
	}

	// ld.so must not read host preload directives or a cache pointing outside
	// the authenticated closure. These fixed root-owned system files are metadata
	// only; their contents are never inspected or logged.
	stage = "LOADER_POLICY"
	if info, e := os.Stat("/mnt/host-libraries/ld-linux-x86-64.so.2"); e != nil || !info.Mode().IsRegular() {
		return 78
	}
	for _, name := range []string{"/etc/ld.so.cache", "/etc/ld.so.preload"} {
		info, e := os.Lstat(name)
		if os.IsNotExist(e) {
			continue
		}
		if e != nil || !info.Mode().IsRegular() {
			return 78
		}
		if syscall.Mount("/mnt/.loader-empty", name, "", syscall.MS_BIND, "") != nil {
			return 78
		}
	}
	stage = "HOST_PIPE"
	reader, writer, err := os.Pipe()
	if err != nil {
		return 78
	}
	defer reader.Close()
	defer writer.Close()
	// The interpreter and its library directories were covered above. Execute
	// Node itself so /proc/self/exe and process.execPath remain the Node image,
	// including provider subprocesses; invoking ld-linux directly breaks that ABI.
	cmd := exec.Command("/mnt/opt/sepia/node", "/mnt/opt/sepia/pkg/supervisor/public-start.ts")
	cmd.Dir = "/"
	cmd.Env = []string{"HOME=" + p.Data, "PI_CODING_AGENT_DIR=" + p.Data + "/agent", "LANG=C.UTF-8", "PATH=/mnt/opt/sepia/bin:/usr/bin:/bin", "SEPIA_LANGUAGE=" + p.Language}
	cmd.ExtraFiles = []*os.File{reader}
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL}
	stage = "HOST_START"
	if ctx.Err() != nil || cmd.Start() != nil {
		return 78
	}
	stage = "HOST_WAIT"
	raw, _ := json.Marshal(p)
	go func() { writer.Write(raw); writer.Close() }()
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err = <-done:
	case <-ctx.Done():
		cmd.Process.Signal(syscall.SIGTERM)
		err = <-done
	}
	return HostStatus(err, ctx.Err() != nil)
}

// mergeLibraries constructs only hard links to authenticated runtime files in
// this private tmpfs. No host library bytes are read. Conflicting relative names
// refuse the deployment; identical copies are safe across host directory aliases.
func mergeLibraries(root *os.Root) error {
	if err := root.Mkdir("host-libraries", 0700); err != nil {
		return err
	}
	if err := root.Mkdir("host-libraries/x86_64-linux-gnu", 0700); err != nil {
		return err
	}
	for _, source := range hostLibraryRoots {
		name := source[1:]
		sub, err := root.OpenRoot(name)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return err
		}
		err = fs.WalkDir(sub.FS(), ".", func(relative string, entry fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if relative == "." {
				return nil
			}
			into := path.Join("host-libraries", relative)
			if entry.IsDir() {
				e := root.Mkdir(into, 0700)
				if os.IsExist(e) {
					info, e := root.Stat(into)
					if e == nil && info.IsDir() {
						return nil
					}
					return ErrBootstrap
				}
				return e
			}
			info, e := entry.Info()
			if e != nil || !info.Mode().IsRegular() {
				return ErrBootstrap
			}
			from := path.Join(name, relative)
			if e = root.Link(from, into); e == nil {
				return nil
			} else if !os.IsExist(e) {
				return e
			}
			a, e := libraryDigest(root, from)
			if e != nil {
				return e
			}
			b, e := libraryDigest(root, into)
			if e != nil || a != b {
				return ErrBootstrap
			}
			return nil
		})
		sub.Close()
		if err != nil {
			return err
		}
	}
	return nil
}
func libraryDigest(root *os.Root, name string) ([32]byte, error) {
	var sum [32]byte
	f, err := root.Open(name)
	if err != nil {
		return sum, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() < 0 || info.Size() > 1<<30 {
		return sum, ErrBootstrap
	}
	hash := sha256.New()
	if n, e := io.Copy(hash, io.NewSectionReader(f, 0, info.Size())); e != nil || n != info.Size() {
		return sum, ErrBootstrap
	}
	copy(sum[:], hash.Sum(nil))
	return sum, nil
}
