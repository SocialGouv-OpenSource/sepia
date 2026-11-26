package instance

// The agent directory the carrier keys the user's lock by: the one the server reads, by its real
// path, held against the server's own function.

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestTheAgentDirectoryIsReadAsTheServerReadsIt: the key of the user's lock is the agent
// directory the server takes — `~`, `~/x`, a file URL, a relative one from the starting
// folder, through links, not there yet — by its real path.
func TestTheAgentDirectoryIsReadAsTheServerReadsIt(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "real", "agents"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(root, "real"), filepath.Join(root, "link")); err != nil {
		t.Fatal(err)
	}
	data := filepath.Join(root, "data")
	for named, want := range map[string]string{
		"":                                     filepath.Join(data, "agent"),
		"~":                                    root,
		"~/link/agents":                        filepath.Join(root, "real", "agents"),
		"file://" + root + "/link/agents/x":    filepath.Join(root, "real", "agents", "x"),
		"link/agents/new/deeper":               filepath.Join(root, "real", "agents", "new", "deeper"),
		filepath.Join(root, "link", "missing"): filepath.Join(root, "real", "missing"),
	} {
		env := []string{"HOME=" + root}
		if named != "" {
			env = append(env, "PI_CODING_AGENT_DIR="+named)
		}
		if got, err := RealAgent(data, env, root); err != nil || got != want {
			t.Fatalf("PI_CODING_AGENT_DIR=%q is read as %q (%v), where the server reads %q", named, got, err, want)
		}
	}
}

// TestTheAgentDirectoryIsHeldAgainstTheServer: the agent directory the carrier keys the user's
// lock by is the one the server's own function reads (gui/sessions.ts, `agentDirectoryOf`, run by
// node) from the environment the carrier hands it — HOME unset or empty under `~`, file URLs
// node's parser reads otherwise than Go's —; what one refuses, the other refuses too.
func TestTheAgentDirectoryIsHeldAgainstTheServer(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Fatalf("node is needed to hold the carrier against the server: %v", err)
	}
	sessions, err := filepath.Abs(filepath.Join("..", "..", "gui", "sessions.ts"))
	if err != nil {
		t.Fatal(err)
	}
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	data := filepath.Join(root, "data")
	type reading struct {
		Env   map[string]string `json:"env"`
		Unset []string          `json:"unset"`
		Base  string            `json:"base"`
	}
	named := []string{
		"", "~", "~/", "~/x/y", "~x", "relative/x", "./x", "../x", root + "/abs/x/../y",
		"file://" + root + "/a", "file://" + root + "/a\\b", "file:///a b", "file:///a%20b", "file://localhost/a",
		"file://LOCALHOST/a", "file://host/a", "file:///a%2Fb", "file:///a%2fb", "file:///a/%2e%2e/b", "file:///a/%2E%2E/b",
		"file:///a/../b", "file:///a/./b", "file:///a//b", "file:///a?q#f", "file:///a\tb", "file:///a\nb", "file:///a\rb",
		"file:///a ", "file:///a\x01", "file:///%ff", "file:///%zz", "file:///é", "file:///%C3%A9", "file:///a%00b",
		"file:/a", "file:///", "file://", "file:////a", "file://\\a", "file:///a\\..\\b", "file:///a;b", "file:///a%3Fb",
	}
	homes := []struct {
		set   bool
		value string
	}{{true, root}, {false, ""}, {true, ""}}
	var cases []reading
	var expected []string
	// The carrier reads the environment it runs with: its own HOME is the one each case gives.
	previous, had := os.LookupEnv("HOME")
	t.Cleanup(func() {
		if had {
			os.Setenv("HOME", previous)
		} else {
			os.Unsetenv("HOME")
		}
	})
	for _, each := range named {
		for _, home := range homes {
			env := []string{}
			if home.set {
				env = append(env, "HOME="+home.value)
				os.Setenv("HOME", home.value)
			} else {
				os.Unsetenv("HOME")
			}
			if each != "" {
				env = append(env, "PI_CODING_AGENT_DIR="+each)
			}
			handed, _ := OwnAgentDirectory(data, env)
			reading := reading{Env: map[string]string{"PI_CODING_AGENT_DIR": handed}, Base: root}
			if home.set {
				reading.Env["HOME"] = home.value
			} else {
				reading.Unset = append(reading.Unset, "HOME")
			}
			cases = append(cases, reading)
			got, err := agentAsWritten(data, env, root)
			if err != nil {
				got = "refused"
			}
			expected = append(expected, got)
		}
	}
	script := `const { agentDirectoryOf } = await import(process.argv[1]);
let input = ""; for await (const chunk of process.stdin) input += chunk;
const answers = JSON.parse(input).map(({ env, unset, base }) => {
	const environment = { ...process.env, ...env }; for (const name of unset ?? []) delete environment[name];
	try { return agentDirectoryOf(environment, base); } catch { return "refused"; }
});
process.stdout.write(JSON.stringify(answers));`
	command := exec.Command(node, "--input-type=module", "-e", script, "file://"+sessions)
	body, err := json.Marshal(cases)
	if err != nil {
		t.Fatal(err)
	}
	command.Stdin = strings.NewReader(string(body))
	out, err := command.Output()
	if err != nil {
		t.Fatalf("node did not read the cases: %v", err)
	}
	var answers []string
	if err := json.Unmarshal(out, &answers); err != nil || len(answers) != len(cases) {
		t.Fatalf("node answered %q (%v)", out, err)
	}
	for i, answer := range answers {
		if answer != "refused" {
			answer = filepath.Clean(answer)
		}
		if answer != expected[i] {
			t.Errorf("PI_CODING_AGENT_DIR=%q, HOME %v: the carrier reads %q, the server %q", cases[i].Env["PI_CODING_AGENT_DIR"], cases[i].Env["HOME"], expected[i], answer)
		}
	}
}
