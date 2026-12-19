export const mutations = [
  {
    name: "Team scoped call admission",
    file: "extensions/shared/ultracode-run.ts",
    find: 'this.calls.add(JSON.stringify([actor ?? "lead", id]))',
    replace: 'this.calls.add(id)',
    expect: "leader and descendant call identities",
    tests: ["test/ultracode-team.test.ts"],
  },
  {
    name: "Team scoped call result",
    file: "extensions/shared/ultracode-run.ts",
    find: 'this.calls.delete(JSON.stringify([actor ?? "lead", id]))',
    replace: 'this.calls.delete(id)',
    expect: "leader and descendant call identities",
    tests: ["test/ultracode-team.test.ts"],
  },
  {
    "name": "Team descendant tool admission",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "this.managed && !this.run.admitTool(`${this.id}:${value.id}`, this.id, value.name)",
    "replace": "false",
    "expect": "serializes sibling",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team scope incarnation",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "this.generation === this.run.generation && this.epoch === this.run.snapshot()?.id",
    "replace": "this.epoch === this.run.snapshot()?.id",
    "expect": "old-incarnation",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team parent lifetime",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "!this.closed && this.parentAvailable() && this.current()",
    "replace": "!this.closed && this.current()",
    "expect": "closed ancestor",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team single physical stop",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "return this.stopping ??= Promise.resolve().then(() => this.stop());",
    "replace": "return Promise.resolve().then(() => this.stop());",
    "expect": "recursive stop is one",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team shutdown latch",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "if (uncertain) this.run.shutdownUnconfirmed();",
    "replace": "if (false) this.run.shutdownUnconfirmed();",
    "expect": "shutdown uncertainty remains",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team sealed reconciliation",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "for (const child of this.children.values()) child.reconcile(uncertain ? \"interrupted\" : \"stopped\");",
    "replace": "// no descendant reconciliation",
    "expect": "sealed ancestor exit",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team terminal status stable",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "if (this.closed) return this.repeated();",
    "replace": "if (false) return this.repeated();",
    "expect": "terminal lifecycle is idempotent",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team transport bound",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "Buffer.byteLength(request.placeholder) <= MAX_BYTES",
    "replace": "true",
    "expect": "malformed oversized",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team startup cancellation",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "if (!(await send({ op: \"probe\" })).ok) abortRelay(ctx);",
    "replace": "if (!(await send({ op: \"probe\" })).ok) {}",
    "expect": "unavailable upstream",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team semantic refusal remains local",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "return result;",
    "replace": "if (!result.ok) failed = true; return result;",
    "expect": "descendant refusal as a result",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team transport cancellation signal",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "latest.ui.input(TEAM_RPC, JSON.stringify(request), { signal });",
    "replace": "latest.ui.input(TEAM_RPC, JSON.stringify(request), {});",
    "expect": "relay carries the signal of its run and no deadline",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team actual delegate name",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "...(value.name ? { name: clean(value.name) } : {})",
    "replace": "...{}",
    "expect": "actual unique agent name",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team ordinary unlimited",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "if (!endpoint && !run?.active)",
    "replace": "if (!endpoint && !run)",
    "expect": "no team-budget registry cap",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team member tool accounting",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "if (member) member.tools++;",
    "replace": "if (false && member) member.tools++;",
    "expect": "retains parent provenance",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team restore parent membership",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "(member.parent !== \"lead\" && !ids.has(member.parent))",
    "replace": "false",
    "expect": "retains parent provenance",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team restored active agent inert",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "interrupted && [\"reserved\", \"running\", \"idle\"].includes(member.status) ? \"interrupted\" : member.status",
    "replace": "member.status",
    "expect": "retains parent provenance",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team unknown shutdown terminal state",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.state.status = \"interrupted\"; this.state.reason = \"shutdown\"; this.publish();",
    "replace": "this.publish();",
    "expect": "shutdown uncertainty remains",
    "tests": [
      "test/ultracode-team.test.ts"
    ]
  },
  {
    "name": "Team registry delta persisted",
    "file": "extensions/ultracode.ts",
    "find": "teamDelta: changed",
    "replace": "teamDelta: []",
    "expect": "one atomic entry",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  }
];

mutations.push(
 {name:"Team aborted child outcome", file:"extensions/subagents/runner.ts", find:"this.options.onSettled(record.aborted === true);", replace:"this.options.onSettled(false);", expect:"propagates aborted settlement", tests:["test/runner-records.test.ts"]},
 {name:"Team physical shutdown promise", file:"extensions/subagents/runner.ts", find:"return this.stopping ??= this.shutdown(graceMs);", replace:"return this.shutdown(graceMs);", expect:"concurrent stop callers share", tests:["test/runner-records.test.ts"]}
);

mutations.push({name:"Team deferred exit follow-up",file:"extensions/shared/ultracode-team.ts",find:"if (value.maySettle) this.run.settleAfterExit();",replace:"this.run.settleAfterExit();",expect:"unexpected exit cannot complete",tests:["test/ultracode-team.test.ts"]});

mutations.push(
 {name:"Team relay verifies current branch on duplicate",file:"extensions/shared/ultracode-run.ts",find:"this.observationsCurrent && this.admissionAuthority()",replace:"this.observationsCurrent",expect:"duplicate terminal receipts recheck",tests:["test/ultracode-team.test.ts"]},
 {name:"Team relay accepts old process exit during drain",file:"extensions/shared/ultracode-team.ts",find:"if (draining) return { ok: true };",replace:"if (draining) return denied();",expect:"old-scope settlement during drain",tests:["test/ultracode-extension.test.ts"]}
);

mutations.push({name:"Team final result during orderly stop",file:"extensions/shared/ultracode-run.ts",find:"return this.publish() && this.observationsCurrent;",replace:"return this.publish() && this.canRepeatObservation();",expect:"pending result can settle after admission closes",tests:["test/ultracode-team.test.ts"]});

mutations.push({name:"Team first exit remains distinct from finish",file:"extensions/shared/ultracode-team.ts",find:"if (draining) return { ok: true };",replace:"if (draining) return { ok: true }; if (this.closed) return this.repeated();",expect:"first exit reconciles descendants",tests:["test/ultracode-team.test.ts"]});

// The root confirms only observed work. A cancelled client cannot use a racing admission.
mutations.push(
 {"name":"Team relay result requires publication","file":"extensions/shared/ultracode-run.ts","find":"return this.publish() && this.observationsCurrent;","replace":"this.publish(); return true;","expect":"Team acknowledges result","tests":["test/ultracode-team.test.ts"]},
 {"name":"Team relay result requires pending tool","file":"extensions/shared/ultracode-team.ts","find":"if (!this.calls.delete(value.id)) return denied();","replace":"if (!this.calls.delete(value.id)) return { ok: true };","expect":"Team acknowledges result","tests":["test/ultracode-team.test.ts"]},
 {"name":"Team relay terminal receipt requires publication","file":"extensions/shared/ultracode-team.ts","find":"return { ok: !this.managed || this.run.observationsCurrent };","replace":"return { ok: true };","expect":"Team acknowledges finish","tests":["test/ultracode-team.test.ts"]},
 {"name":"Team relay turn requires current branch","file":"extensions/shared/ultracode-team.ts","find":"const ok = this.run.observationsCurrent;","replace":"const ok = ![\"recording\", \"shutdown\"].includes(this.run.snapshot()?.reason ?? \"\");","expect":"Team acknowledges turn","tests":["test/ultracode-team.test.ts"]},
 {"name":"Team relay rejects cancellation race","file":"extensions/shared/ultracode-team.ts","find":"if (signal.aborted || failed || typeof reply","replace":"if (failed || typeof reply","expect":"Team client rejects answers racing cancellation","tests":["test/ultracode-team.test.ts"]},
 {"name":"Team relay shares transport failure","file":"extensions/shared/ultracode-team.ts","find":"if (signal.aborted || failed || typeof reply","replace":"if (signal.aborted || typeof reply","expect":"Team client rejects an answer after a concurrent transport failure","tests":["test/ultracode-team.test.ts"]},
 {"name":"Team relay observes RPC shutdown","file":"extensions/shared/ultracode-team.ts","find":"process.once(name, ended);","replace":"void name;","expect":"startup cancels on SIGTERM","tests":["test/e2e/ultracode-team-deadline.e2e.ts"]}
);

// A delegate's relay waits for its root's durable observation and ends only on cancellation: no clock deadline.
const relayCall = 'const reply = await latest.ui.input(TEAM_RPC, JSON.stringify(request), { signal });';
const relayDeadline = 'const reply = await latest.ui.input(TEAM_RPC, JSON.stringify(request), { signal, timeout: 3_000 });';
const relaySignal = 'const signal = run === undefined ? closed.signal : AbortSignal.any([run, closed.signal]);';
const relayInput = 'input.on("end", ended);\n\t\tinput.on("close", ended);';
mutations.push(
 {name:"Team relay has no clock deadline",file:"extensions/shared/ultracode-team.ts",find:relayCall,replace:relayDeadline,expect:"relay carries the signal of its run and no deadline",tests:["test/ultracode-team.test.ts"]},
 {name:"Team relay survives a slow durable root",file:"extensions/shared/ultracode-team.ts",find:relayCall,replace:relayDeadline,expect:'answers its "tool" relay',tests:["test/e2e/ultracode-team-deadline.e2e.ts"]},
 {name:"Team relay carries the signal of its run",file:"extensions/shared/ultracode-team.ts",find:relaySignal,replace:'const signal = closed.signal; void run;',expect:"relay carries the signal of its run and no deadline",tests:["test/ultracode-team.test.ts"]},
 {name:"Team relay aborted with its run",file:"extensions/shared/ultracode-team.ts",find:relaySignal,replace:'const signal = closed.signal; void run;',expect:"The abort of a delegate's run ends its pending relay",tests:["test/e2e/ultracode-team-deadline.e2e.ts"]},
 {name:"Team relay ends when its input ends",file:"extensions/shared/ultracode-team.ts",find:relayInput,replace:'',expect:"ends when this process's input ends",tests:["test/ultracode-team.test.ts"]},
 {name:"Team relay ends when its delegate ends",file:"extensions/shared/ultracode-team.ts",find:relayInput,replace:'',expect:"waiting for its startup answer ends its relay",tests:["test/e2e/ultracode-team-deadline.e2e.ts"]},
 {name:"Team relay knows an ended input",file:"extensions/shared/ultracode-team.ts",find:'if ((input.readableEnded || input.destroyed) && !closed.signal.aborted) closed.abort();',replace:'if (false) closed.abort();',expect:"whose input has already ended relays nothing",tests:["test/ultracode-team.test.ts"]},
 {name:"Team relay ends when its input closes",file:"extensions/shared/ultracode-team.ts",find:'\t\tinput.on("close", ended);\n',replace:'',expect:"ends when this process's input closes",tests:["test/ultracode-team.test.ts"]},
 {name:"Team relay knows a destroyed input",file:"extensions/shared/ultracode-team.ts",find:'if ((input.readableEnded || input.destroyed) && !closed.signal.aborted) closed.abort();',replace:'if (input.readableEnded && !closed.signal.aborted) closed.abort();',expect:"whose input is already destroyed relays nothing",tests:["test/ultracode-team.test.ts"]}
);
