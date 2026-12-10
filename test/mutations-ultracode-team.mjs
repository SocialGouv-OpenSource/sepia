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
    "find": "if (this.closed) return { ok: true };",
    "replace": "if (false) return { ok: true };",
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
    "find": "if (!(await send({ op: \"probe\" })).ok) latest?.abort();",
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
    "find": "signal: latest.signal",
    "replace": "signal: undefined",
    "expect": "current cancellation signal",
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
