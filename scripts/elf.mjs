#!/usr/bin/env node
/**
 * The program interpreter a 64-bit ELF file names (its `PT_INTERP` header), if any.
 *
 *   node scripts/elf.mjs static <file>
 *
 * ends with 1, naming the interpreter, when the file names one: such a program starts only where
 * that loader stands, and the carrier of the standalone binary must start anywhere.
 */

import { closeSync, existsSync, openSync, readSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PT_INTERP = 3;
/** The size of the ELF header of a 64-bit file. */
const HEADER = 64;

/** `length` bytes of an open file from `offset`, all of them or an error. */
function bytesAt(fd, offset, length, file) {
	const buffer = Buffer.alloc(length);
	const read = readSync(fd, buffer, 0, length, offset);
	if (read !== length) throw new Error(`${file} ends before its byte ${offset + length}`);
	return buffer;
}

/** The interpreter `file` names, or undefined when it names none. */
export function interpreterOf(file) {
	const fd = openSync(file, "r");
	try {
		const header = Buffer.alloc(HEADER);
		const read = readSync(fd, header, 0, HEADER, 0);
		// "\x7fELF", class 2 (64 bits), data 1 (little-endian).
		if (read !== HEADER || header.readUInt32BE(0) !== 0x7f454c46 || header[4] !== 2 || header[5] !== 1) {
			throw new Error(`${file} is no 64-bit little-endian ELF file`);
		}
		const tableAt = Number(header.readBigUInt64LE(0x20));
		const entrySize = header.readUInt16LE(0x36);
		const entries = header.readUInt16LE(0x38);
		for (let index = 0; index < entries; index++) {
			const entry = bytesAt(fd, tableAt + index * entrySize, 56, file);
			if (entry.readUInt32LE(0) !== PT_INTERP) continue;
			const named = bytesAt(fd, Number(entry.readBigUInt64LE(8)), Number(entry.readBigUInt64LE(32)), file);
			const end = named.indexOf(0);
			return named.subarray(0, end === -1 ? named.length : end).toString("utf8");
		}
		return undefined;
	} finally {
		closeSync(fd);
	}
}

// node runs the file a link leads to, and keeps the link in the script it hands this one: the
// script is this program when it reaches this very file.
if (process.argv[1] !== undefined && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	const [word, file] = process.argv.slice(2);
	if (word !== "static" || file === undefined) {
		console.error("usage: node scripts/elf.mjs static <file>");
		process.exit(2);
	}
	const interpreter = interpreterOf(file);
	if (interpreter !== undefined) {
		console.error(`${file} names the program interpreter ${interpreter}: it starts only where that loader stands. Build it with CGO_ENABLED=0.`);
		process.exit(1);
	}
}
