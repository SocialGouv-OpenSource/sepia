//go:build linux && amd64

package resource

import (
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func TestResourceReceiptRequiresExactEmptyLeaf(t *testing.T) {
	parent := os.Getenv("SEPIA_TEST_CGROUP")
	if parent == "" {
		t.Skip("owned cgroup required")
	}
	held, e := os.Open(parent)
	if e != nil {
		t.Fatal(e)
	}
	defer held.Close()
	group, e := New(held, "receipt-test", budget)
	if e != nil {
		t.Fatal(e)
	}
	defer group.Close()
	body, e := group.Receipt()
	if e != nil {
		t.Fatal(e)
	}
	var original Receipt
	if json.Unmarshal(body, &original) != nil {
		t.Fatal("receipt")
	}
	for _, kind := range []string{"version", "inode", "device", "name", "path", "oversize", "invalid"} {
		proof := original
		name := "receipt-test"
		switch kind {
		case "version":
			proof.Version = 2
		case "inode":
			proof.Inode++
		case "device":
			proof.Device++
		case "name":
			name = "foreign"
		case "path":
			proof.Path += "/../receipt-test"
		}
		data, _ := json.Marshal(proof)
		if kind == "oversize" {
			data = append(data, make([]byte, 4097)...)
		}
		if kind == "invalid" {
			data = []byte("!")
		}
		if Reconcile(data, name) == nil {
			t.Fatal("invalid receipt accepted", kind)
		}
	}
	child := exec.Command("/bin/sleep", "10")
	child.Env = []string{}
	if e = group.Start(child, (*exec.Cmd).Start); e != nil {
		t.Fatal(e)
	}
	defer child.Process.Kill()
	if e = Reconcile(body, "receipt-test"); !errors.Is(e, ErrBusy) {
		t.Fatal("populated leaf reconciled")
	}
	if e = group.KillAll(); e != nil {
		t.Fatal(e)
	}
	done := make(chan error, 1)
	go func() { done <- child.Wait() }()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("native kill did not settle the child")
	}
	if e = Reconcile(body, "receipt-test"); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(filepath.Join(parent, "receipt-test")); !os.IsNotExist(e) {
		t.Fatal("leaf remains", e)
	}
	if e = Reconcile(body, "receipt-test"); e != nil {
		t.Fatal("absence not reconciled", e)
	}
}
