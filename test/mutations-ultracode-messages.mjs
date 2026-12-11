export const mutations = [
  {
    "name": "Durable encoded body bound",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "Buffer.byteLength(JSON.stringify(v)) <= 4096",
    "replace": "true",
    "expect": "bound encoded content",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable delivery capacity",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "ledger.messages.length + targets.length > MESSAGE_LIMIT",
    "replace": "false",
    "expect": "bound encoded content",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable unique broadcast recipients",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "new Set(targets.map(t => t.id)).size !== targets.length",
    "replace": "false",
    "expect": "bound encoded content",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable single offer",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "m.to !== recipient || m.state !== \"pending\"",
    "replace": "m.to !== recipient",
    "expect": "offers are one-shot",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable offer recipient",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "m.runId !== runId || m.to !== recipient || m.state !== \"pending\"",
    "replace": "m.runId !== runId || m.state !== \"pending\"",
    "expect": "offers are one-shot",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable offer incarnation",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "ref.runId !== runId || m.runId !== runId || m.to !== recipient || m.state !== \"pending\"",
    "replace": "m.to !== recipient || m.state !== \"pending\"",
    "expect": "offers are one-shot",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable receipt needs offer",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "![\"offered\", \"received\"].includes(m.state)",
    "replace": "false",
    "expect": "offers are one-shot",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable cancel pending only",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "actorId !== m.from || m.state !== \"pending\"",
    "replace": "actorId !== m.from",
    "expect": "cancellation never withdraws",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable immutable envelope",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "if (JSON.stringify({ ...before, state: after.state }) !== JSON.stringify(after)) return false;",
    "replace": "if (false) return false;",
    "expect": "restore preserves ambiguity",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable restore unknown outcome",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "interrupted && m.state === \"offered\" ? \"unknown\" : m.state",
    "replace": "m.state",
    "expect": "restore preserves ambiguity",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable duplicate persisted ids",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "seen.has(m.id) || !actors.has(m.from)",
    "replace": "false || !actors.has(m.from)",
    "expect": "restore preserves ambiguity",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable persisted actor provenance",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "!actors.has(m.from) || !actors.has(m.to)",
    "replace": "false",
    "expect": "restore preserves ambiguity",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable resend keeps body",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "prior.body !== body || ![\"pending\", \"unknown\"].includes(prior.state)",
    "replace": "false || ![\"pending\", \"unknown\"].includes(prior.state)",
    "expect": "restore preserves ambiguity",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable resend cancels old pending",
    "file": "extensions/shared/ultracode-messages.ts",
    "find": "if (prior.state === \"pending\") prior.state = \"canceled\";",
    "replace": "if (false) prior.state = \"canceled\";",
    "expect": "resend atomically cancels",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable private participant view",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "ledger.messages.filter(m => actor === \"lead\" || m.from === actor || m.to === actor)",
    "replace": "ledger.messages",
    "expect": "private bodies reach only",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable body only after receipt",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "action.id && (actor === \"lead\" || m.from === actor || m.state === \"received\")",
    "replace": "action.id",
    "expect": "private bodies reach only",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable attached destination lease",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "m.name === t.name && m.grantLease === t.grantLease && live(id)",
    "replace": "m.name === t.name && live(id)",
    "expect": "sender identity and destination lease",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable one admitted send",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "const key = JSON.stringify([actor, callId]), admitted = this.messageCalls.get(key) === tool; this.messageCalls.delete(key);",
    "replace": "const key = JSON.stringify([actor, callId]), admitted = this.messageCalls.get(key) === tool;",
    "expect": "sender identity and destination lease",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable unknown receipt on failed persistence",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.publish(); if (this.observerFailed) { this.state!.messageLedger = before; interruptMessages(before); }\n  const accepted",
    "replace": "this.publish();\n  const accepted",
    "expect": "failed receipt persistence",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable current branch on messages",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "return this.messageAuthorized() && (actor === \"lead\"",
    "replace": "return true && (actor === \"lead\"",
    "expect": "latest journal anchor",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Durable delayed result current branch",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "if (this.messageResults.has(message) && !this.messageAuthorized()) return;",
    "replace": "if (false) return;",
    "expect": "latest journal anchor",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Durable parent grant at body boundary",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "if (!messageRequest(value) || allowedMessages && await allowedMessages()) {",
    "replace": "if (true) {",
    "expect": "parent relay rechecks a revoked recipient",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable canceled pending send",
    "file": "extensions/subagents/index.ts",
    "find": "const current = () => !signal?.aborted && authorize()",
    "replace": "const current = () => authorize()",
    "expect": "send honors cancellation",
    "tests": [
      "test/agent-grant-mailbox.test.ts"
    ]
  },
  {
    "name": "Durable runtime receipt event",
    "file": "extensions/subagents/index.ts",
    "find": "if (offer) await ackTeamMessage(ctx.sessionManager, offer.ref);",
    "replace": "if (false && offer) await ackTeamMessage(ctx.sessionManager, offer.ref);",
    "expect": "records a real child-to-lead receipt",
    "tests": [
      "test/e2e/ultracode.e2e.ts"
    ]
  },
  {
    "name": "Durable observer branch continuity",
    "file": "extensions/ultracode.ts",
    "find": "if (messageAnchor?.runId === snapshot.id && !latest?.sessionManager.getBranch().some(e => e.id === messageAnchor!.entry)) throw new Error(\"Ultracode branch changed before publication\");",
    "replace": "if (false) throw new Error(\"Ultracode branch changed before publication\");",
    "expect": "unrelated observations cannot reanchor",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Durable post-grant branch boundary",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "root ? root.child(id)?.messagesAvailable() === true",
    "replace": "root ? true",
    "expect": "root relay withholds a reply",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable stage reply until final validation",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "const reply = await send(value);",
    "replace": "const reply = await send(value); result = reply;",
    "expect": "root relay withholds a reply",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  },
  {
    "name": "Durable checkpoint cannot invent received messages",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "validMessageTransition(messages.get(message.id), message, !prior && raw.messageCheckpoint === true)",
    "replace": "validMessageTransition(messages.get(message.id), message, raw.messageCheckpoint === true)",
    "expect": "delta fold rejects changed content",
    "tests": [
      "test/ultracode-messages.test.ts"
    ]
  }
];
