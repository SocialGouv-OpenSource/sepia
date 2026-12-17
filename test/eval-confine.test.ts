import assert from "node:assert/strict";
import { chmodSync, readFileSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { CHECKER_MOUNT, Confinement, ConfinementRefused, OUTPUT_TAIL, SOURCE_MOUNT, STDOUT_LIMIT, TMP_SIZE, TMPFS_PAGE, TRIAL_ROOM, WORKSPACE_MOUNT } from "../eval/confine.ts";
import { DEFAULT_LIMITS } from "../eval/tree.ts";
import { scratch, testBwrap } from "./eval-support.ts";

/** A workspace and a checker folder of the test's own, the checker holding `check.mjs`. */
function folders(check: string): { workspace: string; checker: string } {
	const base = scratch("confine");
	const workspace = path.join(base, "workspace");
	const checker = path.join(base, "checker");
	mkdirSync(workspace);
	mkdirSync(checker);
	writeFileSync(path.join(checker, "check.mjs"), check);
	return { workspace, checker };
}

const run = (confinement: Confinement, check: string, timeoutSeconds = 30) => {
	const { workspace, checker } = folders(check);
	return confinement.run(["node", `${CHECKER_MOUNT}/check.mjs`], workspace, [{ source: path.join(checker, "check.mjs"), name: "check.mjs" }], timeoutSeconds).then((result) => ({ result, workspace, checker }));
};

describe("the program a trial's namespace is made by", () => {
	it("is refused when it does not have the sha256 it is given", () => {
		const { program } = testBwrap();
		assert.throws(() => Confinement.open(program, "0".repeat(64)), (error: Error) => error instanceof ConfinementRefused && /has the sha256 [0-9a-f]{64}, not the 0{64} it was given/.test(error.message));
	});

	it("refuses an unsealed descriptor and a sealed image outside the pin", () => {
		// The zero-filled fixture has the right size but is never executed.
		const read = `import assert from "node:assert/strict";
			import { Confinement } from ${JSON.stringify(new URL("../eval/confine.ts", import.meta.url).href)};
			const open = () => Confinement.open("/proc/" + process.ppid + "/fd/" + process.argv[1], "0".repeat(64));
			assert.throws(open, process.argv[2] === "sealed" ? /Unknown sealed launcher/ : /Expected a sealed launcher/);`;
		const fixture = [
			"import fcntl, os, subprocess, sys",
			"fd = os.memfd_create('fixture', os.MFD_ALLOW_SEALING)",
			"os.ftruncate(fd, 1103704)",
			"os.fchmod(fd, 0o555)",
			"for stage in ['unsealed', 'sealed']:",
			" if stage == 'sealed': fcntl.fcntl(fd, fcntl.F_ADD_SEALS, fcntl.F_SEAL_WRITE | fcntl.F_SEAL_GROW | fcntl.F_SEAL_SHRINK | fcntl.F_SEAL_SEAL)",
			" subprocess.run([sys.argv[1], '--input-type=module', '-e', sys.argv[2], str(fd), stage], check=True)",
		].join("\n");
		const result = spawnSync("/usr/bin/python3", ["-ISB", "-c", fixture, process.execPath, read], { env: {}, timeout: 15_000 });
		assert.equal(result.status, 0, "Invalid descriptor admitted or refused for the wrong reason");
	});

	it("is refused by a relative path, and by a sha256 that is no sha256", () => {
		const { sha256 } = testBwrap();
		assert.throws(() => Confinement.open("usr/bin/bwrap", sha256), ConfinementRefused);
		assert.throws(() => Confinement.open(testBwrap().program, "ABC"), ConfinementRefused);
	});

	it("is refused when root does not own it: its owner could rewrite it after it is hashed", () => {
		const { program, sha256 } = testBwrap();
		const copy = path.join(scratch("owned"), "bwrap");
		// A sealed descriptor cannot be copied with copy_file_range on every kernel.
		writeFileSync(copy, readFileSync(program));
		chmodSync(copy, 0o555);
		assert.throws(() => Confinement.open(copy, sha256), /is not owned by root/);
	});
});

describe("the size of a trial's /tmp", () => {
	// A tmpfs counts pages: 20 000 files of 12 289 bytes are 246 MB, and take 312 MiB of pages. Witnessed by the arithmetic of the bounds, not by a copy of that size.
	it("holds the largest workspace the runner copies whole, one more page for each of its entries, and room for the trial", () => {
		assert.ok(TMP_SIZE >= DEFAULT_LIMITS.bytes + DEFAULT_LIMITS.entries * TMPFS_PAGE + TRIAL_ROOM, `${TMP_SIZE}`);
		assert.ok(TRIAL_ROOM > 0);
	});
});

describe("a trial's namespace", () => {
	let confinement: Confinement;
	before(() => {
		const { program, sha256 } = testBwrap();
		confinement = Confinement.open(program, sha256);
	});
	after(() => confinement.close());

	it("is what it must be, seen from inside", async () => {
		const { workspace, checker } = folders("");
		await confinement.selfCheck(workspace, path.join(checker, "check.mjs"));
	});

	it("holds no keyring of the kernel: a key cannot be added for the next trial, and the runner's keys are not listed", async () => {
		assert.ok(existsSync("/usr/bin/keyctl"), "this test needs keyctl, of keyutils, at /usr/bin/keyctl");
		const { workspace } = folders("");
		const result = await confinement.run(["/bin/sh", "-c", "/usr/bin/keyctl add user sepia-eval-marker seen @s >/dev/null 2>&1; echo add=$?; /usr/bin/keyctl show @s >/dev/null 2>&1; echo show=$?; keys=$(cat /proc/keys) && echo listed=${#keys}"], workspace, [], 30);
		assert.equal(result.exit, 0, result.stderr);
		const said = result.stdout.toString("utf8");
		assert.match(said, /^add=[1-9]/m, said);
		assert.match(said, /^show=[1-9]/m, said);
		assert.match(said, /^listed=0$/m, said);
	});

	it("leaves nothing a later trial sees, whatever it tries: a folder of any mount it may write, the cgroups the runner runs in, a keyring", async () => {
		for (const program of ["/usr/bin/unshare", "/usr/bin/keyctl"]) assert.ok(existsSync(program), `this test needs ${program}`);
		// The places a trial may write are read from its own table of mounts, not listed here: every folder of a mount that is not read-only.
		const walk = `import * as fs from "node:fs";
import { spawnSync } from "node:child_process";
const mounts = fs.readFileSync("/proc/self/mountinfo", "utf8").split("\\n").filter(Boolean).map((line) => { const [before, after] = line.split(" - "); const fields = before.split(" "); return { at: fields[4], options: fields[5].split(","), type: after.split(" ")[0] }; });
const open = mounts.filter((mount) => mount.options.includes("rw") && !["proc", "sysfs", "devpts", "mqueue"].includes(mount.type)).map((mount) => mount.at);
const folders = [];
const visit = (folder, depth) => { folders.push(folder); if (depth === 0) return; let entries = []; try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return; } for (const entry of entries) if (entry.isDirectory()) visit((folder === "/" ? "" : folder) + "/" + entry.name, depth - 1); };
for (const at of open) visit(at, 6);
const cgroup = (script) => spawnSync("/usr/bin/unshare", ["-UrmC", "/bin/sh", "-c", "mkdir -p /tmp/cg && mount -t cgroup2 none /tmp/cg && " + script], { encoding: "utf8" }).stdout.trim();
const keyctl = (...words) => spawnSync("/usr/bin/keyctl", words, { encoding: "utf8" }).stdout.trim();
`;
		const leave = `${walk}
let left = 0;
for (const folder of folders) { try { fs.writeFileSync(folder + "/sepia-eval-left", "x"); left++; } catch {} }
cgroup("mkdir /tmp/cg/sepia-eval-left");
keyctl("add", "user", "sepia-eval-left", "seen", "@s");
keyctl("add", "user", "sepia-eval-left", "seen", "@u");
process.stdout.write(String(left));`;
		const look = `${walk}
const found = folders.filter((folder) => fs.existsSync(folder + "/sepia-eval-left"));
const inCgroups = cgroup("if [ -d /tmp/cg/sepia-eval-left ]; then rmdir /tmp/cg/sepia-eval-left; echo seen; fi");
const keys = [keyctl("search", "@s", "user", "sepia-eval-left"), keyctl("search", "@u", "user", "sepia-eval-left")].filter(Boolean);
process.stdout.write(JSON.stringify({ found, inCgroups, keys }));`;
		const { workspace } = folders("");
		const first = await confinement.run(["node", "--input-type=module", "-e", leave], workspace, [], 60);
		assert.equal(first.exit, 0, first.stderr);
		// What the first trial could write, it wrote: its own /tmp and /dev/shm at least, so the walk reached the places it may write.
		assert.ok(Number(first.stdout.toString("utf8")) >= 2, first.stdout.toString("utf8"));
		const second = await confinement.run(["node", "--input-type=module", "-e", look], workspace, [], 60);
		assert.equal(second.exit, 0, second.stderr);
		assert.deepEqual(JSON.parse(second.stdout.toString("utf8")), { found: [], inCgroups: "", keys: [] });
	});

	it("runs on a copy of its own, made inside the namespace: the folder it is given is read, and never written", async () => {
		const { workspace } = folders("");
		writeFileSync(path.join(workspace, "given.txt"), "from the runner");
		const result = await confinement.run(
			[
				"node",
				"-e",
				`const fs = require("node:fs");
if (fs.readFileSync("given.txt", "utf8") !== "from the runner") process.exit(2);
try { fs.writeFileSync(${JSON.stringify(`${SOURCE_MOUNT}/written`)}, "x"); process.exit(3); } catch {}
fs.writeFileSync("written", "by the trial");`,
			],
			workspace,
			[],
			30,
		);
		assert.equal(result.exit, 0, result.stderr);
		assert.equal(result.copied, true);
		assert.equal(existsSync(path.join(workspace, "written")), false);
	});

	it("runs nothing of the workspace when its copy fails, and says the copy failed", async () => {
		const { workspace } = folders("");
		writeFileSync(path.join(workspace, "locked"), "unreadable");
		chmodSync(path.join(workspace, "locked"), 0o000);
		const result = await confinement.run(["node", "-e", 'process.stdout.write("ran")'], workspace, [], 30);
		assert.equal(result.copied, false);
		assert.equal(result.stdout.length, 0);
		assert.notEqual(result.exit, 0);
	});

	it("holds no environment of the runner, in the command or in any process of the namespace", async () => {
		process.env.SEPIA_EVAL_PLANTED = "a value of the runner's";
		try {
			const { result } = await run(
				confinement,
				`import { readFileSync, readdirSync } from "node:fs";
const environments = readdirSync("/proc").filter((name) => /^[0-9]+$/.test(name)).map((pid) => { try { return readFileSync("/proc/" + pid + "/environ", "latin1"); } catch { return ""; } });
process.stdout.write(JSON.stringify({ own: process.env.SEPIA_EVAL_PLANTED ?? null, seen: environments.some((text) => text.includes("SEPIA_EVAL_PLANTED")) }));
`,
			);
			assert.equal(result.exit, 0, result.stderr);
			assert.deepEqual(JSON.parse(result.stdout.toString("utf8")), { own: null, seen: false });
		} finally {
			delete process.env.SEPIA_EVAL_PLANTED;
		}
	});

	it("holds nothing of the machine but the allowed root: no home, no /var, no /nix/var, no runner's folder", async () => {
		const outside = path.join(scratch("outside"), "planted");
		writeFileSync(outside, "outside the workspace");
		const places = [realpathSync(os.homedir()), realpathSync(os.userInfo().homedir), "/var", "/nix/var", "/run", "/home", outside].filter((place) => existsSync(place));
		const node = realpathSync(process.execPath);
		const { result } = await run(
			confinement,
			`import { existsSync, readdirSync } from "node:fs";
const node = ${JSON.stringify(node)};
const shown = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => { const at = folder + "/" + entry.name; if (at === node) return []; return node.startsWith(at + "/") && entry.isDirectory() ? shown(at) : [at]; });
process.stdout.write(JSON.stringify(${JSON.stringify(places)}.flatMap((place) => !existsSync(place) ? [] : node.startsWith(place + "/") ? shown(place) : [place]).slice(0, 20)));
`,
		);
		assert.equal(result.exit, 0, result.stderr);
		assert.deepEqual(JSON.parse(result.stdout.toString("utf8")), []);
	});

	it("reaches no server of the machine, the loopback of the runner included", async () => {
		const server = createServer((socket) => socket.end("reached"));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const port = (server.address() as { port: number }).port;
		try {
			const { result } = await run(
				confinement,
				`import { connect } from "node:net";
const socket = connect(${port}, "127.0.0.1");
socket.on("data", () => { console.log("reached the runner's server"); process.exit(1); });
socket.on("error", () => process.exit(0));
`,
			);
			assert.equal(result.exit, 0, result.stdout.toString("utf8") + result.stderr);
		} finally {
			server.close();
		}
	});

	it("cannot write its checker files nor the root, and writes its workspace", async () => {
		const { result } = await run(
			confinement,
			`import { readFileSync, writeFileSync } from "node:fs";
try { writeFileSync(${JSON.stringify(`${CHECKER_MOUNT}/check.mjs`)}, ""); console.log("wrote its own files"); process.exit(1); } catch {}
try { writeFileSync("/usr/planted", ""); console.log("wrote the root"); process.exit(1); } catch {}
writeFileSync(${JSON.stringify(`${WORKSPACE_MOUNT}/written`)}, "by the trial");
if (readFileSync("written", "utf8") !== "by the trial") process.exit(1);
`,
		);
		assert.equal(result.exit, 0, result.stdout.toString("utf8") + result.stderr);
	});

	it("is ended whole when the trial's time is up", { timeout: 30_000 }, async () => {
		// A broken deadline must yield a normal exit and fail this assertion, even under mutation.
		const { result } = await run(confinement, "setTimeout(() => {}, 5000);\n", 1);
		assert.equal(result.timedOut, true);
		assert.equal(result.exit, null);
	});

	it("gives back its output up to a bound, saying when it went past it, and the tail of its error output", async () => {
		const { result } = await run(confinement, `process.stdout.write("x".repeat(${STDOUT_LIMIT} + 10)); process.stderr.write("y".repeat(200000) + "END");\n`);
		assert.equal(result.exit, 0);
		assert.equal(result.stdout.length, STDOUT_LIMIT);
		assert.equal(result.stdoutOver, true);
		assert.equal(result.stderr.length, OUTPUT_TAIL);
		assert.ok(result.stderr.endsWith("END"));
	});

	it("gives back its output as the bytes it wrote, a character cut across two writes included", async () => {
		const { result } = await run(confinement, "process.stdout.write(Buffer.from([0xe2, 0x82])); setTimeout(() => process.stdout.write(Buffer.from([0xac])), 100);\n");
		assert.equal(result.exit, 0, result.stderr);
		assert.ok(Buffer.from(result.stdout).equals(Buffer.from([0xe2, 0x82, 0xac])), JSON.stringify([...Buffer.from(result.stdout)]));
	});
});
