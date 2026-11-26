import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { threadTime } from "./fixtures/thread-time.ts";
import { loadConfig, userConfigPath } from "../extensions/permissions/config.ts";
import { MODE_FILE, publishMode } from "../extensions/shared/state.ts";
import { htmlToText, pageTitle, parseDuckDuckGoResults } from "../extensions/web/html.ts";
import {
	createTeamDir,
	isValidMemberName,
	listMembers,
	messageId,
	readMember,
	sendMessage,
	takeMessages,
	type TeamMember,
	watchInbox,
	writeMember,
} from "../extensions/subagents/team.ts";
import { type Json, mergeMissing } from "../scripts/merge.ts";

// A team directory is made in the temporary directory, and some of these tests write next to
// it: all of it happens under a folder of their own, new at each run.
process.env.TMPDIR = mkdtempSync(path.join(os.tmpdir(), "sepia-team-tests-"));

function member(name: string, status: TeamMember["status"] = "running"): TeamMember {
	return { name, agent: "general", task: "", status, startedAt: Date.now(), updatedAt: Date.now() };
}

function team(...names: string[]): string {
	const dir = createTeamDir();
	for (const name of names) writeMember(dir, member(name));
	return dir;
}

const TEAM_RECORD_BYTES = 1024 * 1024;

function fillRecord<K extends string, T extends Record<K, string>>(record: T, key: K, bytes: number): T {
	const withEscapes = { ...record, [key]: "é\n\"" };
	return { ...withEscapes, [key]: withEscapes[key] + "x".repeat(bytes - Buffer.byteLength(JSON.stringify(withEscapes))) };
}

describe("team mailbox", () => {
	it("sends exactly one MiB including the encoded message envelope, but not one byte more", () => {
		const dir = team("lead", "a");
		const [sample] = sendMessage(dir, "lead", "a", "");
		takeMessages(dir, "a");
		const { body } = fillRecord(sample, "body", TEAM_RECORD_BYTES);
		const [sent] = sendMessage(dir, "lead", "a", body);
		const inbox = path.join(dir, "inbox", "a");
		assert.equal(readFileSync(path.join(inbox, `${sent.id}.json`)).length, TEAM_RECORD_BYTES);
		assert.throws(() => sendMessage(dir, "lead", "a", body + "x"), /Team record exceeds 1048576 bytes/);
		assert.deepEqual(readdirSync(inbox), [`${sent.id}.json`]);
		assert.equal(takeMessages(dir, "a")[0]?.body === body, true);
	});

	it("validates every broadcast envelope before depositing any message", () => {
		const dir = team("lead");
		writeMember(dir, { ...member("a"), startedAt: 1 });
		writeMember(dir, { ...member("longer"), startedAt: 2 });
		const [sample] = sendMessage(dir, "lead", "a", "");
		takeMessages(dir, "a");
		const { body } = fillRecord(sample, "body", TEAM_RECORD_BYTES);
		assert.throws(() => sendMessage(dir, "lead", "*", body), /Team record exceeds 1048576 bytes/);
		assert.deepEqual(readdirSync(path.join(dir, "inbox", "a")), []);
		assert.equal(existsSync(path.join(dir, "inbox", "longer")), false);
	});

	it("archives an oversized inbox record without delivering it and takes the next one", () => {
		const dir = team("lead", "a");
		const inbox = path.join(dir, "inbox", "lead");
		mkdirSync(inbox);
		const message = { id: "1", from: "a", to: "lead", body: "", sentAt: 1 };
		const oversized = fillRecord(message, "body", TEAM_RECORD_BYTES + 1);
		const next = { ...message, id: "2", body: "hello" };
		writeFileSync(path.join(inbox, "1.json"), JSON.stringify(oversized));
		writeFileSync(path.join(inbox, "2.json"), JSON.stringify(next));
		assert.deepEqual(takeMessages(dir, "lead").map(({ id }) => id), [next.id]);
		assert.deepEqual(readdirSync(inbox), []);
		assert.deepEqual(readdirSync(path.join(dir, "read", "lead")).sort(), ["1.json", "2.json"]);
	});

	it("rejects an oversized member update without replacing the saved record", () => {
		const dir = team("lead");
		const exact = fillRecord(member("a"), "task", TEAM_RECORD_BYTES);
		const file = path.join(dir, "members", "a.json");
		writeMember(dir, exact);
		assert.equal(readFileSync(file).length, TEAM_RECORD_BYTES);
		assert.equal(readMember(dir, "a")?.task === exact.task, true);
		const oversized = { ...exact, task: exact.task + "x" };
		assert.throws(() => writeMember(dir, oversized), /Team record exceeds 1048576 bytes/);
		assert.equal(readMember(dir, "a")?.task === exact.task, true);
	});

	it("ignores an oversized member record both by name and when listing the team", () => {
		const dir = team("lead");
		const oversized = fillRecord(member("b"), "task", TEAM_RECORD_BYTES + 1);
		writeFileSync(path.join(dir, "members", "b.json"), JSON.stringify(oversized));
		assert.equal(readMember(dir, "b") === undefined, true);
		assert.deepEqual(listMembers(dir).map(({ name }) => name), ["lead"]);
	});

	it("rejects names that could escape the team directory", () => {
		for (const name of ["../x", "a/b", "..", "", ".hidden", "a b", "x".repeat(41), "a\\b", "a\0b"]) {
			assert.equal(isValidMemberName(name), false, JSON.stringify(name));
		}
		const dir = team("lead");
		assert.throws(() => sendMessage(dir, "lead", "../../etc", "x"), /Invalid agent name/);
		assert.throws(() => sendMessage(dir, "../lead", "lead", "x"), /Invalid agent name/);
		assert.throws(() => takeMessages(dir, "../lead"), /Invalid agent name/);
		assert.throws(() => writeMember(dir, member("../evil")), /Invalid agent name/);
		assert.deepEqual(readdirSync(path.dirname(dir)).filter((entry) => entry === "evil.json" || entry === "etc"), []);
	});

	it("does not take a member's name from what its file says: a file another agent rewrote names nobody", () => {
		const dir = team("lead", "a");
		// A member file is in a folder every agent of the team may write to.
		mkdirSync(path.join(dir, "..", "protected"), { recursive: true });
		writeFileSync(path.join(dir, "members", "b.json"), JSON.stringify({ ...member("b"), name: "../../protected" }));
		writeFileSync(path.join(dir, "members", "c.json"), JSON.stringify({ ...member("c"), name: "a" }));
		writeFileSync(path.join(dir, "members", "d.json"), "null");
		writeFileSync(path.join(dir, "members", "e.json"), JSON.stringify({ ...member("e"), startedAt: "soon" }));
		assert.deepEqual(listMembers(dir).map((entry) => entry.name).sort(), ["a", "lead"]);
		for (const name of ["b", "c", "d", "e"]) assert.equal(readMember(dir, name), undefined);
		const sent = sendMessage(dir, "lead", "*", "to everyone");
		assert.deepEqual(sent.map((message) => message.to), ["a"]);
		assert.deepEqual(readdirSync(path.join(dir, "..", "protected")), []);
	});

	it("takes for a message only what is one, written for its reader: anything else is put aside unread", () => {
		const dir = team("lead", "a");
		const inbox = path.join(dir, "inbox", "lead");
		mkdirSync(inbox, { recursive: true });
		const good = { id: "1", from: "a", to: "lead", body: "hello", sentAt: 1 };
		const files: [string, unknown][] = [["00-number.json", 1], ["01-list.json", [good]], ["02-no-body.json", { ...good, body: undefined }], ["03-number-as-sender.json", { ...good, from: 7 }], ["04-for-another.json", { ...good, to: "a" }], ["05-good.json", good]];
		for (const [name, content] of files) writeFileSync(path.join(inbox, name), JSON.stringify(content));
		assert.deepEqual(takeMessages(dir, "lead"), [good]);
		assert.deepEqual(readdirSync(inbox), []);
	});

	it("does not follow a link put in the place of a folder or a file of the team", () => {
		const dir = team("lead", "a");
		const outside = path.join(dir, "..", "outside");
		mkdirSync(outside, { recursive: true });
		const kept = { id: "9", from: "x", to: "lead", body: "not a message of the team", sentAt: 1 };
		writeFileSync(path.join(outside, "package.json"), JSON.stringify(kept));
		// An inbox that leads elsewhere: nothing is read from there, nothing moved out of it.
		mkdirSync(path.join(dir, "inbox"), { recursive: true });
		symlinkSync(outside, path.join(dir, "inbox", "lead"));
		assert.deepEqual(takeMessages(dir, "lead"), []);
		assert.deepEqual(readdirSync(outside), ["package.json"]);
		// The inbox of a recipient that leads elsewhere: nothing is written there.
		symlinkSync(outside, path.join(dir, "inbox", "a"));
		assert.throws(() => sendMessage(dir, "lead", "a", "hello"), /not a folder of this team/);
		assert.deepEqual(readdirSync(outside), ["package.json"]);
		// A message that is a link to a file elsewhere is not read.
		const other = team("lead", "b");
		mkdirSync(path.join(other, "inbox", "lead"), { recursive: true });
		symlinkSync(path.join(outside, "package.json"), path.join(other, "inbox", "lead", "1.json"));
		assert.deepEqual(takeMessages(other, "lead"), []);
		// The folder of what was read that leads elsewhere: a message is not moved there.
		const third = team("lead", "c");
		sendMessage(third, "c", "lead", "hello");
		mkdirSync(path.join(third, "read"), { recursive: true });
		symlinkSync(outside, path.join(third, "read", "lead"));
		assert.deepEqual(takeMessages(third, "lead"), []);
		assert.deepEqual(readdirSync(outside), ["package.json"]);
	});

	it("ends, and takes the message it looked at, never what is put in the place of one between its look and its read: a pipe, a link to a device", () => {
		const fixture = new URL("./fixtures/swapped-read.ts", import.meta.url).pathname;
		for (const [what, make] of [
			["a pipe no one writes to", (beside: string) => (spawnSync("mkfifo", [path.join(beside, "fifo")]).status === 0 ? path.join(beside, "fifo") : assert.fail("mkfifo"))],
			["a link to a device that never ends", (beside: string) => (symlinkSync("/dev/zero", path.join(beside, "zero")), path.join(beside, "zero"))],
		] as const) {
			const dir = team("lead", "a");
			const beside = mkdtempSync(path.join(os.tmpdir(), "sepia-beside-"));
			const [message] = sendMessage(dir, "a", "lead", "hello");
			const file = path.join(dir, "inbox", "lead", `${message.id}.json`);
			const run = spawnSync("sh", ["-c", `ulimit -v ${4 << 20} && exec "$@"`, "sh", process.execPath, fixture, "inbox", dir, "lead", file, make(beside)], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
			assert.equal(run.status, 0, `${what}: taking the messages never ended, or took the memory it was given (${run.signal ?? ""} ${run.stderr.slice(-300)})`);
			const outcome = JSON.parse(run.stdout.trim().split("\n").pop() ?? "null") as { read: unknown; swapped: boolean; ms: number };
			assert.equal(outcome.swapped, true, `${what}: the message was not looked at before it was read`);
			// The message is read through the descriptor of its look: the one that was sent.
			assert.deepEqual(outcome.read, [message], what);
			assert.ok(outcome.ms < 5_000, `${what}: ${JSON.stringify(outcome)}`);
		}
	});

	it("writes the mode of the session through nothing another agent put there", () => {
		const dir = team("lead");
		const outside = path.join(dir, "..", "victim.json");
		writeFileSync(outside, "{}");
		// The name a draft used to have, and the file itself, as links to a file elsewhere.
		symlinkSync(outside, path.join(dir, `${MODE_FILE}.${process.pid}.tmp`));
		symlinkSync(outside, path.join(dir, MODE_FILE));
		publishMode(dir, "plan");
		assert.equal(readFileSync(outside, "utf8"), "{}");
		assert.equal(lstatSync(path.join(dir, MODE_FILE)).isFile(), true);
		assert.equal(readFileSync(path.join(dir, MODE_FILE), "utf8"), "plan");
	});

	it("delivers messages to the recipient only, oldest first, and only once", () => {
		const dir = team("lead", "a", "b");
		sendMessage(dir, "lead", "a", "first");
		sendMessage(dir, "b", "a", "second");
		sendMessage(dir, "lead", "b", "for b");
		assert.deepEqual(
			takeMessages(dir, "a").map((message) => [message.from, message.body]),
			[
				["lead", "first"],
				["b", "second"],
			],
		);
		assert.deepEqual(takeMessages(dir, "a"), []);
		assert.deepEqual(
			takeMessages(dir, "b").map((message) => message.body),
			["for b"],
		);
	});

	it("orders ids by time, then by the sender's sequence", () => {
		// Both orders of the same-instant pair are built, so the check cannot pass by luck.
		const late = messageId(1000, 7, 10, "b");
		const early = messageId(1000, 7, 2, "z");
		const before = messageId(999, 7, 99, "m");
		const after = messageId(1001, 7, 1, "a");
		assert.deepEqual([late, early, after, before].sort(), [before, early, late, after]);
		assert.deepEqual([early, late, before, after].sort(), [before, early, late, after]);
	});

	it("keeps taken messages in an archive instead of deleting them", () => {
		const dir = team("lead", "a");
		const [sent] = sendMessage(dir, "lead", "a", "keep me");
		takeMessages(dir, "a");
		assert.equal(existsSync(path.join(dir, "read", "a", `${sent.id}.json`)), true);
	});

	it("refuses a recipient that is unknown or has ended, naming who is there", () => {
		const dir = team("lead", "a");
		writeMember(dir, member("gone", "stopped"));
		writeMember(dir, member("broken", "failed"));
		assert.throws(() => sendMessage(dir, "lead", "nobody", "x"), /No agent named "nobody".*Members: .*a/);
		assert.throws(() => sendMessage(dir, "lead", "gone", "x"), /Agent "gone" has ended \(stopped\)/);
		assert.throws(() => sendMessage(dir, "lead", "broken", "x"), /Agent "broken" has ended \(failed\)/);
	});

	it("broadcasts to every live member except the sender", () => {
		const dir = team("lead", "a", "b");
		writeMember(dir, member("idle-one", "idle"));
		writeMember(dir, member("gone", "stopped"));
		const recipients = sendMessage(dir, "a", "*", "hello all").map((message) => message.to);
		assert.deepEqual(recipients.sort(), ["b", "idle-one", "lead"]);
		assert.deepEqual(takeMessages(dir, "a"), []);
	});

	it("lists members in the order they joined", () => {
		const dir = createTeamDir();
		writeMember(dir, { ...member("second"), startedAt: 2 });
		writeMember(dir, { ...member("first"), startedAt: 1 });
		assert.deepEqual(
			listMembers(dir).map((entry) => entry.name),
			["first", "second"],
		);
	});

	it("hands arriving messages to a watcher, including ones sent before it started", async () => {
		const dir = team("lead", "a");
		sendMessage(dir, "lead", "a", "early");
		const received: string[] = [];
		const stop = watchInbox(dir, "a", (messages) => received.push(...messages.map((message) => message.body)), 50);
		try {
			sendMessage(dir, "lead", "a", "late");
			const deadline = Date.now() + 5000;
			while (received.length < 2 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
			assert.deepEqual(received, ["early", "late"]);
		} finally {
			stop();
		}
	});
});

describe("mergeMissing", () => {
	const defaults: Json = {
		defaultTools: ["+grep", "+find"],
		enableInstallTelemetry: false,
		mcpServers: { playwright: { command: "npx", args: ["-y", "@playwright/mcp@1"] } },
		classifier: { models: ["a/b"], timeoutMs: 30000 },
	};
	const options = { setPaths: ["defaultTools"], unitPaths: ["mcpServers"] };

	it("returns the defaults for a missing file", () => {
		const { value, changes } = mergeMissing(defaults, undefined, options);
		assert.deepEqual(value, defaults);
		assert.deepEqual(changes, [{ path: "", kind: "added" }]);
	});

	it("adds missing keys and keeps every value the user set", () => {
		const current: Json = { theme: "dark", enableInstallTelemetry: true, classifier: { timeoutMs: 5 } };
		const { value, changes } = mergeMissing(defaults, current, options);
		assert.deepEqual(value, {
			theme: "dark",
			enableInstallTelemetry: true,
			classifier: { timeoutMs: 5, models: ["a/b"] },
			defaultTools: ["+grep", "+find"],
			mcpServers: { playwright: { command: "npx", args: ["-y", "@playwright/mcp@1"] } },
		});
		assert.deepEqual(
			changes.map((change) => `${change.kind} ${change.path}`),
			["added defaultTools", "kept enableInstallTelemetry", "added mcpServers", "added classifier.models", "kept classifier.timeoutMs"],
		);
	});

	it("extends a set-like list without dropping or duplicating the user's entries", () => {
		const { value } = mergeMissing(defaults, { defaultTools: ["+find", "-write"] }, options);
		assert.deepEqual((value as { defaultTools: string[] }).defaultTools, ["+find", "-write", "+grep"]);
	});

	it("treats any other list as one value and leaves a different one alone", () => {
		const { value, changes } = mergeMissing(defaults, { classifier: { models: ["x/y"] } }, options);
		assert.deepEqual((value as { classifier: { models: string[] } }).classifier.models, ["x/y"]);
		assert.ok(changes.some((change) => change.kind === "kept" && change.path === "classifier.models"));
	});

	it("keeps an existing unit whole instead of merging into it", () => {
		const mine = { command: "bunx", args: ["@playwright/mcp"], env: { DEBUG: "1" } };
		const { value, changes } = mergeMissing(defaults, { mcpServers: { playwright: mine, other: { url: "https://x" } } }, options);
		assert.deepEqual((value as { mcpServers: Json }).mcpServers, { playwright: mine, other: { url: "https://x" } });
		assert.ok(changes.some((change) => change.kind === "kept" && change.path === "mcpServers.playwright"));
	});

	it("overwrites differing values only when forced, and never removes the user's own keys", () => {
		const current: Json = { theme: "dark", enableInstallTelemetry: true, defaultTools: ["-write"] };
		const { value, changes } = mergeMissing(defaults, current, { ...options, force: true });
		const merged = value as { theme: string; enableInstallTelemetry: boolean; defaultTools: string[] };
		assert.equal(merged.enableInstallTelemetry, false);
		assert.equal(merged.theme, "dark");
		assert.deepEqual(merged.defaultTools, ["-write", "+grep", "+find"]);
		assert.ok(changes.some((change) => change.kind === "overwritten" && change.path === "enableInstallTelemetry"));
	});

	it("is idempotent and does not modify its arguments", () => {
		const current: Json = { defaultTools: ["-write"] };
		const snapshot = structuredClone(current);
		const first = mergeMissing(defaults, current, options);
		assert.deepEqual(current, snapshot);
		const second = mergeMissing(defaults, first.value, options);
		assert.deepEqual(second.value, first.value);
		assert.deepEqual(
			second.changes.filter((change) => change.kind !== "kept"),
			[],
		);
	});

	// What loosens: rules that allow, tools, servers. An entry the file lacks may have been taken out.
	const rules: Json = { allow: ["a", "b", "c"], ask: ["p", "q"], deny: ["x", "y"], mcpServers: { playwright: { command: "node" }, other: { command: "sh" } } };
	const loosening = { setPaths: ["ask", "deny"], unitPaths: ["mcpServers"], looseningPaths: ["allow", "mcpServers"] };
	const summary = (changes: { kind: string; path: string; detail?: string }[]) => changes.map((change) => `${change.kind} ${change.path}${change.detail ? `: ${change.detail}` : ""}`);

	it("leaves a list that loosens as the user has it: an entry they removed is not added back, and is named", () => {
		const current: Json = { allow: ["c", "mine"], ask: ["p", "q"], deny: ["x", "y"], mcpServers: { playwright: { command: "node" }, other: { command: "sh" } } };
		const { value, changes } = mergeMissing(rules, current, loosening);
		assert.deepEqual((value as { allow: string[] }).allow, ["c", "mine"]);
		assert.deepEqual(summary(changes), ['kept allow: the defaults also hold: "a", "b"']);
		// A list of the user's that holds every default and more is theirs, and nothing is said of it.
		assert.deepEqual(mergeMissing(rules, { ...(rules as object), allow: ["mine", "a", "b", "c"] } as Json, loosening).changes, []);
		// An empty one is a list they have.
		assert.deepEqual((mergeMissing(rules, { ...(rules as object), allow: [] } as Json, loosening).value as { allow: string[] }).allow, []);
	});

	it("leaves the units of an object that loosens as the user has them: a server they removed is not added back, and is named", () => {
		const current: Json = { allow: ["a", "b", "c"], ask: ["p", "q"], deny: ["x", "y"], mcpServers: { mine: { url: "https://x" } } };
		const { value, changes } = mergeMissing(rules, current, loosening);
		assert.deepEqual((value as { mcpServers: Json }).mcpServers, { mine: { url: "https://x" } });
		assert.deepEqual(summary(changes), ["kept mcpServers: the defaults also hold: playwright, other"]);
		assert.deepEqual((mergeMissing(rules, { ...(rules as object), mcpServers: {} } as Json, loosening).value as { mcpServers: Json }).mcpServers, {});
	});

	it("still extends the lists that tighten, next to one that loosens", () => {
		const { value, changes } = mergeMissing(rules, { allow: ["a"], ask: ["mine"], deny: [], mcpServers: {} }, loosening);
		assert.deepEqual(value, { allow: ["a"], ask: ["mine", "p", "q"], deny: ["x", "y"], mcpServers: {} });
		assert.deepEqual(summary(changes), ['kept allow: the defaults also hold: "b", "c"', 'extended ask: "p", "q"', 'extended deny: "x", "y"', "kept mcpServers: the defaults also hold: playwright, other"]);
	});

	it("adds what loosens when the file does not hold the key, unless the file is one where an absent list was taken out", () => {
		const added = mergeMissing(rules, { ask: ["p", "q"], deny: ["x", "y"] }, loosening);
		assert.deepEqual(summary(added.changes), ["added allow", "added mcpServers"]);
		const kept = mergeMissing(rules, { ask: ["p", "q"], deny: ["x", "y"] }, { ...loosening, keepAbsent: true });
		assert.deepEqual(kept.value, { ask: ["p", "q"], deny: ["x", "y"] });
		assert.deepEqual(summary(kept.changes), ['kept allow: not in your file; the defaults hold: "a", "b", "c"', "kept mcpServers: not in your file; the defaults hold: playwright, other"]);
		// A file that does not exist yet gets everything, whatever the option.
		assert.deepEqual(mergeMissing(rules, undefined, { ...loosening, keepAbsent: true }).value, rules);
		// A default that holds nothing is not worth a line.
		assert.deepEqual(mergeMissing({ allow: [], mcpServers: {} }, {}, { ...loosening, keepAbsent: true }), { value: {}, changes: [] });
	});

	it("puts back what the defaults hold when forced, and keeps the entries of the user's own", () => {
		const current: Json = { allow: ["c", "mine"], ask: ["p", "q"], deny: ["x", "y"], mcpServers: { mine: { url: "https://x" }, other: { command: "bash" } } };
		const { value, changes } = mergeMissing(rules, current, { ...loosening, force: true });
		assert.deepEqual(value, { allow: ["c", "mine", "a", "b"], ask: ["p", "q"], deny: ["x", "y"], mcpServers: { mine: { url: "https://x" }, other: { command: "sh" }, playwright: { command: "node" } } });
		assert.deepEqual(changes.map((change) => `${change.kind} ${change.path}`), ["extended allow", "added mcpServers.playwright", "overwritten mcpServers.other"]);
		const absent = mergeMissing(rules, { ask: ["p", "q"], deny: ["x", "y"] }, { ...loosening, keepAbsent: true, force: true });
		assert.deepEqual(absent.value, { ask: ["p", "q"], deny: ["x", "y"], allow: ["a", "b", "c"], mcpServers: (rules as { mcpServers: Json }).mcpServers });
	});

	it("changes nothing at a second run over a list that loosens", () => {
		const current: Json = { allow: ["c"], ask: [], deny: [], mcpServers: {} };
		const first = mergeMissing(rules, current, loosening);
		const second = mergeMissing(rules, first.value, loosening);
		assert.deepEqual(second.value, first.value);
		assert.deepEqual(second.changes.filter((change) => change.kind !== "kept"), []);
	});
});

describe("applying the defaults to an agent directory", () => {
	const script = path.join(import.meta.dirname, "..", "scripts", "apply.ts");
	// A run that never ends is stopped: it then has no status.
	const apply = (agentDir: string, ...options: string[]) =>
		spawnSync(process.execPath, [script, ...options], { encoding: "utf8", env: { ...process.env, PI_CODING_AGENT_DIR: agentDir }, timeout: 20_000, killSignal: "SIGKILL" });
	const json = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
	/** Every file of a directory with what it holds, links by their target. */
	const snapshot = (directory: string): Record<string, string> =>
		Object.fromEntries(
			(readdirSync(directory, { recursive: true }) as string[]).sort().flatMap((name) => {
				const stats = lstatSync(path.join(directory, name));
				return stats.isDirectory() ? [] : [[name, stats.isSymbolicLink() ? "link" : readFileSync(path.join(directory, name), "utf8")]];
			}),
		);
	const defaults = (name: string) => json(path.join(import.meta.dirname, "..", "config", name));

	it("does not add back what the user removed from what loosens: a rule that allows, a tool, a server", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		assert.equal(apply(agentDir).status, 0);
		// The user wants to be asked before the agent reads the pages of the browser, does without one tool and without the browser's server.
		const rulesFile = userConfigPath(agentDir);
		const removed = ["mcp__playwright__browser_snapshot", "mcp__playwright__browser_take_screenshot"];
		const tightened = json(rulesFile);
		const allow = (tightened.allow as string[]).filter((rule) => !removed.includes(rule));
		assert.equal(allow.length, (tightened.allow as string[]).length - 2);
		writeFileSync(rulesFile, JSON.stringify({ ...tightened, allow, ask: ["bash(sudo:*)"], deny: ["read(**/.secrets/**)"] }));
		const settingsFile = path.join(agentDir, "settings.json");
		const tools = (json(settingsFile).defaultTools as string[]).filter((tool) => tool !== "+codemode");
		writeFileSync(settingsFile, JSON.stringify({ ...json(settingsFile), defaultTools: tools }));
		writeFileSync(path.join(agentDir, "mcp.json"), JSON.stringify({ mcpServers: {} }));

		const run = apply(agentDir);
		assert.equal(run.status, 0, run.stderr);
		assert.deepEqual(json(rulesFile).allow, allow, "a rule that allows was added back");
		assert.deepEqual(json(settingsFile).defaultTools, tools, "a tool was added back");
		assert.deepEqual(json(path.join(agentDir, "mcp.json")), { mcpServers: {} }, "a server was added back");
		// What the defaults hold and the files do not is named, for the user to add by hand.
		for (const named of [...removed, "+codemode", "playwright"]) assert.ok(run.stdout.includes(named), `${named} is not named in:\n${run.stdout}`);
		assert.match(run.stdout, /= kept allow: the defaults also hold/);
		// What tightens is put back.
		assert.deepEqual([...(json(rulesFile).ask as string[])].sort(), [...(defaults("permissions.json").ask as string[])].sort());
		assert.deepEqual([...(json(rulesFile).deny as string[])].sort(), [...(defaults("permissions.json").deny as string[])].sort());

		// A second run changes no file.
		const before = snapshot(agentDir);
		const again = apply(agentDir);
		assert.equal(again.status, 0, again.stderr);
		assert.deepEqual(snapshot(agentDir), before);
	});

	it("does not add back a list of rules that allow, or the servers, taken whole out of a file it made", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		assert.equal(apply(agentDir).status, 0);
		const rulesFile = userConfigPath(agentDir);
		const { allow: _allow, ...rest } = json(rulesFile);
		writeFileSync(rulesFile, JSON.stringify(rest));
		writeFileSync(path.join(agentDir, "mcp.json"), "{}");
		const run = apply(agentDir);
		assert.equal(run.status, 0, run.stderr);
		assert.deepEqual(json(rulesFile), rest);
		assert.deepEqual(json(path.join(agentDir, "mcp.json")), {});
		assert.match(run.stdout, /= kept allow: not in your file; the defaults hold: "mcp__playwright__browser_snapshot"/);
		assert.match(run.stdout, /= kept mcpServers: not in your file; the defaults hold: playwright/);
	});

	it("gives a settings file pi made before it the tools of the defaults, which that file has no list of yet", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ theme: "dark" }));
		assert.equal(apply(agentDir).status, 0);
		assert.deepEqual(json(path.join(agentDir, "settings.json")).defaultTools, defaults("settings.json").defaultTools);
	});

	it("puts back with --force what the defaults hold, keeps the entries of the user's own, and leaves a copy of the file", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		assert.equal(apply(agentDir).status, 0);
		const rulesFile = userConfigPath(agentDir);
		writeFileSync(rulesFile, JSON.stringify({ ...json(rulesFile), allow: ["bash(make:*)"] }));
		writeFileSync(path.join(agentDir, "mcp.json"), JSON.stringify({ mcpServers: { mine: { url: "https://mine.example/mcp" } } }));
		const run = apply(agentDir, "--force");
		assert.equal(run.status, 0, run.stderr);
		assert.deepEqual(json(rulesFile).allow, ["bash(make:*)", ...(defaults("permissions.json").allow as string[])]);
		assert.deepEqual(Object.keys(json(path.join(agentDir, "mcp.json")).mcpServers as object).sort(), ["mine", "playwright"]);
	});

	it("ends on a pipe in the place of a file, says which, applies the other files and fails", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		assert.equal(spawnSync("mkfifo", [path.join(agentDir, "keybindings.json")]).status, 0);
		const run = apply(agentDir);
		assert.equal(run.status, 1, `the run did not end with 1 (status ${run.status}, signal ${run.signal}):\n${run.stdout}${run.stderr}`);
		assert.match(run.stdout, /keybindings\.json\n {2}✖ not applied: .*keybindings\.json cannot be read: not a regular file/);
		assert.equal(lstatSync(path.join(agentDir, "keybindings.json")).isFIFO(), true);
		assert.equal(loadConfig(userConfigPath(agentDir), undefined).lockdown, false);
		assert.equal(existsSync(path.join(agentDir, "settings.json")), true);
		assert.equal(lstatSync(path.join(agentDir, "AGENTS.md")).isSymbolicLink(), true);
	});

	it("says what stands in the way of each file it cannot read, parse or write, applies the others, checks the rule file and fails", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		// A folder in the place of the settings, a link to nowhere in the place of the servers, rules that are not JSON.
		mkdirSync(path.join(agentDir, "settings.json"));
		symlinkSync(path.join(agentDir, "not-there", "mcp.json"), path.join(agentDir, "mcp.json"));
		mkdirSync(path.join(agentDir, "sepia"));
		writeFileSync(userConfigPath(agentDir), '{ "deny": ["read(**/.env)",] }');
		const run = apply(agentDir);
		assert.equal(run.status, 1, `status ${run.status}:\n${run.stdout}${run.stderr}`);
		assert.match(run.stdout, /settings\.json\n {2}✖ not applied: .*settings\.json cannot be read: not a regular file/);
		assert.match(run.stdout, /mcp\.json \(new\)\n {2}✖ not applied: .*mcp\.json cannot be written: ENOENT/);
		assert.match(run.stdout, /sepia\/permissions\.json\n {2}✖ not applied: .*permissions\.json is not JSON: /);
		assert.ok(!/\n\s+at /.test(run.stdout + run.stderr), `a stack trace:\n${run.stdout}${run.stderr}`);
		// The files that can be applied are.
		assert.deepEqual(json(path.join(agentDir, "keybindings.json")), defaults("keybindings.json"));
		assert.deepEqual(json(path.join(agentDir, "models.json")), defaults("models.json"));
		assert.equal(lstatSync(path.join(agentDir, "AGENTS.md")).isSymbolicLink(), true);
		// The rule file is still checked: what it costs until it is fixed is said.
		assert.match(run.stderr, /is not valid[\s\S]*Until it is fixed, sepia asks before every action/);
		assert.match(run.stdout, /Applied, but for what is marked ✖/);
	});

	it("quotes nothing of a file it cannot parse, which may hold a key: it says where the parser stopped", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		// A key and a token written without their quotes: the parser stops there, and its message quotes the characters around.
		writeFileSync(path.join(agentDir, "models.json"), '{ "providers": { "x": { "baseUrl": "http://h", "apiKey": sk-FAKE-literal-key } } }');
		writeFileSync(path.join(agentDir, "mcp.json"), '{ "mcpServers": { "x": { "command": "x", "env": { "TOKEN": ghp_FAKEtoken0123 } } } }');
		const run = apply(agentDir);
		assert.equal(run.status, 1, `status ${run.status}:\n${run.stdout}${run.stderr}`);
		assert.match(run.stdout, /models\.json\n {2}✖ not applied: .*models\.json is not JSON: Unexpected token 's'\n/);
		assert.match(run.stdout, /mcp\.json\n {2}✖ not applied: .*mcp\.json is not JSON: Unexpected token 'g'\n/);
		assert.ok(!/sk-|ghp_|FAKE|literal/.test(run.stdout + run.stderr), `a part of what the file holds is shown:\n${run.stdout}${run.stderr}`);
	});

	it("opens no file by itself: what it reads, it reads through the one reader of a regular file", () => {
		const scripts = path.join(import.meta.dirname, "..", "scripts");
		const sources = readdirSync(scripts).filter((name) => name.endsWith(".ts"));
		assert.deepEqual(sources.sort(), ["apply.ts", "merge.ts"]);
		for (const name of sources) {
			const source = readFileSync(path.join(scripts, name), "utf8");
			assert.ok(!/\b(?:readFileSync|readFile|createReadStream|openSync|copyFileSync)\b/.test(source), `scripts/${name} opens a file by itself`);
		}
		assert.match(readFileSync(path.join(scripts, "apply.ts"), "utf8"), /readRegularFile\(/);
	});

	it("ends with a rule file the loader accepts", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		const run = apply(agentDir);
		assert.equal(run.status, 0, run.stderr);
		assert.equal(loadConfig(userConfigPath(agentDir), undefined).lockdown, false);
	});

	it("starts the bundled MCP servers from this checkout, with nothing to fetch", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		assert.equal(apply(agentDir).status, 0);
		const servers = JSON.parse(readFileSync(path.join(agentDir, "mcp.json"), "utf8")).mcpServers as Record<string, { command: string; args: string[] }>;
		assert.equal(servers.playwright.command, "node");
		assert.equal(servers.playwright.args[0], path.join(import.meta.dirname, "..", "node_modules", "@playwright", "mcp", "cli.js"));
		assert.equal(existsSync(servers.playwright.args[0]), true);
	});

	it("reads the files of an agent directory as pi reads them, and does not write over the comments of the file of the models", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		// A mark at the start of the settings, as an editor may save them: pi reads the file, and so does the merge.
		writeFileSync(path.join(agentDir, "settings.json"), '\ufeff{ "theme": "mine" }');
		const commented = '// my endpoints\n{ "providers": {}, }\n';
		writeFileSync(path.join(agentDir, "models.json"), commented);
		const run = apply(agentDir);
		assert.equal(run.status, 0, run.stderr);
		const settings = JSON.parse(readFileSync(path.join(agentDir, "settings.json"), "utf8")) as Record<string, unknown>;
		assert.equal(settings.theme, "mine");
		assert.ok(Object.keys(settings).length > 1, "the defaults were not merged into the settings");
		// Nothing to add to the file of the models, or something: its text is the user's either way.
		assert.equal(readFileSync(path.join(agentDir, "models.json"), "utf8"), commented);
		const lacking = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		writeFileSync(path.join(lacking, "models.json"), "// nothing yet\n{}\n");
		const second = apply(lacking);
		assert.equal(second.status, 0, second.stderr);
		assert.equal(readFileSync(path.join(lacking, "models.json"), "utf8"), "// nothing yet\n{}\n");
		assert.match(second.stdout, /models\.json[\s\S]*not written: the file holds comments/);
	});

	it("says so, and fails, when the user's rule file is one the loader refuses", () => {
		const agentDir = mkdtempSync(path.join(os.tmpdir(), "sepia-apply-"));
		mkdirSync(path.join(agentDir, "sepia"), { recursive: true });
		writeFileSync(userConfigPath(agentDir), JSON.stringify({ deny: ["read(**/*.{crt,p12})"] }));
		const run = apply(agentDir);
		assert.equal(run.status, 1);
		assert.match(run.stderr, /is not valid/);
		assert.ok(run.stderr.includes(userConfigPath(agentDir)));
	});
});

describe("web text extraction", () => {
	it("keeps the title a page gives itself, which is nowhere in its text when the page has no heading", () => {
		assert.equal(pageTitle("<!doctype html><html lang=en><head><meta charset=utf-8><title>Example Domain</title></head><body><p>This domain is for use in documentation examples.</p></body></html>"), "Example Domain");
		assert.equal(pageTitle('<HEAD><TITLE lang="fr">Guide &amp;\n  notes <b>2</b></TITLE></HEAD>'), "Guide & notes 2");
		// None, an empty one, one that is never closed: no title. A long one is cut.
		for (const html of ["<html><body><p>text</p></body></html>", "<title>  </title>", "<title>never closed <p>text"]) assert.equal(pageTitle(html), undefined, html);
		assert.equal(pageTitle(`<title>${"x".repeat(5000)}</title>`)?.length, 200);
		// The first one is the document's; the search does not start again from each of a million others.
		const started = threadTime();
		assert.equal(pageTitle(`<title>first</title>${"<title".repeat(1_000_000)}`), "first");
		assert.equal(pageTitle("<title".repeat(1_000_000)), undefined);
		const spent = threadTime() - started;
		assert.ok(spent < 2000, `${Math.round(spent)} ms`);
	});

	it("turns a page into readable text and drops scripts and styles", () => {
		const html = `<html><head><title>T</title><style>p{color:red}</style></head><body>
			<script>alert("x")</script>
			<h1>Guide &amp; notes</h1>
			<p>Read the <a href="/docs/start">start page</a> first.</p>
			<ul><li>One</li><li>Two &lt;3</li></ul>
			<pre><code>const a = 1;\n  indented();</code></pre>
			<p>Use <code>npm test</code>.</p>
		</body></html>`;
		const text = htmlToText(html, "https://example.com/guide/");
		assert.equal(
			text,
			["# Guide & notes", "", "Read the [start page](https://example.com/docs/start) first.", "", "- One", "- Two <3", "", "```", "const a = 1;", "  indented();", "```", "", "Use `npm test`."].join(
				"\n",
			),
		);
		assert.ok(!text.includes("alert") && !text.includes("color:red"));
	});

	it("extracts search results and unwraps the redirect links", () => {
		const html = `
			<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fpi.dev%2Fdocs&amp;rut=abc">Pi <b>docs</b></a>
			<a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fpi.dev%2Fdocs">The <b>official</b> documentation.</a>
			<a rel="nofollow" class="result__a" href="https://duckduckgo.com/y.js?ad_domain=ads.example">Sponsored</a>
			<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2F">No snippet here</a>`;
		assert.deepEqual(parseDuckDuckGoResults(html, 10), [
			{ title: "Pi docs", url: "https://pi.dev/docs", snippet: "The official documentation." },
			{ title: "No snippet here", url: "https://example.org/", snippet: "" },
		]);
		assert.equal(parseDuckDuckGoResults(html, 1).length, 1);
		assert.deepEqual(parseDuckDuckGoResults("<html>blocked</html>", 10), []);
	});
});
