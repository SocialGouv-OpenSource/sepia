/**
 * A copy of this package laid out as the carrier extracts it: a data root in a home directory,
 * `store/<id>/` with the manifest, node and the two search programs, the package under `pkg`,
 * and the agent directory of the binary beside the store. The modules under `pkg` are real
 * files: what loads them finds itself there (`import.meta.url`), as in a store.
 */
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { PACKAGE_ROOT } from "./pi-under-test.ts";

export interface StoreLayout {
	home: string;
	dataRoot: string;
	/** `<data root>/store` */
	store: string;
	/** `<data root>/store/<id>` */
	entry: string;
	/** `<data root>/store/<id>/pkg`: the package root. */
	pkg: string;
	agentDir: string;
}

/** What of this package a store holds, besides its dependencies. */
const CARRIED = ["extensions", "agents", "skills", "prompts", "config", "gui", "package.json"];

export function storeLayout(home: string, id = "5f0c1e9a", manifest = true): StoreLayout {
	const dataRoot = path.join(home, ".local", "share", "sepia");
	const store = path.join(dataRoot, "store");
	const entry = path.join(store, id);
	const pkg = path.join(entry, "pkg");
	const agentDir = path.join(dataRoot, "agent");
	mkdirSync(pkg, { recursive: true });
	for (const name of CARRIED) cpSync(path.join(PACKAGE_ROOT, name), path.join(pkg, name), { recursive: true });
	// The dependencies are a real folder in a store; a link to this checkout's stands for it here.
	symlinkSync(path.join(PACKAGE_ROOT, "node_modules"), path.join(pkg, "node_modules"));
	if (manifest) writeFileSync(path.join(entry, "MANIFEST.json"), '{"id":"5f0c1e9a","files":[]}\n');
	writeFileSync(path.join(entry, "node"), "#!/bin/sh\n");
	mkdirSync(path.join(entry, "bin"), { recursive: true });
	for (const program of ["rg", "fd"]) writeFileSync(path.join(entry, "bin", program), "#!/bin/sh\n");
	mkdirSync(path.join(agentDir, "sepia"), { recursive: true });
	return { home, dataRoot, store, entry, pkg, agentDir };
}
