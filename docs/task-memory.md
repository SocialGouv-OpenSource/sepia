# Branch-local task memory

MEM-A provides an internal operator API in `extensions/shared/task-memory.ts`.
There is no command, model tool, automatic recall, cross-project search or replay
in this lot. A future CLI/GUI must display the literal before and after values
as untrusted data and ask for confirmation. No memory grants permission.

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
