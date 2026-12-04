/** Guard mutations for explicit owned presentation, never English-text parsing. */
export const mutations = [
{
  "name": "U0 presentation startup judge confirmation loses owned identity",
  "file": "extensions/permissions/index.ts",
  "find": "const accepted = await ask(ctx, (ui) => ui.confirm(p(\"dialog.profilesAutoTitle\"), p(\"dialog.profilesAutoJudge\", { models: models || p(\"dialog.profilesNoJudge\") })));",
  "replace": "const accepted = await ask(ctx, (ui) => ui.confirm(p(\"dialog.profilesAutoTitle\"), render(\"en\", p(\"dialog.profilesAutoJudge\", { models: models || p(\"dialog.profilesNoJudge\") }))));",
  "expect": "keeps auto-mode judge confirmation structured",
  "tests": [
    "test/permission-reason-extension.test.ts"
  ]
},
{
  "name": "U0 presentation explicit judge confirmation loses owned identity",
  "file": "extensions/permissions/index.ts",
  "find": "if (!await ui.confirm(p(\"dialog.profilesAutoTitle\"), p(\"dialog.profilesAutoJudge\", { models: models || p(\"dialog.profilesNoJudge\") }))) return undefined;",
  "replace": "if (!await ui.confirm(p(\"dialog.profilesAutoTitle\"), render(\"en\", p(\"dialog.profilesAutoJudge\", { models: models || p(\"dialog.profilesNoJudge\") })))) return undefined;",
  "expect": "keeps auto-mode judge confirmation structured",
  "tests": [
    "test/permission-reason-extension.test.ts"
  ]
},
{
  "name": "U0 presentation large command repeats full body as hidden frame",
  "file": "extensions/permissions/index.ts",
  "find": "...(change === \"\" ? {} : { frame: { head: headWords, foot: proposedWords } })",
  "replace": "...({ frame: { head: headWords, foot: proposedWords } })",
  "expect": "keeps the owned heading of a large command localizable",
  "tests": [
    "test/e2e/presentation.e2e.ts"
  ]
},
{
  "name": "U0 presentation relay flattens the large literal body",
  "file": "extensions/subagents/index.ts",
  "find": "? textBlock(joined([`[${agentName}] `, value.block.header]), value.block.body, value.block.footer)",
  "replace": "? joined([`[${agentName}] `, value])",
  "expect": "keeps every page of a large relayed write localizable",
  "tests": [
    "test/e2e/presentation.e2e.ts"
  ]
},
{
  "name": "U0 presentation large command loses owned heading",
  "file": "extensions/permissions/index.ts",
  "find": "textBlock(p(\"dialog.permissionHeading\", { reason: visibleText(reason) }), `  ${what}`, proposedWords)",
  "replace": "joined([p(\"dialog.permissionHeading\", { reason: visibleText(reason) }), `\\n\\n  ${what}`, proposedWords])",
  "expect": "keeps the owned heading of a large command localizable",
  "tests": [
    "test/e2e/presentation.e2e.ts"
  ]
},
	{
		"name": "U0 presentation raw model text reinterpreted",
		"file": "extensions/shared/presentation.ts",
		"find": "if (typeof value === \"string\" || typeof value === \"number\") return String(value);",
		"replace": "if (typeof value === \"string\" || typeof value === \"number\") return textIn(language, String(value));",
		"expect": "keeps literal model and user text literal in nested owned reasons",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation unknown owned key accepted",
		"file": "extensions/shared/presentation.ts",
		"find": "!Object.hasOwn(CATALOGS.en, item.key)",
		"replace": "false",
		"expect": "keeps literal model and user text literal in nested owned reasons",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation missing params accepted",
		"file": "extensions/shared/presentation.ts",
		"find": "entries.map(([name]) => name).sort().join(\",\") !== names.join(\",\")",
		"replace": "false",
		"expect": "keeps literal model and user text literal in nested owned reasons",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation extra shape accepted",
		"file": "extensions/shared/presentation.ts",
		"find": "Object.keys(item).sort().join(\",\") !== \"key,params\"",
		"replace": "false",
		"expect": "keeps literal model and user text literal in nested owned reasons",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation oversized literal retained",
		"file": "extensions/shared/presentation.ts",
		"find": "size <= MAX_PRESENTATION",
		"replace": "true",
		"expect": "keeps literal model and user text literal in nested owned reasons",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation deep tree retained",
		"file": "extensions/shared/presentation.ts",
		"find": "depth > 24",
		"replace": "depth > 100",
		"expect": "keeps literal model and user text literal in nested owned reasons",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation large list retained",
		"file": "extensions/shared/presentation.ts",
		"find": "item.list.length > 256",
		"replace": "item.list.length > 1000",
		"expect": "keeps literal model and user text literal in nested owned reasons",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation node budget ignored",
		"file": "extensions/shared/presentation.ts",
		"find": "++nodes > 2048",
		"replace": "++nodes > 100000",
		"expect": "bounds nested nodes, blocks, separators",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation separator bound ignored",
		"file": "extensions/shared/presentation.ts",
		"find": "item.separator.length > 32",
		"replace": "false",
		"expect": "bounds nested nodes, blocks, separators",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation block unknown properties accepted",
		"file": "extensions/shared/presentation.ts",
		"find": "Object.keys(block).sort().join(\",\") !== \"body,footer,header\"",
		"replace": "false",
		"expect": "bounds nested nodes, blocks, separators",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation UUID mismatch accepted",
		"file": "extensions/shared/question-presentation.ts",
		"find": "mark?.id === view.id",
		"replace": "mark !== undefined",
		"expect": "accepts presentation only from the reserved channel",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation different question text accepted",
		"file": "extensions/shared/question-presentation.ts",
		"find": "mark.title === printable(render(view.language, view.title))",
		"replace": "true",
		"expect": "accepts presentation only from the reserved channel",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation changed option order accepted",
		"file": "extensions/shared/question-presentation.ts",
		"find": "request.options.every((option, index) => option === view.options[index].wire)",
		"replace": "true",
		"expect": "accepts presentation only from the reserved channel",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation wrong method accepted",
		"file": "extensions/shared/question-presentation.ts",
		"find": "request.method === method",
		"replace": "true",
		"expect": "metadata over its bound falls back",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation different confirmation body accepted",
		"file": "extensions/shared/question-presentation.ts",
		"find": "request.message === printable(render(view.language, view.message))",
		"replace": "true",
		"expect": "metadata over its bound falls back",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation metadata byte budget ignored",
		"file": "extensions/shared/question-presentation.ts",
		"find": "<= MAX_QUESTION_PRESENTATION ? found : undefined",
		"replace": "<= Infinity ? found : undefined",
		"expect": "rejects malformed, oversized and excessive reserved metadata",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation option count ignored",
		"file": "extensions/shared/question-presentation.ts",
		"find": "item.options.length > 32",
		"replace": "false",
		"expect": "rejects malformed, oversized and excessive reserved metadata",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation option wire size ignored",
		"file": "extensions/shared/question-presentation.ts",
		"find": "part.wire.length > 128_000",
		"replace": "false",
		"expect": "rejects malformed, oversized and excessive reserved metadata",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation extra metadata property accepted",
		"file": "extensions/shared/question-presentation.ts",
		"find": "Object.keys(item).some(key => ![\"foot\", \"head\", \"id\", \"options\", \"title\", \"language\", \"method\", \"message\", \"placeholder\"].includes(key))",
		"replace": "false",
		"expect": "rejects malformed, oversized and excessive reserved metadata",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation forged direct field accepted",
		"file": "gui/dialogs.ts",
		"find": "delete entry.request.sepiaPresentation;",
		"replace": "// forged field retained",
		"expect": "accepts presentation only from the reserved channel",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation reserved metadata not retained",
		"file": "gui/dialogs.ts",
		"find": "entry.request.sepiaPresentation = presentation;",
		"replace": "entry.request.sepiaPresentation = undefined;",
		"expect": "keeps a permission question's presentation through language changes",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation metadata omitted from pending byte count",
		"file": "gui/dialogs.ts",
		"find": "entry.bytes = Buffer.byteLength(JSON.stringify(entry.request));",
		"replace": "entry.bytes = Buffer.byteLength(JSON.stringify({ ...entry.request, sepiaPresentation: undefined }));",
		"expect": "counts the structured presentation inside the pending-byte bound",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation queue cancellation keeps metadata",
		"file": "gui/dialogs.ts",
		"find": "cancelAll(): void {\n\t\tthis.presentation = undefined;",
		"replace": "cancelAll(): void {",
		"expect": "accepts presentation only from the reserved channel",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation page reason stays English",
		"file": "gui/page/question-presentation.js",
		"find": "render(language(), value)",
		"replace": "render(\"en\", value)",
		"expect": "keeps a permission question's presentation through language changes",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation translated label sent as answer",
		"file": "gui/page/dialogs.js",
		"find": "() => reply({ value: option })",
		"replace": "() => reply({ value: words?.options[index] ?? option })",
		"expect": "keeps a permission question's presentation through language changes",
		"tests": [
			"test/permission-reason-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation confirmation body not redrawn",
		"file": "gui/page/dialogs.js",
		"find": "words?.message ?? request.message",
		"replace": "request.message",
		"expect": "pending input, editor and confirmation translate on replay",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation field placeholder not redrawn",
		"file": "gui/page/dialogs.js",
		"find": "words?.placeholder ?? request.placeholder",
		"replace": "request.placeholder",
		"expect": "pending input, editor and confirmation translate on replay",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation notification loses presentation",
		"file": "gui/page/threads.js",
		"find": "questionWords(record)?.title ?? record.message",
		"replace": "record.message",
		"expect": "owned notifications replay in either language",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation page chunk drops one character",
		"file": "extensions/shared/presentation-pages.ts",
		"find": "parts.push(literal.slice(from, end));",
		"replace": "parts.push(literal.slice(from + 1, end));",
		"expect": "large multilingual bodies keep every character",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation literal title ignores owned choices",
		"file": "extensions/shared/presentation-pages.ts",
		"find": "owned(value) || ownedChoices",
		"replace": "owned(value)",
		"expect": "an owned choice leaves room for its marker",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation history drops frame metadata",
		"file": "gui/sessions.ts",
		"find": "if (value !== undefined) details[key] = value;",
		"replace": "if (false) details[key] = value;",
		"expect": "saved agent frames retain metadata",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation report never uses owned frame",
		"file": "gui/page/transcript.js",
		"find": "value !== undefined && render(\"en\", value) === message.content ? value : undefined",
		"replace": "false ? value : undefined",
		"expect": "saved agent frames retain metadata",
		"tests": [
			"test/presentation-dialogs.test.ts"
		]
	},
	{
		"name": "U0 presentation engine English result uses French",
		"file": "extensions/permissions/engine.ts",
		"find": "reason: render(\"en\", result.reason)",
		"replace": "reason: render(\"fr\", result.reason)",
		"expect": "keeps the engine's English decision",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation model fallback phrase translated",
		"file": "extensions/permissions/classifier-prompt.ts",
		"find": "typeof reason === \"string\" && reason.trim()",
		"replace": "typeof reason === \"string\" && reason.trim() && reason !== \"no reason given\"",
		"expect": "localizes classifier-owned outcomes",
		"tests": [
			"test/permission-reasons.test.ts"
		]
	},
	{
		"name": "U0 presentation relay discards owned node",
		"file": "extensions/subagents/index.ts",
		"find": "view?.title ?? printable(title)",
		"replace": "printable(title)",
		"expect": "relays a synthetic subagent's structured question",
		"tests": [
			"test/e2e/presentation.e2e.ts"
		]
	},
	{
		"name": "U0 presentation background frame missing",
		"file": "extensions/subagents/index.ts",
		"find": "presentation: presentationOf(p(agent.grantRevoked ? \"dialog.agentResultRevoked\" : \"dialog.agentResult\", { name: printable(run.name), agent: printable(run.agent), body: reportWords(run) }))",
		"replace": "presentation: undefined",
		"expect": "real synthetic background and team producers",
		"tests": [
			"test/e2e/presentation.e2e.ts"
		]
	}
];
