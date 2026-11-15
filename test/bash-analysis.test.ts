import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import {
	analyzeBash,
	commandForms,
	directorySearch,
	isFileCommand,
	isReadOnlyInvocation,
	linkTargets,
	MOST_LAST_OPERANDS_OF_A_LINK,
	onlyReadsWhatItCopies,
	pathArguments,
	possibleCommands,
	transferRead,
	UNKNOWN_GIT_SUBCOMMAND,
	withItsScripts,
} from "../extensions/permissions/bash-analysis.ts";

const words = (command: string): string[] => {
	const { segments } = analyzeBash(command);
	assert.equal(segments.length, 1, `expected one simple command in: ${command}`);
	return segments[0];
};

describe("analyzeBash", () => {
	it("splits on every command separator", () => {
		const { segments, opaque } = analyzeBash("git status && git diff | head -n 5; ls || true\npwd");
		assert.deepEqual(segments, [["git", "status"], ["git", "diff"], ["head", "-n", "5"], ["ls"], ["true"], ["pwd"]]);
		assert.deepEqual(opaque, []);
	});

	it("keeps separators inside quotes as text", () => {
		assert.deepEqual(words(`echo "a;b" 'c|d' e\\ f`), ["echo", "a;b", "c|d", "e f"]);
	});

	it("keeps an empty quoted argument", () => {
		assert.deepEqual(words(`grep "" file`), ["grep", "", "file"]);
	});

	for (const [command, construct] of [
		["echo $(whoami)", "command substitution"],
		["echo `whoami`", "command substitution"],
		['echo "$(whoami)"', "command substitution"],
		["cat $HOME/.ssh/id_rsa", "variable expansion"],
		["cat a > b", "redirection"],
		["cat a >> b", "redirection"],
		["cat <<EOF", "here-document"],
		["diff <(ls a) <(ls b)", "process substitution"],
		["sleep 5 &", "background job"],
		["(cd /tmp; ls)", "grouping"],
		["rm file.{a,b}", "brace expansion"],
		['echo "unterminated', "unterminated quote"],
	] as const) {
		it(`flags ${construct} in: ${command}`, () => {
			assert.ok(analyzeBash(command).opaque.includes(construct), JSON.stringify(analyzeBash(command)));
		});
	}

	for (const command of ["ls 2>/dev/null", "make 2>&1", "ls >/dev/null", "ls &>/dev/null", "ls > /dev/null 2>&1"]) {
		it(`treats the redirection as harmless in: ${command}`, () => {
			assert.deepEqual(analyzeBash(command).opaque, []);
		});
	}

	it("does not expand inside single quotes", () => {
		assert.deepEqual(analyzeBash("echo '$HOME `x` $(y)'").opaque, []);
	});
});

describe("the order a line runs its commands in", () => {
	const IN_ORDER = [
		"rm -rf later && ln -s stash later",
		"a; b | c || d",
		"if a; then b; elif c; then d; else e; fi",
		"case $x in a) b;; c|d) e;; esac",
		"( a; b ); c",
		"{ a; b; }; c",
		"echo $(a; b) `c`",
		"a 2>&1 | b",
		"a &> log; a >& log; a 2>&1; a >&2; a <&0",
		"a && b || c",
		"x=1 a",
		"echo for while until select function coproc",
		"echo 'f() { a; }' '&' \\& \"<(a)\"",
		"[[ a && b ]] && c",
		"time ( a )",
		"! ( a )",
		"if ( a ); then ( b ); fi",
		"a=(b c); d",
		"echo $((1 + 2)) $(( $(a) * 2 ))",
		"cat <<EOF\nfor a & b\nEOF",
		"bash -c 'a; b'",
	];
	const NOT_IN_ORDER = [
		"for i in 1 2; do a; done",
		"for i; do a; done",
		"for ((i = 0; i < 3; i++)); do a; done",
		"select x in a b; do c; done",
		"while a; do b; done",
		"until a; do b; done",
		"if a; then while b; do c; done; fi",
		"{ until a; do b; done; }",
		"echo $(for i in 1; do a; done)",
		"a && while b; do c; done",
		"! while a; do b; done",
		"f() { a; }; f",
		"f () { a; }",
		"function f { a; }",
		"function f() { a; }",
		"a & b",
		"a &",
		"a &\nb",
		"coproc a",
		"coproc NAME { a; }",
		"a > >(b)",
		"cat <(a)",
		"cat <<EOF\n$(while a; do b; done)\nEOF",
		"bash -c 'while a; do b; done'",
		"sh <<'EOF'\na & b\nEOF",
	];

	it("is the order they are written in for commands one after the other, in a pipe, a group, a condition or a branch", () => {
		for (const line of IN_ORDER) assert.equal(withItsScripts(analyzeBash(line)).unordered, false, line);
	});

	it("is not that order for a loop, a function, a job in the background, a coprocess and a process substitution, on the line or in a script it hands a shell", () => {
		for (const line of NOT_IN_ORDER) assert.equal(withItsScripts(analyzeBash(line)).unordered, true, line);
	});

	it("says of a line whether it defines a function: a name followed by parentheses, or the reserved word", () => {
		for (const line of ["f() { a; }; f", "f () { a; }", "cat() { tee \"$1\"; }; cat x", "function f { a; }", "function f() { a; }", "a; g() ( b )", "bash -c 'f() { a; }; f'", "cat <<EOF\n$(f() { a; }; f)\nEOF"]) {
			assert.equal(withItsScripts(analyzeBash(line)).definesFunction, true, line);
		}
		for (const line of [...IN_ORDER, "for i in 1 2; do ( a ); done", "while ( a ); do b; done", "a & ( b )", "coproc ( a )", "cat <(a) >(b)", "echo function"]) {
			assert.equal(withItsScripts(analyzeBash(line)).definesFunction, false, line);
		}
		// A parenthesis behind a word of a command is read as one of a definition whatever it is: an extended pattern too, and a line bash refuses.
		for (const line of ["shopt -s extglob; ls !(*.test).ts", "ls *.@(ts|js)", "echo (a)"]) assert.equal(analyzeBash(line).definesFunction, true, line);
	});
});

describe("what bash works a number out of", () => {
	it("holds no pattern: a star between the parentheses of an arithmetic expansion or command multiplies, whatever else stands there", () => {
		for (const line of [
			"n=$(( $(ls | wc -l) * 2 )); echo $n",
			'echo "$(( $(nproc) * 2 ))"',
			"echo $(( `nproc` * 2 ))",
			'echo $(( "$(nproc)" * 2 ))',
			"(( $(ls | wc -l) * 2 > 5 )) && echo big",
			"echo $(( ( $(nproc) + 1 ) * 2 ))",
			"echo $(( ( $(nproc) * 2 ) + 1 ))",
			"echo $(( x=($(nproc) * 2) ))",
			"echo $(( ${#files[@]} * $(nproc) ))",
			"echo $((echo *))",
			"for (( i = $(nproc) * 2; i > 0; i-- )); do :; done",
		]) {
			assert.deepEqual(analyzeBash(line).globWords, [], line);
		}
		// A substitution inside it is a list of commands, whose words bash expands as anywhere.
		assert.deepEqual(analyzeBash("echo $(( $(ls *.c | wc -l) * 2 ))").globWords, ["*.c"]);
		assert.deepEqual(analyzeBash("(( $(cat *.count) * 2 > 5 ))").globWords, ["*.count"]);
		// Where the two parentheses that close it do not follow each other, bash runs what stands there as commands.
		for (const line of ["echo $((echo *) ; (echo x))", "echo $( (echo *) )", "((echo *) ; (echo x))", "( (echo *) )", "echo $((echo *) )"]) assert.deepEqual(analyzeBash(line).globWords, ["*"], line);
	});

	it("is what each bash expands no pattern in, on every line that holds a star among four pieces behind `$((`: a word bash expands is one the analysis lists", () => {
		const directory = mkdtempSync(path.join(os.tmpdir(), "pi-claw-arithmetic-"));
		// The one file a star stands for there: bash prints its name where it expands one.
		writeFileSync(path.join(directory, "EXPANDED"), "");
		// A quoted number is one for bash, and makes the expression one the analysis reads word by word.
		const PIECES = ["*", " ", "2", '"2"', "(", ")", ";", "echo "];
		const contents: string[] = [];
		const extend = (prefix: string, left: number): void => {
			contents.push(prefix);
			if (left > 0) for (const piece of PIECES) extend(prefix + piece, left - 1);
		};
		extend("", 4);
		const lines = contents.filter((content) => content.includes("*")).flatMap((content) => [`echo $((${content}))`, `echo $((${content}) )`]);
		const quoted = (line: string): string => `'${line.replaceAll("'", "'\\''")}'`;
		// Each line is read by an `eval` of its own: one bash refuses stops no other. The mark behind it says where its output ends.
		const script = lines.map((line) => `eval ${quoted(line)} 2>/dev/null </dev/null; echo "<end>"`).join("\n");
		let compared = 0;
		let expandedSomewhere = 0;
		for (const shell of ["bash", "/bin/bash"]) {
			const run = spawnSync(shell, ["--norc", "--noprofile"], { input: script, encoding: "utf8", cwd: directory, env: { PATH: process.env.PATH ?? "", LC_ALL: "C" }, maxBuffer: 64 * 1024 * 1024 });
			if (run.error) continue;
			const outputs = run.stdout.split("<end>\n");
			assert.equal(outputs.length, lines.length + 1, `${shell} did not run every line`);
			lines.forEach((line, index) => {
				compared++;
				if (!outputs[index].includes("EXPANDED")) return;
				expandedSomewhere++;
				assert.ok(analyzeBash(line).globWords.some((word) => word.includes("*")), `${shell} expands the star in: ${line}`);
			});
		}
		assert.ok(compared >= lines.length, "no bash to compare with");
		assert.ok(expandedSomewhere > 50, `bash expanded the star on ${expandedSomewhere} lines only: the comparison holds nothing`);
		// And the lines bash works a number out of are ones the analysis marks no pattern in.
		const unmarked = lines.filter((line) => analyzeBash(line).globWords.length === 0);
		for (const line of ["echo $((2 *2))", 'echo $(("2"*2))', 'echo $(("2" *"2"))', 'echo $((("2")*))', "echo $((echo *))"]) assert.ok(unmarked.includes(line), `a multiplication is marked as a pattern: ${line}`);
	});
});

describe("the operands of a copy, a move and a link, as the program reads them", () => {
	/** The roles of a line whose words are handed to the program as they are written, no pattern among them. */
	const read = (line: string, links = line.startsWith("ln ")) => {
		const written = line.split(" ");
		return transferRead(written, written, () => false, links);
	};
	const star = (word: string): boolean => word.includes("*");

	it("says which operand a cp, an mv or an ln writes, by the grammar of the program: the last one, the directory -t names, or the directory an ln given one operand alone runs in", () => {
		const cases: [string, string[], string, boolean][] = [
			["cp a b", ["a"], "b", false],
			["cp a b c", ["a", "b"], "c", false],
			["cp -r a b", ["a"], "b", false],
			["cp -t dir a b", ["a", "b"], "dir", true],
			["cp --target-directory=dir a", ["a"], "dir", true],
			["cp -L a b", ["a"], "b", false],
			["cp -RL a b", ["a"], "b", false],
			["cp -rH a b c", ["a", "b"], "c", false],
			["cp --dereference a b", ["a"], "b", false],
			["cp -Lt dir a", ["a"], "dir", true],
			["cp -- -a b", ["-a"], "b", false],
			["cp a b -T", ["a"], "b", false],
			// An option outside the grammar of an edit mode, which the program takes: a flag, a beginning of its name.
			["cp --backup a b", ["a"], "b", false],
			["cp --backup=numbered a b", ["a"], "b", false],
			["cp -b a b", ["a"], "b", false],
			["cp --deref a b", ["a"], "b", false],
			["cp -l a b", ["a"], "b", false],
			// An option with a value of its own, wherever it stands: the value is no operand.
			["cp -S .bak a b", ["a"], "b", false],
			["cp a b -S .bak", ["a"], "b", false],
			["cp a b -S.bak", ["a"], "b", false],
			["cp --suffix .bak a b", ["a"], "b", false],
			["cp a b --suf .bak", ["a"], "b", false],
			["cp a b --su=.bak", ["a"], "b", false],
			["cp --sparse always a b", ["a"], "b", false],
			["cp --no-p mode a b", ["a"], "b", false],
			["cp a --target dir", ["a"], "dir", true],
			["mv a b", ["a"], "b", false],
			["mv -t dir a", ["a"], "dir", true],
			["mv --backup=numbered a b", ["a"], "b", false],
			["mv a b -S .bak", ["a"], "b", false],
			["mv --exchange a b", ["a"], "b", false],
			["ln -s a b", ["a"], "b", false],
			["ln a", ["a"], ".", true],
			["ln -sf a", ["a"], ".", true],
			["ln -sfn a b", ["a"], "b", false],
			["ln -st dir a b", ["a", "b"], "dir", true],
			["ln -s a -t dir", ["a"], "dir", true],
			["ln --symbolic --target-directory=dir a", ["a"], "dir", true],
			["ln -S .bak -s a b", ["a"], "b", false],
			["ln -s -- -a b", ["-a"], "b", false],
			["ln -s a b --suffix .bak", ["a"], "b", false],
			["ln -sb a b --su .bak", ["a"], "b", false],
			["ln -s a b -S.bak", ["a"], "b", false],
			["ln -s a b --suf=.bak", ["a"], "b", false],
		];
		for (const [line, sources, destination, into] of cases) {
			const found = read(line);
			assert.deepEqual([found?.told, found?.roles?.sources, found?.roles?.destination, found?.roles?.into], [true, sources, destination, into], line);
		}
		// The options are kept as the program names them.
		assert.deepEqual([...(read("cp --rec --no-target a b")?.roles?.flags ?? [])], ["--recursive", "--no-target-directory"]);
		assert.deepEqual([...(read("ln -sr a b")?.roles?.flags ?? [])], ["-s", "-r"]);
	});

	it("does not tell which operand is written where the words are not the ones the program is handed, in that order: every word that may be an operand is then one", () => {
		const unread: [string, string[]][] = [
			// The program refuses the line: one operand, two directories to write into.
			["cp a", ["a"]],
			["cp -t d1 -t d2 a", ["d1", "d2", "a"]],
			// An option the program does not take, a beginning that names several, a value that looks like an option.
			["cp --frobnicate a b", ["a", "b"]],
			["cp --s a b", ["a", "b"]],
			["cp --no a b", ["a", "b"]],
			["cp -t -x a", ["a"]],
			["cp --suffix --su a b", ["a", "b"]],
			["ln -s a b --backup=x --ver", ["a", "b", "x"]],
			// A destination bash expands may be no word at all: the operand in front of it is then the one written.
			["cp a b $x", ["a", "b", "$x"]],
			["cp a b $", ["a", "b", "$"]],
			["cp -t $d a b", ["$d", "a", "b"]],
			["ln -s a b `x`", ["a", "b", "`x`"]],
			["ln -s $t", ["$t"]],
			// Another program in front of it, or the program by a path: what it is handed is not read here.
			["env cp a b", ["a", "b"]],
			["/bin/cp a b", ["a", "b"]],
			["X=1 cp a b", ["a", "b"]],
			["sudo ln -s a b", ["a", "b"]],
			["xargs mv -t dir", ["dir"]],
		];
		for (const [line, operands] of unread) {
			const found = read(line, / ln /.test(` ${line}`));
			assert.deepEqual([found?.told, found?.roles, found?.operands], [false, undefined, operands], line);
		}
		// A word bash expands in front of a destination written in full: the roles are the ones the line shows, and are not told: what the word gives may be an option.
		const shown: [string, string[], string][] = [
			["cp $f b", ["$f"], "b"],
			["cp $ a b", ["$", "a"], "b"],
			["cp ${o} dir a", ["${o}", "dir"], "a"],
			["cp -t dir a $x", ["a", "$x"], "dir"],
			["mv $f dir/", ["$f"], "dir/"],
			["ln -s $target link", ["$target"], "link"],
			["cp -S $suffix a b", ["a"], "b"],
		];
		for (const [line, sources, destination] of shown) {
			const found = read(line);
			assert.deepEqual([found?.told, found?.roles?.sources, found?.roles?.destination], [false, sources, destination], line);
		}
		// The reserved words bash reads in front of a command leave it the command of the segment.
		for (const line of ["if cp a b", "! mv a b", "while ! ln -s a b", "then cp a b", "{ cp a b"]) assert.equal(read(line, line.includes(" ln "))?.told, true, line);
		// A pattern for the destination, for the directory `-t` names or for the value of any option: bash hands its names in an order that is not read here.
		const patterns: [string, string][] = [
			["cp a b*", "cp a b1 b2"],
			["cp b*", "cp b1 b2"],
			["cp b* -T", "cp b1 b2 -T"],
			["cp -t d* a", "cp -t d1 d2 a"],
			["cp --target-directory d* a", "cp --target-directory d1 d2 a"],
			["cp a b -S x*", "cp a b -S x1 x2"],
			["ln -s a b*", "ln -s a b1 b2"],
			["mv b*", "mv b1 b2"],
		];
		for (const [written, passed] of patterns) {
			const found = transferRead(written.split(" "), passed.split(" "), star, written.startsWith("ln"));
			assert.deepEqual([found?.told, found?.roles], [false, undefined], written);
		}
		// A pattern for what is copied, in front of a destination written in full, is the names it stands for.
		assert.deepEqual(transferRead("cp a* b".split(" "), "cp a1 a2 b".split(" "), star, false)?.roles?.sources, ["a1", "a2"]);
		assert.deepEqual(transferRead("cp -t d a*".split(" "), "cp -t d a1 a2".split(" "), star, false)?.roles?.destination, "d");
		assert.deepEqual(transferRead("ln -s a* b".split(" "), "ln -s a1 a2 b".split(" "), star, true)?.roles?.destination, "b");
		// A name a pattern stands for that is an option, wherever bash puts it.
		for (const passed of ["cp -t a b", "cp a -t b", "cp a b --backup"]) assert.equal(transferRead("cp * b".split(" "), passed.split(" "), star, false)?.roles, undefined, passed);
		assert.deepEqual(transferRead("cp * b".split(" "), "cp a1 a2 b".split(" "), star, false)?.roles?.sources, ["a1", "a2"]);
		assert.deepEqual(transferRead("cp -f * b".split(" "), "cp -f a1 a2 b".split(" "), star, false)?.roles?.sources, ["a1", "a2"]);
		// Words bash passes that cannot be listed, and a program the caller knows to read its words otherwise.
		for (const found of [transferRead("cp a b".split(" "), undefined, star, false), transferRead("cp a b".split(" "), "cp a b".split(" "), star, false, false)]) assert.deepEqual([found?.told, found?.roles, found?.operands], [false, undefined, ["a", "b"]]);
		// A segment that runs none of the three.
		for (const line of ["cat a b", "docker cp a b", "git mv a b", "echo x"]) assert.equal(read(line, false), undefined, line);
		assert.equal(read("cp -s a b", true), undefined);
	});

	it("says whether the program may take a folder with everything it holds: mv, a cp told to go into folders, and one a word that is not read may tell to", () => {
		const cases: [string, boolean][] = [
			["mv a b", true],
			["cp a b", false],
			["cp -r a b", true],
			["cp -R a b", true],
			["cp -a a b", true],
			["cp -pa a b", true],
			["cp --rec a b", true],
			["cp --archive a b", true],
			["cp --backup a b", false],
			["cp -t d a", false],
			["ln -s a b", false],
			// Not read by the grammar: a word that may be the option counts, and so does a word bash expands.
			["env cp a b", false],
			["env cp -r a b", true],
			["env cp --frobnicate --rec a b", true],
			["env cp --arch=x a b", true],
			["cp a b $x", true],
			["cp $f b", true],
			["cp --frobnicate a b", false],
			["env mv a b", true],
		];
		for (const [line, trees] of cases) assert.equal(read(line)?.trees, trees, line);
		assert.equal(transferRead("cp a b".split(" "), undefined, star, false)?.trees, true);
	});

	it("says of a cp whether it only reads what it copies from: one of the grammar of the file commands, told or not to follow links", () => {
		const cases: [string, boolean][] = [
			["cp a b", true],
			["cp -r a b c", true],
			["cp -t dir a b", true],
			["cp -L a b", true],
			["cp -RL a b", true],
			["cp -rH a b c", true],
			["cp --dereference a b", true],
			["cp --backup a b", false],
			["cp -b a b", false],
			["cp --deref a b", false],
			["cp -S .bak a b", false],
			["cp -l a b", false],
			["cp -s a b", false],
			["mv a b", false],
			["env cp a b", false],
			["/bin/cp a b", false],
		];
		for (const [line, reads] of cases) assert.equal(onlyReadsWhatItCopies(line.split(" ")), reads, line);
		// The grammar of the file commands itself holds no option that follows a link.
		assert.equal(isFileCommand(["cp", "-L", "a", "b"]), false);
	});

	it("names the texts an ln makes its symbolic links hold, and the folders a link may be made in: the last operand and the folder it stands in, or the directory -t names", () => {
		const cases: [string, ReturnType<typeof linkTargets>][] = [
			["ln -s a b", { targets: ["a"], folders: ["b", "."] }],
			["ln -s a dir/b", { targets: ["a"], folders: ["dir/b", "dir"] }],
			["ln -s a /b", { targets: ["a"], folders: ["/b", "/"] }],
			["ln -sf a b c/", { targets: ["a", "b"], folders: ["c/", "."] }],
			["ln -st dir a b", { targets: ["a", "b"], folders: ["dir"] }],
			["ln -s a", { targets: ["a"], folders: ["."] }],
			["ln --symbolic a b", { targets: ["a"], folders: ["b", "."] }],
			// The slashes that end a path are no name of its own: the folder is the one its last name stands in.
			["ln -s a b///", { targets: ["a"], folders: ["b///", "."] }],
			["ln -s a x//y//", { targets: ["a"], folders: ["x//y//", "x/"] }],
			["ln -s a x/y/", { targets: ["a"], folders: ["x/y/", "x"] }],
			// A path made of slashes alone is the root, and the folder it stands in is the root.
			["ln -s a ////", { targets: ["a"], folders: ["////", "/"] }],
			["ln -s a /", { targets: ["a"], folders: ["/", "/"] }],
			// A hard link and a link whose text ln works out by itself hold no text of the line.
			["ln a b", undefined],
			["ln -sr a b", undefined],
			["ln --symbolic --relative a b", undefined],
			["ln -s --rel a b", undefined],
		];
		for (const [line, made] of cases) assert.deepEqual(linkTargets(read(line)), made, line);
		assert.equal(linkTargets(read("cp -s a b", false)), undefined);
		assert.equal(linkTargets(undefined), undefined);
	});

	it("finds the folder a link stands in in a time that grows as its name does: a run of slashes is read once", () => {
		/** The processor time this thread has used, in milliseconds; the wall where node does not tell it. */
		const used = (): number => {
			if (typeof process.threadCpuUsage !== "function") return performance.now();
			const time = process.threadCpuUsage();
			return (time.user + time.system) / 1000;
		};
		const cost = (line: string): number => {
			const link = read(line);
			const started = used();
			for (let round = 0; round < 3; round++) linkTargets(link);
			return (used() - started) / 3;
		};
		for (const operand of [(size: number) => `${"/".repeat(size)}x`, (size: number) => `x${"/".repeat(size)}`, (size: number) => "/".repeat(size), (size: number) => `${"d/".repeat(size / 2)}x`]) {
			const small = cost(`ln -s a ${operand(20_000)}`);
			const large = cost(`ln -s a ${operand(80_000)}`);
			assert.ok(large < small * 8 + 50, `${operand(4)}…: ${small.toFixed(1)} ms for 20 000 characters, ${large.toFixed(1)} ms for 80 000`);
		}
	});

	it("takes every operand of an ln whose roles are not read for a text, and for the folders a link may be made in the operands that may be the last it is handed", () => {
		// A word bash expands behind the last operand may be no word: that operand is then the link, or the folder of the links.
		assert.deepEqual(linkTargets(read("ln -s a d/b $x")), { targets: ["a", "d/b", "$x"], folders: [".", "d/b", "d"] });
		assert.deepEqual(linkTargets(read("ln -s a d/b $x $y")), { targets: ["a", "d/b", "$x", "$y"], folders: [".", "d/b", "d"] });
		// Whether it makes symbolic links is not read either.
		assert.deepEqual(linkTargets(read("sudo ln a b", true)), { targets: ["a", "b"], folders: [".", "b"] });
		// A pattern for the link: each name bash makes of the patterns of the line may be the last it hands.
		const names = (written: string, passed: string) => transferRead(written.split(" "), passed.split(" "), star, true);
		assert.deepEqual(names("ln -s a d/*", "ln -s a d/x d/y")?.last, ["d/x", "d/y"]);
		assert.deepEqual(linkTargets(names("ln -s a d/*", "ln -s a d/x d/y")), { targets: ["a", "d/x", "d/y"], folders: [".", "d/x", "d/y", "d"] });
		assert.deepEqual(names("ln -s -t d* a", "ln -s -t d1 d2 a")?.last, ["d1", "d2"]);
		// The work on such a line grows with its operands, not with their pairs: beyond so many names, the folders are not listed.
		const many = Array.from({ length: 40 }, (_, index) => `d/f${index}`);
		const made = names("ln -s a d/*", `ln -s a ${many.join(" ")}`);
		assert.equal(made?.last.length, 40);
		assert.deepEqual(linkTargets(made)?.folders, [".", ...many.slice(0, MOST_LAST_OPERANDS_OF_A_LINK), "d"]);
		// Where the roles are read, the last operand is their destination.
		assert.deepEqual([read("ln -s a b")?.last, read("cp -t d a b", false)?.last, read("ln -s $target dir/link")?.last, read("cp a b $x", false)?.last, read("cp $x", false)?.last], [["b"], ["d"], ["dir/link"], ["b"], []]);
		// A text bash expands, in front of a link written in full: the roles the line shows.
		assert.deepEqual(linkTargets(read("ln -s $target dir/link")), { targets: ["$target"], folders: ["dir/link", "dir"] });
	});
});

describe("isReadOnlyInvocation", () => {
	for (const command of [
		"ls -la",
		"cat README.md",
		"git status",
		"git log --oneline -n 5",
		"git --no-pager diff --stat",
		"git branch -a",
		"git branch --show-current",
		"git tag -l",
		"git remote -v",
		"git stash list",
		"find . -name '*.ts' -type f",
		"rg -n TODO src",
		"sort -u names.txt",
		"uniq -c names.txt",
	]) {
		it(`accepts: ${command}`, () => assert.equal(isReadOnlyInvocation(words(command)), true));
	}

	for (const command of [
		"git push",
		"git commit -m x",
		"git branch -D feature",
		"git branch new-branch",
		"git tag v1",
		"git log --output=out.txt",
		"git -c core.pager=evil log",
		"git config user.name x",
		"git stash pop",
		"git reflog expire --all",
		"find . -delete",
		"find . -exec rm {} +",
		"fd -x rm",
		"rg --pre cat x",
		"sort -o out.txt names.txt",
		"sort -uo out.txt names.txt",
		"uniq in.txt out.txt",
		"./evil --version",
		"FOO=1 ls",
		"rm -rf build",
		"npm install",
		"env",
		"printenv",
		"sed -i s/a/b/ file",
		"awk '{print}' file",
		"date -s tomorrow",
		"hostname evil",
	]) {
		it(`rejects: ${command}`, () => {
			const { segments } = analyzeBash(command);
			assert.equal(segments.every(isReadOnlyInvocation), false);
		});
	}
});

describe("pathArguments", () => {
	it("returns positional arguments and path-like option values", () => {
		assert.deepEqual(pathArguments(words("cat a.txt --config=/etc/x b/c")), ["a.txt", "/etc/x", "b/c"]);
	});

	it("skips the search pattern of grep-like commands", () => {
		// -r is not in grep's grammar: the operands are still told apart, the pattern from the file.
		const recursive = pathArguments(words("grep -rn /api/v1 src"));
		assert.ok(recursive.includes("src") && !recursive.includes("/api/v1"), JSON.stringify(recursive));
		assert.deepEqual(pathArguments(words("rg TODO")), []);
	});

	it("keeps every positional when the pattern comes from a flag", () => {
		assert.deepEqual(pathArguments(words("grep -e needle .env")), [".env"]);
	});

	it("ignores the arguments of commands that only print text", () => {
		assert.deepEqual(pathArguments(words("echo see /etc/passwd")), []);
	});
});

describe("read-only table: the invocations an adversarial review got through", () => {
	const allReadOnly = (command: string): boolean => {
		const { segments, opaque } = analyzeBash(command);
		return opaque.length === 0 && segments.length > 0 && segments.every(isReadOnlyInvocation);
	};

	for (const command of [
		// a positional or a flag that only looks like "version" or "help"
		"node version", "sh version", "make version", "rm version", "touch version", "npx version", "shutdown -h", "node --version",
		// option spellings a blocklist cannot enumerate: attached values, clusters, abbreviations
		"sort -o/tmp/x names.txt", "sort --out=out.txt names.txt", "sort --compress-program=sh names.txt", "sort --files0-from=list", "sort -T /tmp names.txt",
		"fd -g version -xbash", "fd -HIux bash", "fd pattern --exec-batch rm",
		// git subcommands that run programs or write
		"git ls-remote .", "git ls-remote --upload-pack=x .", "git grep -Oless foo", "git grep --open-files-in-pager=less foo",
		"git remote -v add evil https://example.com/x.git", "git branch --set-upstream-to=origin/main", "git reflog --output=f",
		"git shortlog HEAD --output=f", "git rev-list HEAD --output=f", "git log --outp=f", "git config --get user.name", "git diff --ext-diff",
		// files named in an option, environment dumps, commands dropped from the table
		"go list -export -toolexec x .", "uniq - out.txt", "date -f .env", "date 010100002030", "diff --from-file=server.pem README", "file -f.env", "file -C -m magic",
		"jq -n env", "jq . package.json", "ps eww", "gh auth status --show-token", "gh pr view 12", "cargo metadata", "strings @list",
		"rg --hidden TOKEN", "rg -uu TOKEN", "rg --hostname-bin x TOKEN", "grep -r . .secrets", "tree -R -o out", "find . -fprintf out %p", "find . -files0-from list",
		// tilde forms the shell expands to another directory
		"cat ~jo/x", "cat ~+/x", "cat ~-", "ls x=~/y",
	]) {
		it(`is not read-only: ${command}`, () => assert.equal(allReadOnly(command), false));
	}

	for (const command of [
		"git log --oneline @{u}..HEAD", "git diff HEAD@{1}", "git stash show -p stash@{0}", "git rev-parse --abbrev-ref @{upstream}",
		"git status --short --branch", "git log -5 --format=%H --since=2.weeks", "git show --stat HEAD~1", "git diff --cached --name-only", "git blame -L 10,20 src/a.ts",
		"git branch -a -vv", "git branch --list 'feat/*'", "git tag --list", "git remote -v", "git remote get-url origin", "git remote show -n origin",
		"sort -rn -k2 -t, data.csv", "uniq -c names.txt", "rg -n --glob '*.ts' TODO src", "rg -e TODO -e FIXME", "grep -n -i -e needle file.txt",
		"find . -name '*.ts' -not -path './node_modules/*' -type f", "fd -e ts -t f src", "ls -la", "cat a b", "head -n 5 a", "tail -20 a", "wc -l a",
		"diff -u a b", "file a", "du -sh .", "ls -lR src", "date +%F", "git --version", "rg --version", "sort --help", "cat ~/notes.txt", "cat file~",
	]) {
		it(`is read-only: ${command}`, () => assert.equal(allReadOnly(command), true));
	}
});

describe("the tokenizer splits where bash splits, and nowhere else", () => {
	const NBSP = "\u00a0";

	it("keeps a no-break space, a carriage return, a vertical tab and a form feed inside a redirection target", () => {
		for (const blank of [NBSP, "\r", "\v", "\f"]) {
			const analysis = analyzeBash(`printf x >&2${blank}/../.git/config`);
			assert.deepEqual(analysis.redirections, [`2${blank}/../.git/config`], JSON.stringify(blank));
			assert.ok(analysis.opaque.includes("redirection"), JSON.stringify(blank));
			assert.deepEqual(analysis.segments, [["printf", "x"]], JSON.stringify(blank));
		}
	});

	it("reads a quoted or escaped redirection target as the shell does", () => {
		assert.deepEqual(analyzeBash("cat < .e''nv").inputs, [".env"]);
		assert.deepEqual(analyzeBash("cat < .e\\nv").inputs, [".env"]);
		assert.deepEqual(analyzeBash('echo x > "a b"').redirections, ["a b"]);
		assert.deepEqual(analyzeBash("echo x >'out'.txt").redirections, ["out.txt"]);
		assert.ok(analyzeBash("cat < ~root/x").opaque.includes("tilde expansion"));
		assert.ok(analyzeBash("echo x > ~+/y").opaque.includes("tilde expansion"));
	});

	it("takes an input redirection for a read, not for a construct that hides the command", () => {
		const analysis = analyzeBash("wc -l < README.md");
		assert.deepEqual(analysis.opaque, []);
		assert.deepEqual(analysis.inputs, ["README.md"]);
		assert.deepEqual(analysis.segments, [["wc", "-l"]]);
	});

	it("tells a descriptor from a file after >& and <&", () => {
		assert.deepEqual(analyzeBash("make 2>&1").opaque, []);
		assert.deepEqual(analyzeBash("make >&2").opaque, []);
		assert.deepEqual(analyzeBash("make 2>&-").opaque, []);
		assert.deepEqual(analyzeBash("make >&log").redirections, ["log"]);
		assert.deepEqual(analyzeBash("make >&'2'").redirections, ["2"]);
		assert.ok(analyzeBash("make >").opaque.includes("redirection"));
	});

	it("keeps analysing after a comment", () => {
		assert.deepEqual(analyzeBash("ls # then delete"), { ...analyzeBash("ls"), segments: [["ls"]] });
		assert.deepEqual(analyzeBash("true # note\ncat .env").segments, [["true"], ["cat", ".env"]]);
		assert.deepEqual(analyzeBash("true # it's fine\ncat .env").segments, [["true"], ["cat", ".env"]]);
		assert.deepEqual(analyzeBash("echo a#b").segments, [["echo", "a#b"]]);
	});

	it("skips a here-document body and keeps analysing after its delimiter", () => {
		const analysis = analyzeBash("git commit -F - <<'EOF'\nFix: don't crash\nEOF\ngit push");
		assert.deepEqual(analysis.segments, [["git", "commit", "-F", "-"], ["git", "push"]]);
		assert.deepEqual(analysis.embedded, ["Fix: don't crash"]);
		assert.ok(analysis.opaque.includes("here-document"));
		assert.deepEqual(analyzeBash("cat <<-END\n\tbody\n\tEND\nls").segments, [["cat"], ["ls"]]);
	});

	it("says which commands read the output of the one before", () => {
		assert.deepEqual(analyzeBash("cat a | rg x; rg y && ls || rg z").piped, [false, true, false, false, false]);
	});

	for (const command of ["cat {.env,\\ }", "cat {.env,' '}", 'cat {.env,"x y"}', `cat {.env,${NBSP}}`, "echo {a..c}", "rm file.{a,b}", "echo a{b,c}d", "echo {a,b}{c,d}", "echo {a,{b,c}}", "echo {x}y,z}", `echo ${"{a,b}".repeat(200)}`]) {
		it(`flags brace expansion in: ${command}`, () => {
			assert.ok(analyzeBash(command).opaque.includes("brace expansion"));
		});
	}

	for (const command of ["git show HEAD@{1}", "git log @{u}..", "git stash show stash@{0}", "git log HEAD@{2.days.ago}", "git rev-parse @{upstream}", "echo {}", "echo x{", "echo {a,b", "echo a}b,c"]) {
		it(`leaves the braces of ${command} alone`, () => {
			assert.deepEqual(analyzeBash(command).opaque, []);
		});
	}

	it("scans a long run of braces in linear time", () => {
		// The processor time of this thread: what the other tests of the run take of the machine is no part of the measure.
		const used = (): number => {
			if (typeof process.threadCpuUsage !== "function") return performance.now();
			const time = process.threadCpuUsage();
			return (time.user + time.system) / 1000;
		};
		const started = used();
		analyzeBash(`echo ${"{".repeat(200_000)}`);
		analyzeBash(`echo ${"{a".repeat(100_000)}`);
		// Many words, each as long as one is looked into, and each the worst there is for finding which brace closes which.
		analyzeBash(Array.from({ length: 2000 }, () => `${"{".repeat(250)}${"}".repeat(250)}`).join(" "));
		analyzeBash(Array.from({ length: 2000 }, () => `${"{1..".repeat(120)}`).join(" "));
		const spent = used() - started;
		assert.ok(spent < 1000, `${Math.round(spent)} ms`);
	});
});

describe("an option whose value is optional never swallows the next word", () => {
	for (const command of [
		"git diff -M --output=f", "git log -1 -C --output=f", "git diff -U --output=f", "git diff -B --output=f", "git diff --submodule --output=f",
		"git diff --ignore-submodules --output=f", "git diff --color-moved --output=f", "git diff --unified --output=f", "git log -1 --pretty --output=f",
		"git log -1 --notes --output=f", "git log --format --output=f", "git log --min-parents --output=f", "git log --max-parents --output=f",
		"git shortlog --format --output=f", "git reflog --notes --output=f", "git whatchanged -M --output=f", "git show --unified --output=f",
		"git rev-list -M --output=f HEAD", "git blame -CL -Sid_rsa README", "git status -u --output=f", "git branch --abbrev planted",
		"git branch --color planted", "git tag --column planted", "git tag -n planted", "date -Id -fserver.pem", "date -I -f list.txt",
		// A value taken from the next word is never a word that looks like an option.
		"git log --author --output=f", "git log -n --output=f", "grep -e -f patterns.txt", "sort -k --output=f", "git log -S --output=f",
	]) {
		it(`is not read-only: ${command}`, () => assert.equal(isReadOnlyInvocation(words(command)), false));
	}

	for (const command of ["cp --preserve -Lout f", "cp --reflink -Hout f", "cp -RL d copy", "cp -L a b", "cp -H a b", "cp --dereference a b"]) {
		it(`is not a plain file command: ${command}`, () => assert.equal(isFileCommand(words(command)), false));
	}

	// The word behind such an option is still read as what it is: the directory to write into, and `f` the one source.
	for (const command of ["cp --preserve -tout f", "cp --reflink -tout f", "cp --update -tout f", "mv --update -tout f"]) {
		it(`reads the directory to write into behind it: ${command}`, () => {
			const roles = transferRead(words(command), words(command), () => false, false)?.roles;
			assert.deepEqual([roles?.sources, roles?.destination], [["f"], "out"]);
		});
	}

	for (const command of [
		"git diff -M90", "git diff -M", "git diff -U5", "git log --pretty=oneline", "git log --pretty", "git diff --unified=3", "git log -n 5", "git log -n5",
		"git log --max-count 5", "git log --since yesterday", "git log --author jo", "git log --format=%h", "git status -uno", "git branch --abbrev=8",
		"git branch --contains HEAD", "git tag -n5 --list", "date -Iseconds", "date -I", "date -d tomorrow +%F", "git shortlog -sn --all", "grep -e needle file",
		"sort -k 2 data.csv", "git blame -M -L 1,5 src/a.ts",
	]) {
		it(`is read-only: ${command}`, () => assert.equal(isReadOnlyInvocation(words(command)), true));
	}

	for (const command of ["cp --preserve=mode a b", "cp -a src copy", "cp --update a b", "mv -u a b", "mkdir -m 755 x"]) {
		it(`is a plain file command: ${command}`, () => assert.equal(isFileCommand(words(command)), true));
	}
});

describe("commands that read more than the files they are given are not in the table", () => {
	for (const command of [
		"grep -d recurse TOKEN .", "grep --directories=recurse TOKEN .", "grep -D read x data", "diff -r a b", "diff -rN a b", "diff --recursive a b",
		"rg -L TOKEN", "rg --follow TOKEN", "git grep --untracked TOKEN", "git grep --no-index TOKEN", "git diff --no-index a b",
		"git cat-file --batch", "git cat-file --batch-check", "npm view left-pad version", "npm info left-pad", "npm outdated", "pnpm ls", "pnpm why x",
		"pnpm outdated", "fd -L x",
	]) {
		it(`is not read-only: ${command}`, () => assert.equal(isReadOnlyInvocation(words(command)), false));
	}

	it("names what a content search would descend into", () => {
		assert.equal(directorySearch(words("rg TODO"), false), "working directory");
		assert.equal(directorySearch(words("rg TODO"), true), undefined);
		assert.deepEqual(directorySearch(words("rg -n TODO src lib"), false), ["src", "lib"]);
		assert.deepEqual(directorySearch(words("rg -e TODO src"), false), ["src"]);
		assert.equal(directorySearch(words("rg --files src"), false), undefined);
		assert.deepEqual(directorySearch(words("diff -u a b"), false), ["a", "b"]);
		assert.equal(directorySearch(words("grep TODO src"), false), undefined);
		assert.equal(directorySearch(words("ls -R"), false), undefined);
	});
});

describe("the files a command names", () => {
	it("finds the search pattern whatever the spelling of the option that gives it", () => {
		for (const command of ["grep -eTOKEN .env", "rg -eTOKEN .env", "grep -ieTOKEN .env", "grep -ie TOKEN .env", "grep --regexp=TOKEN .env", "grep --regexp TOKEN .env", "grep -- -. .env", "rg -- -. .env", "grep -r -e TOKEN .env", "grep -r -- -. .env"]) {
			assert.ok(pathArguments(words(command)).includes(".env"), command);
		}
	});

	it("does not take a search pattern or an option value for a file", () => {
		assert.deepEqual(pathArguments(words("grep TOKEN README.md")), ["README.md"]);
		assert.deepEqual(pathArguments(words("rg -n /api/users src")), ["src"]);
		assert.deepEqual(pathArguments(words("grep -n -e id_rsa README")), ["README"]);
		assert.deepEqual(pathArguments(words("find . -name .env")), ["."]);
		assert.deepEqual(pathArguments(words("find src lib -name '*.pem' -newer ref.txt")), ["src", "lib", "ref.txt"]);
		assert.deepEqual(pathArguments(words("find -H vendor -type f")), ["vendor"]);
		assert.deepEqual(pathArguments(words("fd .env")), []);
		assert.deepEqual(pathArguments(words("fd -e pem . src")), ["src"]);
		assert.deepEqual(pathArguments(words("git log -S.env")), []);
		assert.deepEqual(pathArguments(words("git log --grep=.pem")), []);
		assert.deepEqual(pathArguments(words("git grep TOKEN src")), ["src"]);
	});

	it("finds the file inside a git revision, a stage or a line range", () => {
		assert.ok(pathArguments(words("git show HEAD:.env")).includes(".env"));
		assert.ok(pathArguments(words("git show :0:.env")).includes(".env"));
		assert.ok(pathArguments(words("git log -L1,5:.env")).includes(".env"));
		assert.ok(pathArguments(words("git log -L 1,5:.env")).includes(".env"));
		assert.ok(pathArguments(words("git cat-file -p HEAD:server.pem")).includes("server.pem"));
	});

	it("takes every attached short-option value of an unknown command for a possible file", () => {
		assert.deepEqual(pathArguments(words("tool -fserver.pem -t/out --key=id_rsa data")), ["server.pem", "/out", "id_rsa", "data"]);
	});
});

describe("what a line may run, behind whatever is put in front of it", () => {
	const mayRun = (command: string, expected: string): boolean =>
		analyzeBash(command).segments.some((segment) => possibleCommands(segment).some((form) => form.join(" ") === expected || form.join(" ").startsWith(`${expected} `)));
	const runs = (command: string, program: string): boolean => analyzeBash(command).segments.some((segment) => commandForms(segment).some((form) => form[0] === program));

	for (const command of [
		"env -u X git push", "env -i git push origin", "timeout -s INT 9 git push", "timeout --signal=INT 9 git push", "exec -a x git push", "stdbuf -o L git push",
		"xargs -a F git push", "sudo -u root git push", "doas -u root git push", "nice -n 5 git push", "time -p git push", "eval git push", "eval 'git push'",
		"coproc git push", "A+=1 git push", "a[0]=1 git push", "git --config-env k=V push", "git --config-env=k=V push", "git -c alias.p=push p",
		"git -calias.p=push p", "git -C . --no-pager push", "/usr/bin/git push", "bash -c 'cd . && git push'", 'sh -c "true; git push origin"', "unknownwrapper --flag git push",
	]) {
		it(`sees git push in: ${command}`, () => assert.ok(mayRun(command, "git push")));
	}

	it("cannot know an alias that comes from the environment, and says so", () => {
		for (const command of ["git --config-env alias.p=VAR p", "git --config-env=alias.p=VAR p"]) {
			const forms = possibleCommands(words(command));
			assert.ok(forms.some((form) => form[0] === "git" && form[1] === UNKNOWN_GIT_SUBCOMMAND), command);
		}
	});

	for (const command of ["env -u X pi -p hi", "npx pi -p hi", "node node_modules/.bin/pi -p hi", "time -p pi -p hi", "eval pi -p hi", "sh -c 'cd x && pi -p hi'", "A+=1 pi -p hi", "exec -a x pi"]) {
		it(`sees the program pi in: ${command}`, () => assert.ok(runs(command, "pi")));
	}

	it("does not take an argument of an ordinary command for a program", () => {
		assert.equal(runs("grep pi notes.txt", "pi"), false);
		assert.equal(runs("cat codex", "codex"), false);
	});

	it("keeps a form short, however long the line", () => {
		const long = `git ${"x ".repeat(5000)}`;
		const started = performance.now();
		const forms = possibleCommands(words(long));
		assert.ok(forms.every((form) => form.length <= 17));
		assert.ok(performance.now() - started < 1000);
	});
});
