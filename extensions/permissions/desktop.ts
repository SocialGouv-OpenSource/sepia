import * as path from "node:path";
import { matchesPathGlob, pathGlobCovers } from "./glob.ts";
import { isLocalPath } from "../shared/data-root.ts";

/** The native macOS and Windows desktop uses the same Pi flags in leads and their children. */
export const desktopPlatform = process.platform === "win32" || process.platform === "darwin";

// Keep Pi's approval and extension checks. These tools either execute a command
// the Linux engine cannot check on this host, or need a descriptor-backed index.
const excluded = new Set(["bash", "powershell", "grep", "find", "lsp", "lsp_apply", "codemode"]);

export function desktopAgentArgs(): string[] {
	return ["--exclude-tools", [...excluded].join(",")];
}

export function desktopToolRefusal(tool: string): string | undefined {
	if (excluded.has(tool.toLowerCase())) return "This tool is unavailable on macOS and Windows until its process and file access can be checked. Use read, ls, write or edit in the current project.";
}

/** Pi 1.5.2 also accepts MSYS, WSL and Cygwin drive spellings. */
export function windowsShellPath(value: string): string {
	if (value.includes("\\")) return value;
	const drive = /^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i.exec(value);
	return drive ? drive[1].toUpperCase() + ":\\" + (drive[2] ?? "").replaceAll("/", "\\") : value;
}

// Reject network paths, DOS devices, stream names and aliases before making
// even the existence probe of Pi's read tool. Input is absolute and resolved.
export function localWindowsPath(value: string): boolean {
	return isLocalPath(value, "win32");
}

/** The worker and the helper share their OS working directory. Never use a
 * case-folded comparison to admit a different root on a case-sensitive disk. */
export function projectRelative(cwd: string, file: string, windows: boolean): string | undefined {
	if (!file.isWellFormed() || /[\u0000-\u001f\u007f]/.test(file)) return;
	if (windows && !localWindowsPath(file)) return;
	const api = windows ? path.win32 : path.posix;
	if (!api.isAbsolute(file) || api.resolve(file) !== file) return;
	if (cwd === file) return ".";
	const prefix = cwd.endsWith(api.sep) ? cwd : cwd + api.sep;
	if (!file.startsWith(prefix)) return;
	const relative = file.slice(prefix.length).split(api.sep).join("/");
	if (!relative || /[\\:]/.test(relative)) return;
	return relative;
}

/** Match both platform spellings for restrictive rules. Case and Unicode
 * equivalence can only make an ask/deny rule stricter. They never add a grant.
 * A drive-independent "/**" rule applies at the root of every local drive. */
export function desktopGlobCovers(glob: string, file: string, strict: boolean, windows: boolean): boolean {
	const slash = (value: string) => windows ? value.replaceAll("\\", "/") : value;
	const pattern = slash(glob);
	const target = windows && pattern.startsWith("/") ? slash(file).replace(/^[a-z]:/i, "") : slash(file);
	if (strict) return matchesPathGlob(pattern, target);
	const fold = (value: string) => value.normalize("NFC").toUpperCase();
	return pathGlobCovers(pattern, target) || pathGlobCovers(fold(pattern), fold(target));
}
