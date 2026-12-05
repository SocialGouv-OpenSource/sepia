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
  "cgroup": "auto",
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

With `cgroup: "auto"`, the native carrier connects to the current user's systemd
manager over the fixed local user bus before starting a worker or PID namespace.
It creates a fresh transient scope and moves only its own process there. It verifies
the scope identity, v2 membership, delegation and kernel limits, then creates the
owner leaf and enables cpu/memory/pids inside that new scope only. No ancestor
controller is changed and no other PID is migrated. The scope has a 4 GiB memory
ceiling, no swap, 1024 tasks, two CPUs of CFS bandwidth and a one-hour lifetime.
The bootstrap owns child cleanup; systemd collects the scope after its last process
exits. No persistent service is installed and no root authentication is needed.

An unavailable manager, incompatible namespace, missing controller or failed budget
check refuses startup. There is no fallback to unsandboxed operation. An explicit
absolute path to an already delegated cgroup v2 parent remains supported for managed
or nested environments. Native per-worker admission still enforces 768 MiB, 256
tasks and two CPUs; the automatic scope additionally bounds their aggregate work.

The version-1 object has exactly the four top-level keys shown above; extra keys
are refused. `SEPIA_SANDBOX` is reserved: only `required` is accepted when present,
including on legacy binaries (which refuse strict execution). Unset it for ordinary
execution. Canonical project/data roots under `/mnt`, `/proc`, the covered library
roots or loader metadata paths are refused before those paths can be hidden.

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

## Admission diagnostics

The public CLI distinguishes three trusted admission failures. Messages are localized
in English/French; the stable code and exit status are suitable for callers.

| Condition | Stable code | CLI exit | GUI status/code |
| --- | --- | --- | --- |
| Finite slot or transcript quota reached | `SEPIA_CONTROLLER_CAPACITY` | 79 | 507 / `sandbox.capacity` |
| An owner already holds the session or broker | `SEPIA_CONTROLLER_BUSY` | 80 | 409 / `sandbox.busy` |
| Interrupted staging or uncertain cleanup requires reconciliation | `SEPIA_CONTROLLER_RECOVERY` | 81 | 409 / `sandbox.recovery` |

A capacity refusal does not delete or reclaim reservations. Return to the active
session for BUSY. Preserve the vault and resolve uncertain state explicitly for
RECOVERY; no automatic deletion, takeover or repair is performed. Recovery takes
precedence over quota when both are reported. Unknown, malformed or untrusted
failures retain the generic refusal (78); carrier cancellation retains 130.
The GUI status applies to admission requests; a startup preparation refusal still
terminates the public launcher before an HTTP server is available.

These codes originate in a dedicated native-controller pipe, not worker stderr or
worker exit status. The host requires EOF, at most 64 bytes, the exact closed frame
and native exit 78. Only the authenticated host's resulting 79–81 exit statuses
cross the bootstrap and carrier. They do not add a misleading bootstrap-failure
message. A failed concurrent admission leaves the active broker usable.

## Limits and evidence

The public integration test uses a real built strict binary and synthetic local HTTP
through the pinned provider SDK: CLI completion/resume, GUI catalog and RPC, a refused
second worker, exhausted capacity, interrupted staging without changing saved bytes,
cleanup, and absence of the synthetic key in public output. The dedicated auto
fixture also runs the pinned public carrier against the real user systemd manager,
reads the budgets of only its own seven scopes and verifies their collection. Only
that verified carrier starts before outer PID/mount confinement; the test runner
remains confined, with synthetic HOME/data, private network and finite limits. This
narrow qualification exception was explicitly authorized. A separate
native fixture checks read-only runtime and loader identity, private procfs, fixed
environment, usable Node `execPath`, descriptor closure and cancellation. These do
not constitute a real personal-provider call or broad distribution qualification.

Still separate: system-wide service installation, interactive CLI,
desktop shortcut admission, dynamic profiles/grants, OAuth refresh, provider native
OS budgets, continuous workspace journaling, recovery/apply UX and the full release
gate. Ordinary GUI admission remains closed under `required`; the strict binary
uses a distinct authenticated entry and never clears a selection to enter legacy
startup. R1 command replay remains inactive.
