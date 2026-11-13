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
 */

import { writeFileSync } from "node:fs";
import * as path from "node:path";
import { type ExtensionAPI, type ExtensionCommandContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { ask, type Dialogs, notify } from "./shared/dialogs.ts";
import { holdsJsonComments, parsedAsPi } from "./permissions/json-file.ts";
import { readRegularFile } from "./shared/regular-file.ts";

const SCHEMA = "https://pi.dev/schemas/models.schema.json";
const DISCOVERY_TIMEOUT_MS = 15_000;
/** The largest models.json read. */
const LARGEST_MODELS_FILE = 4 << 20;

const API_CHOICES: [label: string, api: string][] = [
	["openai-completions — Chat Completions (OpenAI, LiteLLM, vLLM, Ollama, LM Studio…)", "openai-completions"],
	["openai-responses — API Responses d'OpenAI", "openai-responses"],
	["anthropic-messages — API Messages d'Anthropic", "anthropic-messages"],
	["google-generative-ai — API Gemini", "google-generative-ai"],
];

const KEY_ENV = "Variable d'environnement (recommandé)";
const KEY_LOGIN = "Clé saisie plus tard avec /login";
const KEY_NONE = "Aucune clé (serveur local)";

interface ModelsFile {
	$schema?: string;
	providers?: Record<string, Record<string, unknown>>;
	[key: string]: unknown;
}

function modelsFilePath(): string {
	return path.join(getAgentDir(), "models.json");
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

/** Ask the endpoint which models it serves. The key, when one is set, only goes into the request. */
async function discoverModels(baseUrl: string, api: string, keyVariable: string | undefined): Promise<string[]> {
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
	const response = await fetch(url, { headers, signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS) });
	if (!response.ok) throw new Error(`${url} a répondu HTTP ${response.status}`);
	const payload = (await response.json()) as { data?: { id?: unknown }[]; models?: { name?: unknown }[] };
	const ids = [...(payload.data ?? []).map((entry) => entry.id), ...(payload.models ?? []).map((entry) => entry.name)];
	return ids.filter((id): id is string => typeof id === "string" && id.length > 0).sort();
}

export default function (pi: ExtensionAPI) {
	/**
	 * The models the session can use, read from models.json as it is on disk now. pi re-reads
	 * that file only when /model opens, so every path here that lists models goes through this
	 * one function: an endpoint added a moment ago, by /provider add or by hand, is then visible.
	 */
	async function availableModels(ctx: ExtensionCommandContext) {
		await ctx.modelRegistry.refresh({ allowNetwork: false });
		const error = ctx.modelRegistry.getError();
		if (error) notify(ctx, `models.json : ${error}`, "error");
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
			const choice = await ui.select("Provider", labels);
			if (choice === undefined) return;
			provider = providers[labels.indexOf(choice)];
		} else if (!providers.includes(provider)) {
			notify(ctx, `Provider « ${provider} » inconnu ou sans identifiants. Disponibles : ${providers.join(", ")}`, "error");
			return;
		}

		const models = available.filter((model) => model.provider === provider);
		let model = modelId ? models.find((candidate) => candidate.id === modelId) : undefined;
		if (modelId && !model) {
			notify(ctx, `Modèle « ${modelId} » introuvable chez ${provider}. Modèles : ${models.map((candidate) => candidate.id).join(", ")}`, "error");
			return;
		}
		if (!model) {
			const labels = models.map((candidate) => {
				const name = candidate.name && candidate.name !== candidate.id ? ` — ${candidate.name}` : "";
				const current = candidate.provider === ctx.model?.provider && candidate.id === ctx.model?.id ? " (actuel)" : "";
				return `${candidate.id}${name}${current}`;
			});
			const choice = await ui.select(`Modèle de ${provider}`, labels);
			if (choice === undefined) return;
			model = models[labels.indexOf(choice)];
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
			notify(ctx, `models.json illisible, rien n'a été modifié : ${String(error)}`, "error");
			return;
		}

		const id = (await ui.input("Identifiant du provider (minuscules, chiffres, tirets)", "mon-endpoint"))?.trim();
		if (!id) return;
		if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
			notify(ctx, `Identifiant invalide « ${id} » : minuscules, chiffres et tirets seulement.`, "error");
			return;
		}
		if (content.providers?.[id] && !(await ui.confirm(`Remplacer « ${id} » ?`, `${file} définit déjà ce provider.`))) return;

		const name = (await ui.input("Nom affiché", id))?.trim() || id;
		const baseUrl = (await ui.input("URL de base de l'API", "https://api.example.com/v1"))?.trim();
		if (!baseUrl) return;
		try {
			const parsed = new URL(baseUrl);
			if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("protocole non http(s)");
		} catch (error) {
			notify(ctx, `URL invalide « ${baseUrl} » : ${String(error)}`, "error");
			return;
		}

		const apiChoice = await ui.select("Protocole de l'endpoint", API_CHOICES.map(([label]) => label));
		const api = API_CHOICES.find(([label]) => label === apiChoice)?.[1];
		if (!api) return;

		const keyChoice = await ui.select("D'où vient la clé d'API ?", [KEY_ENV, KEY_LOGIN, KEY_NONE]);
		if (keyChoice === undefined) return;
		let keyVariable: string | undefined;
		if (keyChoice === KEY_ENV) {
			const suggested = `${id.toUpperCase().replace(/-/g, "_")}_API_KEY`;
			keyVariable = (await ui.input("Nom de la variable d'environnement", suggested))?.trim() || suggested;
			if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyVariable)) {
				notify(ctx, `Nom de variable invalide « ${keyVariable} ».`, "error");
				return;
			}
		}

		let discovered: string[] = [];
		try {
			discovered = await discoverModels(baseUrl, api, keyVariable);
		} catch (error) {
			notify(ctx, `Découverte des modèles impossible (${error instanceof Error ? error.message : String(error)}). Saisis-les à la main.`, "warning");
		}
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
			notify(ctx, `Fenêtre de contexte invalide « ${windowAnswer} ».`, "error");
			return;
		}
		const reasoning = await ui.confirm("Raisonnement", "Ces modèles acceptent-ils un niveau de réflexion (thinking) ?");
		const images = await ui.confirm("Images", "Ces modèles acceptent-ils des images en entrée ?");

		const provider: Record<string, unknown> = {
			name,
			baseUrl,
			api,
			...(keyVariable ? { apiKey: `$${keyVariable}` } : keyChoice === KEY_NONE ? { apiKey: "none" } : {}),
			models: modelIds.map((modelId) => ({ id: modelId, reasoning, input: images ? ["text", "image"] : ["text"], contextWindow })),
		};
		writeModelsFile(file, { ...content, providers: { ...content.providers, [id]: provider } });

		const next =
			keyChoice === KEY_LOGIN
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
			notify(ctx, `models.json illisible, rien n'a été modifié : ${String(error)}`, "error");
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
			notify(ctx, `« ${id} » n'est pas défini dans ${file}. Définis : ${ids.join(", ")}`, "error");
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
			lines.push(`  (models.json illisible : ${String(error)})`);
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
