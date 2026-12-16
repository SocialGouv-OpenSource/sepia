//go:build linux && amd64

// Package product composes the qualified native boundaries for a trusted host
// controller. Strict public admission remains closed until the platform and
// provider resource gates are qualified; this is not a worker-controlled API.
package product

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"regexp"
	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/resource"
	"sepia/carrier/sessiond"
	"sepia/carrier/transcriptstore"
	"sepia/carrier/workerpolicy"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// Spec contains only host-held authorities. Settings/config are generated public
// bytes, never credential files. Source/Selection are an explicit projection,
// and Broker is an owned private endpoint directory. The caller retains these
// descriptors and the sealed runtime for the complete synchronous Run lifetime.
type Spec struct {
	Vault                                                                 *sessiond.Vault
	ID                                                                    string
	Catalog                                                               string
	Runtime                                                               *capsule.Archive
	InitImage                                                             *immutable.Executable
	Parent, Source, Settings, Broker, BrokerConfig, Profiles, TaskContext *os.File
	Selection                                                             []string
	Args                                                                  []string
	Language                                                              string
	Stdin, Stdout, Stderr                                                 *os.File
	Limit                                                                 time.Duration
}

// runtimeBudget reserves data pages plus conservative per-entry page/directory
// overhead. Release packaging also performs this check before deployment.
func runtimeBudget(data int64, entries int) (int64, error) {
	const limit int64 = 768 << 20
	if data < 0 || entries < 0 || entries > 1<<20 || data > limit || data+int64(entries)*8192 > limit {
		return 0, sessiond.ErrCapacity
	}
	return limit, nil
}

// Run holds the global reservation, per-session lease and persistence authority
// through verified native reap, resource cleanup and workspace publication.
// A failure is never downgraded to the historical, unconfined launcher.
func Run(ctx context.Context, spec Spec) error {
	return runWithLease(ctx, spec, nil)
}

// The controller may hold admission before copying the runtime. Only this package
// supplies that lease, acquired from the exact Vault and ID used by Spec.
func runWithLease(ctx context.Context, spec Spec, lease *sessiond.TranscriptLease) error {
	return runWithResources(ctx, spec, lease, nil, "")
}

// Only the task owner supplies a pre-admitted leaf and task-mode binding.
func runWithResources(ctx context.Context, spec Spec, lease *sessiond.TranscriptLease, budget *resource.Group, task string) (result error) {
	if err := ctx.Err(); err != nil {
		return err
	}
	if !validSpec(spec) {
		return sessiond.ErrUnsafe
	}
	identity, err := spec.Runtime.Description()
	if err != nil {
		return sessiond.ErrUnsafe
	}
	runtimeBytes, err := runtimeBudget(identity.DataBytes, identity.Limits.Entries)
	if err != nil {
		return err
	}
	spec.Args = append([]string{}, spec.Args...)
	spec.Selection = append([]string{}, spec.Selection...)
	if budget == nil {
		budget, err = resource.New(spec.Parent, "product-"+spec.ID, resource.Limits{MemoryBytes: 2 << 30, Pids: 256, CPUQuotaMicros: 200000})
	}
	if err != nil {
		if budget != nil {
			err = errors.Join(err, budget.Close())
		}
		return err
	}
	if task == "" {
		defer func() { result = errors.Join(result, budget.Close()) }()
	}
	if lease == nil {
		lease, err = spec.Vault.Acquire(spec.ID)
		if err != nil {
			return err
		}
	}
	if task == "" {
		defer func() { result = errors.Join(result, lease.Close()) }()
	}
	data, err := lease.Data()
	if err != nil {
		return err
	}
	defer data.Close()
	storage, err := lease.OpenStorage()
	if err != nil {
		return err
	}
	defer func() { result = errors.Join(result, storage.Close()) }()
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: fmt.Sprintf("/proc/self/fd/%d/session.sock", spec.Broker.Fd()), Net: "unix"})
	if err != nil {
		return err
	}
	persistence, err := transcriptstore.Serve(storage, listener, 65536, 30*time.Second)
	if err != nil {
		listener.Close()
		return err
	}
	defer func() { result = errors.Join(result, persistence.Close()) }()

	filter, write, err := os.Pipe()
	if err != nil {
		return err
	}
	defer filter.Close()
	if _, err = write.Write(workerpolicy.Filter()); err != nil {
		write.Close()
		return err
	}
	if err = write.Close(); err != nil {
		return err
	}
	var working *sessiond.WorkspaceRun
	if task == "" {
		working, err = lease.PrepareProductWorkspace(spec.Source, spec.Selection)
	} else {
		working, err = lease.PrepareTaskWorkspace(spec.Source, spec.Selection, task)
	}
	if err != nil {
		return err
	}
	workspace, err := working.Seed()
	if err != nil {
		return err
	}
	defer workspace.Close()
	args := []string{"--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL", "--new-session", "--die-with-parent", "--clearenv", "--ro-bind", "/mnt", "/", "--proc", "/proc", "--dev", "/dev", "--size", "33554432", "--tmpfs", "/tmp", "--size", "16777216", "--tmpfs", "/agent", "--ro-bind-fd", "3", "/session", "--seccomp", "4", "--ro-bind-data", "5", "/agent/settings.json", "--bind-fd", "6", "/project", "--ro-bind-fd", "7", "/run", "--setenv", "HOME", "/home/worker", "--setenv", "TMPDIR", "/tmp", "--setenv", "PATH", "/opt/sepia/bin:/bin:/usr/bin", "--setenv", "LANG", "C.UTF-8", "--setenv", "PI_OFFLINE", "1", "--setenv", "NODE_OPTIONS", "--max-old-space-size=256", "--setenv", "PI_CODING_AGENT_DIR", "/agent", "--setenv", "SEPIA_LANGUAGE", spec.Language, "--setenv", "SEPIA_SESSION_STORAGE", "broker", "--chdir", "/project", "--", "/opt/sepia/node", "/opt/sepia/pkg/bin/pi"}
	files := []*os.File{data, filter, spec.Settings, workspace, spec.Broker}
	if config := spec.BrokerConfig; config != nil {
		files = append(files, config)
		trailer := args[len(args)-5:]
		mounted := append([]string{}, args[:len(args)-5]...)
		mounted = append(mounted, "--ro-bind-data", "8", "/agent/sepia/broker.json")
		args = append(mounted, trailer...)
	}
	args, files = profileMount(args, files, spec.Profiles)
	args, files, err = taskContextMount(args, files, spec.TaskContext)
	if err != nil {
		return err
	}
	args = append(args, spec.Args...)
	var catalogListener *net.UnixListener
	if spec.Catalog != "" {
		if err := working.EnableCatalog(); err != nil {
			return err
		}
		catalogListener, err = net.ListenUnix("unix", &net.UnixAddr{Name: "\x00sepia-catalog-" + spec.Catalog, Net: "unix"})
		if err != nil {
			return err
		}
		defer catalogListener.Close()
	}
	worker, err := sessiond.StartWorker(ctx, lease, sessiond.WorkerSpec{Workspace: working, WorkspaceIndex: 3, Storage: persistence, Runtime: spec.Runtime, RuntimeBytes: runtimeBytes, InitImage: spec.InitImage, Resources: budget, Program: "/libexec/bwrap", Args: args, Files: files, Stdin: spec.Stdin, Stdout: spec.Stdout, Stderr: spec.Stderr, Limit: spec.Limit})
	if err != nil {
		if worker != nil {
			err = errors.Join(err, worker.RetryCleanup())
		}
		return err
	}
	if catalogListener != nil {
		proofContext, cancel := context.WithTimeout(ctx, 30*time.Second)
		go func() {
			select {
			case <-worker.Exited():
				cancel()
			case <-proofContext.Done():
			}
		}()
		proofErr := working.ReceiveCatalog(proofContext)
		cancel()
		if proofErr != nil {
			worker.Stop()
			_, cleanupErr := worker.Wait(context.Background())
			return errors.Join(proofErr, cleanupErr)
		}
		catalogs := working.ServeCatalog(catalogListener)
		defer catalogs.Close()
	}
	exit, err := worker.Wait(context.Background())
	if err != nil {
		return err
	}
	if exit.Err != nil {
		return exit.Err
	}
	if exit.Code != 0 && !exit.Stopped {
		return fmt.Errorf("capsule session exit %d", exit.Code)
	}
	return nil
}

func validSpec(s Spec) bool {
	if s.Vault == nil || s.Runtime == nil || s.InitImage == nil || s.Parent == nil || s.Source == nil || s.Settings == nil || s.Broker == nil || (s.Language != "en" && s.Language != "fr") || s.Limit < time.Millisecond || s.Limit > 24*time.Hour || len(s.Args) > 128 {
		return false
	}
	if s.Catalog != "" && (len(s.Catalog) != 64 || strings.IndexFunc(s.Catalog, func(r rune) bool { return !(r >= 'a' && r <= 'f' || r >= '0' && r <= '9') }) >= 0) {
		return false
	}
	total := 0
	for _, word := range s.Args {
		total += len(word)
		if strings.ContainsRune(word, 0) || total > 1<<20 {
			return false
		}
	}
	for _, f := range []*os.File{s.Settings, s.BrokerConfig, s.Profiles, s.TaskContext} {
		if f == nil {
			continue
		}
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() || info.Size() < 0 || info.Size() > 1<<20 {
			return false
		}
	}
	source, err := s.Source.Stat()
	if err != nil || !source.IsDir() {
		return false
	}
	broker, err := s.Broker.Stat()
	if err != nil || broker.Mode() != os.ModeDir|0700 || broker.Sys().(*syscall.Stat_t).Uid != uint32(os.Getuid()) {
		return false
	}
	return true
}

// Add the host snapshot before the fixed chdir/exec trailer. The descriptor follows
// optional broker metadata; the worker receives public profile fields only.
func profileMount(args []string, files []*os.File, profiles *os.File) ([]string, []*os.File) {
	if profiles == nil {
		return args, files
	}
	descriptor := strconv.Itoa(3 + len(files))
	files = append(files, profiles)
	trailer := args[len(args)-5:]
	mounted := append([]string{}, args[:len(args)-5]...)
	mounted = append(mounted, "--ro-bind-data", descriptor, "/agent/sepia/profiles.json")
	return append(mounted, trailer...), files
}

// Only the trusted task service adds this immutable public identity/config.
func taskContextMount(args []string, files []*os.File, task *os.File) ([]string, []*os.File, error) {
	if task == nil {
		return args, files, nil
	}
	body, err := io.ReadAll(io.LimitReader(task, 16385))
	if err != nil || len(body) > 16384 {
		return nil, nil, sessiond.ErrUnsafe
	}
	var context struct {
		Version int             `json:"version"`
		Name    string          `json:"name"`
		Lease   json.RawMessage `json:"lease"`
	}
	var lease struct {
		ID string `json:"id"`
	}
	if json.Unmarshal(body, &context) != nil || context.Version != 1 || !regexp.MustCompile(`^task-t[1-9][0-9]{0,2}$`).MatchString(context.Name) || json.Unmarshal(context.Lease, &lease) != nil || !regexp.MustCompile(`^[a-f0-9-]{36}$`).MatchString(lease.ID) {
		return nil, nil, sessiond.ErrUnsafe
	}
	if _, err = task.Seek(0, 0); err != nil {
		return nil, nil, err
	}
	taskDescriptor := strconv.Itoa(3 + len(files))
	files = append(files, task)
	trailer := args[len(args)-5:]
	mounted := append([]string{}, args[:len(args)-5]...)
	mounted = append(mounted, "--ro-bind-data", taskDescriptor, "/agent/sepia/task.json",
		"--setenv", "SEPIA_AGENT_NAME", context.Name, "--setenv", "SEPIA_DEPTH", "128",
		"--setenv", "SEPIA_ULTRACODE_TEAM", "1", "--setenv", "SEPIA_STRICT_LEASE", lease.ID,
		"--setenv", "SEPIA_AGENT_GRANT", string(context.Lease), "--setenv", "SEPIA_PROJECT_ROOT", "/project")
	return append(mounted, trailer...), files, nil
}
