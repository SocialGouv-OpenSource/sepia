# Public strict deployment (Linux amd64)

The opt-in strict binary creates its own authenticated controller at startup.
No embedding application must construct `SessionController` objects. This is a
bounded deployment path, not the default mode of the ordinary binary or a claim
that every Claude Code feature has reached parity.

## Build and activation

Build offline from the pinned payload and an approved static bubblewrap executable:

```sh
task standalone:strict BWRAP=/absolute/path/to/approved/static/bwrap
SEPIA_SANDBOX=required .scratch/standalone/sepia-strict --mode json -p -- 'Your task'
SEPIA_SANDBOX=required .scratch/standalone/sepia-strict self gui
```

The build checks the authenticated loader's compiled-in search directories against
the bootstrap's supported Linux amd64 roots. Those roots, including `/lib` and
`/usr/lib`, are all covered by the same read-only authenticated library union;
loader cache/preload inputs are masked. Unsupported loader defaults refuse the
build. The five mount targets must exist and resolve on the deployment host; a
missing target refuses startup. Library symlinks are resolved by the packer; the capsule admits regular
files and directories only. Conflicting library names refuse startup.

The build seals the relationship between the capsule, its generated identity and
the carrier by embedding all of them. `BWRAP` is a build input only; runtime startup
never searches PATH for an isolation launcher or consumes a caller-supplied digest.
The ordinary payload build continues to work independently. Failed/missing strict
artifacts cannot turn a strict request into historical execution.

Provision an existing private Sepia data directory (0700), its own agent credential
store, and a private `sandbox.json` (0600, regular file, no final symlink). The data
root is `${XDG_DATA_HOME:-$HOME/.local/share}/sepia`. The configuration schema is:

```json
{
  "version": 1,
  "cgroup": "/sys/fs/cgroup/your-existing-delegated-subtree",
  "projects": [{ "path": "/absolute/canonical/project", "selection": ["src", "README.md"] }],
  "provider": {
    "credential": "provider-id-in-sepia-auth",
    "model": {
      "provider": "provider-id",
      "id": "model-id",
      "name": "Model name",
      "api": "openai-completions",
      "baseUrl": "https://your-provider.example/v1",
      "reasoning": false,
      "input": ["text"],
      "contextWindow": 128000,
      "maxTokens": 8192,
      "cost": { "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0 }
    }
  }
}
```

Use the real model's capabilities and costs. The identifier selects an existing
`api_key` entry in Sepia's `agent/auth.json`; no key belongs in this public deployment
file. The bootstrap does not expand environment variables, run credential commands,
import another application's configuration, or refresh OAuth tokens. Its provider
subprocess receives only the selected credential over a private pipe.

The cgroup v2 parent must already be delegated with cpu/memory/pids enabled. This
increment does not create system services, modify host controllers or move existing
processes. Native per-worker admission enforces 768 MiB, 256 tasks and two CPUs of
CFS bandwidth. A missing/invalid delegation refuses worker creation.

## Sessions and persistence

At most eight explicitly configured projects share the private `sandbox-v1` vault.
A canonical project path maps to one stable SHA-256 slot identity; each slot admits
one live worker. A refused concurrent attempt does not revoke the active broker.
The CLI requires `--mode json -p -- <prompt>`. Resume adds `--session <uuid>.jsonl`
before `--`; the identifier is mapped inside the owned session directory and cannot
be replaced by an arbitrary host path. GUI startup accepts `self gui` with an
optional `--port <0..65535>` and lists/reopens the same durable sessions.

Source selection is explicit and finite. The first run imports it into a private
workspace; subsequent runs use that persistent generation. Worker edits do not
modify the original project. Apply-back and conflict resolution remain separate.
The default vault reserves logical content/entry budgets for eight slots: each has
128 MiB transcripts (64 MiB per file, 128 files) and a 16 MiB/4096-entry workspace.
The aggregate policy is 2 GiB and 131072 entries. These are content quotas, not
physical block reservations. Native workspace tmpfs ceilings apply separately.

The session and broker lease last at most one hour. Cancellation revokes the broker
and waits for the native owner; forced termination/uncertain publication leaves the
existing recovery marker. Normal owner cleanup publishes the workspace snapshot
before releasing the slot. There is no automatic dirty-session takeover or replay.

## Limits and evidence

The public integration test uses a real built strict binary and synthetic local HTTP
through the pinned provider SDK: CLI completion/resume, GUI catalog and RPC, a refused
second worker, cleanup, and absence of the synthetic key in public output. A separate
native fixture checks read-only runtime and loader identity, private procfs, fixed
environment, usable Node `execPath`, descriptor closure and cancellation. These do
not constitute a real personal-provider call or broad distribution qualification.

Still separate: automatic system-service/cgroup provisioning, interactive CLI,
desktop shortcut admission, dynamic profiles/grants, OAuth refresh, provider native
OS budgets, continuous workspace journaling, recovery/apply UX and the full release
gate. Ordinary GUI admission remains closed under `required`; the strict binary
uses a distinct authenticated entry and never clears a selection to enter legacy
startup. R1 command replay remains inactive.
