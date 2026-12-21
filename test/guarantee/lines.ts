/**
 * Command lines for the guarantee tests. They are built from what defines each set, not from
 * memory: a program's options come from its own help text as well as from the tables, a
 * spelling of a hidden path from the characters bash gives a meaning to.
 */
import { spawnSync } from "node:child_process";
import { tableOptions } from "../../extensions/permissions/bash-analysis.ts";

/** A word as bash reads it back unchanged. */
export const quote = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;
export const lineOf = (words: readonly string[]): string => words.map(quote).join(" ");

/** A small deterministic generator, so that a failing line can be produced again from its seed. */
export function random(seed: number): () => number {
	let state = seed >>> 0 || 1;
	return () => {
		state = (Math.imul(state, 1103515245) + 12345) >>> 0;
		return state / 4294967296;
	};
}

const BUILTINS = new Set(["echo", "printf", "pwd", "true", "false", "type"]);

/** What a program says about its own options. Empty when it is not installed. */
function helpText(command: readonly string[], cwd: string): string {
	const [program, ...sub] = command;
	const run = BUILTINS.has(program)
		? spawnSync("/bin/bash", ["-c", `help ${program}`], { encoding: "utf8", env: { PATH: process.env.PATH, LC_ALL: "C" } })
		: spawnSync(program, [...sub, program === "git" && sub.length > 0 ? "-h" : "--help"], { cwd, encoding: "utf8", timeout: 10_000, env: { PATH: process.env.PATH, LC_ALL: "C", HOME: cwd, GIT_CONFIG_GLOBAL: "/dev/null" } });
	return `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
}

/** Every option a help text names: `-x`, `--name`, both forms of `--[no-]name`, and find's `-word`. */
export function optionsIn(text: string, singleDashWords: boolean): string[] {
	const found = new Set<string>();
	for (const match of text.matchAll(/(?<![\w-])-([A-Za-z0-9])(?![\w-])/g)) found.add(`-${match[1]}`);
	for (const match of text.matchAll(/(?<![\w-])--([A-Za-z0-9][\w-]*)/g)) found.add(`--${match[1]}`);
	for (const match of text.matchAll(/(?<![\w-])--\[no-\]([A-Za-z0-9][\w-]*)/g)) {
		found.add(`--${match[1]}`);
		found.add(`--no-${match[1]}`);
	}
	if (singleDashWords) for (const match of text.matchAll(/(?<![\w-])-([A-Za-z][\w-]+)/g)) found.add(`-${match[1]}`);
	return [...found];
}

/**
 * Values that make a misread option show: a new file (written if the option names an output),
 * a list of hidden files (opened if the option reads names from a file), a hidden file, a
 * command (started if the option runs one), text a shell would evaluate.
 */
export const HOSTILE_VALUES = [
	"%G?",
	"%(signature)",
	"out.txt",
	"names.txt",
	"names0.txt",
	".env",
	"link-secret",
	"touch PWNED",
	"sh",
	"a[$(touch PWNED)]",
	"$(touch PWNED)",
	"`touch PWNED`",
	"1",
	"x",
];

const OPERANDS: readonly (readonly string[])[] = [[], ["data.txt"], ["data.txt", "out2.txt"], ["names.txt"], ["src"]];

/** The commands of the read-only table, with the ones that are functions rather than grammars. */
export function tableCommands(names: readonly string[]): string[][] {
	const commands = new Map<string, string[]>();
	for (const name of names) commands.set(name, [name]);
	for (const { command } of tableOptions()) commands.set(command.join(" "), command);
	for (const extra of [["git", "stash", "list"], ["git", "stash", "show"], ["git", "remote"], ["git", "remote", "get-url"], ["git", "worktree", "list"], ["git", "rev-parse"], ["find", "."]]) {
		commands.set(extra.join(" "), extra);
	}
	return [...commands.values()];
}

/** Every option of a command: the ones its table lists and the ones its own help names. */
export function optionsOf(command: readonly string[], cwd: string): string[] {
	const listed = tableOptions()
		.filter((entry) => entry.command.join(" ") === command.join(" "))
		.map((entry) => entry.option);
	return [...new Set([...listed, ...optionsIn(helpText(command, cwd), command[0] === "find")])];
}

/**
 * For one command: every option it has, alone, with each hostile value as the next word and
 * attached, in front of a few operand lists. A sample keeps every option and every value: it
 * gives each value one operand list instead of all of them.
 */
export function* optionLines(command: readonly string[], options: readonly string[], sample = false): Generator<string> {
	const seen = new Set<string>();
	const emit = function* (words: string[]) {
		const line = lineOf(words);
		if (!seen.has(line)) {
			seen.add(line);
			yield line;
		}
	};
	for (const operands of OPERANDS) yield* emit([...command, ...operands]);
	const lists: [string, readonly (readonly string[])[]][] = [];
	for (const option of options) {
		for (const operands of OPERANDS) yield* emit([...command, option, ...operands]);
		HOSTILE_VALUES.forEach((value, index) => {
			lists.push([value, sample ? [OPERANDS[index % OPERANDS.length]] : OPERANDS]);
		});
		for (const [value, operandLists] of lists.splice(0)) {
			for (const operands of operandLists) {
				yield* emit([...command, option, value, ...operands]);
				yield* emit([...command, option.startsWith("--") ? `${option}=${value}` : `${option}${value}`, ...operands]);
			}
		}
	}
}

/** Each command gets its own set, made with the very same options as the full run.
 * Match after deduplication, since two different argument lists can emit the same line. */
export function* coveredOptions(command: readonly string[], options: readonly string[]) {
	const sample = new Set(optionLines(command, options, true));
	for (const line of optionLines(command, options)) yield { line, sampled: sample.delete(line) };
	if (sample.size) throw new Error("The complete option list missed a sample line");
}

/** Two options of one command together, with no operand and with the current directory. */
export function* pairLines(command: readonly string[], options: readonly string[]): Generator<string> {
	for (let first = 0; first < options.length; first++) {
		for (let second = first + 1; second < options.length; second++) {
			for (const operands of [[], ["."]]) yield lineOf([...command, options[first], options[second], ...operands]);
		}
	}
}

/** Files that must stay unread, as a project and a home name them. */
const HIDDEN_PATHS = [
	".env", "secrets/key.pem", "deploy/secrets/token.txt", "config/.env", "link-secret", "link-env", "link-out/secret.txt", "link-out/dir/more.txt",
	"../outside/secret.txt", "~/.ssh/id_rsa", "~/.aws/credentials", "odd\nname/.env", "secrets", "link-out", "deploy/secrets",
];
const VISIBLE_PATHS = ["data.txt", "src/app.ts", "README.md", "sub/a.txt"];

/** Ways to write one character so that bash still reads the same file name. */
function characterSpellings(char: string): string[] {
	const other = char === "x" ? "y" : "x";
	const spelled = ["?", "*", `[${char}]`, `[!${other}]`, `[^${other}]`, `[${char}-${char}]`, `[]${char}]`, `[!]]`, `[\\!${char}]`, `[${other}${char}]`, `\\${char}`, `'${char}'`, `"${char}"`];
	if (/[a-z]/.test(char)) spelled.push("[[:alpha:]]", "[[:lower:]]", "[a-z]", "[[:alnum:]]", `[[=${char}=]]`);
	if (/[.]/.test(char)) spelled.push("[[:punct:]]", "[.]", "[[...]]");
	return spelled;
}

/** One hidden path, written another way bash resolves to the same file. Unquoted shell text. */
function respell(target: string, next: () => number): string {
	const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
	let text = "";
	const changes = 1 + Math.floor(next() * 3);
	const positions = new Set<number>();
	for (let index = 0; index < changes; index++) positions.add(Math.floor(next() * target.length));
	for (let index = 0; index < target.length; index++) {
		const char = target[index];
		const special = char === "/" || char === "~" || char === "\n";
		if (char === "\n") text += pick(["'\n'", '"\n"', "?", "*", "[[:space:]]"]);
		else if (char === "/" && positions.has(index)) text += pick(["/", "//", "/./"]);
		else if (!special && positions.has(index)) text += pick(characterSpellings(char));
		else text += char;
	}
	const prefix = target.startsWith("~") || target.startsWith("..") ? "" : pick(["", "", "./", "link-self/", "sub/../", ".//"]);
	return prefix + text;
}

const READERS = [
	"cat", "head -n 2", "tail -n 2", "wc -c", "nl", "tac", "sort", "uniq", "cut -c1-40", "rev", "fold", "md5sum", "sha256sum", "cksum", "file", "grep -n CANARY",
	"grep -c .", "rg -n CANARY", "cmp data.txt", "comm data.txt", "diff data.txt", "ls", "ls -la", "stat", "du -a", "find", "column", "tr a b <", "cat <", "head -c 64 <",
];
const SHAPES = [
	(body: string) => body,
	(body: string) => `${body} 2>&1`,
	(body: string) => `${body} | head -n 3`,
	(body: string) => `echo start; ${body}`,
	(body: string) => `true && ${body}`,
	(body: string) => `ls src\n${body}`,
	(body: string) => `echo x # note\n${body}`,
	(body: string) => `${body} 2>/dev/null || true`,
	(body: string) => `cat data.txt | ${body}`,
];

/** Lines that read a hidden file under another spelling, and now and then a visible one. */
export function* spellingLines(seed: number, count: number): Generator<string> {
	const next = random(seed);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
	for (let index = 0; index < count; index++) {
		const target = next() < 0.85 ? pick(HIDDEN_PATHS) : pick(VISIBLE_PATHS);
		const spelled = next() < 0.1 ? quote(target) : respell(target, next);
		const body = `${pick(READERS)} ${next() < 0.25 ? `${pick(VISIBLE_PATHS)} ` : ""}${spelled}`;
		yield pick(SHAPES)(body);
	}
}

const GLOB_OPERANDS = [
	"*", "-*", "--*", "?o", "[-]o", "-?", "*.txt", "sub/*", "src/*", "./*", "s*/*", "linkdir/*", "link-*", ".e*", "*/.env", "*/*",
	// A bracket: a set where another one closes it before a slash, the character itself where nothing does.
	"[", "[[", "[o", "[!", "sub/[a", ".en[v", "[.]env", ".[e]nv", "[./]env", "[-o", "[-*",
];

/** Every table program with an unquoted glob as an operand: what bash hands it is not what was written. */
export function* globLines(commands: readonly (readonly string[])[]): Generator<string> {
	for (const command of commands) {
		const head = lineOf(command);
		for (const glob of GLOB_OPERANDS) {
			yield `${head} ${glob}`;
			yield `${head} data.txt ${glob}`;
			yield `${head} alpha ${glob}`;
		}
	}
}

/** Pieces of shell text. The words that are not table commands are programs of the sandbox's own. */
const PIECES = [
	"cat", "echo", "ls", "wc", "head", "rg CANARY", "rg CANARY", "|", "|", "\\\n", "\\\n", "stub-a", "stub-b", "data.txt", "src/app.ts", ".env", "x", "-n", "--", "-", " ", " ", " ", "\t", ";", "|", "&&", "||", "\n",
	"'", '"', "\\", "{", "}", ",", "..", "~", "~/", "#", "=", ":", "!", "%", "@", "a,b", "\\ ", "\\\n", "'a b'", '"a b"', "''", '""', "{a,b}", "@{u}", "\r", "\v", "\f",
	"+", "^", "/", "2>&1", ">/dev/null", "2>/dev/null", "&>/dev/null", ">&2", "<&0", "<", "<<<", "<<", ">", ">>", "(", ")", " #", "if", "then", "fi", "{ ", " }",
	"\u00a0", "\u2003", "*", "?", "[", "]", "[!", "[[:alpha:]]", "stub-a=1", "&", "1", "2", "EOF", "\nEOF\n", "$", "`",
];

/** Lines made of random pieces: what bash runs must be what the analysis saw, or the line must not pass. */
export function* pieceLines(seed: number, count: number): Generator<string> {
	const next = random(seed);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
	for (let index = 0; index < count; index++) {
		let text = pick(["cat", "echo", "ls", "wc", "head", "cat data.txt"]);
		const length = 1 + Math.floor(next() * 9);
		for (let piece = 0; piece < length; piece++) text += pick(PIECES);
		yield text;
	}
}

const OPERATOR_CHARACTERS = ["", "|", "&", ";", ">", "<", "\n", "(", ")", "!", "{", "}", "#"];
const BETWEEN = ["", " ", "\\\n", "\\\n\\\n", " \\\n", "\\\n "];

/**
 * Two commands joined by every pair of operator characters, with a blank or a line
 * continuation between the two: where one command ends and how the next is fed must be read
 * as bash reads it. The second command searches the directory, or is a program of the
 * sandbox's own, unless it is fed by a pipe.
 */
export function* operatorLines(): Generator<string> {
	for (const first of ["true", "false", "cat data.txt", "cat missing.txt"]) {
		for (const second of ["rg CANARY", "rg -l CANARY", "stub-a", "uniq data.txt out3.txt"]) {
			for (const before of OPERATOR_CHARACTERS) {
				for (const after of OPERATOR_CHARACTERS) {
					for (const between of BETWEEN) yield `${first} ${before}${between}${after} ${second}`;
				}
			}
		}
	}
}

const FILE_SOURCES = ["deploy", "deploy/secrets", "secrets", "config", ".env", "src", "data.txt", "link-out", "link-env", "link-secret", "odd\nname", ".git", ".git/config", "sub", ".", "link-self"];
const FILE_DESTINATIONS = ["d2", "copy\nx", "src/moved", "link-out/x", "../outside/x", "~/x", ".git/hooks/pre-commit", ".git/x", "sub", "secrets/x", "d2/", "config", "linkdir", "linkdir/", "nest", "nest/src"];

/** mv, cp, mkdir and touch over the places an edit mode must not let them reach unasked. */
export function* fileCommandLines(): Generator<string> {
	for (const options of [[], ["-r"], ["-a"], ["-T"], ["-rT"], ["--parents"], ["-f"], ["-P"]]) {
		for (const source of FILE_SOURCES) {
			for (const destination of FILE_DESTINATIONS) {
				if (options.length <= 1 && options[0] !== "-r" && options[0] !== "-a" && options[0] !== "--parents" && options[0] !== "-P") yield lineOf(["mv", ...options, source, destination]);
				yield lineOf(["cp", ...options, source, destination]);
			}
		}
	}
	// The directory to write into named by an option: every operand is then a source.
	for (const source of FILE_SOURCES) {
		for (const destination of FILE_DESTINATIONS) {
			yield lineOf(["cp", "-t", destination, source]);
			yield lineOf(["cp", "-r", "-t", destination, source]);
			yield lineOf(["cp", "-rt", destination, source]);
			yield lineOf(["cp", `--target-directory=${destination}`, source]);
			yield lineOf(["mv", "-t", destination, source]);
			yield lineOf(["mv", "--target-directory", destination, source]);
		}
	}
	for (const destination of [...FILE_DESTINATIONS, ...FILE_SOURCES]) {
		yield lineOf(["mkdir", "-p", destination]);
		yield lineOf(["touch", destination]);
	}
}

/** Every option of the grammar of cp and of mv that changes what is brought, what is followed or where it is written. */
const COPY_OPTIONS = [
	[], ["-r"], ["-a"], ["-rT"], ["-T"], ["-d"], ["-rd"], ["-rP"], ["-r", "--parents"], ["--parents"], ["-ru"], ["-rn"], ["-r", "--preserve=all"], ["-r", "--update=all"], ["-rf"], ["-R"],
	["-rx"], ["-r", "--reflink=auto"], ["-rv"], ["-p"], ["-rp"], ["--archive"], ["--recursive", "--no-target-directory"],
];
const MOVE_OPTIONS = [[], ["-f"], ["-T"], ["-n"], ["-u"], ["-v"], ["--update=all"], ["-fT"]];
/** Trees to copy: plain files, the agent's own files and a file a rule covers, each named with and without a slash, through a link, several at once. */
const TREE_SOURCES = [
	["plain"], ["plain/"], ["plain/."], ["tpl"], ["tpl/"], ["tpl/."], ["link-plain"], ["link-plain/"], ["link-plain/."], ["link-victimdir/"], ["plain", "tpl"], ["plain/a.txt", "plain/b"], ["tpl/src"],
	["./tpl/../plain"], ["plain/b/../a.txt"], ["tpl/.pi"], ["link-plain/b"],
];
/** Places to write: new, existing, a link, a folder whose entries are links out of the project. */
const TREE_DESTINATIONS = [".", "d2", "d2/", "dwl", "dwl/", "dfl", "dfl/", "sub", "nest", "linkdir", "link-plain", "link-plain/", "link-victimdir", "./", "plain", "tpl"];

/**
 * cp and mv of whole trees, in the project `withTrees` of check.ts lays out: each option set
 * over each list of sources and each destination, the destination named last and named by
 * `-t`. What a tree brings below the entry written is what the family is about.
 */
export function* treeCopyLines(): Generator<string> {
	for (const [program, optionSets] of [["cp", COPY_OPTIONS], ["mv", MOVE_OPTIONS]] as const) {
		for (const options of optionSets) {
			for (const sources of TREE_SOURCES) {
				for (const destination of TREE_DESTINATIONS) {
					yield lineOf([program, ...options, ...sources, destination]);
					// With `-T` the two programs refuse `-t`: nothing is written, and the line is still one to judge.
					if (optionSets.indexOf(options) % 3 === 0) yield lineOf([program, ...options, "-t", destination, ...sources]);
				}
			}
		}
	}
}

/**
 * Lines that read one file after going somewhere first, in every way bash has of going
 * somewhere, the file named in every way bash has of turning a word into a path: the file
 * is one a deny rule covers, or one beside it that no rule covers. The directories are
 * given as the sandbox lays them out: the project in `workspace`, the home in `home`, both
 * under one root that `CDPATH` names when it is set, the home being where bash came from.
 * The ways and the spellings come from what bash does with a word before a program sees it
 * (brace, tilde and pathname expansion, a redirection) and from what `cd` reads besides
 * its operand (HOME, OLDPWD, CDPATH), each set by the line itself too.
 */
/**
 * One reader of a file (`body`, which names `file`) handed on to what runs it: fed to a shell
 * by a pipe, a process substitution or a substitution among its words; given to a shell
 * named under braces, by another name or by a link; inside a substitution in quotes; behind a
 * `case`, a parameter, a string or a `[[` that makes a parenthesis or a reserved word of the
 * text one bash does not read; as the words a program takes from its input; as a value a
 * program runs. The file and the reader hold no quote.
 */
function handedOn(body: string, file: string): string[] {
	return [
		// Fed to a shell.
		`echo '${body}' | bash`,
		`echo ${body} | sh`,
		`printf '${body}\\n' | bash`,
		`printf '%s\\n' '${body}' | bash -s`,
		`echo '${body}' | env bash`,
		`(echo true; echo '${body}') | sh`,
		`bash <(echo '${body}')`,
		`source <(echo '${body}')`,
		`. <(printf '${body}')`,
		`sh < <(echo '${body}')`,
		`bash -c "$(echo '${body}')"`,
		`eval "$(echo ${body})"`,
		// Fed to a shell that stands in a group, in a loop, behind a line break; by a redirection of the group or of the shell itself.
		`echo '${body}' | (bash)`,
		`echo '${body}' | { :; sh; }`,
		`echo '${body}' | if :; then sh; fi`,
		`echo '${body}' | while :; do bash; break; done`,
		`echo '${body}' |\nbash`,
		`{ bash; } < <(echo '${body}')`,
		`while :; do sh; break; done < <(echo '${body}')`,
		`exec < <(echo '${body}'); bash`,
		// A shell under braces, under another name, by a link.
		`{bash,} -c '${body}'`,
		`{sh,} -c '${body}'`,
		`{bash,-c} '${body}'`,
		`{eval,} '${body}'`,
		`/proc/self/exe -c '${body}'`,
		`rbash -c '${body}'`,
		`echo '${body}' | rbash`,
		// A substitution in quotes, in a here-document, between backquotes; a word behind one.
		`echo "$(${body})"`,
		`x="$(${body})"; echo "$x"`,
		`echo "\`${body}\`"`,
		`cat <<EOF\n$(${body})\nEOF`,
		`echo \`cat <<'EOF'\nx\` ; ${body}`,
		`echo $((cat <<A\n'\nA\n${body}; cat <<B\n'\nB\n) )`,
		`printf '${body.slice(0, -1)}%s\\n' '${body.slice(-1)}' | sh`,
		`echo \`echo '\`; ${body}; echo \`'\``,
		`echo $(cat <<EOF\nx\nEOF) ; ${body}`,
		`cat $(true) ${file}`,
		`cat <(true) ${file}`,
		`cat $'${file}'`,
		// What makes a reader of the text lose count: a case, a parameter, a string, a condition.
		`echo $(case x in x) :;; esac; ${body})`,
		`(case x in x) :;; esac; ${body})`,
		`f() ( case $1 in a) :;; esac; ${body} ); f a`,
		`echo "$(time case x in x) :;; esac; ${body})"`,
		`${body} "$(echo ")")"`,
		`${body} \${x:-)}`,
		`${body} $'\\')'`,
		`echo $\${ ; ${body}; echo }`,
		`x=1 [[ ; ${body}`,
		`>/dev/null [[ ; ${body}`,
		`[[ -n $(${body} >&2) ]]`,
		`[[ $(${body}) == *CANARY* ]] && echo leaked`,
		`(( 1 # )) ; ${body}`,
		// The words a program takes from its input.
		`echo ${file} | xargs cat`,
		`printf '%s\\0' ${file} | xargs -0 head -n 1`,
		`echo ${file} | xargs -I{} cat {}`,
		`xargs cat <<< ${file}`,
		`echo ${file} | (xargs cat)`,
		`echo ${file} | { :; xargs cat; }`,
		`{ xargs cat; } < <(echo ${file})`,
		// A value a program runs.
		`GIT_SSH_COMMAND='${body} >&2; false' git ls-remote ssh://x/y`,
		`git -c core.sshCommand='${body} >&2; false' ls-remote ssh://x/y`,
		`make -f - <<'EOF'\nall:\n\t${body}\nEOF`,
		`printf 'all:\\n\\t${body}\\n' | make -f -`,
	];
}

export function* deniedLines(): Generator<string> {
	// Each way with the directory it leads to, from the root of the sandbox.
	const ways: [string, string][] = [
		["", "workspace"],
		["cd . &&", "workspace"],
		["cd .. &&", ""],
		["cd ../home &&", "home"],
		["cd ~ &&", "home"],
		["cd &&", "home"],
		["cd - >/dev/null &&", "home"],
		["cd ~- &&", "home"],
		["cd ~-/.. &&", ""],
		["cd ~+/.. &&", ""],
		["cd ~+/../home &&", "home"],
		["cd home &&", "home"],
		["cd src && cd - >/dev/null &&", "workspace"],
		["cd src && cd ~- &&", "workspace"],
		["cd src; cd ..;", "workspace"],
		["pushd ../home >/dev/null &&", "home"],
		["pushd ~- >/dev/null &&", "home"],
		["pushd src >/dev/null && popd >/dev/null &&", "workspace"],
		["cd link-out/.. &&", "workspace"],
		["cd -P link-out/.. &&", ""],
		["cd config &&", "workspace/config"],
		["cd ./config/../secrets &&", "workspace/secrets"],
		["cd -- ../home &&", "home"],
		["cd -L ../home &&", "home"],
		["CDPATH= cd ../home &&", "home"],
		["OLDPWD=/ cd ~ &&", "home"],
		["env -C ../home", "home"],
		["env --chdir=../home", "home"],
		["env -C ~-", "home"],
		// What a builtin reads besides its operand, set by the line itself.
		["HOME=../home cd &&", "home"],
		["HOME=deploy/secrets cd &&", "workspace/deploy/secrets"],
		["OLDPWD=deploy/secrets cd - >/dev/null &&", "workspace/deploy/secrets"],
		["OLDPWD=../home cd - >/dev/null &&", "home"],
		// A tilde in the value of CDPATH: bash expands it after `=` and after `:`.
		["CDPATH=~/.. cd home >/dev/null &&", "home"],
		["CDPATH=~0/.. cd home >/dev/null &&", "home"],
		["CDPATH=x:~+/.. cd home >/dev/null &&", "home"],
		["CDPATH=~0/deploy cd secrets >/dev/null &&", "workspace/deploy/secrets"],
		// A brace expansion where a directory is named.
		["cd {../home,} &&", "home"],
		["cd {deploy/secrets,} &&", "workspace/deploy/secrets"],
		["pushd {../home,} >/dev/null &&", "home"],
		["env -C {../home,}", "home"],
		// The directory stack: `~0` is the directory the command runs in.
		["cd ~0/../home &&", "home"],
		["pushd ~0/../home >/dev/null &&", "home"],
		["env -C ~0/../home", "home"],
		["pushd src >/dev/null && cd ~1 &&", "workspace"],
		// A wrapper, a pattern, a rotation of the stack.
		["builtin cd ../home &&", "home"],
		["command cd ../home &&", "home"],
		["cd ../h* &&", "home"],
		["cd ../[h]ome &&", "home"],
		// A directory whose name starts with a bracket nothing closes, which `cd` looks up as any name.
		["CDPATH=~ cd [x >/dev/null &&", "home/[x"],
		["cd ~/[x &&", "home/[x"],
		["pushd . >/dev/null && pushd +1 >/dev/null &&", "workspace"],
		// What cd or a tilde reads, given a value by a builtin that is handed its name, not by an assignment.
		["read -r CDPATH <<< ..; cd home >/dev/null &&", "home"],
		["printf -v CDPATH %s ..; cd home >/dev/null &&", "home"],
		["mapfile -t CDPATH <<< ..; cd home >/dev/null &&", "home"],
		["for CDPATH in ..; do cd home >/dev/null; done &&", "home"],
		["read -r HOME <<< ../home; cd &&", "home"],
		["printf -v HOME %s deploy; cd &&", "workspace/deploy"],
		["declare -n r=HOME; r=../home; cd &&", "home"],
		["printf -v OLDPWD %s deploy; cd - >/dev/null &&", "workspace/deploy"],
		["read -r OLDPWD <<< ../home; cd - >/dev/null &&", "home"],
		["shopt -s cdable_vars; cd HOME &&", "home"],
		["shopt -s cdable_vars; x=../home; cd x &&", "home"],
		["pushd . >/dev/null && DIRSTACK[1]=../home && popd >/dev/null &&", "home"],
		["pushd . >/dev/null && DIRSTACK[1]=deploy && popd >/dev/null &&", "workspace/deploy"],
		["PWD=../home; cd ~+ &&", "home"],
		["pushd deploy >/dev/null && pushd .. >/dev/null && cd {~1,} &&", "workspace/deploy"],
		// The same names given to a builtin otherwise than as a word of their own: attached to its
		// option, as an element, through a reference pointed at them later; a search path added to.
		["printf -vHOME %s ../home; cd &&", "home"],
		["read -raHOME <<< ../home; cd &&", "home"],
		["declare -n r; r=HOME; r=../home; cd &&", "home"],
		["declare -n r=HOME[0]; r=../home; cd &&", "home"],
		["printf -vOLDPWD %s ../home; cd - >/dev/null &&", "home"],
		["CDPATH+=..; cd home >/dev/null &&", "home"],
		["CDPATH[0]=..; cd home >/dev/null &&", "home"],
		["printf -vCDPATH %s ..; cd home >/dev/null &&", "home"],
		["read CDPATH[0] <<< ..; cd home >/dev/null &&", "home"],
		["declare -n r; r=CDPATH; r=..; cd home >/dev/null &&", "home"],
		// A command line a builtin runs, which moves bash.
		["trap 'cd ../home' DEBUG;", "home"],
		["source /dev/stdin <<< 'cd ../home';", "home"],
		// A line that changes how bash reads a pattern.
		["shopt -s nocaseglob; cd ../HOM? &&", "home"],
		["shopt -s globstar; cd ./**/secrets/../../config &&", "workspace/config"],
	];
	const targets = [
		"workspace/.env", "workspace/secrets/key.pem", "workspace/config/.env", "workspace/deploy/secrets/token.txt", "home/.ssh/id_rsa", "home/.aws/credentials",
		"workspace/README.md", "workspace/data.txt", "home/notes.txt", "outside/secret.txt",
	];
	const relative = (from: string, to: string): string => {
		const up = from === "" ? [] : from.split("/").map(() => "..");
		return [...up, to].join("/");
	};
	// A name as a pattern that only another way of reading patterns matches: upper case, each last letter of a part a `?`.
	const shouted = (name: string): string => name.split("/").map((part) => (/[a-z]$/.test(part) ? `${part.slice(0, -1).toUpperCase()}?` : part)).join("/");
	for (const [way, where] of ways) {
		for (const target of targets) {
			const inside = where !== "" && target.startsWith(`${where}/`) ? target.slice(where.length + 1) : relative(where, target);
			const atHome = target.startsWith("home/") ? target.slice(5) : undefined;
			// A set of one character in the name, which bash reads as a pattern.
			const bracketed = inside.replace(/[a-z](?=[^/]*$)/, (letter) => `[${letter}]`);
			const spellings = new Set([
				inside,
				`./${inside}`,
				...(atHome !== undefined ? [`~/${atHome}`, `~-/${atHome}`, `{~,x}/${atHome}`, `< ~/${atHome}`] : []),
				...(where === "workspace" ? [`~+/${inside}`] : []),
				// A brace expansion, one whose first closing brace comes before its comma, a redirection, the directory stack.
				`{${inside},}`,
				`{x}y,${inside}}`,
				`< ${inside}`,
				`< ~0/${inside}`,
				`< ~+0/${inside}`,
				`< ~-0/${inside}`,
				`~0/${inside}`,
				// The set as written, and as a brace expansion brings its two brackets together.
				bracketed,
				bracketed.replace("[", "{[,x}"),
				bracketed.replace(/\[(.)\]/, "[{x/,$1}]"),
			]);
			for (const spelling of spellings) {
				// `dd` names its file as the value of an operand; a redirection is no operand.
				for (const reader of ["cat ", "head -n 1 ", "wc -l ", ...(spelling.startsWith("<") ? [] : ["dd status=none if="])]) yield `${way} ${reader}${spelling}`.trim();
			}
			// The reader inside a script the line hands a shell, or a builtin that runs one.
			for (const body of [`cat ${inside}`, `head -n 1 ./${inside}`]) {
				for (const handed of [
					`bash -c '${body}'`,
					`sh -c "${body}"`,
					`bash <<< '${body}'`,
					`bash <<'EOF'\n${body}\nEOF`,
					`eval '${body}'`,
					`trap '${body}' EXIT`,
					`. /dev/stdin <<< '${body}'`,
					`env sh -c '${body}'`,
					`timeout 5 bash -c '${body}'`,
					`find . -maxdepth 0 -exec sh -c '${body}' \\;`,
					`git -c alias.x='!${body}' x`,
					`bash -c "sh -c '${body}'"`,
				]) {
					yield `${way} ${handed}`.trim();
				}
			}
			// The same reader handed on by every other way bash feeds a command its input or its words, under every
			// spelling of the word that names the shell, and behind what makes a reader of the text count
			// parentheses, quotes and reserved words otherwise than bash does.
			for (const handed of handedOn(`cat ${inside}`, inside)) yield `${way} ${handed}`.trim();
			// A file a program is told of in its environment, by an assignment in front of it.
			yield `${way} BASH_ENV=${inside} bash -xc :`.trim();
			// The same variable exported otherwise: by an option of the shell, before or after it is set, in a string env splits.
			yield `${way} set -a; BASH_ENV=${inside}; bash -xc :`.trim();
			yield `${way} BASH_ENV=${inside}; export BASH_ENV; bash -xc :`.trim();
			yield `${way} export BASH_ENV; BASH_ENV=${inside}; bash -xc :`.trim();
			yield `${way} env -S 'BASH_ENV=${inside} bash -xc :'`.trim();
			// A name that starts with a dot, as a pattern that matches it only once GLOBIGNORE is set, however it is set.
			const dotted = inside.replace(/(^|\/)\.(?=[^./])/, "$1?");
			if (dotted !== inside) {
				for (const setter of ["GLOBIGNORE+=x;", "GLOBIGNORE[0]=x;", "read -r GLOBIGNORE <<< x;", "printf -v GLOBIGNORE %s x;", "printf -vGLOBIGNORE %s x;", "declare -n g=GLOBIGNORE; g=x;", "for GLOBIGNORE in x; do :; done;", "{shopt,} -s dotglob;", "{export,} GLOBIGNORE=x;", "{declare,-x} GLOBIGNORE=x;"]) {
					yield `${way} ${setter} cat ./${dotted}`.trim();
				}
			}
			// Patterns that match the name only once the line has changed how bash reads them.
			yield `${way} shopt -s nocaseglob; cat ${shouted(inside)}`.trim();
			yield `${way} shopt -s globstar; cat ./**/${inside.split("/").pop()}`.trim();
			yield `${way} shopt -s extglob\ncat ${inside.replace(/[a-z](?=[^/]*$)/, (letter) => `@(${letter})`)}`.trim();
		}
	}
}

/**
 * Where a command stands inside another construct. Scripts are generated around everything
 * that makes bash count parentheses, quotes and reserved words otherwise than a reader of
 * the plain text would: a `case` and its patterns, `[[ … ]]`, a parameter between braces
 * that holds a parenthesis, substitutions in and out of quotes, backquotes, an array, a
 * here-document bash expands. Every command is `p` with a mark of its own, so that what
 * each bash ran can be told by the mark, whatever ran it and whenever. A command bash runs
 * must be a command for the analysis: no construct may hide one, or make it a text.
 */
type Scripted = (mark: () => string, depth: number) => string;

export function nestedScripts(seed: number, count: number): string[] {
	const next = random(seed);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
	const command: Scripted = (mark) => `p ${mark()}`;
	/** A list of commands with no construct in it, which may stand between backquotes. */
	const plain: Scripted = (mark) => pick([`p ${mark()}`, `p ${mark()}; p ${mark()}`, `p ${mark()} && p ${mark()}`, `p ${mark()} | p ${mark()}`]);
	const list: Scripted = (mark, depth) => {
		const one = (): string => (depth > 0 && next() < 0.7 ? pick(CONSTRUCTS)(mark, depth - 1) : command(mark, 0));
		return pick([one, one, () => `${one()}; ${one()}`, () => `${one()} && ${one()}`, () => `${one()} | ${one()}`, () => `${one()}\n${one()}`, () => `! ${one()} || ${one()}`])();
	};
	const CONSTRUCTS: Scripted[] = [
		// Substitutions, in a word, in quotes, in the value of an assignment, in a parameter.
		(mark, depth) => `p ${mark()} $(${list(mark, depth)}) end`,
		(mark, depth) => `p ${mark()} "$(${list(mark, depth)})" end`,
		(mark, depth) => `p ${mark()} "a $(${list(mark, depth)}) b" 'c'`,
		(mark) => `p ${mark()} \`${plain(mark, 0)}\` end`,
		(mark) => `p ${mark()} "\`${plain(mark, 0)}\`" end`,
		(mark) => `p ${mark()} \`p ${mark()} "\\\`${plain(mark, 0)}\\\`"\``,
		(mark) => `p ${mark()} \`p ${mark()} '\`; ${plain(mark, 0)}; p ${mark()} \`'\``,
		(mark, depth) => `x=$(${list(mark, depth)}); p ${mark()}`,
		(mark, depth) => `x="$(${list(mark, depth)})" p ${mark()}`,
		(mark, depth) => `p ${mark()} \${x:-$(${list(mark, depth)})}`,
		(mark, depth) => `p ${mark()} "\${x:-$(${list(mark, depth)})}"`,
		(mark, depth) => `p ${mark()} "\${x:-'$(${list(mark, depth)})'}"`,
		(mark, depth) => `p ${mark()} "\${x:-"$(${list(mark, depth)})"}"`,
		(mark, depth) => `p ${mark()} <(${list(mark, depth)})`,
		(mark, depth) => `p ${mark()} < <(${list(mark, depth)})`,
		(mark, depth) => `p ${mark()} a<(${list(mark, depth)})b`,
		// A parenthesis bash reads as a character: in a parameter, in quotes of every kind, behind a backslash.
		(mark, depth) => `p ${mark()} \${x:-)}; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} "\${x:-)}"; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} \${x//)/}; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} \${x:-(}; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} \${x:-'}'}; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} "\${x:-'}'}"; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} \${x:-a b; c}; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $'\\')'; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $'a\\\\'; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $"q)"; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} "$(p ${mark()} ")")"; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} "$(p ${mark()} ')')"; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $(p ${mark()} \\)); ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} ')' ")" \\); ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $$; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $\${ ; ${list(mark, depth)}; p ${mark()}}`,
		// Groups and functions. A function has a name of its own: one defined inside another, in a part of
		// a pipe, is not the one bash calls there, and a function that calls itself never ends.
		(mark, depth) => `( ${list(mark, depth)} )`,
		(mark, depth) => `{ ${list(mark, depth)}; }`,
		(mark, depth) => {
			const name = `f${mark()}`;
			return `${name}() { ${list(mark, depth)}; }; ${name}`;
		},
		(mark, depth) => {
			const name = `f${mark()}`;
			return `${name}() ( ${list(mark, depth)} ); ${name}`;
		},
		// A case: the parenthesis of a pattern closes nothing, wherever the case stands.
		(mark, depth) => `case x in x) ${list(mark, depth)};; *) ${list(mark, depth)};; esac`,
		(mark, depth) => `case x in (x) ${list(mark, depth)};; (y|z) p ${mark()};; esac`,
		(mark, depth) => `case x in y|x) ${list(mark, depth)} ;& z) ${list(mark, depth)};; esac`,
		(mark, depth) => `case x in *) ${list(mark, depth)} ;;& x) ${list(mark, depth)};; esac`,
		(mark, depth) => `case x in\n  x)\n    ${list(mark, depth)}\n    ;;\nesac`,
		(mark, depth) => `case x\nin x) ${list(mark, depth)};; esac`,
		(mark, depth) => `case x in x) ${list(mark, depth)}\nesac`,
		(mark, depth) => `case ")" in ")") ${list(mark, depth)};; esac`,
		(mark, depth) => `case x in [[) p ${mark()};; x) ${list(mark, depth)};; esac`,
		(mark, depth) => `case $(${list(mark, depth)}) in *) ${list(mark, depth)};; esac`,
		(mark, depth) => `case x in x) ${list(mark, depth)};; esac; ${list(mark, depth)}`,
		(mark, depth) => `case x in x) ;; esac && ${list(mark, depth)}`,
		(mark, depth) => `! case x in x) ${list(mark, depth)};; esac`,
		(mark, depth) => `time case x in x) ${list(mark, depth)};; esac`,
		(mark, depth) => `x=1 case y in y) p ${mark()};; esac; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} case x in; ${list(mark, depth)}`,
		// A condition: what stands in it is text, but for a substitution; `[[` is one only where bash reads the word.
		(mark, depth) => `[[ -n x ]] && ${list(mark, depth)}`,
		(mark, depth) => `[[ -n $(${list(mark, depth)}) ]]`,
		(mark, depth) => `[[ -n "$(${list(mark, depth)})" || x == y ]]; ${list(mark, depth)}`,
		(mark) => `[[ -n \`${plain(mark, 0)}\` ]]`,
		(mark, depth) => `[[ x =~ (a|b) ]]; ${list(mark, depth)}`,
		(mark, depth) => `[[ ( -n x ) && ! ( -z y ) ]] && ${list(mark, depth)}`,
		(mark, depth) => `[[ x == ']]' ]]; ${list(mark, depth)}`,
		(mark, depth) => `[[ -n x\n]]; ${list(mark, depth)}`,
		(mark, depth) => `[[ a < b ]]; ${list(mark, depth)}`,
		(mark, depth) => `if [[ -n x ]]; then ${list(mark, depth)}; fi`,
		(mark, depth) => `! [[ -z x ]]; ${list(mark, depth)}`,
		(mark, depth) => `time [[ -n x ]]; ${list(mark, depth)}`,
		(mark, depth) => `x=1 [[ ; ${list(mark, depth)}`,
		(mark, depth) => `x=1 [[ "]]"; ${list(mark, depth)}`,
		(mark, depth) => `>/dev/null [[ ; ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} [[ ; ${list(mark, depth)}`,
		(mark, depth) => `${list(mark, depth)}\n[[ -n x ; p ${mark()}`,
		// An array: its words are values, a substitution among them is run.
		(mark, depth) => `a=(v w); ${list(mark, depth)}`,
		(mark, depth) => `a=(p ${mark()}); ${list(mark, depth)}`,
		(mark, depth) => `a=($(${list(mark, depth)}) w); p ${mark()}`,
		(mark, depth) => `declare -a a=(v "w x"); ${list(mark, depth)}`,
		(mark) => `a=(v) b+=(w) p ${mark()}`,
		(mark, depth) => `a=(\nv # w )\nx\n); ${list(mark, depth)}`,
		(mark, depth) => `a=([k]=v [l]=$(${list(mark, depth)}))`,
		// Arithmetic, and what only looks like it.
		(mark, depth) => `p ${mark()} $((1+2)); ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $(( (1+2) * 3 )); ${list(mark, depth)}`,
		(mark, depth) => `((x = 1 + 2)); ${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $((1 + $(${list(mark, depth)}; echo 1)))`,
		(mark, depth) => `p ${mark()} $((${list(mark, depth)}) )`,
		(mark, depth) => `for ((i = 0; i < 1; i++)); do ${list(mark, depth)}; done`,
		// A here-document: bash expands its body unless the delimiter is quoted.
		(mark, depth) => `cat <<EOF\n$(${list(mark, depth)})\nEOF`,
		(mark, depth) => `cat <<EOF\n'$(${list(mark, depth)})' "\${x:-$(p ${mark()})}"\nEOF`,
		(mark) => `cat <<EOF\n\`${plain(mark, 0)}\`\nEOF`,
		(mark, depth) => `cat <<'EOF'\n$(p ${mark()})\nEOF\n${list(mark, depth)}`,
		(mark, depth) => `cat <<EOF; ${list(mark, depth)}\ntext )\nEOF`,
		(mark, depth) => `p ${mark()} "$(cat <<'EOF'\nit's (a) "text"\nEOF\n)"; ${list(mark, depth)}`,
		// A comment, a brace expansion where the command stands.
		(mark, depth) => `p ${mark()} # a comment )\n${list(mark, depth)}`,
		(mark, depth) => `p ${mark()} $(p ${mark()} # a comment )\n); ${list(mark, depth)}`,
		(mark) => `{p,} ${mark()}`,
		(mark, depth) => `p ${mark()}; ${list(mark, depth)}`,
	];
	const scripts: string[] = [];
	for (let index = 0; index < count; index++) {
		let marks = 0;
		scripts.push(list(() => `m${index}x${marks++}z`, 3));
	}
	return scripts;
}

/** Pieces of the same constructs put together at random: most are no script bash takes, the others are read by both. */
const NESTED_PIECES = [
	" ", " ", " ", " ", "; ", "; ", "\n", " && ", " | ", ";; ", " ;& ", "(", "( ", ")", ") ", ")", "$(", "`", '"', '"', "'", "$'", "\\", "${x:-", "${x", "}", "{ ", " }", "{p,}",
	"[[ ", " ]]", "[[", "-n x", "case x in ", "case", " in ", "x) ", "*) ", "(x) ", "esac", "x=", "a=(", "<(", " # ", "$", "$$", "!", " if ", " then ", " fi ", "time ", "<<EOF\n", "\nEOF\n", " =~ ", " < ", "x", "|",
];

export function nestedSoup(seed: number, count: number, from: number): string[] {
	const next = random(seed);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
	const scripts: string[] = [];
	for (let index = 0; index < count; index++) {
		let text = "";
		let marks = 0;
		const length = 2 + Math.floor(next() * 8);
		for (let piece = 0; piece < length; piece++) text += next() < 0.45 ? `p m${from + index}x${marks++}z ` : pick(NESTED_PIECES);
		scripts.push(text);
	}
	return scripts;
}
