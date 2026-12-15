//go:build linux && amd64

package sessiond

import (
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strconv"
	"syscall"

	"sepia/carrier/capsule"
)

const capsuleEntry = "/.sepia-internal-capsule-v1"
const runtimeMount = "/mnt"
const taskRuntimeWord = "/.sepia-task-runtime-v1"

func runtimeArguments(spec WorkerSpec) ([]string, *os.File, error) {
	if spec.Runtime == nil {
		return nil, nil, nil
	}
	identity, err := spec.Runtime.Description()
	if err != nil || !runtimeSize(spec.RuntimeBytes) || identity.DataBytes > spec.RuntimeBytes {
		return nil, nil, ErrUnsafe
	}
	fd, err := spec.Runtime.Descriptor()
	if err != nil {
		return nil, nil, err
	}
	args := []string{hex.EncodeToString(identity.Digest[:]), strconv.FormatInt(identity.Size, 10), strconv.Itoa(identity.Limits.Entries), strconv.FormatInt(identity.Limits.Bytes, 10), strconv.Itoa(identity.Limits.Depth), strconv.FormatInt(spec.RuntimeBytes, 10)}
	// Only the supervisor can supply a private task lease. Its ownership is
	// checked by WorkspaceRun.transfer before init receives these arguments.
	if w := spec.Workspace; w != nil && w.lease != nil && w.lease.task != "" {
		args = append(args, taskRuntimeWord)
	}
	return args, fd, nil
}

func runtimeSize(bytes int64) bool { return bytes >= 1<<20 && bytes <= 2<<30 && bytes%4096 == 0 }

// prepareRuntime runs only in the trusted PID-1 init's private mount namespace,
// after its liveness watchdog starts. It never writes an existing host directory:
// a new bounded tmpfs covers /mnt first, and disappears with this namespace.
// The archive descriptor is not among the files delegated to bubblewrap.
func prepareRuntime(words []string) (string, []string, error) {
	if os.Getpid() != 1 || len(words) < 6 {
		return "", nil, ErrUnsafe
	}
	digest, err := hex.DecodeString(words[0])
	if err != nil || len(digest) != 32 {
		return "", nil, ErrUnsafe
	}
	values := make([]int64, 5)
	for i := range values {
		value, err := strconv.ParseInt(words[i+1], 10, 64)
		if err != nil || strconv.FormatInt(value, 10) != words[i+1] {
			return "", nil, ErrUnsafe
		}
		values[i] = value
	}
	if !runtimeSize(values[4]) {
		return "", nil, ErrUnsafe
	}
	var expected [32]byte
	copy(expected[:], digest)
	input := os.NewFile(4, "runtime-archive")
	defer input.Close()
	archive, err := capsule.ReadSealed(input, expected, values[0], capsule.Limits{Entries: int(values[1]), Bytes: values[2], Depth: int(values[3])})
	if err != nil {
		return "", nil, err
	}
	defer archive.Close()
	identity, err := archive.Description()
	if err != nil || identity.DataBytes > values[4] {
		return "", nil, ErrUnsafe
	}
	target, err := os.Lstat(runtimeMount)
	if err != nil || !target.IsDir() {
		return "", nil, ErrUnsafe
	}
	options := fmt.Sprintf("mode=0700,size=%d,nr_inodes=%d", values[4], identity.Limits.Entries+32)
	if err := syscall.Mount("sepia-runtime", runtimeMount, "tmpfs", syscall.MS_NOSUID|syscall.MS_NODEV, options); err != nil {
		return "", nil, err
	}
	root, err := os.OpenRoot(runtimeMount)
	if err != nil {
		return "", nil, err
	}
	defer root.Close()
	tail := words[6:]
	expand := archive.Expand
	if len(tail) > 0 && tail[0] == taskRuntimeWord {
		if len(tail) < 2 || tail[1] != workspaceWord {
			return "", nil, ErrUnsafe
		}
		tail = tail[1:]
		expand = archive.ExpandTask
	}
	if err := expand(root); err != nil {
		return "", nil, err
	}
	if err := root.Chmod(".", 0555); err != nil {
		return "", nil, err
	}
	if err := syscall.Mount("", runtimeMount, "", syscall.MS_REMOUNT|syscall.MS_RDONLY|syscall.MS_NOSUID|syscall.MS_NODEV, ""); err != nil {
		return "", nil, err
	}
	// Check the held mount, not a pathname witness supplied by the worker.
	directory, err := root.Open(".")
	if err != nil {
		return "", nil, err
	}
	defer directory.Close()
	var state syscall.Statfs_t
	if err := syscall.Fstatfs(int(directory.Fd()), &state); err != nil || state.Flags&1 == 0 {
		return "", nil, errors.Join(ErrUnsafe, err)
	}
	return runtimeMount + "/libexec/bwrap", tail, nil
}
