//go:build linux && amd64

package product

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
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
	for _, change := range []func(*Spec){func(s *Spec) { s.Vault = nil }, func(s *Spec) { s.Runtime = nil }, func(s *Spec) { s.InitImage = nil }, func(s *Spec) { s.Parent = nil }, func(s *Spec) { s.Source = nil }, func(s *Spec) { s.Settings = nil }, func(s *Spec) { s.Broker = nil }, func(s *Spec) { s.Language = "" }, func(s *Spec) { s.Limit = 0 }, func(s *Spec) { s.Limit = 25 * time.Hour }, func(s *Spec) { s.Args = make([]string, 129) }, func(s *Spec) { s.Args = []string{"bad\x00argument"} }, func(s *Spec) { s.Args = []string{strings.Repeat("x", 1<<20+1)} }, func(s *Spec) { s.Source = file }, func(s *Spec) { s.Settings = dir }, func(s *Spec) { s.Broker = file }, func(s *Spec) { s.BrokerConfig = dir }, func(s *Spec) { s.Profiles = dir }} {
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

func TestProfileMountIsReadonlyAndUsesItsOwnDescriptor(t *testing.T) {
	profile, err := os.CreateTemp(t.TempDir(), "profile-")
	if err != nil {
		t.Fatal(err)
	}
	defer profile.Close()
	trailer := []string{"--chdir", "/project", "--", "/node", "/pi"}
	for _, count := range []int{5, 6} {
		files := make([]*os.File, count)
		args := append([]string{"--clearenv"}, trailer...)
		mounted, passed := profileMount(args, files, profile)
		expected := append([]string{"--clearenv", "--ro-bind-data", fmt.Sprint(3 + count), "/agent/sepia/profiles.json"}, trailer...)
		if !reflect.DeepEqual(mounted, expected) || len(passed) != count+1 || passed[count] != profile {
			t.Fatal("profile descriptor or readonly mount changed")
		}
		empty, unchanged := profileMount(args, files, nil)
		if !reflect.DeepEqual(empty, args) || len(unchanged) != count {
			t.Fatal("absent profile changed descriptors")
		}
	}
}

func TestProductRuntimeAccountsForPageAndDirectoryAllocation(t *testing.T) {
	// The qualified multilingual image occupies563216384bytes in regular pages,
	// despite487934642logicalbytes; the old512MiBmount cannot contain it.
	budget, e := runtimeBudget(487934642, 28935)
	if e != nil || budget < 563216384 || budget > 768<<20 {
		t.Fatalf("release cannot fit: %d %v", budget, e)
	}
	for _, v := range []struct {
		data    int64
		entries int
	}{{700 << 20, 30000}, {769 << 20, 1}, {1, 1<<20 + 1}, {-1, 1}, {1, -1}} {
		if _, e := runtimeBudget(v.data, v.entries); !errors.Is(e, sessiond.ErrCapacity) {
			t.Fatalf("unsafe footprint accepted: %+v %v", v, e)
		}
	}
}
