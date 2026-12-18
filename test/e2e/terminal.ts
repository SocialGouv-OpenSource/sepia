/**
 * A real pi on a terminal of a known size, for what only a screen shows: the rows a dialog
 * takes there. tmux is the terminal. Its server is private to the run, reads no
 * configuration, and has its socket in the sandbox.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { piStart } from "../pi-under-test.ts";
import { createSandbox, type Sandbox, type SandboxOptions } from "./harness.ts";

export interface Terminal {
	sandbox: Sandbox;
	/** The rows of the screen as they are now. */
	screen(): string;
	/** Press keys, by the names tmux gives them. */
	keys(...keys: string[]): void;
	/** Type a text as it is. */
	type(text: string): void;
	/** The first screen that satisfies `predicate` and has stopped changing. */
	until(predicate: (screen: string) => boolean, what: string, ms?: number): Promise<string>;
	close(): void;
}

/** What a select dialog shows, read from a screen that holds all of it. */
export interface DialogOnScreen {
	title: string;
	/** The rows between the title and the choices. */
	text: string[];
	choices: string[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const quoted = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;

/**
 * Start pi on a terminal of this size, in a sandbox of its own, and wait for its prompt.
 * `prepare` is given the sandbox before pi starts in it: the files of the project and the
 * environment of the session are then the test's to change.
 */
export async function startTerminal(options: SandboxOptions & { columns: number; rows: number; saved?: boolean; prepare?: (sandbox: Sandbox) => void }): Promise<Terminal> {
	if (spawnSync("tmux", ["-V"], { stdio: "ignore" }).status !== 0) throw new Error("tmux is needed to read what pi's terminal shows, and it is not installed.");
	const sandbox = createSandbox(options);
	const root = path.dirname(sandbox.project);
	// pi also discovers skills under HOME, outside its agent directory. Keep that discovery
	// and every desktop setting inside this terminal's temporary tree.
	for (const [variable, name] of Object.entries({ HOME: "home", XDG_CONFIG_HOME: "config", XDG_DATA_HOME: "data", XDG_CACHE_HOME: "cache", XDG_STATE_HOME: "state", XDG_RUNTIME_DIR: "runtime" })) {
		const directory = path.join(root, name);
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		sandbox.env[variable] = directory;
	}
	options.prepare?.(sandbox);
	// Without a file of key bindings pi warns on screen about the one sepia moves.
	writeFileSync(path.join(sandbox.agentDir, "keybindings.json"), "{}");
	const runner = path.join(root, "run-pi.sh");
	const launch = options.saved
		? `exec ${piStart(["--model", "fake/main"]).line} 2>${quoted(path.join(root, "stderr.txt"))}`
		: `exec ${piStart(["--model", "fake/main", "--no-session"]).line} 2>${quoted(path.join(root, "stderr.txt"))}`;
	writeFileSync(
		runner,
		["export LANG=C.UTF-8 LC_ALL=C.UTF-8 TERM=xterm-256color", `cd ${quoted(sandbox.project)}`, launch].join("\n"),
	);
	const tmux = (...args: string[]): string => execFileSync("tmux", ["-S", path.join(root, "tmux.sock"), "-f", "/dev/null", ...args], { encoding: "utf8", env: sandbox.env });
	tmux("new-session", "-d", "-s", "pi", "-x", String(options.columns), "-y", String(options.rows), `bash ${quoted(runner)}`);
	const terminal: Terminal = {
		sandbox,
		screen: () => tmux("capture-pane", "-p", "-t", "pi"),
		keys: (...keys) => {
			tmux("send-keys", "-t", "pi", ...keys);
		},
		type: (text) => {
			tmux("send-keys", "-t", "pi", "-l", text);
		},
		until: async (predicate, what, ms = 40_000) => {
			const deadline = Date.now() + ms;
			let before = "";
			for (;;) {
				const screen = terminal.screen();
				// A screen is read once pi has finished drawing it: twice the same.
				if (predicate(screen) && screen === before) return screen;
				if (Date.now() > deadline) throw new Error(`No screen with ${what} after ${ms} ms. The screen:\n${screen}`);
				before = screen;
				await sleep(250);
			}
		},
		close: () => {
			spawnSync("tmux", ["-S", path.join(root, "tmux.sock"), "kill-server"], { stdio: "ignore" });
		},
	};
	try {
		await terminal.until((screen) => /demander|plan|éditions|\bask\b|\bedits\b/.test(screen), "pi's prompt");
	} catch (error) {
		terminal.close();
		throw error;
	}
	return terminal;
}

/**
 * The select dialog a screen holds, when it holds all of it: both borders, the title, the
 * choices and the line of key hints. Undefined when a part is off screen.
 */
export function dialogOn(screen: string, titleStart: string): DialogOnScreen | undefined {
	const rows = screen.split("\n");
	const borders = rows.flatMap((row, index) => (/^─{20,}$/.test(row) ? [index] : []));
	if (borders.length < 2) return undefined;
	const [top, bottom] = borders.slice(-2);
	const inside = rows.slice(top + 1, bottom);
	const title = inside.findIndex((row) => row.startsWith(` ${titleStart}`));
	const first = inside.findIndex((row) => row.startsWith(" → "));
	const hints = inside.findIndex((row) => row.includes("enter select"));
	if (title < 0 || first < title || hints < first) return undefined;
	const choices: string[] = [];
	for (let index = first; index < hints && inside[index].trim() !== ""; index++) choices.push(inside[index].slice(3).trim());
	return { title: inside[title].trim(), text: inside.slice(title + 1, first).map((row) => row.trim()), choices };
}
