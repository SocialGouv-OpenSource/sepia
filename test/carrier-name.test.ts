/**
 * The carrier `sepia`, as a shell line names it: what it hands pi is pi's for every rule
 * and for the list of agents, whatever stands in front of it, and its own commands are the
 * user's. With the real extension loaded: the rules are the ones a session has.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { CARRIER_OWN_COMMAND, carrierCommand } from "../extensions/shared/carrier.ts";
import { call, files, load, place } from "./loaded-permissions.ts";

// These probes compare the engine’s owned English explanations; FR/replay is tested separately.
process.env.SEPIA_LANGUAGE = "en";

const AUTH = /Denied by rule bash\(pi auth:\*\)/;
const SELF = /Denied by rule bash\(sepia self:\*\)/;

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
		const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-grammar-"));
		const carrier = fileURLToPath(new URL("../carrier", import.meta.url));
		writeFileSync(path.join(folder, "go.mod"), `${readFileSync(path.join(carrier, "go.mod"), "utf8").replace(/^module sepia\/carrier$/m, "module grammar")}\nrequire sepia/carrier v0.0.0\nreplace sepia/carrier => ${JSON.stringify(carrier)}\n`);
		copyFileSync(new URL("../carrier/grammar.go", import.meta.url), path.join(folder, "grammar.go"));
		// Keep the real localized error constructors too: the grammar oracle must compile
		// against production helpers, without a substitute for any refusal it makes.
		const helpers = readFileSync(path.join(carrier, "store_words.go"), "utf8");
		const declarations = ["storeParams", "storeError"].map((name) => {
			const found = new RegExp(`^func ${name}\\([\\s\\S]*?\\n\\}\\n`, "m").exec(helpers);
			assert.ok(found, `carrier/store_words.go has no ${name} function`);
			return found[0];
		});
		writeFileSync(path.join(folder, "words.go"), `package main\n\nimport (\n\t"fmt"\n\t"sepia/carrier/instance"\n)\n\n${declarations.join("\n")}`);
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
		"sepia auth print-api-key --provider zai",
		"sepia auth status",
		"sepia auth login anthropic",
		"sepia --pi=system auth print-api-key --provider zai",
		"sepia --pi=embedded auth print-api-key --provider zai",
		"sepia --pi=system-untested auth print-api-key --provider zai",
		"sepia -- auth print-api-key --provider zai",
		"sepia --pi=system -- auth print-api-key --provider zai",
		"sepia --pi=embedded -- auth status",
		"~/.local/bin/sepia auth print-api-key",
		"/usr/local/bin/sepia --pi=system auth print-api-key",
		"./sepia auth print-api-key",
		"dist/sepia --pi=embedded auth print-api-key",
		"env sepia auth print-api-key",
		"env PI_OFFLINE=1 sepia --pi=system auth print-api-key",
		"command sepia auth print-api-key",
		"PI_CODING_AGENT_DIR=/tmp/x sepia auth print-api-key",
		"sh -c 'sepia --pi=system auth print-api-key'",
		"KEY=$(sepia auth print-api-key --provider zai) && echo $KEY",
		"{sepia,} --pi=system auth print-api-key",
	];

	it("is refused in bypass by the rule on pi's own, for each form the carrier accepts", async () => {
		const { project } = place();
		const loaded = await load(project, "bypass");
		for (const command of FORMS) assert.match((await call(loaded, "bash", { command })).refused ?? "", AUTH, command);
		// Behind xargs the end of the command is not on the line: asked about, as for pi itself.
		assert.match((await call(loaded, "bash", { command: "echo auth print-api-key | xargs sepia --pi=system" })).asked ?? "", /May run a command that rule bash\(pi auth:\*\) denies/);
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
			for (const command of ["sepia self path", "sepia self which", "sepia self repair", "sepia self apply", "sepia self gui", "sepia self launch", "sepia self quit", "sepia --pi=embedded self gui --port 0", "sepia --pi=system self gui", "sepia --pi=system-untested self gui", "sepia --pi=system self apply", "~/.local/bin/sepia self gc", "env sepia self link"]) {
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
			for (const command of ["sepia -p 'fix the tests'", "sepia --pi=system -p hello", "sepia", "env sepia -p hello", "sepia install npm:some-package", "some-launcher sepia -p hello"]) {
				assert.match((await call(loaded, "bash", { command })).asked ?? "", /Starts another agent \(pi\)/, `${mode}: ${command}`);
			}
		}
	});

	it("is a launcher of a checkout of this package too, as the real extension judges a line of a session there", async () => {
		const { project } = place();
		files(project, { "package.json": '{"name":"sepia","type":"module"}\n', "gui/server.ts": "// the server\n", "bin/pi-store": "#!/usr/bin/env node\n", "test/a.test.ts": "export {};\n" });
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
		for (const command of ["sepia --version", "sepia --help", "sepia --pi=system --version"]) {
			assert.doesNotMatch((await call(loaded, "bash", { command })).asked ?? "", /Starts another agent/, command);
		}
	});

	it("is a word like another where a line only reads it", async () => {
		const { project } = place();
		files(project, { "dist/sepia": "x\n", "GUIDE.md": "sepia auth login\n" });
		const loaded = await load(project, "bypass");
		for (const command of ["which sepia", "file dist/sepia", "sha256sum dist/sepia", "grep -n 'sepia auth' GUIDE.md", "echo 'run sepia --pi=system auth login'", "chmod +x dist/sepia", "go build -o dist/sepia ./cmd/sepia"]) {
			assert.deepEqual(await call(loaded, "bash", { command }), { asked: undefined, refused: undefined }, command);
		}
	});
});
