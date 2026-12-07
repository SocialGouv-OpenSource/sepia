//go:build sepia_strict && linux && amd64

package main

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"sepia/carrier/bootstrap"
	"sepia/carrier/capsule"
	"sepia/carrier/delegation"
	"sepia/carrier/immutable"
	"sepia/carrier/instance"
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
func strictLaunch(args []string) int {
	refuse := func() int { os.Stderr.WriteString(instance.ProcessText("sandbox.unavailable", nil) + "\n"); return 78 }
	data, err := instance.DataRoot()
	if err != nil {
		return refuse()
	}
	data, err = filepath.EvalSymlinks(data)
	if err != nil || instance.PrivateFolder(data) != nil {
		return refuse()
	}
	project, err := os.Getwd()
	if err != nil {
		return refuse()
	}
	project, err = filepath.EvalSymlinks(project)
	if err != nil {
		return refuse()
	}
	// The mount used by the bootstrap must not hide an authority or the project.
	for _, name := range []string{data, project} {
		if !bootstrap.HostPathVisible(name) {
			return refuse()
		}
	}
	config, err := instance.OpenPrivate(filepath.Join(data, "sandbox.json"), os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK)
	if err != nil {
		return refuse()
	}
	info, err := config.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 1<<20 {
		config.Close()
		return refuse()
	}
	raw, err := io.ReadAll(io.LimitReader(config, 1<<20+1))
	config.Close()
	if err != nil || len(raw) > 1<<20 {
		return refuse()
	}
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer cancel()
	var receipt strictIdentity
	if json.Unmarshal(strictReceipt, &receipt) != nil || receipt.Size != int64(len(strictRuntime)) {
		return refuse()
	}
	source, err := strictSource(strictRuntime)
	if err != nil {
		return refuse()
	}
	defer source.Close()
	archive, err := capsule.Snapshot(source, receipt.SHA256, receipt.Size, receipt.Limits)
	// Snapshot owns a separate sealed backing. Do not retain the full temporary
	// input for the lifetime of every public launcher.
	source.Close()
	if err != nil {
		return refuse()
	}
	defer archive.Close()
	executable, err := strictSource(strictBootstrap)
	if err != nil {
		return refuse()
	}
	defer executable.Close()
	image, err := immutable.Seal(executable, sha256.Sum256(strictBootstrap), int64(len(strictBootstrap)))
	if err != nil {
		return refuse()
	}
	defer image.Close()
	lang := "en"
	if os.Getenv("SEPIA_LANGUAGE") == "fr" {
		lang = "fr"
	}
	raw, err = delegation.Resolve(ctx, raw)
	if err != nil {
		return refuse()
	}
	packet := bootstrap.Packet{Data: data, Project: project, Language: lang, Args: args, Configuration: raw, InitSHA256: receipt.InitSHA256, InitSize: receipt.InitSize}
	if err := bootstrap.Start(ctx, image, archive, packet, os.Stdin, os.Stdout, os.Stderr); err != nil {
		if ctx.Err() != nil {
			return 130
		}
		if code := bootstrap.FailureExit(err); code != 0 {
			return code
		}
		return refuse()
	}
	return 0
}
