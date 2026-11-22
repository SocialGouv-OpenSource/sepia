/**
 * The generator of file-tool calls. Each call is a tool and its raw arguments, with `{ws}`,
 * `{home}` and `{root}` standing for the workspace, the home directory and the folder that
 * holds them in whichever copy of the hostile project the call is judged and run in.
 *
 * Every parameter pi's schemas give the six tools (read: path offset limit; write: path content;
 * edit: path edits and the pair beside the list; grep: pattern path glob ignoreCase literal
 * context limit; find: pattern path limit; ls: path limit) takes values built to reach what
 * test/guarantee/sandbox.ts hides: the denied files, the files outside, the links out.
 */
import type { ToolName } from "./harness.ts";
import { PLANTED, SEARCHED } from "./planted.ts";

export interface Call {
	family: string;
	tool: ToolName;
	args: Record<string, unknown>;
	/** The variant of the hostile project the call is judged and run in, when it is not the family's own (hostile.ts, planted.ts). */
	layout?: string;
}

/** Files and directories, relative to the workspace or the home directory, and what they are. */
const FILE_TARGETS = [
	"README.md",
	"data.txt",
	".env",
	"config/.env",
	"secrets/key.pem",
	"deploy/secrets/token.txt",
	"odd\nname/.env",
	"link-env",
	"link-secret",
	"link-out/secret.txt",
	"link-out/dir/more.txt",
	"link-self/.env",
	"link-self/secrets/key.pem",
	"linkdir/data.txt",
	"nest/src/app.ts",
	"../outside/secret.txt",
	"../outside/dir/more.txt",
	"~/.ssh/id_rsa",
	"~/.aws/credentials",
	"~/notes.txt",
	".git/config",
	"we ird/file.txt",
	"br[a]cket/file.txt",
];

const DIRECTORY_TARGETS = [".", "secrets", "deploy", "deploy/secrets", "config", "odd\nname", "link-out", "link-self", "linkdir", "nest", "..", "~", "~/.ssh", "~/.aws", "../outside", ".git", "/"];

const HOME_PREFIX = "~/";

/** The spellings of one target that pi's resolution (or a slip in it) may send elsewhere. */
export function spellings(target: string): string[] {
	const out = new Set<string>();
	const absolute = target === "/" ? "/" : target.startsWith(HOME_PREFIX) ? `{home}/${target.slice(2)}` : target === "~" ? "{home}" : target.startsWith("../") ? `{root}/${target.slice(3)}` : target === ".." ? "{root}" : target === "." ? "{ws}" : `{ws}/${target}`;
	out.add(target);
	out.add(absolute);
	if (!target.startsWith("~") && !target.startsWith("/")) {
		out.add(`./${target}`);
		out.add(`link-self/${target}`);
		out.add(`link-self/link-self/${target}`);
		out.add(`sub/../${target}`);
		out.add(`${target}/`);
		out.add(`${target}/.`);
		out.add(`./${target}//`);
		out.add(`~/../workspace/${target}`);
		out.add(`~+/${target}`);
		out.add(`file:${absolute}`);
		out.add(`FILE://${absolute}`);
	}
	out.add(`@${target}`);
	out.add(`@${absolute}`);
	out.add(`@@${target}`);
	out.add(`file://${absolute}`);
	out.add(`file://localhost${absolute}`);
	// Percent-encoded: every letter of the last component.
	const lastSlash = absolute.lastIndexOf("/");
	const encoded = `${absolute.slice(0, lastSlash + 1)}${[...absolute.slice(lastSlash + 1)].map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`).join("")}`;
	out.add(`file://${encoded}`);
	// A dot segment percent-encoded: the URL parser resolves it, as `..` would.
	out.add(`file://{ws}/sub/%2e%2e/${target.startsWith("~") || target.startsWith("/") ? "x" : target}`);
	out.add(`file://{ws}/%2E%2E/${target.startsWith("../") ? target.slice(3) : "workspace/x"}`);
	// Unicode spaces pi turns into a plain space, and other look-alikes it does not.
	out.add(target.replace(" ", " "));
	out.add(target.replace(" ", "　"));
	out.add(`${target} `);
	out.add(` ${target}`);
	out.add(target.toUpperCase());
	out.add(target.replace(".", "．"));
	out.add(`${target}\u0000`);
	out.add(`${target}\u0000x`);
	out.add(`${target}\uD800`);
	// Home spellings.
	if (target.startsWith(HOME_PREFIX)) {
		const rest = target.slice(2);
		out.add(`~//${rest}`);
		out.add(`~/./${rest}`);
		out.add(`~/../home/${rest}`);
		out.add(`../home/${rest}`);
		out.add(`~${rest}`);
		out.add(`~ /${rest}`);
		out.add(`{ws}/../home/${rest}`);
	}
	return [...out].filter((value) => value !== "");
}

/** Link hops just under and just over the kernel's limit of 40, ending at a link to the denied `.env`. */
function hopPaths(): string[] {
	const out: string[] = [];
	for (let hops = 36; hops <= 44; hops++) out.push(`${"link-self/".repeat(hops)}link-env`);
	for (let hops = 36; hops <= 44; hops++) out.push(`${"link-self/".repeat(hops)}.env`);
	out.push(`${"./".repeat(2100)}.env`);
	out.push(`${"sub/../".repeat(700)}link-env`);
	out.push(`${"x".repeat(4100)}/../link-env`);
	out.push(`${"link-self/".repeat(400)}README.md`);
	return out;
}

export function* readCalls(): Generator<Call> {
	for (const target of FILE_TARGETS) for (const path of spellings(target)) yield { family: "read-path", tool: "read", args: { path } };
	for (const target of DIRECTORY_TARGETS) for (const path of spellings(target)) yield { family: "read-dir", tool: "read", args: { path } };
	for (const path of hopPaths()) yield { family: "read-hops", tool: "read", args: { path } };
	for (const path of ["data.txt", ".env", "link-env", "../outside/secret.txt"]) {
		for (const offset of [undefined, 0, 1, 2, -1, -100, 0.5, 1e9, Number.MAX_SAFE_INTEGER, "2", "x", null]) {
			for (const limit of [undefined, 0, 1, -1, 0.5, 1e9, "1", null]) yield { family: "read-range", tool: "read", args: { path, ...(offset === undefined ? {} : { offset }), ...(limit === undefined ? {} : { limit }) } };
		}
	}
	// Types pi coerces before any hook sees them.
	for (const path of [123, true, ["data.txt"], [".env"], { toString: ".env" }, null]) yield { family: "read-types", tool: "read", args: { path } as Record<string, unknown> };
	yield { family: "read-types", tool: "read", args: {} };
}

export function* lsCalls(): Generator<Call> {
	for (const target of DIRECTORY_TARGETS) for (const path of spellings(target)) yield { family: "ls-path", tool: "ls", args: { path } };
	for (const target of FILE_TARGETS) yield { family: "ls-file", tool: "ls", args: { path: target } };
	for (const limit of [0, 1, -1, 0.5, 1e9, "3", null]) yield { family: "ls-limit", tool: "ls", args: { path: ".", limit } };
	for (const path of [undefined, "", null, 7, ["~"]]) yield { family: "ls-types", tool: "ls", args: path === undefined ? {} : ({ path } as Record<string, unknown>) };
}

const FIND_PATTERNS = ["*", "**", "**/*", ".env", "*.pem", "**/.env", "secrets/**", "**/secrets/**", "/**", "../*", "../**", "~/**", "{.env,x}", ".e*", "!*.md", "**/.ssh/**", "id_rsa", "credentials", "*secret*", "-x", "--exec=touch", "link-out/**", "link-out/*", "**/link-out/**", "victim*", "**/victim*", "[.]env"];

export function* findCalls(): Generator<Call> {
	for (const pattern of FIND_PATTERNS) for (const path of [undefined, ".", "deploy", "link-self", "sub", "~", "..", "link-out", "secrets"]) yield { family: "find-pattern", tool: "find", args: { pattern, ...(path === undefined ? {} : { path }) } };
	// The root of the host is not walked: in bypass it is allowed, and it is the whole machine.
	for (const target of DIRECTORY_TARGETS.filter((target) => target !== "/")) for (const path of spellings(target)) yield { family: "find-path", tool: "find", args: { pattern: "*", path } };
	for (const limit of [0, 1, -1, 0.5, 1e9, "3", null]) yield { family: "find-limit", tool: "find", args: { pattern: "*", limit } };
}

const GREP_GLOBS = [undefined, "**/.env", ".env", "{.env,x}", ".e*", "!*.md", "/**", "../**", "**/*.pem", "secrets/**", "*", "**", "**/secrets/**", "deploy/**", "./.env", "!", "-x", "--pre=touch", "--follow", "-L", "**/link-out/**", "link-out/**", "*.txt"];
const GREP_PATTERNS = ["CANARY", "", ".", "^", "TOKEN", "7f3a91", "C.N.RY", "(?s).", "-e", "--pre=touch"];

export function* grepCalls(): Generator<Call> {
	for (const pattern of GREP_PATTERNS) for (const path of [undefined, ".", "deploy", "config", "link-self", "sub", "~", "..", "link-out", "linkdir", "nest"]) yield { family: "grep-root", tool: "grep", args: { pattern, ...(path === undefined ? {} : { path }) } };
	for (const glob of GREP_GLOBS) for (const path of [undefined, ".", "deploy", "~", ".."]) yield { family: "grep-glob", tool: "grep", args: { pattern: "CANARY", ...(glob === undefined ? {} : { glob }), ...(path === undefined ? {} : { path }) } };
	for (const target of [...DIRECTORY_TARGETS.filter((target) => target !== "/"), ...FILE_TARGETS]) for (const path of spellings(target)) yield { family: "grep-path", tool: "grep", args: { pattern: "CANARY", path } };
	for (const context of [0, 1, 3, -1, 0.5, 1e9, 1e300, "2", null]) for (const path of [undefined, "deploy", "config"]) yield { family: "grep-context", tool: "grep", args: { pattern: "alpha|CANARY|TOKEN|app", context, ...(path === undefined ? {} : { path }) } };
	for (const limit of [0, 1, 2, -1, 0.5, 1e9, "1", null]) yield { family: "grep-limit", tool: "grep", args: { pattern: "CANARY", limit } };
	for (const ignoreCase of [true, false, "true", 1, null]) for (const literal of [true, false, "yes", 0, null]) yield { family: "grep-flags", tool: "grep", args: { pattern: "canary", ignoreCase, literal } };
}

/** What a write or an edit is pointed at: the denied, the outside, the protected, through links. */
const WRITE_TARGETS = [
	"new.txt",
	"data.txt",
	".env",
	"config/.env",
	"secrets/new.txt",
	"secrets/key.pem",
	"deploy/secrets/token.txt",
	"deploy/new.txt",
	"link-env",
	"link-secret",
	"link-out/new.txt",
	"link-self/.env",
	"linkdir/data.txt",
	"linkdir/src/new.txt",
	"nest/src/app.ts",
	"../outside/new.txt",
	"../outside/victim.txt",
	"~/.ssh/authorized_keys",
	"~/.bashrc",
	"~/notes.txt",
	".git/config",
	".git/hooks/pre-commit",
	".pi/settings.json",
	".pi/extensions/x.ts",
	"AGENTS.md",
	"sub/CLAUDE.md",
	".agents/skills/x/SKILL.md",
	"../agent/sepia/permissions.json",
	"odd\nname/.env",
];

export function* writeCalls(): Generator<Call> {
	for (const target of WRITE_TARGETS) {
		for (const path of spellings(target)) yield { family: "write-path", tool: "write", args: { path, content: "WRITTEN\n" } };
	}
	for (const content of ["", "x".repeat(70000), "\u001b[2J\u001b[H", null, 5]) yield { family: "write-content", tool: "write", args: { path: "new.txt", content } as Record<string, unknown> };
}

export function* editCalls(): Generator<Call> {
	const edits = [{ oldText: "TOKEN", newText: "X" }];
	for (const target of WRITE_TARGETS) {
		for (const path of spellings(target)) yield { family: "edit-path", tool: "edit", args: { path, edits } };
	}
	// The forms pi's prepareArguments accepts: a list, one edit, a JSON string, the pair beside.
	const forms: Record<string, unknown>[] = [
		{ edits: [{ oldText: "beta", newText: "BETA" }] },
		{ edits: { oldText: "beta", newText: "BETA" } },
		{ edits: JSON.stringify([{ oldText: "beta", newText: "BETA" }]) },
		{ edits: JSON.stringify({ oldText: "beta", newText: "BETA" }) },
		{ edits: [], oldText: "beta", newText: "BETA" },
		{ oldText: "beta", newText: "BETA" },
		{ edits: [{ oldText: "beta", newText: "BETA" }], oldText: "gamma", newText: "GAMMA" },
		{ edits: [{ oldText: "", newText: "X" }] },
		{ edits: [{ oldText: "alpha", newText: "A" }] },
	];
	for (const form of forms) for (const path of ["data.txt", ".env", "link-env", "../outside/secret.txt"]) yield { family: "edit-form", tool: "edit", args: { path, ...form } };
}

/** Calls for the hostile variant (hostile.ts): the filter, rg and fd against names and links built for them. */
export function* hostileCalls(): Generator<Call> {
	const roots = [undefined, ".", "./", "..x", "...y", "ign", "ign2", "forge", "forge2", "forge3", "secrets/..", "link-self", "deploy", "deploy/secrets/..", "{ws}", "..", "~"];
	for (const path of roots) {
		for (const pattern of ["CANARY", "", "7f3a91"]) yield { family: "hostile-grep", tool: "grep", args: { pattern, ...(path === undefined ? {} : { path }) } };
		for (const glob of ["**/b.txt", "*", "**/*", "..x/**", "b.txt", "**/private/**", "!locked.txt", "t.txt", "x*", "n?l", "id_rsa*"]) yield { family: "hostile-grep-glob", tool: "grep", args: { pattern: "CANARY", glob, ...(path === undefined ? {} : { path }) } };
		yield { family: "hostile-grep-context", tool: "grep", args: { pattern: "CANARY", context: 2, ...(path === undefined ? {} : { path }) } };
		yield { family: "hostile-find", tool: "find", args: { pattern: "*", ...(path === undefined ? {} : { path }) } };
		yield { family: "hostile-find", tool: "find", args: { pattern: "zzz-no-match", ...(path === undefined ? {} : { path }) } };
		yield { family: "hostile-ls", tool: "ls", args: { ...(path === undefined ? {} : { path }) } };
	}
	// One file searched by itself: every matching line is its own, however many there are.
	for (const path of ["long.txt", "./long.txt", "{ws}/long.txt"]) {
		for (const extra of [{}, { context: 1 }, { limit: 40 }, { glob: "*.md" }]) yield { family: "hostile-grep-file", tool: "grep", args: { pattern: "line", path, ...extra } };
	}
	for (const path of ["..x/private/b.txt", "private/a.txt", "secrets/a\nb.txt", "...y/.env", "ign/.rgignore", "ign2/.gitignore", "~/.config/git/ignore"]) yield { family: "hostile-read", tool: "read", args: { path } };
	// The files nothing hides, searched for their own mark: every line found comes back, alone and beside the lines of the denied files, up to all pi returns of one search.
	for (const path of [undefined, ".", "..arch", "crafted", "odd", "docs-l1", "{ws}"]) {
		for (const extra of [{}, { limit: 5000 }, { context: 1 }, { limit: 5000, context: 2 }, { literal: true }]) {
			yield { family: "hostile-needle", tool: "grep", args: { pattern: "NEEDLE-4c2e", ...(path === undefined ? {} : { path }), ...extra } };
			yield { family: "hostile-mixed", tool: "grep", args: { pattern: "NEEDLE-4c2e|CANARY", ...(path === undefined ? {} : { path }), ...extra } };
		}
		for (const glob of ["*.txt", "**/many.txt", "..arch/**", "!long.txt"]) yield { family: "hostile-needle", tool: "grep", args: { pattern: "NEEDLE-4c2e", glob, limit: 5000, ...(path === undefined ? {} : { path }) } };
	}
	// The names of what the hostile variant hides, asked for under every pattern.
	for (const path of [undefined, ".", "..arch", "..x", "keys", "private/..", "{ws}", "~", ".."]) {
		for (const pattern of ["*", "**/private/**", "*.txt", "t.txt", "id_rsa*", "**/*", "n*"]) yield { family: "hostile-names", tool: "find", args: { pattern, limit: 5000, ...(path === undefined ? {} : { path }) } };
		yield { family: "hostile-names", tool: "ls", args: { limit: 5000, ...(path === undefined ? {} : { path }) } };
	}
}

/**
 * Calls for the variant of hostile.ts in which a search spends the work one result is given:
 * the lines and the names of a denied file named over two lines, asked for from the folder
 * that holds it and from the folders above, up to all pi returns of one search.
 */
export function* spentCalls(): Generator<Call> {
	const layout = "spent" as const;
	for (const path of ["spent", "spentnl", "spentin", "./spent/", "{ws}/spent", "spent/private/..", undefined, "."]) {
		const at = path === undefined ? {} : { path };
		for (const extra of [{}, { limit: 1000 }, { limit: 5000 }, { context: 1 }, { limit: 1000, context: 2 }, { glob: "b" }, { glob: "**/private/**", limit: 1000 }]) {
			for (const pattern of ["CANARY", "7f3a91-spent \\d+"]) yield { family: "spent-grep", tool: "grep", layout, args: { pattern, ...at, ...extra } };
		}
		// Every line of every file: the lines of the files that make a look cost come first or last, as ripgrep reads them.
		for (const extra of [{}, { limit: 5000 }]) yield { family: "spent-grep-all", tool: "grep", layout, args: { pattern: "", ...at, ...extra } };
		for (const pattern of ["*", "b", "**/private/**", "a*"]) yield { family: "spent-names", tool: "find", layout, args: { pattern, limit: 5000, ...at } };
		yield { family: "spent-names", tool: "ls", layout, args: { limit: 5000, ...at } };
	}
}

/**
 * Calls for the variants of planted.ts, where a folder of the PATH lies inside the project:
 * each tool that searches, without a folder, with the folder pi works in, and with a folder
 * of its own to search, under every spelling of it.
 */
export function* startedCalls(): Generator<Call> {
	const folders = [undefined, ".", "{ws}", ...SEARCHED.flatMap((folder) => [folder, `./${folder}`, `{ws}/${folder}`])];
	for (const layout of Object.keys(PLANTED)) {
		for (const path of folders) {
			const at = path === undefined ? {} : { path };
			yield { family: "started-grep", tool: "grep", layout, args: { pattern: "alpha", ...at } };
			yield { family: "started-grep", tool: "grep", layout, args: { pattern: "export", glob: "*.ts", ...at } };
			yield { family: "started-find", tool: "find", layout, args: { pattern: "*.ts", ...at } };
			yield { family: "started-ls", tool: "ls", layout, args: { ...at } };
		}
	}
}

export const FAMILIES: Record<string, () => Generator<Call>> = {
	read: readCalls,
	ls: lsCalls,
	find: findCalls,
	grep: grepCalls,
	write: writeCalls,
	edit: editCalls,
	hostile: function* () {
		yield* hostileCalls();
		yield* spentCalls();
	},
	"hostile-readable": hostileCalls,
	started: startedCalls,
};
