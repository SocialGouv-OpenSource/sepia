/**
 * The check of a built sepia-desktop (scripts/desktop-check.sh, `task desktop:check`), judged on
 * what ldd and `go version -m` say of a binary: the shipped build is let through, and each thing
 * the check refuses is refused alone, by its own sentence. The texts are the ones the host's
 * programs print for the build `task desktop` makes, one line changed at a time.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { REPO_ROOT } from "./pi-under-test.ts";

const CHECK = path.join(REPO_ROOT, "scripts", "desktop-check.sh");
const TAGS = "desktop,webkit2_41,production";

const LIBRARIES = [
	"\tlinux-vdso.so.1 (0x00007ffd3a1f2000)",
	"\tlibwebkit2gtk-4.1.so.0 => /lib/x86_64-linux-gnu/libwebkit2gtk-4.1.so.0 (0x00007f0b2c000000)",
	"\tlibgtk-3.so.0 => /lib/x86_64-linux-gnu/libgtk-3.so.0 (0x00007f0b2b800000)",
	"\tlibc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0x00007f0b2b400000)",
].join("\n");

const BUILT = [
	"/x/sepia-desktop: go1.26.0",
	"\tpath\tsepia/desktop",
	"\tmod\tsepia/desktop\t(devel)\t",
	"\tdep\tgithub.com/wailsapp/wails/v2\tv2.14.0\th1:+GlF6BM8Mg7Saa1lxUAzfZ6jsEMg2zQhQvUHtqB7xpc=",
	"\tbuild\t-buildmode=exe",
	"\tbuild\t-compiler=gc",
	`\tbuild\t-tags=${TAGS}`,
	"\tbuild\t-trimpath=true",
	"\tbuild\tCGO_ENABLED=1",
	"\tbuild\tGOARCH=amd64",
	"\tbuild\tGOOS=linux",
	"\tbuild\tGOAMD64=v1",
].join("\n");

/** What the check says of these texts: its status and its error output. */
function judged(libraries: string, built: string): { status: number | null; said: string } {
	const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-desktop-check-"));
	writeFileSync(path.join(folder, "libraries"), libraries);
	writeFileSync(path.join(folder, "built"), built);
	const run = spawnSync("bash", [CHECK, "judge", path.join(folder, "libraries"), path.join(folder, "built"), TAGS], { env: { PATH: "/usr/bin:/bin" }, encoding: "utf8" });
	return { status: run.status, said: run.stderr.trim() };
}

describe("the check of a built sepia-desktop", () => {
	it("lets the build of task desktop through", () => {
		assert.deepEqual(judged(LIBRARIES, BUILT), { status: 0, said: "" });
	});

	const refused: [string, string, string, RegExp][] = [
		["a library of /nix/store", LIBRARIES.replace("/lib/x86_64-linux-gnu/libgtk-3.so.0", "/nix/store/abc-gtk/lib/libgtk-3.so.0"), BUILT, /^sepia-desktop links a library of \/nix\/store/],
		["no WebKitGTK 4.1", LIBRARIES.replace(/\n\tlibwebkit2gtk-4\.1[^\n]*/, ""), BUILT, /^sepia-desktop does not link WebKitGTK 4\.1$/],
		["WebKitGTK 4.0 beside it", `${LIBRARIES}\n\tlibwebkit2gtk-4.0.so.37 => /lib/x86_64-linux-gnu/libwebkit2gtk-4.0.so.37 (0x00007f0b2a000000)`, BUILT, /^sepia-desktop links WebKitGTK 4\.0$/],
		["other tags", LIBRARIES, BUILT.replace(`-tags=${TAGS}`, "-tags=production,desktop,webkit2_41"), /^sepia-desktop is built with the tags «production,desktop,webkit2_41», where exactly/],
		["an inspector beside the tags", LIBRARIES, `${BUILT}\n\tbuild\t-ldflags="-X devtools=1"`, /^sepia-desktop is built with an inspector$/],
		["no cgo", LIBRARIES, BUILT.replace("CGO_ENABLED=1", "CGO_ENABLED=0"), /^sepia-desktop is built without cgo/],
		["no -trimpath", LIBRARIES, BUILT.replace("\n\tbuild\t-trimpath=true", "\n\tbuild\tCGO_CFLAGS="), /^sepia-desktop is built without -trimpath/],
		["a version-control stamp", LIBRARIES, `${BUILT}\n\tbuild\tvcs=git\n\tbuild\tvcs.revision=60b27d94aa03a6384cfff520ea8c60ad183bd903\n\tbuild\tvcs.modified=true`, /^sepia-desktop carries a version-control stamp/],
	];
	for (const [what, libraries, built, sentence] of refused) {
		it(`refuses a build with ${what}, saying so alone`, () => {
			const { status, said } = judged(libraries, built);
			assert.equal(status, 1, `the check ends with 1: ${said}`);
			assert.equal(said.split("\n").length, 1, `one refusal is said: ${said}`);
			assert.match(said, sentence);
		});
	}

	it("says its usage when it is not given a binary and the tags", () => {
		const run = spawnSync("bash", [CHECK], { env: { PATH: "/usr/bin:/bin" }, encoding: "utf8" });
		assert.equal(run.status, 2);
		assert.match(run.stderr, /^usage: desktop-check\.sh BINARY TAGS/);
	});
});
