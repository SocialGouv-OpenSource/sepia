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

import { text as p, joined, type Value } from "./shared/presentation.ts";
import { tr } from "./shared/words.ts";
import { type ExtensionAPI, type ExtensionCommandContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { harnessCommand } from "./shared/harness-command.ts";
import { sessionProfiles } from "./shared/session-profile-extension.ts";
import { registerSessionMessages } from "./shared/session-messages.ts";
import { ask, type Dialogs, notify } from "./shared/dialogs.ts";
import { APIS, isPlainEndpoint, modelsFileOf, type ModelsRead, type Refusal, readModels, removeProvider as removeStored, saveProvider, VARIABLE_NAME } from "./shared/provider-store.ts";
import { DISCOVERY_BYTES, DISCOVERY_MS, type DiscoveryFailure, discoverModels } from "./shared/discovery.ts";
import { REFRESH_COMMAND } from "./shared/env.ts";
import { holdSessionsToTheVerifiedStore } from "./shared/verified-store.ts";

/** Where an endpoint's key comes from, in the order offered. */
const KEY_SOURCES = ["env", "login", "none"] as const;

/**
 * The labels of the choices of /provider add: what the user reads, never what a choice is known
 * by. Each choice is read back by its place in its list.
 */
export const PROVIDER_LABELS = {
	apis: {
		"openai-completions": p("dialog.apiChat"),
		"openai-responses": p("dialog.apiResponses"),
		"anthropic-messages": p("dialog.apiAnthropic"),
		"google-generative-ai": p("dialog.apiGoogle"),
	} as Record<(typeof APIS)[number], Value>,
	keys: { env: p("dialog.keyEnv"), login: p("dialog.keyLogin"), none: p("dialog.keyNone") } as Record<(typeof KEY_SOURCES)[number], Value>,
};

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

/** Said of a models.json that cannot be read: what the reader says of it is a fixed code, and the file may hold a key. */
const UNREADABLE = p("dialog.modelsUnreadable");

/** Said instead of writing a file whose comments the writing would lose. */
const KEEPS_ITS_COMMENTS = p("dialog.modelsComments");

/** What a refusal of the writer is said as: nothing of the file nor of an exception is quoted. */
function notWritten(refusal: Refusal): Value {
	switch (refusal) {
		case "conflict":
			return p("dialog.modelsConflict");
		case "comments":
			return KEEPS_ITS_COMMENTS;
		case "unreadable":
			return UNREADABLE;
		case "locked":
			return p("dialog.modelsLocked");
		case "unknownProvider":
			return p("dialog.modelsGone");
		default:
			return p("dialog.modelsWriteFailed");
	}
}

/** What is said of a discovery that gave no models: the endpoint by its place, never a word of the answer nor of an exception. */
function failureSaid(found: DiscoveryFailure, keyVariable: string | undefined): Value {
	const { endpoint } = found;
	switch (found.failure) {
		case "unreachable":
			return p("dialog.endpointUnreachable", { endpoint, kind: found.kind });
		case "redirect":
			return p("dialog.endpointRedirect", { endpoint, location: found.location === null ? "" : p("dialog.redirectTo", { location: found.location }) });
		case "status":
			return p("dialog.endpointStatus", { endpoint, status: String(found.status) });
		case "notJson":
			return p("dialog.endpointNotJson", { endpoint });
		case "badKey":
			// The one value of the headers that is not written here is the key.
			return p("dialog.endpointBadKey", { variable: keyVariable ?? "undefined" });
		case "forbidden":
			return p("dialog.endpointForbidden", { endpoint });
		case "unresolved":
			return p("dialog.endpointUnresolved", { endpoint });
		case "keyInClear":
			return p("dialog.endpointClear", { endpoint });
		case "slow":
			return p("dialog.endpointSlow", { endpoint, seconds: DISCOVERY_MS / 1000 });
		case "tooLarge":
			return p("dialog.endpointLarge", { endpoint, size: DISCOVERY_BYTES >> 20 });
		default:
			return p("dialog.badAddress");
	}
}

export default function (pi: ExtensionAPI) {
	holdSessionsToTheVerifiedStore(pi);
	sessionProfiles(pi);
	registerSessionMessages(pi);
	harnessCommand(pi);
	/**
	 * The models the session can use, read from models.json as it is on disk now. pi re-reads
	 * that file only when /model opens, so every path here that lists models goes through this
	 * one function: an endpoint added a moment ago, by /provider add or by hand, is then visible.
	 */
	async function availableModels(ctx: ExtensionCommandContext) {
		await ctx.modelRegistry.refresh({ allowNetwork: false });
		const error = ctx.modelRegistry.getError();
		if (error) notify(ctx, p("dialog.modelsError", { detail: withoutQuotedText(error) }), "error");
		return ctx.modelRegistry.getAvailable();
	}

	async function switchModel(ctx: ExtensionCommandContext, ui: Dialogs, target: string): Promise<void> {
		const available = await availableModels(ctx);
		if (available.length === 0) {
			notify(ctx, p("dialog.noCredentials"), "warning");
			return;
		}
		const providers = [...new Set(available.map((model) => model.provider))].sort();
		const slash = target.indexOf("/");
		let provider = slash === -1 ? target : target.slice(0, slash);
		const modelId = slash === -1 ? "" : target.slice(slash + 1);

		if (!provider) {
			const labels = providers.map((name) => {
				const count = available.filter((model) => model.provider === name).length;
				return p("dialog.providerModels", { provider: name, count, current: name === ctx.model?.provider ? p("dialog.current") : "" });
			});
			const place = await ui.choose(p("dialog.provider"), labels);
			if (place === undefined) return;
			provider = providers[place];
		} else if (!providers.includes(provider)) {
			notify(ctx, p("dialog.providerUnknown", { providers: providers.join(", ") }), "error");
			return;
		}

		const models = available.filter((model) => model.provider === provider);
		let model = modelId ? models.find((candidate) => candidate.id === modelId) : undefined;
		if (modelId && !model) {
			notify(ctx, p("dialog.modelUnknown", { provider, models: models.map(candidate => candidate.id).join(", ") }), "error");
			return;
		}
		if (!model) {
			const labels = models.map((candidate) => {
				const name = candidate.name && candidate.name !== candidate.id ? ` — ${candidate.name}` : "";
				const current = candidate.provider === ctx.model?.provider && candidate.id === ctx.model?.id ? p("dialog.current") : "";
				return joined([candidate.id, name, current]);
			});
			const place = await ui.choose(p("dialog.modelOf", { provider }), labels);
			if (place === undefined) return;
			model = models[place];
		}
		if (await pi.setModel(model)) notify(ctx, p("dialog.modelActive", { model: `${model.provider}/${model.id}` }), "info");
		else notify(ctx, p("dialog.modelMissingCredentials", { model: `${model.provider}/${model.id}` }), "error");
	}

	/** models.json as it stands, or undefined once what keeps it from being written is said. */
	function modelsToChange(ctx: ExtensionCommandContext): ModelsRead | undefined {
		const read = readModels(getAgentDir());
		if ("refused" in read) {
			notify(ctx, UNREADABLE, "error");
			return undefined;
		}
		if (read.comments) {
			notify(ctx, KEEPS_ITS_COMMENTS, "error");
			return undefined;
		}
		return read;
	}

	async function addProvider(ctx: ExtensionCommandContext, ui: Dialogs): Promise<void> {
		const file = modelsFileOf(getAgentDir());
		// Read for the question « replace? » and for the revision the write is held to: what is written is built, under the lock, from the file as it stands then.
		const read = modelsToChange(ctx);
		if (read === undefined) return;

		const id = (await ui.input(p("dialog.providerId"), p("dialog.providerExample")))?.trim();
		if (!id) return;
		if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
			notify(ctx, p("dialog.providerIdInvalid"), "error");
			return;
		}
		if (read.content.providers?.[id] && !(await ui.confirm(p("dialog.providerReplace", { id }), p("dialog.providerDefined", { file })))) return;

		const name = (await ui.input(p("dialog.displayName"), id))?.trim() || id;
		const baseUrl = (await ui.input(p("dialog.baseUrl"), "https://api.example.com/v1"))?.trim();
		if (!baseUrl) return;
		if (!isPlainEndpoint(baseUrl)) {
			// Whatever stands in the way, the address is not repeated: it may hold a key, before the host or as a parameter.
			notify(ctx, p("dialog.urlInvalid"), "error");
			return;
		}

		const apiPlace = await ui.choose(p("dialog.endpointApi"), APIS.map((name) => PROVIDER_LABELS.apis[name]));
		if (apiPlace === undefined) return;
		const api = APIS[apiPlace];

		const keyPlace = await ui.choose(p("dialog.keySource"), KEY_SOURCES.map((source) => PROVIDER_LABELS.keys[source]));
		if (keyPlace === undefined) return;
		const keyChoice = KEY_SOURCES[keyPlace];
		let keyVariable: string | undefined;
		if (keyChoice === "env") {
			// An identifier may start with a digit, the name of a variable may not.
			const suggested = `${/^\d/.test(id) ? "_" : ""}${id.toUpperCase().replace(/-/g, "_")}_API_KEY`;
			keyVariable = (await ui.input(p("dialog.envName"), suggested))?.trim() || suggested;
			if (!VARIABLE_NAME.test(keyVariable)) {
				// What was typed may be the key itself: it is neither written nor shown.
				notify(ctx, p("dialog.envInvalid", { suggested }), "error");
				return;
			}
		}

		// The key, when one is set, goes into the one request, to the address judged and pinned (destination.ts).
		const key = keyVariable ? process.env[keyVariable] : undefined;
		const found = await discoverModels({ baseUrl, api, key: key || undefined });
		const discovered = "failure" in found ? [] : found.models.map((model) => model.id);
		// What is said of a failure is written here, from its kind.
		if ("failure" in found) notify(ctx, p("dialog.discoveryFailed", { reason: failureSaid(found, keyVariable) }), "warning");
		const edited = await ui.editor(
			p("dialog.modelsEditor", {}),
			discovered.join("\n"),
		);
		const modelIds = [...new Set((edited ?? "").split("\n").map((line) => line.trim()).filter(Boolean))];
		if (modelIds.length === 0) {
			notify(ctx, p("dialog.noModels"), "warning");
			return;
		}

		const windowAnswer = (await ui.input(p("dialog.contextWindow"), "128000"))?.trim() || "128000";
		const contextWindow = Number.parseInt(windowAnswer, 10);
		if (!Number.isFinite(contextWindow) || contextWindow <= 0) {
			notify(ctx, p("dialog.contextInvalid"), "error");
			return;
		}
		const reasoning = await ui.confirm(p("dialog.reasoning"), p("dialog.reasoningQuestion"));
		const images = await ui.confirm(p("dialog.images"), p("dialog.imagesQuestion"));

		const saved = await saveProvider(getAgentDir(), {
			id,
			expected: read.revision,
			definition: {
				name,
				baseUrl,
				api,
				key: keyVariable ? { env: keyVariable } : keyChoice === "none" ? "none" : "stored",
				models: modelIds.map((modelId) => ({ id: modelId, reasoning, images, contextWindow })),
			},
		});
		if (!saved.ok) {
			notify(ctx, "refused" in saved ? notWritten(saved.refused) : notWritten("writeFailed"), "error");
			return;
		}

		const next =
			keyChoice === "login"
				? p("dialog.providerLogin", { id })
				: keyVariable && !process.env[keyVariable]
					? p("dialog.providerExport", { variable: keyVariable ?? "undefined" })
					: p("dialog.providerChoose", { id });
		notify(ctx, p("dialog.providerSaved", { id, file, count: modelIds.length, next }), "info");
	}

	async function removeProvider(ctx: ExtensionCommandContext, ui: Dialogs, requested: string): Promise<void> {
		const file = modelsFileOf(getAgentDir());
		const read = modelsToChange(ctx);
		if (read === undefined) return;
		const ids = Object.keys(read.content.providers ?? {});
		if (ids.length === 0) {
			notify(ctx, p("dialog.noCustom", { file }), "info");
			return;
		}
		const id = requested || (await ui.select(p("dialog.removeProvider"), ids));
		if (!id) return;
		if (!ids.includes(id)) {
			notify(ctx, p("dialog.providerNotDefined", { file, ids: ids.join(", ") }), "error");
			return;
		}
		if (!(await ui.confirm(p("dialog.providerDelete", { id }), p("dialog.providerDeleteNote", { file })))) return;
		const removed = await removeStored(getAgentDir(), { id, expected: read.revision });
		if (!removed.ok) {
			notify(ctx, notWritten(removed.refused), "error");
			return;
		}
		notify(ctx, p("dialog.providerDeleted", { id }), "info");
	}

	async function listProviders(ctx: ExtensionCommandContext): Promise<void> {
		const available = await availableModels(ctx);
		const lines = [...new Set(available.map((model) => model.provider))].sort().map((provider) => {
			const count = available.filter((model) => model.provider === provider).length;
			return joined(["  ", p("dialog.providerModels", { provider, count, current: "" })]);
		});
		const read = readModels(getAgentDir());
		const custom = "refused" in read ? [] : Object.keys(read.content.providers ?? {});
		if ("refused" in read) lines.push(p("dialog.modelsUnreadableShort"));
		notify(ctx, 
			joined([
				p("dialog.modelActive", { model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : p("dialog.none") }),
				p("dialog.providersAuthenticated", { count: lines.length }),
				...(lines.length ? lines : [p("dialog.noneLogin")]),
				p("dialog.customEndpoints", { providers: custom.join(", ") || p("dialog.none") }),
			], "\n"),
			"info",
		);
	}

	// The GUI's server sends this after it changed a provider (gui/server.ts): pi reads models.json
	// and auth.json again, so that the thread's model picker holds the change. It runs as pi runs an
	// extension command, and pi answers the prompt once it returns; a failure is a fixed text, which
	// pi hands on as an `extension_error` record before that answer: what pi says of the file it
	// could not read may quote it, and the file may hold a key.
	pi.registerCommand(REFRESH_COMMAND, {
		description: "Reads models.json and auth.json again (sepia's GUI sends it after a provider changed)",
		handler: async (_args, ctx) => {
			await ctx.modelRegistry.refresh({ allowNetwork: false });
			if (ctx.modelRegistry.getError() !== undefined) throw new Error("models.json could not be read");
		},
	});

	pi.registerCommand("provider", {
		description: tr("ext.providerDescription"),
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
