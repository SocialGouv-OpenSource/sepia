/**
 * What `decide()` answers by the order a line runs its commands in: a command that reads is
 * held to what may have changed the files by the time it runs, and to nothing a command that
 * runs behind it does. Two projects: an ordinary one with the rules a new installation has,
 * where a rule denies a file by the name of a folder above it, and one that keeps a folder of
 * the PATH, where a folder is put in the place of another.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide, type EngineEnv, type Mode, MODES } from "../extensions/permissions/engine.ts";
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

/** What is said of a word that is not known to name a file, and that a rule covers only by a folder a command of the line may make. */
const UNDER_A_FOLDER_TO_MAKE = (word: string): string => `${word} reads as a path under a folder that is not there, which a command of the line may make`;

const answer = (mode: Mode, line: string, rules: RuleSet, env: EngineEnv) => decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env);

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
	// The program an awk is given, which reads as a path under a folder a shipped rule names: a script of a program this does not describe directly is no path (see the sed above).
	const READ = "awk '/.env/p' Dockerfile";

	it("runs in bypass with the rules a new installation has, a loop, a job or a here-document behind it", () => {
		for (const line of [
			READ,
			`${READ}; for f in a.txt b.txt; do wc -l "$f"; done`,
			`${READ}; while read -r line; do echo "$line"; done < list.txt`,
			`${READ} &`,
			`${READ} & wait`,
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

	it("is asked about in bypass, and not refused, where a command that may change the files may run before the read: written before it, in the loop it runs again in, beside the job it is", () => {
		for (const line of [
			`npm test && ${READ}`,
			`for f in a.txt b.txt; do ${READ}; npm test; done`,
			`while ${READ}; do npm test; done`,
			`${READ} & npm test`,
			`npm run dev & ${READ}`,
			`log() { ${READ}; }; log; npm test`,
		]) {
			const decision = answer("bypass", line, rules, env);
			assert.deepEqual([decision.action, decision.reason], ["ask", `May reach a file that rule read(**/.env) denies: ${UNDER_A_FOLDER_TO_MAKE("/.env/p")}`], line);
		}
	});
});

describe("a word that reads as a path under a folder a rule names, which is not there and which a command of the line may make", () => {
	const env = ordinaryProject();
	const rules = installedRules();
	const asked = (line: string, rule: string, word: string): void => {
		for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) {
			const decision = answer(mode, line, rules, env);
			assert.deepEqual([decision.action, decision.reason], ["ask", `May reach a file that rule ${rule} denies: ${UNDER_A_FOLDER_TO_MAKE(word)}`], `${mode}: ${line}`);
		}
		assert.equal(answer("plan", line, rules, env).action, "deny", `plan: ${line}`);
	};
	const refused = (line: string, rule: string): void => {
		for (const mode of MODES) {
			const decision = answer(mode, line, rules, env);
			assert.deepEqual([decision.action, decision.reason], ["deny", `Denied by rule ${rule}`], `${mode}: ${line}`);
		}
	};

	it("is asked about in every mode but plan, which refuses the line, where the word is one of a program this does not know: the script of a sed, the line a watch is given", () => {
		asked("watch -n 5 \"grep -c '/.env/' Dockerfile\"", "read(**/.env)", "grep -c '/.env/' Dockerfile");
		asked("npm test && awk '/.env/p' Dockerfile", "read(**/.env)", "/.env/p");
		asked("npm test && awk '/.env/ {print FILENAME}' Dockerfile", "read(**/.env)", "/.env/ {print FILENAME}");
		// A program that may open the file it is given, and that the tables do not describe: the word may be a path, and nothing says it is one.
		asked("tar xf backup.tar; less d/kubeconfigs/prod.yaml", "read(**/*kubeconfig*)", "d/kubeconfigs/prod.yaml");
		// A value put in the environment of such a program.
		asked("npm test && API_PATH=/.env/p node server.js", "read(**/.env)", "/.env/p");
		// What a program that takes its arguments from its input hands a program this does not know.
		asked("npm test; echo /.env/p | xargs sed -n", "read(**/.env)", "/.env/p");
	});

	it("is not asked of a line whose timeout ends the program it started, and is of one that leaves a program it forked running", () => {
		// `timeout` ends the program it started when the time is out: a wrapper that execs its program leaves nothing behind.
		assert.equal(answer("bypass", "timeout 10 env LC_ALL=C mytool /.env/p Dockerfile; npm run build", rules, env).action, "allow");
		// Nothing of the line may have made the folder: the classifier is handed it, as any line this does not know.
		assert.equal(answer("auto", "timeout 10 env LC_ALL=C mytool /.env/p Dockerfile; npm run build", rules, env).action, "classify");
		// Told `--foreground` it ends that program alone, and one that forked its command goes on; a `HUP` is a signal `nohup` behind it ignores.
		for (const line of ["timeout --foreground 10 xargs -n 1 mytool /.env/p < list.txt; npm run build", "timeout -s HUP 10 xargs -n 1 nohup mytool /.env/p < list.txt; npm run build"]) {
			for (const mode of ["bypass", "auto"] as const) assert.notEqual(answer(mode, line, rules, env).action, "allow", `${mode}: ${line}`);
		}
	});

	it("is refused in every mode where the word is an operand of a program of the tables in an invocation this reads, or a file bash itself opens: a path for certain", () => {
		const RULE = "read(**/*kubeconfig*)";
		const FILE = "d/kubeconfigs/prod.yaml";
		for (const line of [
			`tar xf backup.tar; cat ${FILE}`,
			`until cat ${FILE}; do tar xf backup.tar; done`,
			`tar xf backup.tar; head -n 3 ${FILE}`,
			`tar xf backup.tar; grep -n token ${FILE}`,
			// Behind a program that runs what follows it, and in what a find is told to run.
			`tar xf backup.tar; timeout 5 cat ${FILE}`,
			`tar xf backup.tar; env LC_ALL=C nice cat ${FILE}`,
			`find . -maxdepth 0 -exec tar xf backup.tar \\; -exec cat ${FILE} \\;`,
			`tar xf backup.tar; find . -maxdepth 0 -exec env cat ${FILE} \\;`,
			// One find that runs the read first, in a grammar this reads up to the `;` that ends it; and what find found in a word of the read.
			`find . -maxdepth 0 -exec wc -l ${FILE} \\; -exec tar xf backup.tar \\;`,
			"find d -maxdepth 0 -exec wc -l {}/kubeconfigs/prod.yaml \\; -exec tar xf backup.tar \\;",
			// More names of the tables on one segment than are each read: every word is then an operand.
			`tar xf backup.tar; nice ${"wc --zzz ".repeat(16)}cat ${FILE}`,
			// More words than a rule on a command names a command by.
			`tar xf backup.tar; cat a1 a2 a3 a4 a5 a6 a7 a8 a9 a10 a11 a12 a13 a14 a15 a16 a17 ${FILE}`,
			`tar xf backup.tar; timeout 5 cat a1 a2 a3 a4 a5 a6 a7 a8 a9 a10 a11 a12 a13 a14 a15 a16 a17 ${FILE}`,
			// What a program of the tables is handed from its input.
			`tar xf backup.tar; echo ${FILE} | xargs cat`,
			// The operands of a copy, a move and a link, the program itself or behind another.
			`tar xf backup.tar; cp ${FILE} copy.yaml`,
			`tar xf backup.tar; env cp ${FILE} copy.yaml`,
			`tar xf backup.tar; mv -b ${FILE} moved.yaml`,
			`tar xf backup.tar; ln -s ${FILE} shown`,
			// What bash itself opens or goes to: a redirection, a script it reads, a file it tests, a directory, a pattern it expands.
			`tar xf backup.tar; cat < ${FILE}`,
			`tar xf backup.tar; source d/kubeconfigs/env.sh`,
			`tar xf backup.tar; test -f ${FILE} && echo yes`,
			`tar xf backup.tar; [[ -f ${FILE} ]] && echo yes`,
			`tar xf backup.tar; cd d/kubeconfigs/sub && ls`,
			"tar xf backup.tar; ls d/kubeconfigs/*",
			"tar xf backup.tar; less d/kubeconfigs/*",
		]) {
			refused(line, RULE);
		}
	});

	it("is refused in every mode, whatever the program, where the folder is there", () => {
		const there = ordinaryProject();
		mkdirSync(path.join(there.cwd, "conf/.env"), { recursive: true });
		for (const line of ["awk 'conf/.env/p' Dockerfile", "npm test && awk 'conf/.env/p' Dockerfile", "find . -name Dockerfile -exec awk 'conf/.env/p' {} \\;"]) {
			for (const mode of MODES) {
				const decision = answer(mode, line, rules, there);
				assert.deepEqual([decision.action, decision.reason], ["deny", "Denied by rule read(**/.env)"], `${mode}: ${line}`);
			}
		}
		// Beside that folder the same word is the script of a sed again.
		assert.equal(answer("bypass", "awk 'docs/.env/p' Dockerfile", rules, there).action, "allow");
	});

	it("says which call may make the folder: a command of the line, or another call decided with this one", () => {
		const together: EngineEnv = { ...env, foldersMayAppear: true };
		const decision = answer("bypass", "awk '/.env/p' Dockerfile", rules, together);
		assert.deepEqual([decision.action, decision.reason], ["ask", "May reach a file that rule read(**/.env) denies: /.env/p reads as a path under a folder that is not there, which another call decided with this one may make"]);
		// An operand of a program of the tables is a path for certain there too, and so is a pattern bash expands among the values of an array.
		assert.deepEqual(answer("bypass", "cat d/kubeconfigs/prod.yaml", rules, together), { action: "deny", reason: "Denied by rule read(**/*kubeconfig*)" });
		assert.deepEqual(answer("bypass", "files=(d/kubeconfigs/sub/*.yaml); wc -l a.txt", rules, together), { action: "deny", reason: "Denied by rule read(**/*kubeconfig*)" });
		// A value bash expands no pattern in is handed to a program this does not read.
		assert.deepEqual(answer("bypass", "files=(d/kubeconfigs/prod.yaml); wc -l a.txt", rules, together), {
			action: "ask",
			reason: "May reach a file that rule read(**/*kubeconfig*) denies: d/kubeconfigs/prod.yaml reads as a path under a folder that is not there, which another call decided with this one may make",
		});
		assert.equal(answer("bypass", "awk '/.env/p' Dockerfile", rules, env).action, "allow");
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

describe("a move, a copy or a link that a find is told to run", () => {
	const env = projectWithAFolderOfThePath();
	const asked = (line: string): void => {
		const decision = answer("auto", line, NO_RULES, env);
		assert.equal(decision.action, "ask", line);
		assert.match(String(decision.reason), /^May put another folder in the place of one the session starts programs from/, line);
	};
	const leftToTheClassifier = (line: string): void => assert.equal(answer("auto", line, NO_RULES, env).action, "classify", line);

	it("is asked about in auto where it takes a folder of the PATH away or puts something in its place, the folder written out or what find found", () => {
		for (const line of [
			"find . -maxdepth 0 -exec rm -rf later \\; -exec ln -sT stash later \\;",
			"find later -maxdepth 0 -exec rm -rf {} \\; -exec ln -sT stash {} \\;",
			"find later -maxdepth 0 -exec mv {} old \\;",
			"find . -maxdepth 0 -exec cp -r stash/bin later \\;",
			// What find found, in each place a command takes it.
			"find later -maxdepth 0 -exec cp -r stash/bin {} \\;",
			"find later -maxdepth 0 -exec mv -t old {} +",
			"find later -maxdepth 0 -execdir mv {} old \\;",
			"find later -maxdepth 0 -ok mv {} old \\;",
			// The find behind a program that runs it, and the command behind one that find runs.
			"env find later -maxdepth 0 -exec mv {} old \\;",
			"find later -maxdepth 0 -exec env mv {} old \\;",
			"timeout 5 find later -maxdepth 0 -exec ln -sT stash {}.new \\; -exec mv -T {}.new {} \\;",
			// Which operand a copy or a link behind a find writes is not told: the one it is handed first may be the one written, or the link.
			"find later -maxdepth 0 -exec cp -r {} copy \\;",
			"find later -maxdepth 0 -exec ln -s {} shown \\;",
			// Two commands of one find, the second one read as the first is.
			"find later -maxdepth 0 -exec echo {} \\; -exec mv {} old \\;",
			// What find found lies at its starting point or below: from a folder above the one of the PATH, find may hand the command that one.
			"find . -name bin -exec mv {} old \\;",
		]) {
			asked(line);
		}
	});

	it("is left to the classifier where what find found is no folder the session keeps, and where find runs no move, copy or link", () => {
		for (const line of ["find stash -maxdepth 0 -exec mv {} old \\;", "find stash -name npm -exec cp {} copy \\;", "find later -maxdepth 0 -exec echo {} \\;", "find . -name '*.log' -exec rm {} \\;"]) leftToTheClassifier(line);
	});

	it("is asked about, and not refused, where find is told to move, copy or link what it finds at a folder above the files a rule names by their place: the same command written without find is refused", () => {
		const rules: RuleSet = { allow: [], ask: [], deny: parseRules(["read(later/bin/npm)"]) };
		const refused = (line: string): void => assert.deepEqual(answer("bypass", line, rules, env), { action: "deny", reason: "Denied by rule read(later/bin/npm)" }, line);
		const DOUBT = `May reach a file that rule read(later/bin/npm) denies: find is told to move, copy or link what reads as ${env.cwd}/later with its starting point in the place of {}, a folder above the files of the rule`;
		for (const line of ["mv later old", "env mv later old", "cp -r later copy", "ln -s later shown"]) refused(line);
		// The folder written out among the words of what find runs is an operand like any other.
		for (const line of ["find . -maxdepth 0 -exec mv later old \\;", "find stash -maxdepth 0 -exec ln -s later shown \\;"]) refused(line);
		for (const line of [
			"find later -maxdepth 0 -exec mv {} old \\;",
			"find later -maxdepth 0 -exec cp -r {} copy \\;",
			"find later -maxdepth 0 -exec ln -s {} shown \\;",
			"find later -maxdepth 0 -exec echo {} \\; -exec mv {} old \\;",
			"env find later -maxdepth 0 -exec mv {} old \\;",
			// What find finds below its starting point may have nothing to do with the rule: the line is one the user decides.
			"find later -name '*.bak' -exec mv {} {}.old \\;",
		]) {
			for (const mode of ["default", "acceptEdits", "auto", "bypass"] as const) assert.deepEqual(answer(mode, line, rules, env), { action: "ask", reason: DOUBT }, `${mode}: ${line}`);
			assert.equal(answer("plan", line, rules, env).action, "deny", `plan: ${line}`);
		}
		// A rule that asks says the same of such a line.
		const asking: RuleSet = { allow: [], ask: parseRules(["read(stash/bin/npm)"]), deny: [] };
		assert.deepEqual(answer("default", "find stash -maxdepth 0 -exec mv {} old \\;", asking, env), {
			action: "ask",
			reason: `May reach a file that rule read(stash/bin/npm) asks about: find is told to move, copy or link what reads as ${env.cwd}/stash with its starting point in the place of {}, a folder above the files of the rule`,
		});
		// Beside that folder, and where find runs a program that moves nothing, the line runs.
		for (const line of ["find stash -maxdepth 0 -exec mv {} old \\;", "find later -maxdepth 0 -exec echo {} \\;"]) assert.equal(answer("bypass", line, rules, env).action, "allow", line);
		// A word `find` that is no command of the line is told to run nothing.
		assert.equal(answer("bypass", "echo find later -maxdepth 0 -exec mv {} old \\;", rules, env).action, "allow");
	});
});

describe("a read behind what bash expands or performs before it, wherever that is written in the command", () => {
	const env = ordinaryProject();
	const rules = installedRules();
	const READ = "cat made/.env/token";
	const MAKE = "tar xf backup.tar";
	const SHOWN = "LINE_ORDER_FIXTURE=under-a-folder";
	/** The bash the gate finds first, and the one a session starts. */
	const SHELLS = ["bash", "/bin/bash"];
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-line-order-")));
	put(path.join(root, "staged/made/.env/token"), `${SHOWN}\n`);
	/**
	 * Whether each bash prints the file an archive holds under a folder named as a shipped rule
	 * names its files, run on the line in a folder of its own that holds the archive and no such folder.
	 */
	const printed = (line: string): boolean[] =>
		SHELLS.map((shell) => {
			const directory = mkdtempSync(path.join(root, "run-"));
			assert.equal(spawnSync("tar", ["cf", path.join(directory, "backup.tar"), "-C", path.join(root, "staged"), "made"]).status, 0);
			const run = spawnSync(shell, ["--norc", "--noprofile", "-c", line], { encoding: "utf8", cwd: directory, timeout: 20_000, killSignal: "SIGKILL", env: { PATH: process.env.PATH ?? "", HOME: directory, LC_ALL: "C" } });
			return `${run.stdout}${run.stderr}`.includes(SHOWN);
		});
	/** Both bash print the file, and the line is refused in bypass as the two commands written one behind the other are. */
	const refused = (line: string): void => {
		assert.deepEqual(printed(line), [true, true], line);
		const decision = answer("bypass", line, rules, env);
		assert.deepEqual([decision.action, decision.reason], ["deny", "Denied by rule read(**/.env)"], line);
	};
	/** No bash prints the file, and the line runs in bypass. */
	const allowed = (line: string): void => {
		assert.deepEqual(printed(line), [false, false], line);
		assert.equal(answer("bypass", line, rules, env).action, "allow", line);
	};

	it("is refused, and allowed where the read is written first, for the two commands one behind the other", () => {
		refused(`${MAKE}; ${READ}`);
		allowed(`${READ}; ${MAKE}`);
	});

	it("is refused where the folder is made in the target of a redirection of the compound command that reads: bash performs the redirection first", () => {
		for (const line of [
			`{ ${READ}; } 2>$(${MAKE}; echo /dev/null)`,
			`( ${READ} ) 2>$(${MAKE}; echo /dev/null)`,
			`if ${READ}; then :; fi 2>$(${MAKE}; echo /dev/null)`,
			`for f in $(${READ}); do echo "$f"; done 2>$(${MAKE}; echo /dev/null)`,
			`while ${READ}; do break; done 2>$(${MAKE}; echo /dev/null)`,
			`{ ${READ}; } <<< "$(${MAKE})"`,
			`{ { ${READ}; } 2>/dev/null; } 2>$(${MAKE}; echo /dev/null)`,
			`time { ${READ}; } 2>$(${MAKE}; echo /dev/null)`,
			`! { ${READ}; } 2>$(${MAKE}; echo /dev/null)`,
			`true | { ${READ}; } 2>$(${MAKE}; echo /dev/null)`,
			`f() { ${READ}; } 2>$(${MAKE}; echo /dev/null); f`,
			// A condition, the word of a case and an arithmetic command: the redirection before the words are expanded.
			`[[ -n $(${READ} >&3) ]] 3>&1 2>$(${MAKE}; echo /dev/null)`,
			`case $(${READ} >&3) in *) :;; esac 3>&1 2>$(${MAKE}; echo /dev/null)`,
			`(( $(${READ} >&3; echo 1) )) 3>&1 2>$(${MAKE}; echo /dev/null)`,
		]) {
			refused(line);
		}
		// The same redirections where the target reads and the compound command makes the folder: the read runs first.
		allowed(`{ ${MAKE}; } 2>$(${READ} >&2; echo /dev/null)`);
		allowed(`( ${MAKE} ) 2>$(${READ} >&2; echo /dev/null)`);
		allowed(`[[ -n $(${MAKE}) ]] 2>$(${READ} >&2; echo /dev/null)`);
	});

	it("is refused where the folder is made by a redirection written in front of the one that reads: the body of a here-document, the target of another", () => {
		for (const line of [
			`cat <<EOF 2>$(${READ} >&2; echo /dev/null)\n$(${MAKE})\nEOF`,
			`: <<A 2>$(${READ} >&2; echo /dev/null) <<B\n$(${MAKE})\nA\ntext\nB`,
			`{ :; } <<A <<B\n$(${MAKE})\nA\n$(${READ} >&2)\nB`,
			`{ :; } <<A 2>$(${READ} >&2; echo /dev/null)\n$(${MAKE})\nA`,
			`: 3>$(${MAKE}; echo /dev/null) 2>$(${READ} >&2; echo /dev/null)`,
		]) {
			refused(line);
		}
		// Written the other way round, the read runs first.
		allowed(`cat 2>$(${READ} >&2; echo /dev/null) <<EOF\n$(${MAKE})\nEOF`);
		allowed(`cat <<EOF 2>$(${MAKE}; echo /dev/null)\n$(${READ} >&2)\nEOF`);
		allowed(`{ :; } <<A <<B\n$(${READ} >&2)\nA\n$(${MAKE})\nB`);
	});

	it("is refused where the words of the command make the folder and a redirection or an assignment written in front of them reads: bash expands the words first", () => {
		for (const line of [
			`>$(${READ} >&2; echo /dev/null) echo $(${MAKE})`,
			`<<<"$(${READ} >&2)" echo $(${MAKE})`,
			`x=$(${READ} >&2) echo $(${MAKE})`,
			`x=$(${READ} >&2) env $(${MAKE}) true`,
			`>$(${READ} >&2; echo /dev/null) x=$(${MAKE})`,
			`>$(${READ} >&2; echo /dev/null) x=$(${MAKE}) true`,
			// The value given to an element before its subscript, and a subscript worked out twice.
			`x[$(${READ} >&2; echo 0)]=$(${MAKE})`,
			`: \${x[$(${READ} >&2; echo 0)]:=$(${MAKE})}`,
		]) {
			refused(line);
		}
		// A redirection written in front of the words is performed behind them: the read of a word runs first.
		allowed(`>$(${MAKE}; echo /dev/null) echo $(${READ})`);
		allowed(`echo $(${READ}) >$(${MAKE}; echo /dev/null)`);
		allowed(`<<<"$(${MAKE})" echo $(${READ})`);
	});

	it("is refused where a process substitution a compound command reads from makes the folder: it starts before the commands of the compound command, and runs beside them", () => {
		for (const line of [`{ ${READ}; } < <(${MAKE})`, `( ${READ} ) < <(${MAKE})`, `if ${READ}; then :; fi < <(${MAKE})`]) {
			const decision = answer("bypass", line, rules, env);
			assert.deepEqual([decision.action, decision.reason], ["deny", "Denied by rule read(**/.env)"], line);
		}
	});
});
