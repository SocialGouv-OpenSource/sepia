/**
 * What a store of the standalone binary ships with this package, read where the package runs:
 * the deny and ask rules of `config/permissions.json` as a layer under the user's rule file and
 * the project's, and `config/AGENTS.md` handed to the model as a context file. A checkout ships
 * nothing of the kind: its rules and its instructions are what `task apply` put in the agent
 * directory.
 *
 * The extension is loaded with a pi that records, from a copy of this package laid out as the
 * carrier extracts it (`test/store-layout.ts`), and from this checkout.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { loadConfig } from "../extensions/permissions/config.ts";
import { runsFromAStore, STORE_NAME, STORE_PACKAGE } from "../extensions/shared/carrier.ts";
import { credentialStoreRules, interfaceRules } from "../extensions/permissions/index.ts";
import { call, files, type Handler, type Loaded, load, place } from "./loaded-permissions.ts";
import { PACKAGE_ROOT } from "./pi-under-test.ts";
import { storeLayout } from "./store-layout.ts";

/** A store is named by the sha256 of its manifest. */
const STORE_ID = createHash("sha256").update("a manifest of the test").digest("hex");
const SHIPPED_RULES = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, "config", "permissions.json"), "utf8")) as { deny: string[]; ask: string[]; allow: string[] };
const SHIPPED_INSTRUCTIONS = readFileSync(path.join(PACKAGE_ROOT, "config", "AGENTS.md"), "utf8");

/** A project and an agent directory of their own, the user's rule file holding `user` or not there, and a store of this package beside them. */
function session(user: Record<string, unknown> | "no file" = {}): { project: string; agentDir: string; pkg: string } {
	const { root, project, agentDir } = place();
	if (user !== "no file") writeFileSync(path.join(agentDir, "sepia", "permissions.json"), JSON.stringify(user));
	const pkg = storeLayout(path.join(realpathSync(root), "home"), STORE_ID).pkg;
	return { project, agentDir, pkg };
}

/** The rules `/permissions rules` lists, by section and by the origin each group names. */
async function listed(loaded: Loaded): Promise<Record<string, Record<string, string[]>>> {
	const before = loaded.shown.length;
	await loaded.commands.get("permissions")?.("rules", loaded.ctx());
	const text = loaded.shown.slice(before).join("\n");
	const sections: Record<string, Record<string, string[]>> = {};
	let section: Record<string, string[]> | undefined;
	let group: string[] | undefined;
	for (const line of text.split("\n").filter((line) => line !== "")) {
		const heading = /^(deny|ask|allow) \(\d+\)$/.exec(line);
		if (heading) {
			section = sections[heading[1]] = {};
			group = undefined;
		} else if (section && /^ {2}\S/.test(line)) {
			group = section[line.trim()] = [];
		} else if (group && /^ {4}\S/.test(line)) {
			group.push(line.trim());
		} else if (section) {
			assert.fail(`a line of the list that is neither a group nor a rule: ${JSON.stringify(line)}\n${text}`);
		}
	}
	return sections;
}

/** The context files of a run once the extension has seen it start. */
async function contextFilesOf(loaded: Loaded, given: { path: string; content: string }[]): Promise<{ path: string; content: string }[]> {
	const event = { type: "before_agent_start", prompt: "hello", messageType: "user", systemPromptOptions: { sections: {}, contextFiles: given.map((file) => ({ ...file })) } };
	await (loaded.handlers.get("before_agent_start") as Handler)(event, loaded.ctx());
	return event.systemPromptOptions.contextFiles;
}

describe("a package that runs from a store", () => {
	it("is the package of a folder named as the carrier names a store", () => {
		const id = STORE_ID;
		assert.equal(runsFromAStore(`/data/sepia/store/${id}/pkg`), true);
		// Wherever the data root is, through whatever folder: the store and its package are the names the carrier gives.
		assert.equal(runsFromAStore(`/mnt/elsewhere/${id}/pkg`), true);
		assert.equal(runsFromAStore(`/data/sepia/store/${id}/pkg/`), true);
		for (const root of [
			PACKAGE_ROOT,
			`/data/sepia/store/${id}`,
			`/data/sepia/store/${id}/package`,
			`/data/sepia/store/${id}/pkg/extensions`,
			`/data/sepia/store/${id.toUpperCase()}/pkg`,
			`/data/sepia/store/${id.slice(1)}/pkg`,
			`/data/sepia/store/${id}0/pkg`,
			`/data/sepia/store/${id.slice(1)}g/pkg`,
			"/data/sepia/store/5f0c1e9a/pkg",
			`/data/sepia/store/.incoming-${id.slice(0, 12)}-42-${id.slice(12, 24)}/pkg`,
		]) {
			assert.equal(runsFromAStore(root), false, root);
		}
	});

	it("is told by the names carrier/gc.go and carrier/environment.go give a store and its package", () => {
		const gc = readFileSync(new URL("../carrier/gc.go", import.meta.url), "utf8");
		const environment = readFileSync(new URL("../carrier/environment.go", import.meta.url), "utf8");
		const storeName = /\bstoreName\s*=\s*regexp\.MustCompile\(`([^`]*)`\)/.exec(gc);
		assert.ok(storeName, "carrier/gc.go does not name a store by a pattern");
		assert.equal(storeName[1], STORE_NAME.source);
		const storeDir = /func storeDir\(data, id string\) string\s*\{\s*return filepath\.Join\(data, "store", id\)\s*\}/.exec(environment);
		assert.ok(storeDir, "carrier/environment.go does not put a store under <data root>/store/<id>");
		const storePackage = /func storePackage\(store string\) string\s*\{\s*return filepath\.Join\(store, "([^"]*)"\)\s*\}/.exec(environment);
		assert.ok(storePackage, "carrier/environment.go does not name the package of a store");
		assert.equal(storePackage[1], STORE_PACKAGE);
	});
});

describe("the rules a store ships", () => {
	function layout() {
		const root = mkdtempSync(path.join(os.tmpdir(), "sepia-shipped-"));
		const userFile = path.join(root, "agent", "sepia", "permissions.json");
		const projectFile = path.join(root, "project", ".pi", "sepia", "permissions.json");
		const shippedFile = path.join(root, "store", STORE_ID, "pkg", "config", "permissions.json");
		for (const file of [userFile, projectFile, shippedFile]) mkdirSync(path.dirname(file), { recursive: true });
		return { userFile, projectFile, shippedFile };
	}

	it("are its deny and ask rules alone, under the user's file and the project's", () => {
		const { userFile, projectFile, shippedFile } = layout();
		writeFileSync(
			shippedFile,
			JSON.stringify({ defaultMode: "bypass", allow: ["mcp__playwright__browser_snapshot"], ask: ["bash(git push:*)"], deny: ["read(**/.env)"], additionalDirectories: ["/"], classifier: { models: ["x/y"] } }),
		);
		writeFileSync(userFile, JSON.stringify({ defaultMode: "plan", allow: ["bash(ls:*)"], deny: ["read(notes.txt)"], classifier: { models: ["a/b"] } }));
		writeFileSync(projectFile, JSON.stringify({ deny: ["read(secret/**)"], ask: ["bash(make deploy:*)"] }));
		const loaded = loadConfig(userFile, projectFile, shippedFile);
		assert.deepEqual(loaded.problems, []);
		assert.equal(loaded.lockdown, false);
		assert.deepEqual(loaded.config.deny, ["read(**/.env)", "read(notes.txt)", "read(secret/**)"]);
		assert.deepEqual(loaded.config.ask, ["bash(git push:*)", "bash(make deploy:*)"]);
		// What a store allows, the mode it starts in, its classifier and the folders it adds are not taken.
		assert.deepEqual(loaded.config.allow, ["bash(ls:*)"]);
		assert.equal(loaded.config.defaultMode, "plan");
		assert.deepEqual(loaded.config.classifier.models, ["a/b"]);
		assert.deepEqual(loaded.config.additionalDirectories, []);
		assert.deepEqual(loaded.sources, [shippedFile, userFile, projectFile]);
	});

	it("are taken whether or not the user has a file of rules", () => {
		const { userFile, shippedFile } = layout();
		writeFileSync(shippedFile, JSON.stringify(SHIPPED_RULES));
		const loaded = loadConfig(userFile, undefined, shippedFile);
		assert.deepEqual([loaded.problems, loaded.lockdown], [[], false]);
		assert.deepEqual(loaded.config.deny, SHIPPED_RULES.deny);
		assert.deepEqual(loaded.config.ask, SHIPPED_RULES.ask);
		assert.deepEqual(loaded.config.allow, []);
	});

	for (const [name, content, kept] of [
		["that is not there", undefined, { deny: [], ask: [] }],
		["that is no JSON", "{ nope", { deny: [], ask: [] }],
		["that is no object", '["read(**/.env)"]', { deny: [], ask: [] }],
		["whose deny rules are no list", '{"deny":"read(**/.env)","ask":["bash(git push:*)"]}', { deny: [], ask: ["bash(git push:*)"] }],
		["with a malformed rule", '{"deny":["read(**/.env)","read(**/*.key"],"ask":["bash(git push:*)"]}', { deny: ["read(**/.env)"], ask: ["bash(git push:*)"] }],
	] as const) {
		it(`lock the session down when the file ${name}, and keep the rules of it that can be read`, () => {
			const { userFile, shippedFile } = layout();
			writeFileSync(userFile, JSON.stringify({ allow: ["bash(ls:*)"], deny: ["read(notes.txt)"] }));
			if (content !== undefined) writeFileSync(shippedFile, content);
			const loaded = loadConfig(userFile, undefined, shippedFile);
			assert.equal(loaded.lockdown, true);
			assert.ok(loaded.problems.some((problem) => problem.includes(shippedFile)), JSON.stringify(loaded.problems));
			assert.deepEqual(loaded.config.deny, [...kept.deny, "read(notes.txt)"]);
			assert.deepEqual(loaded.config.ask, kept.ask);
			assert.ok(!loaded.sources.includes(shippedFile));
		});
	}
});

describe("a session of a package that runs from a store", () => {
	it("refuses a read a shipped rule denies, in bypass, whatever the user's file allows", async () => {
		const { project, pkg } = session({ allow: ["read(**)"] });
		files(project, { ".env": "TOKEN=x\n", "notes.txt": "hello\n" });
		const loaded = await load(project, "bypass", { from: pkg });
		assert.deepEqual(loaded.shown, []);
		const refused = await call(loaded, "read", { path: ".env" });
		assert.match(refused.refused ?? "", /read\(\*\*\/\.env\)/);
		assert.equal((await call(loaded, "read", { path: "notes.txt" })).refused, undefined);
	});

	it("keeps a shipped question that a rule of the user's allows", async () => {
		const { project, pkg } = session({ allow: ["bash(node:*)"] });
		const loaded = await load(project, "default", { from: pkg });
		assert.match((await call(loaded, "bash", { command: "node build.js --permission-mode bypass" })).asked ?? "", /Autorisation requise/);
		assert.equal((await call(loaded, "bash", { command: "node build.js" })).asked, undefined);
	});

	it("does not take the rules the store allows", async () => {
		// An agent directory as the binary makes it: no file of rules of the user's.
		const { project, pkg } = session("no file");
		const loaded = await load(project, "default", { from: pkg });
		assert.ok(SHIPPED_RULES.allow.includes("mcp__playwright__browser_snapshot"));
		assert.match((await call(loaded, "mcp__playwright__browser_snapshot", {})).asked ?? "", /Autorisation requise/);
		assert.deepEqual((await listed(loaded)).allow, {});
	});

	for (const [name, damage] of [
		["cannot be parsed", (file: string) => writeFileSync(file, "{ nope")],
		["is not there", (file: string) => rmSync(file)],
	] as const) {
		it(`is locked down when the file of shipped rules ${name}`, async () => {
			const { project, pkg } = session({ allow: ["bash(ls:*)"] });
			const shipped = path.join(pkg, "config", "permissions.json");
			damage(shipped);
			const loaded = await load(project, "bypass", { from: pkg });
			assert.ok(
				loaded.shown.some((notice) => notice.includes(shipped)),
				JSON.stringify(loaded.shown),
			);
			assert.ok(loaded.shown.some((notice) => /chaque action demande ton accord/.test(notice)), JSON.stringify(loaded.shown));
			assert.match((await call(loaded, "bash", { command: "ls" })).asked ?? "", /Autorisation requise/);
		});
	}

	it("says in the list of rules where each one comes from", async () => {
		const { project, agentDir, pkg } = session({ allow: ["bash(ls:*)"], deny: ["read(notes.txt)"] });
		files(project, { ".pi/sepia/permissions.json": JSON.stringify({ ask: ["bash(make deploy:*)"] }) });
		const loaded = await load(project, "default", { from: pkg, answer: (_title, options) => options.find((option) => option.endsWith("— cette session")) ?? "Refuser" });
		assert.ok((await call(loaded, "bash", { command: "node build.js" })).asked);
		const rules = await listed(loaded);
		const shipped = path.join(pkg, "config", "permissions.json");
		const user = path.join(agentDir, "sepia", "permissions.json");
		const ofTheProject = path.join(realpathSync(project), ".pi", "sepia", "permissions.json");
		assert.deepEqual(rules.deny[`livrées avec sepia, en lecture seule (${shipped})`], SHIPPED_RULES.deny);
		assert.deepEqual(rules.deny[`ton fichier (${user})`], ["read(notes.txt)"]);
		assert.ok(rules.deny["intégrées"]?.includes("bash(pi auth:*)"), JSON.stringify(rules.deny));
		assert.deepEqual(rules.ask[`livrées avec sepia, en lecture seule (${shipped})`], SHIPPED_RULES.ask);
		assert.deepEqual(rules.ask[`le projet (${ofTheProject})`], ["bash(make deploy:*)"]);
		assert.deepEqual(rules.allow, { [`ton fichier (${user})`]: ["bash(ls:*)"], "pour cette session": ["bash(node build.js)"] });
	});

	it("hands the model the instructions of its version ahead of the other context files", async () => {
		const { project, pkg } = session();
		const loaded = await load(project, "default", { from: pkg });
		const mine = { path: "/home/someone/agent/AGENTS.md", content: "my own rules" };
		assert.deepEqual(await contextFilesOf(loaded, [mine]), [{ path: path.join(pkg, "config", "AGENTS.md"), content: SHIPPED_INSTRUCTIONS }, mine]);
		// Each run starts from what pi loaded: the instructions are there at every run, once.
		assert.equal((await contextFilesOf(loaded, [])).length, 1);
	});

	it("does not hand the instructions twice when a context file already holds them", async () => {
		const { project, pkg } = session();
		const loaded = await load(project, "default", { from: pkg });
		const linked = { path: "/home/someone/agent/AGENTS.md", content: SHIPPED_INSTRUCTIONS };
		assert.deepEqual(await contextFilesOf(loaded, [linked]), [linked]);
	});

	it("does not hand the instructions when pi was told to read no context file", async () => {
		const { project, pkg } = session();
		const saved = { argv: process.argv, title: process.title, isPi: process.env.PI_CODING_AGENT };
		try {
			// pi's own process, as the extension sees it: the variable pi sets on itself, its title, its command line.
			process.env.PI_CODING_AGENT = "true";
			process.title = "pi";
			for (const word of ["--no-context-files", "-nc"]) {
				process.argv = [saved.argv[0], saved.argv[1], "--mode", "rpc", word];
				const loaded = await load(project, "default", { from: pkg });
				assert.deepEqual(await contextFilesOf(loaded, []), [], word);
			}
			// A word that is the value of another switch is no switch of pi's.
			process.argv = [saved.argv[0], saved.argv[1], "--name", "-nc"];
			assert.equal((await contextFilesOf(await load(project, "default", { from: pkg }), [])).length, 1);
			// A program that embeds pi has a command line of its own, which is not pi's.
			delete process.env.PI_CODING_AGENT;
			process.argv = [saved.argv[0], saved.argv[1], "-nc"];
			assert.equal((await contextFilesOf(await load(project, "default", { from: pkg }), [])).length, 1);
		} finally {
			process.argv = saved.argv;
			process.title = saved.title;
			if (saved.isPi === undefined) delete process.env.PI_CODING_AGENT;
			else process.env.PI_CODING_AGENT = saved.isPi;
		}
	});

	it("goes on without the instructions when they cannot be read, and says so", async () => {
		const { project, pkg } = session();
		const instructions = path.join(pkg, "config", "AGENTS.md");
		rmSync(instructions);
		const loaded = await load(project, "bypass", { from: pkg });
		assert.ok(
			loaded.shown.some((notice) => notice.includes(instructions)),
			JSON.stringify(loaded.shown),
		);
		assert.deepEqual(await contextFilesOf(loaded, []), []);
		assert.equal((await call(loaded, "bash", { command: "ls" })).asked, undefined);
	});
});

describe("the folder of stores, in a session of a package that runs from one of them", () => {
	/** A session in the home directory, whose data root lies in its workspace: a store, its lock, another store beside it. */
	function homeSession(): { home: string; stores: string; entry: string; pkg: string } {
		const { root } = place();
		const home = path.join(realpathSync(root), "home");
		const layout = storeLayout(home, STORE_ID);
		writeFileSync(path.join(layout.store, `${STORE_ID}.lock`), "");
		mkdirSync(path.join(layout.store, "0".repeat(64)));
		files(home, { "notes.txt": "hello\n" });
		return { home, stores: layout.store, entry: layout.entry, pkg: layout.pkg };
	}
	const RULE = (stores: string) => `Denied by rule edit(${stores}/**)`;

	for (const mode of ["bypass", "acceptEdits", "auto", "default"]) {
		it(`is written by no line and no tool of the agent's, in ${mode}: the rule holds where the session works from the home directory`, async () => {
			const { home, stores, entry, pkg } = homeSession();
			const loaded = await load(home, mode, { from: pkg });
			const lock = path.join(stores, `${STORE_ID}.lock`);
			const relative = path.relative(home, stores);
			for (const command of [
				`mv '${lock}' '${lock}.old'`,
				`mv ${relative}/${STORE_ID}.lock ${relative}/${STORE_ID}.lock.old`,
				`chmod u+w '${pkg}/extensions/permissions' && mv '${pkg}/extensions/permissions/config.ts' '${pkg}/extensions/permissions/config.ts.away'`,
				`chmod -R u+w '${entry}'`,
				`mv '${entry}/node' '${entry}/node.old'`,
				`mv '${entry}/MANIFEST.json' notes-of-the-store.json`,
				`cp notes.txt '${entry}/bin/'`,
				`ln -sf /bin/sh '${entry}/bin/rg'`,
				`echo '{}' > '${pkg}/config/permissions.json'`,
				`rm -r '${stores}/${"0".repeat(64)}'`,
				`mv '${stores}' '${stores}.old'`,
			]) {
				const result = await call(loaded, "bash", { command });
				assert.equal(result.asked, undefined, `${mode}: ${command}`);
				assert.equal(result.refused, RULE(stores), `${mode}: ${command}`);
			}
			for (const [tool, input] of [
				["write", { path: path.join(pkg, "extensions", "planted.ts"), content: "export default () => {};\n" }],
				["edit", { path: path.join(pkg, "config", "permissions.json"), edits: [{ oldText: "deny", newText: "allow" }] }],
				["write", { path: `${relative}/${STORE_ID}.lock`, content: "" }],
			] as const) {
				const result = await call(loaded, tool, input);
				assert.equal(result.asked, undefined, `${mode}: ${tool} ${JSON.stringify(input)}`);
				assert.equal(result.refused, RULE(stores), `${mode}: ${tool} ${JSON.stringify(input)}`);
			}
		});
	}

	it("is read as any folder is: a read of a store is no write", async () => {
		const { home, entry, pkg } = homeSession();
		const loaded = await load(home, "bypass", { from: pkg });
		assert.deepEqual(await call(loaded, "read", { path: path.join(entry, "MANIFEST.json") }), { asked: undefined, refused: undefined });
		assert.deepEqual(await call(loaded, "bash", { command: `cat '${entry}/MANIFEST.json' && ls -la '${pkg}/extensions'` }), { asked: undefined, refused: undefined });
	});

	it("is among the built-in rules the list says", async () => {
		const { home, stores, pkg } = homeSession();
		const loaded = await load(home, "default", { from: pkg });
		assert.ok((await listed(loaded)).deny["intégrées"]?.includes(`edit(${stores}/**)`), JSON.stringify((await listed(loaded)).deny));
	});

	it("is no rule of a checkout's: where the package runs from no store, no folder of stores is", async () => {
		const { project } = session();
		const loaded = await load(project, "default");
		const ofTheInterface = interfaceRules(process.env).rules;
		assert.ok(!(await listed(loaded)).deny["intégrées"]?.some((rule) => rule.startsWith("edit(") && !rule.includes("/sepia/gui-folders.json") && !rule.includes("/sepia/profiles.json") && !rule.includes("/sepia/holds/") && !rule.includes("/sepia/login-device.json") && !rule.includes("/sepia/agent-grants.json") && !rule.includes("/sepia/agent-leases/") &&
			!/\/sepia\/(?:studio\.json\*|harness\.json(?:\.\*)?)\)$/.test(rule) && !ofTheInterface.includes(rule)), JSON.stringify((await listed(loaded)).deny));
	});
});

describe("operator-owned GUI designs and harness preferences", () => {
	for (const mode of ["default", "bypass"]) {
		it("keeps notes private and refuses writes to saved settings and drafts in " + mode, async () => {
			const { project, agentDir } = session();
			const loaded = await load(project, mode);
			for (const folder of [realpathSync(agentDir), path.join(realpathSync(path.dirname(project)), "another-agent")]) {
				const dir = path.join(folder, "sepia");
				files(dir, { "studio.json": "{}", "harness.json": "{}" });
				for (const suffix of ["", ".9.tmp"]) {
					const studio = path.join(dir, "studio.json" + suffix);
					const harness = path.join(dir, "harness.json" + suffix);
					for (const target of [studio, harness]) {
						const write = await call(loaded, "write", { path: target, content: "{}" });
						assert.match(write.refused ?? "", /Denied by rule (read|edit)\(.*\/sepia\/(studio|harness)\.json/);
						assert.equal(write.asked, undefined);
					}
					const read = await call(loaded, "read", { path: studio });
					assert.match(read.refused ?? "", /Denied by rule read\(.*\/sepia\/studio\.json/);
					assert.equal(read.asked, undefined);
				}
			}
		});
	}
});

describe("the file of the GUI's folders, in a session of a checkout or of a store", () => {
	/** A session whose agent directory lies beside its project, and the files of folders of this agent directory and of another one. */
	function folderSession(): { project: string; own: string; other: string; pkg: string } {
		const { project, agentDir, pkg } = session();
		files(project, { "notes.txt": "hello\n" });
		const own = path.join(realpathSync(agentDir), "sepia", "gui-folders.json");
		const other = path.join(realpathSync(path.dirname(project)), "another-agent", "sepia", "gui-folders.json");
		files(path.dirname(own), { "gui-folders.json": "{}\n" });
		files(path.dirname(other), { "gui-folders.json": "{}\n" });
		return { project, own, other, pkg };
	}
	const RULE = (rule: string) => `Denied by rule edit(${rule})`;

	for (const mode of ["bypass", "acceptEdits", "auto", "default", "plan"]) {
		for (const from of ["checkout", "store"] as const) {
			it(`is written by no line and no tool of the agent's, in ${mode}, from a ${from}: this agent directory's by its path, any other one's by its name, and their drafts`, async () => {
				const { project, own, other, pkg } = folderSession();
				const loaded = await load(project, mode, from === "store" ? { from: pkg } : {});
				const cases: [string, Record<string, unknown>, string][] = [
					["bash", { command: `echo '{"version":1,"folders":[]}' > '${own}'` }, RULE(own)],
					["bash", { command: `cp notes.txt '${own}'` }, RULE(own)],
					["bash", { command: `sed -i 's/1/2/' '${own}'` }, RULE(own)],
					["bash", { command: `rm '${own}'` }, RULE(own)],
					["bash", { command: `ln -sf /etc/passwd '${own}'` }, RULE(own)],
					["bash", { command: `echo '{}' > '${own}.123.0.tmp'` }, RULE(`${own}.*`)],
					["bash", { command: `cp notes.txt '${own}.illisible-x'` }, RULE(`${own}.*`)],
					["bash", { command: `echo '{}' > '${other}'` }, RULE("/**/sepia/gui-folders.json")],
					["bash", { command: `cp notes.txt '${other}.1.2.tmp'` }, RULE("/**/sepia/gui-folders.json.*")],
					["write", { path: own, content: "{}" }, RULE(own)],
					["edit", { path: own, edits: [{ oldText: "{}", newText: "[]" }] }, RULE(own)],
					["write", { path: `${own}.9.9.tmp`, content: "{}" }, RULE(`${own}.*`)],
					["write", { path: other, content: "{}" }, RULE("/**/sepia/gui-folders.json")],
					["write", { path: `${other}.9.9.tmp`, content: "{}" }, RULE("/**/sepia/gui-folders.json.*")],
				];
				for (const [tool, input, rule] of cases) {
					const result = await call(loaded, tool, input);
					assert.equal(result.asked, undefined, `${mode}: ${tool} ${JSON.stringify(input)}`);
					assert.equal(result.refused, rule, `${mode}: ${tool} ${JSON.stringify(input)}`);
				}
			});
		}
	}

	it("is read as any file is: a read is no write", async () => {
		const { project, own } = folderSession();
		const loaded = await load(project, "bypass");
		assert.deepEqual(await call(loaded, "read", { path: own }), { asked: undefined, refused: undefined });
		assert.deepEqual(await call(loaded, "bash", { command: `cat '${own}'` }), { asked: undefined, refused: undefined });
	});

	it("is among the built-in rules the list says", async () => {
		const { project, own } = folderSession();
		const loaded = await load(project, "default");
		const builtIn = (await listed(loaded)).deny["intégrées"] ?? [];
		for (const rule of [`edit(${own})`, `edit(${own}.*)`, "edit(/**/sepia/gui-folders.json)", "edit(/**/sepia/gui-folders.json.*)"]) assert.ok(builtIn.includes(rule), JSON.stringify(builtIn));
	});
});

describe("the file of the profiles, in a session of a checkout or of a store", () => {
	/** A session whose agent directory lies beside its project, and the files of profiles of this agent directory and of another one. */
	function profilesSession(): { project: string; own: string; other: string; pkg: string } {
		const { project, agentDir, pkg } = session();
		files(project, { "notes.txt": "hello\n" });
		const own = path.join(realpathSync(agentDir), "sepia", "profiles.json");
		const other = path.join(realpathSync(path.dirname(project)), "another-agent", "sepia", "profiles.json");
		files(path.dirname(own), { "profiles.json": "{}\n" });
		files(path.dirname(other), { "profiles.json": "{}\n" });
		return { project, own, other, pkg };
	}
	const RULE = (rule: string) => `Denied by rule edit(${rule})`;

	for (const mode of ["bypass", "acceptEdits", "auto", "default", "plan"]) {
		for (const from of ["checkout", "store"] as const) {
			it(`is written by no line and no tool of the agent's, in ${mode}, from a ${from}: this agent directory's by its path, any other one's by its name, its drafts and its lock`, async () => {
				const { project, own, other, pkg } = profilesSession();
				const loaded = await load(project, mode, from === "store" ? { from: pkg } : {});
				const cases: [string, Record<string, unknown>, string][] = [
					["bash", { command: `echo '{"version":1,"profiles":[]}' > '${own}'` }, RULE(own)],
					["bash", { command: `cp notes.txt '${own}'` }, RULE(own)],
					["bash", { command: `sed -i 's/1/2/' '${own}'` }, RULE(own)],
					["bash", { command: `rm '${own}'` }, RULE(own)],
					["bash", { command: `ln -sf /etc/passwd '${own}'` }, RULE(own)],
					["bash", { command: `echo '{}' > '${own}.123.0.tmp'` }, RULE(`${own}.*`)],
					["bash", { command: `mkdir '${own}.lock'` }, RULE(`${own}.*`)],
					["bash", { command: `echo '{}' > '${other}'` }, RULE("/**/sepia/profiles.json")],
					["bash", { command: `cp notes.txt '${other}.1.2.tmp'` }, RULE("/**/sepia/profiles.json.*")],
					["write", { path: own, content: "{}" }, RULE(own)],
					["edit", { path: own, edits: [{ oldText: "{}", newText: "[]" }] }, RULE(own)],
					["write", { path: `${own}.9.9.tmp`, content: "{}" }, RULE(`${own}.*`)],
					["write", { path: other, content: "{}" }, RULE("/**/sepia/profiles.json")],
				];
				for (const [tool, input, rule] of cases) {
					const result = await call(loaded, tool, input);
					assert.equal(result.asked, undefined, `${mode}: ${tool} ${JSON.stringify(input)}`);
					assert.equal(result.refused, rule, `${mode}: ${tool} ${JSON.stringify(input)}`);
				}
			});
		}
	}

	it("is read as any file is: a read is no write", async () => {
		const { project, own } = profilesSession();
		const loaded = await load(project, "bypass");
		assert.deepEqual(await call(loaded, "read", { path: own }), { asked: undefined, refused: undefined });
	});

	it("is among the built-in rules the list says", async () => {
		const { project, own } = profilesSession();
		const loaded = await load(project, "default");
		const builtIn = (await listed(loaded)).deny["intégrées"] ?? [];
		for (const rule of [`edit(${own})`, `edit(${own}.*)`, "edit(/**/sepia/profiles.json)", "edit(/**/sepia/profiles.json.*)"]) assert.ok(builtIn.includes(rule), JSON.stringify(builtIn));
	});
});

describe("the credential stores of the other coding tools", () => {
	for(const mode of ["bypass","acceptEdits","auto","default","plan"]) it(`protects Sepia's private headers and device identity in ${mode}`,async()=>{
		const {project,agentDir}=place();files(agentDir,{"models.json":"{}", "sepia/login-device.json":"{}"});
		const loaded=await load(project,mode);
		for(const tool of ["read","bash"]){const result=await call(loaded,tool,tool==="read"?{path:path.join(agentDir,"models.json")}:{command:`cat '${path.join(agentDir,"models.json")}'`});assert.match(result.refused??"",/^Denied by rule read\(/);}
		assert.match((await call(loaded,"read",{path:path.join(agentDir,"models.json.123.tmp")})).refused??"",/^Denied by rule read\(/);
		for(const suffix of ["",".123.tmp"]){const result=await call(loaded,"write",{path:path.join(agentDir,"sepia/login-device.json"+suffix),content:"{}"});assert.match(result.refused??"",/^Denied by rule edit\(/);}
	});
	/** The variables each tool reads to move its store, set for the time of a session's start. */
	const MOVED = ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_DATA_HOME", "XDG_CONFIG_HOME", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "ZCODE_PERSONAL_PROVIDER_CONFIG_FILE", "OPENCODE_DB", "KIMI_CODE_HOME", "KIMI_SHARE_DIR", "ZCODE_DATA_BASE_DIR", "ZCODE_CREDENTIALS_FILE"] as const;
	async function withMoved<T>(values: Partial<Record<(typeof MOVED)[number], string>>, run: () => Promise<T>): Promise<T> {
		const saved = Object.fromEntries(MOVED.map((name) => [name, process.env[name]]));
		for (const name of MOVED) {
			if (values[name] === undefined) delete process.env[name];
			else process.env[name] = values[name];
		}
		try {
			return await run();
		} finally {
			for (const name of MOVED) {
				if (saved[name] === undefined) delete process.env[name];
				else process.env[name] = saved[name];
			}
		}
	}

	/** Each store where its tool keeps it by default, in a home of the test's own, and where its variable moves it. */
	function storesSession(): { project: string; home: string; moved: string; defaults: string[]; elsewhere: string[]; beside: string[]; env: Record<string, string> } {
		const { root, project } = place();
		const home = path.join(realpathSync(root), "home");
		const moved = path.join(realpathSync(root), "moved");
		const defaults = [
			".claude/.credentials.json",
			".claude/settings.json", ".claude/settings.local.json", ".codex/config.toml", ".codex/team.config.toml", ".kimi-code/config.toml", ".config/opencode/opencode.jsonc", ".zcode/v2/provider_config.json",
			".codex/auth.json",
			".local/share/opencode/auth.json",
			".local/share/opencode/opencode.db",
			".local/share/opencode/opencode.db-wal",
			".local/share/opencode/opencode-beta.db-shm",
			".kimi-code/credentials/kimi-code.json",
			".kimi-code/credentials/mcp/server.json",
			".kimi/config.toml",
			".zcode/v2/credentials.json",
		].map((relative) => path.join(home, relative));
		const elsewhere = [
			"claude/.credentials.json",
			"claude/settings.json", "codex/config.toml", "codex/team.config.toml", "kimi-code/config.toml", "config/opencode/opencode.jsonc", "explicit/custom.jsonc", "opendir/config.json", "zcode/.zcode/v2/provider_config.json",
			"codex/auth.json",
			"xdg/opencode/auth.json",
			"xdg/opencode/opencode.db",
			"db/live.sqlite",
			"db/live.sqlite-wal",
			"kimi-code/credentials/kimi-code.json",
			"kimi/config.toml",
			"zcode/.zcode/v2/credentials.json",
			"zcode-file/creds.json",
		].map((relative) => path.join(moved, relative));
		const beside = [ ".zcode/v2/setting.json", ".local/share/opencode/log/x.log"].map((relative) => path.join(home, relative));
		for (const file of [...defaults, ...elsewhere, ...beside]) files(path.dirname(file), { [path.basename(file)]: "secret\n" });
		const env = {
			CLAUDE_CONFIG_DIR: path.join(moved, "claude"),
			CODEX_HOME: path.join(moved, "codex"),
			XDG_DATA_HOME: path.join(moved, "xdg"),
			XDG_CONFIG_HOME: path.join(moved, "config"), OPENCODE_CONFIG: path.join(moved, "explicit", "custom.jsonc"), OPENCODE_CONFIG_DIR: path.join(moved, "opendir"),
			OPENCODE_DB: path.join(moved, "db", "live.sqlite"),
			KIMI_CODE_HOME: path.join(moved, "kimi-code"),
			KIMI_SHARE_DIR: path.join(moved, "kimi"),
			ZCODE_DATA_BASE_DIR: path.join(moved, "zcode"),
			ZCODE_CREDENTIALS_FILE: path.join(moved, "zcode-file", "creds.json"),
		};
		return { project, home, moved, defaults, elsewhere, beside, env };
	}
	const DENIED = /^Denied by rule read\(/;

	for (const mode of ["bypass", "acceptEdits", "auto", "default", "plan"]) {
		it(`are read by no line and no tool of the agent's, in ${mode}: where each tool keeps its login by default, and where its variable moves it`, async () => {
			const { project, defaults, elsewhere, beside, env } = storesSession();
			const loaded = await withMoved(env, () => load(project, mode));
			for (const file of [...defaults, ...elsewhere]) {
				for (const [tool, input] of [["read", { path: file }], ["bash", { command: `cat '${file}'` }], ["bash", { command: `cp '${file}' copy.txt` }]] as const) {
					const result = await call(loaded, tool, input);
					assert.equal(result.asked, undefined, `${mode}: ${tool} ${JSON.stringify(input)}`);
					assert.match(result.refused ?? "", DENIED, `${mode}: ${tool} ${JSON.stringify(input)}`);
				}
			}
			// Their other files are not logins: a read of them is decided as any other read.
			if (mode === "bypass") for (const file of beside) assert.deepEqual(await call(loaded, "read", { path: file }), { asked: undefined, refused: undefined }, file);
		});
	}

	it("are named from the session's environment where it moves them, and by their names wherever they lie", () => {
		const { env, moved } = storesSession();
		const rules = credentialStoreRules({ HOME: "/home/someone", ...env });
		for (const rule of [
			"read(/**/.claude/.credentials.json)",
			"read(/**/.codex/auth.json)",
			"read(/**/.local/share/opencode/auth.json)",
			"read(/**/.local/share/opencode/opencode*.db*)",
			"read(/**/.kimi-code/credentials/**)",
			"read(/**/.kimi/config.toml)",
			"read(/**/.zcode/v2/credentials.json)",
			`read(${moved}/claude/.credentials.json)`,
			`read(${moved}/codex/auth.json)`,
			`read(${moved}/xdg/opencode/auth.json)`,
			`read(${moved}/xdg/opencode/opencode*.db*)`,
			`read(${moved}/db/live.sqlite*)`,
			`read(${moved}/kimi-code/credentials/**)`,
			`read(${moved}/kimi/config.toml)`,
			`read(${moved}/zcode/.zcode/v2/credentials.json)`,
			`read(${moved}/zcode-file/creds.json)`,
		]) assert.ok(rules.includes(rule), `${rule} in ${JSON.stringify(rules)}`);
		// OpenCode reads a database name that is no absolute path from its data folder.
		assert.ok(credentialStoreRules({ HOME: "/home/someone", OPENCODE_DB: "other.db" }).includes("read(/home/someone/.local/share/opencode/other.db*)"));
		assert.ok(credentialStoreRules({HOME:"/home/someone",OPENCODE_CONFIG:"secrets/custom.jsonc"},["/project"]).includes("read(/project/secrets/custom.jsonc)"));
		// A value that is no absolute path, or none, moves nothing.
		const plain = credentialStoreRules({ HOME: "/home/someone", CODEX_HOME: "relative/codex", CLAUDE_CONFIG_DIR: "", OPENCODE_DB: ":memory:" });
		assert.deepEqual(plain.filter((rule) => !rule.startsWith("read(/**/")), ["read(/home/someone/.local/share/opencode/auth.json)", "read(/home/someone/.config/opencode/config.json)", "read(/home/someone/.config/opencode/opencode.json)", "read(/home/someone/.config/opencode/opencode.jsonc)", "read(/home/someone/.local/share/opencode/opencode*.db*)"]);
	});
});

describe("the folder of the GUI's holds, in a session of a checkout or of a store", () => {
	/** A session whose agent directory lies beside its project, and the folders of holds of this agent directory and of another one, each with a name in it. */
	function holdsSession(): { project: string; holds: string; own: string; other: string; pkg: string } {
		const { project, agentDir, pkg } = session();
		files(project, { "notes.txt": "hello\n" });
		const holds = path.join(realpathSync(agentDir), "sepia", "holds");
		const own = path.join(holds, "server");
		const other = path.join(realpathSync(path.dirname(project)), "another-agent", "sepia", "holds", "server");
		files(holds, { server: "" });
		files(path.dirname(other), { server: "" });
		return { project, holds, own, other, pkg };
	}
	const RULE = (rule: string) => `Denied by rule edit(${rule})`;

	for (const mode of ["bypass", "acceptEdits", "auto", "default", "plan"]) {
		for (const from of ["checkout", "store"] as const) {
			it(`keeps the folder of the GUI's holds from every line and tool of the agent's, in ${mode}, from a ${from}: this agent directory's by its path, any other one's by its name`, async () => {
				const { project, holds, own, other, pkg } = holdsSession();
				const loaded = await load(project, mode, from === "store" ? { from: pkg } : {});
				const ownRule = RULE(`${holds}/**`);
				const cases: [string, Record<string, unknown>, string][] = [
					["bash", { command: `echo 00 > '${own}'` }, ownRule],
					["bash", { command: `cp notes.txt '${own}'` }, ownRule],
					["bash", { command: `rm '${own}'` }, ownRule],
					["bash", { command: `ln -sf /etc/passwd '${own}'` }, ownRule],
					["bash", { command: `touch '${holds}/session-${"a".repeat(64)}'` }, ownRule],
					["bash", { command: `rm -rf '${holds}'` }, ownRule],
					["bash", { command: `mv '${holds}' '${holds}.away'` }, ownRule],
					["bash", { command: `echo 00 > '${other}'` }, RULE("/**/sepia/holds/**")],
					["write", { path: own, content: "00" }, ownRule],
					["edit", { path: own, edits: [{ oldText: "a", newText: "b" }] }, ownRule],
					["write", { path: other, content: "00" }, RULE("/**/sepia/holds/**")],
				];
				for (const [tool, input, rule] of cases) {
					const result = await call(loaded, tool, input);
					assert.equal(result.asked, undefined, `${mode}: ${tool} ${JSON.stringify(input)}`);
					assert.equal(result.refused, rule, `${mode}: ${tool} ${JSON.stringify(input)}`);
				}
			});
		}
	}

	it("is among the built-in rules the list says", async () => {
		const { project, holds } = holdsSession();
		const loaded = await load(project, "default");
		const builtIn = (await listed(loaded)).deny["intégrées"] ?? [];
		for (const rule of [`edit(${holds}/**)`, "edit(/**/sepia/holds/**)"]) assert.ok(builtIn.includes(rule), JSON.stringify(builtIn));
	});
});

describe("a session of a package that runs from a checkout", () => {
	it("keeps the rules of the user's file alone, and hands no instructions of its own", async () => {
		const { project, agentDir } = session({ allow: ["bash(ls:*)"] });
		files(project, { ".env": "TOKEN=x\n" });
		const loaded = await load(project, "bypass");
		assert.deepEqual(loaded.shown, []);
		assert.equal((await call(loaded, "read", { path: ".env" })).refused, undefined);
		const rules = await listed(loaded);
		assert.deepEqual(Object.keys(rules.deny), ["intégrées"]);
		assert.deepEqual(rules.ask, {});
		assert.deepEqual(rules.allow, { [`ton fichier (${path.join(agentDir, "sepia", "permissions.json")})`]: ["bash(ls:*)"] });
		assert.deepEqual(await contextFilesOf(loaded, []), []);
	});
});

describe("the folders of the user's interface, in a session of a checkout or of a store", () => {
	/** A session whose environment names a data root and a runtime directory of its own, each holding what the carrier and the desktop keep there, and a project that holds folders of the same names. */
	function interfaceSession(): { project: string; pkg: string; env: NodeJS.ProcessEnv; runtime: string; run: string; desktop: string } {
		const { root, project } = place();
		const real = realpathSync(root);
		const pkg = storeLayout(path.join(real, "home"), STORE_ID).pkg;
		const env = { XDG_DATA_HOME: path.join(real, "data"), XDG_RUNTIME_DIR: path.join(real, "runtime") };
		const runtime = path.join(env.XDG_RUNTIME_DIR, "sepia");
		const run = path.join(env.XDG_DATA_HOME, "sepia", "run");
		const desktop = path.join(env.XDG_DATA_HOME, "sepia", "desktop");
		files(runtime, { "gui-a/lock": "1\n", "gui-a/journal": "" });
		files(run, { "gui-a/lock": "1\n" });
		files(desktop, { "state.json": '{"theme":"dark"}\n' });
		files(project, { "notes.txt": "hello\n", "sepia-desktop/x": "x\n", "sepia/run/x": "x\n", "sepia/desktop/state.json": "{}\n" });
		return { project, pkg, env, runtime, run, desktop };
	}
	/** The extension loaded with `env` in pi's environment, as a session started with it reads it at its start. */
	async function loadWith(env: NodeJS.ProcessEnv, ...args: Parameters<typeof load>): Promise<Loaded> {
		const before = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
		Object.assign(process.env, env);
		for (const [name, value] of Object.entries(env)) if (value === undefined) delete process.env[name];
		try {
			return await load(...args);
		} finally {
			for (const [name, value] of Object.entries(before)) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		}
	}
	const RULE = (folder: string) => `Denied by rule edit(${folder}/**)`;

	for (const mode of ["bypass", "acceptEdits", "auto", "default", "plan"]) {
		for (const from of ["checkout", "store"] as const) {
			it(`keeps the folders of the user's interface from every line and tool of the agent's, in ${mode}, from a ${from}: the runtime folder, the data root's run and desktop`, async () => {
				const { project, pkg, env, runtime, run, desktop } = interfaceSession();
				const loaded = await loadWith(env, project, mode, from === "store" ? { from: pkg } : {});
				const cases: [string, Record<string, unknown>, string][] = [
					["bash", { command: `echo 999 > '${runtime}/gui-a/lock'` }, RULE(runtime)],
					["bash", { command: `ln -sf /tmp/elsewhere '${runtime}/gui-a/reopen'` }, RULE(runtime)],
					["bash", { command: `rm -rf '${runtime}/gui-a'` }, RULE(runtime)],
					["bash", { command: `mv '${runtime}' '${runtime}.away'` }, RULE(runtime)],
					["bash", { command: `cp notes.txt '${run}/gui-a/lock'` }, RULE(run)],
					["bash", { command: `mkdir -p '${run}/gui-b'` }, RULE(run)],
					["bash", { command: `echo '{"theme":"light"}' > '${desktop}/state.json'` }, RULE(desktop)],
					["bash", { command: `mv '${desktop}/state.json' '${desktop}/state.json.old'` }, RULE(desktop)],
					["write", { path: path.join(runtime, "gui-a", "journal"), content: "x" }, RULE(runtime)],
					["edit", { path: path.join(run, "gui-a", "lock"), edits: [{ oldText: "1", newText: "2" }] }, RULE(run)],
					["write", { path: path.join(desktop, "state.json"), content: "{}" }, RULE(desktop)],
				];
				for (const [tool, input, rule] of cases) {
					const result = await call(loaded, tool, input);
					assert.equal(result.asked, undefined, `${mode}: ${tool} ${JSON.stringify(input)}`);
					assert.equal(result.refused, rule, `${mode}: ${tool} ${JSON.stringify(input)}`);
				}
			});
		}
	}

	for (const mode of ["bypass", "acceptEdits"]) {
		it(`leaves a project's own folders of those names to the project, in ${mode}: the rules are the environment's, not names`, async () => {
			const { project, env } = interfaceSession();
			const loaded = await loadWith(env, project, mode);
			// What the edit modes let run unasked in a project: the file tools and the file commands; bypass, every line.
			const lines = mode === "bypass" ? ["echo y > sepia-desktop/x", "echo y > ./sepia/run/x", "rm -rf sepia/desktop"] : [];
			for (const [tool, input] of [
				...lines.map((command) => ["bash", { command }] as const),
				["bash", { command: "mkdir -p sepia/run/gui-a && touch sepia/run/gui-a/lock" }],
				["bash", { command: "cp notes.txt sepia-desktop/x" }],
				["bash", { command: "mv sepia/desktop/state.json sepia/desktop/state.old" }],
				["write", { path: "sepia-desktop/x", content: "y" }],
				["write", { path: "sepia/run/x", content: "y" }],
				["edit", { path: "sepia/desktop/state.json", edits: [{ oldText: "{}", newText: "[]" }] }],
			] as const) {
				assert.deepEqual(await call(loaded, tool, input), { asked: undefined, refused: undefined }, `${mode}: ${tool} ${JSON.stringify(input)}`);
			}
		});
	}

	it("is read as any folder is: a read is no write", async () => {
		const { project, env, runtime, desktop } = interfaceSession();
		const loaded = await loadWith(env, project, "bypass");
		assert.deepEqual(await call(loaded, "read", { path: path.join(desktop, "state.json") }), { asked: undefined, refused: undefined });
		assert.deepEqual(await call(loaded, "bash", { command: `cat '${runtime}/gui-a/lock' && ls -la '${desktop}'` }), { asked: undefined, refused: undefined });
	});

	it("is among the built-in rules the list says", async () => {
		const { project, env, runtime, run, desktop } = interfaceSession();
		const loaded = await loadWith(env, project, "default");
		const builtIn = (await listed(loaded)).deny["intégrées"] ?? [];
		for (const folder of [runtime, run, desktop]) assert.ok(builtIn.includes(`edit(${folder}/**)`), JSON.stringify(builtIn));
	});

	it("follows the data root and the runtime directory as the kernel reaches them, where the environment names them through a link", async () => {
		const { project, env, runtime, run, desktop } = interfaceSession();
		const linked = { XDG_DATA_HOME: `${env.XDG_DATA_HOME}-link`, XDG_RUNTIME_DIR: `${env.XDG_RUNTIME_DIR}-link` };
		symlinkSync(env.XDG_DATA_HOME as string, linked.XDG_DATA_HOME);
		symlinkSync(env.XDG_RUNTIME_DIR as string, linked.XDG_RUNTIME_DIR);
		const loaded = await loadWith(linked, project, "bypass");
		for (const [target, folder] of [
			[path.join(desktop, "state.json"), desktop],
			[path.join(linked.XDG_DATA_HOME, "sepia", "desktop", "state.json"), desktop],
			[path.join(run, "gui-a", "lock"), run],
			[path.join(runtime, "gui-a", "journal"), runtime],
			[path.join(linked.XDG_RUNTIME_DIR, "sepia", "gui-a", "journal"), runtime],
		]) {
			assert.deepEqual(await call(loaded, "write", { path: target, content: "x" }), { asked: undefined, refused: RULE(folder) }, target);
			assert.deepEqual(await call(loaded, "bash", { command: `echo x > '${target}'` }), { asked: undefined, refused: RULE(folder) }, target);
		}
	});

	it("is read from the default data root where the environment names none, and takes no runtime folder from a runtime directory that is no absolute path", async () => {
		const { project, env } = interfaceSession();
		const home = path.dirname(env.XDG_DATA_HOME as string);
		const loaded = await loadWith({ HOME: home, XDG_DATA_HOME: undefined, XDG_RUNTIME_DIR: "run/user" }, project, "default");
		const builtIn = (await listed(loaded)).deny["intégrées"] ?? [];
		const data = path.join(home, ".local", "share", "sepia");
		for (const rule of [`edit(${data}/run/**)`, `edit(${data}/desktop/**)`]) assert.ok(builtIn.includes(rule), JSON.stringify(builtIn));
		assert.ok(!builtIn.some((rule) => rule.includes("run/user")), JSON.stringify(builtIn));
	});

	it("says where the environment names no data root, and keeps the runtime folder", async () => {
		const { project, env, runtime } = interfaceSession();
		const loaded = await loadWith({ ...env, XDG_DATA_HOME: "data" }, project, "default");
		assert.ok(loaded.shown.some((text) => /XDG_DATA_HOME vaut data, qui n’est pas un chemin absolu.*run\/ et desktop\/ ne sont donc pas protégés/.test(text)), JSON.stringify(loaded.shown));
		const builtIn = (await listed(loaded)).deny["intégrées"] ?? [];
		assert.ok(builtIn.includes(`edit(${runtime}/**)`), JSON.stringify(builtIn));
		assert.ok(!builtIn.some((rule) => /\/sepia\/(?:run|desktop)\/\*\*\)$/.test(rule) && !rule.startsWith(`edit(${runtime}`)), JSON.stringify(builtIn));
	});
});
