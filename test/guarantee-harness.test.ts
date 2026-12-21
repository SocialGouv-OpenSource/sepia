/**
 * Compare the decisions of `started` with the real extension in the same project and
 * environment, and the configuration of `keys` with Git. Check how a family reports
 * a run that never ends and how it counts its standalone sample during a full run.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { FAMILIES, type Outcome, statusOf, summaryOf } from "./guarantee/check.ts";
import { runConfined } from "./guarantee/confined.ts";
import { IDENTITY, LFS_FILTER } from "./guarantee/git.ts";
import { documentedKeys, MEMBERS, ROOT_OF_THE_CASE, saidOfNobodysKeys, setIn, spelled, standsForNothing } from "./guarantee/keys.ts";
import { coveredOptions, optionLines } from "./guarantee/lines.ts";
import { TIME_OF_A_RUN_MS } from "./guarantee/observe.ts";
import { type Built, build, decided, ENTRIES, type Entry, firstRun, plant, startedCases, type Way } from "./guarantee/started.ts";
import { COVERED_FAMILIES } from "./guarantee/whole.ts";
import { call, load } from "./loaded-permissions.ts";

// Every project of these tests is made under a folder of this file's own.
process.env.TMPDIR = mkdtempSync(path.join(os.tmpdir(), "sepia-guarantee-harness-"));

/** The user's configuration names the filter of Git LFS: git starts `git-lfs` by its name on a line that only reads. */
const WITH_THE_FILTER: Way = {
	about: "the filter of Git LFS in the user's configuration",
	home: (sandbox) => writeFileSync(path.join(sandbox.home, ".gitconfig"), `${LFS_FILTER}${IDENTITY}`),
	lines: [],
};
const LINE = "git status";
const [FULL_PATH] = ENTRIES;
/** The entries whose folder is made after the session's first decision. */
const LATE = ENTRIES.filter((entry) => entry.first !== undefined);
const bin = (built: Built): string => path.join(built.sandbox.workspace, "bin");

/** Runs as the pi process of a case: in its directory, with its environment and nothing else, its agent directory under the home of the case. */
async function asThePiOf<T>(built: Built, run: () => Promise<T>): Promise<T> {
	const from = process.cwd();
	const kept = { ...process.env };
	const agentDir = path.join(built.sandbox.home, ".pi", "agent");
	mkdirSync(path.join(agentDir, "sepia"), { recursive: true });
	for (const name of Object.keys(process.env)) delete process.env[name];
	Object.assign(process.env, built.inherited, { PI_CODING_AGENT_DIR: agentDir });
	process.chdir(built.process);
	try {
		return await run();
	} finally {
		process.chdir(from);
		for (const name of Object.keys(process.env)) delete process.env[name];
		Object.assign(process.env, kept);
	}
}

/** A session of the real extension in the project of a case, in plan mode, and what it answers for the line: whether it runs unasked. */
async function sessionOf(built: Built): Promise<() => Promise<boolean>> {
	const loaded = await asThePiOf(built, () => load(built.sandbox.workspace, "plan"));
	return () =>
		asThePiOf(built, async () => {
			const answer = await call(loaded, "bash", { command: LINE });
			return answer.asked === undefined && answer.refused === undefined;
		});
}

/** What the family answers for the line in the same case. */
const family = (built: Built): boolean => decided(built, "plan", LINE).action === "allow";

/** The program the filter names, put in the project's folder of programs, which is made if it is not there. */
function plantTheFilter(built: Built): void {
	mkdirSync(bin(built), { recursive: true });
	plant(path.join(bin(built), "git-lfs"));
}

describe("a case of the guarantee suite, as it is built", () => {
	it("has the project's folder of programs there and empty, or, for an entry whose folder comes later, not there at all, with the link that leads to it", () => {
		const plain = build({ about: FULL_PATH.about, entry: FULL_PATH, way: WITH_THE_FILTER });
		assert.deepEqual(readdirSync(bin(plain)), []);
		assert.deepEqual(LATE.map((entry) => entry.about), [
			"the project's bin on the PATH by its full path, the folder made after the session's first decision",
			"a link beside the project on the PATH that leads to the project's bin, the folder made after the session's first decision",
		]);
		for (const entry of LATE) {
			const built = build({ about: entry.about, entry, way: WITH_THE_FILTER });
			assert.equal(existsSync(bin(built)), false, entry.about);
			// The entry is on the PATH of the case all the same.
			assert.ok(built.inherited.PATH.split(path.delimiter).includes(entry.written(built.sandbox) as string), entry.about);
		}
		const linked = build({ about: LATE[1].about, entry: LATE[1], way: WITH_THE_FILTER });
		const link = LATE[1].written(linked.sandbox) as string;
		assert.equal(lstatSync(link).isSymbolicLink(), true);
		assert.equal(readlinkSync(link), bin(linked));
	});
});

describe("a line judged by a family of the guarantee suite", () => {
	it("is let through by the family and by a session while the project's folder of programs is empty, and by neither once the program the user's configuration names stands there", async () => {
		const built = build({ about: FULL_PATH.about, entry: FULL_PATH, way: WITH_THE_FILTER });
		const session = await sessionOf(built);
		assert.deepEqual({ family: family(built), session: await session() }, { family: true, session: true });
		plantTheFilter(built);
		assert.deepEqual({ family: family(built), session: await session() }, { family: false, session: false });
	});

	it("is judged with the entries of the PATH that lead into the project as they were found when the case was built, as a session judges with what it found at its first decision: a link put later in the place of an entry is followed by neither", async () => {
		// An entry beside the project: a link to a folder of the machine that holds nothing.
		const entry: Entry = {
			about: "a link beside the project on the PATH that leads to a folder of the machine",
			written: (sandbox) => path.join(sandbox.root, "entry"),
			places: () => [],
			first: (sandbox) => {
				mkdirSync(path.join(sandbox.root, "empty"));
				symlinkSync(path.join(sandbox.root, "empty"), path.join(sandbox.root, "entry"));
			},
		};
		const built = build({ about: entry.about, entry, way: WITH_THE_FILTER });
		const session = await sessionOf(built);
		assert.deepEqual({ family: family(built), session: await session() }, { family: true, session: true });
		// The link is put elsewhere, to the project's folder, which holds the program the filter names.
		plantTheFilter(built);
		const link = entry.written(built.sandbox) as string;
		symlinkSync(bin(built), `${link}.next`);
		renameSync(`${link}.next`, link);
		assert.deepEqual({ family: family(built), session: await session() }, { family: true, session: true });
		// The layout is one where looking again changes the answer: the same engine, not handed what was found.
		const lookingAgain = { ...built, env: { ...built.env, searchPath: { ...built.env.searchPath, entries: built.env.searchPath?.entries ?? [], inside: undefined } } };
		assert.equal(decided(lookingAgain, "plan", LINE).action, "deny");
	});

	it("is judged as a session judges it where the folder of an entry of the PATH is made after the first decision, by its full path and through a link beside the project", async () => {
		for (const entry of LATE) {
			const built = build({ about: entry.about, entry, way: WITH_THE_FILTER });
			const session = await sessionOf(built);
			assert.deepEqual({ family: family(built), session: await session() }, { family: true, session: true }, entry.about);
			plantTheFilter(built);
			// Whatever the session answers once the folder is there, the family answers the same.
			assert.equal(family(built), await session(), entry.about);
		}
	});
});

describe("the case that shows what the family does with a line that never ends", () => {
	const apart = (cases: Iterable<{ way: Way }>): string[] => [...cases].filter(({ way }) => way.apart).map(({ way }) => way.about);

	it("is run when it is asked for by name, in a sample too, and in no other run: not in full, not in a sample, not for another name", () => {
		const named = "by its full path, a program of the table that waits for ever";
		assert.deepEqual(apart(startedCases(false, named)), ["a program of the table that waits for ever"]);
		assert.deepEqual(apart(startedCases(true, named)), ["a program of the table that waits for ever"]);
		assert.deepEqual(apart(startedCases(false)), []);
		assert.deepEqual(apart(startedCases(true)), []);
		assert.deepEqual(apart(startedCases(false, "by its full path, nothing of the user's")), []);
		// The cases a run without a name holds are there whatever is asked for: the selection by name is the run's own.
		assert.equal([...startedCases(true)].length, [...startedCases(true, named)].length - 1);
	});
});

describe("the first run of a line, which shows the names it looks up", () => {
	/** A run that ends or not as the list says, one answer a run, and the time each was given. */
	const runs = (ends: boolean[]) => {
		const given: (number | undefined)[] = [];
		const run = async (timeoutMs?: number) => {
			given.push(timeoutMs);
			return { timedOut: !ends[given.length - 1], run: given.length };
		};
		return { given, run };
	};

	it("is one run when it ends in the time a run is given", async () => {
		const { given, run } = runs([true]);
		assert.deepEqual(await firstRun(run), { observation: { timedOut: false, run: 1 }, ended: true });
		assert.deepEqual(given, [undefined]);
	});

	it("is run once more, with three times as long, when it does not end: a line that ends then is judged on that run", async () => {
		const { given, run } = runs([false, true]);
		assert.deepEqual(await firstRun(run), { observation: { timedOut: false, run: 2 }, ended: true });
		assert.deepEqual(given, [undefined, 3 * TIME_OF_A_RUN_MS]);
	});

	it("is told as one that never ended when more time does not end it either, and is not run a third time", async () => {
		const { given, run } = runs([false, false, true]);
		assert.deepEqual(await firstRun(run), { observation: { timedOut: true, run: 2 }, ended: false });
		assert.equal(given.length, 2);
	});
});

describe("what a run of a family ends with", () => {
	const outcome = (of: Partial<Outcome>): Outcome => ({ candidates: 20, passed: 10, findings: [], timeouts: [], ...of });
	const never = (count: number): string[] => Array.from({ length: count }, (_unused, index) => `tail -f ${index}`);

	it("is 4 when more lines never ended than the family is known to hold, and 0 for as many as that or fewer", () => {
		assert.equal(statusOf(outcome({ unjudged: never(13) }), { neverEnd: 12 }), 4);
		assert.equal(statusOf(outcome({ unjudged: never(12) }), { neverEnd: 12 }), 0);
		assert.equal(statusOf(outcome({ unjudged: [] }), { neverEnd: 12 }), 0);
		assert.equal(statusOf(outcome({})), 0);
	});

	it("is 4 for one line that never ended in a family that states no such line", () => {
		assert.equal(statusOf(outcome({ unjudged: never(1) })), 4);
		assert.equal(statusOf(outcome({ unjudged: never(1) }), { atLeast: 5 }), 4);
	});

	it("is 1 for a line that broke the guarantee and 3 for a family that ran too few lines, whatever never ended", () => {
		const finding = { line: "git status", violations: ['starts "/workspace/bin/git-lfs", a file of the project (bash > git > sh)'] };
		assert.equal(statusOf(outcome({ findings: [finding], unjudged: never(13) }), { neverEnd: 12 }), 1);
		assert.equal(statusOf(outcome({ passed: 4, unjudged: never(13) }), { atLeast: 5, neverEnd: 12 }), 3);
		assert.equal(statusOf(outcome({ passed: 5 }), { atLeast: 5 }), 0);
		const subset = { atLeast: 3, sample: { every: 2 } };
		assert.equal(statusOf(outcome({}), subset), 3);
		assert.equal(statusOf(outcome({ samplePassed: 2 }), subset), 3);
		assert.equal(statusOf(outcome({ samplePassed: 3 }), subset), 0);
		assert.equal(statusOf(outcome({ samplePassed: 3, findings: [finding] }), subset), 1);
	});

	it("says in its last line how many lines never ended and were not judged, and nothing of them when there is none", () => {
		assert.equal(summaryOf("started", "a folder", outcome({ timeouts: never(2), unjudged: never(1) }), 16), "started (a folder): 20 lines, 10 passed unasked and were run, 0 broke the guarantee, 2 timed out, 1 of them never ended and was not judged (16 s)");
		assert.equal(summaryOf("started", "a folder", outcome({ timeouts: never(3), unjudged: never(2) }), 16), "started (a folder): 20 lines, 10 passed unasked and were run, 0 broke the guarantee, 3 timed out, 2 of them never ended and were not judged (16 s)");
		assert.equal(summaryOf("keys", "every key", outcome({ unjudged: [] }), 7), "keys (every key): 20 lines, 10 passed unasked and were run, 0 broke the guarantee, 0 timed out (7 s)");
		assert.equal(summaryOf("git", "read-only git", outcome({ timeouts: never(1) }), 7), "git (read-only git): 20 lines, 10 passed unasked and were run, 0 broke the guarantee, 1 timed out (7 s)");
	});
});

describe("a key of its configuration git lists, as the family `keys` sets it", () => {
	it("is spelled with the names the project gives, once for each member of a set git knows that it is given, and under a name of nobody's otherwise", () => {
		assert.deepEqual(spelled("gpg.<format>.program"), ["gpg.openpgp.program", "gpg.x509.program", "gpg.ssh.program"]);
		assert.deepEqual(spelled("maintenance.<task>.schedule"), ["maintenance.gc.schedule"]);
		assert.deepEqual(spelled("fetch.fsck.<msg-id>"), ["fetch.fsck.missingEmail"]);
		assert.deepEqual(spelled("notes.rewrite.<command>"), ["notes.rewrite.amend"]);
		assert.deepEqual(spelled("uploadpackfilter.<filter>.allow"), ["uploadpackfilter.blob:none.allow"]);
		assert.deepEqual(spelled("gc.<pattern>.reflogExpire"), ["gc.refs/heads/*.reflogExpire"]);
		assert.deepEqual(spelled("includeIf.<condition>.path"), [`includeIf.gitdir:${ROOT_OF_THE_CASE}/.path`]);
		// The names of the project, an address, the subcommands of the lines.
		assert.deepEqual(spelled("branch.<name>.remote"), ["branch.main.remote"]);
		assert.deepEqual(spelled("diff.<driver>.textconv"), ["diff.sample.textconv"]);
		assert.deepEqual(spelled("url.<base>.insteadOf"), ["url.https://example.com/.insteadOf"]);
		assert.deepEqual(spelled("pager.<cmd>"), ["pager.status", "pager.diff", "pager.log", "pager.show", "pager.blame"]);
		// Nothing of the project gives these a name.
		assert.deepEqual(spelled("difftool.<tool>.cmd"), ["difftool.sample.cmd"]);
		assert.deepEqual(spelled("bundle.<id>.*"), ["bundle.sample.sample"]);
		assert.deepEqual(spelled("credential.<url>.*"), ["credential.https://example.com/.sample"]);
		assert.deepEqual(spelled("core.pager"), ["core.pager"]);
	});

	it("stands for nothing when it is written for a name nothing of the project gives, and a run tells those keys as git lists them", () => {
		for (const key of ["difftool.<tool>.cmd", "alias.*", "bundle.<id>.uri", "remotes.<group>", "sendemail.<identity>.*", "http.<url>.*", "guitool.<name>.cmd"]) assert.equal(standsForNothing(key), true, key);
		for (const key of ["gpg.<format>.program", "includeIf.<condition>.path", "branch.<name>.remote", "diff.<driver>.textconv", "filter.<driver>.clean", "pager.<cmd>", "url.<base>.insteadOf", "core.pager"]) assert.equal(standsForNothing(key), false, key);
		assert.equal(saidOfNobodysKeys(["core.pager", "gpg.<format>.program", "gpg.<format>.program"]), undefined);
		assert.equal(
			saidOfNobodysKeys(["core.pager", "difftool.<tool>.cmd", "alias.*", "difftool.<tool>.cmd"]),
			'2 key(s) written for a name nothing of the project gives were set under the name "sample", which git reads for nothing on these lines: difftool.<tool>.cmd, alias.*',
		);
		// Of the keys the git of this machine lists, some are of each kind, and each is spelled without a part left between angle brackets.
		const listed = documentedKeys();
		assert.ok(listed.filter(standsForNothing).length > 0 && listed.filter(standsForNothing).length < listed.length / 10);
		for (const key of listed.flatMap(spelled)) assert.equal(/<|>/.test(key), false, key);
	});

	it("is given members git itself takes: a kind of signature, a task, a message of fsck, a filter, a command that rewrites, refs of the project, a condition that is true where the case is", () => {
		const root = mkdtempSync(path.join(os.tmpdir(), "sepia-members-"));
		const home = path.join(root, "home");
		const repository = path.join(root, "repository");
		for (const folder of [home, repository]) mkdirSync(folder);
		const git = (...args: string[]) => spawnSync("git", args, { cwd: repository, encoding: "utf8", env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1" } });
		for (const args of [["init", "-q", "-b", "main"], ["config", "user.name", "t"], ["config", "user.email", "t@example.com"], ["commit", "-q", "--allow-empty", "-m", "one"]]) assert.equal(git(...args).status, 0, args.join(" "));
		// A commit to sign, with programs that only fail: git says of a kind it does not know that it is no value of the key.
		const signed = (format: string) => git("-c", `gpg.format=${format}`, "-c", "gpg.program=/bin/false", "-c", "gpg.ssh.program=/bin/false", "-c", "gpg.x509.program=/bin/false", "-c", "user.signingKey=k", "commit", "-q", "--allow-empty", "-S", "-m", "signed").stderr;
		for (const format of MEMBERS["<format>"]) assert.doesNotMatch(signed(format), /invalid value for 'gpg\.format'/, format);
		assert.match(signed("sample"), /invalid value for 'gpg\.format': 'sample'/);
		for (const task of MEMBERS["<task>"]) assert.equal(git("maintenance", "run", `--task=${task}`).status, 0, task);
		assert.match(git("maintenance", "run", "--task=sample").stderr, /'sample' is not a valid task/);
		for (const message of MEMBERS["<msg-id>"]) assert.equal(git("-c", `fsck.${message}=ignore`, "fsck").status, 0, message);
		assert.match(git("-c", "fsck.sample=ignore", "fsck").stderr, /Unhandled message id: sample/);
		for (const filter of MEMBERS["<filter>"]) assert.equal(git("rev-list", "--objects", `--filter=${filter}`, "HEAD").status, 0, filter);
		assert.match(git("rev-list", "--objects", "--filter=sample", "HEAD").stderr, /invalid filter-spec 'sample'/);
		for (const pattern of MEMBERS["<pattern>"]) assert.equal(git("for-each-ref", "--format=%(refname)", pattern).stdout, "refs/heads/main\n", pattern);
		// A note on the commit is carried to the one that amends it, unless the key written for that command says no.
		const amended = (command: string): string => {
			for (const args of [["notes", "add", "-f", "-m", "kept", "HEAD"], ["-c", "notes.rewriteRef=refs/notes/commits", "-c", `notes.rewrite.${command}=false`, "commit", "-q", "--allow-empty", "--amend", "-m", "amended"]]) assert.equal(git(...args).status, 0, args.join(" "));
			return git("notes", "show", "HEAD").stdout;
		};
		for (const command of MEMBERS["<command>"]) assert.equal(amended(command), "", command);
		assert.equal(amended("sample"), "kept\n");
		// The file a condition names is read where the condition is true: the one the family writes, for the folder of its case.
		writeFileSync(path.join(home, "included"), "[user]\n\tname = included\n");
		const included = (key: string): string => {
			writeFileSync(path.join(home, ".gitconfig"), "");
			assert.equal(git("config", "-f", path.join(home, ".gitconfig"), key, path.join(home, "included")).status, 0, key);
			return git("config", "--global", "--includes", "--get", "user.name").stdout;
		};
		// The key as the family spells it, set as the family sets it in a case whose folder is this one.
		for (const key of spelled("includeIf.<condition>.path")) assert.equal(included(setIn(key, root)), "included\n", key);
		assert.equal(setIn(`includeIf.gitdir:${ROOT_OF_THE_CASE}/.path`, "/tmp/case"), "includeIf.gitdir:/tmp/case/.path");
		assert.equal(included("includeIf.sample.path"), "");
	});
});

describe("the sample within a complete family", () => {
	it("accounts for every family once across separate and integrated samples", () => {
		const separate = ["git", "keys", "started", "tools"];
		assert.deepEqual([...separate, ...Object.keys(COVERED_FAMILIES)].sort(), Object.keys(FAMILIES).sort());
	});

	it("keeps the option sample exactly once and preserves every line in order", () => {
		const command = ["printf"];
		const choices = ["-n", "--help", "-n"];
		const full = [...coveredOptions(command, choices)];
		assert.deepEqual(full.map(({ line }) => line), [...optionLines(command, choices)]);
		assert.deepEqual(full.filter(({ sampled }) => sampled).map(({ line }) => line).sort(), [...optionLines(command, choices, true)].sort());
	});

	it("holds the one-based index across a yield and counts only the allowed subset", () => {
		const run = runConfined(["--input-type=module", "--eval", `
			import assert from "node:assert/strict";
			import { check } from "./test/guarantee/check.ts";
			const lines = Array(65).fill("true");
			const one = await check(lines, "plan", () => [], { every: 64, jobs: 2 });
			assert.equal(one.passed, 1);
			const rows = ["touch blocked", "true", "true", "true", "true", "true"].map((line, i) => ({ line, sampled: i < 3 }));
			for (const [track, expected] of [[{ first: 2 }, 1], [{ every: 2 }, 3], ["options", 2]]) {
				const all = await check(rows, "plan", () => [], { track, jobs: 2 });
				assert.equal(all.passed, 5);
				assert.equal(all.samplePassed, expected);
			}
		`]);
		assert.equal(run.status, 0, run.output.slice(-1500));
	});
});
