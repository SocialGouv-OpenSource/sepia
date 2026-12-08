//go:build linux && amd64

package sessiond

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"testing"
	"time"

	"sepia/carrier/sandbox"
)

func catalogFixture(t *testing.T, owner uint32) (*WorkspaceRun, string) {
	t.Helper()
	source, target := vault(t), vault(t)
	must(t, os.WriteFile(filepath.Join(source, "a.ts"), []byte("const a=1;"), 0600))
	view, err := sandbox.Capture(source, target, provisionLimits().Workspace)
	must(t, err)
	t.Cleanup(func() { view.Close() })
	var nonce [32]byte
	_, err = rand.Read(nonce[:])
	must(t, err)
	address := "\x00sepia-catalog-test-" + hex.EncodeToString(nonce[:])
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: address, Net: "unix"})
	must(t, err)
	w := &WorkspaceRun{catalog: view, limits: provisionLimits().Workspace}
	server := w.serveCatalog(listener, owner)
	t.Cleanup(func() { server.Close() })
	return w, address
}
func catalogCall(address string, request any) (catalogReply, error) {
	var reply catalogReply
	connection, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: address, Net: "unix"})
	if err != nil {
		return reply, err
	}
	defer connection.Close()
	connection.SetDeadline(time.Now().Add(2 * time.Second))
	if err = json.NewEncoder(connection).Encode(request); err != nil {
		return reply, err
	}
	connection.CloseWrite()
	err = json.NewDecoder(connection).Decode(&reply)
	return reply, err
}
func TestCatalogEndpointRequiresKernelOwner(t *testing.T) {
	_, address := catalogFixture(t, uint32(os.Getuid()))
	reply, err := catalogCall(address, catalogRequest{Action: "manifest"})
	must(t, err)
	if !reply.Available || len(reply.Entries) != 2 {
		t.Fatal("valid owner cannot read manifest")
	}
	// The test changes the required owner, not the kernel credentials of its
	// client. A real accepted socket must fail the foreign-uid predicate.
	_, foreign := catalogFixture(t, uint32(os.Getuid()+1))
	reply, _ = catalogCall(foreign, catalogRequest{Action: "manifest"})
	if reply.Available {
		t.Fatal("foreign kernel owner admitted")
	}
}
func TestCatalogEndpointRefusesReapedOwnerAndChangedContent(t *testing.T) {
	w, address := catalogFixture(t, uint32(os.Getuid()))
	reply, err := catalogCall(address, catalogRequest{Action: "manifest"})
	must(t, err)
	checked, err := catalogCall(address, catalogRequest{Action: "verify", Identity: reply.Identity, Files: []string{"a.ts"}})
	must(t, err)
	if !checked.Available {
		t.Fatal("valid content rejected")
	}
	w.catalogStopped.Store(true)
	reply, err = catalogCall(address, catalogRequest{Action: "manifest"})
	must(t, err)
	if reply.Available {
		t.Fatal("reaped owner still serves baseline")
	}
}
func TestCatalogOptionalProofFailurePreservesWorkspaceCapture(t *testing.T) {
	if os.Getenv("SEPIA_CATALOG_BAD_PROOF_HELPER") == "1" {
		must(t, syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, ""))
		must(t, syscall.Mount("catalog-test", "/tmp", "tmpfs", syscall.MS_NOSUID|syscall.MS_NODEV, "mode=0700,size=65536,nr_inodes=8"))
		must(t, os.WriteFile("/tmp/created", []byte("kept"), 0600))
		root, err := os.Open("/tmp")
		must(t, err)
		defer root.Close()
		proof, err := os.Open("/tmp/created")
		must(t, err)
		defer proof.Close()
		must(t, syscall.Sendmsg(3, []byte{2}, syscall.UnixRights(int(root.Fd()), int(root.Fd()), int(proof.Fd())), nil, 0))
		return
	}
	_, lease, w := preparedWorkspace(t)
	must(t, w.EnableCatalog())
	seed, err := w.Seed()
	must(t, err)
	defer seed.Close()
	channel, err := w.transfer(lease, seed)
	must(t, err)
	binary, err := os.Executable()
	must(t, err)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	child := exec.CommandContext(ctx, binary, "-test.run=^TestCatalogOptionalProofFailurePreservesWorkspaceCapture$")
	child.Env = []string{"SEPIA_CATALOG_BAD_PROOF_HELPER=1", "GOMAXPROCS=2"}
	child.ExtraFiles = []*os.File{channel}
	child.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS, UidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}}, GidMappingsEnableSetgroups: false}
	output, err := child.CombinedOutput()
	if err != nil {
		t.Fatalf("own helper: %v %s", err, output)
	}
	must(t, w.ReceiveCatalog(ctx))
	if w.catalog != nil {
		t.Fatal("malformed proof admitted")
	}
	must(t, w.checkpoint(true))
	body, err := w.root.ReadFile("current/created")
	must(t, err)
	if string(body) != "kept" {
		t.Fatal("optional proof discarded owned workspace")
	}
}

func TestCatalogTransferCrossesInitUserNamespaceAndPreservesCapture(t *testing.T) {
	if os.Getenv("SEPIA_CATALOG_INIT_HELPER") == "1" {
		must(t, syscall.Mount("", "/", "", syscall.MS_REC|syscall.MS_PRIVATE, ""))
		must(t, syscall.Mount("catalog-test", "/tmp", "tmpfs", syscall.MS_NOSUID|syscall.MS_NODEV, "mode=0700,size=1048576,nr_inodes=64"))
		must(t, os.Mkdir("/tmp/source", 0700))
		must(t, os.Mkdir("/tmp/view", 0700))
		must(t, os.WriteFile("/tmp/source/a.ts", []byte("const a=1;"), 0600))
		view, err := sandbox.Capture("/tmp/source", "/tmp/view", provisionLimits().Workspace)
		must(t, err)
		defer view.Close()
		mounted, err := view.Directory()
		must(t, err)
		defer mounted.Close()
		channel := os.NewFile(3, "owned-test-channel")
		defer channel.Close()
		must(t, sendWorkspace(channel, mounted, view, true))
		life := os.NewFile(4, "owned-life")
		defer life.Close()
		var one [1]byte
		life.Read(one[:])
		return
	}
	_, lease, w := preparedWorkspace(t)
	must(t, w.EnableCatalog())
	seed, err := w.Seed()
	must(t, err)
	defer seed.Close()
	channel, err := w.transfer(lease, seed)
	must(t, err)
	binary, err := os.Executable()
	must(t, err)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	child := exec.CommandContext(ctx, binary, "-test.run=^TestCatalogTransferCrossesInitUserNamespaceAndPreservesCapture$")
	child.Env = []string{"SEPIA_CATALOG_INIT_HELPER=1", "GOMAXPROCS=2"}
	lifeRead, lifeWrite, err := os.Pipe()
	must(t, err)
	defer lifeRead.Close()
	defer lifeWrite.Close()
	child.ExtraFiles = []*os.File{channel, lifeRead}
	child.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS, UidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{ContainerID: 0, HostID: os.Getgid(), Size: 1}}, GidMappingsEnableSetgroups: false}
	must(t, child.Start())
	defer func() { child.Process.Kill(); child.Wait() }()
	must(t, w.ReceiveCatalog(ctx))
	if w.catalog == nil {
		t.Fatal("trusted init proof did not survive uid mapping")
	}
	baseline, err := w.catalog.Baseline()
	must(t, err)
	must(t, baseline.VerifyContent([]string{"a.ts"}))
	lifeWrite.Close()
	must(t, child.Wait())
	must(t, w.checkpoint(true))
	body, err := w.root.ReadFile("current/a.ts")
	must(t, err)
	if string(body) != "const a=1;" {
		t.Fatal("workspace not preserved")
	}
}
