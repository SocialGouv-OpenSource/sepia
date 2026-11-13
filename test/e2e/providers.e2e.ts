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
function wizard(answers: { id: string; url: string; keySource: string; variable?: string; keep: (ids: string[]) => string[] }): DialogAnswer {
	return (request) => {
		const title = request.title;
		if (title.startsWith("Identifiant du provider")) return answers.id;
		if (title.startsWith("Nom affiché")) return "Local test endpoint";
		if (title.startsWith("URL de base")) return answers.url;
		if (title.startsWith("Protocole")) return request.options?.find((option) => option.startsWith("openai-completions"));
		if (title.startsWith("D'où vient la clé")) return request.options?.find((option) => option.startsWith(answers.keySource));
		if (title.startsWith("Nom de la variable")) return answers.variable;
		if (title.startsWith("Modèles à exposer")) return answers.keep(["small-model", "big-model", "embedding-model"]).join("\n");
		if (title.startsWith("Fenêtre de contexte")) return "64000";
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
			assert.ok(session.transcript.notifications.some((message) => message.includes("« embedding-model » introuvable chez local")));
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
			assert.ok(session.transcript.notifications.some((message) => message.includes("« missing » n'est pas défini")));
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
		} finally {
			await session.close();
		}
	});
});
