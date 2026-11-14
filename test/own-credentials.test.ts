/**
 * pi's own credentials, with the real extension loaded: the files an agent directory keeps
 * them in are refused by their names, wherever the session works.
 */
import assert from "node:assert/strict";
import * as path from "node:path";
import { describe, it } from "node:test";
import { call, files, load, place } from "./loaded-permissions.ts";

describe("the credentials of an agent directory that is not the one pi runs with", () => {
	const DENIED = /Denied by rule read\(/;
	const read = async (loaded: Awaited<ReturnType<typeof load>>, file: string) => (await call(loaded, "read", { path: file })).refused;

	it("are refused by their names when that directory is the project itself, or holds it", async () => {
		for (const mode of ["default", "bypass"]) {
			const { root } = place();
			// Another profile of pi: a folder named as pi names its own, with the two files pi keeps there.
			const profile = path.join(root, "profiles", "work", "agent");
			files(profile, { "auth.json": "{}\n", "mcp-auth.json": "{}\n", "notes.txt": "notes\n", "extensions/tool/notes.txt": "notes\n" });
			const atIt = await load(profile, mode);
			for (const file of ["auth.json", "mcp-auth.json"]) assert.match((await read(atIt, file)) ?? "", DENIED, `${mode}, the project is the directory: ${file}`);
			assert.equal(await read(atIt, "notes.txt"), undefined, `${mode}: a file next to them`);
			const below = await load(path.join(profile, "extensions", "tool"), mode);
			for (const file of ["../../auth.json", "../../mcp-auth.json"]) assert.match((await read(below, file)) ?? "", DENIED, `${mode}, the project is inside the directory: ${file}`);
		}
	});

	it("are refused by their names in a folder of the project, and a file named the same elsewhere is not", async () => {
		const { project } = place();
		files(project, { "backup/agent/auth.json": "{}\n", "backup/agent/mcp-auth.json": "{}\n", "src/auth.json": "{}\n" });
		const loaded = await load(project, "bypass");
		for (const file of ["backup/agent/auth.json", "backup/agent/mcp-auth.json"]) assert.match((await read(loaded, file)) ?? "", DENIED, file);
		assert.equal(await read(loaded, "src/auth.json"), undefined);
	});

	it("are not taken out of their names by a copy or a move of the folder that holds them", async () => {
		const { project } = place();
		files(project, { "backup/agent/auth.json": "{}\n", "backup/agent/notes.txt": "notes\n", "docs/guide.md": "x\n" });
		for (const mode of ["acceptEdits", "bypass"]) {
			const loaded = await load(project, mode);
			for (const command of ["cp -r backup/agent copy", "mv backup/agent renamed", "cp -r backup all"]) {
				assert.match((await call(loaded, "bash", { command })).refused ?? "", DENIED, `${mode}: ${command}`);
			}
			assert.equal((await call(loaded, "bash", { command: "cp -r docs docs2" })).refused, undefined, mode);
		}
	});
});
