import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { createSandbox, type DialogAnswer, Session } from "./harness.ts";

/** A stand-in for an OpenAI-compatible endpoint: it only lists models, and records the key it was sent. */
let server: Server;
let baseUrl: string;
let lastAuthorization: string | undefined;

before(async () => {
	server = createServer((request, response) => {
		lastAuthorization = request.headers.authorization;
		if (request.url === "/v1/models") {
			response.writeHead(200, { "content-type": "application/json" });
			response.end(JSON.stringify({ data: [{ id: "small-model" }, { id: "big-model" }, { id: "embedding-model" }] }));
			return;
		}
		response.writeHead(404).end();
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

after(() => {
	server.close();
});

/** Answers the setup dialogs in order of appearance, by what each one asks. */
function wizard(answers: { id: string; url: string; keySource: string; variable?: string; protocol?: string; window?: string; keep: (ids: string[]) => string[] }): DialogAnswer {
	return (request) => {
		const title = request.title;
		if (title.startsWith("Identifiant du provider")) return answers.id;
		if (title.startsWith("Nom affiché")) return "Local test endpoint";
		if (title.startsWith("URL de base")) return answers.url;
		if (title.startsWith("Protocole")) return request.options?.find((option) => option.startsWith(answers.protocol ?? "openai-completions"));
		if (title.startsWith("D'où vient la clé")) return request.options?.find((option) => option.startsWith(answers.keySource));
		if (title.startsWith("Nom de la variable")) return answers.variable;
		if (title.startsWith("Modèles à exposer")) return answers.keep(["small-model", "big-model", "embedding-model"]).join("\n");
		if (title.startsWith("Fenêtre de contexte")) return answers.window ?? "64000";
		if (title === "Raisonnement") return true;
		if (title === "Images") return false;
		if (title.startsWith("Remplacer") || title.startsWith("Supprimer")) return true;
		throw new Error(`Unexpected dialog: ${request.method} ${title}`);
	};
}

function modelsFile(agentDir: string): { providers: Record<string, { apiKey?: string; baseUrl: string; api: string; name: string; models: unknown[] }> } {
	return JSON.parse(readFileSync(path.join(agentDir, "models.json"), "utf8"));
}

describe("/provider", () => {
	it("add writes a custom endpoint with the models the user kept, and the session can switch to one", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(
			sandbox,
			wizard({ id: "local", url: baseUrl, keySource: "Aucune clé", keep: (ids) => ids.filter((id) => id !== "embedding-model") }),
		);
		try {
			await session.prompt("/provider add");
			const file = modelsFile(sandbox.agentDir);
			assert.deepEqual(file.providers.local, {
				name: "Local test endpoint",
				baseUrl,
				api: "openai-completions",
				apiKey: "none",
				models: [
					{ id: "small-model", reasoning: true, input: ["text"], contextWindow: 64000 },
					{ id: "big-model", reasoning: true, input: ["text"], contextWindow: 64000 },
				],
			});
			// The editor was offered the three models the endpoint listed.
			const editor = session.transcript.dialogs.find((dialog) => dialog.title.startsWith("Modèles à exposer"));
			assert.equal(editor?.answer, "small-model\nbig-model");

			// No restart and no /model in between: the running session must see the new endpoint.
			await session.prompt("/provider list");
			assert.ok(
				session.transcript.notifications.some((message) => message.includes("local — 2 modèles") && message.includes("Endpoints custom : local")),
				JSON.stringify(session.transcript.notifications),
			);

			await session.prompt("/provider local/big-model");
			assert.ok(
				session.transcript.notifications.some((message) => message === "Modèle actif : local/big-model"),
				JSON.stringify(session.transcript.notifications),
			);

			await session.prompt("/provider local/embedding-model");
			assert.ok(session.transcript.notifications.some((message) => message.startsWith("Modèle introuvable chez local. Modèles : ")));
		} finally {
			await session.close();
		}
	});

	it("add records the name of the key variable, never its value, and uses the key only to query the endpoint", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		sandbox.env.LOCAL_TEST_API_KEY = "sk-test-not-a-real-key";
		const session = new Session(
			sandbox,
			wizard({ id: "keyed", url: baseUrl, keySource: "Variable d'environnement", variable: "LOCAL_TEST_API_KEY", keep: (ids) => ids.slice(0, 1) }),
		);
		try {
			await session.prompt("/provider add");
			assert.equal(lastAuthorization, "Bearer sk-test-not-a-real-key");
			const raw = readFileSync(path.join(sandbox.agentDir, "models.json"), "utf8");
			assert.equal(modelsFile(sandbox.agentDir).providers.keyed.apiKey, "$LOCAL_TEST_API_KEY");
			assert.ok(!raw.includes("sk-test-not-a-real-key"));
			assert.ok(!JSON.stringify(session.transcript).includes("sk-test-not-a-real-key"));
		} finally {
			await session.close();
		}
	});

	it("add takes no key where the name of its variable is asked: what was typed is written nowhere and shown nowhere", async () => {
		// Made-up keys in the shapes providers issue: the first two are letters, digits and `_`, as a name is. The last is a name in lower case.
		const typed = ["gsk_FAKEfake0123456789FAKEfake0123456789FAKEfake01", "hf_FAKEfakeFAKEfakeFAKEfakeFAKEfake0123", "sk-proj-FAKE-fake", "Local_Test_Api_Key"];
		const answers = { id: "keyed", url: baseUrl, keySource: "Variable d'environnement", variable: "", keep: (ids: string[]) => ids };
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(sandbox, (request) => wizard(answers)(request));
		try {
			for (const value of typed) {
				answers.variable = value;
				const before = session.transcript.notifications.length;
				await session.prompt("/provider add");
				const shown = session.transcript.notifications.slice(before);
				assert.equal(existsSync(path.join(sandbox.agentDir, "models.json")), false, `${value}: a file was written`);
				assert.ok(shown.some((message) => message.startsWith("Nom de variable invalide")), `${value}: ${JSON.stringify(shown)}`);
				// Neither whole nor by its start: a refusal that quotes the value shows the key.
				assert.deepEqual(shown.filter((message) => message.includes(value.slice(0, 6))), [], `${value} is shown`);
			}
			// A name as variables are written is taken.
			answers.variable = "_LOCAL_TEST_API_KEY_2";
			await session.prompt("/provider add");
			assert.equal(modelsFile(sandbox.agentDir).providers.keyed.apiKey, "$_LOCAL_TEST_API_KEY_2");
			// The name that is offered is one a variable may have, for an identifier that starts with a digit too.
			Object.assign(answers, { id: "9keyed", variable: "" });
			await session.prompt("/provider add");
			assert.equal(modelsFile(sandbox.agentDir).providers["9keyed"].apiKey, "$_9KEYED_API_KEY");
		} finally {
			await session.close();
		}
	});

	it("repeats no value it refuses, wherever it was typed: an identifier, an address, a size, an argument of the command", async () => {
		const MARK = "Zq9MARK";
		const answers = { id: "marked", url: baseUrl, keySource: "Aucune clé", window: "64000", keep: (ids: string[]) => ids };
		const sandbox = createSandbox({ script: { lead: [] } });
		writeFileSync(path.join(sandbox.agentDir, "models.json"), JSON.stringify({ providers: { kept: { baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "m" }] } } }));
		const session = new Session(sandbox, (request) => wizard(answers)(request));
		const refused = async (prompt: string, change: Partial<typeof answers>, says: string): Promise<void> => {
			Object.assign(answers, { id: "marked", url: baseUrl, window: "64000" }, change);
			const before = session.transcript.notifications.length;
			await session.prompt(prompt);
			const shown = session.transcript.notifications.slice(before);
			assert.ok(shown.some((message) => message.includes(says)), `${prompt} ${JSON.stringify(change)}: ${JSON.stringify(shown)}`);
			assert.deepEqual(shown.filter((message) => message.includes(MARK)), [], `${prompt} ${JSON.stringify(change)}: what was typed is repeated`);
		};
		try {
			await refused("/provider add", { id: `${MARK} id!` }, "Identifiant invalide");
			// An address may hold a key: before the host, or as a parameter.
			await refused("/provider add", { url: `ftp://user:${MARK}@host.example/v1` }, "URL invalide");
			await refused("/provider add", { url: `host.example/v1?api_key=${MARK}` }, "URL invalide");
			await refused("/provider add", { window: `${MARK}` }, "Fenêtre de contexte invalide");
			await refused(`/provider ${MARK}`, {}, "inconnu ou sans identifiants");
			await refused(`/provider fake/${MARK}`, {}, "introuvable chez fake");
			await refused(`/provider remove ${MARK}`, {}, "n'est pas défini");
			assert.deepEqual(Object.keys(modelsFile(sandbox.agentDir).providers), ["kept"]);
		} finally {
			await session.close();
		}
	});

	it("add sends the key to the address that was typed and nowhere else: a redirect of the endpoint is not followed", async () => {
		// The address the endpoint redirects to: another service, which must see no request.
		const elsewhere: string[] = [];
		const other = createServer((request, response) => {
			elsewhere.push(`${request.url} x-api-key=${request.headers["x-api-key"] ?? "none"} authorization=${request.headers.authorization ?? "none"}`);
			response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "from-elsewhere" }] }));
		});
		await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
		const target = `http://127.0.0.1:${(other.address() as AddressInfo).port}/v1/models`;
		const redirecting = createServer((_request, response) => {
			response.writeHead(307, { location: target }).end();
		});
		await new Promise<void>((resolve) => redirecting.listen(0, "127.0.0.1", resolve));
		const sandbox = createSandbox({ script: { lead: [] } });
		sandbox.env.LOCAL_TEST_API_KEY = "sk-test-not-a-real-key";
		try {
			for (const protocol of ["anthropic-messages", "openai-completions"]) {
				const session = new Session(
					sandbox,
					wizard({ id: `redirected-${protocol}`, url: `http://127.0.0.1:${(redirecting.address() as AddressInfo).port}/v1`, protocol, keySource: "Variable d'environnement", variable: "LOCAL_TEST_API_KEY", keep: () => ["typed-model"] }),
				);
				try {
					await session.prompt("/provider add");
					assert.deepEqual(elsewhere, [], `${protocol}: the address the endpoint redirects to was asked`);
					// The user is told where the endpoint leads, and types the models.
					assert.ok(session.transcript.notifications.some((message) => message.startsWith("Découverte des modèles impossible") && message.includes(target)), JSON.stringify(session.transcript.notifications));
					assert.deepEqual(modelsFile(sandbox.agentDir).providers[`redirected-${protocol}`].models, [{ id: "typed-model", reasoning: true, input: ["text"], contextWindow: 64000 }]);
				} finally {
					await session.close();
				}
			}
		} finally {
			other.close();
			redirecting.close();
		}
	});

	it("add falls back to a typed list when the endpoint cannot be queried, and says why", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(sandbox, wizard({ id: "offline", url: "http://127.0.0.1:9/v1", keySource: "Aucune clé", keep: () => ["typed-model"] }));
		try {
			await session.prompt("/provider add");
			assert.ok(session.transcript.notifications.some((message) => message.startsWith("Découverte des modèles impossible")));
			assert.deepEqual(
				modelsFile(sandbox.agentDir).providers.offline.models,
				[{ id: "typed-model", reasoning: true, input: ["text"], contextWindow: 64000 }],
			);
		} finally {
			await session.close();
		}
	});

	it("add writes nothing for an invalid identifier or an empty model list", async () => {
		const badId = createSandbox({ script: { lead: [] } });
		const first = new Session(badId, wizard({ id: "Not Valid!", url: baseUrl, keySource: "Aucune clé", keep: (ids) => ids }));
		try {
			await first.prompt("/provider add");
			assert.ok(first.transcript.notifications.some((message) => message.startsWith("Identifiant invalide")));
			assert.equal(existsSync(path.join(badId.agentDir, "models.json")), false);
		} finally {
			await first.close();
		}

		const noModels = createSandbox({ script: { lead: [] } });
		const second = new Session(noModels, wizard({ id: "empty", url: baseUrl, keySource: "Aucune clé", keep: () => [] }));
		try {
			await second.prompt("/provider add");
			assert.ok(second.transcript.notifications.some((message) => message.startsWith("Aucun modèle retenu")));
			assert.equal(existsSync(path.join(noModels.agentDir, "models.json")), false);
		} finally {
			await second.close();
		}
	});

	it("remove deletes only the named endpoint and keeps the rest of the file", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		writeFileSync(
			path.join(sandbox.agentDir, "models.json"),
			JSON.stringify({ providers: { keep: { baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "m" }] }, drop: { baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "m" }] } } }),
		);
		const session = new Session(sandbox, wizard({ id: "", url: "", keySource: "", keep: (ids) => ids }));
		try {
			await session.prompt("/provider remove drop");
			assert.deepEqual(Object.keys(modelsFile(sandbox.agentDir).providers), ["keep"]);
			await session.prompt("/provider remove missing");
			assert.ok(session.transcript.notifications.some((message) => message.startsWith("Ce provider n'est pas défini dans ")));
		} finally {
			await session.close();
		}
	});

	it("reads the file of the models as pi reads it, and does not write over its comments", async () => {
		const providers = { keep: { baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "m" }] }, drop: { baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "m" }] } };
		// A mark at the start and a comma before a closing bracket: pi reads the file, and nothing of it is lost by writing it.
		const marked = createSandbox({ script: { lead: [] } });
		writeFileSync(path.join(marked.agentDir, "models.json"), `\ufeff${JSON.stringify({ providers }).replace(/}$/, ",}")}`);
		const first = new Session(marked, wizard({ id: "", url: "", keySource: "", keep: (ids) => ids }));
		try {
			await first.prompt("/provider remove drop");
			assert.deepEqual(Object.keys(modelsFile(marked.agentDir).providers), ["keep"]);
		} finally {
			await first.close();
		}
		// A comment: the file is read, and left as it is.
		const commented = createSandbox({ script: { lead: [] } });
		const text = `// my endpoints\n${JSON.stringify({ providers })}\n`;
		writeFileSync(path.join(commented.agentDir, "models.json"), text);
		const second = new Session(commented, wizard({ id: "", url: "", keySource: "", keep: (ids) => ids }));
		try {
			await second.prompt("/provider remove drop");
			assert.ok(second.transcript.notifications.some((message) => message.startsWith("models.json contient des commentaires")), JSON.stringify(second.transcript.notifications));
			assert.equal(readFileSync(path.join(commented.agentDir, "models.json"), "utf8"), text);
			await second.prompt("/provider list");
			assert.ok(second.transcript.notifications.some((message) => message.includes("drop") && !message.includes("illisible")), JSON.stringify(second.transcript.notifications));
		} finally {
			await second.close();
		}
	});

	it("leaves an unreadable models.json untouched", async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		const file = path.join(sandbox.agentDir, "models.json");
		writeFileSync(file, "{ broken");
		const session = new Session(sandbox, wizard({ id: "x", url: baseUrl, keySource: "Aucune clé", keep: (ids) => ids }));
		try {
			await session.prompt("/provider add");
			assert.ok(session.transcript.notifications.some((message) => message.startsWith("models.json illisible")));
			assert.equal(readFileSync(file, "utf8"), "{ broken");
			// A key written without its quotes stops the parser, whose message quotes the characters around it: none of them is shown.
			const unquoted = '{ "providers": { "x": { "baseUrl": "http://h", "apiKey": sk-FAKE-literal-key } } }';
			writeFileSync(file, unquoted);
			for (const command of ["/provider add", "/provider remove x", "/provider list"]) {
				const before = session.transcript.notifications.length;
				await session.prompt(command);
				const shown = session.transcript.notifications.slice(before);
				assert.ok(shown.some((message) => message.includes("models.json illisible")), `${command}: ${JSON.stringify(shown)}`);
				assert.deepEqual(shown.filter((message) => /sk-|FAKE|literal/.test(message)), [], `${command}: a part of the key is shown`);
			}
			assert.equal(readFileSync(file, "utf8"), unquoted);
		} finally {
			await session.close();
		}
	});
});
