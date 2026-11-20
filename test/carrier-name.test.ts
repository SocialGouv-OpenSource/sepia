/**
 * The carrier `pi-claw`, as a shell line names it: what it hands pi is pi's for every rule
 * and for the list of agents, whatever stands in front of it, and its own commands are the
 * user's. With the real extension loaded: the rules are the ones a session has.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { CARRIER_OWN_COMMAND, carrierCommand } from "../extensions/shared/carrier.ts";
import { call, files, load, place } from "./loaded-permissions.ts";

const AUTH = /Denied by rule bash\(pi auth:\*\)/;
const SELF = /Denied by rule bash\(pi-claw self:\*\)/;

/** A program that hands every line it is given, as JSON on its input, to the carrier's own `parseArguments`, and prints what it decided. */
const GRAMMAR_DRIVER = `package main

import (
	"encoding/json"
	"os"
)

type decided struct {
	Refused bool     \`json:"refused"\`
	Own     bool     \`json:"own"\`
	Rest    []string \`json:"rest"\`
}

func main() {
	var lines [][]string
	if err := json.NewDecoder(os.Stdin).Decode(&lines); err != nil {
		panic(err)
	}
	out := make([]decided, 0, len(lines))
	for _, line := range lines {
		chosen, err := parseArguments(line)
		if err != nil {
			out = append(out, decided{Refused: true})
			continue
		}
		rest := chosen.Rest
		if rest == nil {
			rest = []string{}
		}
		out = append(out, decided{Own: chosen.Own, Rest: rest})
	}
	if err := json.NewEncoder(os.Stdout).Encode(out); err != nil {
		panic(err)
	}
}
`;

/** Every line of at most `most` words drawn from `words`. */
function linesOf(words: readonly string[], most: number): string[][] {
	const lines: string[][] = [[]];
	let last: string[][] = [[]];
	for (let length = 1; length <= most; length++) {
		last = last.flatMap((line) => words.map((word) => [...line, word]));
		lines.push(...last);
	}
	return lines;
}

describe("the carrier's own words", () => {
	it("are taken off what it hands pi: the word that selects a pi, as its first argument alone", () => {
		assert.deepEqual(carrierCommand(["auth", "status"]), { pi: ["auth", "status"] });
		assert.deepEqual(carrierCommand(["--pi=system", "auth", "status"]), { pi: ["auth", "status"] });
		assert.deepEqual(carrierCommand(["--pi=system-untested", "-p", "hello"]), { pi: ["-p", "hello"] });
		assert.deepEqual(carrierCommand([]), { pi: [] });
		assert.deepEqual(carrierCommand(["self", "apply"]), { own: ["self", "apply"] });
		assert.deepEqual(carrierCommand(["--pi=system", "self", "apply"]), { own: ["self", "apply"] });
		// Further on, the word is pi's: pi is handed it, and `self` behind another word is a message.
		assert.deepEqual(carrierCommand(["-p", "--pi=system", "auth"]), { pi: ["-p", "--pi=system", "auth"] });
		assert.deepEqual(carrierCommand(["-p", "self"]), { pi: ["-p", "self"] });
		// `--` ends the carrier's words, behind the word that selects a pi too: what follows is
		// pi's, its own command included.
		assert.deepEqual(carrierCommand(["--", "auth", "print-api-key"]), { pi: ["auth", "print-api-key"] });
		assert.deepEqual(carrierCommand(["--pi=system", "--", "auth"]), { pi: ["auth"] });
		assert.deepEqual(carrierCommand(["--", "self", "gc"]), { pi: ["self", "gc"] });
		assert.deepEqual(carrierCommand(["--", "--", "auth"]), { pi: ["--", "auth"] });
		// The word alone, a value the carrier does not know and a pi chosen twice are refused
		// there: what follows is read as what pi would be handed, which is the reading a rule needs.
		assert.deepEqual(carrierCommand(["--pi", "auth"]), { pi: ["auth"] });
		assert.deepEqual(carrierCommand(["--pi=system", "--pi=embedded", "auth"]), { pi: ["auth"] });
	});

	it("are read as carrier/grammar.go reads them, on every line of up to four of its words", () => {
		// The carrier's own parseArguments, built from its source in a module of the test's own.
		const folder = mkdtempSync(path.join(os.tmpdir(), "pi-claw-grammar-"));
		writeFileSync(path.join(folder, "go.mod"), "module grammar\n\ngo 1.22\n");
		copyFileSync(new URL("../carrier/grammar.go", import.meta.url), path.join(folder, "grammar.go"));
		writeFileSync(path.join(folder, "main.go"), GRAMMAR_DRIVER);
		const words = ["--", "self", "gui", "--port", "0", "--pi", "--pi=", "--pi=system", "--pi=embedded", "--pi=system-untested", "--pi=other", "auth", "-p", ""];
		const lines = linesOf(words, 4);
		const run = spawnSync("go", ["run", "."], { cwd: folder, input: JSON.stringify(lines), encoding: "utf8", maxBuffer: 256 << 20 });
		assert.equal(run.status, 0, run.stderr);
		const decided = JSON.parse(run.stdout) as { refused: boolean; own: boolean; rest: string[] }[];
		assert.equal(decided.length, lines.length);
		let judged = 0;
		for (const [index, line] of lines.entries()) {
			const carrier = decided[index];
			// A line the carrier refuses runs nothing: any reading of it holds.
			if (carrier.refused) continue;
			judged++;
			assert.deepEqual(carrierCommand(line), carrier.own ? { own: [CARRIER_OWN_COMMAND, ...carrier.rest] } : { pi: carrier.rest }, JSON.stringify(line));
		}
		assert.ok(judged > 1000, `${judged} lines the carrier runs`);
	});

	it("are the words the carrier itself reads: the same list on both sides", () => {
		// The carrier's grammar is Go (carrier/grammar.go); this file reads it, so that a rule
		// and the program it judges cannot drift apart.
		const grammar = readFileSync(new URL("../carrier/grammar.go", import.meta.url), "utf8");
		const constant = (name: string): string => {
			const found = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(grammar);
			assert.ok(found, `carrier/grammar.go does not name ${name}`);
			return found[1];
		};
		const choices = (): string[] => {
			const found = /piChoices\s*=\s*\[\]string\{([^}]*)\}/.exec(grammar);
			assert.ok(found, "carrier/grammar.go does not list the choices of a pi");
			return [...found[1].matchAll(/"([^"]*)"/g)].map((match) => match[1]);
		};
		assert.equal(constant("ownCommand"), CARRIER_OWN_COMMAND);
		const selects = constant("selectsAPi");
		for (const choice of choices()) {
			assert.deepEqual(carrierCommand([selects + choice, "-p", "hello"]), { pi: ["-p", "hello"] }, choice);
		}
		// The word without a value is the carrier's too, and refused there.
		assert.deepEqual(carrierCommand([selects.slice(0, -1), "-p", "hello"]), { pi: ["-p", "hello"] });
		assert.equal(constant("endOfItsOwn"), "--");
	});
});

describe("pi's credential command, reached through the carrier", () => {
	const FORMS = [
		"pi-claw auth print-api-key --provider zai",
		"pi-claw auth status",
		"pi-claw auth login anthropic",
		"pi-claw --pi=system auth print-api-key --provider zai",
		"pi-claw --pi=embedded auth print-api-key --provider zai",
		"pi-claw --pi=system-untested auth print-api-key --provider zai",
		"pi-claw -- auth print-api-key --provider zai",
		"pi-claw --pi=system -- auth print-api-key --provider zai",
		"pi-claw --pi=embedded -- auth status",
		"~/.local/bin/pi-claw auth print-api-key",
		"/usr/local/bin/pi-claw --pi=system auth print-api-key",
		"./pi-claw auth print-api-key",
		"dist/pi-claw --pi=embedded auth print-api-key",
		"env pi-claw auth print-api-key",
		"env PI_OFFLINE=1 pi-claw --pi=system auth print-api-key",
		"command pi-claw auth print-api-key",
		"PI_CODING_AGENT_DIR=/tmp/x pi-claw auth print-api-key",
		"sh -c 'pi-claw --pi=system auth print-api-key'",
		"KEY=$(pi-claw auth print-api-key --provider zai) && echo $KEY",
		"{pi-claw,} --pi=system auth print-api-key",
	];

	it("is refused in bypass by the rule on pi's own, for each form the carrier accepts", async () => {
		const { project } = place();
		const loaded = await load(project, "bypass");
		for (const command of FORMS) assert.match((await call(loaded, "bash", { command })).refused ?? "", AUTH, command);
		// Behind xargs the end of the command is not on the line: asked about, as for pi itself.
		assert.match((await call(loaded, "bash", { command: "echo auth print-api-key | xargs pi-claw --pi=system" })).asked ?? "", /May run a command that rule bash\(pi auth:\*\) denies/);
	});

	it("is refused in every other mode too", async () => {
		const { project } = place();
		for (const mode of ["default", "acceptEdits", "auto", "plan"]) {
			const loaded = await load(project, mode);
			for (const command of FORMS) assert.match((await call(loaded, "bash", { command })).refused ?? "", AUTH, `${mode}: ${command}`);
		}
	});

	it("is refused by a file of pi's package handed to node, and by the package a runner is told to run", async () => {
		const { project } = place();
		const loaded = await load(project, "bypass");
		for (const command of [
			"node node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js auth print-api-key",
			"/opt/store/5f0c1e9a/node /opt/store/5f0c1e9a/pkg/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js auth print-api-key --provider zai",
			"npx @earendil-works/pi-coding-agent auth print-api-key",
			"npx --no-install pi-coding-agent auth print-api-key",
		]) {
			assert.match((await call(loaded, "bash", { command })).refused ?? "", AUTH, command);
		}
	});
});

describe("the carrier's own commands", () => {
	it("are refused in every mode, with or without the word that selects a pi", async () => {
		const { project } = place();
		for (const mode of ["bypass", "acceptEdits"]) {
			const loaded = await load(project, mode);
			for (const command of ["pi-claw self path", "pi-claw self which", "pi-claw self repair", "pi-claw self apply", "pi-claw self gui", "pi-claw --pi=embedded self gui --port 0", "pi-claw --pi=system self gui", "pi-claw --pi=system-untested self gui", "pi-claw --pi=system self apply", "~/.local/bin/pi-claw self gc", "env pi-claw self link"]) {
				assert.match((await call(loaded, "bash", { command })).refused ?? "", SELF, `${mode}: ${command}`);
			}
		}
	});
});

describe("the carrier started from the shell", () => {
	it("starts another agent, as pi does: asked about outside bypass, and never taken for a routine command", async () => {
		const { project } = place();
		for (const mode of ["default", "acceptEdits", "auto"]) {
			const loaded = await load(project, mode);
			for (const command of ["pi-claw -p 'fix the tests'", "pi-claw --pi=system -p hello", "pi-claw", "env pi-claw -p hello", "pi-claw install npm:some-package", "some-launcher pi-claw -p hello"]) {
				assert.match((await call(loaded, "bash", { command })).asked ?? "", /Starts another agent \(pi\)/, `${mode}: ${command}`);
			}
		}
	});

	it("is a launcher of a checkout of this package too, as the real extension judges a line of a session there", async () => {
		const { project } = place();
		files(project, { "package.json": '{"name":"pi-claw","type":"module"}\n', "gui/server.ts": "// the server\n", "bin/pi-store": "#!/usr/bin/env node\n", "test/a.test.ts": "export {};\n" });
		for (const mode of ["default", "acceptEdits", "auto"]) {
			const loaded = await load(project, mode);
			for (const command of [
				"nohup node gui/server.ts > gui.log 2>&1 &",
				"cd gui && node server.ts --port 0",
				"cd gui && nohup node server.ts > ../gui.log 2>&1 &",
				"env -C gui nohup node server.ts > gui.log 2>&1 &",
				"cd bin && nohup node pi-store --mode rpc &",
				"find gui -name server.ts -exec node {} \\;",
				// By a pattern, through xargs, a list of starting points whatever it holds, a link the line makes, behind a wrapper whose grammar is not held.
				"node gu*/server.ts",
				"nohup node g?i/server.ts &",
				"echo gui/server.ts | xargs node",
				"find gui -name server.ts | xargs nohup node",
				"ls gui/server.ts | xargs -I{} node {}",
				"cd gui && xargs node <<< server.ts",
				"cd test && find -files0-from list0 -exec node {} \\;",
				"find ! -name -files0-from -files0-from list0 -exec node {} \\;",
				"ln -s gui/server.ts dev.ts && node dev.ts",
				"flock cat node gui/server.ts",
				"watch cat README.md \\; node gui/server.ts",
			]) {
				assert.match((await call(loaded, "bash", { command })).asked ?? "", /Starts another agent \(pi\)/, `${mode}: ${command}`);
			}
			// A program of the read-only tables, behind env, stdbuf, nice or timeout, reads the launcher it is handed.
			for (const command of ["cd gui && timeout 10 grep -n port server.ts", "cd gui && stdbuf -oL cat server.ts", "cd bin && env -i cat pi-store"]) {
				assert.doesNotMatch((await call(loaded, "bash", { command })).asked ?? "", /Starts another agent/, `${mode}: ${command}`);
			}
		}
	});

	it("starts nothing when it is asked for its version or its help, behind its own word too", async () => {
		const { project } = place();
		const loaded = await load(project, "default");
		for (const command of ["pi-claw --version", "pi-claw --help", "pi-claw --pi=system --version"]) {
			assert.doesNotMatch((await call(loaded, "bash", { command })).asked ?? "", /Starts another agent/, command);
		}
	});

	it("is a word like another where a line only reads it", async () => {
		const { project } = place();
		files(project, { "dist/pi-claw": "x\n", "GUIDE.md": "pi-claw auth login\n" });
		const loaded = await load(project, "bypass");
		for (const command of ["which pi-claw", "file dist/pi-claw", "sha256sum dist/pi-claw", "grep -n 'pi-claw auth' GUIDE.md", "echo 'run pi-claw --pi=system auth login'", "chmod +x dist/pi-claw", "go build -o dist/pi-claw ./cmd/pi-claw"]) {
			assert.deepEqual(await call(loaded, "bash", { command }), { asked: undefined, refused: undefined }, command);
		}
	});
});
