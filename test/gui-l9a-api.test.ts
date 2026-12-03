// The contract of the GUI across folders (wave L9-A): every example of the fixture matches the
// shape it illustrates, and the checker refuses what the contract does not hold.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ABOUT, answers, COMMANDED, CREDENTIAL_HELD, DISCOVERED, PROVIDER_REMOVED, PROVIDER_SAVED, PROVIDERS, attention, ATTENTION_RECORD, check, CHANGED, CHECKED, DELETED, ENTRY, ERROR, EVENTS_SNAPSHOT_GAINS, FOLDERS, folders, MADE, MEASURED, notices, NOTHING, PROPOSAL_ANSWERED, SESSIONS, sessions, threads } from "./fixtures/gui-l9a-api.ts";

describe("the contract of the GUI across folders", () => {
	it("holds every example to its shape", () => {
		const pairs = [
			[FOLDERS, folders, "folders"],
			[SESSIONS, sessions, "sessions"],
			[CHECKED, answers.checked, "checked"],
			[CHECKED, answers.checkedHome, "checkedHome"],
			[CHANGED, answers.changed, "changed"],
			[NOTHING, answers.nothing, "nothing"],
			[PROPOSAL_ANSWERED, answers.proposal, "proposal"],
			[MEASURED, answers.measured, "measured"],
			[MEASURED, answers.measuredKept, "measuredKept"],
			[DELETED, answers.deleted, "deleted"],
			[MADE, answers.made, "made"],
			[EVENTS_SNAPSHOT_GAINS, answers.eventsSnapshot, "eventsSnapshot"],
			[ABOUT, answers.about, "about"],
			[PROVIDERS, answers.providers, "providers"],
			[CREDENTIAL_HELD, answers.credential, "credential"],
			[DISCOVERED, answers.discovered, "discovered"],
			[PROVIDER_SAVED, answers.providerSaved, "providerSaved"],
			[PROVIDER_REMOVED, answers.providerRemoved, "providerRemoved"],
			[ERROR, answers.error, "error"],
			[ERROR, answers.refusedCommand, "refusedCommand"],
			[COMMANDED, answers.commanded, "commanded"],
			[COMMANDED, { data: { messages: [] }, delivery: "refused" }, "commanded with data"],
			[FOLDERS, { ...folders, notice: notices }, "notices"],
		] as const;
		for (const [shape, value, name] of pairs) assert.deepEqual(check(shape, value), [], name);
		for (const [index, thread] of threads.entries()) assert.deepEqual(check(ENTRY, thread), [], `thread ${index}`);
		for (const [index, record] of attention.entries()) assert.deepEqual(check(ATTENTION_RECORD, record), [], `attention record ${index}`);
	});

	it("refuses a key the contract does not have, a key it lacks, a wrong type, and a value outside a union", () => {
		const entry = { ...threads[0] } as Record<string, unknown>;
		assert.deepEqual(check(ENTRY, { ...entry, path: "/home/jo/lab/ai/pi-claw" }), ["$.path: a key the contract does not have"]);
		const { title: _title, ...untitled } = entry;
		assert.deepEqual(check(ENTRY, untitled), ["$.title: missing"]);
		assert.deepEqual(check(ENTRY, { ...entry, input: 1 }), ["$.input: number where boolean is expected"]);
		assert.deepEqual(check(ENTRY, { ...entry, session: 7 }), ["$.session: 7 matches none of its shapes"]);
		assert.deepEqual(check(ENTRY, { ...entry, lastActivity: Number.NaN }), ["$.lastActivity: NaN matches none of its shapes"]);
		// « Sans dossier » is named by the page: a label of the server's is a key the contract does not have.
		assert.deepEqual(check(FOLDERS, { ...folders, private: { ...folders.private, label: "Privé" } }), ["$.private.label: a key the contract does not have"]);
		// A text the server makes is a said text: the words of one are no said text, nor is a said text without its parameters or with a parameter of another kind.
		assert.deepEqual(check(ENTRY, { ...entry, name: "Fil 1" }), ["$.name: not an object"]);
		assert.deepEqual(check(ENTRY, { ...entry, name: { code: "thread.name" } }), ["$.name.params: missing"]);
		assert.deepEqual(check(ENTRY, { ...entry, name: { code: "thread.name", params: { number: true } } }), ["$.name.params.number: not an object"]);
		assert.deepEqual(check(ENTRY, { ...entry, name: { code: "thread.name", params: { number: Number.NaN } } }), ["$.name.params.number: not an object"]);
		assert.deepEqual(check(FOLDERS, { ...folders, notice: "Le fichier de vos dossiers…" }), ['$.notice: "Le fichier de vos dossiers…" matches none of its shapes']);
		assert.deepEqual(check(ERROR, { error: "Accès refusé." }), ["$.params: missing"]);
		// How far a command went is one of three stages, and a command's answer always says it.
		assert.deepEqual(check(ERROR, { ...answers.refusedCommand, delivery: "sent" }), ['$.delivery: "sent" matches none of its shapes']);
		assert.deepEqual(check(COMMANDED, {}), ["$.delivery: missing"]);
		assert.deepEqual(check(ERROR, { error: "request.denied", params: { list: ["a", 1] } }), ["$.params.list[1]: not an object"]);
		assert.deepEqual(check(ATTENTION_RECORD, { type: "folders" }), ['$: {"type":"folders"} matches none of its shapes']);
		// The snapshot carries how many threads work or wait (wave L9-B): one without it, or with it as no number, is no snapshot.
		const { atWork: _atWork, ...unweighed } = attention[0];
		assert.deepEqual(check(ATTENTION_RECORD, unweighed), [`$: ${JSON.stringify(unweighed)} matches none of its shapes`]);
		assert.deepEqual(check(ATTENTION_RECORD, { ...attention[0], atWork: "2" }).length, 1);
		assert.deepEqual(check(ATTENTION_RECORD, { ...attention[0], atWork: 2 }), []);
		assert.deepEqual(check(SESSIONS, { ...sessions, groups: {} }), ["$.groups: not an array"]);
		assert.deepEqual(check(MADE, null), ["$: not an object"]);
	});
});
