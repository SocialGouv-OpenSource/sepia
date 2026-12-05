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
	"sepia/carrier/product"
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
	binding, err := product.Control(ctx, request, os.Stdin, os.Stdout, os.Stderr)
	if err == nil && binding != nil {
		err = json.NewEncoder(os.Stdout).Encode(binding)
	}
	return err
}
func main() {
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
