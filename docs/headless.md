# Headless result of a strict print session

`SEPIA_SANDBOX=required sepia --mode json -p -- '<prompt>'` (and its `--session <file>.jsonl`
form) writes pi's JSON event stream on stdout, every byte as the worker's pi wrote it, then one
record of the host's own, always the last stdout record:

```json
{"type":"sepia_result","version":1,"status":"completed","exit":0,"stopReason":"stop","blocked":0,"records":12,"session":"<uuid>.jsonl"}
```

The process exits with `exit`. An interrupted run's record has no `exit`, see below.
For a new session, insert `--profile "Exact name"` before `--` to select a saved profile.
An unknown name returns `SEPIA_CONTROLLER_PROFILE` and exit 78 before any model call.
Use `--session` alone to resume the last saved choice.

| `status` | `exit` | When |
| --- | --- | --- |
| `completed` | 0 | the run settled, its last assistant message stopped normally (`stop`), no call was blocked |
| `model_error` | 1 | the last assistant message stopped with `error`, `aborted` or `length`, or the attempt settled with `aborted: true` |
| `blocked` | 2 | at least one tool call needed an approval and no interactive session was attached |
| `incomplete` | 3 | the stream cannot say how the run ended; `incomplete` names why (below) |
| `interrupted` | (none) | the run was stopped by a signal; the process exits 130 for SIGINT, 143 for SIGTERM |
| `refused` | 78–82 | the host or the native controller refused or failed; `code` names why |

`code` of a refused record is closed: a `SEPIA_CONTROLLER_*` code (79–82 for admission, 78
otherwise), a deployment code (`CONFIG_*`, see [public-sandbox.md](public-sandbox.md)), or
`SEPIA_BOOTSTRAP_REFUSED`. It never quotes an error's own text.

## When there is a record

Once the authenticated host has recognised a `--mode json -p` invocation, the process ends with
exactly one `sepia_result` record on stdout, whatever ends it: the run's own end, a deployment
refusal, a failure to prepare the controller or open the session, a refused prompt, a worker
that failed or whose output broke, or an interruption before or during the run. The carrier's
own refusals before its bootstrap starts the host (exit 78 with `SEPIA_SANDBOX_UNAVAILABLE` and a
typed code on stderr, see [public-sandbox.md](public-sandbox.md)) write no record: nothing has
recognised the invocation yet. Neither does a command line the host does not accept.

Precedence: `incomplete` before `blocked` before `model_error`. A blocked call outranks a later
model error: neither run did what it was asked.

`incomplete` is one of `oversized` (a record longer than the shared reader's bound, 4 Mi UTF-16
characters, passed over unread), `unparsable` (a line that is no JSON object with a string
`type`), `forged` (a `sepia_result` record inside the worker's own stream), `truncated` (the
stream did not end on a line feed; the trailing record then starts on a new line), `unsettled`
(no `agent_settled` after the last `agent_start`), `no_answer` (no assistant message since the last `agent_start`),
`unfinished` (the last assistant message stopped otherwise, e.g. `toolUse`). An unparsable or
truncated stream never ends with 0. Record types the host does not know are forwarded and
ignored.

A call counts as `blocked` when its `tool_execution_end` is an error whose tool never ran (no
`durationMs`) and whose single text ends with the permission extension's headless reason
(`… This needs the user's approval and no interactive session is attached.`). A test holds that
text against `extensions/permissions/index.ts`. Calls refused by a deny rule are the configured
outcome and do not count.

`session` is the session file's own name, which `--session` takes back; it never carries the
path of the vault. A word that is no transcript's name names nothing (`null`). `stopReason` is
one of pi's stop reasons or `unknown`.

## Resuming a session

`--session` takes back the file a run's record named, and a transcript the strict GUI created
for the same project too, by the name the GUI gives it (`<time>_<uuid>.jsonl`). Both are read by
the one grammar of a transcript's name (`sessionBasename` of `gui/session-paths.ts`). A path,
`..`, a character outside letters, digits, `_`, `.` and `-`, or a name above 160 characters is
not a print invocation the host recognises: no record is written and the process ends with 78,
`SEPIA_BOOTSTRAP_REFUSED` on its error output.

The name must be a transcript of the project, a file standing in its session directory. pi
opens a path that is not there as a new session, which is what a name mistyped or of another
project did until 19 December 2026: a transcript was made under it and a call was spent. Such a
name is now refused before anything is bound or started: no transcript, no call, and one record,
`{"status":"refused","exit":78,"code":"SEPIA_CONTROLLER_ABSENT"}`, naming the file asked for. The
process ends with 78 and says `SEPIA_CONTROLLER_ABSENT: …` on its error output. A folder, or a
link, in the place of a transcript is refused the same way. The host looks before it binds
anything; the controller looks again under the admission it holds on the project's slot, before it
allocates a runtime, and refuses the same way there: a release of the slot racing the first look
cannot turn the resume into a new session.

The name of a GUI session's file is read in that session: the picker's **Project memory** says
`This session is strict/<file>.jsonl`, and `<file>.jsonl` is the name. No strict command lists a
project's transcripts by name; that is an open point of the backlog.

The run continues that transcript in the workspace of its project and keeps the model and
profile the session was bound to when it was created, as the GUI continues it. The project's
slot must be free: a GUI or another print session holding it refuses the run with
`SEPIA_CONTROLLER_BUSY`.

## Status through the carrier

The results 1–3 cross the bootstrap under private internal statuses: the host ends with 83, 84
or 85 (`hostExit`), the bootstrap admits exactly those (`bootstrap.HeadlessExit`, beside the
admission statuses 79–82 of `FailureExit`), and the carrier maps them back to 1, 2, 3
(`strictcheck.ResultExit`). No other program of the chain ends with 83–85. A plain 1–3 (Node
failing to load the host, a Go panic in the bootstrap) stays the generic refusal 78 at every hop,
with the bootstrap's `SEPIA_BOOTSTRAP_<stage>` line. On a signal the carrier exits 130 (SIGINT)
or 143 (SIGTERM). The host inside is always told SIGTERM by its init, so an interrupted record
carries no `exit`: the process status is the one to read.

A controller refusal still prints its localized message on stderr and exits 79–82 (or 78), after
its `refused` record.

## Limits

The result describes the stream, which processes inside the worker can also write to (pi's own
stdout is reachable from its namespace). It is an account of the run for automation, not a
security verdict. A run that ends with a provider retry still pending is `unsettled`; a resumed
session's earlier messages do not count, only what this invocation's stream holds.
