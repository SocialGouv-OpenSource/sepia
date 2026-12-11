//go:build sepia_strict && linux && amd64

package main

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"os"
	"os/signal"
	"sepia/carrier/bootstrap"
	"sepia/carrier/capsule"
	"sepia/carrier/delegation"
	"sepia/carrier/immutable"
	"sepia/carrier/instance"
	"sepia/carrier/strictcheck"
	"sync/atomic"
	"syscall"
	"unsafe"
)

const strictAvailable = true

// These are build outputs, never a user-supplied receipt or runtime pathname.
//
//go:embed payload/strict-runtime.tar
var strictRuntime []byte

//go:embed payload/public-bootstrap
var strictBootstrap []byte

//go:embed payload/strict-receipt.json
var strictReceipt []byte

type strictIdentity struct {
	SHA256     [32]byte
	Size       int64
	Limits     capsule.Limits
	InitSHA256 string
	InitSize   int64
}

func strictSource(body []byte) (*os.File, error) {
	name, _ := syscall.BytePtrFromString("sepia-embedded-input")
	fd, _, e := syscall.Syscall(319, uintptr(unsafe.Pointer(name)), 0xb, 0)
	if e != 0 {
		return nil, e
	}
	f := os.NewFile(fd, "embedded-input")
	if _, e := f.Write(body); e != nil {
		f.Close()
		return nil, e
	}
	return f, nil
}

// strictReceiptIdentity reads the embedded receipt, and says whether it describes the embedded
// runtime: a launch and a check judge it the same way.
func strictReceiptIdentity() (strictIdentity, bool) {
	var receipt strictIdentity
	if json.Unmarshal(strictReceipt, &receipt) != nil || receipt.Size != int64(len(strictRuntime)) {
		return receipt, false
	}
	return receipt, true
}

// strictHost is what the preflight asks of this machine.
func strictHost() strictcheck.Host {
	return strictcheck.Host{DataRoot: instance.DataRoot, Getwd: os.Getwd, Visible: bootstrap.HostPathVisible}
}

// strictCheck is `sepia self strict check`: the preflight of a launch, the receipt and the
// deployment file's shape, with no credential loaded, no scope acquired, no bus opened, no
// process started and nothing written. The report goes to standard output, its reading to the
// error output; it exits 0 when nothing refuses, 78 otherwise.
func strictCheck() int {
	report := strictcheck.Inspect(strictHost(), strictcheck.Inspection{
		Receipt: func() bool { _, ok := strictReceiptIdentity(); return ok },
		Cgroup:  delegation.Classify,
	})
	os.Stdout.Write(report.JSON())
	os.Stderr.WriteString(report.Lines(instance.ProcessLanguage(os.Environ())))
	if !report.Passed() {
		return 78
	}
	return 0
}

func strictLaunch(args []string) int {
	if strictcheck.CheckCommand(args) {
		return strictCheck()
	}
	refuse := func(code strictcheck.Code) int {
		os.Stderr.WriteString(strictcheck.Refusal(instance.ProcessLanguage(os.Environ()), code) + "\n")
		return 78
	}
	ready, code := strictcheck.Preflight(strictHost())
	if code != strictcheck.OK {
		return refuse(code)
	}
	data, project, raw := ready.Data, ready.Project, ready.Config
	// A signal cancels the start; the carrier then exits as a process ended by it would.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var interrupted atomic.Int32
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGTERM, syscall.SIGINT)
	defer signal.Stop(signals)
	interruptedExit := func() int { return int(interrupted.Load()) }
	go func() {
		select {
		case received := <-signals:
			interrupted.Store(int32(strictcheck.SignalExit(received)))
			cancel()
		case <-ctx.Done():
		}
	}()
	receipt, ok := strictReceiptIdentity()
	if !ok {
		return refuse(strictcheck.RuntimeReceipt)
	}
	source, err := strictSource(strictRuntime)
	if err != nil {
		return refuse(strictcheck.RuntimeArchive)
	}
	defer source.Close()
	archive, err := capsule.Snapshot(source, receipt.SHA256, receipt.Size, receipt.Limits)
	// Snapshot owns a separate sealed backing. Do not retain the full temporary
	// input for the lifetime of every public launcher.
	source.Close()
	if err != nil {
		return refuse(strictcheck.RuntimeArchive)
	}
	defer archive.Close()
	executable, err := strictSource(strictBootstrap)
	if err != nil {
		return refuse(strictcheck.BootstrapImage)
	}
	defer executable.Close()
	image, err := immutable.Seal(executable, sha256.Sum256(strictBootstrap), int64(len(strictBootstrap)))
	if err != nil {
		return refuse(strictcheck.BootstrapImage)
	}
	defer image.Close()
	lang := "en"
	if os.Getenv("SEPIA_LANGUAGE") == "fr" {
		lang = "fr"
	}
	resolved, err := delegation.Resolve(ctx, raw)
	if err != nil {
		if ctx.Err() != nil {
			return interruptedExit()
		}
		if _, shape := delegation.Classify(raw); shape != nil {
			return refuse(strictcheck.ConfigSchema)
		}
		return refuse(strictcheck.CgroupDelegation)
	}
	packet := bootstrap.Packet{Data: data, Project: project, Language: lang, Args: args, Configuration: resolved, InitSHA256: receipt.InitSHA256, InitSize: receipt.InitSize}
	if err := bootstrap.Start(ctx, image, archive, packet, os.Stdin, os.Stdout, os.Stderr); err != nil {
		if ctx.Err() != nil {
			return interruptedExit()
		}
		if code := bootstrap.FailureExit(err); code != 0 {
			return code
		}
		if code := strictcheck.ResultExit(bootstrap.HeadlessExit(err)); code != 0 {
			return code
		}
		return refuse(strictcheck.BootstrapFailed)
	}
	return 0
}
