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

Use the real model's capabilities and costs. The identifier selects a stored entry
in Sepia's `agent/auth.json`; no key belongs in this deployment file. New sessions
can select saved host profiles. API keys stay literal; qualified built-in OAuth
accounts resolve and refresh on the host. The bootstrap never expands environment
variables or runs credential commands. Explicit GUI imports and login remain host
operations. See [strict session authority](strict-session-models.md).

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
or nested environments. Native per-worker admission enforces 2 GiB, no swap, 256
tasks and two CPUs, with a 256 MiB Node old-space limit; the automatic scope additionally bounds their aggregate work.

The version-1 object has exactly the four top-level keys shown above; extra keys
are refused. `SEPIA_SANDBOX` is reserved: only `required` is accepted when present,
including on legacy binaries (which refuse strict execution). Unset it for ordinary
execution. Canonical project/data roots under `/mnt`, `/proc`, the covered library
roots or loader metadata paths are refused before those paths can be hidden.

## Checking a deployment before a launch

`SEPIA_SANDBOX=required sepia self strict check` (strict binary only) runs the very
checks a launch makes before its bootstrap, in the same order, and stops at the first
refusal as a launch does. It loads no credential, acquires no scope, opens no bus,
starts no bootstrap, controller or worker and writes nothing. Standard output holds one
JSON line; the error output reads it in English or French. It exits 0 when every check
is `ok` or `skip`, 78 otherwise. No path and no content of a file is ever printed. Like every strict
command it is answered only under `SEPIA_SANDBOX=required`: without it the binary runs as the
ordinary carrier, which knows no `self strict`.

```json
{"version":1,"checks":[{"id":"data_root","status":"ok","code":"OK"},…]}
```

The checks, in order: `data_root`, `project`, `host_paths`, `config` (the host
preflight), `runtime_receipt` (the embedded receipt describes the embedded runtime),
`runtime_archive` (skip `RUNTIME_ARCHIVE_AT_LAUNCH`: authenticating the archive is
the launch's), `config_shape` (the shape the delegation step reads: a JSON object with
a string `cgroup`, and for `"auto"` exactly the four version-1 keys), `cgroup` (skip:
`CGROUP_AUTO_NOT_PROBED` for `"auto"`, which a check never asks the systemd manager
about; `CGROUP_PATH_AT_LAUNCH` for an explicit path), `deployment` (skip
`DEPLOYMENT_AT_LAUNCH`). After a refusal every later check is skip `NOT_REACHED`.

The full deployment schema has one source of truth, the authenticated host's
`deployment()` (`supervisor/public-start.ts`); the carrier only reads the shape its
own delegation step needs, through that step's own code (`delegation.Classify`), so
neither can drift from the other. A schema refusal at launch is printed by the host as
`SEPIA_BOOTSTRAP_REFUSED: <code>`, from a closed set: `CONFIG_SHAPE`,
`CONFIG_VERSION`, `CONFIG_CGROUP`, `CONFIG_PROJECTS`, `CONFIG_PROVIDER`,
`CONFIG_PROJECT`, `CONFIG_PROJECT_DUPLICATE`, `CONFIG_SELECTION`,
`CONFIG_PROJECT_NOT_LISTED`.

Every refusal of a launch before its bootstrap ends with 78 and
`SEPIA_SANDBOX_UNAVAILABLE: … Reason <code>: <explanation>.` (French: `Motif`):

| Code | Refused when |
| --- | --- |
| `DATA_ROOT_UNRESOLVED` | the data root cannot be named (relative `XDG_DATA_HOME`, no home) |
| `DATA_ROOT_MISSING` | the data root does not exist or cannot be resolved |
| `DATA_ROOT_NOT_PRIVATE` | the data root is not a 0700 folder |
| `PROJECT_UNRESOLVED`, `PROJECT_MISSING` | the working directory cannot be read or resolved |
| `DATA_ROOT_HIDDEN`, `PROJECT_HIDDEN` | the path lies where the bootstrap's mounts hide it |
| `CONFIG_MISSING` | `sandbox.json` is absent |
| `CONFIG_NOT_PRIVATE` | `sandbox.json` is not a private regular file with one name, or is a link |
| `CONFIG_UNREADABLE` | `sandbox.json` cannot be read |
| `CONFIG_TOO_LARGE` | `sandbox.json` is larger than 1 MiB |
| `RUNTIME_RECEIPT` | the embedded receipt does not describe the embedded runtime |
| `RUNTIME_ARCHIVE`, `BOOTSTRAP_IMAGE` | the embedded runtime or bootstrap could not be sealed |
| `CONFIG_SCHEMA` | the file is not the shape the delegation step reads |
| `CGROUP_DELEGATION` | the automatic scope could not be created and verified |
| `BOOTSTRAP_FAILED` | the bootstrap or its host refused; its own message precedes |

`sandbox.json` is opened once, without following a final link and without waiting on a
pipe, judged by its descriptor, and read up to one byte past 1 MiB: the bound holds on what is
read. A file larger than 1 MiB when it is opened that shrinks below the bound while it is read is
accepted on what was read, where an earlier version also refused it by its size at open.

A check that passes does not promise that a launch succeeds: the cgroup, the schema,
the runtime archive, the controller's admission and the provider are judged then.

## Sessions and persistence

At most eight explicitly configured projects share the private `sandbox-v1` vault.
A canonical project path maps to one stable SHA-256 slot identity; each slot admits
one live worker. A refused concurrent attempt does not revoke the active broker.
Print CLI launches validate all configured projects and provision only the selected
one, so different projects can run in parallel. Vault inventory contention gets up
to 25 retries at 10 ms intervals. A busy project still refuses admission immediately
at its own lock. A new headless prompt uses `--mode json -p -- <prompt>` or
`--mode json -p --profile "Exact name" -- <prompt>`. Its last stdout record is a
`sepia_result` that says how the run ended, and the CLI exits with its status
(see [headless result](headless.md)). Resume adds `--session <file>.jsonl`
before `--`: the file a run's record named, or a transcript the strict GUI created
for the same project, by the name the GUI gives it. The name is mapped inside the
owned session directory and cannot be replaced by an arbitrary host path. GUI
startup accepts `self gui` with an
optional `--port <0..65535>` and lists/reopens the same durable sessions.

Source selection is explicit and finite. The first run imports it into a private
workspace; subsequent runs use that persistent generation. Worker edits do not
modify the original project. Only a separate, explicitly confirmed
[task file review](task-workspaces.md) can write selected task results there.
No session workspace is refreshed by that operation.
The default vault reserves logical content/entry budgets for eight slots: each has
128 MiB transcripts (64 MiB per file, 128 files) and a 16 MiB/4096-entry workspace.
The aggregate policy is 2 GiB and 131072 entries. These are content quotas, not
physical block reservations. Native workspace tmpfs ceilings apply separately.

The session and broker lease last at most one hour. Cancellation revokes the broker
and waits for the native owner; forced termination/uncertain publication leaves the
existing recovery marker. Normal owner cleanup publishes the workspace snapshot
before releasing the slot. There is no automatic dirty-session takeover or replay.

## Review session memory

From the configured project directory, substitute an existing transcript's
basename for FILE, including its .jsonl suffix. This command requires a complete
Pi v3 session header for the strict workspace. It refuses empty files and older
formats before starting a worker. The selected branch must contain a conversation
and a saved thinking level. This avoids initial setup writes when opening the menu.

```sh
SEPIA_SANDBOX=required sepia-strict self memory --session FILE
```

Use the same project's idle GUI session and `/memory` if it already holds the
worker. The terminal command provisions only the requested project and opens
one strict worker with the same exclusive lease. Both standard input and
standard output must be terminals. A pipe or redirect triggers
`SEPIA_MEMORY_TTY_REQUIRED` before provisioning.

Enter one menu number at a time. Select a topic to read its source and excerpt,
edit it or delete it from this branch. To add or edit an excerpt, choose a
source and the full text, a unique phrase or a range. Review the exact change
and type the six-digit code shown beside Save or Delete to confirm it. A menu
number cannot confirm a change. Empty input, an invalid menu number or an
incorrect confirmation code cancels the command. Ctrl+C or end of input stops
the worker. The command handles one operation, with a five-minute deadline and
a maximum of 1,024 UTF-8 bytes per answer.
Success appears only after the supervisor closes cleanly. A warning, an error
notice or an unconfirmed close after the reply yields exit status 3.

Treat excerpts as untrusted text. Deleting a topic leaves the original message
and earlier branch history intact. If interrupted after confirming, reopen
[session memory](task-memory.md) to check the outcome before taking any new
action. No operation is retried automatically.

## Admission diagnostics

The public CLI distinguishes four trusted admission failures. Messages are localized
in English/French; the stable code and exit status are suitable for callers.

| Condition | Stable code | CLI exit | GUI status/code |
| --- | --- | --- | --- |
| Finite slot or transcript quota reached | `SEPIA_CONTROLLER_CAPACITY` | 79 | 507 / `sandbox.capacity` |
| An owner already holds the session or broker | `SEPIA_CONTROLLER_BUSY` | 80 | 409 / `sandbox.busy` |
| Interrupted staging or uncertain cleanup requires reconciliation | `SEPIA_CONTROLLER_RECOVERY` | 81 | 409 / `sandbox.recovery` |
| Maintenance revision no longer matches | `SEPIA_CONTROLLER_CHANGED` | 82 | 409 / `sandbox.changed` |
| A print session names a transcript that is not in the project (`--session`); nothing is started | `SEPIA_CONTROLLER_ABSENT` | 78 | print only, see [headless result](headless.md) |

A capacity refusal does not delete or reclaim reservations. Return to the active
session for BUSY. Preserve the vault and resolve uncertain state explicitly for
RECOVERY; no automatic deletion, takeover or repair is performed. Recovery takes
precedence over quota when both are reported. Unknown, malformed or untrusted
failures retain the generic refusal (78); a carrier interrupted by SIGINT exits
130, by SIGTERM 143.
The GUI status applies to admission requests; a startup preparation refusal still
terminates the public launcher before an HTTP server is available.

These codes originate in a dedicated native-controller pipe, not worker stderr or
worker exit status. The host requires EOF, at most 64 bytes, the exact closed frame
and native exit 78. Only the authenticated host's resulting 79–82 exit statuses
cross the bootstrap and carrier. They do not add a misleading bootstrap-failure
message. A failed concurrent admission leaves the active broker usable.

## Explicit reservation reconciliation

With the strict deployment selected (`SEPIA_SANDBOX=required`), the same public
binary accepts the following commands. These operations need the deployment and
existing vault, but do not load provider credentials or call a model.

```sh
sepia self sessions list
sepia self sessions inspect <id-or-archive>
sepia self sessions release <slot-id> <revision>
sepia self sessions restore <archive-id> <revision>
sepia self sessions delete-archive <archive-id> <revision> --confirm-delete
```

Responses are bounded JSON metadata: slot/archive identity, state, revision,
content bytes/entries, active reservation count and charged peak budgets. They
never include transcript or workspace content. Mutation responses describe the
pre-action inspection and charge; run `list` again for the resulting inventory.
An individual unreadable/unsafe reservation is `unavailable`, with no revision;
healthy entries remain listed. A malformed vault inventory still refuses globally.

Inspect first and pass its exact revision. It covers content hashes as well as
inode identity and metadata; even a same-size, same-mtime change invalidates it.
CHANGED means inspect again, not retry the old authority. Busy owners cannot be
released. An interrupted native run can be released only when its private receipt
proves its exact resource leaf empty or absent. Reconciliation never kills a
process based on that receipt. Older opaque active markers remain refused.

`release` removes a truly empty reservation, otherwise moves the entire tree into
an archive, retaining uncertain staging and committed state. Archives still count
at the full peak byte/entry charge; releasing a slot alone need not free capacity.
There are at most 1024 archives. `restore` requires an absent original slot and an
additional reservation budget. It copies committed transcripts/current workspace,
excludes pending staging and retains the original archive. A marked interrupted
restore can be released explicitly before retry. The ordinary controller still
validates the workspace/source binding on next admission. No pending command is
replayed. Only `delete-archive` permanently deletes retained evidence, with the
archive revision and explicit confirmation flag; it never deletes the live copy.

Maintenance holds the vault admission lock and the session execution lock. Its
native owner has a 120-second cooperative deadline and cancellation checks between
entries and before mutation. This does not bound uninterruptible filesystem I/O.
There is no GUI maintenance panel in this increment; CLI and GUI share its vault.

## Limits and evidence

The public integration test uses a real built strict binary and synthetic local
HTTP through the pinned SDK: CLI completion/resume, GUI catalog/RPC, concurrent
refusal, interrupted staging, revision refusal, release/restore/delete and resumed
execution, exhausted capacity and invalid flags. Maintenance is exercised with
provider credentials absent. Saved transcript bytes and archived staging are
checked separately. Dedicated `cgroup:auto` qualification also reads the real
budgets of fifteen owned scopes and four SDK leaves, then verifies scope collection.
Only the pinned carrier starts before the test runner's outer PID/mount confinement,
under the explicitly authorized synthetic-HOME/private-network/finite-budget
exception. No personal provider call is inferred.

Strict public provider requests now use a native owner with 512 MiB memory, zero
swap, 64 tasks, one CPU and a native request deadline (120 seconds by default,
maximum 300). Fresh PID/mount/user namespaces, private procfs and a recursively
read-only cgroup view prevent the SDK rewriting those budgets; capabilities are
dropped before the fixed SDK executable starts. An inherited seccomp filter blocks
namespace creation/switching, including clone flags and alternate syscall ABIs;
otherwise an unprivileged user namespace could mount a fresh writable cgroup alias.
`clone3` returns ENOSYS for ordinary libc-thread fallback. Linux `mount_setattr` support is
required (5.12+); unsupported setup refuses. See [provider lifetime](provider-broker.md).

Still separate: interactive CLI, desktop admission, live profile changes, complete
strict subagent delegation, paid OAuth qualification, continuous workspace
journaling, apply/conflict UI and full release qualification. Ordinary GUI admission remains closed under `required`; the strict
binary uses a distinct authenticated entry and never clears a selection to enter
legacy startup. R1 command replay remains inactive.
