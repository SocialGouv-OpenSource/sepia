/**
 * The carrier `pi-claw`, as a shell line names it: what it hands pi is pi's for every rule
 * and for the list of agents, whatever stands in front of it, and its own commands are the
 * user's. With the real extension loaded: the rules are the ones a session has.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CARRIER_OWN_COMMAND, carrierCommand } from "../extensions/shared/carrier.ts";
import { call, files, load, place } from "./loaded-permissions.ts";

const AUTH = /Denied by rule bash\(pi auth:\*\)/;
const SELF = /Denied by rule bash\(pi-claw self:\*\)/;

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
		assert.deepEqual(carrierCommand(["--pi=system", "--pi=embedded", "auth"]), { pi: ["--pi=embedded", "auth"] });
		assert.deepEqual(carrierCommand(["-p", "self"]), { pi: ["-p", "self"] });
		// The word alone selects nothing, and the carrier refuses it: what follows is read as
		// what pi would be handed, which is the reading a rule needs.
		assert.deepEqual(carrierCommand(["--pi", "auth"]), { pi: ["auth"] });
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
			for (const command of ["pi-claw self path", "pi-claw self which", "pi-claw self repair", "pi-claw self apply", "pi-claw self gui", "pi-claw --pi=system self apply", "~/.local/bin/pi-claw self gc", "env pi-claw self link"]) {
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
