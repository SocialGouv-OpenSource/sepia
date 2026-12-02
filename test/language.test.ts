/**
 * The language sepia speaks by the system's environment, as `extensions/shared/language.ts` reads
 * it: held to the table every reader is held to (`test/fixtures/language-table.json`), then to the
 * carrier's own `LanguageOf` (`carrier/instance/language.go`), built into a program of the test's
 * own and run on generated environments, each variable drawn from values that cover the table's
 * classes.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { languageOf } from "../extensions/shared/language.ts";

type Row = { choice?: string; env: Record<string, string>; expected: "en" | "fr" | "refused"; why: string; gettext?: string };
const TABLE = JSON.parse(readFileSync(new URL("./fixtures/language-table.json", import.meta.url), "utf8")) as { about: string; rows: Row[] };

/** What the reader answers, a refusal included. */
function answered(choice: string | undefined, env: Record<string, string | undefined>): string {
	try {
		return languageOf(choice, env);
	} catch (error) {
		assert.match(String(error), /is none of system, en, fr/);
		return "refused";
	}
}

describe("the language by the environment", () => {
	it("is the table's on every row", () => {
		assert.ok(TABLE.rows.length >= 40, `${TABLE.rows.length} rows`);
		for (const row of TABLE.rows) assert.equal(answered(row.choice, row.env), row.expected, `${JSON.stringify(row)}`);
	});

	it("is read from the variables a row names alone: a variable of the process is never read", () => {
		const saved = process.env.LANG;
		process.env.LANG = "fr_FR.UTF-8";
		try {
			assert.equal(languageOf(undefined, {}), "en");
		} finally {
			if (saved === undefined) delete process.env.LANG;
			else process.env.LANG = saved;
		}
	});
});

/** A program that reads cases as JSON on its input, calls the carrier's `LanguageOf` on each, and prints what it answered. */
const DRIVER = `package main

import (
	"encoding/json"
	"os"
	"sepia/carrier/instance"
)

type given struct {
	Choice string   \`json:"choice"\`
	Env    []string \`json:"env"\`
}

func main() {
	var cases []given
	if err := json.NewDecoder(os.Stdin).Decode(&cases); err != nil {
		panic(err)
	}
	out := make([]string, 0, len(cases))
	for _, one := range cases {
		language, err := instance.LanguageOf(one.Choice, one.Env)
		if err != nil {
			language = "refused"
		}
		out = append(out, language)
	}
	if err := json.NewEncoder(os.Stdout).Encode(out); err != nil {
		panic(err)
	}
}
`;

/** Each variable's values: unset, empty, the C locale in its spellings, French and English locales, a language sepia does not speak, malformed names; LANGUAGE's lists. */
const CHOICES = [undefined, "", "system", "en", "fr", "de"];
const LC_ALLS = [undefined, "", "C", "C.UTF-8", "fr_FR.UTF-8", "en_US.UTF-8", "de_DE"];
const LC_MESSAGESES = [undefined, "", "POSIX", "fr_CA.UTF-8", "en_GB", "FR_FR"];
const LANGS = [undefined, "", "C", "POSIX", "C.utf8", "fr", "fr_BE@euro", "frr_DE.UTF-8", "en_US.UTF-8", "de_DE.UTF-8", "fr-FR", " fr_FR"];
const LANGUAGES = [undefined, "", "fr", "de:fr", "de", "en:fr", ":", "fr_CA@euro:en", "FR", "frr:it"];

describe("the language of the carrier", () => {
	it("is the package's on every environment of a generated set", () => {
		const folder = mkdtempSync(path.join(os.tmpdir(), "sepia-language-"));
		const carrier = fileURLToPath(new URL("../carrier", import.meta.url));
		writeFileSync(path.join(folder, "go.mod"), `module languageparity\n\ngo 1.26\n\nrequire sepia/carrier v0.0.0\n\nreplace sepia/carrier => ${carrier}\n`);
		writeFileSync(path.join(folder, "main.go"), DRIVER);
		const cases: { choice: string | undefined; env: Record<string, string> }[] = [];
		for (const choice of CHOICES)
			for (const LC_ALL of LC_ALLS)
				for (const LC_MESSAGES of LC_MESSAGESES)
					for (const LANG of LANGS)
						for (const LANGUAGE of LANGUAGES) {
							const env: Record<string, string> = {};
							for (const [name, value] of Object.entries({ LC_ALL, LC_MESSAGES, LANG, LANGUAGE })) if (value !== undefined) env[name] = value;
							cases.push({ choice, env });
						}
		const input = cases.map(({ choice, env }) => ({ choice: choice ?? "", env: Object.entries(env).map(([name, value]) => `${name}=${value}`) }));
		const run = spawnSync("go", ["run", "."], { cwd: folder, input: JSON.stringify(input), encoding: "utf8", maxBuffer: 64 << 20, env: { ...process.env, GOPROXY: "off", GOFLAGS: "-mod=mod", CGO_ENABLED: "0" } });
		assert.equal(run.status, 0, run.stderr);
		const theirs = JSON.parse(run.stdout) as string[];
		assert.equal(theirs.length, cases.length);
		const seen = new Map<string, number>();
		for (const [index, { choice, env }] of cases.entries()) {
			const ours = answered(choice, env);
			assert.equal(ours, theirs[index], `${JSON.stringify(choice)} ${JSON.stringify(env)}`);
			seen.set(ours, (seen.get(ours) ?? 0) + 1);
		}
		// Every outcome is seen, each many times: English, French and a refused choice.
		for (const outcome of ["en", "fr", "refused"]) assert.ok((seen.get(outcome) ?? 0) > 1000, `${outcome}: ${seen.get(outcome)} of ${cases.length}`);
	});
});
