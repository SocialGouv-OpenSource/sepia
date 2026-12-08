//go:build linux && amd64

package sessiond

import (
	"bufio"
	"context"
	"crypto/sha256"

	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sepia/carrier/immutable"
	"syscall"
	"testing"
	"time"
)

func initBinary(t *testing.T) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "init")
	c := exec.Command("go", "build", "-o", p, "../cmd/session-init")
	if out, err := c.CombinedOutput(); err != nil {
		t.Fatalf("build: %v %s", err, out)
	}
	return p
}
func workerSpec(t *testing.T, body string) WorkerSpec {
	t.Helper()
	return WorkerSpec{Init: initBinary(t), Program: "/bin/sh", Args: []string{"-c", body}, Limit: 5 * time.Second}
}
func owned(t *testing.T) (string, *TranscriptLease) {
	t.Helper()
	p := vault(t)
	l, e := OpenTranscript(p, sessionA)
	must(t, e)
	t.Cleanup(func() { l.Close() })
	return p, l
}
func waitWorker(t *testing.T, w *Worker) Exit {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	x, e := w.Wait(ctx)
	must(t, e)
	return x
}
func TestWorkerReapReleasesTheTranscript(t *testing.T) {
	root, l := owned(t)
	w, e := StartWorker(context.Background(), l, workerSpec(t, "exit 17"))
	must(t, e)
	x := waitWorker(t, w)
	if x.Code != 17 || x.Err != nil {
		t.Fatalf("exit: %+v", x)
	}
	next, e := OpenTranscript(root, sessionA)
	must(t, e)
	must(t, next.Close())
}
func TestWorkerLeaseCannotCloseWhileRunning(t *testing.T) {
	root, l := owned(t)
	w, e := StartWorker(context.Background(), l, workerSpec(t, "sleep 120"))
	must(t, e)
	defer w.Stop()
	if e := l.Close(); !errors.Is(e, ErrBusy) {
		t.Fatalf("close live lease: %v", e)
	}
	if other, e := OpenTranscript(root, sessionA); other != nil || !errors.Is(e, ErrBusy) {
		t.Fatalf("overlap: %v", e)
	}
	must(t, w.Stop())
	x := waitWorker(t, w)
	if !x.Stopped {
		t.Fatal("stop not recorded")
	}
	next, e := OpenTranscript(root, sessionA)
	must(t, e)
	next.Close()
}
func TestWorkerDeadlineDoesNotDependOnItsProgram(t *testing.T) {
	_, l := owned(t)
	spec := workerSpec(t, "trap '' TERM; while :; do :; done")
	spec.Limit = 150 * time.Millisecond
	started := time.Now()
	w, e := StartWorker(context.Background(), l, spec)
	must(t, e)
	x := waitWorker(t, w)
	if x.Code != 124 || time.Since(started) > 3*time.Second {
		t.Fatalf("deadline: %+v %v", x, time.Since(started))
	}
}
func TestWorkerLeavesNoDetachedDescendantAfterPrincipalExit(t *testing.T) {
	_, l := owned(t)
	read, write, e := os.Pipe()
	must(t, e)
	defer read.Close()
	defer write.Close()
	spec := workerSpec(t, "setsid /bin/sh -c 'echo child; exec sleep 120' & sleep .1; exit 0")
	spec.Stdout = write
	w, e := StartWorker(context.Background(), l, spec)
	must(t, e)
	write.Close()
	waitWorker(t, w)
	must(t, read.SetReadDeadline(time.Now().Add(time.Second)))
	buf := make([]byte, 128)
	n, e := read.Read(buf)
	if e != nil || string(buf[:n]) != "child\n" {
		t.Fatalf("no positive descendant control: %q %v", buf[:n], e)
	}
	n, e = read.Read(buf)
	if n != 0 || e == nil {
		t.Fatalf("descendant pipe still live: %d %v", n, e)
	}
	if e, ok := e.(interface{ Timeout() bool }); ok && e.Timeout() {
		t.Fatal("descendant survived namespace reap")
	}
}
func TestWorkerRejectsDirtySessionWithoutRepair(t *testing.T) {
	root, l := owned(t)
	l.Close()
	active := filepath.Join(root, sessionA, "control", "active")
	must(t, os.WriteFile(active, []byte("1\n"), 0600))
	if next, e := OpenTranscript(root, sessionA); next != nil || !errors.Is(e, ErrRecovery) {
		t.Fatalf("dirty session reopened: %v", e)
	}
	bytes, e := os.ReadFile(active)
	must(t, e)
	if string(bytes) != "1\n" {
		t.Fatal("dirty evidence changed")
	}
}
func TestWorkerFailureBeforeExecCanReleaseOwnership(t *testing.T) {
	root, l := owned(t)
	spec := workerSpec(t, "exit 0")
	spec.Init = filepath.Join(t.TempDir(), "missing")
	if w, e := StartWorker(context.Background(), l, spec); w != nil || e == nil {
		t.Fatal("missing init accepted")
	}
	// Failed starts consume the lease only once a durable marker has been attempted.
	l.Close()
	next, e := OpenTranscript(root, sessionA)
	must(t, e)
	next.Close()
}

func TestWorkerWaitTimeoutNeverReleasesOwnership(t *testing.T) {
	root, l := owned(t)
	w, e := StartWorker(context.Background(), l, workerSpec(t, "sleep 120"))
	must(t, e)
	defer w.Stop()
	ctx, cancel := context.WithTimeout(context.Background(), time.Millisecond)
	defer cancel()
	if _, e := w.Wait(ctx); !errors.Is(e, ErrCleanup) {
		t.Fatalf("wait: %v", e)
	}
	if e := l.Close(); !errors.Is(e, ErrBusy) {
		t.Fatal("released before reap")
	}
	if _, e := os.Stat(filepath.Join(root, sessionA, "control", "active")); e != nil {
		t.Fatal("marker lost before reap")
	}
	must(t, w.Stop())
	waitWorker(t, w)
}
func TestWorkerPostReapSyncFailureRetainsOwnership(t *testing.T) {
	root, l := owned(t)
	w, e := StartWorker(context.Background(), l, workerSpec(t, "sleep 120"))
	must(t, e)
	defer w.Stop()
	w.mu.Lock()
	w.syncState = func(*os.Root) error { return syscall.EIO }
	w.mu.Unlock()
	must(t, w.Stop())
	x := waitWorker(t, w)
	if !errors.Is(x.Err, ErrCleanup) {
		t.Fatalf("cleanup error lost: %+v", x)
	}
	if _, e := os.Stat(filepath.Join(root, sessionA, "control", "active")); !os.IsNotExist(e) {
		t.Fatalf("must exercise post-unlink failure: %v", e)
	}
	if e := l.Close(); !errors.Is(e, ErrBusy) {
		t.Fatal("failed sync released ownership")
	}
	if other, e := OpenTranscript(root, sessionA); other != nil || !errors.Is(e, ErrBusy) {
		t.Fatal("failed sync allowed overlap")
	}
	calls := 0
	w.mu.Lock()
	w.syncState = func(root *os.Root) error { calls++; return syncDirectory(root) }
	w.mu.Unlock()
	must(t, w.RetryCleanup())
	if calls != 1 {
		t.Fatal("absent marker skipped directory sync")
	}
	next, e := OpenTranscript(root, sessionA)
	must(t, e)
	next.Close()
}
func TestWorkerDropsUndeclaredInheritedDescriptor(t *testing.T) {
	_, l := owned(t)
	file, e := os.CreateTemp(t.TempDir(), "private")
	must(t, e)
	defer file.Close()
	fd, _, errno := syscall.Syscall(syscall.SYS_FCNTL, file.Fd(), syscall.F_DUPFD, 100)
	if errno != 0 {
		t.Fatal(errno)
	}
	defer syscall.Close(int(fd))
	if _, _, errno := syscall.Syscall(syscall.SYS_FCNTL, fd, syscall.F_GETFD, 0); errno != 0 {
		t.Fatal("positive fd control missing")
	}
	spec := workerSpec(t, fmt.Sprintf("if test -e /proc/self/fd/%d; then exit 23; fi; exit 0", fd))
	w, e := StartWorker(context.Background(), l, spec)
	must(t, e)
	x := waitWorker(t, w)
	if x.Code != 0 {
		t.Fatalf("inherited private fd exposed: %+v", x)
	}
}
func TestWorkerOwnerDeathStopsDescendantsAndLeavesRecoveryMarker(t *testing.T) {
	if root := os.Getenv("SEPIA_LIFECYCLE_OWNER"); root != "" {
		l, e := OpenTranscript(root, sessionA)
		must(t, e)
		spec := WorkerSpec{Init: os.Getenv("SEPIA_LIFECYCLE_INIT"), Program: "/bin/sh", Args: []string{"-c", "setsid /bin/sh -c 'echo descendant-ready; exec sleep 120' & wait"}, Stdout: os.Stdout, Stderr: os.Stderr, Limit: 30 * time.Second}
		_, e = StartWorker(context.Background(), l, spec)
		must(t, e)
		select {}
	}
	root := vault(t)
	binary, e := os.Executable()
	must(t, e)
	init := initBinary(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	owner := exec.CommandContext(ctx, binary, "-test.run=^TestWorkerOwnerDeathStopsDescendantsAndLeavesRecoveryMarker$")
	owner.Env = append(os.Environ(), "SEPIA_LIFECYCLE_OWNER="+root, "SEPIA_LIFECYCLE_INIT="+init)
	output, e := owner.StdoutPipe()
	must(t, e)
	must(t, owner.Start())
	defer func() { owner.Process.Kill(); owner.Wait() }()
	reader := bufio.NewReader(output)
	line, e := reader.ReadString('\n')
	must(t, e)
	if line != "descendant-ready\n" {
		t.Fatalf("no ready control: %q", line)
	}
	// This independently owned process must survive cancellation of the session.
	unrelated := exec.CommandContext(ctx, "/bin/cat")
	input, e := unrelated.StdinPipe()
	must(t, e)
	reply, e := unrelated.StdoutPipe()
	must(t, e)
	must(t, unrelated.Start())
	defer func() { input.Close(); unrelated.Process.Kill(); unrelated.Wait() }()
	must(t, owner.Process.Kill())
	// Read EOF before Wait (which would itself close StdoutPipe and mask survival).
	ended := make(chan error, 1)
	go func() { _, e := reader.ReadByte(); ended <- e }()
	select {
	case e := <-ended:
		if e != io.EOF {
			t.Fatalf("owner output: %v", e)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("descendant retained pipe after controller death")
	}
	owner.Wait()
	if next, e := OpenTranscript(root, sessionA); next != nil || !errors.Is(e, ErrRecovery) {
		t.Fatalf("crashed owner reopened: %v", e)
	}
	_, e = input.Write([]byte("unrelated-alive\n"))
	must(t, e)
	line, e = bufio.NewReader(reply).ReadString('\n')
	must(t, e)
	if line != "unrelated-alive\n" {
		t.Fatal("unrelated process affected")
	}
}

func TestWorkerPreSpawnDescriptorExhaustion(t *testing.T) {
	if os.Getenv("SEPIA_REVIEW_PIPE_PROBE") == "" {
		binary, err := os.Executable()
		must(t, err)
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		for _, margin := range []string{"2", "3", "4"} {
			child := exec.CommandContext(ctx, binary, "-test.run=^TestWorkerPreSpawnDescriptorExhaustion$", "-test.v")
			child.Env = []string{"SEPIA_REVIEW_PIPE_PROBE=" + margin, "GOMAXPROCS=2"}
			out, err := child.CombinedOutput()
			t.Logf("%s", out)
			must(t, err)
		}
		return
	}

	root := vault(t)
	lease, err := OpenTranscript(root, sessionA)
	must(t, err)
	t.Cleanup(func() { _ = lease.Close() })
	var before syscall.Rlimit
	must(t, syscall.Getrlimit(syscall.RLIMIT_NOFILE, &before))
	limited := before
	if limited.Cur > 64 {
		limited.Cur = 64
	}
	must(t, syscall.Setrlimit(syscall.RLIMIT_NOFILE, &limited))
	defer syscall.Setrlimit(syscall.RLIMIT_NOFILE, &before)
	var fillers []*os.File
	defer func() {
		for _, file := range fillers {
			_ = file.Close()
		}
	}()
	for i := uint64(0); i <= limited.Cur; i++ {
		file, err := os.Open("/dev/null")
		if errors.Is(err, syscall.EMFILE) {
			break
		}
		must(t, err)
		fillers = append(fillers, file)
	}
	margin := int(os.Getenv("SEPIA_REVIEW_PIPE_PROBE")[0] - '0')
	if len(fillers) < margin {
		t.Fatal("fixture could not reserve two file descriptors")
	}
	for i := 0; i < margin; i++ {
		last := len(fillers) - 1
		must(t, fillers[last].Close())
		fillers = fillers[:last]
	}
	worker, startErr := StartWorker(context.Background(), lease, WorkerSpec{
		Init: "/missing-review-fixture", Program: "/bin/true", Limit: time.Second,
	})
	must(t, syscall.Setrlimit(syscall.RLIMIT_NOFILE, &before))
	t.Logf("bounded pre-spawn resource failure: %v", startErr)
	if worker != nil || !errors.Is(startErr, syscall.EMFILE) {
		t.Fatal("fixture did not exercise the pre-spawn descriptor error")
	}
	must(t, lease.Close())
	_, markerErr := os.Lstat(filepath.Join(root, sessionA, "control", "active"))
	next, reopenErr := OpenTranscript(root, sessionA)
	if next != nil {
		must(t, next.Close())
	}
	if !errors.Is(markerErr, os.ErrNotExist) || reopenErr != nil {
		t.Fatalf("no worker started, but reopening returned %v and marker stat returned %v", reopenErr, markerErr)
	}
}

func TestWorkerReservationSyncFailureNeverStartsProgram(t *testing.T) {
	for _, failedSync := range []int{1, 2} {
		t.Run(fmt.Sprint(failedSync), func(t *testing.T) {
			root, l := owned(t)
			canary := filepath.Join(t.TempDir(), "started")
			spec := workerSpec(t, "echo started > "+canary)
			calls := 0
			w, err := startWorker(context.Background(), l, spec, func(f *os.File) error {
				calls++
				if calls == failedSync {
					return syscall.EIO
				}
				return f.Sync()
			})
			if w != nil || !errors.Is(err, syscall.EIO) {
				t.Fatalf("reservation: %v %v", w, err)
			}
			if _, e := os.Stat(canary); !os.IsNotExist(e) {
				t.Fatalf("program started: %v", e)
			}
			next, e := OpenTranscript(root, sessionA)
			must(t, e)
			next.Close()
			if _, e := l.Data(); !errors.Is(e, ErrClosed) {
				t.Fatal("failed reservation did not consume lease")
			}
		})
	}
}
func TestWorkerFailedReservationRetainsRetryableOwnership(t *testing.T) {
	root, l := owned(t)
	// No executable is needed: the injected durability failure precedes spawn.
	spec := WorkerSpec{Init: "/missing-init", Program: "/bin/true", Limit: time.Second}
	w, err := startWorker(context.Background(), l, spec, func(*os.File) error { return syscall.EIO })
	if w == nil || !errors.Is(err, ErrCleanup) || !errors.Is(err, syscall.EIO) {
		t.Fatalf("lost retry handle: %v", err)
	}
	if x := waitWorker(t, w); !errors.Is(x.Err, ErrCleanup) {
		t.Fatalf("cleanup: %+v", x)
	}
	if e := l.Close(); !errors.Is(e, ErrBusy) {
		t.Fatalf("ownership lost: %v", e)
	}
	if other, e := OpenTranscript(root, sessionA); other != nil || !errors.Is(e, ErrBusy) {
		t.Fatalf("overlap: %v", e)
	}
	w.syncState = func(*os.Root) error { return w.directory.Sync() }
	must(t, w.RetryCleanup())
	next, e := OpenTranscript(root, sessionA)
	must(t, e)
	next.Close()
}
func TestWorkerExistingMarkerIsNeverRolledBack(t *testing.T) {
	root, l := owned(t)
	marker := filepath.Join(root, sessionA, "control", "active")
	must(t, os.WriteFile(marker, []byte("previous-owner"), 0600))
	w, err := StartWorker(context.Background(), l, WorkerSpec{Init: "/missing-init", Program: "/bin/true", Limit: time.Second})
	if w != nil || !errors.Is(err, ErrRecovery) {
		t.Fatalf("existing marker: %v", err)
	}
	bytes, e := os.ReadFile(marker)
	must(t, e)
	if string(bytes) != "previous-owner" {
		t.Fatal("existing marker modified")
	}
}
func TestWorkerCleanupBeforeReapIsRefused(t *testing.T) {
	_, l := owned(t)
	w, e := StartWorker(context.Background(), l, workerSpec(t, "sleep 120"))
	must(t, e)
	defer w.Stop()
	if e := w.RetryCleanup(); !errors.Is(e, ErrCleanup) {
		t.Fatalf("premature cleanup: %v", e)
	}
	if e := l.Close(); !errors.Is(e, ErrBusy) {
		t.Fatalf("premature release: %v", e)
	}
	must(t, w.Stop())
	waitWorker(t, w)
}
func TestWorkerStopClosesLivenessWhenSignalUnavailable(t *testing.T) {
	_, l := owned(t)
	spec := workerSpec(t, "sleep 120")
	spec.Limit = 30 * time.Second
	w, e := StartWorker(context.Background(), l, spec)
	must(t, e)
	w.mu.Lock()
	must(t, syscall.Close(w.pidfd))
	w.pidfd = -1
	w.mu.Unlock()
	if e := w.Stop(); !errors.Is(e, ErrCleanup) {
		t.Fatalf("missing signal error: %v", e)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	x, e := w.Wait(ctx)
	must(t, e)
	if x.Err != nil || !x.Stopped || x.Code != 125 {
		t.Fatalf("liveness stop: %+v", x)
	}
}
func TestWorkerRejectsInvalidSpecBeforeReservation(t *testing.T) {
	_, l := owned(t)
	base := WorkerSpec{Init: "/missing-init", Program: "/bin/true", Limit: time.Second}
	bad := []WorkerSpec{base, base, base, base, base, base, base, base}
	bad[0].Init = "relative"
	bad[1].Program = "relative"
	bad[2].Limit = 0
	bad[3].Limit = 25 * time.Hour
	bad[4].Files = []*os.File{nil}
	bad[5].Files = make([]*os.File, 17)
	bad[6].Args = make([]string, 4097)
	bad[7].InitImage = &immutable.Executable{}
	for _, s := range bad {
		if w, e := StartWorker(context.Background(), l, s); w != nil || !errors.Is(e, ErrUnsafe) {
			t.Fatalf("invalid spec accepted: %v", e)
		}
	}
	if _, e := l.control.Lstat("active"); !os.IsNotExist(e) {
		t.Fatal("invalid spec reserved a session")
	}
}

func TestWorkerCancellationDuringReservationNeverStartsProgram(t *testing.T) {
	root, l := owned(t)
	canary := filepath.Join(t.TempDir(), "started")
	spec := workerSpec(t, "echo started > "+canary)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	w, err := startWorker(ctx, l, spec, func(f *os.File) error { cancel(); return f.Sync() })
	if w != nil || !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled reservation: %v", err)
	}
	if _, e := os.Stat(canary); !os.IsNotExist(e) {
		t.Fatalf("program started: %v", e)
	}
	next, e := OpenTranscript(root, sessionA)
	must(t, e)
	next.Close()
}

func TestWorkerSealedInitSurvivesSourceChangeAndClosesItsImage(t *testing.T) {
	_, l := owned(t)
	path := initBinary(t)
	bytes, e := os.ReadFile(path)
	must(t, e)
	source, e := os.Open(path)
	must(t, e)
	defer source.Close()
	image, e := immutable.Seal(source, sha256.Sum256(bytes), int64(len(bytes)))
	must(t, e)
	defer image.Close()
	must(t, os.WriteFile(path, []byte("changed source"), 0700))
	data, e := os.CreateTemp(t.TempDir(), "assigned")
	must(t, e)
	defer data.Close()
	// FD3 is delegated data. FD4 is the old source slot and FD5 the init image.
	spec := WorkerSpec{InitImage: image, Program: "/bin/sh", Args: []string{"-c", "test -e /proc/self/fd/3 || exit 21; test ! -e /proc/self/fd/4 || exit 22; test ! -e /proc/self/fd/5 || exit 23; exit 17"}, Files: []*os.File{data}, Limit: time.Second}
	w, e := StartWorker(context.Background(), l, spec)
	must(t, e)
	result := waitWorker(t, w)
	if result.Code != 17 || result.Err != nil {
		t.Fatalf("sealed init or descriptor closure: %+v", result)
	}
}

func TestWorkerReapNotifiesBeforeCleanup(t *testing.T) {
	_, lease := owned(t)
	entered, release := make(chan struct{}), make(chan struct{})
	calls := 0
	w, err := startWorker(context.Background(), lease, workerSpec(t, "exit 0"), func(file *os.File) error {
		calls++
		if calls == 3 {
			close(entered)
			select {
			case <-release:
			case <-time.After(5 * time.Second):
				return errors.New("test cleanup release timeout")
			}
		}
		return file.Sync()
	})
	must(t, err)
	defer func() {
		close(release)
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := w.Wait(ctx); err != nil {
			t.Error(err)
		}
	}()
	select {
	case <-entered:
	case <-time.After(10 * time.Second):
		t.Fatal("cleanup did not start")
	}
	select {
	case <-w.Exited():
	default:
		t.Fatal("exit signal waits for cleanup")
	}
	select {
	case <-w.Done():
		t.Fatal("cleanup reported complete while blocked")
	default:
	}
	// The test releases cleanup via defer; keep the lease owned until that point.
}
func TestWorkerExitRevokesCatalogExactlyOnce(t *testing.T) {
	workspace := &WorkspaceRun{}
	worker := &Worker{workspace: workspace, exited: make(chan struct{})}
	worker.markExited()
	worker.markExited()
	if !workspace.catalogStopped.Load() {
		t.Fatal("catalog survives worker reap")
	}
	select {
	case <-worker.Exited():
	default:
		t.Fatal("reap not observed")
	}
}
