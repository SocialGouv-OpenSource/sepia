import { realpathSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { runsFromAStore } from "../extensions/shared/carrier.ts";
import type { Launch } from "./child.ts";
import { GuiError } from "./protocol.ts";

/** Internal CLI configuration is captured once by the host, never by a request. */
export function launchOptions(args: readonly string[], packageRoot: string, checkout: Launch): { port: number; packageRoot: string; launch: Launch } {
	const values = new Map<string, string>();
	for (let i = 0; i < args.length; i += 2) {
		const name = args[i];
		if (!["--port", "--launcher", "--package-root"].includes(name) || values.has(name) || args[i + 1] === undefined) throw new Error("Usage : pi-claw self gui [--port N].");
		values.set(name, args[i + 1]);
	}
	const port = values.get("--port") ?? "0";
	if (!/^\d+$/.test(port) || Number(port) > 65535) throw new Error("Le port doit être compris entre 0 et 65535.");
	const launcher = values.get("--launcher");
	const pkg = values.get("--package-root");
	if ((launcher === undefined) !== (pkg === undefined)) throw new Error("Le lanceur et le paquet doivent être fournis ensemble.");
	if (launcher === undefined || pkg === undefined) {
		if (runsFromAStore(resolve(packageRoot))) throw new Error("Démarrez cette interface avec pi-claw self gui.");
		return { port: Number(port), packageRoot, launch: checkout };
	}
	if (!isAbsolute(launcher) || !isAbsolute(pkg)) throw new Error("Le lanceur et le paquet exigent des chemins absolus.");
	if (realpathSync(pkg) !== realpathSync(packageRoot)) throw new Error("Le paquet ne contient pas ce serveur GUI.");
	const identity = statSync(launcher);
	if (!identity.isFile() || (identity.mode & 0o111) === 0) throw new Error("Le lanceur n’est pas un fichier exécutable.");
	const launch: Launch = (threadArgs) => {
		// This detects a replacement between starts; it does not pin an executable or close
		// the same-user race between this look and spawn. Existing threads keep running.
		try {
			const current = statSync(launcher);
			if (current.dev !== identity.dev || current.ino !== identity.ino || current.size !== identity.size || current.mtimeMs !== identity.mtimeMs || current.ctimeMs !== identity.ctimeMs) throw new Error("changed");
		} catch { throw new GuiError(502, "Le lanceur a changé ou a été déplacé. Redémarrez l’interface avec pi-claw self gui."); }
		return { program: launcher, args: ["--pi=embedded", "--", ...threadArgs] };
	};
	return { port: Number(port), packageRoot: pkg, launch };
}
