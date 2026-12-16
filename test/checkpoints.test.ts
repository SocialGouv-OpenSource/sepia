import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { it, type TestContext } from "node:test";
import { checkpointAction, checkpointInvocation, runCheckpointCLI, type CheckpointAction } from "../supervisor/checkpoints.ts";
import { invocation } from "../supervisor/public-start.ts";
import { checkpointAccess } from "../supervisor/task-review-policy.ts";

const prefix = ["self", "checkpoints"];
const pair = "a".repeat(96), revision = "b".repeat(96), epoch = "c".repeat(96);
const ids = Array.from({ length: 25 }, (_, i) => i.toString(16).padStart(96, "0"));
const restore: Extract<CheckpointAction, { action: "restore" }> = { action: "restore", revision, files: [ids[1], ids[0]], confirm: true };
const refuse = /SEPIA_CONTROLLER_REFUSED/;

it("checkpoint invocation requires the exact project command and explicit confirmation", () => {
	function accepts(tail: string[], request: CheckpointAction) {
		const words = [...prefix, ...tail];
		assert.deepEqual(checkpointInvocation(words), request);
		assert.deepEqual(invocation(words), { mode: "checkpoints", request });
		assert.deepEqual(checkpointAction(request), request);
	}
	accepts(["review"], { action: "review" });
	accepts(["enable", "--confirm"], { action: "enable", confirm: true });
	for (const key of ["empty", pair]) {
		accepts(["disable", key, "--confirm"], { action: "disable", revision: key === "empty" ? "" : key, confirm: true });
	}
	for (const files of [[ids[0]], [...restore.files], ids.slice(0, 24)]) {
		accepts(["restore", revision, "--confirm=" + files.join(",")], { ...restore, files });
	}

	const select = "--confirm=" + ids[0];
	for (const tail of [
		[], ["list"], ["review", "--confirm"], ["--session", "current.jsonl", "review"],
		["enable"], ["enable", "--yes"], ["enable", "--confirm", "extra"],
		["disable"], ["disable", "--confirm"], ["disable", "", "--confirm"], ["disable", "empty"],
		["disable", "empty", "--yes"], ["disable", pair, select], ["disable", pair, "--confirm", "extra"],
		["restore"], ["restore", revision], ["restore", revision, "--confirm"], ["restore", revision, "--confirm="],
		["restore", "empty", select], ["restore", revision, ids[0]], ["restore", revision, "--preview=" + ids[0]],
		["restore", revision, select + ","], ["restore", revision, select + "," + ids[0]],
		["restore", revision, "--confirm=" + ids.join(",")], ["restore", revision, "--confirm=src/foo.ts"],
		["restore", revision, select, "extra"], ["restore", revision, select, "--confirm"],
	]) {
		assert.throws(() => checkpointInvocation([...prefix, ...tail]), refuse);
		assert.throws(() => invocation([...prefix, ...tail]), /SEPIA_BOOTSTRAP_REFUSED/);
	}
	for (const words of [["other", "checkpoints", "review"], ["self", "checkpoint", "review"]]) {
		assert.throws(() => checkpointInvocation(words), refuse);
		assert.throws(() => invocation(words), /SEPIA_BOOTSTRAP_REFUSED/);
	}
});

it("checkpoint actions require exact fields and up to 24 distinct opaque file IDs", () => {
	const files = ids.slice(0, 24);
	const frozen = checkpointAction({ ...restore, files });
	files[0] = ids[24];
	assert.deepEqual(frozen, { ...restore, files: ids.slice(0, 24) });
	for (const value of [
		null, [], {}, { action: "review", confirm: true }, { action: "review", folder: "/project" },
		{ action: "enable" }, { action: "enable", confirm: true, revision }, { action: "disable", confirm: true },
		{ action: "disable", revision: pair, confirm: true, files: [] }, { ...restore, action: "apply" },
		{ ...restore, project: "/project" }, { ...restore, path: "src/a" }, { ...restore, epoch },
	]) assert.throws(() => checkpointAction(value), refuse);
	for (const confirm of [undefined, 1, "true", false, null]) {
		assert.throws(() => checkpointAction({ action: "enable", confirm }), refuse);
		assert.throws(() => checkpointAction({ action: "disable", revision: pair, confirm }), refuse);
		assert.throws(() => checkpointAction({ ...restore, confirm }), refuse);
	}
	for (const files of [undefined, [], ids[0], ids, [ids[0], ids[0]], [false], [ids[0], null]]) {
		assert.throws(() => checkpointAction({ ...restore, files }), refuse);
	}
	for (const bad of ["", "empty", "../x", "/src/a", "a".repeat(95), "a".repeat(97), "g".repeat(96), "A".repeat(96)]) {
		assert.throws(() => checkpointAction({ ...restore, revision: bad }), refuse);
		assert.throws(() => checkpointAction({ ...restore, files: [ids[0], bad] }), refuse);
		if (bad) assert.throws(() => checkpointAction({ action: "disable", revision: bad, confirm: true }), refuse);
	}
});

function workspace(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "sepia-checkpoints-"));
	t.after(() => rmSync(root, { force: true, recursive: true }));
	const Vault = join(root, "sandbox-v1"), Project = join(root, "checkout"), ID = "d".repeat(64);
	const workspace = join(Vault, "slots", ID, "control/workspace");
	const folders = [join(root, "agent"), join(Project, ".pi"), join(workspace, "current/.pi"), join(workspace, "previous/.pi")];
	const [user, project, current, previous] = folders.map((dir) => {
		mkdirSync(join(dir, "sepia"), { recursive: true });
		return join(dir, "sepia/permissions.json");
	});
	const Policy = {
		Slots: 1, Bytes: 100000, Entries: 100, Transcript: { Bytes: 1000, FileBytes: 100, Files: 2 },
		Workspace: { Bytes: 1000, Entries: 20, Depth: 3 },
	};
	const source = { Vault, Project, ID, Selection: ["src"], Policy };
	const access = (paths: string[]) => checkpointAccess(Vault, Project, ID, paths);
	return { root, user, project, current, previous, source, access };
}

it("checkpoint grants intersect user project current previous and directory policies", (t) => {
	const { user, project, current, previous, source, access } = workspace(t);
	const paths = ["user.ts", "host.ts", "virtual.ts", "prior.ts", "ask.ts", "ok.ts", "demo.key", "src/lib/a", "src/lib/b", "gone/x"];
	const baseline = access(paths);
	assert.deepEqual(baseline.Digests, Array(4).fill("absent"));
	assert.deepEqual(baseline.Allowed, [
		"ask.ts", "gone", "gone/x", "host.ts", "ok.ts", "prior.ts", "src", "src/lib", "src/lib/a", "src/lib/b", "user.ts", "virtual.ts",
	]);
	writeFileSync(user, JSON.stringify({ deny: ["edit(user.ts)"] }));
	writeFileSync(project, JSON.stringify({ deny: ["read(" + source.Project + "/host.ts)"] }));
	writeFileSync(current, JSON.stringify({ deny: ["write(/project/virtual.ts)"] }));
	writeFileSync(previous, JSON.stringify({ deny: ["read(prior.ts)", "write(gone)"], ask: ["read(ask.ts)"] }));
	const result = access(paths);
	assert.deepEqual(result.Allowed, ["ok.ts", "src", "src/lib", "src/lib/a", "src/lib/b"]);
	assert.equal(new Set(result.Digests).size, 4);
	assert.ok(!result.Digests.includes("absent"));
	writeFileSync(user, JSON.stringify({ defaultMode: "plan" }));
	assert.deepEqual(access(paths).Allowed, []);
	writeFileSync(previous, "{");
	assert.throws(() => access(paths), /SEPIA_TASK_POLICY_REFUSED/);
});

it("checkpoint grants refuse invalid discovery paths before granting any parent", (t) => {
	const { access } = workspace(t);
	for (const path of ["", "/tmp/file", ".", "..", "lib/../a", "lib//a", "lib/./a", "lib/", ".hidden", "lib/.hidden/a"]) {
		assert.throws(() => access(["ok", path]), /SEPIA_TASK_POLICY_REFUSED/);
	}
});

// The synthetic controller receives only this fixture's packet on fd 3. Record
// one bit per call so failures and missing acknowledgements cannot hide retries.
type Step = { request: object; reply?: object; failure?: string };
function cli(t: TestContext) {
	const { root, source, previous } = workspace(t);
	writeFileSync(previous, JSON.stringify({ ask: ["read(held.ts)"] }));
	const program = join(root, "checkpoint.mjs"), trace = join(root, "trace");
	const paths = ["src/a", "held.ts"];
	const discover = { request: { Action: "paths" }, reply: { status: "paths", enabled: true, pair, epoch, paths } };
	const Access = checkpointAccess(source.Vault, source.Project, source.ID, paths);
	const review = { Action: "review", Pair: pair, Epoch: epoch, Access };
	const apply = { ...review, Action: "restore", Files: restore.files, Revision: revision, Confirm: true };
	const run = async (op: CheckpointAction, steps: Step[], code: number, result: object) => {
		const plan = steps.map((step) => ({
			...step, request: { Version: 1, Operation: "checkpoint", ...source, ...step.request },
		}));
		writeFileSync(trace, "");
		writeFileSync(program, [
			"#!" + process.execPath,
			"import { appendFileSync, readFileSync, writeSync } from 'node:fs';",
			"import { isDeepStrictEqual } from 'node:util';",
			"const trace = " + JSON.stringify(trace) + ";",
			"const plan = " + JSON.stringify(plan) + ";",
			"const step = plan[readFileSync(trace).length];",
			"const packet = JSON.parse(readFileSync(3, 'utf8'));",
			"appendFileSync(trace, isDeepStrictEqual(packet, step?.request) ? '1' : '0');",
			"if (!step) process.exit(1);",
			"if (step.failure) { writeSync(5, 'SEPIA_CONTROLLER_' + step.failure + '\\n'); process.exitCode = 78; }",
			"else if (step.reply) process.stdout.write(JSON.stringify(step.reply));",
		].join("\n"), { mode: 0o700 });
		let text = "";
		const stream = new Writable({ write(chunk, _encoding, done) { text += chunk.toString(); done(); } });
		const exit = await runCheckpointCLI(program, source, op, stream);
		assert.equal(readFileSync(trace, "utf8"), "1".repeat(steps.length));
		assert.equal(exit, code);
		assert.ok(text.endsWith("\n"));
		assert.equal(text.split("\n").length, 2);
		assert.deepEqual(JSON.parse(text), result);
	};
	return { run, project: source.Project, discover, review, apply };
}

const row = { path: "src/a", id: ids[1], kind: "add", diff: "+ok\n", currentMode: 0, previousMode: 0o600, createParents: ["src"] };
const preview = { status: "review", enabled: true, pair, revision, blocked: 1, changes: [row] };

it("checkpoint CLI binds policy and epoch without disclosing discovery data", async (t) => {
	const { run, project, discover, review, apply } = cli(t);
	assert.deepEqual(review.Access.Allowed, ["src", "src/a"]);
	await run({ action: "review" }, [discover, {
		request: review, reply: { ...preview, epoch, paths: discover.reply.paths, changes: [{ ...row, epoch }] },
	}], 0, { ...preview, project });
	const restored = { status: "restored", restored: restore.files };
	await run(restore, [discover, { request: apply, reply: { ...restored, pair: "f".repeat(96), epoch } }], 0, { ...restored, project });
	await run({ action: "enable", confirm: true }, [{
		request: { Action: "enable", Revision: "", Confirm: true }, reply: { status: "enabled", enabled: true },
	}], 0, { status: "enabled", project });
	await run({ action: "disable", revision: pair, confirm: true }, [{
		request: { Action: "disable", Revision: pair, Confirm: true }, reply: { status: "disabled", enabled: false },
	}], 0, { status: "disabled", project });
});

it("checkpoint CLI refuses incomplete discovery and unapproved previews", async (t) => {
	const { run, project, discover, review } = cli(t);
	const op = { action: "review" } as const;
	for (const bad of [{ epoch: undefined }, { epoch: "short" }, { paths: ["ok", "ok"] }]) {
		await run(op, [{ request: discover.request, reply: { ...discover.reply, ...bad } }], 78, { status: "refused" });
	}
	for (const change of [{ ...row, path: "held.ts" }, { ...row, createParents: ["held.ts"] }, { ...row, path: "src" }]) {
		await run(op, [discover, { request: review, reply: { ...preview, changes: [change] } }], 78, { status: "refused" });
	}
	const limited = { status: "limited", pair, enabled: true };
	await run(op, [{ request: discover.request, reply: limited }], 0, {
		status: "review", enabled: true, limited: true, pair, project, revision: "", blocked: 0, changes: [],
	});
	await run(restore, [{ request: discover.request, reply: limited }], 82, { status: "conflict" });
});

it("checkpoint CLI reports conflicts and never replays an uncertain restore", async (t) => {
	const { run, discover, apply } = cli(t);
	const ack = { status: "restored", restored: restore.files, pair: "f".repeat(96) };
	for (const reply of [undefined, { ...ack, pair }, { ...ack, restored: [ids[1]] }]) {
		await run(restore, [discover, { request: apply, reply }], 81, { status: "recovery" });
	}
	await run(restore, [discover, { request: apply, reply: { status: "refused" } }], 78, { status: "refused" });
	await run(restore, [discover, { request: apply, failure: "CHANGED" }], 82, { status: "conflict" });
	await run(restore, [{ request: discover.request, failure: "CAPACITY" }], 79, { status: "capacity" });
	await run(restore, [{ request: discover.request, failure: "BUSY" }], 80, { status: "busy" });
});
