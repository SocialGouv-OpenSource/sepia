import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { type Decision, decide, type EngineEnv, type Mode } from "../extensions/permissions/engine.ts";
import { parseRules, type RuleSet, type ToolCall } from "../extensions/permissions/rules.ts";

/**
 * The engine judges a path; pi or the shell then opens one. These tests hold the two together:
 * every spelling that reaches a file must be judged as that file.
 */
function fixture() {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-paths-")));
	const workspace = path.join(root, "workspace");
	const outside = path.join(root, "outside");
	const agentDir = path.join(root, "agent");
	for (const dir of [path.join(workspace, "my secrets"), outside, path.join(agentDir, "extensions")]) mkdirSync(dir, { recursive: true });
	writeFileSync(path.join(workspace, ".env"), "TOKEN=x\n");
	writeFileSync(path.join(workspace, "my secrets", "token.txt"), "x\n");
	writeFileSync(path.join(outside, "note.txt"), "outside\n");
	// A link back to the workspace itself, and a link whose target does not exist yet.
	symlinkSync(".", path.join(workspace, "self"));
	symlinkSync(path.join(agentDir, "extensions", "planted.ts"), path.join(workspace, "notes.md"));
	const env: EngineEnv = {
		cwd: workspace,
		home: path.join(root, "home"),
		ruleBase: workspace,
		workspaceRoots: [workspace],
		readableRoots: [],
		protectedPaths: [`${agentDir}/**`],
	};
	return { env, workspace, outside, agentDir };
}

const rules = (deny: string[] = []): RuleSet => ({ allow: [], ask: [], deny: parseRules(deny) });
const tool = (toolName: string, target: string): ToolCall => ({ toolName, input: { path: target } });
const bash = (command: string): ToolCall => ({ toolName: "bash", input: { command } });
const action = (mode: Mode, call: ToolCall, env: EngineEnv, set: RuleSet = rules()): Decision["action"] => decide(mode, call, {}, set, env).action;

describe("a file tool path is judged as the file pi opens", () => {
	const { env, workspace, outside, agentDir } = fixture();
	const secrets = rules(["read(**/.env)", "read(**/my secrets/**)"]);

	it("a file:// URL is the file it names, percent-encoding included", () => {
		assert.equal(action("bypass", tool("read", ".env"), env, secrets), "deny");
		assert.equal(action("bypass", tool("read", pathToFileURL(path.join(workspace, ".env")).href), env, secrets), "deny");
		assert.equal(action("bypass", tool("read", `file://${workspace}/%2Eenv`), env, secrets), "deny");
		assert.equal(action("default", tool("read", `file://${outside}/note.txt`), env), "ask");
		assert.equal(action("acceptEdits", tool("write", `file://${outside}/new.txt`), env), "ask");
		assert.equal(action("auto", tool("write", `file://${agentDir}/extensions/x.ts`), env), "ask");
	});

	it("a path written with a non-breaking space is the path with a space", () => {
		assert.equal(action("bypass", tool("read", "my secrets/token.txt"), env, secrets), "deny");
		assert.equal(action("bypass", tool("read", "my\u00A0secrets/token.txt"), env, secrets), "deny");
		assert.equal(action("bypass", tool("read", "my\u202Fsecrets/token.txt"), env, secrets), "deny");
	});

	it("a leading @ is dropped once, as pi does", () => {
		assert.equal(action("bypass", tool("read", "@.env"), env, secrets), "deny");
	});

	it("a link whose target does not exist yet is judged as that target", () => {
		assert.equal(action("acceptEdits", tool("write", path.join(agentDir, "extensions", "direct.ts")), env), "ask");
		assert.equal(action("acceptEdits", tool("write", "notes.md"), env), "ask");
		assert.equal(action("auto", tool("edit", "notes.md"), env), "ask");
	});
});

describe("a shell argument is judged as the file the kernel opens", () => {
	const { env } = fixture();

	it("`..` after a symlink is applied to the link's target", () => {
		// self -> . ; the kernel resolves self/../outside to <root>/outside, not <workspace>/outside.
		assert.equal(action("default", bash("cat ../outside/note.txt"), env), "ask");
		assert.equal(action("default", bash("cat self/../outside/note.txt"), env), "ask");
		assert.equal(action("plan", bash("cat self/self/../../outside/note.txt"), env), "ask");
	});

	it("a path through the link that stays inside is still inside", () => {
		assert.equal(action("default", bash("cat self/.gitignore"), env), "allow");
	});
});

describe("parity with pi's own resolver", async () => {
	// pi does not export its resolver, so the installed module is loaded by file path: the
	// comparison is against the code that actually opens the file.
	const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
	const piModule = path.join(repoRoot, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "core", "tools", "path-utils.js");
	const pi = (await import(pathToFileURL(piModule).href)) as {
		resolveToCwd(value: string, cwd: string): string;
		resolveReadPath(value: string, cwd: string): string;
	};
	const { filePath, readPath } = await import("../extensions/permissions/paths.ts");
	const { workspace } = fixture();
	const home = os.homedir();

	it("resolves every spelling to the same path as pi's write, edit, grep, find and ls", () => {
		const spellings = [
			"a.txt", "./a/../b.txt", "../up.txt", "/abs/x", "~", "~/x", "~user/x", "@a.txt", "@@a.txt", "@~/x",
			"file:///abs/x", "file:///abs/%2Eenv", "file:///abs/a%20b", "@file:///abs/x", "file:/abs/x", "FILE:///abs/x",
			"a b.txt", "　lead.txt", "a b/c d.txt", "dir/", ".", "",
		];
		for (const spelling of spellings) {
			assert.equal(filePath(spelling, workspace, home), pi.resolveToCwd(spelling, workspace), JSON.stringify(spelling));
		}
	});

	it("rejects the file URLs pi rejects", () => {
		for (const spelling of ["file://remote-host/x", "file:///a%2Fb"]) {
			assert.throws(() => pi.resolveToCwd(spelling, workspace), Error, spelling);
			assert.throws(() => filePath(spelling, workspace, home), Error, spelling);
		}
	});

	it("picks the same existing variant as pi's read tool", () => {
		writeFileSync(path.join(workspace, "Capture d’écran.png"), "x");
		writeFileSync(path.join(workspace, "shot 10.30 AM.png"), "x");
		for (const spelling of ["Capture d'écran.png", "shot 10.30 AM.png", "missing 'file'.txt", "a.txt"]) {
			assert.equal(readPath(spelling, workspace, home), pi.resolveReadPath(spelling, workspace), JSON.stringify(spelling));
		}
		assert.equal(readPath("Capture d'écran.png", workspace, home), path.join(workspace, "Capture d’écran.png"));
	});
});
