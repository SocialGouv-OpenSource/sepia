import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { parsedAsPi } from "../../extensions/permissions/json-file.ts";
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
	// As pi reads it: a mark at its start and a comma before a closing bracket are kept by the writer.
	return parsedAsPi(readFileSync(path.join(agentDir, "models.json"), "utf8"), true) as ReturnType<typeof modelsFile>;
}

describe("/provider", () => {
	for (const language of ["en", "fr"]) it(`uses ${language} for provider refusals without repeating the refused input`, async () => {
		const sandbox = createSandbox({ script: { lead: [] } });
		sandbox.env.SEPIA_LANGUAGE = language;
		const session = new Session(sandbox, () => undefined);
		try {
			await session.prompt("/provider unrecognized-provider/private-value");
			const notices = session.transcript.notifications.join("\n");
			assert.match(notices, language === "en" ? /Unknown provider or no credentials/ : /Provider inconnu ou sans identifiants/);
			assert.doesNotMatch(notices, /private-value|unrecognized-provider/);
		} finally { await session.close(); }
	});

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

	it("add takes no address that carries a key: with user information, a query or a fragment it is refused, repeated nowhere, written nowhere and asked nothing", async () => {
		const MARK = "sk-FAKE-IN-ADDRESS-0123456789";
		const asked: string[] = [];
		const endpoint = createServer((request, response) => {
			asked.push(request.url ?? "");
			response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "small-model" }] }));
		});
		await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
		const host = `127.0.0.1:${(endpoint.address() as AddressInfo).port}`;
		// Where an address holds a key: before the host, as a parameter (the style of some APIs), behind a `#`.
		const addresses = [`http://apikey:${MARK}@${host}/v1`, `http://${MARK}@${host}/v1`, `http://${host}/v1?key=${MARK}`, `http://${host}/v1/?api-key=${MARK}&x=1`, `http://${host}/v1#${MARK}`, `http://${host}/v1?`];
		const answers = { id: "keyed", url: "", keySource: "Aucune clé", keep: (ids: string[]) => ids };
		const sandbox = createSandbox({ script: { lead: [] } });
		const session = new Session(sandbox, (request) => wizard(answers)(request));
		try {
			for (const url of addresses) {
				answers.url = url;
				const before = session.transcript.notifications.length;
				await session.prompt("/provider add");
				const shown = session.transcript.notifications.slice(before);
				assert.ok(shown.some((message) => message.startsWith("URL invalide")), `${url}: ${JSON.stringify(shown)}`);
				assert.equal(existsSync(path.join(sandbox.agentDir, "models.json")), false, `${url}: a file was written`);
				assert.deepEqual(asked, [], `${url}: the endpoint was asked`);
			}
			// Neither whole nor by its start, in what is notified and in what the dialogs ask.
			const screen = JSON.stringify([session.transcript.notifications, session.transcript.dialogs.map((dialog) => dialog.title)]);
			assert.ok(!screen.includes(MARK.slice(0, 7)), screen);
			// The same address without what it carried is taken, and is the one written.
			answers.url = `http://${host}/v1`;
			await session.prompt("/provider add");
			assert.equal(modelsFile(sandbox.agentDir).providers.keyed.baseUrl, `http://${host}/v1`);
			assert.deepEqual(asked, ["/v1/models"]);
		} finally {
			await session.close();
			endpoint.close();
		}
	});

	it("add says what failed of the discovery without what the failure quotes: the endpoint by its address alone, nothing of a reply that is no JSON, nothing of a key no header carries", async () => {
		const ECHOED = "sk-FAKE-ECHOED-0123456789";
		const BROKEN = "sk-FAKE-BROKEN-0123456789";
		const SIGNED = "sk-FAKE-SIGNED-0123456789";
		const endpoint = createServer((request, response) => {
			// A gateway that answers an unknown key with a page of text that starts with it.
			if (request.url === "/echo/models") response.writeHead(200, { "content-type": "application/json" }).end(`${(request.headers.authorization ?? "").slice(7)} is not a valid key`);
			// One that sends on to an address it signs.
			else if (request.url === "/moved/models") response.writeHead(307, { location: `http://127.0.0.1:9/elsewhere/models?signature=${SIGNED}#${SIGNED}` }).end();
			else response.writeHead(404).end();
		});
		await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
		const origin = `http://127.0.0.1:${(endpoint.address() as AddressInfo).port}`;
		const answers = { id: "", url: "", keySource: "", variable: "", keep: () => ["typed-model"] };
		const sandbox = createSandbox({ script: { lead: [] } });
		sandbox.env.ECHOED_API_KEY = ECHOED;
		// A key copied with the end of its line: no header carries a line break.
		sandbox.env.BROKEN_API_KEY = `${BROKEN}\nx`;
		const session = new Session(sandbox, (request) => wizard(answers)(request));
		const failed = async (id: string, url: string, variable: string | undefined): Promise<string> => {
			Object.assign(answers, { id, url, keySource: variable === undefined ? "Aucune clé" : "Variable d'environnement", variable: variable ?? "" });
			const before = session.transcript.notifications.length;
			await session.prompt("/provider add");
			const shown = session.transcript.notifications.slice(before);
			const message = shown.find((text) => text.startsWith("Découverte des modèles impossible"));
			assert.ok(message !== undefined, `${id}: ${JSON.stringify(shown)}`);
			// The models are typed, and the endpoint is written as it was given.
			assert.deepEqual(modelsFile(sandbox.agentDir).providers[id].models, [{ id: "typed-model", reasoning: true, input: ["text"], contextWindow: 64000 }]);
			return message;
		};
		try {
			const echoed = await failed("echo", `${origin}/echo`, "ECHOED_API_KEY");
			assert.ok(echoed.includes(`${origin}/echo/models`), echoed);
			const moved = await failed("moved", `${origin}/moved`, undefined);
			assert.ok(moved.includes(`${origin}/moved/models redirige vers http://127.0.0.1:9/elsewhere/models,`), moved);
			const missing = await failed("missing", `${origin}/missing`, undefined);
			assert.ok(missing.includes(`${origin}/missing/models a répondu HTTP 404`), missing);
			const broken = await failed("broken", `${origin}/v1`, "BROKEN_API_KEY");
			assert.ok(broken.includes("BROKEN_API_KEY"), broken);
			// No part of a key, of a reply or of what an address carries beside its path: in what is notified, in what the dialogs ask, in the file.
			const screen = JSON.stringify([session.transcript.notifications, session.transcript.dialogs.map((dialog) => dialog.title), readFileSync(path.join(sandbox.agentDir, "models.json"), "utf8")]);
			for (const secret of [ECHOED, BROKEN, SIGNED]) assert.ok(!screen.includes(secret.slice(0, 7)), `a part of ${secret} is shown: ${screen}`);
			assert.ok(!screen.includes("signature") && !screen.includes("is not a valid"), screen);
		} finally {
			await session.close();
			endpoint.close();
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
			// Only the provider removed changes: the mark and the comma before the closing bracket stay.
			assert.equal(readFileSync(path.join(marked.agentDir, "models.json"), "utf8"), `\ufeff${JSON.stringify({ providers: { keep: providers.keep } }).replace(/}$/, ",}")}`);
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
