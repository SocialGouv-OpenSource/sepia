//go:build linux && amd64

package isolation

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func probeBinary(t *testing.T) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "probe")
	cmd := exec.Command("go", "build", "-o", file, "../cmd/isolation-probe")
	cmd.Env = append(os.Environ(), "CGO_ENABLED=0", "GOENV=off", "GOPROXY=off")
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("build probe: %v\n%s", err, output)
	}
	return file
}

func TestPreflightRealNamespacesAndSeccomp(t *testing.T) {
	launcher, err := exec.LookPath("bwrap")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("SEPIA_SYNTHETIC_SECRET", "must-not-reach-probe")
	facts, err := Preflight(context.Background(), launcher, probeBinary(t))
	if err != nil {
		t.Fatalf("real Linux preflight: %v", err)
	}
	if len(facts.Namespaces) != 7 || !facts.MarkerDenied || !facts.NestedUserDenied || !facts.PrivateEnvironment || !facts.PrivateWritable || !facts.ProbeReadOnly || !facts.NoNewPrivileges || !facts.CapabilitiesDropped {
		t.Fatalf("incomplete evidence: %+v", facts)
	}
}

func TestPreflightRefusesMissingAndUnqualifiedExecutables(t *testing.T) {
	probe := probeBinary(t)
	launcher, err := exec.LookPath("bwrap")
	if err != nil {
		t.Fatal(err)
	}
	for _, paths := range [][2]string{{"/no-such-sepia-launcher", probe}, {launcher, "/no-such-probe"}, {"bwrap", probe}, {launcher, "relative-probe"}, {"/bin/true", probe}, {launcher, "/bin/true"}} {
		facts, err := Preflight(context.Background(), paths[0], paths[1])
		if !errors.Is(err, ErrUnavailable) || len(facts.Namespaces) != 0 {
			t.Fatalf("accepted missing/unqualified executable %q: %+v, %v", paths, facts, err)
		}
	}
}

func TestPreflightCancellationBeforeLaunch(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	start := time.Now()
	_, err := Preflight(ctx, "/bin/true", "/bin/true")
	if !errors.Is(err, context.Canceled) || time.Since(start) > time.Second {
		t.Fatalf("cancellation: %v", err)
	}
}

func TestPreflightRejectsIncompleteEvidence(t *testing.T) {
	parent := map[string]string{}
	valid := func() Facts {
		f := Facts{Namespaces: map[string]string{}, NoNewPrivileges: true, CapabilitiesDropped: true, MarkerDenied: true, NestedUserDenied: true, PrivateEnvironment: true, PrivateWritable: true, ProbeReadOnly: true}
		for i, name := range namespaceNames {
			parent[name] = fmt.Sprintf("%s:[%d]", name, 1000+i)
			f.Namespaces[name] = fmt.Sprintf("%s:[%d]", name, 2000+i)
		}
		return f
	}
	if err := validate(valid(), parent); err != nil {
		t.Fatal(err)
	}
	edits := map[string]func(*Facts){
		"no-new-privileges":     func(f *Facts) { f.NoNewPrivileges = false },
		"capabilities":          func(f *Facts) { f.CapabilitiesDropped = false },
		"seccomp-marker":        func(f *Facts) { f.MarkerDenied = false },
		"nested-user-namespace": func(f *Facts) { f.NestedUserDenied = false },
		"environment":           func(f *Facts) { f.PrivateEnvironment = false },
		"private-writes":        func(f *Facts) { f.PrivateWritable = false },
		"read-only-runtime":     func(f *Facts) { f.ProbeReadOnly = false },
		"namespace-count":       func(f *Facts) { delete(f.Namespaces, "pid") },
		"namespace-extra":       func(f *Facts) { f.Namespaces["unexpected"] = "unexpected:[123]" },
	}
	for _, name := range namespaceNames {
		edits["same-"+name] = func(f *Facts) { f.Namespaces[name] = parent[name] }
		edits["empty-"+name] = func(f *Facts) { f.Namespaces[name] = "" }
	}
	for name, edit := range edits {
		t.Run(name, func(t *testing.T) {
			f := valid()
			edit(&f)
			if !errors.Is(validate(f, parent), ErrUnavailable) {
				t.Fatalf("accepted incomplete evidence: %+v", f)
			}
		})
	}
}

func TestPreflightBoundsDiagnosticOutput(t *testing.T) {
	output := &boundedOutput{}
	if _, err := output.Write([]byte(strings.Repeat("x", 8192))); err != nil {
		t.Fatal(err)
	}
	if _, err := output.Write([]byte("x")); !errors.Is(err, ErrUnavailable) {
		t.Fatal("accepted excess diagnostic output")
	}
	if output.Len() != 8192 {
		t.Fatal("stored excess diagnostic output")
	}
}

func diagnosticScript(t *testing.T, body string) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "diagnostic")
	if err := os.WriteFile(file, []byte("#!/bin/sh\n"+body+"\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	return file
}

func TestPreflightRefusesMalformedDiagnostic(t *testing.T) {
	for _, body := range []string{"printf 'not-json'", `printf '{"unknown":true}'`, `printf '{} {}'`, "exit 78"} {
		_, err := Preflight(context.Background(), diagnosticScript(t, body), "/bin/true")
		if !errors.Is(err, ErrUnavailable) {
			t.Fatalf("accepted %q: %v", body, err)
		}
	}
}

func TestPreflightBoundsStalledLauncher(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	start := time.Now()
	_, err := Preflight(ctx, diagnosticScript(t, "exec /bin/sleep 20"), "/bin/true")
	if !errors.Is(err, context.DeadlineExceeded) || time.Since(start) > 2*time.Second {
		t.Fatalf("stalled launcher not cancelled: %v", err)
	}
}

func TestPreflightMissingLauncherNeverExecutesProbe(t *testing.T) {
	marker := filepath.Join(t.TempDir(), "must-not-exist")
	probe := diagnosticScript(t, "printf reached > '"+marker+"'")
	_, err := Preflight(context.Background(), "/no-such-sepia-launcher", probe)
	if !errors.Is(err, ErrUnavailable) {
		t.Fatal(err)
	}
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatal("probe executed outside namespaces")
	}
}

func TestObserveRefusesOutsideDiagnosticBoundary(t *testing.T) {
	if _, err := Observe(); !errors.Is(err, ErrUnavailable) || !strings.Contains(err.Error(), "diagnostic-boundary") {
		t.Fatalf("diagnostic actions accepted outside its boundary: %v", err)
	}
}

func TestPreflightOwnDeadline(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	start := time.Now()
	_, err := Preflight(ctx, diagnosticScript(t, "exec /bin/sleep 20"), "/bin/true")
	elapsed := time.Since(start)
	if !errors.Is(err, context.DeadlineExceeded) || elapsed < 4*time.Second || elapsed > 7*time.Second {
		t.Fatalf("internal launch deadline: %v after %v", err, elapsed)
	}
}

func TestPreflightStrictDiagnosticGrammar(t *testing.T) {
	facts := Facts{Namespaces: map[string]string{}, NoNewPrivileges: true, CapabilitiesDropped: true, MarkerDenied: true, NestedUserDenied: true, PrivateEnvironment: true, PrivateWritable: true, ProbeReadOnly: true}
	for i, name := range namespaceNames {
		facts.Namespaces[name] = fmt.Sprintf("%s:[%d]", name, 4000+i)
	}
	encoded, err := json.Marshal(facts)
	if err != nil {
		t.Fatal(err)
	}
	// Deliberately fake evidence from a trusted fixture launcher isolates parsing
	// from the real kernel test. Preflight cannot authenticate an untrusted launcher.
	good := string(encoded)
	if _, err := Preflight(context.Background(), diagnosticScript(t, "printf '%s' '"+good+"'"), "/bin/true"); err != nil {
		t.Fatalf("control: %v", err)
	}
	for _, bad := range []string{good + " {}", strings.TrimSuffix(good, "}") + `,"unknown":true}`} {
		if _, err := Preflight(context.Background(), diagnosticScript(t, "printf '%s' '"+bad+"'"), "/bin/true"); !errors.Is(err, ErrUnavailable) {
			t.Fatalf("accepted malformed successful evidence: %v", err)
		}
	}
}

func TestPreflightNamespaceIdentityGrammar(t *testing.T) {
	for _, value := range []string{"", "mnt:[]", "mnt:[0]", "mnt:[01]", "net:[1]", "mnt:[-1]", "mnt:[+1]", "mnt:[18446744073709551616]", "mnt:[1]suffix", "mnt:[bad]"} {
		if namespaceIdentity("mnt", value) {
			t.Fatalf("accepted namespace identity %q", value)
		}
	}
	if !namespaceIdentity("mnt", "mnt:[4026531840]") {
		t.Fatal("valid namespace identity refused")
	}
}
