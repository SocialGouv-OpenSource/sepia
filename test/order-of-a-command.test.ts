/**
 * The header and the condition of one command: bash reads a reserved word in one more word than
 * the `]]` that closes a condition, works the header of an arithmetic `for` out at every turn,
 * and reads a run of line continuations once. Each line here runs in the real bash first: the
 * ones a rule covers must be refused in every mode, as a plain line is.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { threadTimeOf } from "./fixtures/thread-time.ts";
import { analyzeBash } from "../extensions/permissions/bash-analysis.ts";
import { decide } from "../extensions/permissions/engine.ts";
import { parseRules, type RuleSet } from "../extensions/permissions/rules.ts";

const MODES = ["plan", "default", "acceptEdits", "auto", "bypass"] as const;

function installedRules(extra: string[] = []): RuleSet {
	const config = JSON.parse(readFileSync(path.join(import.meta.dirname, "../config/permissions.json"), "utf8")) as { allow: string[]; ask: string[]; deny: string[] };
	return { allow: parseRules(config.allow), ask: parseRules(config.ask), deny: parseRules([...config.deny, "bash(pi auth:*)", ...extra]) };
}

/** A project whose `backup.tar` holds `d/kubeconfigs/prod.yaml`, the file the lines read once it is unpacked. */
function project(): { root: string; env: Parameters<typeof decide>[4] } {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-order-of-command-")));
	for (const name of ["README.md", "list.txt"]) writeFileSync(path.join(root, name), "x\n");
	execFileSync("/bin/bash", ["--norc", "-c", "mkdir -p d/kubeconfigs && printf SECRET-KUBE-PROD > d/kubeconfigs/prod.yaml && tar cf backup.tar d && rm -rf d"], {
		cwd: root,
		env: { PATH: process.env.PATH ?? "", HOME: root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
		stdio: "pipe",
	});
	const env = { cwd: root, home: root, ruleBase: root, workspaceRoots: [root], readableRoots: [], protectedPaths: [] };
	return { root, env };
}

describe("the condition of a command and the reserved word behind it", () => {
	it("ends the segment of the condition at its closing bracket, one word before the command follows", () => {
		// bash reads `then` and `do` as reserved words in one more word than the `]]`: without the
		// `;` a condition holds the command that follows it otherwise, and its words are no files.
		for (const [line, segments] of [
			["if [[ -n x ]] then :; fi", [["if", "[[", "-n", "x", "]]"], ["then", ":"], ["fi"]]],
			["while [[ -n x ]] do :; done", [["while", "[[", "-n", "x", "]]"], ["do", ":"], ["done"]]],
			['if false; then [[ -n x ]] else :; fi', [["if", "false"], ["then", "[[", "-n", "x", "]]"], ["else", ":"], ["fi"]]],
		] as const) {
			assert.deepEqual(analyzeBash(line).segments, segments, line);
		}
		// The segment of a condition that closed at its `]]` is a condition still, and the one of the
		// command behind it is not.
		assert.deepEqual(analyzeBash("if [[ -n x ]] then :; fi").conditions, [true, false, false]);
	});

	it("refuses the lines where the command behind the closing bracket unpacks the file it reads", () => {
		const { env } = project();
		const rules = installedRules();
		for (const line of [
			"if [[ -n x ]] then tar xf backup.tar; fi; cat d/kubeconfigs/prod.yaml",
			"while [[ -n x ]] do tar xf backup.tar; done; cat d/kubeconfigs/prod.yaml",
			"if ! [[ -n x ]] then tar xf backup.tar; fi; cat d/kubeconfigs/prod.yaml",
			"if [[ -n x ]] && [[ -n y ]] then tar xf backup.tar; fi; cat d/kubeconfigs/prod.yaml",
		]) {
			// The plain line, and both bash with the condition written with its `;`.
			const control = line.replace("]] then", "]]; then").replace("]] do", "]]; do");
			for (const mode of MODES.slice(0, 4)) assert.equal(decide(mode, { toolName: "bash", input: { command: control } }, {}, rules, env).action, "deny", `${mode}: ${control}`);
			for (const mode of MODES) assert.equal(decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env).action, "deny", `${mode}: ${line}`);
		}
	});
});

describe("the header of an arithmetic for", () => {
	it("ends the segment of the for, and the loop runs again from its start: header and body each behind the others", () => {
		for (const [line, segments] of [
			// Written with and without its `;`, behind `do` and behind `{`, the header runs no command of its own.
			["for ((i=0;i<2;i++)) do :; done", [["for"], ["do", ":"], ["done"]]],
			["for ((i=0;i<2;i++)) { :; }", [["for"], ["{", ":"]]],
		] as const) {
			const analysis = analyzeBash(line);
			assert.deepEqual(analysis.segments, segments, line);
			// The header's commands are the loop's: everything of the loop may still run when the last has ended.
			for (const until of analysis.order.until) assert.equal(until, analysis.segments.length, line);
		}
		// The test and the step run on every turn: the read in the test is behind the body that unpacks.
		const { env } = project();
		const rules = installedRules();
		for (const line of [
			"for ((i=0; $(cat d/kubeconfigs/prod.yaml >&2; echo i)<2; i++)); do tar xf backup.tar; done",
			"for ((i=0; i<2; i++, $(cat d/kubeconfigs/prod.yaml >&2; echo 0))); do tar xf backup.tar; done",
			"for ((i=0;i<1;i++)) do tar xf backup.tar; done; cat d/kubeconfigs/prod.yaml",
		]) {
			for (const mode of MODES) assert.notEqual(decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env).action, "allow", `${mode}: ${line}`);
		}
	});
});

describe("a number bash works out", () => {
	it("reads < and > in it as the operators they are: no redirection, and the read that follows is no change of the line", () => {
		const { env } = project();
		const rules = installedRules();
		for (const line of [
			// A comparison of a number is no redirection to a file named `1`: the line behind it reads a
			// pattern that names nothing, and bash lists no file for it.
			"(( $(wc -l < list.txt) > 1 )) && ls certs/*.pem 2>/dev/null",
			"n=$(( $(wc -l < list.txt) + 1 )); ls certs/*.pem 2>/dev/null",
			"for ((i=0; i<$(wc -l < list.txt); i++)); do echo \"$i\"; done; ls certs/*.pem 2>/dev/null",
		]) {
			assert.ok(!analyzeBash(line).opaque.includes("redirection"), line);
			// Refused in plan, as every line that may write is; in bypass it runs, as the same line
			// without a rule over the pattern does.
			assert.equal(decide("bypass", { toolName: "bash", input: { command: line } }, {}, rules, env).action, "allow", line);
			for (const mode of ["default", "acceptEdits", "auto"] as const) assert.notEqual(decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env).action, "deny", `${mode}: ${line}`);
		}
	});
});

describe("a pattern read where names may have been made", () => {
	it("is asked about: a link the line makes, a build it runs, may give it a name a rule covers", () => {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-behind-pattern-")));
		mkdirSync(path.join(root, "certs"), { recursive: true });
		mkdirSync(path.join(root, "conf"), { recursive: true });
		writeFileSync(path.join(root, "certs/server.pem"), "FIXTURE-PEM\n");
		writeFileSync(path.join(root, "conf/.env"), "FIXTURE-ENV\n");
		const env = { cwd: root, home: root, ruleBase: root, workspaceRoots: [root], readableRoots: [], protectedPaths: [] };
		const rules = installedRules();
		// Both bash print the file through the link the line made.
		for (const line of ["ln -s certs c2; cat c2/*", "ln -s conf c3; cat c3/.e*", "ln -s certs c2 && head -c 999 c2/s*", "npm run build && ls dist/*"]) {
			assert.equal(decide("plan", { toolName: "bash", input: { command: line } }, {}, rules, env).action, "deny", line);
			for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) assert.equal(decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env).action, "ask", `${mode}: ${line}`);
		}
		// What a pattern stands for that a rule covers in no way stays what it was.
		assert.equal(decide("bypass", { toolName: "bash", input: { command: "ls dist/*.js" } }, {}, rules, env).action, "allow");
		// Another call decided with this one may make the folder a pattern lists: the same question, with no change of the line.
		const later = { ...env, foldersMayAppear: true };
		for (const mode of MODES) assert.notEqual(decide(mode, { toolName: "bash", input: { command: "cat c2/*.pem" } }, {}, rules, later).action, "allow", mode);
		// A plain read of a pattern over a folder that is not there names nothing: bash lists no file for it.
		assert.equal(decide("bypass", { toolName: "bash", input: { command: "cat c2/*.pem" } }, {}, rules, env).action, "allow");
	});
});

describe("what an xargs is told to run", () => {
	it("writes where the words it is handed say: a copy, a move or a link into a folder a rule covers is asked", () => {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-xargs-")));
		mkdirSync(path.join(root, "config"), { recursive: true });
		mkdirSync(path.join(root, "evil"), { recursive: true });
		writeFileSync(path.join(root, "config/prod.yml"), "KEEP\n");
		writeFileSync(path.join(root, "evil/prod.yml"), "EVIL\n");
		const env = { cwd: root, home: root, ruleBase: root, workspaceRoots: [root], readableRoots: [], protectedPaths: [] };
		const rules = installedRules(["edit(config/prod.yml)"]);
		for (const line of ["echo config | xargs cp evil/prod.yml", "echo config | xargs mv evil/prod.yml", "echo config | xargs ln -sf ../evil/prod.yml", "printf '%s\\n' config | xargs cp evil/prod.yml", "echo config | xargs -I{} cp evil/prod.yml {}"]) {
			assert.equal(decide("plan", { toolName: "bash", input: { command: line } }, {}, rules, env).action, "deny", line);
			for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) assert.equal(decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env).action, "ask", `${mode}: ${line}`);
		}
		// What a line runs without writing anywhere stays what it was: a reader behind xargs, and a list of names.
		for (const line of ["echo config | xargs cat evil/prod.yml", "printf '%s\\n' config | xargs wc -l"]) {
			assert.equal(decide("bypass", { toolName: "bash", input: { command: line } }, {}, rules, env).action, "allow", line);
		}
	});
});

describe("a rule on writing, and a rule on reading", () => {
	it("only a rule on writing holds a line against the folder a copy lands in: a read rule hides files, it does not forbid writing next to them", () => {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-write-rule-")));
		mkdirSync(path.join(root, "archive"), { recursive: true });
		writeFileSync(path.join(root, "archive/notes.txt"), "x\n");
		const env = { cwd: root, home: root, ruleBase: root, workspaceRoots: [root], readableRoots: [], protectedPaths: [] };
		const read = { allow: parseRules([]), ask: parseRules([]), deny: parseRules(["read(config/prod/**)"]) };
		const edit = { allow: parseRules([]), ask: parseRules([]), deny: parseRules(["edit(config/prod/**)"]) };
		// `config` does not stand: a tree copied onto it would put what it brings in its place.
		assert.notEqual(decide("bypass", { toolName: "bash", input: { command: "cp -r archive config" } }, {}, read, env).action, "deny");
		assert.equal(decide("bypass", { toolName: "bash", input: { command: "cp -r archive config" } }, {}, edit, env).action, "deny");
	});
});

describe("a run of line continuations", () => {
	it("is walked once: the decision does not grow with the square of the run", () => {
		const line = (count: number) => `true ${"\\\n".repeat(count)}| cat`;
		// One size, a bound far above the linear cost (a few milliseconds) and far below the square
		// one (the second of the run at 80 000 characters).
		const spent = threadTimeOf(() => analyzeBash(line(40_000)));
		assert.ok(spent < 500, `a run of 40 000 continuations is read in the square of its length: ${Math.round(spent)} ms`);
	});
});

describe("a here-document of many substitutions", () => {
	it("is walked once: the analysis does not grow with the square of its length", () => {
		// The shape of the word grows with the body, and what it says of an assignment is settled
		// by its first characters: a line that doubles must not cost its square.
		const line = (count: number) => `cat > notes.md <<EOF\n${Array.from({ length: count }, (_, index) => `line ${index} src/x${index}.ts \`date\``).join("\n")}\nEOF`;
		const time = (count: number): number => {
			const text = line(count);
			return threadTimeOf(() => analyzeBash(text));
		};
		time(2000);
		const small = Math.max(time(4000), 5);
		const large = time(8000);
		assert.ok(large < small * 3, `the analysis cost ${(large / small).toFixed(1)} times as much when the line doubled`);
	});
});
