// Test-only adapter from the scripted CLI/GUI fixtures into the native lifecycle owner.
// Production policy selection and entry-point activation remain separate gates.
package main

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sepia/carrier/sessiond"
	"syscall"
	"time"
)

func run() error {
	if len(os.Args) < 5 {
		return fmt.Errorf("vault, identity and launcher arguments required")
	}
	lease, err := sessiond.OpenTranscript(os.Args[1], os.Args[2])
	if err != nil {
		return err
	}
	defer lease.Close()
	data, err := lease.Data()
	if err != nil {
		return err
	}
	defer data.Close()
	args := os.Args[4:]
	at := -1
	for i, arg := range args {
		if arg == "--" {
			at = i
			break
		}
	}
	if at < 0 {
		return fmt.Errorf("missing command separator")
	}
	mounted := append([]string{}, args[:at]...)
	mounted = append(mounted, "--bind-fd", "3", sessiond.GuestDirectory)
	mounted = append(mounted, args[at:]...)
	launcher, err := exec.LookPath(os.Args[3])
	if err != nil {
		return err
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer cancel()
	worker, err := sessiond.StartWorker(ctx, lease, sessiond.WorkerSpec{Init: filepath.Join(filepath.Dir(self), "init"), Program: launcher, Args: mounted, Files: []*os.File{data}, Stdin: os.Stdin, Stdout: os.Stdout, Stderr: os.Stderr, Limit: time.Minute})
	if err != nil {
		return err
	}
	ended, err := worker.Wait(context.Background())
	if err != nil {
		return err
	}
	if ended.Err != nil {
		return ended.Err
	}
	if ended.Code != 0 && !ended.Stopped {
		return fmt.Errorf("worker exit %d", ended.Code)
	}
	return nil
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
