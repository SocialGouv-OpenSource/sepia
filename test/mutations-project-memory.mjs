// One behavioral witness per change. The gate checks the original test before
// mutating its source and requires that specific test to fail.
const memory = (name, find, replace, test) => ({
	name: "MEM-D " + name, file: "extensions/shared/project-memory.ts", find, replace,
	tests: ["test/project-memory.test.ts"], expect: "project memory " + test,
});
const source = (name, find, replace, expect) => ({
	name: "MEM-D " + name, file: "extensions/shared/project-sources.ts", find, replace,
	tests: ["test/project-sources.test.ts"], expect,
});
const dialog = (name, find, replace) => ({
	...memory(name, find, replace, "offers comparison and direct lookup"), file: "extensions/shared/project-dialogs.ts",
});
const rpc = (name, file, find, replace) => ({
	name: "MEM-D " + name, file: "extensions/shared/" + file + ".ts", find, replace,
	tests: ["test/e2e/project-memory.e2e.ts"], expect: "Memory project links survive reopening",
});

export const projectMemoryMutations = [
	memory("ignore prior revision", " || record.previous !== book.previous", "", "rejects malformed records"),
	memory("accept unknown fields", "Object.keys(obj).length === keys.length && ", "", "rejects malformed records"),
	memory("publish across a fork", "record.session !== session.getSessionId()", "false", "isolates forks"),
	memory("ignore a new publication id", "same(hit.binding, choice.source)", "hit.binding.digest === choice.source.digest", "expires withdrawn publications"),
	memory("accept any source session", "same(hit.binding, choice.source)", "hit.binding.publication === choice.source.publication", "expires changed or missing sources"),
	memory("ignore a moved file", " || session.getSessionFile() !== from", "", "expires changed or missing sources"),
	memory("resurrect a withdrawn branch", "session.getEntries?.() ?? branch", "branch", "remembers off-branch withdrawals"),
	memory("ignore local conflicts", "choice.local === pin(local)", "true", "arbitrates a local conflict"),
	memory("silently use local fallback", "book.items.filter(i => !book.links.has(i.topic));", "book.items.slice();", "arbitrates a local conflict"),
	memory("substitute an offline topic", "book.items.filter(i => !book.links.has(i.topic)), blocked:", "book.items, blocked:", "reads each selected session once"),
	memory("exceed the publication quota", "book.published.size > 8", "book.published.size > 9", "enforces both quotas"),
	memory("exceed the link quota", "book.links.size > 4", "book.links.size > 5", "enforces both quotas"),
	memory("spend the remaining withdrawal", "book.revision + book.links.size + book.published.size > 128", "book.revision > 128", "enforces both quotas"),
	memory("publish an oversized session", " || sources.canPublish?.() === false", "", "guards admission and the last read"),
	memory("reuse a changed generation", "Array.from(checks.values()).every(check => check())", "true", "guards admission and the last read"),
	memory("reread a common source", "if (books.has(from)) return books.get(from);", "", "reads each selected session once"),
	memory("read unselected sessions", "if (!selected || selected.has(topic))", "if (true)", "reads each selected session once"),
	memory("change owner after preview", "current() !== owner || owner.session", "owner.session", "binds one use to the lease and leaf"),
	memory("accept a tampered preview", " || !same(preview, fresh)", "", "binds one use to the lease and leaf"),
	memory("commit a new remote publication", "JSON.stringify(fresh) !== expected || !same(preview, fresh) || ", "", "rechecks a remote preview"),
	source("allow ambiguous keys", ' || k.includes("..")', "", "project source keys only address simple transcript names"),
	source("accept a colliding directory", "h.cwd === cwd && ", "", "no body byte is read for a different project"),
	source("accept a second self", "if (source === id) return;", "", "project sources prove the exact project"),
	source("ignore the pinned descriptor", "generation(fstatSync(fd, { bigint: true }))?.stamp === before.stamp", "true", "project sources require the open descriptor"),
	source("omit revalidation after parsing", "return stable() ? result : undefined;", "return result;", "project sources recheck the descriptor after parsing"),
	source("accept replacement by name", "sameGeneration(store, name, stamp)", "true", "project sources reopen the current generation"),
	source("mix sibling decisions", "branch.reverse();", "branch.splice(0, branch.length, ...entries.values());", "project sources validate every graph edge"),
	source("ignore file headroom", "bytes.length + PUBLISH_RESERVE > MAX_FILE", "bytes.length > MAX_FILE", "publication reserves 2048 bytes"),
	source("ignore record headroom", "publishing && rows >= MAX_RECORDS", "publishing && rows > MAX_RECORDS", "publication reserves 2048 bytes"),
	source("omit graph membership", "entry.id === leaf", "true", "publication requires a complete saved graph"),
	source("exceed JSON depth", "++depth > 256", "++depth > 512", "project sources bound JSON structure"),
	memory("ignore source context edits", 'if (entry.type === "context_edit")', 'if (false)', "remembers off-branch withdrawals"),
	memory("adopt local after a sibling relink", "if (prior) prior.superseded = true;", "book.links.delete(record.topic);", "blocks a superseded link on a sibling branch"),
	memory("remember grants after rename", " || choice.owner !== pass.self", "", "binds consent across a rename"),
	memory("republish from a renamed file", "slot?.owner !== from", "!slot", "binds consent across a rename"),
	dialog("hide divergent versions", "differs(local) || ", ""),
	dialog("skip a page of sessions", "offset += size", "offset += size + 1"),
	dialog("unlink during comparison", "if (action === 1)", "if (action === 2)"),
	rpc("write without confirmation", "memory-command", "if (approval !== 1) return;", ""),
	rpc("hide origin on recall", "memory-recall", '"project" in item ?', "false ?"),
];
