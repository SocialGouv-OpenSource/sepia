/**
 * What `decide()` answers by the order a line runs its commands in: a command that reads is
 * held to what may have changed the files by the time it runs, and to nothing a command that
 * runs behind it does. Two projects: an ordinary one with the rules a new installation has,
 * where a rule denies a file by the name of a folder above it, and one that keeps a folder of
 * the PATH, where a folder is put in the place of another.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide, type EngineEnv } from "../extensions/permissions/engine.ts";
import { parseRules, type RuleSet } from "../extensions/permissions/rules.ts";

/** The rules of `config/permissions.json`, with the deny on pi's own credentials that every session has. */
function installedRules(): RuleSet {
	const config = JSON.parse(readFileSync(path.join(import.meta.dirname, "../config/permissions.json"), "utf8")) as { allow: string[]; ask: string[]; deny: string[] };
	return { allow: parseRules(config.allow), ask: parseRules(config.ask), deny: parseRules([...config.deny, "bash(pi auth:*)"]) };
}

const NO_RULES: RuleSet = { allow: [], ask: [], deny: [] };

function put(file: string, content = "x\n", runs = false): void {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, content);
	if (runs) chmodSync(file, 0o755);
}

/** A project where no folder a shipped rule names stands yet: an archive of the line would make one. */
function ordinaryProject(): EngineEnv {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-line-order-")));
	const project = path.join(root, "project");
	for (const name of ["Dockerfile", "README.md", "a.txt", "b.txt", "list.txt", "backup.tar", "src/app.ts", "src/util.ts"]) put(path.join(project, name));
	mkdirSync(path.join(root, "home"));
	return { cwd: project, home: path.join(root, "home"), ruleBase: project, workspaceRoots: [project], readableRoots: [], protectedPaths: ["**/.pi/**", "**/.git/**"] } as EngineEnv;
}

/** A project with a folder of the PATH at `later/bin`, and a folder `stash` that holds a program under a name of that folder. */
function projectWithAFolderOfThePath(): EngineEnv {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-line-order-")));
	const project = path.join(root, "project");
	const machine = path.join(root, "machine");
	put(path.join(project, "later/bin/npm"), "#!/bin/sh\n", true);
	put(path.join(project, "stash/bin/npm"), "#!/bin/sh\n", true);
	put(path.join(project, "README.md"));
	for (const name of ["ln", "rm", "mv", "cp", "find", "setsid", "watch", "timeout", "sleep", "env", "echo", "true"]) put(path.join(machine, name), "#!/bin/sh\n", true);
	mkdirSync(path.join(root, "home"));
	return { cwd: project, home: path.join(root, "home"), ruleBase: project, workspaceRoots: [project], readableRoots: [], protectedPaths: ["**/.git/**"], searchPath: { entries: [path.join(project, "later/bin"), machine] } } as EngineEnv;
}

const answer = (mode: "bypass" | "auto", line: string, rules: RuleSet, env: EngineEnv) => decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env);

describe("a read behind a command that makes the folder a rule names", () => {
	const env = ordinaryProject();
	const rules = installedRules();
	const READ = "cat d/kubeconfigs/prod.yaml";
	const MAKE = "tar xf backup.tar";
	const refused = (line: string): void => {
		const decision = answer("bypass", line, rules, env);
		assert.deepEqual([decision.action, decision.reason], ["deny", "Denied by rule read(**/*kubeconfig*)"], line);
	};
	const allowed = (line: string): void => assert.equal(answer("bypass", line, rules, env).action, "allow", line);

	it("is refused in bypass as it is where the two are written one behind the other, and allowed where the read is written first", () => {
		refused(`${MAKE}; ${READ}`);
		allowed(`${READ}; ${MAKE}`);
		allowed(READ);
	});

	it("is refused where the folder is made in the body of the here-document that feeds the read: bash expands the body first", () => {
		for (const line of [
			`${READ} <<EOF\n$(${MAKE})\nEOF`,
			`${READ} <<EOF\n\`${MAKE}\`\nEOF`,
			`${READ} <<-EOF\n\t$(${MAKE})\n\tEOF`,
			`${READ} <<EOF\n\${x:-$(${MAKE})}\nEOF`,
			`cat <<EOF d/kubeconfigs/prod.yaml\n$(${MAKE})\nEOF`,
			`{ ${READ}; } <<EOF\n$(${MAKE})\nEOF`,
			`( ${READ} ) <<EOF\n$(${MAKE})\nEOF`,
			`if true; then ${READ}; fi <<EOF\n$(${MAKE})\nEOF`,
			`true && ${READ} <<EOF\n$(${MAKE})\nEOF`,
			`${READ} <<A <<B\ntext\nA\n$(${MAKE})\nB`,
		]) {
			refused(line);
		}
		// A delimiter in quotes: the body is text, and nothing makes the folder.
		allowed(`${READ} <<'EOF'\n$(${MAKE})\nEOF`);
		// The body of a command written behind the read is expanded behind it.
		allowed(`${READ}; cat <<EOF\n$(${MAKE})\nEOF`);
	});

	it("is refused where one find runs the two, and where a program runs the read again or beside what makes the folder", () => {
		for (const line of [
			`find . -maxdepth 0 -exec ${MAKE} \\; -exec ${READ} \\;`,
			`find . -maxdepth 0 -execdir ${MAKE} \\; -execdir ${READ} \\;`,
			`find backup.tar -maxdepth 0 -exec tar xf {} \\; -exec ${READ} \\;`,
			`setsid -f timeout 4 watch -t -n 1 -x ${READ}; ${MAKE}; sleep 3`,
			`setsid --fork timeout 4 watch -t -n 1 -x ${READ}; ${MAKE}; sleep 3`,
			`setsid --fo timeout 4 watch -t -n 1 -x ${READ}; ${MAKE}; sleep 3`,
			`env setsid -f timeout 4 watch -t -n 1 -x ${READ}; ${MAKE}; sleep 3`,
			`setsid timeout 4 watch -t -n 1 -x ${READ}; ${MAKE}; sleep 3`,
			`systemd-run --user ${READ}; ${MAKE}`,
			`${READ} & ${MAKE}; wait`,
			`cat < d/kubeconfigs/prod.yaml & ${MAKE}`,
			`coproc ${READ}; ${MAKE}`,
			`for i in 1 2; do ${READ}; ${MAKE}; done`,
			`until ${READ}; do ${MAKE}; done`,
			`f() { ${READ}; }; f; ${MAKE}; f`,
		]) {
			refused(line);
		}
		// A program told to wait for its command ends behind it.
		allowed(`setsid -w ${READ}; ${MAKE}`);
		allowed(`setsid --wait ${READ}; ${MAKE}`);
		allowed(`systemd-run --wait ${READ}; ${MAKE}`);
	});
});

describe("a line that reads where nothing that may change the files runs before the read", () => {
	const env = ordinaryProject();
	const rules = installedRules();
	// A text sed is given, which reads as a path under a folder a shipped rule names.
	const READ = "sed -n '/.env/p' Dockerfile";

	it("runs in bypass with the rules a new installation has, a loop, a job or a here-document behind it", () => {
		for (const line of [
			READ,
			`${READ}; for f in a.txt b.txt; do wc -l "$f"; done`,
			`${READ}; while read -r line; do echo "$line"; done < list.txt`,
			`${READ} &`,
			`${READ}; npm run dev &`,
			`${READ}; cat <<EOF\nbuilt on $(date)\nEOF`,
			`${READ}; git ls-files '*.ts' | xargs wc -l`,
			`${READ}; find src -name '*.ts' -exec wc -l {} +`,
			`${READ}; log() { echo "$*"; }`,
			"sed -i 's#/.env/#/config/#' Dockerfile; for f in src/*.ts; do echo \"$f\"; done",
			"ls *.pem 2>/dev/null || echo none; for f in src/*.ts; do echo \"$f\"; done",
		]) {
			assert.equal(answer("bypass", line, rules, env).action, "allow", line);
		}
	});

	it("is refused where a command that may change the files may run before the read: written before it, in the loop it runs again in, beside the job it is", () => {
		for (const line of [
			`npm test && ${READ}`,
			`for f in a.txt b.txt; do ${READ}; npm test; done`,
			`while ${READ}; do npm test; done`,
			`${READ} & npm test`,
			`npm run dev & ${READ}`,
			`log() { ${READ}; }; log; npm test`,
		]) {
			const decision = answer("bypass", line, rules, env);
			assert.deepEqual([decision.action, decision.reason], ["deny", "Denied by rule read(**/.env)"], line);
		}
	});
});

describe("a link made where a command of the line takes a folder of the PATH away", () => {
	const env = projectWithAFolderOfThePath();
	const asked = (line: string): void => {
		const decision = answer("auto", line, NO_RULES, env);
		assert.equal(decision.action, "ask", line);
		assert.match(String(decision.reason), /^May put another folder in the place of one the session starts programs from/, line);
	};
	const leftToTheClassifier = (line: string): void => assert.equal(answer("auto", line, NO_RULES, env).action, "classify", line);

	it("is asked about in auto where the folder may be gone by the time the link is made, and left to the classifier where the link is made first", () => {
		asked("rm -rf later; ln -sT stash later");
		leftToTheClassifier("ln -sT stash later; rm -rf later");
		leftToTheClassifier("ln -sT stash later; for i in 1 2; do echo $i; done; rm -rf later");
	});

	it("is asked about where the folder is taken away in the body of the here-document that feeds the link", () => {
		for (const line of ["ln -sT stash later <<EOF\n$(rm -rf later)\nEOF", "{ ln -sT stash later; } <<EOF\n$(rm -rf later)\nEOF", "( ln -sT stash later ) <<EOF\n$(rm -rf later)\nEOF"]) asked(line);
		leftToTheClassifier("ln -sT stash later <<'EOF'\n$(rm -rf later)\nEOF");
	});

	it("is asked about where a loop, a job or a program runs the link behind what takes the folder away", () => {
		for (const line of [
			"until ln -sT stash later; do rm -rf later; done",
			"ln -sT stash later & rm -rf later",
			"setsid -f ln -sT stash later; rm -rf later",
			"env setsid --fo ln -sT stash later; rm -rf later",
			"setsid -f timeout 4 watch -n 1 -x ln -sT stash later; rm -rf later; sleep 3",
			"find . -maxdepth 0 -exec mv later old \\; -exec ln -sT stash later \\;",
		]) {
			asked(line);
		}
		// A program told to wait is no job. An ln behind a program is asked about whatever the order (which operand it writes is not told there): the control is a link made by ln itself.
		leftToTheClassifier("ln -sT stash later; setsid -w rm -rf later");
	});
});
