/**
 * The lines of `test/fixtures/everyday-lines.ts`, judged in an ordinary project (a Node
 * project with a `.env`, a lock file, 650 packages, a git repository) with the rules a new
 * installation has. In bypass every one of them runs unasked, but the ones listed here with
 * the reason that is true of them. A line the list names must still be asked about or
 * refused: the list cannot outlive what it excuses.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { decide, type EngineEnv } from "../extensions/permissions/engine.ts";
import { parseRules, type RuleSet } from "../extensions/permissions/rules.ts";
import { EVERYDAY_LINES } from "./fixtures/everyday-lines.ts";

/** The rules of `config/permissions.json`, with the deny on pi's own credentials that every session has. */
function installedRules(): RuleSet {
	const config = JSON.parse(readFileSync(path.join(import.meta.dirname, "../config/permissions.json"), "utf8")) as { allow: string[]; ask: string[]; deny: string[] };
	return { allow: parseRules(config.allow), ask: parseRules(config.ask), deny: parseRules([...config.deny, "bash(pi auth:*)"]) };
}

function ordinaryProject(): EngineEnv {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-everyday-")));
	const project = path.join(root, "project");
	const home = path.join(root, "home");
	const file = (relative: string, content = "x\n") => {
		const target = path.join(project, relative);
		mkdirSync(path.dirname(target), { recursive: true });
		writeFileSync(target, content);
	};
	file("package.json", '{"name":"app","version":"1.0.0","scripts":{"test":"node --test","build":"tsc"}}\n');
	for (const name of ["package-lock.json", "tsconfig.json"]) file(name, "{}\n");
	file(".env", "SECRET=1\n");
	file(".env.example", "SECRET=\n");
	file(".gitignore", "node_modules\n.env\n");
	for (const name of ["README.md", ".nvmrc", "Makefile", "Dockerfile", "docker-compose.yml", ".github/workflows/ci.yml", "VERSION", "msg.txt", "a.txt", "b.txt", "list.txt", "data.txt", "data.csv", "logs/app.log", "dist/app.js"]) file(name);
	for (const name of ["src/index.ts", "src/app.ts", "src/util.ts", "src/app.test.ts", "test/app.test.ts", "scripts/build.sh", "scripts/env.sh"]) file(name);
	for (const name of ["node_modules/.bin/tsc", "node_modules/typescript/package.json", "node_modules/react/package.json"]) file(name, "{}\n");
	for (let index = 0; index < 650; index++) file(`node_modules/pkg-${index}/package.json`, "{}\n");
	mkdirSync(path.join(home, ".config"), { recursive: true });
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
			cwd: project,
			env: { PATH: process.env.PATH ?? "", HOME: home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
			stdio: "pipe",
		});
	git("init", "-q");
	git("add", "package.json", "README.md", "src", "test", "scripts");
	git("commit", "-q", "-m", "first");
	return {
		cwd: project,
		home,
		ruleBase: project,
		workspaceRoots: [project],
		readableRoots: [],
		protectedPaths: [`${home}/.pi/agent/**`, "**/.pi/**", "**/.agents/skills/**", "**/.git/**", "**/AGENTS.md", "**/CLAUDE.md"],
	} as EngineEnv;
}

/** The lines of the corpus that are asked about or refused in bypass, each under the reason that holds for it. */
const NOT_UNASKED: Readonly<Record<string, readonly string[]>> = {
	"names a file a shipped rule hides (.env, the kube configuration, what ~/.ssh holds): naming it is refused, whatever the command": [
		"ssh-keygen -lf ~/.ssh/known_hosts",
		"ls -la .env*",
		"diff .env .env.example",
		"git check-ignore -v .env",
		"git rm --cached .env",
		"docker run --env-file .env app",
		"cp .env.example .env",
		"test -f .env && echo has-env",
		"[[ -f .env ]] && echo yes",
		"if [ ! -f .env ]; then cp .env.example .env; fi",
		"export $(grep -v '^#' .env | xargs)",
		"set -a; source .env; set +a",
		"KUBECONFIG=~/.kube/config kubectl get pods",
	],
	"names .env.example or .env.local, which the shipped rule read(**/.env.*) covers with the secrets": [
		'grep -v "^#" .env.example',
		"wc -l .env.example",
		"cat .env.example",
		"git add .env.example",
		"test -f .env.example && echo exists",
		"cat <<'EOF' > .env.example\nPORT=3000\nEOF",
		"cp -n .env.example .env.local",
	],
	"hands a program this does not know a word that ends in a name a shipped rule hides: the line ssh runs on another machine is a word like any other": ["ssh server 'cat /srv/app/.env'"],
	"keeps a download under the name its address ends with, a name a shipped rule covers (a certificate, .env.example): the line writes that file, as a redirection to it would": [
		"curl -O https://example.com/certs/ca.pem",
		"wget https://raw.githubusercontent.com/x/y/main/.env.example",
	],
	"a pattern that stands for more than 500 names": ["ls node_modules/*"],
	"a pattern without quotes in the value of an option, whose text a rule covers": ["grep -rn --exclude=*.pem TODO ."],
	"sets an option of bash, then uses a pattern: every option is taken for one that changes the names a pattern stands for": [
		"shopt -s globstar; ls src/**/*.ts",
		'shopt -s nullglob; for f in *.md; do echo "$f"; done',
		"bash -O extglob -c 'ls !(node_modules)'",
		"shopt -s extglob; ls !(*.test).ts",
	],
};

describe("the lines people and agents write every day", () => {
	const env = ordinaryProject();
	const rules = installedRules();
	const judged = (mode: "bypass" | "default" | "acceptEdits" | "auto", line: string) => decide(mode, { toolName: "bash", input: { command: line } }, {}, rules, env);
	const excused = new Set(Object.values(NOT_UNASKED).flat());

	it("run unasked in bypass with the rules a new installation has, but the ones a stated reason holds back", () => {
		assert.ok(EVERYDAY_LINES.length > 800, `${EVERYDAY_LINES.length} lines`);
		assert.equal(new Set(EVERYDAY_LINES).size, EVERYDAY_LINES.length, "a line stands twice in the corpus");
		const heldBack = EVERYDAY_LINES.filter((line) => !excused.has(line) && judged("bypass", line).action !== "allow").map((line) => `${line}   [${judged("bypass", line).reason}]`);
		assert.deepEqual(heldBack, []);
	});

	it("are refused outright in no other mode than plan, but the same ones", () => {
		const refused = EVERYDAY_LINES.filter((line) => !excused.has(line) && (["default", "acceptEdits", "auto"] as const).some((mode) => judged(mode, line).action === "deny"));
		assert.deepEqual(refused, []);
	});

	it("names only lines of the corpus that are still held back", () => {
		for (const line of excused) {
			assert.ok(EVERYDAY_LINES.includes(line), `not in the corpus: ${line}`);
			assert.notEqual(judged("bypass", line).action, "allow", `no longer held back: ${line}`);
		}
	});
});
