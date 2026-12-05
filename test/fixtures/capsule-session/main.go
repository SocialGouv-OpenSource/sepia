// Test adapter for real CLI/GUI RPC sessions in the complete immutable runtime.
// Host-generated settings and a scoped Unix broker are synthetic test inputs.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/resource"
	"sepia/carrier/sessiond"
	"sepia/carrier/transcriptstore"
	"sepia/carrier/workerpolicy"
)

func run() (result error) {
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer cancel()
	if len(os.Args) < 7 {
		return fmt.Errorf("vault, identity, capsule, settings, project and broker required")
	}
	vault, id, archivePath, settingsPath, project, broker := os.Args[1], os.Args[2], os.Args[3], os.Args[4], os.Args[5], os.Args[6]
	body, err := os.ReadFile(archivePath + ".json")
	if err != nil {
		return err
	}
	var receipt struct {
		SHA256          string
		Size, DataBytes int64
		Entries         int
	}
	if err = json.Unmarshal(body, &receipt); err != nil {
		return err
	}
	hash, err := hex.DecodeString(receipt.SHA256)
	if err != nil || len(hash) != 32 {
		return fmt.Errorf("archive identity")
	}
	var digest [32]byte
	copy(digest[:], hash)
	source, err := os.Open(archivePath)
	if err != nil {
		return err
	}
	defer source.Close()
	archive, err := capsule.Snapshot(source, digest, receipt.Size, capsule.Limits{Entries: receipt.Entries, Bytes: receipt.DataBytes, Depth: 64})
	if err != nil {
		return err
	}
	defer archive.Close()
	self, err := os.Executable()
	if err != nil {
		return err
	}
	initPath := filepath.Join(filepath.Dir(self), "init")
	body, err = os.ReadFile(initPath)
	if err != nil {
		return err
	}
	init, err := os.Open(initPath)
	if err != nil {
		return err
	}
	defer init.Close()
	image, err := immutable.Seal(init, sha256.Sum256(body), int64(len(body)))
	if err != nil {
		return err
	}
	defer image.Close()
	parent, err := os.Open(os.Getenv("SEPIA_TEST_CGROUP"))
	if err != nil {
		return err
	}
	defer parent.Close()
	budget, err := resource.New(parent, "capsule-"+id, resource.Limits{MemoryBytes: 768 << 20, Pids: 256, CPUQuotaMicros: 200000})
	if err != nil {
		if budget != nil {
			err = errors.Join(err, budget.Close())
		}
		return err
	}
	defer func() { result = errors.Join(result, budget.Close()) }()
	lease, err := sessiond.OpenTranscript(vault, id)
	if err != nil {
		return err
	}
	defer func() { result = errors.Join(result, lease.Close()) }()
	data, err := lease.Data()
	if err != nil {
		return err
	}
	defer data.Close()
	storage, err := transcriptstore.Open(data, transcriptstore.Limits{Bytes: 128 << 20, FileBytes: 64 << 20, Files: 32})
	if err != nil {
		return err
	}
	defer func() { result = errors.Join(result, storage.Close()) }()
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: filepath.Join(broker, "session.sock"), Net: "unix"})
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
	settings, err := os.Open(settingsPath)
	if err != nil {
		return err
	}
	defer settings.Close()
	workspace, err := os.Open(project)
	if err != nil {
		return err
	}
	defer workspace.Close()
	endpoint, err := os.Open(broker)
	if err != nil {
		return err
	}
	defer endpoint.Close()
	args := []string{"--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--disable-userns", "--assert-userns-disabled", "--cap-drop", "ALL", "--new-session", "--die-with-parent", "--clearenv", "--ro-bind", "/mnt", "/", "--proc", "/proc", "--dev", "/dev", "--size", "33554432", "--tmpfs", "/tmp", "--size", "16777216", "--tmpfs", "/agent", "--ro-bind-fd", "3", "/session", "--seccomp", "4", "--ro-bind-data", "5", "/agent/settings.json", "--bind-fd", "6", "/project", "--ro-bind-fd", "7", "/run", "--setenv", "HOME", "/home/worker", "--setenv", "TMPDIR", "/tmp", "--setenv", "PATH", "/opt/sepia/bin:/bin:/usr/bin", "--setenv", "LANG", "C.UTF-8", "--setenv", "PI_OFFLINE", "1", "--setenv", "PI_CODING_AGENT_DIR", "/agent", "--setenv", "SEPIA_LANGUAGE", "en", "--setenv", "SEPIA_SESSION_STORAGE", "broker", "--chdir", "/project", "--", "/opt/sepia/node", "/opt/sepia/pkg/bin/pi"}
	files := []*os.File{data, filter, settings, workspace, endpoint}
	if configPath := os.Getenv("SEPIA_TEST_WORKER_CONFIG"); configPath != "" {
		config, err := os.Open(configPath)
		if err != nil {
			return err
		}
		defer config.Close()
		files = append(files, config)
		trailer := args[len(args)-5:]
		mounted := append([]string{}, args[:len(args)-5]...)
		mounted = append(mounted, "--ro-bind-data", "8", "/agent/sepia/broker.json")
		args = append(mounted, trailer...)
	}
	args = append(args, os.Args[7:]...)
	worker, err := sessiond.StartWorker(ctx, lease, sessiond.WorkerSpec{Storage: persistence, Runtime: archive, RuntimeBytes: 512 << 20, InitImage: image, Resources: budget, Program: "/libexec/bwrap", Args: args, Files: files, Stdin: os.Stdin, Stdout: os.Stdout, Stderr: os.Stderr, Limit: 90 * time.Second})
	if err != nil {
		if worker != nil {
			err = errors.Join(err, worker.RetryCleanup())
		}
		return err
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
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
