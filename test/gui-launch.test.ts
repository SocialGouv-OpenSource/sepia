import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { PassThrough } from "node:stream";
import { LAUNCHED, LAUNCHER_FOLDER_REFUSED, LAUNCHER_LINE_IGNORED, launchOptions, MAX_LAUNCHER_LINE, readLauncherLines } from "../gui/launch.ts";
import { THREAD_ARGS } from "../gui/child.ts";

function fixture() {
	const root = mkdtempSync(path.join(os.tmpdir(), "gui-launch-"));
	const pkg = path.join(root, "store", "a".repeat(64), "pkg");
	mkdirSync(pkg, { recursive: true });
	const launcher = path.join(root, "carrier with spaces");
	writeFileSync(launcher, "fixture", { mode: 0o700 });
	const checkout = () => ({ program: process.execPath, args: ["CHECKOUT"] });
	return { root, pkg, launcher, checkout, args: ["--launcher", launcher, "--package-root", pkg] };
}

it("captures the absolute carrier and embedded thread arguments without another package", () => {
	const f = fixture();
	const configured = launchOptions([...f.args, "--port", "0042"], f.pkg, f.checkout);
	assert.equal(configured.port, 42);
	assert.equal(configured.packageRoot, f.pkg);
	assert.deepEqual(configured.launch(THREAD_ARGS), { program: f.launcher, args: ["--pi=embedded", "--", ...THREAD_ARGS] });
	assert.deepEqual(THREAD_ARGS, ["--mode", "rpc", "--no-mcp"]);
});

it("refuses incomplete or wrong host configuration without a checkout fallback", () => {
	const f = fixture();
	for (const args of [[], ["--launcher", f.launcher], ["--package-root", f.pkg], ["--launcher", "relative", "--package-root", f.pkg], ["--launcher", f.launcher, "--package-root", "relative"], ["--launcher", f.launcher, "--package-root", f.root], [...f.args, "--launcher", f.launcher], [...f.args, "extra"], [...f.args, "--bind", "0.0.0.0"], [...f.args, "--port", "65536"], [...f.args, "--port", "-1"], [...f.args, "--port", "1.2"], [...f.args, "--port"], [...f.args, "--port", "1", "--port", "2"]]) {
		assert.throws(() => launchOptions(args, f.pkg, f.checkout), /gui|port|lanceur|paquet/i, JSON.stringify(args));
	}
	assert.equal(launchOptions([], f.root, f.checkout).launch, f.checkout);
	assert.equal(launchOptions(["--port", "65535"], f.root, f.checkout).port, 65535);
	for (const args of [["--launcher", f.launcher], ["--package-root", f.pkg]]) assert.throws(() => launchOptions(args, f.root, f.checkout), /ensemble/);
});

it("requires a GUI restart when the captured carrier moves or is replaced", () => {
	for (const replace of [false, true]) {
		const f = fixture();
		const configured = launchOptions(f.args, f.pkg, f.checkout);
		renameSync(f.launcher, f.launcher + ".old");
		if (replace) writeFileSync(f.launcher, "replacement", { mode: 0o700 });
		assert.throws(() => configured.launch(THREAD_ARGS), /[Rr]edémarr.*interface/);
	}
});

it("takes the launcher's lone word, once, beside the pairs, and nothing else alone", () => {
	const f = fixture();
	assert.equal(launchOptions(f.args, f.pkg, f.checkout).launched, false);
	for (const args of [[...f.args, LAUNCHED], [LAUNCHED, ...f.args], ["--launcher", f.launcher, LAUNCHED, "--package-root", f.pkg, "--port", "0"]]) {
		const configured = launchOptions(args, f.pkg, f.checkout);
		assert.deepEqual([configured.launched, configured.port, configured.packageRoot], [true, 0, f.pkg], JSON.stringify(args));
	}
	assert.equal(launchOptions([LAUNCHED], f.root, f.checkout).launched, true);
	for (const args of [[...f.args, LAUNCHED, LAUNCHED], [...f.args, "--launched=1"], [...f.args, "--port", LAUNCHED], [...f.args, "--other"]]) {
		assert.throws(() => launchOptions(args, f.pkg, f.checkout), /gui|port/i, JSON.stringify(args));
	}
});

/** Feeds a reader of the launcher's lines, and answers what it proposed and what it said, once every proposal ended. */
async function fed(chunks: readonly (string | Buffer)[], propose: (path: string) => Promise<unknown> = async () => undefined) {
	const input = new PassThrough();
	const proposed: string[] = [];
	const said: string[] = [];
	const stop = readLauncherLines(input, async (path) => { proposed.push(path); return propose(path); }, (text) => said.push(text));
	for (const chunk of chunks) input.write(chunk);
	input.end();
	await new Promise((resolve) => setImmediate(resolve));
	await new Promise((resolve) => setTimeout(resolve, 20));
	stop();
	return { proposed, said };
}

it("reads each line of the launcher as one folder proposed, whatever the chunks, and says nothing of it", async () => {
	const { proposed, said } = await fed(["dossier\t/a/b\ndoss", "ier\t/c d/é\n", Buffer.from("dossier\t/e\n")]);
	assert.deepEqual(proposed, ["/a/b", "/c d/é", "/e"]);
	assert.deepEqual(said, []);
});

it("says and drops what is no line of the launcher, the path never said", async () => {
	const long = `dossier\t/${"x".repeat(MAX_LAUNCHER_LINE)}\n`;
	const { proposed, said } = await fed(["autre\t/a\n", "dossier /a\n", "dossier\trelatif\n", "dossier\t\n", "DOSSIER\t/a\n", long, "dossier\t/a\tb\r\n", Buffer.from([0x64, 0x6f, 0x73, 0x73, 0x69, 0x65, 0x72, 0x09, 0x2f, 0xff, 0x0a]), "dossier\t/ok\n", "dossier\t/sans-fin"]);
	assert.deepEqual(proposed, ["/a\tb\r", "/ok"]);
	assert.deepEqual(said, Array(8).fill(LAUNCHER_LINE_IGNORED));
	assert.ok(said.every((text) => !text.includes("/")));
});

it("takes a line of the launcher of its bound, and refuses one byte more", async () => {
	const at = `dossier\t/${"y".repeat(MAX_LAUNCHER_LINE - 10)}\n`;
	assert.equal(Buffer.byteLength(at), MAX_LAUNCHER_LINE);
	assert.deepEqual((await fed([at])).proposed.length, 1);
	const over = `dossier\t/${"y".repeat(MAX_LAUNCHER_LINE - 9)}\n`;
	assert.deepEqual(await fed([over.slice(0, 100), over.slice(100)]), { proposed: [], said: [LAUNCHER_LINE_IGNORED] });
});

it("says a folder the check refuses without naming it, and goes on with the next line", async () => {
	const { proposed, said } = await fed(["dossier\t/refus\n", "dossier\t/bon\n"], async (path) => { if (path === "/refus") throw new Error(`refusé : ${path}`); });
	assert.deepEqual([proposed, said], [["/refus", "/bon"], [LAUNCHER_FOLDER_REFUSED]]);
});

it("stops reading when it is told to", async () => {
	const input = new PassThrough();
	const proposed: string[] = [];
	const stop = readLauncherLines(input, async (path) => { proposed.push(path); }, () => {});
	stop();
	assert.equal(input.destroyed, true);
	assert.deepEqual(proposed, []);
});
