/**
 * /provider: switch provider and model in the running session, and manage custom endpoints.
 *
 *   /provider                 pick a provider, then one of its models
 *   /provider <id>            pick a model of that provider
 *   /provider <id>/<model>    switch straight to that model
 *   /provider add             guided setup of a custom endpoint with its model list
 *   /provider remove [id]     remove a custom endpoint
 *   /provider list            providers that have credentials, and custom endpoints
 *
 * Custom endpoints are written to <agent-dir>/models.json, the file pi itself reads. The
 * setup never handles a key: it records the name of an environment variable, or leaves the
 * key to /login.
 *
 * A key may still be typed where something else is asked, and models.json may hold one. So
 * nothing that is refused is repeated: a message says what is expected, never what was
 * typed, and what a parser quotes of a file is left out of it. An address that carries
 * anything beside a host and a path is refused, and what is said of an endpoint that fails
 * is written here: the message of the failure itself quotes the address, the key or the reply.
 */

import { writeFileSync } from "node:fs";
import * as path from "node:path";
import { type ExtensionAPI, type ExtensionCommandContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { ask, type Dialogs, notify } from "./shared/dialogs.ts";
import { holdsJsonComments, parsedAsPi } from "./permissions/json-file.ts";
import { readRegularFile } from "./shared/regular-file.ts";
import { holdSessionsToTheVerifiedStore } from "./shared/verified-store.ts";

const SCHEMA = "https://pi.dev/schemas/models.schema.json";
const DISCOVERY_TIMEOUT_MS = 15_000;
/** The largest models.json read. */
const LARGEST_MODELS_FILE = 4 << 20;

/** The protocols an endpoint may speak, in the order they are offered. */
const APIS = ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"] as const;
/** Where an endpoint's key comes from, in the order offered. */
const KEY_SOURCES = ["env", "login", "none"] as const;

/**
 * The labels of the choices of /provider add: what the user reads, never what a choice is known
 * by. Each choice is read back by its place in its list.
 */
export const PROVIDER_LABELS = {
	apis: {
		"openai-completions": "openai-completions — Chat Completions (OpenAI, LiteLLM, vLLM, Ollama, LM Studio…)",
		"openai-responses": "openai-responses — API Responses d'OpenAI",
		"anthropic-messages": "anthropic-messages — API Messages d'Anthropic",
		"google-generative-ai": "google-generative-ai — API Gemini",
	} as Record<(typeof APIS)[number], string>,
	keys: { env: "Variable d'environnement (recommandé)", login: "Clé saisie plus tard avec /login", none: "Aucune clé (serveur local)" } as Record<(typeof KEY_SOURCES)[number], string>,
};

interface ModelsFile {
	$schema?: string;
	providers?: Record<string, Record<string, unknown>>;
	[key: string]: unknown;
}

/**
 * The name of an environment variable as they are written: capitals, digits and `_`. A key
 * typed in the place of the name is refused as soon as it holds a small letter or a dash.
 */
const VARIABLE_NAME = /^[A-Z_][A-Z0-9_]*$/;

function modelsFilePath(): string {
	return path.join(getAgentDir(), "models.json");
}

/**
 * The message of an error without the text it quotes. A JSON parser quotes the characters
 * around the place it stops at (`Unexpected token 's', ..."apiKey": sk-…"... is not valid
 * JSON`), and in models.json those may be a key.
 */
function withoutQuotedText(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	const quote = message.search(/, (?:\.\.\.)?"/);
	return quote === -1 ? message : `${message.slice(0, quote)} (not valid JSON)`;
}

/**
 * The file of the models as pi reads it: a mark at its start, `//` comments and a comma before
 * a closing bracket are no error. `comments` says that writing the value back would lose some.
 */
function readModelsFile(file: string): { content: ModelsFile; comments: boolean } {
	const read = readRegularFile(file, LARGEST_MODELS_FILE);
	if ("missing" in read) return { content: {}, comments: false };
	if (!("text" in read)) throw new Error(`${file}: ${read.detail}`);
	const parsed: unknown = parsedAsPi(read.text, true);
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error(`${file}: expected a JSON object`);
	return { content: parsed as ModelsFile, comments: holdsJsonComments(read.text) };
}

/** Said instead of writing a file whose comments the writing would lose. */
const KEEPS_ITS_COMMENTS = "models.json contient des commentaires, que sa réécriture effacerait : rien n'a été modifié. Retire-les, ou modifie le fichier à la main.";

function writeModelsFile(file: string, content: ModelsFile): void {
	writeFileSync(file, `${JSON.stringify({ $schema: SCHEMA, ...content }, null, 2)}\n`, "utf8");
}

/**
 * Whether a base address is one to keep: a whole http or https address with nothing but a
 * host and a path. User information, a query or a fragment is where an address carries a
 * key, and the address is written to models.json and named when the endpoint fails.
 */
function isPlainEndpoint(address: string): boolean {
	if (!URL.canParse(address)) return false;
	const url = new URL(address);
	if (url.protocol !== "http:" && url.protocol !== "https:") return false;
	return url.username === "" && url.password === "" && !address.includes("?") && !address.includes("#");
}

/** An address as a message names it: where it leads and its path, without what it may carry beside them. */
function placeOf(address: string): string {
	const url = new URL(address);
	return `${url.origin}${url.pathname}`;
}

/**
 * What kind of failure an error is: the code of its cause, or its name. Its message is not
 * said: fetch quotes there the address it was given and the value of a header it refuses, a
 * parser the text it stopped at.
 */
function kindOf(error: unknown): string {
	const code = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code;
	if (typeof code === "string" && /^[A-Z][A-Z0-9_]*$/.test(code)) return code;
	return error instanceof Error ? error.name : "erreur";
}

/** What went wrong with asking an endpoint for its models, in words written here: they name an address by its place alone, and quote nothing of the key or of the reply. */
interface Failure {
	failure: string;
}

/**
 * Ask the endpoint which models it serves. The key, when one is set, only goes into the
 * request, and the request only to the address that was typed: a redirect is not followed,
 * since fetch would send the `x-api-key` header on to wherever it leads. Every way this
 * fails is given back as a `Failure`.
 */
async function discoverModels(baseUrl: string, api: string, keyVariable: string | undefined): Promise<string[] | Failure> {
	const base = baseUrl.replace(/\/+$/, "");
	const key = keyVariable ? process.env[keyVariable] : undefined;
	const headers: Record<string, string> = { accept: "application/json" };
	let url = `${base}/models`;
	if (api === "anthropic-messages") {
		url = `${base}/v1/models`;
		headers["anthropic-version"] = "2023-06-01";
		if (key) headers["x-api-key"] = key;
	} else if (key) {
		headers.authorization = `Bearer ${key}`;
	}
	// The address asked names the endpoint in what follows: the base that was taken holds a host and a path and nothing else.
	const endpoint = url;
	try {
		new Headers(headers);
	} catch {
		// The one value of these headers that is not written here is the key, and fetch quotes the value it refuses.
		return { failure: `la valeur de ${keyVariable} ne peut pas être envoyée : elle contient un caractère qu'un en-tête n'accepte pas, un saut de ligne par exemple` };
	}
	let response: Response;
	try {
		response = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS) });
	} catch (error) {
		return { failure: `${endpoint} est injoignable (${kindOf(error)})` };
	}
	if (response.status >= 300 && response.status < 400) {
		await response.body?.cancel();
		const location = response.headers.get("location");
		const target = location !== null && URL.canParse(location, url) ? ` vers ${placeOf(new URL(location, url).toString())}` : "";
		return { failure: `${endpoint} redirige${target}, ce qui n'est pas suivi : corrige l'URL de base` };
	}
	if (!response.ok) return { failure: `${endpoint} a répondu HTTP ${response.status}` };
	let payload: unknown;
	try {
		payload = await response.json();
	} catch (error) {
		return { failure: `${endpoint} n'a pas répondu en JSON (${kindOf(error)})` };
	}
	const listed = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null) : []);
	const { data, models } = (typeof payload === "object" && payload !== null ? payload : {}) as { data?: unknown; models?: unknown };
	const ids = [...listed(data).map((entry) => entry.id), ...listed(models).map((entry) => entry.name)];
	return ids.filter((id): id is string => typeof id === "string" && id.length > 0).sort();
}

export default function (pi: ExtensionAPI) {
	holdSessionsToTheVerifiedStore(pi);
	/**
	 * The models the session can use, read from models.json as it is on disk now. pi re-reads
	 * that file only when /model opens, so every path here that lists models goes through this
	 * one function: an endpoint added a moment ago, by /provider add or by hand, is then visible.
	 */
	async function availableModels(ctx: ExtensionCommandContext) {
		await ctx.modelRegistry.refresh({ allowNetwork: false });
		const error = ctx.modelRegistry.getError();
		if (error) notify(ctx, `models.json : ${withoutQuotedText(error)}`, "error");
		return ctx.modelRegistry.getAvailable();
	}

	async function switchModel(ctx: ExtensionCommandContext, ui: Dialogs, target: string): Promise<void> {
		const available = await availableModels(ctx);
		if (available.length === 0) {
			notify(ctx, "Aucun provider n'a d'identifiants. Lance /login, ou /provider add pour un endpoint custom.", "warning");
			return;
		}
		const providers = [...new Set(available.map((model) => model.provider))].sort();
		const slash = target.indexOf("/");
		let provider = slash === -1 ? target : target.slice(0, slash);
		const modelId = slash === -1 ? "" : target.slice(slash + 1);

		if (!provider) {
			const labels = providers.map((name) => {
				const count = available.filter((model) => model.provider === name).length;
				return `${name} — ${count} modèle${count > 1 ? "s" : ""}${name === ctx.model?.provider ? " (actuel)" : ""}`;
			});
			const place = await ui.choose("Provider", labels);
			if (place === undefined) return;
			provider = providers[place];
		} else if (!providers.includes(provider)) {
			notify(ctx, `Provider inconnu ou sans identifiants. Disponibles : ${providers.join(", ")}`, "error");
			return;
		}

		const models = available.filter((model) => model.provider === provider);
		let model = modelId ? models.find((candidate) => candidate.id === modelId) : undefined;
		if (modelId && !model) {
			notify(ctx, `Modèle introuvable chez ${provider}. Modèles : ${models.map((candidate) => candidate.id).join(", ")}`, "error");
			return;
		}
		if (!model) {
			const labels = models.map((candidate) => {
				const name = candidate.name && candidate.name !== candidate.id ? ` — ${candidate.name}` : "";
				const current = candidate.provider === ctx.model?.provider && candidate.id === ctx.model?.id ? " (actuel)" : "";
				return `${candidate.id}${name}${current}`;
			});
			const place = await ui.choose(`Modèle de ${provider}`, labels);
			if (place === undefined) return;
			model = models[place];
		}
		if (await pi.setModel(model)) notify(ctx, `Modèle actif : ${model.provider}/${model.id}`, "info");
		else notify(ctx, `Impossible d'activer ${model.provider}/${model.id} : identifiants manquants.`, "error");
	}

	async function addProvider(ctx: ExtensionCommandContext, ui: Dialogs): Promise<void> {
		const file = modelsFilePath();
		let content: ModelsFile;
		try {
			const read = readModelsFile(file);
			if (read.comments) {
				notify(ctx, KEEPS_ITS_COMMENTS, "error");
				return;
			}
			content = read.content;
		} catch (error) {
			notify(ctx, `models.json illisible, rien n'a été modifié : ${withoutQuotedText(error)}`, "error");
			return;
		}

		const id = (await ui.input("Identifiant du provider (minuscules, chiffres, tirets)", "mon-endpoint"))?.trim();
		if (!id) return;
		if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
			notify(ctx, "Identifiant invalide : minuscules, chiffres et tirets seulement, sans tiret au début.", "error");
			return;
		}
		if (content.providers?.[id] && !(await ui.confirm(`Remplacer « ${id} » ?`, `${file} définit déjà ce provider.`))) return;

		const name = (await ui.input("Nom affiché", id))?.trim() || id;
		const baseUrl = (await ui.input("URL de base de l'API", "https://api.example.com/v1"))?.trim();
		if (!baseUrl) return;
		if (!isPlainEndpoint(baseUrl)) {
			// Whatever stands in the way, the address is not repeated: it may hold a key, before the host or as a parameter.
			notify(ctx, "URL invalide : il faut une adresse complète en http ou https, sans identifiants ni paramètres, par exemple https://api.example.com/v1. Une clé ne se met pas dans l'adresse. Rien n'a été écrit.", "error");
			return;
		}

		const apiPlace = await ui.choose("Protocole de l'endpoint", APIS.map((name) => PROVIDER_LABELS.apis[name]));
		if (apiPlace === undefined) return;
		const api = APIS[apiPlace];

		const keyPlace = await ui.choose("D'où vient la clé d'API ?", KEY_SOURCES.map((source) => PROVIDER_LABELS.keys[source]));
		if (keyPlace === undefined) return;
		const keyChoice = KEY_SOURCES[keyPlace];
		let keyVariable: string | undefined;
		if (keyChoice === "env") {
			// An identifier may start with a digit, the name of a variable may not.
			const suggested = `${/^\d/.test(id) ? "_" : ""}${id.toUpperCase().replace(/-/g, "_")}_API_KEY`;
			keyVariable = (await ui.input("Nom de la variable d'environnement", suggested))?.trim() || suggested;
			if (!VARIABLE_NAME.test(keyVariable)) {
				// What was typed may be the key itself: it is neither written nor shown.
				notify(ctx, `Nom de variable invalide : majuscules, chiffres et « _ » seulement, par exemple ${suggested}. La clé elle-même ne se saisit pas ici. Rien n'a été écrit.`, "error");
				return;
			}
		}

		const found = await discoverModels(baseUrl, api, keyVariable);
		const discovered = Array.isArray(found) ? found : [];
		// What is said of a failure is what the discovery wrote of it.
		if (!Array.isArray(found)) notify(ctx, `Découverte des modèles impossible (${found.failure}). Saisis-les à la main.`, "warning");
		const edited = await ui.editor(
			"Modèles à exposer : un identifiant par ligne (supprime ceux dont tu ne veux pas)",
			discovered.join("\n"),
		);
		const modelIds = [...new Set((edited ?? "").split("\n").map((line) => line.trim()).filter(Boolean))];
		if (modelIds.length === 0) {
			notify(ctx, "Aucun modèle retenu, rien n'a été écrit.", "warning");
			return;
		}

		const windowAnswer = (await ui.input("Fenêtre de contexte en tokens", "128000"))?.trim() || "128000";
		const contextWindow = Number.parseInt(windowAnswer, 10);
		if (!Number.isFinite(contextWindow) || contextWindow <= 0) {
			notify(ctx, "Fenêtre de contexte invalide : il faut un nombre entier de tokens, par exemple 128000.", "error");
			return;
		}
		const reasoning = await ui.confirm("Raisonnement", "Ces modèles acceptent-ils un niveau de réflexion (thinking) ?");
		const images = await ui.confirm("Images", "Ces modèles acceptent-ils des images en entrée ?");

		const provider: Record<string, unknown> = {
			name,
			baseUrl,
			api,
			...(keyVariable ? { apiKey: `$${keyVariable}` } : keyChoice === "none" ? { apiKey: "none" } : {}),
			models: modelIds.map((modelId) => ({ id: modelId, reasoning, input: images ? ["text", "image"] : ["text"], contextWindow })),
		};
		writeModelsFile(file, { ...content, providers: { ...content.providers, [id]: provider } });

		const next =
			keyChoice === "login"
				? `Lance /login ${id} pour enregistrer la clé.`
				: keyVariable && !process.env[keyVariable]
					? `Exporte ${keyVariable} avant de lancer pi : la variable est vide dans ce processus.`
					: `Choisis un modèle avec /provider ${id}.`;
		notify(ctx, `Provider « ${id} » enregistré dans ${file} (${modelIds.length} modèle${modelIds.length > 1 ? "s" : ""}). ${next}`, "info");
	}

	async function removeProvider(ctx: ExtensionCommandContext, ui: Dialogs, requested: string): Promise<void> {
		const file = modelsFilePath();
		let content: ModelsFile;
		try {
			const read = readModelsFile(file);
			if (read.comments) {
				notify(ctx, KEEPS_ITS_COMMENTS, "error");
				return;
			}
			content = read.content;
		} catch (error) {
			notify(ctx, `models.json illisible, rien n'a été modifié : ${withoutQuotedText(error)}`, "error");
			return;
		}
		const ids = Object.keys(content.providers ?? {});
		if (ids.length === 0) {
			notify(ctx, `Aucun provider custom dans ${file}.`, "info");
			return;
		}
		const id = requested || (await ui.select("Provider custom à supprimer", ids));
		if (!id) return;
		if (!ids.includes(id)) {
			notify(ctx, `Ce provider n'est pas défini dans ${file}. Définis : ${ids.join(", ")}`, "error");
			return;
		}
		if (!(await ui.confirm(`Supprimer « ${id} » ?`, `Sa définition sera retirée de ${file}.`))) return;
		const { [id]: _removed, ...rest } = content.providers ?? {};
		writeModelsFile(file, { ...content, providers: rest });
		notify(ctx, `Provider « ${id} » supprimé.`, "info");
	}

	async function listProviders(ctx: ExtensionCommandContext): Promise<void> {
		const available = await availableModels(ctx);
		const lines = [...new Set(available.map((model) => model.provider))].sort().map((provider) => {
			const count = available.filter((model) => model.provider === provider).length;
			return `  ${provider} — ${count} modèle${count > 1 ? "s" : ""}`;
		});
		let custom: string[] = [];
		try {
			custom = Object.keys(readModelsFile(modelsFilePath()).content.providers ?? {});
		} catch (error) {
			lines.push(`  (models.json illisible : ${withoutQuotedText(error)})`);
		}
		notify(ctx, 
			[
				`Modèle actif : ${ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "aucun"}`,
				`Providers avec identifiants (${lines.length})`,
				...(lines.length ? lines : ["  aucun — lance /login"]),
				`Endpoints custom : ${custom.join(", ") || "aucun"}`,
			].join("\n"),
			"info",
		);
	}

	pi.registerCommand("provider", {
		description: "Changer de provider et de modèle, ou gérer les endpoints custom (add, remove, list)",
		getArgumentCompletions: (prefix) => {
			const items = ["add", "remove", "list"].filter((value) => value.startsWith(prefix));
			return items.length > 0 ? items.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			const [command = "", ...rest] = args.trim().split(/\s+/);
			if (command === "list") return listProviders(ctx);
			// Every dialog of the command is one turn: another question waits until it is done.
			return ask(ctx, (ui) => (command === "add" ? addProvider(ctx, ui) : command === "remove" ? removeProvider(ctx, ui, rest.join(" ")) : switchModel(ctx, ui, command)));
		},
	});
}
