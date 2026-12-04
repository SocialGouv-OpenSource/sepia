/** U3-1: the GUI's own login and provider form. Each removal is observed through real code. */
const LOGIN = "gui/provider-login.ts";
const PAGE = "gui/page/providers-panel.js";
const STORE = "extensions/shared/provider-store.ts";
const login = ["test/gui-provider-login.test.ts"];
const page = ["test/gui-provider-panel.test.ts"];
const kept = "keeps secrets out of public state and persists through the provider writer only after the current prompt is answered";
const cancelled = "cancels a waiting prompt and a late credential, expires flows, and ignores a callback-won prompt";
const changed = "refuses an overridden builtin or stale revision, including changes while signing in, and never forwards exception text";
const bounds = "bounds flows and input, rejects stale choices and unsafe links, and keeps one installation identity";
const costs = "removes a builtin account without inventing a model definition and keeps model costs only at the same endpoint";
const confirmation = "requires explicit confirmation before retrying cleartext transmission, preserves form values across language changes, and clears typed secrets on close";
export const mutations = [
	{ name: "u3-1 login ignores additional request fields", file: LOGIN, find: "Object.keys(data).length !== names.length || ", replace: "", expect: "keeps the login routes behind the page key and exact bodies, publishes only safe state, and persists only in Sepia", tests: ["test/gui-provider-login-server.test.ts"] },
	{ name: "u3-1 login accepts a stale model revision", file: LOGIN, find: 'read.revision !== data.revision || ', replace: "", expect: changed, tests: login },
	{ name: "u3-1 login writer skips the destination revision check", file: STORE, find: '\t\tif (read.revision !== expected || Object.hasOwn(read.content.providers ?? {}, id)) throw new Error("oauth.changed");\n', replace: "", expect: changed, tests: login },
	{ name: "u3-1 cancel does not abort the login engine", file: LOGIN, find: 'flow.status = "cancelled"; flow.controller.abort();', replace: 'flow.status = "cancelled";', expect: cancelled, tests: login },
	{ name: "u3-1 expired flows remain addressable", file: LOGIN, find: 'this.stop(id); this.flows.delete(id);', replace: 'this.stop(id);', expect: cancelled, tests: login },
	{ name: "u3-1 progress text leaks into public state", file: LOGIN, find: '// Upstream progress/error text can include credentials. Generic translated status suffices.', replace: 'if (event.type === "progress") flow.event = { message: event.message };', expect: kept, tests: login },
	{ name: "u3-1 upstream prompt text reaches the page", file: LOGIN, find: 'type: question.type, message,', replace: 'type: question.type, message: question.message,', expect: kept, tests: login },
	{ name: "u3-1 upstream option labels reach the page", file: LOGIN, find: 'said("login.option", { index: index + 1 })', replace: 'o.label', expect: bounds, tests: login },
	{ name: "u3-1 a stale question can be answered", file: LOGIN, find: 'flow.prompt.id !== data.prompt || ', replace: "", expect: kept, tests: login },
	{ name: "u3-1 a value outside the offered choices is answered", file: LOGIN, find: ' || (flow.prompt.options !== undefined && !flow.prompt.options.some((o) => o.id === value))', replace: "", expect: bounds, tests: login },
	{ name: "u3-1 responses have no size bound", file: LOGIN, find: 'value.length > limit || ', replace: "", expect: kept, tests: login },
	{ name: "u3-1 login state has no retained count bound", file: LOGIN, find: 'this.flows.size >= MAX_LOGINS || ', replace: "", expect: bounds, tests: login },
	{ name: "u3-1 an unsafe login link is accepted", file: LOGIN, find: '!["https:", "http:"].includes(url.protocol) || ', replace: "", expect: bounds, tests: login },
	{ name: "u3-1 closing during login start leaves it running", file: PAGE, find: '\tif (own !== generation) { await request("providers/login/cancel", { id: started.id }); return; }\n', replace: "", expect: "cancels a login whose start response arrives after settings close", tests: page },
	{ name: "u3-1 a submitted API key remains in the field", file: PAGE, find: 'const value = secret.value; secret.value = "";', replace: 'const value = secret.value;', expect: confirmation, tests: page },
	{ name: "u3-1 HTTP key confirmation is automatic", file: PAGE, find: 'confirmation = () => withDestination(route, { ...body, keyInClear: true }, done);', replace: 'await withDestination(route, { ...body, keyInClear: true }, done);', expect: confirmation, tests: page },
	{ name: "u3-1 failed thread refreshes are hidden", file: PAGE, find: 'if (result.threads?.unrefreshed?.length)', replace: 'if (false)', expect: "sends a typed key only to the credential route and saves custom models by handle with their chosen capabilities", tests: page },
	{ name: "u3-1 editing capabilities loses known model prices", file: STORE, find: 'if (isRecord(old) && isRecord(old.cost)) model.cost = old.cost;', replace: '', expect: costs, tests: login },
	{ name: "u3-1 model prices follow a changed endpoint", file: STORE, find: 'previous.baseUrl === value.baseUrl && ', replace: '', expect: costs, tests: login },
	{ name: "u3-1 OAuth persists after cancellation while waiting for auth lock", file: STORE, find: '\t\t\tsignal?.throwIfAborted();\n', replace: '', expect: "does not persist when cancellation arrives while waiting for the auth writer lock", tests: login },
	{ name: "u3-1 login silently ignores failed refresh", file: LOGIN, find: 'flow.warning = said("login.refreshFailed");', replace: '', expect: "does not claim a saved account was cancelled and reports a failed refresh without exception text", tests: login },
	{ name: "u3-1 a late answer resurrects a closed login", file: PAGE, find: '\tawait request("providers/login/answer", { id: flow.id, prompt, value });', replace: '\tflow = await request("providers/login/answer", { id: flow.id, prompt, value });', expect: "does not resurrect a closed login when its answer arrives late", tests: page },
	{ name: "u3-1 review an old answer replaces newer progress", file: PAGE, find: '\tawait request("providers/login/answer", { id: flow.id, prompt, value });', replace: '\tflow = await request("providers/login/answer", { id: flow.id, prompt, value });', expect: "keeps polling authoritative when an answer arrives before or after a newer prompt or completion", tests: page },
	{ name: "u3-1 review a cancellation during refresh stops polling", file: PAGE, find: '\n\tif (own === generation && flow?.status === "pending") schedule(own);\n', replace: '', expect: "keeps polling when cancellation meets an account already saved and still refreshing", tests: page },
	{ name: "u3-1 review an edited key keeps its old HTTP confirmation", file: PAGE, find: '\t\tsecret.oninput = () => { handle = undefined; invalidateConfirmation(); };\n', replace: '', expect: "invalidates a pending HTTP confirmation on key edits for save and discovery", tests: page },
	{ name: "u3-1 review changed capabilities keep a captured save", file: PAGE, find: 'changed(input.checked); invalidateConfirmation();', replace: 'changed(input.checked);', expect: "invalidates a captured save when capabilities or the model list change", tests: page },
	{ name: "u3-1 review an added model keeps a captured save", file: PAGE, find: 'draft.models.push({ id: "", ...defaults() }); invalidateConfirmation();', replace: 'draft.models.push({ id: "", ...defaults() });', expect: "invalidates a captured save when capabilities or the model list change", tests: page },
	{ name: "u3-1 review a removed model keeps a captured save", file: PAGE, find: 'draft.models = draft.models.filter((m) => m !== model); invalidateConfirmation();', replace: 'draft.models = draft.models.filter((m) => m !== model);', expect: "invalidates a captured save when capabilities or the model list change", tests: page },
];

mutations.push({"name": "U3-1 failed cancellation stops login observation", "file": "gui/page/providers-panel.js", "find": "\t\t\tif (own === generation && flow?.status === \"pending\") schedule(own);\n", "replace": "", "expect": "resumes login observation after a failed cancellation request", "tests": ["test/gui-provider-panel.test.ts"]});
