/**
 * Where a trial of a checker runs: a bwrap namespace that holds what the trial needs and nothing
 * else of the machine.
 *
 * - The root is made of an allow-list, read-only: `/usr` and `/etc`, the links of a merged `/usr`
 *   (`/bin`, `/lib`, …) as they are, `/nix/store` where it is, and the runner's node binary alone.
 *   Nothing else of the machine is there: no home, no `/run`, no `/var`, no sockets of the host's
 *   services, no folder of the runner. `/tmp` is an empty tmpfs of bounded size.
 * - The checker files a trial names are bound read-only, one by one, under CHECKER_MOUNT. The copy of
 *   the workspace the runner made for the trial is bound read-only at SOURCE_MOUNT and copied, inside
 *   the namespace, to WORKSPACE_MOUNT, the trial's directory: what the trial writes lands in the
 *   namespace's `/tmp`, a tmpfs of TMP_SIZE bytes, never on the runner's disk. The copy is made
 *   before any code of the workspace runs, and says it was made on a descriptor of its own, closed
 *   before the trial's command starts: a trial whose copy failed ran nothing of the workspace, and
 *   is told apart from one whose command failed.
 * - No network, processes of their own, a session of their own, a host name of their own, a
 *   `/dev/shm` of SHM_SIZE bytes. bwrap is started with no environment at all (`/proc/1/environ` of
 *   the namespace is its): the trial's command inherits nothing from it, and is given four variables.
 * - No keyring of the kernel: a seccomp filter refuses `add_key`, `request_key` and `keyctl`, and every
 *   call of another ABI than x86-64's, and `/proc/keys` reads empty. The session keyring a process
 *   inherits is not namespaced: without this, a key one trial adds is read by the next, and the
 *   runner's own keys are read by every trial.
 * - No capability, and no way to get one: nothing of the namespace holds a capability, and no user
 *   namespace can be made inside it (`--disable-userns`). One made inside would make its maker root
 *   of it, able to mount the cgroups the runner runs in (cgroup2 is not namespaced by bwrap): from
 *   there a trial writes the runner's limits, freezes or kills it, and leaves folders the next
 *   trial and the next run see. What is left a process with no capability may change is what its
 *   own user may, and that is the namespace's tmpfs alone.
 *
 * What a trial gives back — its exit status and what it wrote on its output — is read by the
 * runner, which decides the verdict: no process that ran code of the workspace decides anything.
 *
 * bwrap is the one a run names, owned by root or the pinned, fully sealed qualification image.
 * It is opened once, hashed from that descriptor, and started through `/proc/self/fd/N`, so
 * the program that runs is the one that was hashed.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readlinkSync, readSync, realpathSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Readable, Writable } from "node:stream";
import { DEFAULT_LIMITS } from "./tree.ts";

export const WORKSPACE_MOUNT = "/tmp/eval/workspace";
/** Where the runner's copy of the workspace is bound, read-only, to be copied to WORKSPACE_MOUNT. */
export const SOURCE_MOUNT = "/tmp/eval/source";
export const CHECKER_MOUNT = "/tmp/eval/checker";
/** The host name a trial's calls for it give. The machine's `/etc` is bound whole: its `hostname` and `machine-id` say the machine's. */
export const HOST_NAME = "eval";
/** The tail of a trial's error output kept as evidence; it is never put in a receipt. */
export const OUTPUT_TAIL = 64 * 1024;
/** The bytes of a trial's output read for a verdict: past them, the trial meets no expectation on its output. */
export const STDOUT_LIMIT = 1 << 20;
/** The page a tmpfs counts a file in: a file of one byte takes one. */
export const TMPFS_PAGE = 4096;
/** What a trial may write beside its copy of the workspace. */
export const TRIAL_ROOM = 64 * 1024 * 1024;
/**
 * The size of the namespace's `/tmp`, which holds the trial's copy of the workspace: a tmpfs counts
 * pages, not bytes, so the largest workspace the runner copies whole (DEFAULT_LIMITS) takes its bytes
 * and one more page for each of its entries at most, and the trial has TRIAL_ROOM beside it.
 */
export const TMP_SIZE = DEFAULT_LIMITS.bytes + DEFAULT_LIMITS.entries * TMPFS_PAGE + TRIAL_ROOM;
/** The size of the namespace's `/dev/shm`. */
export const SHM_SIZE = 16 * 1024 * 1024;
/** The descriptor bwrap reads the seccomp filter from, and the one the copy says it was made on. */
const SECCOMP_FD = 3;
const COPIED_FD = 4;
/**
 * The trial's first command, before anything of the workspace: copy, say so, let go of the
 * runner's descriptors, then become the trial's command. A copy that fails runs nothing more.
 */
const COPY_THEN_RUN = `cp -RPp ${SOURCE_MOUNT}/. ${WORKSPACE_MOUNT}/ && printf c >&${COPIED_FD} && exec ${SECCOMP_FD}>&- ${COPIED_FD}>&- && exec "$@"; exit 125`;
/** The folders of the root bound read-only when they are folders, and made as the same links when they are links. */
const ROOT_ALLOWED = ["/usr", "/etc", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/nix/store"];

export class ConfinementRefused extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ConfinementRefused";
	}
}

export interface TrialRun {
	/** The command's exit status; null when it was ended by a signal or did not start. */
	exit: number | null;
	signal: string | null;
	timedOut: boolean;
	wallMs: number;
	/** The bytes the command wrote on its output, STDOUT_LIMIT at most. */
	stdout: Buffer;
	/** Whether the output went past STDOUT_LIMIT. */
	stdoutOver: boolean;
	/** Whether the workspace was copied into the namespace: when not, nothing of it ran. */
	copied: boolean;
	/** The last OUTPUT_TAIL characters of its error output. */
	stderr: string;
	/** Why the command could not be started, when it could not. */
	startError?: string;
}

/** A checker file bound into a trial: its real path, and its name under CHECKER_MOUNT. */
export interface Mounted {
	source: string;
	name: string;
}

function isBelow(folder: string, place: string): boolean {
	return place === folder || place.startsWith(`${folder}/`);
}

/** The arguments that make the root: each allowed entry as the folder or the link it is on this machine. */
function rootArguments(node: string): string[] {
	const args: string[] = [];
	const bound: string[] = [];
	for (const entry of ROOT_ALLOWED) {
		const stats = lstatSync(entry, { throwIfNoEntry: false });
		if (stats === undefined) continue;
		if (stats.isSymbolicLink()) args.push("--symlink", readlinkSync(entry), entry);
		else if (stats.isDirectory()) {
			args.push("--ro-bind", entry, entry);
			bound.push(entry);
		}
	}
	if (!bound.some((folder) => isBelow(folder, node))) args.push("--ro-bind", node, node);
	return args;
}

/** One instruction of a classic BPF program, as the kernel reads it: code, two jumps, an operand. */
function instruction(code: number, jumpTrue: number, jumpFalse: number, operand: number): Buffer {
	const bytes = Buffer.alloc(8);
	bytes.writeUInt16LE(code, 0);
	bytes.writeUInt8(jumpTrue, 2);
	bytes.writeUInt8(jumpFalse, 3);
	bytes.writeUInt32LE(operand >>> 0, 4);
	return bytes;
}

/** The system calls of the kernel's keyrings on x86-64: add_key, request_key, keyctl. */
export const KEYRING_CALLS = [248, 249, 250] as const;

/**
 * The seccomp filter of every trial: the calls of the keyrings refused with EPERM, and so is every
 * call of another ABI (i386's, x32's), whose numbers name other calls; anything else allowed.
 */
export function trialFilter(): Buffer {
	if (process.arch !== "x64" || os.endianness() !== "LE") throw new ConfinementRefused(`The checker's confinement is written for x86-64: this runner is ${process.arch}`);
	const LOAD_WORD = 0x20; // BPF_LD | BPF_W | BPF_ABS
	const JUMP_EQUAL = 0x15; // BPF_JMP | BPF_JEQ | BPF_K
	const JUMP_SET = 0x45; // BPF_JMP | BPF_JSET | BPF_K
	const RETURN = 0x06; // BPF_RET | BPF_K
	const ARCH_X86_64 = 0xc000003e;
	const X32_CALL = 0x40000000;
	const ALLOW = 0x7fff0000;
	const REFUSE = 0x00050000 | 1; // SECCOMP_RET_ERRNO | EPERM
	const [addKey, requestKey, keyctl] = KEYRING_CALLS;
	return Buffer.concat([
		instruction(LOAD_WORD, 0, 0, 4), // the ABI of the call
		instruction(JUMP_EQUAL, 1, 0, ARCH_X86_64),
		instruction(RETURN, 0, 0, REFUSE),
		instruction(LOAD_WORD, 0, 0, 0), // its number
		instruction(JUMP_SET, 0, 1, X32_CALL),
		instruction(RETURN, 0, 0, REFUSE),
		instruction(JUMP_EQUAL, 3, 0, addKey),
		instruction(JUMP_EQUAL, 2, 0, requestKey),
		instruction(JUMP_EQUAL, 1, 0, keyctl),
		instruction(RETURN, 0, 0, ALLOW),
		instruction(RETURN, 0, 0, REFUSE),
	]);
}

/** The program the self-check makes real calls of the kernel with: node cannot make a system call of its choosing. */
export const NATIVE_PROBE_PROGRAM = "/usr/bin/python3";
/**
 * Calls of the kernel a trial could make, and what they must give inside the namespace: the
 * keyrings' calls and a call of x32 refused with EPERM by the filter (outside it the first ones
 * work and the last gives ENOSYS where x32 is off), `unshare(CLONE_NEWUSER)` failing, no capability
 * in any set but the bounding one, and new privileges barred. Every argument is a C long.
 */
export const NATIVE_PROBE = [
	"import ctypes, sys",
	"libc = ctypes.CDLL(None, use_errno=True)",
	"def call(number, *args):",
	"    ctypes.set_errno(0)",
	"    result = libc.syscall(ctypes.c_long(number), *(ctypes.c_long(a) for a in args))",
	"    return 0 if result != -1 else ctypes.get_errno()",
	"failed = []",
	`for name, number, args in (("add_key", ${KEYRING_CALLS[0]}, (0, 0, 0, 0, 0)), ("request_key", ${KEYRING_CALLS[1]}, (0, 0, 0, 0)), ("keyctl", ${KEYRING_CALLS[2]}, (0, -3, 0, 0, 0)), ("a call of x32", 0x40000000 | 39, ())):`,
	"    if call(number, *args) != 1: failed.append(name + ' is not refused with EPERM')",
	"if call(272, 0x10000000) == 0: failed.append('a user namespace can be made')",
	"status = dict(line.split(':\t', 1) for line in open('/proc/self/status').read().splitlines() if ':\t' in line)",
	"for key in ('CapInh', 'CapPrm', 'CapEff', 'CapAmb'):",
	"    if int(status.get(key, 'f'), 16) != 0: failed.append(key + ' is ' + status.get(key, 'not listed'))",
	"if status.get('NoNewPrivs', '0').strip() != '1': failed.append('new privileges can be gained')",
	"if failed: print('; '.join(failed)); sys.exit(1)",
].join("\n");

// The outer test namespace does not map the host's root UID. Its supervisor
// can hand us the pinned static Linux image via its own anonymous descriptor.
// Require kernel seals before hashing. Even the owner cannot modify those bytes.
const SEALED_LAUNCHER = "ed89456e9833a317f9bedcd83b042cf402569568c6a75b9a0d5d413f84f6bc726cbfce70f8621c3c70b15dc0c6994e40";
function sealed(fd: number): boolean {
	const check = [
		"import fcntl, sys",
		"needed = fcntl.F_SEAL_WRITE | fcntl.F_SEAL_GROW | fcntl.F_SEAL_SHRINK | fcntl.F_SEAL_SEAL",
		"sys.exit(0 if fcntl.fcntl(3, fcntl.F_GET_SEALS) & needed == needed else 1)",
	].join("\n");
	return spawnSync(NATIVE_PROBE_PROGRAM, ["-ISB", "-c", check], {
		env: {}, stdio: ["ignore", "ignore", "ignore", fd], timeout: 5000,
	}).status === 0;
}

export class Confinement {
	readonly sha256: string;
	private fd: number | undefined;
	/** The runner's node binary, by its real path. */
	readonly node = realpathSync(process.execPath);
	private readonly root: string[];

	private constructor(fd: number, sha256: string) {
		this.fd = fd;
		this.sha256 = sha256;
		this.root = rootArguments(this.node);
	}

	/** Hold a system launcher or the sealed qualification image, both with the expected digest. */
	static open(program: string, expectedSha256: string): Confinement {
		if (!/^[0-9a-f]{64}$/.test(expectedSha256)) throw new ConfinementRefused(`The sha256 of bwrap is 64 lower-case hexadecimal digits: ${JSON.stringify(expectedSha256)}`);
		if (!path.isAbsolute(program)) throw new ConfinementRefused(`bwrap is named by an absolute path: ${program}`);
		const descriptor = /^\/proc\/[1-9]\d*\/fd\/[0-9]+$/.test(program);
		const fd = openSync(program, constants.O_RDONLY | constants.O_NONBLOCK | (descriptor ? 0 : constants.O_NOFOLLOW));
		try {
			const stats = fstatSync(fd);
			if (!stats.isFile()) throw new ConfinementRefused(`${program} is not a regular file`);
			// A file its owner may write can be rewritten in place, under the descriptor held: root's alone is out of the runner's reach.
			if (descriptor) {
				if (stats.nlink !== 0 || stats.size !== 1_103_704 || !sealed(fd)) throw new ConfinementRefused("Expected a sealed launcher descriptor");
			} else if (stats.uid !== 0) throw new ConfinementRefused(`${program} is not owned by root (uid ${stats.uid}): another program could rewrite it after it is hashed`);
			if ((stats.mode & 0o022) !== 0) throw new ConfinementRefused(`${program} may be written by others (mode ${(stats.mode & 0o777).toString(8)})`);
			const pin = descriptor ? createHash("sha384") : undefined;
			const hash = createHash("sha256");
			const buffer = Buffer.alloc(1 << 20);
			for (let position = 0; ; ) {
				const read = readSync(fd, buffer, 0, buffer.length, position);
				if (read === 0) break;
				hash.update(buffer.subarray(0, read));
				pin?.update(buffer.subarray(0, read));
				position += read;
			}
			if (pin && pin.digest("hex") !== SEALED_LAUNCHER) throw new ConfinementRefused("Unknown sealed launcher");
			const sha256 = hash.digest("hex");
			if (sha256 !== expectedSha256) throw new ConfinementRefused(`${program} has the sha256 ${sha256}, not the ${expectedSha256} it was given`);
			return new Confinement(fd, sha256);
		} catch (error) {
			closeSync(fd);
			throw error;
		}
	}

	/** The program that starts bwrap: the descriptor held, never the name. */
	private program(): string {
		if (this.fd === undefined) throw new ConfinementRefused("The confinement was closed");
		return `/proc/self/fd/${this.fd}`;
	}

	/** bwrap's arguments for a trial on `workspace` with the checker files `mounts`, then the trial's command. */
	argsFor(argv: readonly string[], workspace: string, mounts: readonly Mounted[]): string[] {
		if (!path.isAbsolute(workspace)) throw new ConfinementRefused("The workspace of a trial is an absolute path");
		const [first, ...rest] = argv;
		if (first === undefined) throw new ConfinementRefused("A trial has a command");
		const command = first === "node" ? this.node : first;
		if (!path.isAbsolute(command)) throw new ConfinementRefused(`A trial's program is "node" or an absolute path: ${first}`);
		const bound = mounts.flatMap((mount) => {
			if (!path.isAbsolute(mount.source) || mount.name.split("/").some((part) => part === "" || part === "." || part === "..")) throw new ConfinementRefused(`A checker file is bound by an absolute source and a contained name: ${mount.source} as ${mount.name}`);
			return ["--ro-bind", mount.source, `${CHECKER_MOUNT}/${mount.name}`];
		});
		// What the kernel lists of the keyrings a process may see, the runner's session keyring among them.
		// --dev-bind: bwrap mounts any other bind nodev, and a device on a nodev mount opens with EACCES.
		const keys = ["/proc/keys", "/proc/key-users"].filter((file) => existsSync(file)).flatMap((file) => ["--dev-bind", "/dev/null", file]);
		return [
			"--die-with-parent",
			"--new-session",
			"--unshare-all",
			// --unshare-all only tries the user namespace; --disable-userns needs it made for certain.
			"--unshare-user",
			"--disable-userns",
			"--hostname", HOST_NAME,
			...this.root,
			"--dev", "/dev",
			"--perms", "1777",
			"--size", String(SHM_SIZE),
			"--tmpfs", "/dev/shm",
			"--proc", "/proc",
			...keys,
			"--size", String(TMP_SIZE),
			"--tmpfs", "/tmp",
			...bound,
			"--ro-bind", workspace, SOURCE_MOUNT,
			"--dir", WORKSPACE_MOUNT,
			"--chdir", WORKSPACE_MOUNT,
			"--setenv", "PATH", "/usr/local/bin:/usr/bin:/bin",
			"--setenv", "HOME", "/tmp",
			"--setenv", "TMPDIR", "/tmp",
			"--setenv", "LANG", "C.UTF-8",
			"--seccomp", String(SECCOMP_FD),
			"--",
			"/bin/sh",
			"-c",
			COPY_THEN_RUN,
			"sh",
			command,
			...rest,
		];
	}

	/** Runs a trial to its end, or until its time is up or `stop` is aborted, when its whole namespace is ended. */
	run(argv: readonly string[], workspace: string, mounts: readonly Mounted[], timeoutSeconds: number, stop?: AbortSignal): Promise<TrialRun> {
		const args = this.argsFor(argv, workspace, mounts);
		const started = Date.now();
		const filter = trialFilter();
		return new Promise((resolve) => {
			const stdout: Buffer[] = [];
			let stdoutBytes = 0;
			let stdoutOver = false;
			let stderr = "";
			let copied = false;
			let timedOut = false;
			let startError: string | undefined;
			// bwrap itself gets no environment: what it keeps is readable as /proc/1/environ of the namespace.
			const child = spawn(this.program(), args, { stdio: ["ignore", "pipe", "pipe", "pipe", "pipe"], detached: true, env: {} });
			const seccomp = child.stdio[SECCOMP_FD] as Writable;
			// A filter bwrap could not read is a namespace bwrap does not make: its exit says so.
			seccomp.on("error", (error: NodeJS.ErrnoException) => {
				startError ??= `the seccomp filter could not be handed: ${error.code ?? error.message}`;
			});
			seccomp.end(filter);
			(child.stdio[COPIED_FD] as Readable).on("data", () => {
				copied = true;
			});
			(child.stdio[1] as Readable).on("data", (chunk: Buffer) => {
				if (stdoutOver) return;
				const room = STDOUT_LIMIT - stdoutBytes;
				if (chunk.length > room) {
					stdout.push(chunk.subarray(0, room));
					stdoutBytes = STDOUT_LIMIT;
					stdoutOver = true;
					return;
				}
				stdout.push(chunk);
				stdoutBytes += chunk.length;
			});
			(child.stdio[2] as Readable).on("data", (chunk: Buffer) => {
				stderr = (stderr + chunk.toString("utf8")).slice(-OUTPUT_TAIL);
			});
			const endAll = () => {
				if (child.pid === undefined) return;
				try {
					process.kill(-child.pid, "SIGKILL");
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
				}
			};
			const timer = setTimeout(() => {
				timedOut = true;
				endAll();
			}, timeoutSeconds * 1000);
			if (stop?.aborted) endAll();
			else stop?.addEventListener("abort", endAll, { once: true });
			child.on("error", (error) => {
				startError = (error as NodeJS.ErrnoException).code ?? error.message;
			});
			child.on("close", (exit, signal) => {
				clearTimeout(timer);
				stop?.removeEventListener("abort", endAll);
				resolve({ exit, signal, timedOut, wallMs: Date.now() - started, stdout: Buffer.concat(stdout), stdoutOver, stderr, copied, ...(startError === undefined ? {} : { startError }) });
			});
		});
	}

	/**
	 * Whether the namespace is what this file says, seen from inside it, through the very start a
	 * trial gets: the root holds the allowed entries alone (and the way to the node binary), the root,
	 * the checker files and the runner's copy cannot be written, the trial's copy can and lies on a
	 * tmpfs of TMP_SIZE bytes at most, `/dev/shm` holds SHM_SIZE bytes at most, no network but the
	 * loopback, its own host name, a seccomp filter on, no keyring listed, no process of the namespace
	 * holds an environment but the command's four variables. Then, by real calls of the kernel made by
	 * NATIVE_PROBE, what a look at files cannot certify: the calls of the keyrings and a call of x32 are
	 * refused with EPERM (the filter is this file's, not only some filter), no user namespace can be
	 * made, no capability is held and none can be gained. Throws, naming what does not hold; the runner
	 * starts no arm before it holds. `checkerFile` is a file the check binds as a checker file.
	 */
	async selfCheck(workspace: string, checkerFile: string): Promise<void> {
		const allowedTops = [...ROOT_ALLOWED.map((entry) => entry.split("/")[1]), "dev", "proc", "tmp"];
		const probe = [
			'const fs = require("node:fs"), os = require("node:os");',
			"const failed = [];",
			"const writable = (p) => { try { fs.writeFileSync(p, 'x'); fs.unlinkSync(p); return true; } catch { return false; } };",
			// What the root holds beyond the allowed entries is the way to the node binary, and nothing else.
			`const allowed = ${JSON.stringify(allowedTops)}, node = ${JSON.stringify(this.node)};`,
			"const shown = (folder) => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => { const at = (folder === '/' ? '' : folder) + '/' + entry.name; if (folder === '/' && allowed.includes(entry.name)) return []; if (at === node) return []; return node.startsWith(at + '/') && entry.isDirectory() ? shown(at) : [at]; });",
			'const seen = shown("/"); if (seen.length !== 0) failed.push("the root holds " + seen.slice(0, 5).join(", "));',
			'if (writable("/usr/sepia-eval-probe") || writable("/etc/sepia-eval-probe")) failed.push("the root can be written");',
			`if (writable(${JSON.stringify(`${CHECKER_MOUNT}/probe`)})) failed.push("the checker files can be written");`,
			`if (writable(${JSON.stringify(`${SOURCE_MOUNT}/sepia-eval-probe`)})) failed.push("the runner's copy of the workspace can be written");`,
			`if (!writable(${JSON.stringify(`${WORKSPACE_MOUNT}/sepia-eval-probe`)})) failed.push("the workspace cannot be written");`,
			// A tmpfs, by its magic number, of a size no larger than the one asked for.
			`const bounded = (folder, size) => { const stats = fs.statfsSync(folder); return stats.type === 0x01021994 && stats.blocks * stats.bsize <= size; };`,
			`if (!bounded(${JSON.stringify(WORKSPACE_MOUNT)}, ${TMP_SIZE})) failed.push("the workspace is not on a tmpfs of ${TMP_SIZE} bytes at most");`,
			`if (!bounded("/dev/shm", ${SHM_SIZE})) failed.push("/dev/shm is not a tmpfs of ${SHM_SIZE} bytes at most");`,
			`if (os.hostname() !== ${JSON.stringify(HOST_NAME)}) failed.push("the host name is " + os.hostname());`,
			'if (!/^Seccomp:\\t2$/m.test(fs.readFileSync("/proc/self/status", "utf8"))) failed.push("no seccomp filter is on");',
			'for (const file of ["/proc/keys", "/proc/key-users"]) if (fs.existsSync(file) && fs.readFileSync(file).length !== 0) failed.push(file + " lists keyrings");',
			'const outside = Object.keys(os.networkInterfaces()).filter((name) => name !== "lo");',
			'if (outside.length > 0) failed.push("network interfaces: " + outside.join(", "));',
			// bwrap sets PWD, to the directory it was given.
			'if (Object.keys(process.env).filter((name) => name !== "PWD").sort().join(",") !== "HOME,LANG,PATH,TMPDIR") failed.push("environment: " + Object.keys(process.env).join(","));',
			"for (const pid of fs.readdirSync('/proc').filter((name) => /^[0-9]+$/.test(name) && Number(name) !== process.pid)) { let text = ''; try { text = fs.readFileSync('/proc/' + pid + '/environ', 'latin1'); } catch { continue; } if (text.length !== 0) failed.push('process ' + pid + ' holds an environment'); }",
			"if (failed.length > 0) { console.log(failed.join('; ')); process.exit(1); }",
		].join("\n");
		if (!existsSync(checkerFile)) throw new ConfinementRefused(`The self-check binds ${checkerFile}, which is not there`);
		const run = await this.run(["node", "-e", probe], workspace, [{ source: checkerFile, name: "probe" }], 60);
		if (run.startError !== undefined) throw new ConfinementRefused(`bwrap could not be started: ${run.startError}`);
		if (!run.copied) throw new ConfinementRefused(`The checker's namespace did not copy the workspace (status ${run.exit}): ${run.stderr.trim().slice(0, 2000)}`);
		if (run.timedOut || run.exit !== 0) throw new ConfinementRefused(`The checker's namespace is not what it must be (status ${run.exit}): ${`${run.stdout.toString("utf8")}${run.stderr}`.trim().slice(0, 2000)}`);
		if (!existsSync(NATIVE_PROBE_PROGRAM)) throw new ConfinementRefused(`The checker's namespace is certified by real calls of the kernel that ${NATIVE_PROBE_PROGRAM} makes, and it is not there`);
		const native = await this.run([NATIVE_PROBE_PROGRAM, "-I", "-c", NATIVE_PROBE], workspace, [], 60);
		if (native.startError !== undefined || !native.copied || native.timedOut || native.exit !== 0) throw new ConfinementRefused(`The checker's namespace is not what it must be, by the calls of the kernel made inside it (status ${native.exit}): ${`${native.stdout.toString("utf8")}${native.stderr}`.trim().slice(0, 2000)}`);
	}

	close(): void {
		if (this.fd !== undefined) closeSync(this.fd);
		this.fd = undefined;
	}
}
