/**
 * sepia's data root and runtime folder, as `extensions/shared/data-root.ts` reads them from an
 * environment, held against the carrier, which keeps its stores, its interface's folders and
 * the desktop's state there: the carrier's own `DataRoot`, taken from `carrier/instance/environment.go`
 * and built into a program of the test's own, on generated environments.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { dataRootOf, runtimeFolderOf } from "../extensions/shared/data-root.ts";

/** A program that sets each environment it is given, as JSON on its input, calls the carrier's `DataRoot` under it, and prints what it named. */
const DRIVER = `package main

import (
	"encoding/json"
	"os"
)

type named struct {
	Root    string \`json:"root"\`
	Refused bool   \`json:"refused"\`
}

func main() {
	var cases []map[string]*string
	if err := json.NewDecoder(os.Stdin).Decode(&cases); err != nil {
		panic(err)
	}
	out := make([]named, 0, len(cases))
	for _, given := range cases {
		for name, value := range given {
			if value == nil {
				os.Unsetenv(name)
			} else {
				os.Setenv(name, *value)
			}
		}
		root, err := DataRoot()
		out = append(out, named{Root: root, Refused: err != nil})
	}
	if err := json.NewEncoder(os.Stdout).Encode(out); err != nil {
		panic(err)
	}
}
`;

/** The carrier's `DataRoot`, as `carrier/instance/environment.go` writes it, in a file of its own with what it imports. */
function carriersDataRoot(): string {
	const source = readFileSync(new URL("../carrier/instance/environment.go", import.meta.url), "utf8");
	const found = /^func DataRoot\(\) \(string, error\) \{\n[\s\S]*?\n\}\n/m.exec(source);
	assert.ok(found, "carrier/instance/environment.go has no func DataRoot() (string, error)");
	return `package main\n\nimport (\n\t"errors"\n\t"os"\n\t"path/filepath"\n)\n\n${found[0]}`;
}

/** HOME and XDG_DATA_HOME as a session may have them: unset, empty, absolute in several spellings, relative, a tilde that no shell expanded. */
const HOMES = [undefined, "", "/home/u", "/home/u/", "/home//u", "/home/u/..", "/home/./u", "/", "//", "home/u", "./u", "~", "~/u", "/home/u with space", "/home/é"];
const DATA_HOMES = [undefined, "", "/data", "/data/", "/data/../x", "//d", "/", "data", "./d", "~/d", " /d", "/d/sepia"];

describe("sepia's data root", () => {
	it("is the carrier's on every environment of a generated set: the same folder, or refused where the carrier refuses", () => {
		const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-data-root-"));
		writeFileSync(path.join(folder, "go.mod"), "module dataroot\n\ngo 1.22\n");
		writeFileSync(path.join(folder, "root.go"), carriersDataRoot());
		writeFileSync(path.join(folder, "main.go"), DRIVER);
		const cases = HOMES.flatMap((home) => DATA_HOMES.map((data) => ({ HOME: home ?? null, XDG_DATA_HOME: data ?? null })));
		const run = spawnSync("go", ["run", "."], { cwd: folder, input: JSON.stringify(cases), encoding: "utf8", maxBuffer: 16 << 20 });
		assert.equal(run.status, 0, run.stderr);
		const carrier = JSON.parse(run.stdout) as { root: string; refused: boolean }[];
		assert.equal(carrier.length, cases.length);
		let named = 0;
		for (const [index, given] of cases.entries()) {
			const env: NodeJS.ProcessEnv = {};
			if (given.HOME !== null) env.HOME = given.HOME;
			if (given.XDG_DATA_HOME !== null) env.XDG_DATA_HOME = given.XDG_DATA_HOME;
			let ours: string | undefined;
			try {
				ours = dataRootOf(env);
			} catch {
				ours = undefined;
			}
			if (carrier[index].refused) {
				assert.equal(ours, undefined, `the carrier refuses ${JSON.stringify(given)}, read as ${ours}`);
			} else {
				named++;
				assert.equal(ours, carrier[index].root, JSON.stringify(given));
			}
		}
		// Both outcomes are seen: an environment the carrier reads, and one it refuses.
		assert.ok(named > 60 && named < cases.length, `${named} of ${cases.length} named`);
	});

	it("says why it is not taken", () => {
		assert.throws(() => dataRootOf({ XDG_DATA_HOME: "data", HOME: "/home/u" }), /XDG_DATA_HOME vaut data, qui n’est pas un chemin absolu/);
		assert.throws(() => dataRootOf({}), /HOME n’est pas défini/);
		assert.throws(() => dataRootOf({ HOME: "u" }), /HOME vaut u, qui n’est pas un chemin absolu/);
	});
});

describe("sepia's runtime folder", () => {
	it("is `<XDG_RUNTIME_DIR>/sepia` where that variable is an absolute path, and none otherwise", () => {
		assert.equal(runtimeFolderOf({ XDG_RUNTIME_DIR: "/run/user/1000" }), "/run/user/1000/sepia");
		assert.equal(runtimeFolderOf({ XDG_RUNTIME_DIR: "/run/user/1000/" }), "/run/user/1000/sepia");
		for (const value of [undefined, "", "run/user/1000", "./r", "~/r"]) assert.equal(runtimeFolderOf(value === undefined ? {} : { XDG_RUNTIME_DIR: value }), undefined, String(value));
	});
});
