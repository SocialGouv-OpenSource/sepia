//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"sync"
	"syscall"
	"time"

	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/resource"
	"sepia/carrier/transcriptstore"
)

var ErrCleanup = errors.New("session cleanup not confirmed")

// WorkerSpec is supplied only by trusted control code. Init and Program must be
// immutable qualified executables. Program constructs the inner worker sandbox;
// this lifecycle boundary is NOT a mount, credential, network or syscall policy.
// Files are the exact descriptors delegated to that prepared program at fd 3+.
// No environment is inherited. Stdio are files, never blocking Go copy callbacks.
type WorkerSpec struct {
	Workspace             *WorkspaceRun
	WorkspaceIndex        int                     // assigned Files slot replaced by a private, bounded tmpfs
	Storage               *transcriptstore.Server // optional scoped persistence authority; closed before lease release
	Runtime               *capsule.Archive        // optional authenticated archive; requires sealed init
	RuntimeBytes          int64                   // private runtime tmpfs ceiling, not worker writable storage
	Resources             *resource.Group         // optional exclusive, one-shot worker budget
	InitImage             *immutable.Executable   // optional sealed bootstrap, mutually exclusive with Init
	Init, Program         string
	Args                  []string
	Files                 []*os.File
	Stdin, Stdout, Stderr *os.File
	Limit                 time.Duration
}

type Exit struct {
	Code    int
	Stopped bool
	Err     error
}

type Worker struct {
	workspace *WorkspaceRun
	started   bool
	storage   *transcriptstore.Server
	mu        sync.Mutex
	lease     *TranscriptLease
	resources *resource.Group
	marker    *os.File
	directory *os.File
	owner     *os.File
	pidfd     int
	done      chan struct{}
	exited    chan struct{}
	exitOnce  sync.Once
	result    Exit
	reaped    bool
	cleaned   bool
	syncState func(*os.Root) error
}

// StartWorker consumes the lease and Resources after creating its dirty marker.
// The caller must not reuse or close Resources after that ownership transfer.
// On a failed
// start, a non-nil Worker with an error retains ownership for RetryCleanup; no
// child was started and Done is already closed. Earlier allocation failures leave
// the idle lease and resource budget with their caller. A
// crash leaves that marker for explicit reconciliation; no automatic recovery or
// command replay is provided. A running lease cannot be closed by its caller.
// On nil Worker with an error, always Close both input objects idempotently and
// recreate them before retrying: rollback may already have consumed them. On a
// non-nil Worker with an error, only that Worker owns cleanup via RetryCleanup.
func StartWorker(ctx context.Context, lease *TranscriptLease, spec WorkerSpec) (*Worker, error) {
	return startWorker(ctx, lease, spec, (*os.File).Sync)
}

func startWorker(ctx context.Context, lease *TranscriptLease, spec WorkerSpec, syncFile func(*os.File) error) (*Worker, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if lease == nil || !validSpec(spec) {
		return nil, ErrUnsafe
	}
	runtimeArgs, runtimeFile, err := runtimeArguments(spec)
	if err != nil {
		return nil, err
	}
	if runtimeFile != nil {
		defer runtimeFile.Close()
	}
	var transfer *os.File
	if spec.Workspace != nil {
		if spec.Runtime == nil || spec.InitImage == nil || spec.Resources == nil || spec.WorkspaceIndex < 0 || spec.WorkspaceIndex >= len(spec.Files) {
			return nil, ErrUnsafe
		}
		transfer, err = spec.Workspace.transfer(lease, spec.Files[spec.WorkspaceIndex])
		if err != nil {
			return nil, err
		}
		runtimeArgs = append(runtimeArgs, workspaceWord, strconv.Itoa(spec.WorkspaceIndex), strconv.FormatInt(spec.Workspace.limits.Bytes, 10), strconv.Itoa(spec.Workspace.limits.Entries), strconv.Itoa(spec.Workspace.limits.Depth))
		if spec.Workspace.catalogRequested {
			runtimeArgs = append(runtimeArgs, workspaceCatalogWord)
		}
	}
	// Snapshot the controller's argument/file tables before handing them to init.
	spec.Args = append([]string{}, spec.Args...)
	spec.Files = append([]*os.File{}, spec.Files...)
	lease.mu.Lock()
	if lease.data == nil {
		lease.mu.Unlock()
		return nil, ErrClosed
	}
	if spec.Storage != nil && !spec.Storage.Owns(lease.data) {
		lease.mu.Unlock()
		return nil, ErrUnsafe
	}
	if lease.running {
		lease.mu.Unlock()
		return nil, ErrBusy
	}
	// Reserve every persistent descriptor before mutating session state. In
	// particular, directory fsync must not allocate another FD after the marker.
	read, write, err := os.Pipe()
	if err != nil {
		lease.mu.Unlock()
		return nil, err
	}
	directory, err := lease.control.Open(".")
	if err != nil {
		read.Close()
		write.Close()
		lease.mu.Unlock()
		return nil, err
	}
	marker, err := lease.control.OpenFile("active", os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		read.Close()
		write.Close()
		directory.Close()
		lease.mu.Unlock()
		if errors.Is(err, os.ErrExist) {
			return nil, errors.Join(ErrRecovery, err)
		}
		return nil, err
	}
	lease.running = true
	w := &Worker{workspace: spec.Workspace, storage: spec.Storage, lease: lease, resources: spec.Resources, marker: marker, directory: directory, owner: write, pidfd: -1, done: make(chan struct{}), exited: make(chan struct{}), syncState: func(*os.Root) error { return syncFile(directory) }}
	err = marker.Chmod(0600)
	if err == nil {
		body := []byte("1\n")
		if spec.Resources != nil {
			body, err = spec.Resources.Receipt()
		}
		if err == nil {
			_, err = marker.Write(body)
		}
	}
	if err == nil {
		err = syncFile(marker)
	}
	if err == nil {
		err = w.syncState(lease.control)
	}
	lease.mu.Unlock()
	failedStart := func(cause error) (*Worker, error) {
		w.markExited()
		read.Close()
		write.Close()
		w.mu.Lock()
		defer w.mu.Unlock()
		// No successfully started init exists. Roll back only our own marker,
		// under the flock. A failed rollback keeps a retryable ownership handle.
		w.reaped = true
		cleanup := w.cleanup()
		w.result = Exit{Code: -1, Err: cleanup}
		close(w.done)
		if cleanup != nil {
			return w, errors.Join(cause, cleanup)
		}
		return nil, cause
	}
	if err != nil {
		return failedStart(err)
	}
	args := []string{strconv.FormatInt(spec.Limit.Milliseconds(), 10), strconv.Itoa(len(spec.Files)), spec.Program}
	if runtimeFile != nil {
		args[2] = capsuleEntry
		args = append(args, runtimeArgs...)
	}
	args = append(args, spec.Args...)
	command := exec.Command(spec.Init, args...)
	command.Env = []string{}
	command.Dir = "/"
	command.Stdin = spec.Stdin
	command.Stdout = spec.Stdout
	command.Stderr = spec.Stderr
	command.ExtraFiles = []*os.File{read}
	if runtimeFile != nil {
		command.ExtraFiles = append(command.ExtraFiles, runtimeFile)
	}
	if transfer != nil {
		command.ExtraFiles = append(command.ExtraFiles, transfer)
	}
	command.ExtraFiles = append(command.ExtraFiles, spec.Files...)
	// The pidfd is acquired atomically with clone, never by a child-reported PID.
	// Pdeathsig cannot be used here: Go's parent-PID check crosses CLONE_NEWPID.
	command.SysProcAttr = &syscall.SysProcAttr{
		Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWPID | syscall.CLONE_NEWNS, PidFD: &w.pidfd,
		UidMappings:                []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}},
		GidMappings:                []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}},
		GidMappingsEnableSetgroups: false,
	}
	if err := ctx.Err(); err != nil {
		return failedStart(err)
	}
	starter := (*exec.Cmd).Start
	if spec.InitImage != nil {
		starter = spec.InitImage.Start
	}
	var startErr error
	if w.resources != nil {
		startErr = w.resources.Start(command, starter)
	} else {
		startErr = starter(command)
	}
	if err := startErr; err != nil {
		// os/exec reaps a child whose exec failed; no init program ran.
		return failedStart(err)
	}
	w.started = true
	read.Close()
	if w.pidfd < 0 { // Required capability absent: do not advertise a live handle.
		write.Close()
	}
	go func() {
		err := command.Wait()
		w.markExited()
		w.mu.Lock()
		if w.pidfd >= 0 {
			syscall.Close(w.pidfd)
			w.pidfd = -1
		}
		w.owner.Close()
		// ExitError is a verified reap too. A missing ProcessState is not.
		w.reaped = command.ProcessState != nil
		if w.reaped {
			w.result.Code = command.ProcessState.ExitCode()
			w.result.Err = w.cleanup()
		} else {
			w.result.Err = errors.Join(ErrCleanup, err)
		}
		close(w.done)
		w.mu.Unlock()
	}()
	go func() {
		select {
		case <-ctx.Done():
			w.Stop()
		case <-w.done:
		}
	}()
	return w, nil
}

func validSpec(s WorkerSpec) bool {
	if s.Runtime != nil && (s.InitImage == nil || s.Resources == nil || s.Program != "/libexec/bwrap") {
		return false
	}
	if s.Runtime == nil && (s.RuntimeBytes != 0 || s.Program == capsuleEntry) {
		return false
	}
	if (s.InitImage == nil && !filepath.IsAbs(s.Init)) || (s.InitImage != nil && s.Init != "") || !filepath.IsAbs(s.Program) || s.Limit < time.Millisecond || s.Limit > 24*time.Hour || len(s.Files) > 16 || len(s.Args) > 4096 {
		return false
	}
	size := len(s.Init) + len(s.Program)
	if size > 128<<10 {
		return false
	}
	for _, a := range s.Args {
		size += len(a)
		if size > 128<<10 {
			return false
		}
	}
	for _, f := range s.Files {
		if f == nil {
			return false
		}
	}
	return true
}

// Stop closes the dedicated liveness pipe and signals only the atomically
// acquired pidfd of this namespace init. The
// successful signal is not cleanup evidence: callers must still wait for reap.
func (w *Worker) Stop() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.reaped {
		return nil
	}
	w.result.Stopped = true
	w.owner.Close() // EOF also requests teardown if pidfd signalling fails.
	if w.pidfd < 0 {
		return ErrCleanup
	}
	_, _, e := syscall.RawSyscall6(424, uintptr(w.pidfd), uintptr(syscall.SIGKILL), 0, 0, 0, 0) // pidfd_send_signal, linux amd64
	if e != 0 && e != syscall.ESRCH {
		return e
	}
	return nil
}
func (w *Worker) Done() <-chan struct{} { return w.done }
func (w *Worker) Wait(ctx context.Context) (Exit, error) {
	select {
	case <-w.done:
		w.mu.Lock()
		defer w.mu.Unlock()
		return w.result, nil
	case <-ctx.Done():
		return Exit{}, errors.Join(ErrCleanup, ctx.Err())
	}
}

// RetryCleanup can only act after a verified reap. A failed unlink/sync retains
// the flock; an absent marker must still be followed by a directory sync.
func (w *Worker) RetryCleanup() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	err := w.cleanup()
	w.result.Err = err
	return err
}
func (w *Worker) cleanup() error {
	if w.cleaned {
		return nil
	}
	if !w.reaped {
		return ErrCleanup
	}
	// The resource boundary remains owned until init has been reaped. Any
	// uncertain cgroup removal retains the dirty marker and transcript flock.
	if err := w.resources.Close(); err != nil {
		return errors.Join(ErrCleanup, err)
	}
	// No persistence operation may outlive the session reservation. A poisoned
	// store retains the dirty marker even after its transport has been closed.
	if err := w.storage.Close(); err != nil {
		return errors.Join(ErrCleanup, err)
	}
	if err := w.workspace.checkpoint(w.started); err != nil {
		return errors.Join(ErrCleanup, err)
	}
	l := w.lease
	l.mu.Lock()
	info, err := l.control.Lstat("active")
	if err == nil {
		held, e := w.marker.Stat()
		if e != nil || !os.SameFile(info, held) {
			l.mu.Unlock()
			return errors.Join(ErrCleanup, e)
		}
		err = l.control.Remove("active")
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		l.mu.Unlock()
		return errors.Join(ErrCleanup, err)
	}
	if err := w.syncState(l.control); err != nil {
		l.mu.Unlock()
		return errors.Join(ErrCleanup, err)
	}
	w.marker.Close()
	w.directory.Close()
	l.running = false
	err = l.closeLocked()
	l.mu.Unlock()
	w.cleaned = true
	if err != nil {
		return errors.Join(ErrCleanup, err)
	}
	return nil
}

// Init is the immutable trusted namespace init, entered only by cmd/session-init.
// The lifetime pipe at fd3 is never delegated. EOF is authoritative even when the
// owner dies before startup. Every other inherited FD becomes close-on-exec.
func Init(args []string) int {
	if os.Getpid() != 1 || len(args) < 3 {
		return 126
	}
	milliseconds, err := strconv.ParseInt(args[0], 10, 64)
	if err != nil || milliseconds < 1 || milliseconds > 86_400_000 {
		return 126
	}
	count, err := strconv.Atoi(args[1])
	if err != nil || count < 0 || count > 16 || !filepath.IsAbs(args[2]) {
		return 126
	}
	_, _, errno := syscall.RawSyscall(436, 3, ^uintptr(0), 4) // close_range(3, UINT_MAX, CLOSE_RANGE_CLOEXEC)
	if errno != 0 {
		return 126
	}
	owner := os.NewFile(3, "lifetime")
	info, err := owner.Stat()
	if err != nil || info.Mode()&os.ModeNamedPipe == 0 {
		return 126
	}
	timer := time.AfterFunc(time.Duration(milliseconds)*time.Millisecond, func() { os.Exit(124) })
	defer timer.Stop()
	go func() { var b [1]byte; _, _ = owner.Read(b[:]); os.Exit(125) }()
	// Init is root only in its newly owned user namespace, so exec retains the
	// capability to mount its own proc. The inner launcher drops worker caps.
	// The launcher must see proc for this PID namespace, never the caller's.
	if syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, "") != nil {
		return 126
	}
	if syscall.Mount("proc", "/proc", "proc", syscall.MS_NOSUID|syscall.MS_NODEV|syscall.MS_NOEXEC, "") != nil {
		return 126
	}
	program, words, first := args[2], args[3:], 4
	if program == capsuleEntry {
		var err error
		program, words, err = prepareRuntime(words)
		if err != nil {
			return 126
		}
		first = 5
	}
	var workspace *os.File
	workspaceIndex := -1
	if len(words) > 0 && words[0] == workspaceWord {
		words, workspace, workspaceIndex, err = prepareWorkspace(words, first, count)
		if err != nil {
			return 126
		}
		defer workspace.Close()
		first++
	}
	command := exec.Command(program, words...)
	command.Env = []string{}
	command.Dir = "/"
	command.Stdin = os.Stdin
	command.Stdout = os.Stdout
	command.Stderr = os.Stderr
	for i := 0; i < count; i++ {
		if i == workspaceIndex {
			command.ExtraFiles = append(command.ExtraFiles, workspace)
		} else {
			command.ExtraFiles = append(command.ExtraFiles, os.NewFile(uintptr(first+i), fmt.Sprintf("assigned-%d", i)))
		}
	}
	if err := command.Run(); err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			if c := exit.ExitCode(); c >= 0 {
				return c
			}
			return 128 + int(exit.Sys().(syscall.WaitStatus).Signal())
		}
		return 126
	}
	return 0
}

// Exited reports the init reap/start failure before potentially slow cleanup.
// Done still certifies that cleanup has settled; it is deliberately separate.
func (w *Worker) Exited() <-chan struct{} { return w.exited }
func (w *Worker) markExited() {
	w.exitOnce.Do(func() {
		w.workspace.stopCatalog()
		if w.exited != nil {
			close(w.exited)
		}
	})
}
