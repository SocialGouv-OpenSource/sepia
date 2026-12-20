//go:build linux && amd64

package product

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/languageowner"
	"sepia/carrier/sessiond"
	"sepia/carrier/transcriptstore"
	"slices"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// ControlRequest is a bounded host-to-native protocol, never an HTTP or worker
// request. Artifact digests and capabilities must come from the trusted owner.
// Public settings are passed through a private pipe, never argv/environment.
type ControlRequest struct {
	Access                                      sessiond.ReviewPolicy
	Preview                                     *sessiond.TaskPreviewRequest
	Blocks                                      *sessiond.TaskBlockRequest
	Sources                                     []languageowner.Source
	LanguageModule                              string
	TypeScriptPaths                             map[string][]string
	Version                                     int
	Operation                                   string
	Action, Revision, Pair, Epoch               string
	Files                                       []string
	Confirm                                     bool
	Vault, ID, Project, Cgroup, Broker, Catalog string
	Policy                                      sessiond.ProvisionLimits
	Selection                                   []string
	Settings, Models, Profiles                  string
	Runtime                                     Artifact
	Init                                        Artifact
	RuntimeLimits                               capsule.Limits
	Args                                        []string
	Language                                    string
	LimitMS                                     int64
	// Resume says the run opens a transcript the host named, which must stand in the slot already.
	Resume bool
}
type Artifact struct {
	Path, SHA256 string
	Size         int64
}
type Binding struct {
	Version  int    `json:"version"`
	ID       string `json:"id"`
	Project  string `json:"project"`
	Sessions string `json:"sessions"`
}

func DecodeControl(reader io.Reader) (ControlRequest, error) {
	var request ControlRequest
	data, err := io.ReadAll(io.LimitReader(reader, 2<<20+1))
	if err != nil || len(data) > 2<<20 {
		return request, sessiond.ErrUnsafe
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err = decoder.Decode(&request); err != nil {
		return request, sessiond.ErrUnsafe
	}
	if err = decoder.Decode(new(any)); err != io.EOF {
		return request, sessiond.ErrUnsafe
	}
	if request.Version != 1 || request.Operation != "checkpoint" && (request.Operation != "provision" && request.Operation != "run" && request.Operation != "manage" && request.Operation != "provider" && request.Operation != "language" && request.Operation != "tasks" && request.Operation != "task-review") || len(request.Selection) > 4096 || len(request.Args) > 128 || len(request.Settings) > 1<<20 || len(request.Models) > 256<<10 || len(request.Profiles) > 512<<10 {
		return request, sessiond.ErrUnsafe
	}
	if request.Preview != nil && (request.Operation != "task-review" || request.Action != "review") {
		return request, sessiond.ErrUnsafe
	}
	if request.Blocks != nil && (request.Operation != "task-review" || request.Preview != nil || request.Action != "review" && request.Action != "apply" && request.Action != "undo") {
		return request, sessiond.ErrUnsafe
	}
	return request, nil
}

func absolute(name string) bool {
	return filepath.IsAbs(name) && filepath.Clean(name) == name && name != "/" && !strings.ContainsAny(name, "\x00\r\n")
}
func directoryInput(name string) (*os.File, error) {
	if !absolute(name) {
		return nil, sessiond.ErrUnsafe
	}
	before, err := os.Lstat(name)
	if err != nil || !before.IsDir() {
		return nil, sessiond.ErrUnsafe
	}
	f, err := os.OpenFile(name, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_DIRECTORY, 0)
	if err != nil {
		return nil, err
	}
	after, err := f.Stat()
	if err != nil || !os.SameFile(before, after) {
		f.Close()
		return nil, sessiond.ErrUnsafe
	}
	return f, nil
}
func artifactDigest(a Artifact) ([32]byte, error) {
	var digest [32]byte
	bytes, err := hex.DecodeString(a.SHA256)
	if err != nil || len(bytes) != 32 || a.Size <= 0 || a.Size > 1<<30 || !absolute(a.Path) {
		return digest, sessiond.ErrUnsafe
	}
	copy(digest[:], bytes)
	return digest, nil
}
func artifactInput(a Artifact) (*os.File, [32]byte, error) {
	digest, err := artifactDigest(a)
	if err != nil {
		return nil, digest, err
	}
	f, err := os.OpenFile(a.Path, 0x200000|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, digest, err
	}
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() != a.Size {
		f.Close()
		return nil, digest, sessiond.ErrUnsafe
	}
	read, err := os.Open(fmt.Sprintf("/proc/self/fd/%d", f.Fd()))
	f.Close()
	if err != nil {
		return nil, digest, err
	}
	return read, digest, nil
}

// The authenticated bootstrap is PID 1 in its private PID/proc namespace.
// This fixed descriptor holds a sealed archive for the entire host lifetime.
const sharedRuntimePath = "/proc/1/fd/3"

func sealedRuntime(source *os.File, a Artifact, limits capsule.Limits) (*capsule.Archive, error) {
	digest, err := artifactDigest(a)
	if err != nil {
		return nil, err
	}
	// No copy or unsealed fallback: the kernel-held identity is mandatory.
	return capsule.ReadSealed(source, digest, a.Size, limits)
}

func runtimeInput(a Artifact, limits capsule.Limits) (*capsule.Archive, error) {
	if a.Path == sharedRuntimePath {
		// Follow only the fixed bootstrap magic link with O_PATH. Refuse pipes
		// and devices before opening a readable handle; that handle pins the inode.
		held, err := os.OpenFile(sharedRuntimePath, 0x200000, 0)
		if err != nil {
			return nil, err
		}
		defer held.Close()
		info, err := held.Stat()
		if err != nil || !info.Mode().IsRegular() {
			return nil, sessiond.ErrUnsafe
		}
		source, err := os.Open(fmt.Sprintf("/proc/self/fd/%d", held.Fd()))
		if err != nil {
			return nil, err
		}
		defer source.Close()
		return sealedRuntime(source, a, limits)
	}
	source, digest, err := artifactInput(a)
	if err != nil {
		return nil, err
	}
	defer source.Close()
	return capsule.Snapshot(source, digest, a.Size, limits)
}

// ErrAbsent names a transcript an explicit resume asks for that the slot does not hold.
var ErrAbsent = errors.New("session transcript absent")

// resumedTranscript looks, under the admission the caller holds, for the transcript the worker is
// told to open its session at: the one --session of its words names a file of the mounted session
// directory, which must stand in the slot's data directory as a regular file. A link, a folder or
// nothing in its place is absent; words that name no single session are unsafe. The directory is
// reached through the lease's own descriptor, following no link on the way.
func resumedTranscript(lease *sessiond.TranscriptLease, args []string) error {
	words := args
	if at := slices.Index(args, "--"); at >= 0 {
		words = args[:at]
	}
	count, named := 0, ""
	for i := 0; i+1 < len(words); i++ {
		if words[i] == "--session" {
			count, named = count+1, words[i+1]
		}
	}
	name, inSession := strings.CutPrefix(named, "/session/")
	if count != 1 || !inSession || name == "" || name != filepath.Base(name) || strings.ContainsRune(name, 0) {
		return sessiond.ErrUnsafe
	}
	data, err := lease.Data()
	if err != nil {
		return err
	}
	defer data.Close()
	root, err := os.OpenRoot(fmt.Sprintf("/proc/self/fd/%d", data.Fd()))
	if err != nil {
		return err
	}
	defer root.Close()
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() {
		return ErrAbsent
	}
	return nil
}

// Control provisions a durable catalog identity or runs its native owner.
// The lifetime of caller-owned descriptors and broker authority includes this
// whole call. No error or response includes request bytes or provider details.
func Control(ctx context.Context, r ControlRequest, stdin, stdout, stderr *os.File) (_ *Binding, result error) {
	phase := "PROJECT"
	defer func() {
		if result != nil {
			result = &controlFailure{phase, result}
		}
	}()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if r.Version != 1 || (r.Operation != "provision" && r.Operation != "run") {
		return nil, sessiond.ErrUnsafe
	}
	project, err := directoryInput(r.Project)
	if err != nil {
		return nil, err
	}
	defer project.Close()
	phase = "VAULT"
	pool, err := sessiond.OpenVault(r.Vault, r.Policy)
	if err != nil {
		return nil, err
	}
	defer pool.Close()
	if r.Operation == "provision" {
		lease, err := pool.Acquire(r.ID)
		if err != nil {
			return nil, err
		}
		_, err = lease.PrepareProductWorkspace(project, r.Selection)
		err = errors.Join(err, lease.Close())
		if err != nil {
			return nil, err
		}
		return &Binding{1, r.ID, r.Project, filepath.Join(r.Vault, "slots", r.ID, "data")}, nil
	}
	// Hold admission before allocating a sealed copy of the complete runtime.
	// Failed preparation retains the bounded reservation for explicit inspection or release.
	phase = "ADMISSION"
	lease, err := pool.Acquire(r.ID)
	if err != nil {
		return nil, err
	}
	defer func() { result = errors.Join(result, lease.Close()) }()
	// A session the host names is resumed, never made: pi opens a path that is not there as a new
	// session. The host looks before it binds anything; under the admission held here the transcript
	// must still stand in the slot's data directory, so a release racing that look cannot turn the
	// resume into a new session.
	phase = "RESUME"
	if r.Resume {
		if err = resumedTranscript(lease, r.Args); err != nil {
			return nil, err
		}
	}
	phase = "RUNTIME"
	runtime, err := runtimeInput(r.Runtime, r.RuntimeLimits)
	if err != nil {
		return nil, err
	}
	defer runtime.Close()
	phase = "INIT"
	sourceInit, hash, err := artifactInput(r.Init)
	if err != nil {
		return nil, err
	}
	defer sourceInit.Close()
	init, err := immutable.Seal(sourceInit, hash, r.Init.Size)
	if err != nil {
		return nil, err
	}
	defer init.Close()
	phase = "CGROUP"
	parent, err := directoryInput(r.Cgroup)
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	phase = "BROKER"
	broker, err := directoryInput(r.Broker)
	if err != nil {
		return nil, err
	}
	defer broker.Close()
	phase = "CONFIG"
	settings, err := publicFile(r.Settings)
	if err != nil {
		return nil, err
	}
	defer settings.Close()
	models, err := publicFile(r.Models)
	if err != nil {
		return nil, err
	}
	defer models.Close()
	var profiles *os.File
	if r.Profiles != "" {
		profiles, err = publicFile(r.Profiles)
		if err != nil {
			return nil, err
		}
		defer profiles.Close()
	}
	if r.LimitMS < 1 || r.LimitMS > 86_400_000 {
		return nil, sessiond.ErrUnsafe
	}
	phase = "SESSION"
	err = runWithLease(ctx, Spec{Vault: pool, ID: r.ID, Runtime: runtime, InitImage: init, Parent: parent, Source: project, Settings: settings, Broker: broker, Catalog: r.Catalog, BrokerConfig: models, Profiles: profiles, Selection: r.Selection, Args: r.Args, Language: r.Language, Stdin: stdin, Stdout: stdout, Stderr: stderr, Limit: time.Duration(r.LimitMS) * time.Millisecond}, lease)
	if err == nil {
		err = ctx.Err()
	}
	return nil, err
}

// Anonymous, sealed, non-executable public configuration. No temporary path or
// ambient HOME/TMPDIR is consulted. The fixed worker mount reads these bytes.
func publicFile(body string) (*os.File, error) {
	name, _ := syscall.BytePtrFromString("sepia-public-config")
	fd, _, errno := syscall.Syscall(319, uintptr(unsafe.Pointer(name)), 11, 0)
	if errno != 0 {
		return nil, errno
	}
	f := os.NewFile(fd, "public-config")
	if err := f.Chmod(0400); err != nil {
		f.Close()
		return nil, err
	}
	if _, err := f.WriteString(body); err != nil {
		f.Close()
		return nil, err
	}
	if _, err := f.Seek(0, 0); err != nil {
		f.Close()
		return nil, err
	}
	if _, _, errno = syscall.Syscall(syscall.SYS_FCNTL, fd, 1033, 15); errno != 0 {
		f.Close()
		return nil, errno
	}
	return f, nil
}

func ControlCode(err error) string {
	switch {
	case errors.Is(err, sessiond.ErrStale):
		return "SEPIA_CONTROLLER_CHANGED"
	case errors.Is(err, sessiond.ErrRecovery), errors.Is(err, sessiond.ErrCleanup), errors.Is(err, transcriptstore.ErrRecovery):
		return "SEPIA_CONTROLLER_RECOVERY"
	case errors.Is(err, sessiond.ErrCapacity), errors.Is(err, transcriptstore.ErrQuota):
		return "SEPIA_CONTROLLER_CAPACITY"
	case errors.Is(err, sessiond.ErrBusy):
		return "SEPIA_CONTROLLER_BUSY"
	case errors.Is(err, ErrAbsent):
		return "SEPIA_CONTROLLER_ABSENT"
	default:
		var stage *controlFailure
		if errors.As(err, &stage) {
			return stage.Error()
		}
		return "SEPIA_CONTROLLER_REFUSED"
	}
}

type controlFailure struct {
	phase string
	cause error
}

func (e *controlFailure) Error() string { return "SEPIA_CONTROLLER_" + e.phase }
func (e *controlFailure) Unwrap() error { return e.cause }
