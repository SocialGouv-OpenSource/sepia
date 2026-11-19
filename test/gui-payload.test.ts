import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
