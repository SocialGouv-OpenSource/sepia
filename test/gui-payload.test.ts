import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { checkGui } from "../scripts/payload.mjs";

it("imports the GUI with the assembled Node and only the named smoke environment", () => {
	const root = mkdtempSync(path.join(os.tmpdir(), "gui-smoke-"));
	mkdirSync(path.join(root, "pkg/gui"), { recursive: true });
	copyFileSync(process.execPath, path.join(root, "node"));
	const observed = path.join(root, "observed.json");
	writeFileSync(path.join(root, "pkg/gui/server.ts"), `import { writeFileSync } from 'node:fs';
const marker: string = 'native TypeScript';
writeFileSync(${JSON.stringify(observed)}, JSON.stringify({ marker, executable: process.execPath, cwd: process.cwd(), keys: Object.keys(process.env).sort(), offline: process.env.PI_OFFLINE, home: process.env.HOME, data: process.env.XDG_DATA_HOME }));`);
	checkGui(root, root);
	assert.ok(existsSync(observed), "assembled Node imports the GUI");
	const seen = JSON.parse(readFileSync(observed, "utf8"));
	assert.equal(seen.executable, path.join(root, "node"));
	assert.equal(seen.marker, "native TypeScript"); assert.equal(seen.cwd, root);
	assert.deepEqual(seen.keys, ["HOME", "LANG", "PATH", "PI_OFFLINE", "TMPDIR", "XDG_DATA_HOME"]);
	assert.equal(seen.offline, "1"); assert.equal(seen.home, root); assert.equal(seen.data, root);
	writeFileSync(path.join(root, "pkg/gui/server.ts"), "import './absent.ts';\n");
	assert.throws(() => checkGui(root, root), /GUI cannot be imported/);
});

it("refuses a GUI any module of which resolves outside the tree, and takes one whose modules all stand in it", () => {
	const root = mkdtempSync(path.join(os.tmpdir(), "gui-hold-"));
	const tree = path.join(root, "tree");
	mkdirSync(path.join(tree, "pkg/gui"), { recursive: true });
	copyFileSync(process.execPath, path.join(tree, "node"));
	writeFileSync(path.join(tree, "pkg/package.json"), '{"name":"pi-claw","type":"module"}\n');
	const ran = path.join(root, "ran.txt");
	/** A package under `folder`/node_modules that says where it ran from when it is loaded. */
	const helper = (folder: string) => {
		mkdirSync(path.join(folder, "node_modules/gui-helper"), { recursive: true });
		writeFileSync(path.join(folder, "node_modules/gui-helper/package.json"), '{"name":"gui-helper","type":"module","exports":"./index.js"}\n');
		writeFileSync(path.join(folder, "node_modules/gui-helper/index.js"), `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(ran)}, import.meta.url + "\\n");\nexport const helper = 1;\n`);
	};
	const server = path.join(tree, "pkg/gui/server.ts");
	// A bare name found only above the tree, as the checkout's own node_modules stands above the build tree.
	helper(root);
	writeFileSync(server, 'import { helper } from "gui-helper";\nconst seen: number = helper;\nexport { seen };\n');
	assert.throws(() => checkGui(tree, tree), /leads out of the tree/);
	// A relative path that leads above the tree, and a link of the tree that leads out of it.
	writeFileSync(path.join(root, "outside.ts"), "export const outside = 1;\n");
	writeFileSync(server, 'import { outside } from "../../../outside.ts";\nexport { outside };\n');
	assert.throws(() => checkGui(tree, tree), /leads out of the tree/);
	symlinkSync(path.join(root, "outside.ts"), path.join(tree, "pkg/gui/linked.ts"));
	writeFileSync(server, 'import { outside } from "./linked.ts";\nexport { outside };\n');
	assert.throws(() => checkGui(tree, tree), /leads out of the tree/);
	assert.equal(existsSync(ran), false, "nothing outside the tree ran");
	// The same name held by the tree, beside builtins and a module of the tree.
	helper(path.join(tree, "pkg"));
	writeFileSync(path.join(tree, "pkg/gui/beside.ts"), "export const beside = 1;\n");
	writeFileSync(server, 'import { helper } from "gui-helper";\nimport { beside } from "./beside.ts";\nimport { join } from "node:path";\nimport "fs";\nexport const seen = [helper, beside, join("a")];\n');
	checkGui(tree, tree);
	assert.equal(readFileSync(ran, "utf8"), `${pathToFileURL(path.join(tree, "pkg/node_modules/gui-helper/index.js")).href}\n`);
	// The tree reached through a link: node gives its modules by the path the kernel reaches.
	symlinkSync(tree, path.join(root, "tree-link"));
	checkGui(path.join(root, "tree-link"), tree);
});
