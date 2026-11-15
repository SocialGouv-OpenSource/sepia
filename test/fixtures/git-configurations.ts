/**
 * Texts of a configuration generated over git's own grammar, and what the git of this
 * machine lists of each: the reader of `extensions/permissions/started-by-itself.ts` is held
 * against `git config --list --show-origin -z`, never against a list of shapes.
 *
 * A text is every sequence of a few pieces of git's alphabet, put where a line stands, where
 * a value stands, behind the name of a section, at the start of a file and at its end; and a
 * line a person writes, with its line ends and its start varied. Each is followed by an
 * `[include]` of a file that holds one setting, but the ones that end where the pieces do:
 * whether git reads that setting says whether the text above ended where this takes it to
 * end.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** The mark some editors put at the start of a text. */
export const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/** The file every generated text includes, beside it, and what it holds. */
export const INCLUDED = "more.inc";
export const INCLUDED_TEXT = "[reached]\n\tfrom = the file included\n";
const INCLUDE = `\n[include]\n\tpath = ${INCLUDED}\n`;

/** Every sequence of one to `longest` pieces. */
function sequences(pieces: readonly string[], longest: number): string[] {
	const made: string[] = [];
	let last = [""];
	for (let length = 1; length <= longest; length++) {
		last = last.flatMap((start) => pieces.map((piece) => start + piece));
		made.push(...last);
	}
	return made;
}

/** The pieces git's reader gives a meaning to, and a letter. */
const ALPHABET = ["[", "]", '"', "\\", "#", ";", "=", "\n", "\r", "\t", " ", BYTE_ORDER_MARK, "a"];
/** The pieces a value is made of. */
const OF_A_VALUE = ["a", " ", '"', "\\", "#", "\n"];
/** The pieces the header of a section is made of. */
const OF_A_HEADER = ["]", " ", '"', "\\", ".", "x", "X", "\n"];

/** Lines as a person or a tool writes them, each under a header where it needs one. */
const LINES: readonly string[] = [
	"[s]\n\tk = v",
	"[S]\n\tK = v",
	'[s "Part"]\n\tk = v',
	'[s "a part"]\n\tk = v',
	'[s "a\\"b\\\\c\\d"]\n\tk = v',
	"[s.Part]\n\tk = v",
	"[s] k = v",
	"[s]k=v",
	"[s] # a comment\n\tk = v",
	"[s] ; a comment \\\n\tk = v",
	"[s]\n\tk",
	"[s]\n\tk =",
	"[s]\n\tk = ",
	'[s]\n\tk = ""',
	"[s]\n\tk-1 = v",
	"[s]\n\tk = v w",
	"[s]\n\tk = v\tw",
	"[s]\n\tk = v   w  ",
	'[s]\n\tk = "v  w" x',
	'[s]\n\tk = v" w "x',
	'[s]\n\tk = "v # w" ; x',
	"[s]\n\tk = v # a comment",
	"[s]\n\tk = v ; a comment",
	"[s]\n\tk = v # a comment that ends with a backslash \\",
	"[s]\n\tk = v ; C:\\Users\\me\\",
	"# a comment that ends with a backslash \\",
	"; C:\\Users\\me\\",
	"[s]\n\tk = v\\",
	"[s]\n\tk = v \\",
	"[s]\n\tk = v\\\\",
	"[s]\n\tk = v\\\\\\",
	"[s]\n\tk = ./scr\\\nipts/differ",
	"[s]\n\tk = ./sc\\\nri\\\npts/differ",
	'[s]\n\tk = "./scr\\\nipts/differ"',
	'[s]\n\tk = "v\\',
	"[s]\n\tk = v\\tw\\nx\\by\\\"z",
	"[s]\n\tk = v\\q",
	'[s]\n\tk = "v',
	"[s]\n\tk # a comment",
	"[s]\n\tk_1 = v",
	"[s]\n\t1k = v",
	"k = v",
	"[s\n\tk = v",
	'[s "part" ]\n\tk = v',
	'[s"part"]\n\tk = v',
	"[]\n\tk = v",
	"[s]]\n\tk = v",
	"[s][t]\n\tk = v",
	"[include]\n\tpath = more.inc",
	"[include]\n\tpath = mo\\\nre.\\\ninc",
	'[include]\n\tpath = "more.inc"',
	"[include] # C:\\\n\tpath = more.inc",
	"[INCLUDE]\n\tPATH = more.inc",
	'[include "part"]\n\tpath = more.inc',
	"[include]\n\tpath",
	"[include]\n\tpath = no-such-file.inc",
	'[includeIf "gitdir:/nowhere/"]\n\tpath = more.inc',
	'[includeIf "gitdir:~/"]\n\tpath = more.inc',
	"[includeIf]\n\tpath = more.inc",
	"[core]\n\thooksPath = .git\\\nhoo\\\nks",
	'[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true',
	"[user]\n\tname = Someone Else\n\temail = someone@example.com",
];

/** A generated text, with what it was made of, as it is said in a failure. */
export interface Generated {
	text: string;
	what: string;
}

/** The texts: see the top of this file. */
export function generatedConfigurations(): Generated[] {
	const texts: Generated[] = [];
	const add = (text: string, what: string): void => {
		texts.push({ text, what: `${what}: ${JSON.stringify(text)}` });
	};
	for (const pieces of sequences(ALPHABET, 3)) {
		add(`[s]\n${pieces}${INCLUDE}`, "pieces where a line stands");
		add(`[s]\n\tk = ${pieces}${INCLUDE}`, "pieces where a value stands");
	}
	for (const pieces of sequences(ALPHABET, 2)) add(`${pieces}${INCLUDE}`, "pieces at the start of a file");
	for (const pieces of sequences(ALPHABET, 2)) add(`[s]\n\tk = v\n${pieces}`, "pieces at the end of a file");
	for (const pieces of sequences(OF_A_VALUE, 4).filter((made) => made.length === 4)) add(`[s]\n\tk = ${pieces}${INCLUDE}`, "four pieces of a value");
	for (const pieces of sequences(OF_A_HEADER, 3)) add(`[s${pieces}\n\tk = v${INCLUDE}`, "pieces behind the name of a section");
	for (const line of LINES) {
		add(`${line}${INCLUDE}`, "a line");
		add(`${line}${INCLUDE}`.replaceAll("\n", "\r\n"), "a line, the line ends of another system");
		add(`${BYTE_ORDER_MARK}${line}${INCLUDE}`, "a line behind a byte order mark");
		add(`${line}${INCLUDE.slice(0, -1)}`, "a line, the text ending without a line end");
		add(line, "a line, the text ending with it");
		add(`[t]\n\tj = w\n${line}${INCLUDE}[u]\n\ti = x\n`, "a line between two sections");
	}
	return texts;
}

/** A setting git lists, with where it says it comes from. No value for a key that stands alone. */
export interface ListedSetting {
	origin: string;
	name: string;
	value: string | undefined;
}

/** What one run of `git config --list --show-origin -z` gave: its settings, or the line git says it refuses and what it wrote. */
export interface Listed {
	status: number;
	settings: ListedSetting[];
	refusedAt: number | undefined;
	said: string;
}

const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;

/** What a run printed, read as git writes it with `-z`: the origin, a zero byte, the key, then a line end and the value unless the key stands alone, a zero byte. */
function read(status: number, printed: string): Listed {
	if (status !== 0) {
		const line = /bad config line (\d+) in /.exec(printed);
		return { status, settings: [], refusedAt: line === null ? undefined : Number(line[1]), said: printed };
	}
	const fields = printed.split("\0").slice(0, -1);
	const settings: ListedSetting[] = [];
	for (let index = 0; index + 1 < fields.length; index += 2) {
		const cut = fields[index + 1].indexOf("\n");
		settings.push({ origin: fields[index], name: cut < 0 ? fields[index + 1] : fields[index + 1].slice(0, cut), value: cut < 0 ? undefined : fields[index + 1].slice(cut + 1) });
	}
	return { status, settings, refusedAt: undefined, said: "" };
}

/**
 * What git lists in each of some environments, in the order given: one run of git for each,
 * the runs shared between as many shells as the machine has processors to spare. Each
 * environment is the whole of what git is given besides the PATH: no configuration of the
 * system is read, and none of the user who runs the tests.
 */
export async function listsOfGit(environments: readonly Readonly<Record<string, string>>[], folder: string, programs: string): Promise<Listed[]> {
	mkdirSync(folder, { recursive: true });
	const shells = Math.max(1, Math.min(8, os.availableParallelism() - 1, Math.ceil(environments.length / 50)));
	const share = Math.ceil(environments.length / shells);
	const outputs = await Promise.all(
		Array.from({ length: shells }, (_, shell) => {
			const mine = environments.slice(shell * share, (shell + 1) * share);
			const script = path.join(folder, `runs-${shell}.sh`);
			// The mark behind each run is one no text of these holds: a byte of value one around the status.
			const lines = mine.map((environment) => `${Object.entries(environment).map(([name, value]) => `${name}=${quoted(value)}`).join(" ")} git config --list --show-origin -z 2>&1; printf '\\001%d\\001' "$?"`);
			writeFileSync(script, `${lines.join("\n")}\n`);
			return new Promise<string>((resolve, reject) => {
				const run = spawn("bash", ["--norc", "--noprofile", script], { cwd: folder, env: { PATH: programs, GIT_CONFIG_NOSYSTEM: "1" }, stdio: ["ignore", "pipe", "inherit"] });
				const chunks: Buffer[] = [];
				run.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
				run.on("error", reject);
				run.on("close", (status) => (status === 0 ? resolve(Buffer.concat(chunks).toString("utf8")) : reject(new Error(`${script} ended with ${status}`))));
			});
		}),
	);
	const listed: Listed[] = [];
	for (const output of outputs) {
		const parts = output.split("\u0001");
		for (let index = 0; index + 1 < parts.length; index += 2) listed.push(read(Number(parts[index + 1]), parts[index]));
	}
	if (listed.length !== environments.length) throw new Error(`${listed.length} runs of git read for ${environments.length} environments`);
	return listed;
}

/** A home for each text, holding it as the user's file with the file it includes beside it; the environments to list them in, in the same order. */
export function homesOf(texts: readonly Generated[], folder: string): { home: string; environment: Record<string, string> }[] {
	return texts.map(({ text }, index) => {
		const home = path.join(folder, String(index));
		mkdirSync(home, { recursive: true });
		writeFileSync(path.join(home, ".gitconfig"), text);
		writeFileSync(path.join(home, INCLUDED), INCLUDED_TEXT);
		return { home, environment: { HOME: home } };
	});
}
