//go:build linux && amd64

package product

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/sessiond"
	"strings"
	"testing"
	"time"
)

func TestProductControllerRejectsInvalidAuthorities(t *testing.T) {
	root := t.TempDir()
	if err := os.Chmod(root, 0700); err != nil {
		t.Fatal(err)
	}
	dir, err := os.Open(root)
	if err != nil {
		t.Fatal(err)
	}
	defer dir.Close()
	file, err := os.CreateTemp(root, "public-")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	spec := Spec{Vault: &sessiond.Vault{}, Runtime: &capsule.Archive{}, InitImage: &immutable.Executable{}, Parent: dir, Source: dir, Settings: file, Broker: dir, Language: "en", Limit: time.Second}
	if !validSpec(spec) {
		t.Fatal("valid host authorities refused")
	}
	for _, change := range []func(*Spec){func(s *Spec) { s.Vault = nil }, func(s *Spec) { s.Runtime = nil }, func(s *Spec) { s.InitImage = nil }, func(s *Spec) { s.Parent = nil }, func(s *Spec) { s.Source = nil }, func(s *Spec) { s.Settings = nil }, func(s *Spec) { s.Broker = nil }, func(s *Spec) { s.Language = "" }, func(s *Spec) { s.Limit = 0 }, func(s *Spec) { s.Limit = 25 * time.Hour }, func(s *Spec) { s.Args = make([]string, 129) }, func(s *Spec) { s.Args = []string{"bad\x00argument"} }, func(s *Spec) { s.Args = []string{strings.Repeat("x", 1<<20+1)} }, func(s *Spec) { s.Source = file }, func(s *Spec) { s.Settings = dir }, func(s *Spec) { s.Broker = file }, func(s *Spec) { s.BrokerConfig = dir }} {
		bad := spec
		change(&bad)
		if validSpec(bad) {
			t.Fatal("invalid spec admitted")
		}
		if err := Run(context.Background(), bad); !errors.Is(err, sessiond.ErrUnsafe) {
			t.Fatalf("invalid spec ran: %v", err)
		}
	}
	if err := file.Truncate(1<<20 + 1); err != nil {
		t.Fatal(err)
	}
	if validSpec(spec) {
		t.Fatal("unbounded config")
	}
	file.Truncate(0)
	if err := os.Chmod(root, 0755); err != nil {
		t.Fatal(err)
	}
	if validSpec(spec) {
		t.Fatal("shared endpoint")
	}
	os.Chmod(root, 0700)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if !errors.Is(Run(ctx, spec), context.Canceled) {
		t.Fatal("cancelled controller ran")
	}
	if _, err := os.Stat(filepath.Join(root, "session.sock")); !os.IsNotExist(err) {
		t.Fatal("refusal created endpoint")
	}
}
