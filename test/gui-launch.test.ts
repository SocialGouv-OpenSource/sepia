import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { launchOptions } from "../gui/launch.ts";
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
	assert.deepEqual(THREAD_ARGS, ["--mode", "rpc", "--no-session", "--no-mcp"]);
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
