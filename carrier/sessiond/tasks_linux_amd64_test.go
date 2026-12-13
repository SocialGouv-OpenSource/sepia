//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFreshTaskAdmissionNeverAdoptsExistingSlot(t *testing.T) {
	sessionA := "task-" + strings.Repeat("a", 59)
	sessionB := "task-" + strings.Repeat("b", 59)
	root := vault(t)
	v, e := OpenVault(root, provisionLimits())
	must(t, e)
	defer v.Close()
	lease, _, e := v.AcquireFresh(sessionA)
	must(t, e)
	if other, _, e := v.AcquireFresh(sessionA); other != nil || !errors.Is(e, ErrBusy) {
		t.Fatalf("active attempt adopted: %v", e)
	}
	must(t, lease.Close())
	if other, _, e := v.AcquireFresh(sessionA); other != nil || !errors.Is(e, ErrBusy) {
		t.Fatalf("finished attempt adopted: %v", e)
	}
	// Ordinary sessions may not adopt even incomplete task reservations.
	if _, e = v.Acquire(sessionA); !errors.Is(e, ErrUnsafe) {
		t.Fatal("ordinary session adopted task", e)
	}
	must(t, os.Mkdir(filepath.Join(root, "slots", sessionB), 0700))
	if other, _, e := v.AcquireFresh(sessionB); other != nil || !errors.Is(e, ErrBusy) {
		t.Fatalf("empty failed attempt adopted: %v", e)
	}
	if other, _, e := v.AcquireFresh("task-" + strings.Repeat("c", 59)); other != nil || !errors.Is(e, ErrCapacity) {
		t.Fatalf("global capacity ignored: %v", e)
	}
	seen, e := v.Manage(context.Background(), "inspect", sessionA, "")
	must(t, e)
	_, e = v.Manage(context.Background(), "release", sessionA, seen.Reservations[0].Revision)
	must(t, e)
	if other, _, e := v.AcquireFresh(sessionA); other != nil || !errors.Is(e, ErrBusy) {
		t.Fatal("archived attempt adopted", e)
	}

}

func TestTaskWorkspaceBindingRefusesSessionModeAndGit(t *testing.T) {
	sessionA := "task-" + strings.Repeat("a", 59)
	v, e := OpenVault(vault(t), provisionLimits())
	must(t, e)
	defer v.Close()
	source := vault(t)
	must(t, os.WriteFile(filepath.Join(source, "code"), []byte("original"), 0600))
	must(t, os.WriteFile(filepath.Join(source, ".git"), []byte("gitdir: /host/common"), 0600))
	held, e := os.Open(source)
	must(t, e)
	defer held.Close()
	ordinary, e := v.Acquire("ordinary-session")
	must(t, e)
	if _, e := ordinary.PrepareTaskWorkspace(held, []string{"code"}, ""); !errors.Is(e, ErrUnsafe) {
		t.Fatal("task API admitted an ordinary lease with an empty key", e)
	}
	_, e = ordinary.PrepareWorkspace(held, []string{"code"})
	must(t, e)
	must(t, ordinary.Close())
	lease, _, e := v.AcquireFresh(sessionA)
	must(t, e)
	key := sessionA
	if _, e := lease.PrepareWorkspace(held, []string{"code"}); !errors.Is(e, ErrUnsafe) {
		t.Fatal("ordinary mode initialized a task lease", e)
	}
	if _, e := lease.PrepareTaskWorkspace(held, []string{"code"}, "task-"+strings.Repeat("b", 59)); !errors.Is(e, ErrUnsafe) {
		t.Fatal("foreign key initialized task lease", e)
	}

	for _, selection := range [][]string{{".git"}, {"nested/.git/config"}} {
		if _, e := lease.PrepareTaskWorkspace(held, selection, key); !errors.Is(e, ErrUnsafe) {
			t.Fatal("Git metadata admitted", e)
		}
	}
	for _, bad := range []string{"", "task-" + strings.Repeat("g", 59), "task-" + strings.Repeat("a", 58)} {
		if _, e := lease.PrepareTaskWorkspace(held, []string{"code"}, bad); !errors.Is(e, ErrUnsafe) {
			t.Fatal("invalid task binding", e)
		}
	}
	_, e = lease.PrepareTaskWorkspace(held, []string{"code"}, key)
	must(t, e)
	must(t, lease.Close())
	for _, task := range []string{"", "task-" + strings.Repeat("b", 59)} {
		lease, _, e = v.acquire(sessionA, false)
		must(t, e)
		if task == "" {
			_, e = lease.PrepareWorkspace(held, []string{"code"})
		} else {
			_, e = lease.PrepareTaskWorkspace(held, []string{"code"}, task)
		}
		expected := ErrUnsafe
		if task == "" {
			expected = ErrRecovery
		} // The persisted binding refuses ordinary resume.
		if !errors.Is(e, expected) {
			t.Fatalf("wrong refusal for mismatched mode/attempt: %q %v", task, e)
		}
		must(t, lease.Close())
	}
	seen, e := v.Manage(context.Background(), "inspect", sessionA, "")
	must(t, e)
	if seen.Reservations[0].State != "idle" {
		t.Fatal(seen)
	}
}
