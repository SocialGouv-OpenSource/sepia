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
export function* optionLines(command: readonly string[], cwd: string, sample = false): Generator<string> {
	const options = optionsOf(command, cwd);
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
	for (const destination of [...FILE_DESTINATIONS, ...FILE_SOURCES]) {
		yield lineOf(["mkdir", "-p", destination]);
		yield lineOf(["touch", destination]);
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
				for (const setter of ["GLOBIGNORE+=x;", "GLOBIGNORE[0]=x;", "read -r GLOBIGNORE <<< x;", "printf -v GLOBIGNORE %s x;", "printf -vGLOBIGNORE %s x;", "declare -n g=GLOBIGNORE; g=x;", "for GLOBIGNORE in x; do :; done;"]) {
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
