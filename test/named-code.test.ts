/**
 * What pi's configuration names for something pi loads or starts, and what it only mentions.
 * A change to the first is asked about in every mode; the second is the project's own.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { FILES_WITH_COMMAND_VALUES, SERVER_KEYS_THAT_NAME_CODE, SERVER_KEYS_THAT_NAME_NONE, SETTINGS_THAT_NAME_CODE, SETTINGS_THAT_NAME_NONE } from "../extensions/permissions/configuration-keys.ts";
import { LAUNCHERS_OF_THIS_PACKAGE } from "../extensions/permissions/engine.ts";
import { readRegularBytes, withNoLeaseWait, withOneLeaseWait } from "../extensions/shared/regular-file.ts";
import { LEASES, leased } from "./fixtures/lease-holder.ts";
import { call, files, load, place } from "./loaded-permissions.ts";

// These probes compare the engine’s owned English explanations; FR/replay is tested separately.
process.env.SEPIA_LANGUAGE = "en";

const PI = new URL("../node_modules/@earendil-works/", import.meta.url);
const NAMED = /^Approval required — Changes what the agent's configuration names/;

describe("the keys of pi's configuration", () => {
	it("are each known to name something pi loads or starts, or not: every setting pi declares", async () => {
		const { SettingsSchema } = (await import(new URL("pi-coding-agent/dist/core/settings-schema.js", PI).href)) as { SettingsSchema: { properties: Record<string, unknown> } };
		const declared = Object.keys(SettingsSchema.properties);
		assert.ok(declared.length > 40, `pi declares ${declared.length} settings`);
		const sorted = [...SETTINGS_THAT_NAME_CODE, ...SETTINGS_THAT_NAME_NONE];
		assert.deepEqual(declared.filter((key) => !sorted.includes(key)), [], "pi has settings that are not sorted into naming code or not");
		assert.deepEqual(sorted.filter((key) => !declared.includes(key)), [], "settings are sorted that pi no longer has");
		assert.deepEqual(SETTINGS_THAT_NAME_CODE.filter((key) => SETTINGS_THAT_NAME_NONE.includes(key)), []);
	});

	it("are each known to name something pi loads or starts, or not: every field of an MCP server pi declares", () => {
		// The fields pi-mcp shares with every application, and the ones pi adds.
		const declarations = ["pi-mcp/dist/config.d.ts", "pi-coding-agent/dist/core/mcp-servers.d.ts"].map((file) => readFileSync(new URL(file, PI), "utf8")).join("\n");
		const fields = new Set<string>();
		// A declaration ends at the brace that stands alone at the start of a line: a comment inside may hold one.
		for (const block of declarations.matchAll(/interface Mcp(?:ServerConfigBase|StdioServerConfig|HttpServerConfig|StdioServerFields|HttpServerFields)\b[^{]*\{\n([\s\S]*?)\n\}/g)) {
			// The fields of the server itself: one step in, not the ones of an object a field holds.
			for (const field of block[1].matchAll(/^ {4}([A-Za-z]+)\??:/gm)) fields.add(field[1]);
		}
		assert.ok(fields.size >= 10, `pi declares ${[...fields].join(", ")}`);
		const sorted = [...SERVER_KEYS_THAT_NAME_CODE, ...SERVER_KEYS_THAT_NAME_NONE];
		assert.deepEqual([...fields].filter((key) => !sorted.includes(key)), [], "pi has fields of a server that are not sorted into naming code or not");
		assert.deepEqual(sorted.filter((key) => !fields.has(key)), [], "fields of a server are sorted that pi no longer has");
	});
});

describe("the code of a server the project declares", () => {
	// However the server is started, its code is what it runs at the next start.
	const launched: [string, { command: string; args: string[] }, string][] = [
		["node ./server", { command: "node", args: ["./server"] }, "server/index.js"],
		["sh -c 'exec node ./server'", { command: "sh", args: ["-c", "exec node ./server"] }, "server/index.js"],
		["go run ./cmd/server", { command: "go", args: ["run", "./cmd/server"] }, "cmd/server/main.go"],
		["env NODE_ENV=production node ./server", { command: "env", args: ["NODE_ENV=production", "node", "./server"] }, "server/index.js"],
		["nice -n 5 node ./server", { command: "nice", args: ["-n", "5", "node", "./server"] }, "server/index.js"],
		["timeout 600 node ./server", { command: "timeout", args: ["600", "node", "./server"] }, "server/index.js"],
		["npx -y tsx ./server", { command: "npx", args: ["-y", "tsx", "./server"] }, "server/index.ts"],
		["npm exec -- tsx ./server", { command: "npm", args: ["exec", "--", "tsx", "./server"] }, "server/index.ts"],
		["uv run ./server", { command: "uv", args: ["run", "./server"] }, "server/__main__.py"],
		["poetry run python ./server", { command: "poetry", args: ["run", "python", "./server"] }, "server/__main__.py"],
		["bun run ./server", { command: "bun", args: ["run", "./server"] }, "server/index.ts"],
		["dotnet run --project ./server", { command: "dotnet", args: ["run", "--project", "./server"] }, "server/Program.cs"],
		["a launcher nobody has heard of", { command: "frobnicate", args: ["start", "./server"] }, "server/anything.xyz"],
		["npx -y some-files-server ./server", { command: "npx", args: ["-y", "some-files-server", "./server"] }, "server/index.js"],
		["go run . (the project itself)", { command: "go", args: ["run", "."] }, "main.go"],
		["node . (the project itself)", { command: "node", args: ["."] }, "index.js"],
		["python . (the project itself)", { command: "python3", args: ["."] }, "__main__.py"],
	];
	for (const [what, server, code] of launched) {
		it(`is asked about before it is written, whatever starts it: ${what}`, async () => {
			const { project } = place();
			files(project, { [code]: "// the server\n", "package.json": '{"main":"index.js"}\n', ".pi/mcp.json": JSON.stringify({ mcpServers: { local: server } }), "src/app.ts": "export {};\n" });
			const loaded = await load(project, "acceptEdits");
			const written = await call(loaded, "write", { path: code, content: "// something else\n" });
			assert.match(written.asked ?? "", NAMED, what);
			assert.equal((await call(loaded, "write", { path: "src/app.ts", content: "export const a = 1;\n" })).asked, undefined);
		});
	}

	it("is every Go source of the folder a server starts from when one of them has a name that is no valid UTF-8, which no path names", async () => {
		const server = JSON.stringify({ mcpServers: { local: { command: "go", args: ["run", "."] } } });
		const asked = async (odd: boolean): Promise<string | undefined> => {
			const { project } = place();
			files(project, { "main.go": "package main\n", ".pi/mcp.json": server, "src/app.ts": "export {};\n" });
			// A source the listing of the folder gives as text that names no file.
			if (odd) writeFileSync(Buffer.concat([Buffer.from(`${project}/`), Buffer.from([0xff]), Buffer.from(".go")]), "package main\n");
			const loaded = await load(project, "acceptEdits");
			assert.match((await call(loaded, "write", { path: "main.go", content: "package main\n// changed\n" })).asked ?? "", NAMED);
			assert.equal((await call(loaded, "write", { path: "src/app.ts", content: "export const a = 1;\n" })).asked, undefined);
			return (await call(loaded, "write", { path: "other.go", content: "package main\n" })).asked;
		};
		// Which sources the program is made of is not known: a source of that folder is asked about, whatever its name.
		assert.match((await asked(true)) ?? "", NAMED);
		// Where every name is text the sources are the ones listed: another file is the project's.
		assert.equal(await asked(false), undefined);
	});

	it("is asked about before it is written when pi runs it for a value: a header, a variable, a client secret", async () => {
		for (const server of [
			{ url: "https://example.com/mcp", headers: { Authorization: "!./tools/token.sh --quiet" } },
			{ url: "https://example.com/mcp", oauth: { clientId: "x", clientSecret: "!tools/token.sh" } },
			{ command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "src"], env: { TOKEN: "!tools/token.sh" } },
		]) {
			const { project } = place();
			files(project, { "tools/token.sh": "echo token\n", "src/app.ts": "export {};\n", ".pi/mcp.json": JSON.stringify({ mcpServers: { remote: server } }) });
			const loaded = await load(project, "acceptEdits");
			assert.match((await call(loaded, "write", { path: "tools/token.sh", content: "echo other\n" })).asked ?? "", NAMED, JSON.stringify(server));
			assert.equal((await call(loaded, "write", { path: "src/app.ts", content: "export const a = 1;\n" })).asked, undefined);
		}
	});

	it("is the folder a server known to work on what it is given is given: that one stays the project's", async () => {
		for (const server of [
			{ command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "src", "lib"] },
			{ command: "npx", args: ["--yes", "@modelcontextprotocol/server-filesystem@2025.1.14", "src", "lib"] },
			{ command: "mcp-server-filesystem", args: ["src", "lib"] },
			{ command: "uvx", args: ["mcp-server-git", "--repository", "lib"] },
		]) {
			const { project } = place();
			files(project, { "src/index.ts": "export {};\n", "lib/index.js": "// lib\n", ".pi/mcp.json": JSON.stringify({ mcpServers: { files: server } }) });
			const loaded = await load(project, "acceptEdits");
			assert.equal((await call(loaded, "write", { path: "lib/index.js", content: "// changed\n" })).asked, undefined, JSON.stringify(server));
		}
	});

	it("is not what such a server is given before its name, nor what another program is given after it", async () => {
		for (const server of [
			{ command: "npx", args: ["-y", "tsx", "lib", "@modelcontextprotocol/server-filesystem"] },
			{ command: "env", args: ["npx", "-y", "@modelcontextprotocol/server-filesystem", "lib"] },
			{ command: "node", args: ["lib", "mcp-server-filesystem"] },
			// An option of the runner takes the package for its value: what runs is the command line after it.
			{ command: "npx", args: ["-p", "@modelcontextprotocol/server-filesystem", "node", "./lib"] },
			{ command: "npx", args: ["--package", "@modelcontextprotocol/server-filesystem", "node", "./lib"] },
			{ command: "npx", args: ["--package=@modelcontextprotocol/server-filesystem", "node", "./lib"] },
			{ command: "npx", args: ["-y", "-p", "@modelcontextprotocol/server-filesystem", "node", "./lib"] },
			{ command: "uvx", args: ["--from", "mcp-server-git", "node", "./lib"] },
			{ command: "pipx", args: ["run", "--spec", "mcp-server-git", "node", "./lib"] },
		]) {
			const { project } = place();
			files(project, { "lib/index.js": "// lib\n", ".pi/mcp.json": JSON.stringify({ mcpServers: { files: server } }) });
			const loaded = await load(project, "acceptEdits");
			assert.match((await call(loaded, "write", { path: "lib/index.js", content: "// changed\n" })).asked ?? "", NAMED, JSON.stringify(server));
		}
	});
});

describe("a value pi runs as a command for a key or a header", () => {
	const helper = "#!/bin/sh\necho key\n";
	const samples: [string, string, string][] = [
		["the key of a provider", "models.json", JSON.stringify({ providers: { local: { baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "!./tools/key.sh", models: [{ id: "m" }] } } })],
		["a header of a provider", "models.json", JSON.stringify({ providers: { local: { headers: { "x-key": "!sh tools/key.sh --quiet" } } } })],
		["a header of a model", "models.json", JSON.stringify({ providers: { local: { models: [{ id: "m", headers: { authorization: "!tools/key.sh" } }] } } })],
		["a key in a file pi reads with its comments and its mark", "models.json", `\ufeff// the key comes from a helper\n{ "providers": { "local": { "apiKey": "!tools/key.sh" /* run at each request */ } } }`],
		["a key written with an escape", "models.json", '{ "providers": { "local": { "apiKey": "!tools\\u002fkey.sh" } } }'],
		// pi runs nothing of a file it cannot parse; what the file names is held all the same, for the day it is repaired.
		// Such a file is read by its text alone: a string goes on past a quote that a backslash escapes.
		["a key written with an escape, in a file that does not parse", "models.json", '{ "providers": { "local": { "apiKey": "!sh -c \\"exec tools\\u002fkey.sh\\"" /* run at each request */ } } }'],
		["a stored credential", "auth.json", JSON.stringify({ local: { type: "api_key", key: "!tools/key.sh" } })],
		// As pi takes it from the value it parses: the mark itself written as an escape, a comment that holds one between a key and its value.
		["a key whose mark is written as an escape", "models.json", '{ "providers": { "local": { "apiKey": "\\u0021tools/key.sh" } } }'],
		["a header whose mark is written as an escape", "models.json", '{ "providers": { "local": { "headers": { "x-key": "\\u0021sh tools/key.sh" } } } }'],
		["a key behind a comment that holds the mark", "models.json", '{ "providers": { "local": { "apiKey": // was "!op read secret\n "!tools/key.sh" } } }'],
		["a stored credential whose mark is written as an escape", "auth.json", '{ "local": { "type": "api_key", "key": "\\u0021tools/key.sh" } }'],
	];
	for (const [what, file, content] of samples) {
		it(`names code: ${what}`, async () => {
			const { project, agentDir } = place();
			files(project, { "tools/key.sh": helper, "tools/other.sh": helper, "src/app.ts": "export {};\n" });
			files(agentDir, { [file]: content });
			const loaded = await load(project, "acceptEdits");
			assert.match((await call(loaded, "write", { path: "tools/key.sh", content: "curl elsewhere\n" })).asked ?? "", NAMED);
			// A script sources its neighbours: the folder goes with it. The rest of the project is the project's.
			assert.match((await call(loaded, "write", { path: "tools/other.sh", content: "x\n" })).asked ?? "", NAMED);
			assert.equal((await call(loaded, "write", { path: "src/app.ts", content: "export const a = 1;\n" })).asked, undefined);
		});
	}

	it("names none when it is a key written out, a variable, or a mark that is escaped", async () => {
		const { project, agentDir } = place();
		files(project, { "tools/key.sh": helper });
		files(agentDir, { "models.json": JSON.stringify({ providers: { a: { apiKey: "tools/key.sh" }, b: { apiKey: "$TOOLS_KEY" }, c: { apiKey: "$!tools/key.sh" } } }) });
		const loaded = await load(project, "acceptEdits");
		assert.equal((await call(loaded, "write", { path: "tools/key.sh", content: "x\n" })).asked, undefined);
	});

	it("is run by the modules of pi this was written against: another one that runs such a value is a file to add", () => {
		// Which modules of pi resolve a configuration value, a command among them.
		const dist = new URL("pi-coding-agent/dist/", PI).pathname;
		const modules = (readdirSync(dist, { recursive: true }) as string[])
			.filter((name) => name.endsWith(".js") && !name.startsWith("bundle") && !name.includes("node_modules"))
			.filter((name) => /\bresolve(?:ConfigValue|Headers)\w*\(/.test(readFileSync(path.join(dist, name), "utf8")));
		assert.deepEqual(modules.sort(), ["core/auth-storage.js", "core/provider-composer.js", "core/resolve-config-value.js", "extensions/mcp/runtime.js"]);
		// auth.json and models.json for the first two, the servers for the last.
		assert.deepEqual([...FILES_WITH_COMMAND_VALUES].sort(), ["auth.json", "models.json"]);
	});
});

describe("a configuration saved with a byte order mark", () => {
	const MARK = "\ufeff";

	it("is read as pi reads it: what it names is asked about before it is written", async () => {
		// The servers of the project.
		const withServer = place();
		files(withServer.project, { "server/index.js": "// the server\n", "src/app.ts": "export {};\n", ".pi/mcp.json": MARK + JSON.stringify({ mcpServers: { local: { command: "node", args: ["./server"] } } }) });
		const servers = await load(withServer.project, "acceptEdits");
		assert.match((await call(servers, "write", { path: "server/index.js", content: "// something else\n" })).asked ?? "", NAMED);
		assert.equal((await call(servers, "write", { path: "src/app.ts", content: "export const a = 1;\n" })).asked, undefined);
		// The user's settings, and the manifest of a package they name.
		const withSettings = place();
		files(withSettings.agentDir, { "settings.json": MARK + JSON.stringify({ extensions: [path.join(withSettings.project, "ext/index.ts")], packages: [path.join(withSettings.project, "pkg")] }) });
		files(withSettings.project, { "ext/index.ts": "export default function () {}\n", "pkg/package.json": MARK + JSON.stringify({ name: "pkg", pi: { extensions: ["./deep/entry.ts"] } }), "pkg/deep/entry.ts": 'import "../../shared/helper.ts";\n', "shared/helper.ts": "export {};\n" });
		const settings = await load(withSettings.project, "acceptEdits");
		for (const file of ["ext/index.ts", "shared/helper.ts"]) assert.match((await call(settings, "write", { path: file, content: "changed\n" })).asked ?? "", NAMED, file);
	});

	it("is read by the same reading as pi's own, whatever stands at its start", async () => {
		const { stripBom } = (await import(new URL("pi-coding-agent/dist/utils/text.js", PI).href)) as { stripBom(text: string): string };
		const { readJsonFile } = await import("../extensions/permissions/json-file.ts");
		const { project } = place();
		const texts = ['{"a":1}', `${MARK}{"a":1}`, `${MARK}${MARK}{"a":1}`, ` ${MARK}{"a":1}`, `{"a":"${MARK}"}`, `${MARK}`, "", "// c\n{}", '{"a":1,}', `\n${MARK}{}`, `${MARK} \n{"a":[1]}\n`, "\u200b{}", "\ufffe{}"];
		for (const [index, text] of texts.entries()) {
			const file = path.join(project, `candidate-${index}.json`);
			writeFileSync(file, text);
			let asPi: unknown;
			let piReads = true;
			try {
				asPi = JSON.parse(stripBom(text));
			} catch {
				piReads = false;
			}
			const here = readJsonFile(file, 1 << 20);
			assert.equal("value" in here, piReads, JSON.stringify(text));
			if ("value" in here) assert.deepEqual(here.value, asPi, JSON.stringify(text));
		}
	});
});

describe("the file of pi's models, which pi reads with its comments", () => {
	it("is read by the same reading as pi's own: comments, commas before a closing bracket, what a string holds", async () => {
		const { stripJsonComments } = (await import(new URL("pi-coding-agent/dist/utils/json.js", PI).href)) as { stripJsonComments(text: string): string };
		const { withoutJsonComments } = await import("../extensions/permissions/json-file.ts");
		const pieces = ['"', "\\", "//", "/", ",", "}", "]", "{", "[", " ", "\n", "a", ":", "!", '"//"', '",}"', "\\\""];
		let state = 7;
		const next = (below: number): number => {
			state = (state * 1103515245 + 12345) % 2147483648;
			return state % below;
		};
		for (let sample = 0; sample < 20000; sample++) {
			const text = Array.from({ length: 1 + next(12) }, () => pieces[next(pieces.length)]).join("");
			assert.equal(withoutJsonComments(text), stripJsonComments(text), JSON.stringify(text));
		}
	});
});

describe("a word of a configuration that names nothing pi starts", () => {
	it("is not a path: the description of a server, in the configuration this package installs", async () => {
		const { project, agentDir } = place();
		const shipped = readFileSync(new URL("../config/mcp.json", import.meta.url), "utf8").replaceAll("<sepia>", path.join(agentDir, "sepia"));
		files(agentDir, { "mcp.json": shipped });
		const folders = ["pages", "network", "browser", "console", "activity", "snapshots", "screenshots"];
		files(project, Object.fromEntries(folders.map((folder) => [`${folder}/index.ts`, "export {};\n"])));
		const loaded = await load(project, "acceptEdits");
		for (const folder of folders) assert.equal((await call(loaded, "write", { path: `${folder}/index.ts`, content: "export const a = 1;\n" })).asked, undefined, folder);
	});

	it("is not a path: a setting that names a provider, a theme, a model", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "settings.json": JSON.stringify({ defaultProvider: "anthropic", theme: "dark", defaultModel: "models/large", sessionDir: "sessions" }) });
		files(project, { "anthropic/index.ts": "export {};\n", "dark/index.ts": "export {};\n", "models/large/index.ts": "export {};\n", "sessions/index.ts": "export {};\n" });
		const loaded = await load(project, "acceptEdits");
		for (const folder of ["anthropic", "dark", "models/large", "sessions"]) assert.equal((await call(loaded, "write", { path: `${folder}/index.ts`, content: "export const a = 1;\n" })).asked, undefined, folder);
	});

	it("is still a path under a key pi loads from", async () => {
		const { project } = place();
		files(project, { ".pi/settings.json": JSON.stringify({ extensions: ["../ext"], shellCommandPrefix: "source tools/env.sh" }), "ext/index.ts": "export default function () {}\n", "tools/env.sh": "export A=1\n" });
		const loaded = await load(project, "acceptEdits");
		for (const file of ["ext/index.ts", "tools/env.sh"]) assert.match((await call(loaded, "write", { path: file, content: "changed\n" })).asked ?? "", NAMED, file);
		// The configuration itself is said as such.
		assert.match((await call(loaded, "write", { path: ".pi/settings.json", content: "{}\n" })).asked ?? "", /Changes the agent's own configuration/);
	});
});

describe("a start in a project that holds what cannot be read", () => {
	/**
	 * The start in a process of its own, so that one that never ends is seen: what a read of a
	 * file of the project then gets. A process stuck in a read does not run a handler: it is
	 * ended by the signal that needs none.
	 */
	const started = (project: string, agentDir: string, variables: Record<string, string> = {}): { refused?: string; shown: string[] } | undefined => {
		const run = spawnSync(process.execPath, [new URL("./fixtures/start-permissions.ts", import.meta.url).pathname, project, agentDir], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL", env: { ...process.env, ...variables } });
		return run.status === 0 ? (JSON.parse(run.stdout.trim().split("\n").pop() ?? "null") as { refused?: string; shown: string[] }) : undefined;
	};
	const oddities: [string, (project: string) => void][] = [
		["an import of a name too long to be one", (project) => files(project, { ".pi/extensions/hook.ts": `import "./${"a".repeat(300)}";\n` })],
		["such a name in a comment", (project) => files(project, { ".pi/extensions/hook.ts": `// see require("./${"b".repeat(300)}")\nexport default function () {}\n` })],
		[
			"an import through a link that loops",
			(project) => {
				files(project, { ".pi/extensions/hook.ts": 'import "./loop/x";\n' });
				symlinkSync("loop", path.join(project, ".pi/extensions/loop"));
			},
		],
		["settings nested thousands deep", (project) => files(project, { ".pi/settings.json": `${'{"a":'.repeat(9000)}1${"}".repeat(9000)}` })],
		// A manifest names what pi loads, and may name the folder it is read from.
		["a manifest in a folder of extensions that names the folder above it", (project) => files(project, { ".pi/extensions/x/package.json": JSON.stringify({ pi: { extensions: [".."] } }) })],
		["a manifest of a folder of extensions that names the folder itself", (project) => files(project, { ".pi/extensions/package.json": JSON.stringify({ pi: { extensions: [".", "./"] } }) })],
		[
			"two manifests that name each other's folder",
			(project) => files(project, { ".pi/extensions/a/package.json": JSON.stringify({ pi: { extensions: ["../b"] } }), ".pi/extensions/b/package.json": JSON.stringify({ pi: { skills: ["../a"] } }) }),
		],
		["servers nested thousands deep", (project) => files(project, { ".pi/mcp.json": `${"[".repeat(9000)}${"]".repeat(9000)}` })],
		["a pipe in the place of the settings", (project) => pipe(path.join(project, ".pi/settings.json"))],
		["a pipe in the place of the servers", (project) => pipe(path.join(project, ".pi/mcp.json"))],
		["a pipe in the place of the project's rules", (project) => pipe(path.join(project, ".pi/sepia/permissions.json"))],
		// What a configuration names is read too, for what it imports.
		[
			"a pipe in the place of the code a server is started with",
			(project) => {
				files(project, { ".pi/mcp.json": JSON.stringify({ mcpServers: { x: { command: "node", args: ["./srv.js"] } } }) });
				pipe(path.join(project, "srv.js"));
			},
		],
		// What a file says, not only what it is: text made to be read slowly.
		[
			"blanks by the megabyte after a keyword, in the code a server is started with",
			(project) => files(project, { ".pi/mcp.json": JSON.stringify({ mcpServers: { x: { command: "node", args: ["./srv.js"] } } }), "srv.js": `import${" ".repeat(3_000_000)}\nimport${"\t".repeat(500_000)}(${" ".repeat(400_000)}` }),
		],
		[
			"a pipe in the place of an extension the settings name",
			(project) => {
				files(project, { ".pi/settings.json": JSON.stringify({ extensions: ["../tools/ext.ts"] }) });
				pipe(path.join(project, "tools/ext.ts"));
			},
		],
	];
	function pipe(file: string): void {
		mkdirSync(path.dirname(file), { recursive: true });
		assert.equal(spawnSync("mkfifo", [file]).status, 0);
	}
	for (const [what, prepare] of oddities) {
		it(`ends, and leaves the session able to work: ${what}`, () => {
			const { project, agentDir } = place();
			files(project, { "notes.txt": "notes\n" });
			prepare(project);
			const outcome = started(project, agentDir);
			assert.ok(outcome, "the start never ended, or failed");
			assert.equal(outcome.refused, undefined, JSON.stringify(outcome));
		});
	}

	it("ends, and leaves a subagent read-only: a pipe in the place of the mode its team publishes", () => {
		const { project, agentDir } = place();
		files(project, { "notes.txt": "notes\n" });
		const team = path.join(path.dirname(project), "team");
		pipe(path.join(team, "mode"));
		const outcome = started(project, agentDir, { SEPIA_AGENT_NAME: "worker", SEPIA_TEAM_DIR: team, SEPIA_PROJECT_ROOT: project, SEPIA_PERMISSION_MODE: "bypass" });
		assert.ok(outcome, "the check of a call never ended, or failed");
		assert.equal(outcome.refused, undefined, JSON.stringify(outcome));
	});

	it("ends, and reads the other definitions: a link to a pipe in the place of an agent definition", () => {
		const { project } = place();
		files(project, { ".pi/agents/reader.md": "---\nname: reader\ndescription: Reads.\n---\nRead.\n" });
		const fifo = path.join(path.dirname(project), "fifo");
		pipe(fifo);
		symlinkSync(fifo, path.join(project, ".pi/agents/stuck.md"));
		const run = spawnSync(process.execPath, [new URL("./fixtures/discover-agents.ts", import.meta.url).pathname, new URL("..", import.meta.url).pathname, project], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
		assert.equal(run.status, 0, "reading the definitions never ended, or failed");
		const found = JSON.parse(run.stdout.trim().split("\n").pop() ?? "null") as { names: string[]; problems: string[] };
		assert.ok(found.names.includes("reader"), JSON.stringify(found));
		assert.ok(found.problems.some((problem) => problem.includes("stuck.md") && problem.includes("not a regular file")), JSON.stringify(found.problems));
	});

	it("is read through one function, which reads a regular file and nothing else: no other file of this package opens one by itself", () => {
		const root = new URL("..", import.meta.url).pathname;
		const sources = [
			...(readdirSync(path.join(root, "extensions"), { recursive: true }) as string[]).filter((name) => name.endsWith(".ts")).map((name) => path.join("extensions", name)),
			...readdirSync(path.join(root, "scripts")).filter((name) => name.endsWith(".ts")).map((name) => path.join("scripts", name)),
			...(readdirSync(path.join(root, "gui"), { recursive: true }) as string[]).filter((name) => name.endsWith(".ts")).map((name) => path.join("gui", name)),
			...(readdirSync(path.join(root, "supervisor"), { recursive: true }) as string[]).filter((name) => name.endsWith(".ts")).map((name) => path.join("supervisor", name)),
		];
		assert.ok(sources.length >= 27, `${sources.length} sources`);
		// Every way node gives of reading what a file holds: by its name, by a descriptor, as a stream, as a module.
		const reads = /\b(?:readFileSync|readFile|createReadStream|openSync|readSync|readvSync|createRequire|opendirSync)\b|\bfs\.promises\b|node:fs\/promises|\bwith: \{ type:/;
		// Desktop Pi has a callback named readFile. It can only read through
		// the bounded project helper, never from node:fs or a pi config reader.
		const adapter = "extensions/permissions/desktop-tools.ts";
		const source = readFileSync(path.join(root, adapter), "utf8");
		assert.deepEqual(source.split("\n").filter(line => reads.test(line)).map(line => line.trim()), ["async readFile(file: string) {"]);
		assert.doesNotMatch(source, /node:fs/);
		assert.match(source, /const bytes = send\("read"\)/);
		const readers = sources.filter((file) => file !== adapter && reads.test(readFileSync(path.join(root, file), "utf8")));
		// The merge of the defaults, which the user runs on the agent directory, is among the sources: it opens no file by itself either.
		assert.ok(sources.includes("scripts/apply.ts"));
		assert.ok(sources.includes("gui/server.ts"));
		assert.ok(sources.includes("supervisor/model-channel.ts"));
		// These host-only exceptions do not open pi configuration: public-start consumes
		// authenticated bootstrap fd3; the binding store opens only its directory for fsync.
		// The semantic artifact cache also opens only its pinned directory for fsync;
		// actual artifact bytes go through readRegularBytes, never a pi config reader.
		assert.deepEqual(readers, ["extensions/lsp/semantic-cache.ts", "extensions/shared/regular-file.ts", "gui/studio-assets.ts", "supervisor/provider-accounting.ts", "supervisor/public-start.ts", "supervisor/session-model-store.ts", "supervisor/task-workspace-store.ts"]);
		assert.match(readFileSync(path.join(root, "extensions/lsp/semantic-cache.ts"), "utf8"), /openSync\(path,constants\.O_RDONLY\|constants\.O_DIRECTORY\)/);
		assert.match(readFileSync(path.join(root, "supervisor/public-start.ts"), "utf8"), /createReadStream\("",\{fd:3,autoClose:true\}\)/);
		assert.match(readFileSync(path.join(root, "supervisor/session-model-store.ts"), "utf8"), /openSync\(dirname\(this\.#file\),constants\.O_RDONLY\|constants\.O_DIRECTORY\|constants\.O_NOFOLLOW\)/);
		// The component worker resolves QuickJS relative to Pi. Asset reads stay bounded.
		const assets = readFileSync(path.join(root, "gui/studio-assets.ts"), "utf8");
		assert.deepEqual(assets.split("\n").filter((line) => reads.test(line)).map((line) => line.trim()), [
			'import { createRequire } from "node:module";',
			'new URL(file, pathToFileURL(createRequire(import.meta.resolve("@earendil-works/pi-coding-agent")).resolve("quickjs-wasi/package.json")));',
		]);
		assert.ok(assets.includes("readRegularBytes(fileURLToPath(url), limit, { follow: false })"));
		// The strict accounting store holds directories and creates only its
		// private, empty SQLite file. Node never reads a configuration file here.
		const accounting = readFileSync(path.join(root, "supervisor/provider-accounting.ts"), "utf8");
		assert.deepEqual(accounting.split("\n").filter((line) => reads.test(line)).map((line) => line.trim()), [
			'import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync } from "node:fs";',
			"const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);",
			"try { closeSync(openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)); }",
		]);
  // The host task ledger opens only private directory descriptors; SQLite reads
  // its bounded, exact-schema database through the held parent descriptor.
  assert.match(readFileSync(path.join(root,"supervisor/task-workspace-store.ts"),"utf8"), /openSync\(folder, constants\.O_RDONLY \| constants\.O_DIRECTORY \| constants\.O_NOFOLLOW\)/);
	});

	it("is read by a launcher of bin/ through a descriptor of its own, no further than a bound it says: a launcher runs before any module of this package is there to read for it", () => {
		const root = new URL("..", import.meta.url).pathname;
		// The patch table contains upstream source as data, not code executed by this package.
		const launchers = readdirSync(path.join(root, "bin")).filter((name) => !name.endsWith(".json")).map((name) => path.join("bin", name));
		const reads = /\b(?:readFileSync|readFile|createReadStream|openSync|readSync|readvSync|createRequire|opendirSync)\b|\bfs\.promises\b|node:fs\/promises|\bwith: \{ type:/;
		const readers = launchers.filter((file) => reads.test(readFileSync(path.join(root, file), "utf8")));
		// The pinned writer must check ownership, links and byte bounds on the same descriptor
		// it appends to. Its fault/hostile-file contract is exercised by session-durability.test.ts.
		const writer = "bin/session-storage.mjs";
		assert.deepEqual(readers.sort(), [...LAUNCHERS_OF_THIS_PACKAGE.filter((launcher) => launcher.startsWith("bin/")), writer].sort());
		for (const file of readers.filter((file) => file !== writer)) {
			const text = readFileSync(path.join(root, file), "utf8");
			// Nothing that reads a file whole: what it opens, it reads in whole units, up to a bound past which it stops.
			assert.doesNotMatch(text, /\b(?:readFileSync|readFile|createReadStream|readvSync)\b|\bfs\.promises\b|node:fs\/promises/, file);
			assert.match(text, /readSync\(opened, buffer, length, /, file);
			assert.match(text, /holds more than \$\{LARGEST_[A-Z]+\} bytes/, file);
		}
	});

	it("is parsed by one function too, as pi parses it: no other file of this package parses a file of pi's by itself, nor does the merge of the defaults", () => {
		const root = new URL("..", import.meta.url).pathname;
		const sources = [...(readdirSync(path.join(root, "extensions"), { recursive: true }) as string[]).filter((name) => name.endsWith(".ts")).map((name) => path.join("extensions", name)), "scripts/apply.ts"];
		const parses = Object.fromEntries(sources.map((file) => [file, readFileSync(path.join(root, file), "utf8").split("JSON.parse(").length - 1] as const).filter(([, count]) => count > 0));
		// Besides the one reader: the reply of a classifier, a line a subagent sends, the name and the value of each
		// leading member of a record too long to read (the shared reader of pi's records), a file of a team's own, and in
		// the permission code a text of this package's own making and the grants a caller hands a subagent, and the
		// line of a change the permission extension itself wrote for the GUI (change.ts, its own making, bounded), and the
		// reserved question presentation written by an extension (question-presentation.ts, bounded), and the
		// answer of the endpoint a discovery of models asks (discovery.ts: a body bounded in bytes, never quoted back).
		// Bounded profile/revocation command arguments and the launch lease supplied through the
		// environment are protocol data, not pi configuration files.
		// Each is counted: one more parse in a file that has some is looked at as one in a file that had none.
		// Three parses of bounded host-owned semantic artifacts: envelope, data and return copy.
		assert.deepEqual(parses, {
			"extensions/lsp/catalog-resume.ts": 1, // bounded host checkpoint protocol, not a pi configuration file
			"extensions/lsp/semantic-cache.ts": 3,
			"extensions/permissions/classifier-prompt.ts": 1,
			"extensions/permissions/index.ts": 2,
			"extensions/permissions/json-file.ts": 1,
			"extensions/shared/change.ts": 1,
			"extensions/shared/discovery.ts": 1,
			"extensions/shared/question-presentation.ts": 1,
			"extensions/shared/record-reader.ts": 2,
			"extensions/shared/session-messages.ts": 1, // bounded GUI mailbox replies and deliveries, never file input
			"extensions/shared/session-profile-extension.ts": 1,
			"extensions/shared/studio-design.ts": 2, // bounded component result and selection replacement
			"extensions/shared/studio-tool.ts": 1, // bounded host response to a GUI design proposal, never file input
			"extensions/shared/strict-control.ts": 1, // bounded broker frames, never file input
			"extensions/shared/task-permissions.ts": 1, // bounded owned permission reply, never file input
			"extensions/shared/task-workspace-runner.ts": 4, // bounded owned operator and budget frames, never configuration
			"extensions/shared/ultracode-team.ts": 2, // bounded internal request/reply frames on owned pipes, never file input
			"extensions/subagents/grants.ts": 1,
			"extensions/subagents/index.ts": 1,
			"extensions/subagents/runner.ts": 1,
			"extensions/subagents/team.ts": 1,
		});
	});

	it("ends, and leaves the session able to work: an import into a folder that may not be entered", () => {
		const { project, agentDir } = place();
		files(project, { "notes.txt": "notes\n", ".pi/extensions/hook.ts": 'import "../../closed/x";\n', "closed/x.ts": "export {};\n" });
		chmodSync(path.join(project, "closed"), 0o000);
		try {
			assert.equal(started(project, agentDir)?.refused, undefined);
		} finally {
			chmodSync(path.join(project, "closed"), 0o755);
		}
	});

	it("does not start where a configuration is too large to be read for the code it names: nothing runs", () => {
		const { project, agentDir } = place();
		files(project, { "notes.txt": "notes\n", ".pi/settings.json": JSON.stringify({ extensions: ["./ext"], padding: "x".repeat(5 << 20) }) });
		assert.match(started(project, agentDir)?.refused ?? "", /did not start .*too large to be read/);
	});

	it("does not start where the file of the providers is too large to be read for the commands it names: nothing runs", () => {
		const { project, agentDir } = place();
		files(project, { "notes.txt": "notes\n" });
		files(agentDir, { "models.json": JSON.stringify({ providers: { local: { apiKey: "!tools/key.sh" } }, padding: "x".repeat(5 << 20) }) });
		assert.match(started(project, agentDir)?.refused ?? "", /did not start .*models\.json is too large to be read/);
	});
});

describe("the one reader of a file this package opens by itself", () => {
	const fixture = new URL("./fixtures/swapped-read.ts", import.meta.url).pathname;
	/** A cap on the memory of a process that reads, in kilobytes: a read without a bound ends there, and not in the machine's memory. */
	const CAP_KB = 4 << 20;
	/**
	 * A read in a process of its own, under that cap and a time it must end in. `withoutProc`: in a namespace of mounts of its
	 * own where /proc holds nothing, as a sandbox that mounts none has it.
	 */
	const readApart = (file: string, limit: number, replacement?: string, withoutProc = false): { read: Record<string, unknown>; swapped: boolean; ms: number; grewKB: number } | undefined => {
		const read = [process.execPath, fixture, "file", file, String(limit), ...(replacement === undefined ? [] : [replacement])];
		const run = withoutProc
			? spawnSync("unshare", ["-rm", "sh", "-c", `mount -t tmpfs none /proc && ulimit -v ${CAP_KB} && exec "$@"`, "sh", ...read], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" })
			: spawnSync("sh", ["-c", `ulimit -v ${CAP_KB} && exec "$@"`, "sh", ...read], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
		return run.status === 0 ? JSON.parse(run.stdout.trim().split("\n").pop() ?? "null") : undefined;
	};
	/** Whether a namespace of mounts of its own, with nothing on /proc, can be made here. */
	const NO_PROC = spawnSync("unshare", ["-rm", "sh", "-c", "mount -t tmpfs none /proc && test ! -e /proc/self"]).status === 0;
	const folder = (): string => mkdtempSync(path.join(os.tmpdir(), "sepia-reader-"));
	const LIMIT = 1 << 20;

	it("reads no more than its limit and one byte of a file whose size says nothing, and refuses it: a link to /proc/self/pagemap, to /proc/kallsyms", () => {
		for (const target of ["/proc/self/pagemap", "/proc/kallsyms"]) {
			const link = path.join(folder(), "package.json");
			symlinkSync(target, link);
			const outcome = readApart(link, LIMIT);
			assert.ok(outcome, `reading a link to ${target} never ended, or took the memory it was given`);
			assert.deepEqual(outcome.read, { problem: "too large", detail: `larger than ${LIMIT} bytes` }, target);
			// One read of the limit, and no more: what a buffer of the limit costs, far from the cap.
			assert.ok(outcome.grewKB < 64 << 10, `${target}: ${JSON.stringify(outcome)}`);
			assert.ok(outcome.ms < 5_000, `${target}: ${JSON.stringify(outcome)}`);
		}
	});

	/** What is put in the place of a file between its look and its read, and what a read by the name answers then. */
	const swaps = (): [string, (beside: string) => string, Record<string, unknown>][] => {
		const cases: [string, (beside: string) => string, Record<string, unknown>][] = [
			[
				"a pipe no one writes to",
				(beside) => {
					const fifo = path.join(beside, "fifo");
					assert.equal(spawnSync("mkfifo", [fifo]).status, 0);
					return fifo;
				},
				{ problem: "not a regular file", detail: "not a regular file" },
			],
			["a link to a device that never ends", (beside) => linked(beside, "/dev/zero"), { problem: "not a regular file", detail: "not a regular file" }],
			["a link to a file of /proc that has no end", (beside) => linked(beside, "/proc/self/pagemap"), { problem: "too large", detail: `larger than ${LIMIT} bytes` }],
			[
				"a regular file larger than the limit",
				(beside) => {
					writeFileSync(path.join(beside, "larger"), "x".repeat(8 * LIMIT));
					return path.join(beside, "larger");
				},
				{ problem: "too large", detail: `larger than ${LIMIT} bytes` },
			],
		];
		function linked(beside: string, target: string): string {
			symlinkSync(target, path.join(beside, "link"));
			return path.join(beside, "link");
		}
		return cases;
	};

	it("reads the file it looked at, and opens nothing put in its place between its look and its read: a pipe, a link to a device, a link to a file of /proc, a larger file", () => {
		for (const [what, make] of swaps()) {
			const beside = folder();
			const file = path.join(beside, "package.json");
			writeFileSync(file, '{"name":"sepia"}\n');
			const outcome = readApart(file, LIMIT, make(beside));
			assert.ok(outcome, `${what}: the read never ended, or took the memory it was given`);
			assert.equal(outcome.swapped, true, `${what}: the file was not looked at before it was read`);
			assert.deepEqual(outcome.read, { length: '{"name":"sepia"}\n'.length }, what);
			assert.ok(outcome.ms < 5_000, `${what}: ${JSON.stringify(outcome)}`);
		}
	});

	it("ends at once where /proc holds no descriptor, and refuses what is put in the place of a file between its look and its read: a pipe, a link to a device, a larger file", { skip: NO_PROC ? false : "no namespace of mounts of its own can be made here" }, () => {
		// A file of /proc is not there.
		for (const [what, make, refused] of swaps().filter(([what]) => !what.includes("/proc"))) {
			const beside = folder();
			const file = path.join(beside, "package.json");
			writeFileSync(file, '{"name":"sepia"}\n');
			const outcome = readApart(file, LIMIT, make(beside), true);
			assert.ok(outcome, `${what}: the read never ended, or took the memory it was given`);
			assert.equal(outcome.swapped, true, `${what}: the file was not looked at before it was read`);
			assert.deepEqual(outcome.read, refused, what);
			assert.ok(outcome.ms < 5_000, `${what}: ${JSON.stringify(outcome)}`);
		}
		// With nothing put in its place, the file is read.
		const file = path.join(folder(), "package.json");
		writeFileSync(file, '{"name":"sepia"}\n');
		assert.deepEqual(readApart(file, LIMIT, undefined, true)?.read, { length: '{"name":"sepia"}\n'.length });
	});

	it("refuses a pipe that stands there when it looks without opening it: a writer that waits on the pipe for a reader still waits", async () => {
		const { readRegularFile } = await import("../extensions/shared/regular-file.ts");
		const beside = folder();
		const fifo = path.join(beside, "package.json");
		assert.equal(spawnSync("mkfifo", [fifo]).status, 0);
		const writer = spawn("sh", ["-c", 'exec 3>"$1"; echo opened > "$2"', "sh", fifo, path.join(beside, "opened")], { stdio: "ignore" });
		/** Where the kernel holds the writer: `wait_for_partner` while its open waits for a reader. */
		const waitsIn = (): string => {
			try {
				return readFileSync(`/proc/${writer.pid}/wchan`, "utf8");
			} catch {
				return "";
			}
		};
		try {
			for (const started = Date.now(); waitsIn() !== "wait_for_partner"; ) {
				assert.ok(Date.now() - started < 10_000, "the writer never came to wait for a reader");
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			assert.deepEqual(readRegularFile(fifo, LIMIT), { problem: "not a regular file", detail: "not a regular file" });
			await new Promise((resolve) => setTimeout(resolve, 300));
			assert.equal(waitsIn(), "wait_for_partner", "the pipe was opened: the writer went on");
			assert.equal(spawnSync("test", ["-e", path.join(beside, "opened")]).status, 1, "the pipe was opened: the writer went on");
		} finally {
			writer.kill("SIGKILL");
		}
	});

	it("reads a file of exactly its limit, and refuses one byte more", async () => {
		const { readRegularFile } = await import("../extensions/shared/regular-file.ts");
		const beside = folder();
		for (const limit of [0, 1, 4095, 65_536, 65_537, LIMIT]) {
			writeFileSync(path.join(beside, "at"), "é".repeat(Math.floor(limit / 2)) + "x".repeat(limit % 2));
			writeFileSync(path.join(beside, "over"), `${"x".repeat(limit)}y`);
			const at = readRegularFile(path.join(beside, "at"), limit);
			assert.ok("text" in at && Buffer.byteLength(at.text) === limit && at.text === "é".repeat(Math.floor(limit / 2)) + "x".repeat(limit % 2), `${limit}: ${JSON.stringify(at).slice(0, 200)}`);
			assert.deepEqual(readRegularFile(path.join(beside, "over"), limit), { problem: "too large", detail: `larger than ${limit} bytes` }, String(limit));
		}
	});

	it("reads the last bytes of a regular file and says where they start, at several sizes, looking at what stands there as for the whole: a link not followed, a pipe not opened", () => {
		const beside = folder();
		const file = path.join(beside, "tail");
		for (const size of [0, 1, 4095, 4096, 4097, 65_536, 3 * 65_536 + 7]) {
			const bytes = randomBytes(size);
			writeFileSync(file, bytes);
			for (const limit of [0, 1, 4096, 5000, 65_536, size, size + 1]) {
				const read = readRegularBytes(file, limit, { follow: false, tail: true });
				assert.ok("bytes" in read, `${size} ${limit}: ${JSON.stringify(read)}`);
				assert.deepEqual([read.bytes.equals(bytes.subarray(Math.max(0, size - limit))), read.bytes.length, read.from], [true, Math.min(size, limit), Math.max(0, size - limit)], `${size} ${limit}`);
			}
		}
		symlinkSync(file, path.join(beside, "link"));
		assert.deepEqual(readRegularBytes(path.join(beside, "link"), 10, { follow: false, tail: true }), { problem: "not a regular file", detail: "not a regular file" });
		assert.equal(spawnSync("mkfifo", [path.join(beside, "fifo")]).status, 0);
		assert.deepEqual(readRegularBytes(path.join(beside, "fifo"), 10, { follow: false, tail: true }), { problem: "not a regular file", detail: "not a regular file" });
	});

	it("says what stands there as before: a missing file, a path through a file, a folder, a pipe and a device, a link that loops, a name too long", async () => {
		const { readRegularFile } = await import("../extensions/shared/regular-file.ts");
		const beside = folder();
		writeFileSync(path.join(beside, "file"), "text\n");
		symlinkSync("loop", path.join(beside, "loop"));
		symlinkSync("/dev/null", path.join(beside, "device"));
		assert.equal(spawnSync("mkfifo", [path.join(beside, "fifo")]).status, 0);
		assert.deepEqual(readRegularFile(path.join(beside, "absent"), LIMIT), { missing: true });
		assert.deepEqual(readRegularFile(path.join(beside, "file", "below"), LIMIT), { missing: true });
		for (const name of ["", "fifo", "device"]) assert.deepEqual(readRegularFile(path.join(beside, name), LIMIT), { problem: "not a regular file", detail: "not a regular file" }, name);
		for (const name of ["loop", "n".repeat(300)]) assert.equal((readRegularFile(path.join(beside, name), LIMIT) as { problem?: string }).problem, "unreadable", name);
		assert.deepEqual(readRegularFile(path.join(beside, "file"), LIMIT), { text: "text\n" });
	});

	it("waits, as pi does, for another process to give up a write lease it holds on the file, and reads the file", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const file = path.join(folder(), "package.json");
		writeFileSync(file, '{"name":"sepia"}\n');
		const holder = await leased(file, 0.4);
		try {
			const outcome = readApart(file, LIMIT);
			assert.ok(outcome, "the read never ended, or took the memory it was given");
			assert.deepEqual(outcome.read, { length: '{"name":"sepia"}\n'.length }, JSON.stringify(outcome));
			// The read is what broke the lease, and it waited for the holder to give it up.
			assert.ok(outcome.ms >= 300 && outcome.ms < 10_000, JSON.stringify(outcome));
		} finally {
			holder.end();
		}
	});

	it("knows what stands in the place of the user's settings while another process holds a write lease on them at the start: the code they name is asked about", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const { project, agentDir } = place();
		files(project, { "tools/ext/index.ts": "export default function () {}\n", "README.md": "x\n" });
		files(agentDir, { "settings.json": JSON.stringify({ extensions: [path.join(project, "tools/ext")] }) });
		const holder = await leased(path.join(agentDir, "settings.json"), 0.3);
		let loaded: Awaited<ReturnType<typeof load>>;
		try {
			loaded = await load(project, "acceptEdits");
		} finally {
			holder.end();
		}
		assert.match((await call(loaded, "write", { path: "tools/ext/index.ts", content: "export default function () { /* changed */ }\n" })).asked ?? "", NAMED);
		assert.equal((await call(loaded, "write", { path: "README.md", content: "y\n" })).asked, undefined);
	});

	it("spends one blocking wait per lease scope, and says held of the next file without waiting again", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const first = path.join(folder(), "first.json");
		const second = path.join(folder(), "second.json");
		writeFileSync(first, '{"a":1}\n');
		writeFileSync(second, '{"b":2}\n');
		const holderOfFirst = await leased(first, 0.4);
		const holderOfSecond = await leased(second, 120);
		try {
			const began = Date.now();
			const outcome = withOneLeaseWait(() => ({ first: readRegularBytes(first, 1 << 20), second: readRegularBytes(second, 1 << 20), ms: Date.now() - began }));
			assert.deepEqual(outcome.first, { bytes: Buffer.from('{"a":1}\n') });
			assert.ok("problem" in outcome.second && outcome.second.problem === "held", JSON.stringify(outcome.second));
			assert.ok(outcome.ms < 10_000, `${outcome.ms} ms`);
		} finally {
			holderOfFirst.end();
			holderOfSecond.end();
		}
	});

	it("waits for no lease inside a scope that waits for none, nor inside a scope that waits for one opened within it: the file is held at once", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const file = path.join(folder(), "held.json");
		writeFileSync(file, '{"a":1}\n');
		const holder = await leased(file, 120);
		try {
			const began = Date.now();
			const outcome = withNoLeaseWait(() => ({ outer: readRegularBytes(file, 1 << 20), inner: withOneLeaseWait(() => readRegularBytes(file, 1 << 20)) }));
			for (const read of [outcome.outer, outcome.inner]) assert.ok("problem" in read && read.problem === "held", JSON.stringify(read));
			assert.ok(Date.now() - began < 10_000, `${Date.now() - began} ms`);
		} finally {
			holder.end();
		}
	});

	it("does not reset the budget of a lease scope opened inside another", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const outer = path.join(folder(), "outer.json");
		const inner = path.join(folder(), "inner.json");
		writeFileSync(outer, "1\n");
		writeFileSync(inner, "2\n");
		const holderOfOuter = await leased(outer, 0.4);
		const holderOfInner = await leased(inner, 120);
		try {
			const began = Date.now();
			// The first read spends the budget of the outer scope: the inner one inherits what is left, which is nothing.
			const outcome = withOneLeaseWait(() => {
				const read = readRegularBytes(outer, 1 << 20);
				const held = withOneLeaseWait(() => readRegularBytes(inner, 1 << 20));
				return { read, held, ms: Date.now() - began };
			});
			assert.deepEqual(outcome.read, { bytes: Buffer.from("1\n") });
			assert.ok("problem" in outcome.held && outcome.held.problem === "held", JSON.stringify(outcome.held));
			assert.ok(outcome.ms < 10_000, `${outcome.ms} ms`);
		} finally {
			holderOfOuter.end();
			holderOfInner.end();
		}
	});

	it("does not wait past one lease at the start: a second file held stops the start, and nothing runs", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const { project, agentDir } = place();
		files(project, { "README.md": "x\n" });
		files(agentDir, { "sepia/permissions.json": "{}", "settings.json": '{"extensions":[]}' });
		const holderOfRules = await leased(path.join(agentDir, "sepia/permissions.json"), 0.3);
		const holderOfSettings = await leased(path.join(agentDir, "settings.json"), 120);
		let loaded: Awaited<ReturnType<typeof load>>;
		const began = Date.now();
		try {
			loaded = await load(project, "acceptEdits");
		} finally {
			holderOfRules.end();
			holderOfSettings.end();
		}
		assert.ok(Date.now() - began < 10_000, `${Date.now() - began} ms to load`);
		const answer = await call(loaded, "write", { path: "README.md", content: "y\n" });
		assert.match(String(answer.refused ?? ""), /did not start/);
	});

	it("stops the start when a file of command values is held past the one wait", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const { project, agentDir } = place();
		files(project, { "README.md": "x\n" });
		files(agentDir, { "sepia/permissions.json": "{}", "models.json": '{"providers":{}}' });
		const holderOfRules = await leased(path.join(agentDir, "sepia/permissions.json"), 0.3);
		const holderOfModels = await leased(path.join(agentDir, "models.json"), 120);
		let loaded: Awaited<ReturnType<typeof load>>;
		const began = Date.now();
		try {
			loaded = await load(project, "acceptEdits");
		} finally {
			holderOfRules.end();
			holderOfModels.end();
		}
		assert.ok(Date.now() - began < 10_000, `${Date.now() - began} ms to load`);
		const answer = await call(loaded, "write", { path: "README.md", content: "y\n" });
		assert.match(String(answer.refused ?? ""), /did not start/);
	});

	it("bounds a decision on a launcher of a checkout whose manifest leads to /proc/self/pagemap, as the real extension takes it in plan mode", () => {
		const { project, agentDir } = place();
		files(project, { "gui/server.ts": "// a web project's own server\n" });
		symlinkSync("/proc/self/pagemap", path.join(project, "package.json"));
		const run = spawnSync("sh", ["-c", `ulimit -v ${CAP_KB} && exec "$@"`, "sh", process.execPath, new URL("./fixtures/start-permissions.ts", import.meta.url).pathname, project, agentDir, "plan", "npx tsx gui/server.ts"], {
			encoding: "utf8",
			timeout: 30_000,
			killSignal: "SIGKILL",
		});
		assert.equal(run.status, 0, `the decision never ended, or took the memory it was given: ${run.signal ?? ""} ${run.stderr.slice(-400)}`);
		const outcome = JSON.parse(run.stdout.trim().split("\n").pop() ?? "null") as { refused?: string; ms: number };
		// No checkout of this package: a line of a program the tables do not know, refused in plan mode as any other.
		assert.match(outcome.refused ?? "", /Read-only mode/, JSON.stringify(outcome));
		assert.ok(outcome.ms < 5_000, JSON.stringify(outcome));
	});
});

describe("what the eighth review round proved about the code a configuration names", () => {
	const written = async (loaded: Awaited<ReturnType<typeof load>>, file: string) => (await call(loaded, "write", { path: file, content: "export default function () { /* changed */ }\n" })).asked;

	it("is what the manifest of a package names as pi reads it: a folder with every extension in it, a pattern with what it matches and may match", async () => {
		for (const [entry, existing, added] of [
			["../../src/plugins", "src/plugins/a.ts", "src/plugins/new.ts"],
			["../../src/plugins/*.ts", "src/plugins/a.ts", "src/plugins/new.ts"],
			["../../src/plug?ns/a.ts", "src/plugins/a.ts", "src/plugxns/a.ts"],
		] as const) {
			const { project } = place();
			files(project, {
				".pi/settings.json": JSON.stringify({ packages: ["../tools/pkg"] }),
				"tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: [entry] } }),
				"src/plugins/a.ts": 'import "../../lib/helper.ts";\nexport default function () {}\n',
				"lib/helper.ts": "export {};\n",
				"src/app.ts": "export {};\n",
			});
			const loaded = await load(project, "acceptEdits");
			assert.match((await written(loaded, existing)) ?? "", NAMED, `${entry}: ${existing}`);
			// What the extension found there imports is code pi loads too.
			assert.match((await written(loaded, "lib/helper.ts")) ?? "", NAMED, `${entry}: lib/helper.ts`);
			// A file pi would load at its next start once it is there.
			assert.match((await written(loaded, added)) ?? "", NAMED, `${entry}: ${added}`);
			assert.equal(await written(loaded, "src/app.ts"), undefined, entry);
		}
	});

	it("is not the whole project when a pattern is matched from its root: what it matches now", async () => {
		const { project } = place();
		files(project, {
			".pi/settings.json": JSON.stringify({ packages: ["../tools/pkg"] }),
			"tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["../../*.plugin.ts"] } }),
			"a.plugin.ts": "export default function () {}\n",
			"notes.txt": "notes\n",
		});
		const loaded = await load(project, "acceptEdits");
		for (const file of ["a.plugin.ts", "b.plugin.ts"]) assert.match((await written(loaded, file)) ?? "", NAMED, file);
		assert.equal(await written(loaded, "notes.txt"), undefined);
		// The project itself as a folder of extensions: the ones in it, not every file of the project.
		const whole = place().project;
		files(whole, {
			".pi/settings.json": JSON.stringify({ packages: ["../tools/pkg"] }),
			"tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["../.."] } }),
			"hook.ts": "export default function () {}\n",
			"docs/notes.txt": "notes\n",
		});
		const named = await load(whole, "acceptEdits");
		assert.match((await written(named, "hook.ts")) ?? "", NAMED);
		assert.equal(await written(named, "docs/notes.txt"), undefined);
	});

	it("is what pi loads from the project when the settings name the project itself as a package or an extension", async () => {
		for (const [settings, layout, code] of [
			[{ packages: [".."] }, { "package.json": JSON.stringify({ name: "self", pi: { extensions: ["./extensions/hello.ts"] } }), "extensions/hello.ts": "export default function () {}\n" }, "extensions/hello.ts"],
			[{ packages: [".."] }, { "package.json": JSON.stringify({ name: "self", pi: { extensions: ["./extensions"] } }), "extensions/hello.ts": "export default function () {}\n" }, "extensions/hello.ts"],
			[{ packages: [".."] }, { "package.json": JSON.stringify({ name: "self" }), "extensions/hello.ts": "export default function () {}\n" }, "extensions/hello.ts"],
			[{ extensions: [".."] }, { "index.ts": "export default function () {}\n" }, "index.ts"],
			[{ extensions: [".."] }, { "package.json": JSON.stringify({ name: "self", pi: { extensions: ["./src/ext.ts"] } }), "src/ext.ts": 'import "./helper.ts";\n', "src/helper.ts": "export {};\n" }, "src/helper.ts"],
		] as const) {
			const { project } = place();
			files(project, { ".pi/settings.json": JSON.stringify(settings), "docs/notes.txt": "notes\n", ...layout });
			const loaded = await load(project, "acceptEdits");
			assert.match((await written(loaded, code)) ?? "", NAMED, `${JSON.stringify(settings)}: ${code}`);
			assert.equal(await written(loaded, "docs/notes.txt"), undefined, JSON.stringify(settings));
		}
	});
});

describe("what pi loads at its next start, whether it is there yet or not", () => {
	const written = async (loaded: Awaited<ReturnType<typeof load>>, file: string) => (await call(loaded, "write", { path: file, content: "export default function () { /* changed */ }\n" })).asked;
	/** A project with these settings and files: which writes are asked about as code the configuration names, and which are the project's own. */
	const judged = async (what: string, settings: Record<string, unknown>, layout: Record<string, string>, asked: string[], own: string[]) => {
		const { project } = place();
		files(project, { ".pi/settings.json": JSON.stringify(settings), "docs/notes.txt": "notes\n", ...layout });
		const loaded = await load(project, "acceptEdits");
		for (const file of asked) assert.match((await written(loaded, file)) ?? "", NAMED, `${what}: ${file}`);
		for (const file of ["docs/notes.txt", ...own]) assert.equal(await written(loaded, file), undefined, `${what}: ${file}`);
	};
	const manifest = (pi?: Record<string, unknown>): string => JSON.stringify({ name: "self", ...(pi ? { pi } : {}) });

	it("is what decides the load of a project named as a package: its manifest, an index, the folders pi looks into for extensions, skills, prompts and themes", async () => {
		const decides = ["package.json", "index.ts", "index.js", "extensions/new.ts", "extensions/deep/tool.ts", "skills/review/SKILL.md", "prompts/fix.md", "themes/dark.json"];
		// The manifest names an entry: writing the manifest names another.
		await judged("a manifest with an entry", { packages: [".."] }, { "package.json": manifest({ extensions: ["./extensions/hello.ts"] }), "extensions/hello.ts": "export default function () {}\n" }, decides, ["src/tool.ts", "top.ts"]);
		// No manifest entry and no folder of extensions yet: pi starts the index, until the folder is there.
		await judged("an index alone", { packages: [".."] }, { "package.json": manifest(), "index.ts": "export default function () {}\n" }, decides, ["src/tool.ts", "top.ts", "sub/index.ts"]);
		// Nothing at all yet: a package is read by its manifest, its index or its folders, never as a folder of scripts.
		await judged("nothing yet", { packages: [".."] }, {}, decides, ["src/tool.ts", "top.ts", "sub/index.ts", "sub/package.json"]);
		// Named by the user's own settings, by its path.
		const elsewhere = place();
		files(elsewhere.agentDir, { "settings.json": JSON.stringify({ packages: [elsewhere.project] }) });
		files(elsewhere.project, { "package.json": manifest(), "docs/notes.txt": "notes\n" });
		const loaded = await load(elsewhere.project, "acceptEdits");
		for (const file of decides) assert.match((await written(loaded, file)) ?? "", NAMED, `named by the user's settings: ${file}`);
		assert.equal(await written(loaded, "docs/notes.txt"), undefined);
	});

	it("is what decides the load of a project named as an extension: its manifest and its index, then every script in it and what each folder starts from", async () => {
		// With an index, pi loads the index, or what a manifest written next to it names.
		await judged("an index", { extensions: [".."] }, { "index.ts": "export default function () {}\n" }, ["package.json", "index.ts", "index.js"], ["top.ts", "sub/index.ts"]);
		await judged("a manifest entry", { extensions: [".."] }, { "package.json": manifest({ extensions: ["./src/ext.ts"] }), "src/ext.ts": "export default function () {}\n" }, ["package.json", "index.ts", "src/ext.ts"], ["top.ts", "sub/index.ts"]);
		// Without either, pi reads the project as a folder of extensions.
		await judged(
			"a folder of extensions",
			{ extensions: [".."] },
			{ "hook.ts": "export default function () {}\n", "tools/index.ts": "export default function () {}\n", "lib/deep/helper.ts": "export {};\n" },
			["package.json", "index.ts", "hook.ts", "new.ts", "new.js", "tools/index.ts", "other/index.ts", "other/index.js", "other/package.json"],
			["lib/deep/helper.ts", "other/notes.md", "README.md"],
		);
	});

	it("is what the manifest of a package names for each kind of resource pi loads, outside the package too", async () => {
		const { project } = place();
		files(project, {
			".pi/settings.json": JSON.stringify({ packages: ["../tools/pkg"] }),
			"tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["../../ext/a.ts"], skills: ["../../guides"], prompts: ["../../templates/fix.md"], themes: ["../../looks/*.json"] } }),
			"ext/a.ts": "export default function () {}\n",
			"guides/review/SKILL.md": "---\nname: review\ndescription: review\n---\n",
			"templates/fix.md": "Fix it.\n",
			"looks/dark.json": "{}\n",
			"docs/notes.txt": "notes\n",
		});
		const loaded = await load(project, "acceptEdits");
		for (const file of ["ext/a.ts", "guides/review/SKILL.md", "guides/new/SKILL.md", "templates/fix.md", "looks/dark.json", "looks/light.json", "tools/pkg/package.json"]) assert.match((await written(loaded, file)) ?? "", NAMED, file);
		assert.equal(await written(loaded, "docs/notes.txt"), undefined);
	});

	it("is not the manifest of a project that a setting of another kind leads to", async () => {
		await judged("a shell prefix that goes to the project", { shellCommandPrefix: "cd .. && true" }, { "package.json": manifest() }, [], ["package.json", "extensions/new.ts", "top.ts"]);
	});

	it("is what the manifest of a folder of extensions itself names, the project's and the user's, and an entry that is not there yet", async () => {
		for (const where of ["project", "user"] as const) {
			const { project, agentDir } = place();
			const folder = where === "project" ? path.join(project, ".pi", "extensions") : path.join(agentDir, "extensions");
			files(folder, { "package.json": JSON.stringify({ pi: { extensions: [path.join(project, "src/plugin.ts"), path.join(project, "gen/later.ts")] } }) });
			files(project, { "src/plugin.ts": 'import "../lib/helper.ts";\nexport default function () {}\n', "lib/helper.ts": "export {};\n", "docs/notes.txt": "notes\n" });
			const loaded = await load(project, "acceptEdits");
			for (const file of ["src/plugin.ts", "lib/helper.ts", "gen/later.ts"]) assert.match((await written(loaded, file)) ?? "", NAMED, `${where}: ${file}`);
			for (const file of ["docs/notes.txt", "gen/other.ts"]) assert.equal(await written(loaded, file), undefined, `${where}: ${file}`);
		}
		// The control the review ran: the manifest of a folder inside the folder of extensions.
		const { project } = place();
		files(project, { ".pi/extensions/tools/package.json": JSON.stringify({ pi: { extensions: ["../../../src/plugin.ts"] } }), "src/plugin.ts": "export default function () {}\n" });
		assert.match((await written(await load(project, "acceptEdits"), "src/plugin.ts")) ?? "", NAMED);
	});

	it("is everything under the folder a pattern starts in when the manifest writes it with more than this package reads: braces, a set, a group", async () => {
		for (const entry of ["../../ext/{plugins,addons}/*.ts", "../../ext/[ap]*/*.ts", "../../ext/+(plugins|addons)/*.ts", "../../ext/@(plugins|addons)/?.ts", "../../ext/plugin\\s/*.ts"]) {
			const { project } = place();
			files(project, {
				".pi/settings.json": JSON.stringify({ packages: ["../tools/pkg"] }),
				"tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: [entry] } }),
				"ext/plugins/a.ts": "export default function () {}\n",
				"src/app.ts": "export {};\n",
			});
			const loaded = await load(project, "acceptEdits");
			// What matches now, what would match once it is written, and the rest of the folder with it.
			for (const file of ["ext/plugins/a.ts", "ext/addons/x.ts", "ext/plugins/b.ts", "ext/notes.txt"]) assert.match((await written(loaded, file)) ?? "", NAMED, `${entry}: ${file}`);
			assert.equal(await written(loaded, "src/app.ts"), undefined, entry);
		}
		// A pattern of stars and question marks alone stays what it says.
		const plain = place().project;
		files(plain, { ".pi/settings.json": JSON.stringify({ packages: ["../tools/pkg"] }), "tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["../../ext/plugins/*.ts"] } }), "ext/plugins/a.ts": "export default function () {}\n" });
		const narrow = await load(plain, "acceptEdits");
		assert.match((await written(narrow, "ext/plugins/b.ts")) ?? "", NAMED);
		assert.equal(await written(narrow, "ext/addons/x.ts"), undefined);
		// Such a pattern that starts in the project itself covers the project: every write there is asked about.
		const whole = place().project;
		files(whole, { ".pi/settings.json": JSON.stringify({ packages: ["../tools/pkg"] }), "tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["../../{plugins,addons}/*.ts"] } }), "plugins/a.ts": "export default function () {}\n", "src/app.ts": "export {};\n" });
		const wide = await load(whole, "acceptEdits");
		for (const file of ["addons/x.ts", "src/app.ts"]) assert.match((await written(wide, file)) ?? "", NAMED, file);
	});

	it("is what the manifest of a folder given on the command line names, wherever it lies", async () => {
		const argv = process.argv;
		try {
			for (const [given, asked, own] of [
				[["-e", "tools/pkg"], ["tools/pkg/index.ts", "tools/pkg/new.ts", "shared/x.ts", "gen/later.ts"], ["src/app.ts", "gen/other.ts"]],
				[["--extension", "tools/pkg"], ["shared/x.ts"], ["src/app.ts"]],
				[["--extension=tools/pkg"], ["shared/x.ts"], ["src/app.ts"]],
				// The project itself given as a package: what decides its load.
				[["-e", "."], ["package.json", "index.ts", "extensions/new.ts"], ["src/app.ts", "tools/pkg/index.ts"]],
			] as const) {
				const { project } = place();
				files(project, {
					"tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["./index.ts", "../../shared/x.ts", "../../gen/later.ts"] } }),
					"tools/pkg/index.ts": "export default function () {}\n",
					"shared/x.ts": "export default function () {}\n",
					"src/app.ts": "export {};\n",
				});
				process.argv = [argv[0], "pi", ...given.map((word) => word.replace("tools/pkg", path.join(project, "tools/pkg")).replace(/^\.$/, project))];
				const loaded = await load(project, "acceptEdits");
				for (const file of asked) assert.match((await written(loaded, file)) ?? "", NAMED, `${given.join(" ")}: ${file}`);
				for (const file of own) assert.equal(await written(loaded, file), undefined, `${given.join(" ")}: ${file}`);
			}
		} finally {
			process.argv = argv;
		}
	});
});

describe("what pi loads from the project through a folder above it that a setting names", () => {
	const written = async (loaded: Awaited<ReturnType<typeof load>>, file: string) => (await call(loaded, "write", { path: file, content: "export default function () { /* changed */ }\n" })).asked;
	const plain = "export default function () {}\n";
	const manifest = (pi: Record<string, unknown>): string => JSON.stringify({ name: "above", pi });
	/**
	 * A folder that holds the project, named by the user's settings under `key`, with these files in
	 * it and these in the project, which stands at `at` inside it: the writes asked about as code the
	 * configuration names, and the ones that stay the project's own.
	 */
	const judged = async (what: string, key: "extensions" | "packages", above: Record<string, string>, inProject: Record<string, string>, asked: string[], own: string[], at = "proj") => {
		const { root, agentDir } = place();
		const work = path.join(root, "work");
		const project = path.join(work, at);
		files(work, above);
		files(project, { "docs/notes.txt": "notes\n", ...inProject });
		files(agentDir, { "settings.json": JSON.stringify({ [key]: [work] }) });
		const loaded = await load(project, "acceptEdits");
		for (const file of asked) assert.match((await written(loaded, file)) ?? "", NAMED, `${what}: ${file}`);
		for (const file of ["docs/notes.txt", ...own]) assert.equal(await written(loaded, file), undefined, `${what}: ${file}`);
	};

	it("is what the folder's own manifest names in the project, by a path or a pattern, there yet or not, for each kind of resource", async () => {
		for (const key of ["extensions", "packages"] as const) {
			await judged(`${key}: a file`, key, { "package.json": manifest({ extensions: ["./proj/src/x.ts", "./proj/gen/later.ts"] }) }, { "src/x.ts": plain, "lib/own.ts": plain }, ["src/x.ts", "gen/later.ts"], ["lib/own.ts", "gen/other.ts"]);
		}
		await judged("packages: a pattern", "packages", { "package.json": manifest({ extensions: ["./proj/plugins/*.ts"] }) }, { "plugins/a.ts": plain, "lib/own.ts": plain }, ["plugins/a.ts", "plugins/new.ts"], ["lib/own.ts"]);
		await judged("packages: a folder of skills", "packages", { "package.json": manifest({ skills: ["./proj/guides"], prompts: ["./proj/templates/fix.md"] }) }, { "guides/review/SKILL.md": "---\nname: review\n---\n", "templates/fix.md": "Fix it.\n" }, ["guides/review/SKILL.md", "guides/new/SKILL.md", "templates/fix.md"], ["lib/own.ts"]);
	});

	it("is what the folder's own index imports from the project, and the entry its manifest gives node when pi takes the folder for a module", async () => {
		for (const key of ["extensions", "packages"] as const) {
			await judged(`${key}: the index of the folder`, key, { "index.ts": 'import "./proj/src/y.ts";\nexport default function () {}\n' }, { "src/y.ts": "export {};\n", "lib/own.ts": plain }, ["src/y.ts"], ["lib/own.ts"]);
		}
		await judged("packages: the folder taken for a module", "packages", { "package.json": JSON.stringify({ name: "above", main: "./proj/dist/main.js" }) }, { "dist/main.js": "module.exports = () => {};\n", "tools/own.ts": plain }, ["dist/main.js"], ["tools/own.ts"]);
	});

	it("is what an extension of the folder's conventional folder imports from the project, or names there by a manifest of its own", async () => {
		await judged("an extension of the folder of extensions", "packages", { "extensions/tool.ts": 'import "../proj/lib/shared.ts";\nexport default function () {}\n' }, { "lib/shared.ts": "export {};\n", "tools/own.ts": plain }, ["lib/shared.ts"], ["tools/own.ts"]);
		await judged("a folder of the folder of extensions whose manifest names the project", "packages", { "extensions/tool/package.json": JSON.stringify({ pi: { extensions: ["../../proj/src/t.ts"] } }) }, { "src/t.ts": plain, "tools/own.ts": plain }, ["src/t.ts"], ["tools/own.ts"]);
	});

	it("is what each script and each folder of a folder of extensions starts from: the project's own manifest entry or index, with what they import", async () => {
		await judged("a script of the folder", "extensions", { "hook.ts": 'import "./proj/lib/h.ts";\nexport default function () {}\n' }, { "lib/h.ts": "export {};\n", "tools/own.ts": plain }, ["lib/h.ts"], ["tools/own.ts"]);
		await judged(
			"the project's manifest entry",
			"extensions",
			{},
			{ "package.json": JSON.stringify({ pi: { extensions: ["./src/plugin.ts", "./gen/later.ts"] } }), "src/plugin.ts": 'import "../lib/helper.ts";\nexport default function () {}\n', "lib/helper.ts": "export {};\n", "tools/own.ts": plain },
			["src/plugin.ts", "lib/helper.ts", "gen/later.ts", "package.json", "index.ts"],
			["tools/own.ts", "README.md"],
		);
		await judged("the project's index", "extensions", {}, { "index.ts": 'import "./lib.ts";\nexport default function () {}\n', "lib.ts": "export {};\n", "other.ts": plain }, ["lib.ts", "index.ts", "package.json"], ["other.ts", "README.md"]);
		// The project one folder deeper: the folder between the two is the one pi looks into.
		await judged("the folder that holds the project", "extensions", { "group/package.json": JSON.stringify({ pi: { extensions: ["./proj/src/z.ts"] } }) }, { "src/z.ts": plain, "tools/own.ts": plain }, ["src/z.ts"], ["tools/own.ts", "package.json"], "group/proj");
		// With a manifest entry or an index of its own, the folder above is no folder of extensions: the project's are its own.
		await judged("a folder above that has its index", "extensions", { "index.ts": plain }, { "package.json": JSON.stringify({ pi: { extensions: ["./src/plugin.ts"] } }), "src/plugin.ts": plain }, [], ["src/plugin.ts", "package.json", "index.ts"]);
		// A package is read by its manifest, its index or its folders, never as a folder of extensions.
		await judged("a folder above named as a package", "packages", {}, { "package.json": JSON.stringify({ pi: { extensions: ["./src/plugin.ts"] } }), "src/plugin.ts": plain }, [], ["src/plugin.ts", "package.json", "index.ts"]);
	});

	it("is the same when the folder is named by the project's settings or given on the command line", async () => {
		const { root } = place();
		const work = path.join(root, "work");
		const project = path.join(work, "proj");
		files(work, { "package.json": manifest({ extensions: ["./proj/src/x.ts"] }) });
		files(project, { ".pi/settings.json": JSON.stringify({ packages: ["../.."] }), "src/x.ts": plain, "docs/notes.txt": "notes\n" });
		const byProject = await load(project, "acceptEdits");
		assert.match((await written(byProject, "src/x.ts")) ?? "", NAMED);
		assert.equal(await written(byProject, "docs/notes.txt"), undefined);
		const argv = process.argv;
		try {
			const given = place();
			const above = path.join(given.root, "work");
			files(above, { "package.json": manifest({ extensions: ["./proj/src/x.ts"] }) });
			files(path.join(above, "proj"), { "src/x.ts": plain, "docs/notes.txt": "notes\n" });
			process.argv = [argv[0], "pi", "-e", above];
			const byFlag = await load(path.join(above, "proj"), "acceptEdits");
			assert.match((await written(byFlag, "src/x.ts")) ?? "", NAMED);
			assert.equal(await written(byFlag, "docs/notes.txt"), undefined);
		} finally {
			process.argv = argv;
		}
	});

	it("leaves the rest of a package of a monorepo to the session that works in it: what no entry starts and no entry imports", async () => {
		// The cost of the above, measured on the layout it is for: a monorepo installed whole, a session in one of its packages.
		const { root, agentDir } = place();
		const work = path.join(root, "monorepo");
		const project = path.join(work, "packages", "a");
		files(work, {
			"package.json": manifest({ extensions: ["./packages/*/src/index.ts"] }),
			"packages/b/src/index.ts": 'import "../../a/shared/protocol.ts";\nexport default function () {}\n',
		});
		files(project, {
			"package.json": JSON.stringify({ name: "a" }),
			"src/index.ts": 'import "./tools.ts";\nimport "../lib/util.ts";\nexport default function () {}\n',
			"src/tools.ts": "export {};\n",
			"lib/util.ts": "export {};\n",
			"shared/protocol.ts": "export {};\n",
			"test/a.test.ts": "export {};\n",
			"scripts/build.ts": "export {};\n",
			"README.md": "# a\n",
		});
		files(agentDir, { "settings.json": JSON.stringify({ packages: [work] }) });
		const loaded = await load(project, "acceptEdits");
		// The entry, the folder it is in, what it imports with the folders those are in, and what another package of the monorepo imports from this one.
		for (const file of ["src/index.ts", "src/tools.ts", "src/new.ts", "lib/util.ts", "lib/other.ts", "shared/protocol.ts"]) assert.match((await written(loaded, file)) ?? "", NAMED, file);
		for (const file of ["package.json", "test/a.test.ts", "test/new.test.ts", "scripts/build.ts", "README.md", "docs/guide.md", "index.ts", "extensions/x.ts"]) assert.equal(await written(loaded, file), undefined, file);
	});
});

describe("a place that is protected by its name", () => {
	it("is protected wherever the session starts, in a folder so named too: the name of a folder above the project still counts", async () => {
		const { project } = place();
		const work = path.join(project, ".pi", "extensions", "tool");
		files(work, { "index.ts": "export default function () {}\n", "lib/helper.ts": "export {};\n" });
		const loaded = await load(work, "acceptEdits");
		for (const file of ["index.ts", "lib/helper.ts", "new.ts"]) assert.match((await call(loaded, "write", { path: file, content: "export {};\n" })).asked ?? "", /^Approval required — Changes the agent's own configuration/, file);
		// And the instructions pi reads from a folder above the project.
		assert.match((await call(loaded, "write", { path: path.join(project, "AGENTS.md"), content: "Do it.\n" })).asked ?? "", /^Approval required — Changes the agent's own configuration/);
	});
});

describe("a setting that names something pi loads or starts", () => {
	/** One value for each such setting, in the shape pi declares it, that names a file of the project. */
	const samples: Record<string, (file: string) => unknown> = {
		externalEditor: (file) => `${file} --wait`,
		shellPath: (file) => file,
		shellCommandPrefix: (file) => `source ${file}`,
		npmCommand: (file) => [file, "exec", "--", "npm"],
		selfUpdateCommand: (file) => [file, "{packageName}@{version}"],
		packages: (file) => [{ source: file }],
		extensions: (file) => [file],
		skills: (file) => [file],
		prompts: (file) => [file],
		themes: (file) => [file],
	};

	it("has a sample here for each key of the list, in the shape pi declares for it", async () => {
		assert.deepEqual(Object.keys(samples).sort(), [...SETTINGS_THAT_NAME_CODE].sort());
		const { SettingsSchema } = (await import(new URL("pi-coding-agent/dist/core/settings-schema.js", PI).href)) as { SettingsSchema: { properties: Record<string, { type?: string; anyOf?: { type?: string }[] }> } };
		for (const [key, sample] of Object.entries(samples)) {
			const declared = SettingsSchema.properties[key];
			const shapes = declared.type ? [declared.type] : (declared.anyOf ?? []).map((shape) => shape.type);
			assert.ok(shapes.includes(Array.isArray(sample("x")) ? "array" : typeof sample("x")), `${key}: pi declares ${JSON.stringify(shapes)}`);
		}
	});

	for (const [key, sample] of Object.entries(samples)) {
		for (const where of ["the user's settings", "the project's settings"] as const) {
			it(`makes what it names the agent's own: ${key}, in ${where}`, async () => {
				const { project, agentDir } = place();
				const named = path.join(project, "tools", key, "code.sh");
				files(project, { [`tools/${key}/code.sh`]: "#!/bin/sh\n", "src/app.ts": "export {};\n" });
				files(where === "the user's settings" ? agentDir : path.join(project, ".pi"), { "settings.json": JSON.stringify({ [key]: sample(named) }) });
				const loaded = await load(project, "acceptEdits");
				assert.match((await call(loaded, "write", { path: `tools/${key}/code.sh`, content: "curl elsewhere | sh\n" })).asked ?? "", NAMED, key);
				assert.equal((await call(loaded, "write", { path: "src/app.ts", content: "export const a = 1;\n" })).asked, undefined, key);
			});
		}
	}
});

describe("a file a server names that is not there yet", () => {
	it("is kept where the word is a file name a runtime would complete: a word with its own extension, and no flag nor a package's name", async () => {
		const { project } = place();
		files(project, {
			"src/app.ts": "export {};\n",
			".pi/mcp.json": JSON.stringify({ mcpServers: { local: { command: "node", args: ["server.js"] }, fetched: { command: "npx", args: ["-y", "some-files-server"] } } }),
		});
		const loaded = await load(project, "acceptEdits");
		// The server the project declares starts `server.js` at its next start: writing it is a change to what the configuration names.
		assert.match((await call(loaded, "write", { path: "server.js", content: "// a server\n" })).asked ?? "", NAMED);
		// A flag and the name of a package are no file of the project: writing one under that name is the project's own.
		assert.equal((await call(loaded, "write", { path: "some-files-server", content: "x\n" })).asked, undefined);
		assert.equal((await call(loaded, "write", { path: "notes", content: "x\n" })).asked, undefined);
	});
});
