//go:build linux

package sandbox

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func baselineFixture(t *testing.T, files map[string]string) (*View, *Baseline, string) {
	t.Helper()
	source := private(t)
	target := private(t)
	for name, text := range files {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(source, name)), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(source, name), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Mkdir(filepath.Join(source, "empty"), 0700); err != nil {
		t.Fatal(err)
	}
	v, err := Capture(source, target, small)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { v.Close() })
	b, err := v.Baseline()
	if err != nil {
		_, reason := v.makeBaseline()
		t.Fatalf("baseline unavailable: %v; mint: %v", err, reason)
	}
	return v, b, target
}

func TestBaselineSurvivesFreshInodesWithoutRescanning(t *testing.T) {
	_, first, _ := baselineFixture(t, map[string]string{"a.ts": "export const a=1;", "nested/b.py": "b=1"})
	_, second, _ := baselineFixture(t, map[string]string{"nested/b.py": "b=1", "a.ts": "export const a=1;"})
	if first.Identity() != second.Identity() || len(first.Identity()) != 64 {
		t.Fatal("unstable content identity")
	}
	if first.revisions["a.ts"].Ino == second.revisions["a.ts"].Ino {
		t.Fatal("fixture did not remap")
	}
	entries := first.Entries()
	if len(entries) != 5 || entries[0].Path != "." {
		t.Fatalf("incomplete inventory: %d", len(entries))
	}
	entries[1].SHA256 = "forged"
	entries[1].Path = "missing"
	if first.Entries()[1].Path == "missing" {
		t.Fatal("mutable baseline")
	}
	if err := first.Verify(); err != nil {
		t.Fatal(err)
	}
}

func TestBaselineIdentityIncludesNamespaceContentAndModes(t *testing.T) {
	_, original, _ := baselineFixture(t, map[string]string{"a.ts": "same"})
	for _, files := range []map[string]string{{"a.ts": "else"}, {"b.ts": "same"}, {"a.ts": "same", "new.ts": ""}} {
		_, other, _ := baselineFixture(t, files)
		if original.Identity() == other.Identity() {
			t.Fatal("identity collision")
		}
	}
	v, _, target := baselineFixture(t, map[string]string{"a.ts": "same"})
	if err := os.Chmod(filepath.Join(target, "a.ts"), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Baseline(); err == nil {
		t.Fatal("reminted after exposure")
	}
	fresh, err := Capture(target, private(t), small)
	if err != nil {
		t.Fatal(err)
	}
	defer fresh.Close()
	changed, err := fresh.Baseline()
	if err != nil {
		t.Fatal(err)
	}
	if original.Identity() == changed.Identity() {
		t.Fatal("mode missing")
	}
	if err := os.Remove(filepath.Join(target, "empty")); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Baseline(); err == nil {
		t.Fatal("missing captured directory")
	}
}

func TestBaselineRefusesChangedLiveNamespace(t *testing.T) {
	changes := map[string]func(string) error{
		"new root":          func(p string) error { return os.WriteFile(filepath.Join(p, "new.ts"), []byte("new"), 0600) },
		"new descendant":    func(p string) error { return os.WriteFile(filepath.Join(p, "empty/new.ts"), []byte("new"), 0600) },
		"rewrite same size": func(p string) error { return os.WriteFile(filepath.Join(p, "a.ts"), []byte("else"), 0600) },
		"remove":            func(p string) error { return os.Remove(filepath.Join(p, "a.ts")) },
		"mode":              func(p string) error { return os.Chmod(filepath.Join(p, "a.ts"), 0000) },
		"link": func(p string) error {
			if e := os.Remove(filepath.Join(p, "a.ts")); e != nil {
				return e
			}
			return os.Symlink("empty", filepath.Join(p, "a.ts"))
		},
		"rename dir": func(p string) error { return os.Rename(filepath.Join(p, "empty"), filepath.Join(p, "other")) },
	}
	for name, change := range changes {
		t.Run(name, func(t *testing.T) {
			_, b, target := baselineFixture(t, map[string]string{"a.ts": "same"})
			if err := change(target); err != nil {
				t.Fatal(err)
			}
			if !errors.Is(b.Verify(), ErrWorkspaceChanged) {
				t.Fatal("changed baseline accepted")
			}
		})
	}
	if (&Baseline{}).Verify() == nil {
		t.Fatal("unminted baseline")
	}
}

func TestBaselineBoundsAndUnsafeNames(t *testing.T) {
	if _, err := (*View)(nil).Baseline(); err == nil {
		t.Fatal("nil view")
	}
	v, _, _ := baselineFixture(t, map[string]string{"a.ts": "same"})
	for _, name := range []string{string([]byte{0xff}), "bad\\name", strings.Repeat("a", 4097)} {
		v.entries[name] = Entry{}
		if _, err := v.makeBaseline(); err == nil {
			t.Fatal("unsupported name")
		}
		delete(v.entries, name)
	}
	original := v.entries
	v.entries = make(map[string]Entry)
	if _, err := v.makeBaseline(); err == nil {
		t.Fatal("empty inventory")
	}
	for i := 0; i <= baselineEntries; i++ {
		v.entries[strings.Repeat("x", i%128)+string(rune(i+1))] = Entry{}
	}
	if _, err := v.makeBaseline(); err == nil {
		t.Fatal("entry budget")
	}
	v.entries = original
}

func TestBaselineEventSurvivesMatchingMetadataAndRepeatedChecks(t *testing.T) {
	_, b, target := baselineFixture(t, map[string]string{"a.ts": "same"})
	if err := os.WriteFile(filepath.Join(target, "empty/new.ts"), []byte("new"), 0600); err != nil {
		t.Fatal(err)
	}
	// Model a metadata clock collision independently of this filesystem's clock.
	// Only the private test can alter recorded revisions; product callers cannot.
	for name := range b.revisions {
		info, err := b.view.root.Lstat(name)
		if err != nil {
			t.Fatal(err)
		}
		stat := *info.Sys().(*syscall.Stat_t)
		stat.Atim = syscall.Timespec{}
		b.revisions[name] = stat
	}
	for i := 0; i < 2; i++ {
		if b.Verify() == nil {
			t.Fatal("event consumed without permanent invalidation")
		}
	}
}

func TestBaselineRejectsRestoredMtimeAndClosedView(t *testing.T) {
	v, b, target := baselineFixture(t, map[string]string{"a.ts": "same"})
	name := filepath.Join(target, "a.ts")
	before, err := os.Stat(name)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(name, []byte("else"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(name, time.Now(), before.ModTime()); err != nil {
		t.Fatal(err)
	}
	if b.Verify() == nil {
		t.Fatal("mtime restoration accepted")
	}
	if _, err := v.Baseline(); err == nil {
		t.Fatal("reminted dirty baseline")
	}
	clean, base, _ := baselineFixture(t, map[string]string{"a.ts": "same"})
	if err := clean.Close(); err != nil {
		t.Fatal(err)
	}
	if base.Verify() == nil {
		t.Fatal("closed view accepted")
	}
}

func TestBaselineUnsupportedNamesPreserveCapturedFiles(t *testing.T) {
	for _, name := range []string{"back\\slash.ts", string([]byte{0xff}) + ".ts"} {
		source, target := private(t), private(t)
		if err := os.WriteFile(filepath.Join(source, name), []byte("source"), 0600); err != nil {
			t.Fatal(err)
		}
		v, err := Capture(source, target, small)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := v.Baseline(); err == nil {
			t.Fatal("unsupported name admitted")
		}
		body, err := os.ReadFile(filepath.Join(target, name))
		if err != nil || string(body) != "source" {
			t.Fatal("acceleration changed capture")
		}
		v.Close()
	}
}

func TestBaselineSharedMappingFreshnessWitness(t *testing.T) {
	_, b, target := baselineFixture(t, map[string]string{"a.ts": "same"})
	f, err := os.OpenFile(filepath.Join(target, "a.ts"), os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	data, err := syscall.Mmap(int(f.Fd()), 0, 4, syscall.PROT_READ|syscall.PROT_WRITE, syscall.MAP_SHARED)
	if err != nil {
		t.Fatal(err)
	}
	data[0] = 'n'
	if err := syscall.Munmap(data); err != nil {
		t.Fatal(err)
	}
	t.Logf("shared mapping rejected by native metadata/events: %t", b.Verify() != nil)
}

func TestBaselineContentRefusesSharedMappingWithMatchingMetadata(t *testing.T) {
	_, b, target := baselineFixture(t, map[string]string{"a.ts": "same"})
	if err := b.VerifyContent([]string{"a.ts"}); err != nil {
		t.Fatal(err)
	}
	f, err := os.OpenFile(filepath.Join(target, "a.ts"), os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	data, err := syscall.Mmap(int(f.Fd()), 0, 4, syscall.PROT_READ|syscall.PROT_WRITE, syscall.MAP_SHARED)
	if err != nil {
		t.Fatal(err)
	}
	data[0] = 'n'
	if err := syscall.Munmap(data); err != nil {
		t.Fatal(err)
	}
	// Deliberately model colliding clocks. inotify does not cover mmap writes;
	// the content check must reject without help from the metadata check.
	for name := range b.revisions {
		info, err := b.view.root.Lstat(name)
		if err != nil {
			t.Fatal(err)
		}
		stat := *info.Sys().(*syscall.Stat_t)
		stat.Atim = syscall.Timespec{}
		b.revisions[name] = stat
	}
	if err := b.Verify(); err != nil {
		t.Fatalf("fixture did not isolate mmap content: %v", err)
	}
	if b.VerifyContent([]string{"a.ts"}) == nil {
		t.Fatal("changed mapped bytes accepted")
	}
	for _, names := range [][]string{{"absent.ts"}, {"empty"}, {"a.ts", "a.ts"}, {"a.ts", "a.ts", "a.ts", "a.ts"}} {
		if b.VerifyContent(names) == nil {
			t.Fatal("invalid content selection")
		}
	}
}

func TestBaselineCopiesShareOneWatcherInvalidation(t *testing.T) {
	_, b, target := baselineFixture(t, map[string]string{"a.ts": "same"})
	copy := *b
	if err := os.WriteFile(filepath.Join(target, "new.ts"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	for name := range b.revisions {
		info, err := b.view.root.Lstat(name)
		if err != nil {
			t.Fatal(err)
		}
		stat := *info.Sys().(*syscall.Stat_t)
		stat.Atim = syscall.Timespec{}
		b.revisions[name] = stat
	}
	if copy.Verify() == nil || b.Verify() == nil {
		t.Fatal("copied handle lost invalidation")
	}
}

func TestBaselineSerializedBudgetOnlyDisablesAcceleration(t *testing.T) {
	source, target := private(t), private(t)
	directory := strings.TrimSuffix(strings.Repeat(strings.Repeat("d", 240)+"/", 10), "/")
	if err := os.MkdirAll(filepath.Join(source, directory), 0700); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 7000; i++ {
		if err := os.WriteFile(filepath.Join(source, directory, fmt.Sprintf("%04d.ts", i)), nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	v, err := Capture(source, target, Limits{Entries: 8000, Bytes: 8, Depth: 16})
	if err != nil {
		t.Fatal(err)
	}
	defer v.Close()
	if _, err := v.Baseline(); err == nil {
		t.Fatal("oversized baseline")
	}
	if _, err := v.makeBaseline(); !errors.Is(err, ErrWorkspaceLimit) {
		t.Fatalf("unexpected bound failure: %v", err)
	}
	if len(v.Entries()) != 7011 {
		t.Fatal("capture lost files")
	}
	if _, err := os.Stat(filepath.Join(target, directory, "6999.ts")); err != nil {
		t.Fatal(err)
	}
}
func TestBaselineDirectoryWatchBudgetOnlyDisablesAcceleration(t *testing.T) {
	source, target := private(t), private(t)
	for i := 0; i < 8192; i++ {
		if err := os.Mkdir(filepath.Join(source, fmt.Sprint(i)), 0700); err != nil {
			t.Fatal(err)
		}
	}
	v, err := Capture(source, target, Limits{Entries: 9000, Bytes: 8, Depth: 4})
	if err != nil {
		t.Fatal(err)
	}
	defer v.Close()
	if _, err := v.Baseline(); err == nil {
		t.Fatal("unbounded native watches")
	}
	if _, err := v.makeBaseline(); !errors.Is(err, ErrWorkspaceLimit) {
		t.Fatalf("unexpected watch limit: %v", err)
	}
	if len(v.Entries()) != 8193 {
		t.Fatal("capture lost directories")
	}
}
