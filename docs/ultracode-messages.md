# Durable Ultracode messages

Included in the coordinated UDM/NAV integration wave. See the
[integration qualification](integration-udm-wave.md) and
[earlier qualification evidence](hardening-evidence.md) for checks and limits.

During a managed workflow, `send_message` records a bounded delivery per recipient
before publishing a transient wake-up reference. The body comes from the root journal,
not the writable mailbox. Parent-attached actor IDs are bound in memory to current
names and grant leases. The usual sender and destination checks still apply. An
unmanaged peer cannot silently become a durable recipient, and an interrupted managed
send cannot fall back to ordinary mailbox delivery. A broadcast reserves every
recipient and its storage atomically; publication failures are reported by message ID.

The branch-local run entry carries message deltas alongside team and budget deltas.
At most 128 deliveries are retained across continuation attempts, with at most 4096
encoded JSON bytes per body. Oversized content is refused, never silently truncated.
At capacity, sends fail rather than evicting receipt/deduplication history. No grant
lease is persisted in the ledger. Ordinary sessions retain their existing live mailbox.

States are `pending` (recorded, not offered), `offered` (the root recorded an offer
before returning its body), `received` (the recipient runtime emitted a correlated
message-end event), `canceled` (withdrawn before an offer), and `unknown` (an offer
without a confirmed receipt at interruption). A receipt does **not** prove recipient
transcript persistence, model processing, completed work or exactly-once effects.
Offer IDs are single-use; a lost response is not automatically repeated. Restoring
observations launches nothing. Old-attempt messages are excluded from live context.

`team_messages` lists metadata in live pages of eight, reads one body by ID, and
cancels a still-pending delivery. Descendants see only messages they sent or received;
the coordinator can inspect the whole journal. A recipient can inspect the body only
after `received`; pending/offered/canceled envelopes do not reveal it. Coordinator
and sender previews are inspection, not transport receipts. Reads/cancellations require their own
single-use tool admission, including through Codemode. Retention and OS quotas are
separate from provider token/cost budgets.

CLI and GUI share these operator commands:

- `/ultracode messages`: list saved delivery observations without starting a turn.
- `/ultracode messages show <id>`: inspect one saved envelope and body.
- `/ultracode messages cancel <id>`: explicitly confirm cancellation of a pending
  delivery while the session is idle. An offered/unknown message cannot be unsent.
- `/ultracode messages resend <id> <current-agent-name>`: explicitly confirm a new
  message to a live recipient in the active, idle workflow. First continue the workflow
  or recover a delegate separately. Inspect uncertain effects before confirming.
  The new message is from the coordinator, has a new ID and records `retryOf`;
  pending predecessors are canceled atomically, unknown predecessors stay unknown.
  Current grants and the cumulative tool budget apply; no old process or permission
  is transferred. A lost result requires journal inspection before another action.

Current-attempt reachable deliveries keep the workflow waiting within its time budget;
closing with current unacknowledged messages reports an interrupted observation.
Historical unknown outcomes remain visible across explicit continuation. This is a
trusted-harness delivery protocol, not a new kernel isolation boundary or R1 replay.

UDM-NAV distinguishes branch detachment from a real recording failure. Navigation
closes and drains the outgoing attempt before the selected branch can regain ordinary
tool admission. Late observations do not write into the target branch. Real recording
or unconfirmed-shutdown failures remain blocking across navigation. Text prompts sent
during restoration are refused before persistence, with a warning; the operator must
resubmit explicitly afterward. Internal custom-message turns wait for the full selected
branch hook before aborting. No delivery, old result or permission is replayed or
transferred. See [navigation contract and qualification](ultracode-navigation.md).
