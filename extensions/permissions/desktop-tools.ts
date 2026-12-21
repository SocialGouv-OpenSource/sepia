/**
 * Keep Pi's argument handling, diffs, permission dialogs, truncation and queue.
 * The only file access of these operations is through the bundled helper.
 * Each call consumes the exact target which passed Sepia's tool_call hook.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	createReadToolDefinition, createEditToolDefinition, createWriteToolDefinition, createLsToolDefinition, type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import { projectRelative } from "./desktop.ts";

const windows = process.platform === "win32";
const helper = fileURLToPath(new URL(windows ? "../../bin/desktop-project.exe" : "../../bin/desktop-project", import.meta.url));
const max = 16 << 20;
const unavailable = () => new Error("Project access refused. Use a local ordinary text file (16 MiB maximum) without links or aliases in the current directory tree.");

export function registerDesktopTools(pi: ExtensionAPI, take: (id: string, tool: string) => string | undefined): void {
	const cwd = process.cwd();
	function operations(id: string, tool: string) {
		const target = take(id, tool);
		if (!target || process.cwd() !== cwd) throw unavailable();
		const relative = projectRelative(cwd, target, windows);
		if (!relative) throw unavailable();
		const match = (file: string) => { if (file !== target) throw unavailable(); };
		let before: string | undefined;
		const files = new Map<string, boolean>();
		function send(action: string, content?: string): Buffer {
			if (content !== undefined && (!content.isWellFormed() || Buffer.byteLength(content) > max)) throw unavailable();
			// Inherit the worker's working directory, never a project path from the model.
			const result = spawnSync(helper, [], {
				input: JSON.stringify({ action, path: relative, content, before }),
				env: windows ? { SystemRoot: process.env.SystemRoot } : {},
				maxBuffer: max + 1024, timeout: 15_000, killSignal: "SIGKILL", windowsHide: true, shell: false,
			});
			if (result.error || result.status !== 0 || result.stderr.length || result.stdout.length > max) throw unavailable();
			return result.stdout;
		}
		return {
			async access(file: string) { match(file); },
			async readFile(file: string) {
				match(file);
				const bytes = send("read");
				if (tool === "edit") before = createHash("sha384").update(bytes).digest("hex");
				if (bytes.includes(0) || !bytes.equals(Buffer.from(bytes.toString("utf8")))) throw unavailable();
				return bytes;
			},
			// The helper creates each missing parent from an already pinned one.
			async mkdir(dir: string) { if (dir !== dirname(target)) throw unavailable(); },
			async writeFile(file: string, content: string) {
				match(file);
				if (tool !== "write" && !(tool === "edit" && before)) throw unavailable();
				send(tool, content);
			},
			exists(dir: string) {
				match(dir);
				for (const entry of send("list").toString("utf8").split("\0")) {
					if (entry) files.set(join(dir, entry.replace(/\/$/, "")), entry.endsWith("/"));
				}
				return true;
			},
			readdir(dir: string) {
				match(dir);
				return [...files.keys()].map(name => name.slice(dir.length + 1));
			},
			stat(file: string) {
				if (file !== target && !files.has(file)) throw unavailable();
				return { isDirectory: () => file === target || files.get(file) === true };
			},
		};
	}

	pi.registerTool({
		...createReadToolDefinition(cwd), executionMode: "sequential",
		description: "Read a local text file under the current working directory. Links and files larger than 16 MiB are unavailable.",
		execute(...args: Parameters<ReturnType<typeof createReadToolDefinition>["execute"]>) {
			return createReadToolDefinition(cwd, { operations: operations(args[0], "read") }).execute(...args);
		},
	});
	pi.registerTool({
		...createEditToolDefinition(cwd), executionMode: "sequential",
		execute(...args: Parameters<ReturnType<typeof createEditToolDefinition>["execute"]>) {
			return createEditToolDefinition(cwd, { operations: operations(args[0], "edit") }).execute(...args);
		},
	});
	pi.registerTool({
		...createWriteToolDefinition(cwd), executionMode: "sequential",
		execute(...args: Parameters<ReturnType<typeof createWriteToolDefinition>["execute"]>) {
			return createWriteToolDefinition(cwd, { operations: operations(args[0], "write") }).execute(...args);
		},
	});
	pi.registerTool({
		...createLsToolDefinition(cwd), executionMode: "sequential",
		execute(...args: Parameters<ReturnType<typeof createLsToolDefinition>["execute"]>) {
			return createLsToolDefinition(cwd, { operations: operations(args[0], "ls") }).execute(...args);
		},
	});
}
