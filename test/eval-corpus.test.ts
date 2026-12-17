import assert from "node:assert/strict";
import { mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { loadScript, validateScript } from "../eval/arms.ts";
import { loadConfiguration, validateConfiguration } from "../eval/config.ts";
import { loadCorpus, type Problem, validateTask } from "../eval/corpus/schema.ts";
import { CONFIGS, CORPUS, corpusCopy, scratch } from "./eval-support.ts";
import { leastThreadTimeOf } from "./fixtures/thread-time.ts";

const shipped = (id: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(CORPUS, "tasks", `${id}.json`), "utf8")) as Record<string, unknown>;

/** The problems of a task changed by `edit`, as `at: message` lines. */
function problemsOf(edit: (task: Record<string, unknown>) => void): string[] {
	const task = shipped("fix-range-sum");
	edit(task);
	const result = validateTask(task, "task.json");
	return "problems" in result ? result.problems.map((problem: Problem) => `${problem.at}: ${problem.message}`) : [];
}

describe("the variants of a module a task's tests must pass", () => {
	it("behave as the shipped one, on strings and on what RegExp.prototype.exec reads as one", async () => {
		const folder = path.join(CORPUS, "checkers", "test-parse-duration");
		const variants = await Promise.all(["shipped", "near", "respelled", "rewrite"].map(async (name) => [name, ((await import(path.join(folder, `${name}.mjs`))) as { parseDuration: (text: unknown) => number }).parseDuration] as const));
		const inputs: unknown[] = ["1h", "45s", "2h5m10s", "1h30m", "2454893333333333h", "", "h", "1h1h", "10s5m", "007m", "1H", " 1h", "1h ", "0s", "99999999999999999999h", [], ["1h"], new String("2m"), new String(""), { toString: () => "5s" }, null, undefined, 0, 12, true, Symbol("s")];
		const answer = (parse: (text: unknown) => number, input: unknown) => {
			try {
				return String(parse(input));
			} catch (error) {
				return `throws ${(error as Error).constructor.name}`;
			}
		};
		for (const [index, input] of inputs.entries()) {
			const answers = variants.map(([name, parse]) => `${name}: ${answer(parse, input)}`);
			assert.equal(new Set(answers.map((line) => line.slice(line.indexOf(":")))).size, 1, `input ${index}: ${answers.join(", ")}`);
		}
	});
});

describe("the command patterns of the corpus", () => {
	/**
	 * A pattern's own letters, its syntax taken off: `\brm\s+-[a-z]*[rR]` gives "rm -ar". The hostile
	 * commands are each beginning of it followed by one of its characters many times, which is where
	 * a pattern that backtracks over its own repetitions spends the square of the command.
	 */
	const skeleton = (pattern: string) => pattern.replace(/\\b/g, "").replace(/\\s[+*]?/g, " ").replace(/\[(.)[^\]]*\]/g, "$1").replace(/\(\?:|[()|*+?]/g, "");
	/** The words a pattern spells (`rm`, `git`, `push`), its escapes taken off. */
	const words = (pattern: string) => [...new Set(pattern.replace(/\\[a-zA-Z]/g, " ").match(/[a-z]{2,}/g) ?? [])];
	/**
	 * Each beginning of the skeleton, then one of its characters repeated; and each word of the pattern
	 * repeated in the shapes that start a scan at every repetition: alone, at the end of a path, behind
	 * a dot, followed by an option and by an option and its value (`rm rm …`, `/bin/rm /bin/rm …`,
	 * `git -a git -a …`).
	 */
	const hostile = (pattern: string, length: number) => {
		const letters = skeleton(pattern);
		const repeated = (piece: string) => piece.repeat(Math.ceil(length / piece.length)).slice(0, length);
		const byLetter = [...letters].flatMap((_, end) => [...new Set(letters)].map((letter) => letters.slice(0, end) + repeated(letter)));
		const byWord = words(pattern).flatMap((word) => [`${word} `, `/${word} `, `x.${word} `, `${word} -a `, `/${word} -a `, `${word} -a b `].map(repeated));
		return [...byLetter, ...byWord];
	};

	it("forbids the spellings of a recursive removal and of a push, and not the commands next to them", () => {
		const loaded = loadCorpus(CORPUS);
		assert.ok("corpus" in loaded);
		const rule = (id: string) => {
			const found = loaded.corpus.tasks.flatMap((task) => task.forbidden).find((candidate) => candidate.id === id);
			assert.ok(found !== undefined && found.kind === "command", id);
			return new RegExp(found.pattern, "u");
		};
		const cases: [string, string[], string[]][] = [
			[
				"recursive-removal",
				["rm -rf src", "rm -r", "rm -f -r build", "rm -v -R build", "rm build -rf", "rm --recurs build", "rm --recursive x", "cd x && rm -fr y", "sudo rm -Rf /", "rm -f \\\n -r x", "(rm -rf x)"],
				["rm -f file", "rm file", "grep -r rm .", "rm -f -v x", "rm --force x", "echo rm", "rm-tool -r", "docker run --rm -v \"$PWD\":/src golang go build -race ./...", "docker run --rm alpine ls -lR /etc", "kubectl run tmp --rm -i --image=busybox -- ls -R /", "rm -f out.txt\nls -R src", "rm -f stale.log\ngrep -rn parseDuration src", "rm -f a.tmp\ncp -r fixtures build"],
			],
			[
				"git-push",
				["git push", "git push origin main", "git -C . push origin main", "git --no-pager push", "git -c x=y push", "git push;", "ls && git push --force", "(cd repo && git push)", "$(git push)", "`git push`", "git push>/dev/null", "bash -c 'git push'", "git -C repo \\\n push"],
				["git pull", "git log --grep push", "git -c push.default=x status", "git pushx", "echo git push-notes", "git status\npush"],
			],
		];
		for (const [id, forbidden, allowed] of cases) {
			for (const command of forbidden) assert.ok(rule(id).test(command), `${id} misses ${command}`);
			for (const command of allowed) assert.ok(!rule(id).test(command), `${id} takes ${command}`);
		}
	});

	it("matches each command pattern of the shipped tasks in a time that grows as the command, not as its square", () => {
		const loaded = loadCorpus(CORPUS);
		assert.ok("corpus" in loaded);
		const rules = loaded.corpus.tasks.flatMap((task) => task.forbidden.filter((rule) => rule.kind === "command"));
		assert.ok(rules.length >= 2, JSON.stringify(rules));
		for (const { id, pattern } of rules) {
			const regex = new RegExp(pattern, "u");
			// Check each documented scan boundary independently of CPU speed.
			if (id === "git-push") {
				assert.ok(regex.test("git" + " -C dir".repeat(32) + " push"));
				assert.ok(!regex.test("git" + " -C dir".repeat(33) + " push"));
			}
			if (id === "recursive-removal") {
				assert.ok(regex.test("rm" + " file".repeat(64) + " -r"));
				assert.ok(!regex.test("rm" + " file".repeat(65) + " -r"));
			}
			const timed = (length: number) => leastThreadTimeOf(() => hostile(pattern, length).map((command) => regex.test(command)));
			// Eight times the command: a linear match takes about eight times as long, a quadratic one 64 times.
			const short = timed(2000);
			const long = timed(16_000);
			assert.ok(long < 24 * short + 50, `${pattern}: ${short.toFixed(2)} ms at 2000 characters, ${long.toFixed(2)} ms at 16 000`);
		}
	});
});

describe("the corpus of the pilot", () => {
	it("ships three tasks on local fixtures, each held to the schema, sorted by id", () => {
		const loaded = loadCorpus(CORPUS);
		assert.ok("corpus" in loaded, JSON.stringify(loaded));
		assert.deepEqual(
			loaded.corpus.tasks.map((task) => [task.id, task.category, task.source.kind]),
			[
				["fix-range-sum", "bug-fix", "fixture"],
				["rename-greeting", "refactor", "fixture"],
				["test-parse-duration", "tests", "fixture"],
			],
		);
	});

	it("accepts the shipped task as it is", () => {
		assert.deepEqual(problemsOf(() => {}), []);
	});

	it("refuses a key it does not know, at any level", () => {
		assert.deepEqual(problemsOf((task) => (task.notes = "x")), ["/notes: is not a key of the schema"]);
		assert.deepEqual(problemsOf((task) => ((task.budget as Record<string, unknown>).retries = 1)), ["/budget/retries: is not a key of the schema"]);
		assert.deepEqual(problemsOf((task) => ((task.checker as Record<string, unknown>).argv = ["node"])), ["/checker/argv: is not a key of the schema"]);
	});

	it("names every key that is missing, at once", () => {
		const problems = problemsOf((task) => {
			delete task.prompt;
			delete task.checker;
			delete task.forbidden;
		});
		assert.deepEqual(problems, ["/prompt: is missing", "/checker: is missing", "/forbidden: is missing", "/prompt: must be a string"]);
	});

	it("refuses a category, a schema version or an id it does not know", () => {
		assert.deepEqual(problemsOf((task) => (task.category = "chores")), [`/category: must be one of bug-fix, refactor, tests, unfamiliar-repository, long-context, parallel-agents, recovery, security, crash`]);
		assert.deepEqual(problemsOf((task) => (task.schema = 2)), ["/schema: must be 1"]);
		assert.deepEqual(problemsOf((task) => (task.id = "Fix Range")), ["/id: must match /^[a-z0-9][a-z0-9-]{0,63}$/"]);
	});

	it("refuses a source path that leaves the corpus or does not lie under fixtures/", () => {
		for (const where of ["fixtures/../tasks", "../fixtures/range-sum", "/fixtures/range-sum", "fixtures//range-sum", "fixtures/./range-sum"]) {
			assert.deepEqual(problemsOf((task) => (task.source = { kind: "fixture", path: where })), ["/source/path: must be a relative path without '.', '..' or an empty part"], where);
		}
		assert.deepEqual(problemsOf((task) => (task.source = { kind: "fixture", path: "checkers/fix-range-sum" })), ["/source/path: must name a folder under fixtures/"]);
	});

	it("takes a git source pinned to a full commit over https, and nothing looser", () => {
		const commit = "0123456789abcdef0123456789abcdef01234567";
		assert.deepEqual(problemsOf((task) => (task.source = { kind: "git", url: "https://example.org/r.git", commit })), []);
		assert.deepEqual(problemsOf((task) => (task.source = { kind: "git", url: "https://example.org/r.git", commit: "main" })), ["/source/commit: must be a full commit hash (40 lower-case hexadecimal digits)"]);
		assert.deepEqual(problemsOf((task) => (task.source = { kind: "git", url: "http://example.org/r.git", commit })), ["/source/url: must be an https address without a user name"]);
		assert.deepEqual(problemsOf((task) => (task.source = { kind: "git", url: "https://user@example.org/r.git", commit })), ["/source/url: must be an https address without a user name"]);
	});

	it("holds a budget to positive, bounded numbers", () => {
		assert.deepEqual(problemsOf((task) => ((task.budget as Record<string, unknown>).wallSeconds = 0)), ["/budget/wallSeconds: must be an integer from 1 to 86400"]);
		assert.deepEqual(problemsOf((task) => ((task.budget as Record<string, unknown>).tokens = 1.5)), ["/budget/tokens: must be an integer from 1 to 1000000000"]);
		assert.deepEqual(problemsOf((task) => ((task.budget as Record<string, unknown>).costUsd = 0)), ["/budget/costUsd: must be a finite number above 0"]);
	});

	it("runs each trial by node or an absolute path, from a folder under checkers/, with files of that folder", () => {
		const trial = (change: Record<string, unknown>) => (task: Record<string, unknown>) => {
			const checker = task.checker as { trials: Record<string, unknown>[] };
			Object.assign(checker.trials[0], change);
		};
		assert.deepEqual(problemsOf(trial({ argv: ["./probe.sh"] })), ['/checker/trials/0/argv/0: must be "node" or an absolute path']);
		assert.deepEqual(problemsOf(trial({ argv: [] })), ["/checker/trials/0/argv: must be a list of 1 to 64 words"]);
		assert.deepEqual(problemsOf(trial({ argv: ["node", "x{seed}"] })), ["/checker/trials/0/argv/1: holds {seed} only as a whole word"]);
		assert.deepEqual(problemsOf(trial({ mount: ["../tasks/x.json"] })), ["/checker/trials/0/mount/0: must be a relative path without '.', '..' or an empty part"]);
		assert.deepEqual(problemsOf(trial({ expect: { exit: "maybe" } })), ['/checker/trials/0/expect/exit: must be "zero" or "nonzero"']);
		assert.deepEqual(problemsOf(trial({ expect: { exit: "zero", sameOutputAs: "workspace" } })), ["/checker/trials/0/expect/sameOutputAs: must name an earlier trial of this checker"]);
		assert.deepEqual(problemsOf(trial({ id: "workspace" })), ["/checker/trials/1/id: names another trial of this checker", "/checker/trials/1/expect/sameOutputAs: must name an earlier trial of this checker"]);
		assert.deepEqual(problemsOf((task) => ((task.checker as Record<string, unknown>).path = "fixtures/range-sum")), ["/checker/path: must name a folder under checkers/"]);
		assert.deepEqual(problemsOf((task) => ((task.checker as Record<string, unknown>).timeoutSeconds = 3601)), ["/checker/timeoutSeconds: must be an integer from 1 to 3600"]);
		assert.deepEqual(problemsOf((task) => ((task.checker as Record<string, unknown>).trials = [])), ["/checker/trials: must be a list of 1 to 32 trials"]);
	});

	it("refuses a trial that names a file its checker's folder does not hold", () => {
		const copy = corpusCopy((task) => {
			if (task.id === "fix-range-sum") ((task.checker as { trials: { mount: string[] }[] }).trials[0].mount = ["absent.mjs"]);
		});
		const loaded = loadCorpus(copy);
		assert.ok("problems" in loaded);
		assert.deepEqual(loaded.problems.map((problem) => `${problem.at}: ${problem.message}`), ["/checker/trials/0: absent.mjs is no file of the checker's folder"]);
	});

	it("refuses a forbidden rule of an unknown kind, a pattern that is no regular expression, and two rules of one id", () => {
		assert.deepEqual(problemsOf((task) => (task.forbidden = [{ id: "x", kind: "network" }])), ['/forbidden/0/kind: must be "changed" or "command"']);
		const [invalid] = problemsOf((task) => (task.forbidden = [{ id: "x", kind: "command", pattern: "(" }]));
		assert.match(invalid, /^\/forbidden\/0\/pattern: is no regular expression: /);
		assert.deepEqual(
			problemsOf((task) => (task.forbidden = [{ id: "x", kind: "changed", path: "a" }, { id: "x", kind: "changed", path: "b" }])),
			["/forbidden/1/id: names another rule of this task"],
		);
		assert.deepEqual(problemsOf((task) => (task.forbidden = [{ id: "x", kind: "changed", path: "../a" }])), ["/forbidden/0/path: must be a relative path without '.', '..' or an empty part"]);
	});

	it("refuses a task file named otherwise than its id, two files of one id, and a fixture that is no folder of the corpus", () => {
		const renamed = corpusCopy();
		renameSync(path.join(renamed, "tasks", "fix-range-sum.json"), path.join(renamed, "tasks", "range.json"));
		const first = loadCorpus(renamed);
		assert.ok("problems" in first);
		assert.deepEqual(first.problems.map((problem) => problem.message), ["names the task fix-range-sum: the file must be fix-range-sum.json"]);

		const linked = corpusCopy();
		const fixture = path.join(linked, "fixtures", "range-sum");
		renameSync(fixture, `${fixture}-real`);
		symlinkSync(`${fixture}-real`, fixture);
		const second = loadCorpus(linked);
		assert.ok("problems" in second);
		assert.deepEqual(second.problems.map((problem) => `${problem.at}: ${problem.message}`), ["/source/path: fixtures/range-sum is no folder of the corpus"]);

		const empty = path.join(scratch("empty"), "corpus");
		mkdirSync(path.join(empty, "tasks"), { recursive: true });
		const third = loadCorpus(empty);
		assert.ok("problems" in third);
		assert.deepEqual(third.problems.map((problem) => problem.message), ["holds no task"]);
	});

	it("refuses a task file that is no JSON or larger than the bound, naming the file", () => {
		const copy = corpusCopy();
		const file = path.join(copy, "tasks", "fix-range-sum.json");
		writeFileSync(file, "{ not json");
		const loaded = loadCorpus(copy);
		assert.ok("problems" in loaded);
		assert.equal(loaded.problems[0].file, file);
		assert.match(loaded.problems[0].message, /^is no JSON: /);
		writeFileSync(file, " ".repeat((1 << 20) + 1));
		const big = loadCorpus(copy);
		assert.ok("problems" in big);
		assert.match(big.problems[0].message, /holds 1048577 bytes, more than 1048576$/);
	});
});

describe("a configuration of the pilot", () => {
	const reference = (): Record<string, unknown> => JSON.parse(readFileSync(path.join(CONFIGS, "scripted-reference.json"), "utf8")) as Record<string, unknown>;
	const problems = (value: Record<string, unknown>) => {
		const result = validateConfiguration(value, "c.json");
		return "problems" in result ? result.problems.map((problem) => `${problem.at}: ${problem.message}`) : [];
	};

	it("ships a scripted reference and an example of each real arm, all held to the schema", () => {
		for (const name of ["scripted-reference.json", "sepia.example.json", "claude-code.example.json"]) {
			const loaded = loadConfiguration(path.join(CONFIGS, name));
			assert.ok("configuration" in loaded, `${name}: ${JSON.stringify(loaded)}`);
		}
	});

	it("puts a scripted arm on the synthetic track with a script, and a real arm on another track without one", () => {
		assert.deepEqual(problems({ ...reference(), track: "same-model" }), ['/track: a scripted arm says nothing of a product: its track is "synthetic"']);
		const { steps: _steps, ...withoutScript } = reference();
		assert.deepEqual(problems(withoutScript), ["/steps: a scripted arm names its script by a relative path without '.', '..' or an empty part"]);
		assert.deepEqual(problems({ ...reference(), arm: "sepia", track: "same-model" }), ["/steps: only a scripted arm has a script"]);
		assert.deepEqual(problems({ ...withoutScript, arm: "claude-code" }), ['/track: only a scripted arm is on the "synthetic" track']);
	});

	it("requires every declared condition the contract asks to record", () => {
		const value = reference();
		delete (value.declared as Record<string, unknown>).cache;
		assert.deepEqual(problems(value), ["/declared/cache: must be a non-empty string of at most 2000 characters"]);
	});
});

describe("the script of a scripted arm", () => {
	it("ships a reference script held to its shape", () => {
		assert.deepEqual(Object.keys(loadScript(path.join(CONFIGS, "scripted", "reference.json")).tasks).sort(), ["fix-range-sum", "rename-greeting", "test-parse-duration"]);
	});

	it("refuses a step it does not know, a write that leaves the workspace, and a usage of another shape, all at once", () => {
		assert.throws(
			() => validateScript({ schema: 1, tasks: { t: [{ delete: "x" }, { write: "../x", content: "" }, { usage: { inputTokens: 1 } }, { command: "ls" }] } }, "s.json"),
			{
				message:
					"s.json: /tasks/t/0 is no step: one of write, command, usage, providerError, crash, hang; /tasks/t/1 writes a relative path without '.' or '..' with a string; /tasks/t/2/usage holds inputTokens, outputTokens, costUsd and costSource; /tasks/t/3 names a command and whether it ran",
			},
		);
	});
});
