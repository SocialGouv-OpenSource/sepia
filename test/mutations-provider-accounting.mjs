const publish = "accounting admits before dispatch and publishes only a terminal receipt after native close";
const failed = "accounting never trusts partial output or mistakes a failed attempt for success";
const route = "accounting excludes invalid routing, cancelled admissions and provider preflight";
const pages = "accounting isolates session pages without hiding interrupted admissions";
const init = "accounting recovers virgin files and serializes simultaneous first writers";
const totals = "accounting totals keep missing usage separate from zero and mix only known prices";
const overflow = "accounting refuses silent aggregate overflow";
const storage = "accounting refuses unsafe files and foreign schemas before dispatch";
const settle = "accounting never overwrites a different attempt or already settled receipt";
const decode = "accounting validates persisted receipts before handing them to the host";
const task = "live accounting attributes isolated calls to the host task only";
const delegate = "live accounting separates same-model delegates without recording lease handles";
const hot = "live accounting follows a hot profile and its classifier across reopen";
const bundle = "strict public runtime carries the provider ledger and usage projection";
function mutation(name, find, replace, expect, file = "supervisor/provider-accounting.ts", test = "provider-accounting") {
	return { name: "COST-A " + name, file, find, replace, expect, tests: ["test/" + test + ".test.ts"] };
}
const live = (name, find, replace, expect, file = "product-models") =>
	mutation(name, find, replace, expect, "supervisor/" + file + ".ts", "provider-accounting-live");

export const mutations = [
	mutation("misreport elapsed request", 'else fail("deadline");', 'else fail("provider");',
		"model channel checks both monotonic deadlines while abort timers are blocked", "supervisor/model-channel.ts", "model-channel"),
	mutation("skip monotonic lease expiry", "Math.min(expiresAt, performance.now() + requestMs)", "performance.now() + requestMs",
		"model channel checks both monotonic deadlines while abort timers are blocked", "supervisor/model-channel.ts", "model-channel"),
	mutation("skip monotonic request deadline", "Math.min(expiresAt, performance.now() + requestMs)", "expiresAt",
		"model channel checks both monotonic deadlines while abort timers are blocked", "supervisor/model-channel.ts", "model-channel"),
	mutation("drop guard after preflight", "dispatch(body, signal))(request, signal, current)", "dispatch(body, signal))(request, signal)", route, "supervisor/provider-process.ts"),
	mutation("ignore expiry after admission", "if (signal.aborted || (current && !current())) return refused();", "",
		"live accounting rechecks the broker deadline after root and task admission", "supervisor/provider-accounting.ts", "provider-accounting-live"),
	live("drop root expiry", "&&(current?.()??true)", "", "live accounting rechecks the broker deadline after root and task admission", "live-models"),
	live("drop task expiry", "AbortSignal.any([incoming,abort.signal]),current", "AbortSignal.any([incoming,abort.signal])", "live accounting rechecks the broker deadline after root and task admission", "live-models"),
	live("skip final authorization", "eligible(actual) && (current?.() ?? true)", "(current?.() ?? true)", "live accounting revalidates the account at handoff after committing admission", "session-models"),
	live("skip final channel validation", "eligible(actual) && (current?.() ?? true)", "eligible(actual)", "live accounting rechecks the broker deadline after root and task admission", "session-models"),
	mutation("accept an invalid billing identity", "!uuid(a.session) || ", "", route),
	mutation("permit a non-model label", "!isModelReference(a.model) || ", "", route),
	mutation("omit request bound", " || maxTokens > 1_000_000", "", route),
	mutation("accept a fractional limit", "!positive(maxTokens) || ", "", route),
	mutation("attach a task to the lead", "!a.agent || typeof a.task", "typeof a.task", route),
	mutation("use arbitrary task tags", " || !/^task-[a-f0-9]{59}$/.test(a.task)", "", route),
	mutation("accept a role without its owner", 'a.role !== "classifier" && ', "false && ", route),
	mutation("admit cancelled requests", "signal.aborted || request.model", "request.model", route),
	mutation("ignore bound model", " || request.model !== scope.model", "", route),
	mutation("charge before provider validation", "if (signal.aborted || request.model", "if (account) account(() => { throw failure(); }); if (signal.aborted || request.model", route, "supervisor/provider-process.ts"),
	mutation("open read requests for creation", "if (read) return undefined;", "", publish),
	mutation("forbid all empty file recovery", 'schema.length === 0 && access === "admit"', "false", init),
	mutation("allow public ledger directory", 'name === "provider-usage-v1" && ', "false && ", storage),
	mutation("accept writable ancestors", "(stat.mode & 0o022) !== 0 ||", "", storage),
	mutation("accept a file alias", "stat.nlink !== 1 || ", "", storage),
	mutation("accept non-private files", "(stat.mode & 0o077) !== 0 || ", "", storage),
	mutation("ignore file size ceiling", "stat.size > pages * 4096", "false", storage),
	mutation("ignore stray write ahead log", 'checkFile(file + "-wal") || ', "", storage),
	mutation("ignore orphan shared memory", 'checkFile(file + "-shm") || ', "", storage),
	mutation("accept orphan journal", " || (!before && journal)", "", storage),
	mutation("reinitialize a nonempty database", ' && checkFile(file)?.size === 0 && db.prepare("PRAGMA schema_version").get()?.schema_version === 0', "", storage),
	mutation("replace conflicting admission", " AND attempt=? AND state='pending'", " AND ? IS NOT NULL AND state='pending'", settle),
	mutation("replace terminal admission", " AND state='pending'", "", settle),
	mutation("accept non-opaque agent labels", "a.agent !== null && !uuid(a.agent)", "false", route),
	mutation("omit bounded finish retry", "try { publish(); } catch { publish(); }", "publish();", "accounting retries only receipt publication and leaves durable uncertainty on persistent failure"),
	mutation("ignore failed finalization", "if (!same) return refused();", "", settle),
	mutation("collapse the call page", "LIMIT 256", "LIMIT 255", pages),
	mutation("ignore page offset", "id>?", "id>=?", pages),
	mutation("read across sessions", "FROM calls WHERE session=?", "FROM calls WHERE ? IS NOT NULL", pages),
	mutation("accept fractional cursor", "!Number.isSafeInteger(after) || ", "", pages),
	mutation("accept negative cursor", " || after < 0", "", pages),
	mutation("accept unscoped cursor", "!uuid(session) || ", "", pages),
	mutation("trust noncanonical counter fields", " || JSON.stringify(usage) !== raw", "", decode),
	mutation("accept a pending receipt with an end time", "call.endedAt !== null || call.usage !== null", "false", decode),
	mutation("trust unknown receipt states", ' && call.state !== "uncertain"', ' && false', decode),
	mutation("accept missing end time", "!positive(call.endedAt) || ", "", decode),
	mutation("accept negative start", " || !positive(call.startedAt)", "", decode),
	mutation("ignore rejected invocation", 'catch { finish("uncertain", null); return refused(); }', "catch { return refused(); }", failed),
	mutation("ignore duplicate terminal event", "if (terminal) return refused();", "", failed),
	mutation("ignore incomplete stream", 'finally { finish("uncertain", usage); }', "finally {}", failed),
	mutation("treat an interrupted call as free", '() => { finish("uncertain", usage); return refused(); }', '() => { finish("uncertain", null); return refused(); }', failed),
	mutation("publish before native close", "await settled;", "", publish),
	mutation("lose final SDK usage", "usage = providerUsage((event", "usage = null; providerUsage((event", publish),
	mutation("charge streamed partials", 'event.type === "done"', 'event.type === "start"', publish),
	mutation("drop unknown calls from totals", "counts.calls++;", "if (usage) counts.calls++;", totals),
	mutation("omit pending count", 'if (state !== "completed") counts[state]++;', 'if (state === "uncertain") counts[state]++;', totals),
	mutation("never flag unknown tokens", "counts.missingTokens++;", "counts.missingTokens += 0;", totals),
	mutation("never flag absent prices", "counts.missingCost++;", "counts.missingCost += 0;", totals),
	mutation("invent a zero price", "costSource ? sum : null", "sum", totals),
	mutation("blend mixed amounts as estimates", 'sources.size === 2 ? "mixed"', 'sources.size === 2 ? "catalog"', totals),
	mutation("treat an empty sample as complete", "counts.calls > 0 && ", "", totals),
	mutation("trust partial price coverage", " && !counts.missingCost", "", totals),
	mutation("accept token sum overflow", "if (!Number.isSafeInteger(tokens.totalTokens)) return refused();", "", overflow),
	mutation("accept cost sum overflow", "if (!Number.isFinite(sum)) return refused();", "", overflow),
	live("lose task attribution", "task:delegate?.task??null", "task:null", task),
	live("lose host task binding", "},task);", "});", task, "live-models"),
	live("use the lease as a tracking identifier", "agent:randomUUID(),task:task??null", "agent:lease.id,task:task??null", delegate),
	live("collapse same-model delegates", "delegate?.agent??identities.get(model)", "(delegate?session:identities.get(model))", delegate),
	live("misattribute distinct classifier", '?"classifier":delegate', '?"primary":delegate', hot),
	live("forget usage after profile switch", "this.accounted(record.id,record.model,classifierRef)", "this.#adapter", hot),
	mutation("skip native attempt attribution", "prepareTask({},signal,record.native)", "prepareTask({},signal)",
		"task operator validates the exact host order before persisting admission and retains failed preparation", "supervisor/task-service.ts", "task-service"),
	...["provider-accounting", "provider-usage"].map((name) =>
		mutation("omit packaged " + name, '"supervisor/' + name + '.ts", ', "", bundle, "scripts/payload.mjs", "payload")),
];
