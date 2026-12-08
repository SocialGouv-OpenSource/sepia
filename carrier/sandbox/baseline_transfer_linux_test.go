//go:build linux

package sandbox

import (
	"encoding/json"
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestBaselineTransferKeepsOneOwnerAndOriginalRevisions(t *testing.T) {
	v, b, target := baselineFixture(t, map[string]string{"a.ts": "same"})
	mounted, err := v.Directory()
	if err != nil {
		t.Fatal(err)
	}
	defer mounted.Close()
	proof, watch, err := b.Export()
	if err != nil {
		t.Fatal(err)
	}
	if b.Verify() == nil {
		t.Fatal("sender still owns event consumption")
	}
	if err := v.Close(); err != nil {
		t.Fatal(err)
	}
	received, err := ImportBaseline(mounted, watch, proof)
	if err != nil {
		t.Fatal(err)
	}
	defer received.Close()
	next, err := received.Baseline()
	if err != nil {
		t.Fatal(err)
	}
	if next.Identity() != b.Identity() {
		t.Fatal("changed content binding")
	}
	if err := next.VerifyContent([]string{"a.ts"}); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "new.ts"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if next.Verify() == nil {
		t.Fatal("transfer lost event")
	}
}
func TestBaselineTransferRefusesQueuedChangesWithoutReminting(t *testing.T) {
	v, b, target := baselineFixture(t, map[string]string{"a.ts": "same"})
	mounted, err := v.Directory()
	if err != nil {
		t.Fatal(err)
	}
	defer mounted.Close()
	proof, watch, err := b.Export()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "new.ts"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if received, err := ImportBaseline(mounted, watch, proof); err == nil {
		received.Close()
		t.Fatal("queued event lost at import")
	}
}
func TestBaselineTransferRejectsMalformedPrivateProof(t *testing.T) {
	for _, change := range []func(*baselineProof){func(p *baselineProof) { p.Version = 3 }, func(p *baselineProof) { p.Identity = "forged" }, func(p *baselineProof) { p.Entries[1].Path = "../outside" }, func(p *baselineProof) { p.Revisions[1].Stat.Ino++ }, func(p *baselineProof) { p.Entries = p.Entries[1:] }, func(p *baselineProof) { p.Entries[1].SHA256 = "bad" }} {
		v, b, _ := baselineFixture(t, map[string]string{"a.ts": "same"})
		mounted, err := v.Directory()
		if err != nil {
			t.Fatal(err)
		}
		data, watch, err := b.Export()
		if err != nil {
			t.Fatal(err)
		}
		var proof baselineProof
		if err := json.Unmarshal(data, &proof); err != nil {
			t.Fatal(err)
		}
		change(&proof)
		data, err = json.Marshal(proof)
		if err != nil {
			t.Fatal(err)
		}
		if received, err := ImportBaseline(mounted, watch, data); err == nil {
			received.Close()
			t.Fatal("malformed proof accepted")
		}
		mounted.Close()
	}
	v, b, _ := baselineFixture(t, map[string]string{"a.ts": "same"})
	mounted, err := v.Directory()
	if err != nil {
		t.Fatal(err)
	}
	defer mounted.Close()
	data, watch, err := b.Export()
	if err != nil {
		t.Fatal(err)
	}
	watch.Close()
	reader, writer, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	writer.Close()
	if received, err := ImportBaseline(mounted, reader, data); err == nil {
		received.Close()
		t.Fatal("foreign watch descriptor")
	}
	if _, _, err := b.Export(); err == nil {
		t.Fatal("second transfer")
	}
}
func TestBaselineTransferDescriptorClosesWithView(t *testing.T) {
	v, b, _ := baselineFixture(t, map[string]string{"a.ts": "same"})
	fd := b.watch.fd
	if err := v.Close(); err != nil {
		t.Fatal(err)
	}
	if _, _, errno := syscall.Syscall(syscall.SYS_FCNTL, uintptr(fd), syscall.F_GETFD, 0); errno != syscall.EBADF {
		t.Fatal("watch descriptor leaked")
	}
}
