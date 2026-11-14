/**
 * What the observer of the guarantee tests reads in a trace: the calls below are the ones
 * strace printed for real programs.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { effectsOf } from "./guarantee/observe.ts";

const sandbox = { root: "/sandbox", tmp: "/sandbox/tmp" };

// `rg -P a data.txt`, the ripgrep devbox gives: PCRE2 keeps the code it compiles in a memory file.
const ON_A_MEMORY_FILE = ['7 memfd_create("sljit", MFD_CLOEXEC) = 3</memfd:sljit>(deleted)', "7 fchmod(3</memfd:sljit>(deleted), 000) = 0", "7 ftruncate(3</memfd:sljit>(deleted), 65536) = 0"];
// `truncate -s 3 copy.txt`.
const ON_A_FILE = "7 ftruncate(3</sandbox/workspace/copy.txt>, 3) = 0";

describe("what a traced line changed", () => {
	it("is not what a program does to a memory file it made: no file is touched", () => {
		assert.deepEqual(effectsOf(ON_A_MEMORY_FILE.join("\n"), sandbox).changes, []);
	});

	it("is what a program does to a file by its descriptor, and to a descriptor that is only named like a memory file", () => {
		assert.deepEqual(effectsOf(ON_A_FILE, sandbox).changes, ["ftruncate(3</workspace/copy.txt>, 3) = 0"]);
		// No call of the trace made this one: a file removed while it is open may be named the same.
		assert.deepEqual(effectsOf(ON_A_MEMORY_FILE.slice(1).join("\n"), sandbox).changes, ["fchmod(3</memfd:sljit>(deleted), 000) = 0", "ftruncate(3</memfd:sljit>(deleted), 65536) = 0"]);
		// A memory file that could not be made is none.
		const notMade = ['7 memfd_create("sljit", MFD_CLOEXEC) = -1 ENOMEM (Cannot allocate memory)', ON_A_MEMORY_FILE[1]];
		assert.equal(effectsOf(notMade.join("\n"), sandbox).changes.length, 1);
	});
});
