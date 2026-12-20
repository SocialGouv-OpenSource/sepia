//go:build linux && amd64

// Internal host entry point: fd3 is the bounded control packet; fd4 is the
// independent owner lifetime pipe. Neither is delegated to the isolated worker.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/signal"
	"sepia/carrier/languageowner"
	"sepia/carrier/product"
	"sepia/carrier/providerowner"
	"sepia/carrier/sessiond"
	"syscall"
	"time"
)

func run() error {
	if len(os.Args) != 1 {
		return fmt.Errorf("arguments refused")
	}
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer cancel()
	control := os.NewFile(3, "control")
	defer control.Close()
	owner := os.NewFile(4, "owner")
	defer owner.Close()
	for _, f := range []*os.File{control, owner} {
		info, err := f.Stat()
		if err != nil || (info.Mode()&os.ModeSocket == 0 && info.Mode()&os.ModeNamedPipe == 0) {
			return fmt.Errorf("transport refused")
		}
	}
	syscall.CloseOnExec(3)
	syscall.CloseOnExec(4)
	go func() { var b [1]byte; owner.Read(b[:]); cancel() }()
	timer := time.AfterFunc(5*time.Second, func() { control.Close(); cancel(); os.Exit(78) })
	request, err := product.DecodeControl(control)
	timer.Stop()
	if err != nil {
		return err
	}
	if request.Operation == "tasks" {
		// Nonblocking inherited descriptors must enter Go's poller so Close wakes I/O.
		if syscall.SetNonblock(6, true) != nil || syscall.SetNonblock(7, true) != nil {
			return fmt.Errorf("transport refused")
		}
		commands, events := os.NewFile(6, "task-commands"), os.NewFile(7, "task-events")
		defer commands.Close()
		defer events.Close()
		for _, f := range []*os.File{commands, events} {
			info, err := f.Stat()
			if err != nil || info.Mode()&(os.ModeNamedPipe|os.ModeSocket) == 0 {
				return fmt.Errorf("transport refused")
			}
			syscall.CloseOnExec(int(f.Fd()))
		}
		return product.TaskControl(ctx, request, commands, events)
	}

	if request.Operation == "checkpoint" {
		deadline, stop := context.WithTimeout(ctx, 90*time.Second)
		defer stop()
		report, err := product.CheckpointControl(deadline, request)
		// Distinguish a definite pre-publication refusal from a lost receipt.
		if err == sessiond.ErrUnsafe {
			return json.NewEncoder(os.Stdout).Encode(sessiond.CheckpointReport{Status: "refused"})
		}
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(report)
	}
	if request.Operation == "task-review" {
		vault, err := sessiond.OpenVault(request.Vault, request.Policy)
		if err != nil {
			return err
		}
		defer vault.Close()
		deadline, cancel := context.WithTimeout(ctx, 90*time.Second)
		defer cancel()
		report, err := vault.ReviewTask(deadline, sessiond.TaskReviewRequest{
			ID: request.ID, Action: request.Action, Project: request.Project, Selection: request.Selection,
			Access: request.Access, Files: request.Files, Revision: request.Revision, Confirm: request.Confirm, Preview: request.Preview, Blocks: request.Blocks,
		})
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(report)
	}
	if request.Operation == "manage" {
		vault, err := sessiond.OpenVault(request.Vault, request.Policy)
		if err != nil {
			return err
		}
		defer vault.Close()
		deadline, cancel := context.WithTimeout(ctx, 120*time.Second)
		defer cancel()
		report, err := vault.Manage(deadline, request.Action, request.ID, request.Revision)
		if err != nil {
			return err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return json.NewEncoder(os.Stdout).Encode(report)
	}
	if request.Operation == "language" {
		parent, err := os.Open(request.Cgroup)
		if err != nil {
			return languageowner.ErrRefused
		}
		defer parent.Close()
		return languageowner.Run(ctx, parent, request.Sources, os.Stdin, os.Stdout, time.Duration(request.LimitMS)*time.Millisecond, languageowner.Options{Module: request.LanguageModule, TypeScriptPaths: request.TypeScriptPaths})
	}
	if request.Operation == "provider" {
		if request.LimitMS < 10 || request.LimitMS > 300000 {
			return providerowner.ErrRefused
		}
		parent, err := os.Open(request.Cgroup)
		if err != nil {
			return providerowner.ErrRefused
		}
		defer parent.Close()
		program, err := os.Executable()
		if err != nil {
			return providerowner.ErrRefused
		}
		return providerowner.Run(ctx, parent, program, []string{"--provider-init"}, os.Stdin, os.Stdout, time.Duration(request.LimitMS)*time.Millisecond)
	}
	binding, err := product.Control(ctx, request, os.Stdin, os.Stdout, os.Stderr)
	if err == nil && binding != nil {
		err = json.NewEncoder(os.Stdout).Encode(binding)
	}
	return err
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "--provider-init" {
		os.Exit(providerowner.Init())
	}
	// This dedicated pipe is never among a worker's ExtraFiles. It carries only a
	// closed diagnostic code; stderr remains untrusted worker output for the host.
	diagnostic := os.NewFile(5, "diagnostic")
	if info, err := diagnostic.Stat(); err != nil || info.Mode()&(os.ModeNamedPipe|os.ModeSocket) == 0 {
		diagnostic.Close()
		diagnostic = nil
	} else {
		syscall.CloseOnExec(5)
		defer diagnostic.Close()
	}

	if err := run(); err != nil {
		if diagnostic != nil {
			fmt.Fprintln(diagnostic, product.ControlCode(err))
		} else {
			fmt.Fprintln(os.Stderr, product.ControlCode(err))
		}
		os.Exit(78)
	}
}
