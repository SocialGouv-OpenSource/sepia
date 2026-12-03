/**
 * The default classifier of each provider (`extensions/shared/classifier-defaults.ts`), held
 * against pi 1.5.2's own catalog: one entry for every provider the catalog holds, and a model the
 * catalog holds for that provider, as a chat model or a classifier model.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_CLASSIFIERS, defaultClassifierOf } from "../extensions/shared/classifier-defaults.ts";

const catalog = (await import(new URL("../node_modules/@earendil-works/pi-ai/dist/providers/all.js", import.meta.url).href)) as {
	getBuiltinProviders(): string[];
	getBuiltinModels(provider: string): { id: string }[];
	getBuiltinClassifierModels(provider: string): { id: string }[];
};

describe("the default classifier of a provider", () => {
	it("is named for every provider of pi's catalog, and for no other", () => {
		assert.deepEqual(Object.keys(DEFAULT_CLASSIFIERS).sort(), [...catalog.getBuiltinProviders()].sort());
	});

	it("is a model pi's catalog holds for that provider", () => {
		for (const [provider, model] of Object.entries(DEFAULT_CLASSIFIERS)) {
			const ids = [...catalog.getBuiltinModels(provider), ...catalog.getBuiltinClassifierModels(provider)].map((entry) => entry.id);
			assert.ok(ids.includes(model), `${provider}/${model} is not in pi's catalog`);
		}
	});

	it("is Sonnet for Anthropic, and is said as a reference a profile keeps", () => {
		assert.equal(defaultClassifierOf("anthropic"), "anthropic/claude-sonnet-5-5");
		assert.equal(defaultClassifierOf("my-endpoint"), undefined);
		assert.equal(defaultClassifierOf("constructor"), undefined);
	});
});
