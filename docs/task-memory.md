# Branch-local task memory

MEM-B exposes the MEM-A ledger through `/memory`, **Session → Memory** and
`sepia-strict self memory --session FILE`. Use a saved, idle conversation.
Only the operator can open the picker. It makes no model request, recalls
nothing automatically, grants no permission and cannot resume a run.

The picker lists topics on the active branch. Open one to read its source and
range. **Edit** selects another citation under the same name. **Delete**
retires the topic. **Add** accepts a new name. Sources appear newest first.
Select a whole part, a unique exact phrase or two space-separated offsets.
For example, `0 5` selects the first five UTF-16 units. Preview text is quoted
as untrusted data. A shortened source label never shortens a saved selection.
Cancel is the first choice on a change preview. Closing a dialog discards
that change. In the strict terminal, type the six digits on the final preview
to confirm. The worker receives only the chosen label.

The GUI checks that Pi advertises the command from this package. The menu
leaves any draft untouched. A switch, fork, compaction, new turn, changed
leaf, occupied workflow or active delegate invalidates an open confirmation.
A stale citation can still be replaced or deleted.

## One-request recall (MEM-C)

In a saved, idle conversation, prefix a text question with `@memory `.
The operator can cancel, select up to five current citations, inspect
the provider/model, question preview, quoted sources and byte count,
then authorize the request. The GUI checks the packaged command owner
and treats a handled recall as unsent so the composer retains its draft.
The strict management-only CLI exits after its picker. It cannot arm a
future turn. Subagents have no recall handler. No prefix, no recall.

Ranking uses shared words from the first 4,096 UTF-16 units of the question.
Case and combining accents are ignored. Each distinct matching topic word
of two or more letters or digits scores three points and each excerpt word
scores one. Ties favor newer revisions. Other current topics remain
selectable. Stale topics are omitted. Nothing is selected by rank alone.
Budgets of 1,024, 2,048 and 4,096 bytes cover the exact UTF-8 addition,
including the citation metadata, JSON escaping and untrusted-data framing.
Provider serialization, the original question, other history and model
tokenization are outside this bound. A large selection can be adjusted
before approval. No excerpt is truncated to fit.

Pi 1.5.2 forwards the empty image array of a transformed text request to
`before_agent_start` by identity. This binds the approval to the submission
even when concurrent prompts have identical text. A new input, model change,
navigation, compaction or shutdown revokes a pending authorization. The
extension verifies the branch, source text, model and writer generation
again before projection. A revoked preflight stops the run. Pi may already
have recorded the question by then. After a successful projection only a
copy of the current user message has the added text. It grants no permissions,
makes no tool calls, writes no recall entry and creates no replay state.

A non-serialized marker identifies that copy at the pinned SDK stream
adapter (source and bundled builds). After JSON transport, the strict
provider host recognizes the two text parts and both frame boundaries
on the current turn. Quoting the heading alone has no effect. Pi may
append a playbook as another user message after the question.

Sepia cancels cache warming for the request, sets provider retries to
zero, asks for no cache retention, and disables thread continuation.
Both adapters request SSE and refuse a second payload preparation,
including a fallback after the provider rejects a strict tool schema.
The session aborts on a first-response error to avoid retrying the
question on its own. These local controls cannot guarantee exactly one
network delivery, remote storage behavior or model output. The original
source may already be visible in the conversation. The response and any
explicit delegation by the model remain subject to normal session behavior.

## Writer coordination

The strict controller owns the project and transcript. On ordinary Linux
sessions, the pinned Pi writer checks the file generation captured on load
or on its last successful write. The check and write share a short directory
lock. The system `/usr/bin/flock` helper receives an open directory descriptor
and an empty environment. The kernel releases this lock when the descriptor
closes, including on process death. After contention or a stale writer error,
reopen the saved session and inspect it before making a new change. The lock
coordinates Sepia writers. External editors and other Pi versions do not
participate. The extension requires the in-memory header of the pinned writer
for any change. An unpatched system Pi can still display existing topics.

Memory commands also check the loaded records against the saved transcript
on both sides of the preview and after acknowledgement. A local transcript
over 64 MiB can still be browsed. Memory writes on it are refused. No lock is
held across operator input.

## Storage and provenance

The active branch is the path returned by the pinned session manager's
`getBranch()`. The existing, graph-validated transcript remains the only store.
Compaction changes model context but preserves these entries. A fork inherits
the selected prefix, then evolves independently. Branch navigation can revisit
an earlier version, including a point before a removal.

An operator chooses a topic, kind and exact range in one preceding message.
A requirement or decision cites a user-role message. Evidence cites a successful
tool result with tool name and call ID. The role describes the transcript, not
proof of human authorship or tool correctness. A custom entry, summary,
assistant response, image or tool detail cannot become a source. Positions
are zero-based UTF-16 offsets with an exclusive end. String content has part
zero. Array indices include non-text parts. The first 256 parts are addressable,
each selected part at most 65,536 UTF-16 units. Excerpts are nonblank,
well-formed, printable text up to 1,024 UTF-8 bytes, with line feeds allowed.

Each `sepia-task-memory-v1` custom record stores a version, revision, previous
memory entry ID, operation and topic. Adds and replacements carry a pointer and
SHA-384 fingerprint over the topic, kind, source ID, part and range, message
role, tool name and call ID when applicable, and the complete selected text part.
The fingerprint detects a content change. It provides no authentication against
a transcript writer. A different part changing alone has no effect. Any context
edit targeting the source, including removal, makes its citation stale. A stale
item exposes only reference metadata and cannot fall back to an older value.
An invalid chain or unknown record shape refuses the entire view. The session
storage layer must validate the graph before pi traverses it.

## Changes and limits

Use `readTaskMemory` for the current projection. `prepareTaskMemory` requires
a getter for the current idle, exclusive transcript owner. Provide a stable
object for one lease, invalidate it on revocation and replace it on reacquisition.
The owner must bind its writer and session to the same live transcript. Callers
without single-writer exclusion must not offer writes. There is no filesystem
compare-and-swap between independent pi processes in this module.
A session file name alone does not establish persistence. A conversation
message must already be present for pi to flush the transcript.

A preview is one-use. Confirmation checks the lease, session ID, file, branch
leaf, revision and both affected values synchronously before appending. A throw
or missing acknowledgement is uncertain. Reopen and inspect before a new action.
Never retry automatically. An existing topic requires explicit replacement or
removal. No semantic contradiction detector runs across different topics.

Topic names use 1–48 lowercase ASCII letters, digits, dots and hyphens, beginning
with a letter. Names persist in the transcript. Do not put secrets in them.
A branch supports 32 active topics and 256 memory operations. Every remaining
topic reserves a deletion slot. No implicit eviction occurs. Forgetting removes
an item from the active view. It does not erase the underlying message, older
references, other branches or copies. Restore walks the selected branch once
and resolves only the requested or live citations. Existing transcript quotas
still apply. No background scan, second database or new disk writer is required.
