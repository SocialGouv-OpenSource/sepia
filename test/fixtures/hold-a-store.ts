/**
 * Loads one extension of a package laid out as a store (`test/store-layout.ts`) with a pi that
 * records, hands it the events of a session in the order given, and changes the store between
 * them, in a process of its own: a process that ends is then seen by whoever waits for this one.
 * Prints each step once it is past.
 *
 *   node hold-a-store.ts <package root> <entry> <project> <steps as JSON>
 *
 * A step is `["start", reason]` or `["shutdown", reason]`, the event pi hands every handler of
 * the extension; `["listed", yes]`, whether pi lists the permissions command of the package
 * from then on, or `["listed", "elsewhere"]`, a permissions command of another package; `["rename", from, to]`, `["copy", from, to]`, `["write", file, text]`,
 * `["link", target, at]`, a change of the store, each path from the package root (`../..` is the
 * folder of stores); `["look"]`, what the hold says of the store, printed as JSON.
 */
import { copyFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

type Handler = (event: unknown, ctx: unknown) => unknown;

const [pkg, entry, project, stepsText] = process.argv.slice(2);
const steps = JSON.parse(stepsText) as [string, ...unknown[]][];
const handlers = new Map<string, Handler[]>();
let listed: boolean | "elsewhere" = true;
const pi = new Proxy(
	{},
	{
		get: (_target, name) => {
			if (name === "on") return (event: string, handler: Handler) => handlers.set(event, [...(handlers.get(event) ?? []), handler]);
			// What pi lists: the permissions command of this package, or a command of another extension alone.
			if (name === "getCommands") {
				const permissions = listed === "elsewhere" ? path.join(path.dirname(path.dirname(path.dirname(pkg))), "another", "extensions", "permissions", "index.ts") : path.join(pkg, "extensions", "permissions", "index.ts");
				return () => (listed === false ? [{ name: "todos", sourceInfo: { path: path.join(pkg, entry) } }] : [{ name: "permissions", sourceInfo: { path: permissions } }]);
			}
			if (name === "getAllTools" || name === "getActiveTools") return () => [];
			return () => undefined;
		},
	},
);
const ui = new Proxy({}, { get: () => () => undefined });
const ctx = { hasUI: false, ui, cwd: project, mode: "rpc", isIdle: () => true, modelRegistry: { getAvailable: () => [], find: () => undefined }, isProjectTrusted: () => false, sessionManager: { getSessionId: () => "a-session", getSessionFile: () => undefined, getBranch: () => [], getLeafId: () => null } };
const at = (file: unknown): string => path.join(pkg, String(file));

const { default: factory } = (await import(pathToFileURL(path.join(pkg, entry)).href)) as { default: (pi: unknown) => void };
factory(pi);
const { holdToTheVerifiedStore } = (await import(pathToFileURL(path.join(pkg, "extensions", "shared", "verified-store.ts")).href)) as typeof import("../../extensions/shared/verified-store.ts");
for (const step of steps) {
	const [kind, ...args] = step;
	if (kind === "start" || kind === "shutdown") {
		// One event for every handler, as pi hands it.
		const event = { type: `session_${kind}`, reason: args[0] };
		for (const handler of handlers.get(`session_${kind}`) ?? []) await handler(event, ctx);
	} else if (kind === "listed") listed = args[0] === "elsewhere" ? "elsewhere" : args[0] === true;
	else if (kind === "rename") renameSync(at(args[0]), at(args[1]));
	else if (kind === "copy") copyFileSync(at(args[0]), at(args[1]));
	else if (kind === "write") writeFileSync(at(args[0]), String(args[1]));
	else if (kind === "link") symlinkSync(String(args[0]), at(args[1]));
	else if (kind === "look") console.log(JSON.stringify({ change: holdToTheVerifiedStore(pkg)?.change() ?? null }));
	else throw new Error(`no such step: ${JSON.stringify(step)}`);
	console.log(`past ${JSON.stringify(step)}`);
}
