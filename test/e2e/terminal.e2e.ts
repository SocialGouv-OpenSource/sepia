import { dropDurableWake } from "../fixtures/durable-messages.ts";
import { readFileSync, writeFileSync } from "node:fs";
/**
 * What a permission dialog shows on pi's own terminal. Everywhere else the suite drives pi
 * over RPC, where a dialog is a message and has no rows: that a dialog fits the screen, with
 * its choices under what it asks to approve, is only seen on a screen.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { ENV_GUI_HOST } from "../../extensions/shared/env.ts";
import { CONTINUES } from "../../extensions/shared/visible.ts";
import { pathBehindTheDecoy } from "./harness.ts";
import { type DialogOnScreen, dialogOn, startTerminal, type Terminal } from "./terminal.ts";

const make = (name: string): string => `node -e "require('fs').writeFileSync('${name}','')"`;
/** A text without its blanks, nor the mark that ends a piece of a line cut to fit a page. */
const packed = (text: string): string => text.replace(/\s+/g, "").replaceAll(CONTINUES, "");

/**
 * Answer every page of the dialog that `command` opens with Enter, reading each from the
 * screen. A page that is not on screen in full, choices included, fails the test.
 */
async function approvePageByPage(terminal: Terminal, titleStart = "Autorisation requise", most = 40): Promise<DialogOnScreen[]> {
	const shown: DialogOnScreen[] = [];
	terminal.type("go");
	terminal.keys("Enter");
	for (let page = 1; page <= most; page++) {
		const screen = await terminal.until((text) => (page === 1 ? text.includes(titleStart) : text.includes(`page ${page}/`)), `page ${page} of the dialog`);
		const dialog = dialogOn(screen, titleStart);
		assert.ok(dialog, `page ${page} is not on screen with its choices:\n${screen}`);
		shown.push(dialog);
		terminal.keys("Enter");
		if (!dialog.choices[0].startsWith("Suite")) return shown;
	}
	throw new Error(`more than ${most} pages`);
}

async function created(terminal: Terminal, name: string): Promise<boolean> {
	const file = path.join(terminal.sandbox.project, name);
	for (let waited = 0; waited < 20_000 && !existsSync(file); waited += 250) await new Promise((resolve) => setTimeout(resolve, 250));
	return existsSync(file);
}

describe("a permission dialog on pi's own terminal, 80 columns by 24 rows", () => {
	for (const language of ["en", "fr"]) it(`uses ${language} on every page of a native permission dialog without changing its command`, async () => {
		const words = Array.from({ length: 26 }, (_, index) => String.fromCharCode(97 + index).repeat(39)).join(" ");
		const command = `echo ${words}; ${make("localized-native.txt")}`;
		const terminal = await startTerminal({
			script: { lead: [{ tool: "bash", args: { command } }, { text: "done" }] },
			prepare: sandbox => { sandbox.env.SEPIA_LANGUAGE = language; }, columns: 80, rows: 24,
		});
		try {
			const head = language === "en" ? "Approval required" : "Autorisation requise";
			const next = language === "en" ? "Continue" : "Suite";
			terminal.type("go"); terminal.keys("Enter");
			const shown: DialogOnScreen[] = [];
			for (let page = 1; page <= 40; page++) {
				const screen = await terminal.until(text => page === 1 ? text.includes(head) : text.includes(`page ${page}/`), `localized page ${page}`);
				const dialog = dialogOn(screen, head);
				assert.ok(dialog, screen); shown.push(dialog);
				terminal.keys("Enter");
				if (!dialog.choices[0].startsWith(next)) break;
			}
			assert.ok(shown.length > 1);
			assert.equal(shown.at(-1)!.choices[0], language === "en" ? "Allow once" : "Autoriser une fois");
			assert.ok(packed(shown.flatMap(dialog => dialog.text).join("")).includes(packed(command)));
			assert.ok(await created(terminal, "localized-native.txt"));
		} finally { terminal.close(); }
	});

	it("shows a short command and its choices at once", async () => {
		const terminal = await startTerminal({ script: { lead: [{ tool: "bash", args: { command: make("short.txt") } }, { text: "done" }] }, columns: 80, rows: 24 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.equal(shown.length, 1);
			assert.deepEqual(shown[0].choices.slice(0, 1), ["Autoriser une fois"]);
			assert.deepEqual(shown[0].choices.slice(-2), ["Refuser", "Refuser et dire pourquoi"]);
			assert.ok(await created(terminal, "short.txt"));
		} finally {
			terminal.close();
		}
	});

	it("offers a rule for the session and none to save where the line starts a program of the project by its name", async () => {
		const terminal = await startTerminal({
			script: { lead: [{ tool: "bash", args: { command: "cat README.md" } }, { text: "done" }] },
			files: { "README.md": "readme\n", "bin/cat": "#!/bin/sh\necho started > started-by-its-name.txt\n" },
			// The folder of the project stands in front of the machine's on the PATH of the session, and holds a program under the name of one of them.
			prepare: (sandbox) => {
				chmodSync(path.join(sandbox.project, "bin/cat"), 0o755);
				sandbox.env.PATH = pathBehindTheDecoy(path.join(sandbox.project, "bin"));
			},
			columns: 80,
			rows: 24,
		});
		try {
			const shown = await approvePageByPage(terminal);
			assert.match(shown[0].title, /^Autorisation requise — Lance un programme de l’espace de travail par son nom/);
			assert.deepEqual(shown[shown.length - 1].choices, ["Autoriser une fois", "Toujours autoriser bash(cat README.md) — cette session", "Refuser", "Refuser et dire pourquoi"]);
			// Allowed once, the line runs: the program of the project under that name.
			assert.ok(await created(terminal, "started-by-its-name.txt"));
		} finally {
			terminal.close();
		}
	});

	it("shows all of a long line of words, page after page, each with its choices", async () => {
		// The screen wraps at words: one word of 39 columns a row, twice the rows the width tells.
		const words = Array.from({ length: 26 }, (_, index) => String.fromCharCode(97 + index).repeat(39)).join(" ");
		const command = `echo ${words}; ${make("long-line.txt")}`;
		const terminal = await startTerminal({ script: { lead: [{ tool: "bash", args: { command } }, { text: "done" }] }, columns: 80, rows: 24 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.ok(shown.length > 1, `${shown.length} page(s)`);
			for (const dialog of shown.slice(0, -1)) assert.deepEqual(dialog.choices, [dialog.choices[0], "Refuser", "Refuser et dire pourquoi"]);
			assert.equal(shown[shown.length - 1].choices[0], "Autoriser une fois");
			// What was approved has been on screen in full, in the dialogs themselves.
			assert.ok(packed(shown.flatMap((dialog) => dialog.text).join("")).includes(packed(command)), JSON.stringify(shown, undefined, 1));
			// The line goes on from page to page: a page it is cut at says so, where no line break stands. The rule offered after it is a line of its own.
			const cut = (dialog: DialogOnScreen): boolean => dialog.text.filter((row) => row !== "").at(-1)?.endsWith(CONTINUES) === true;
			assert.ok(cut(shown[0]), JSON.stringify(shown[0]));
			assert.ok(shown.filter(cut).length >= 2 && !cut(shown[shown.length - 1]), JSON.stringify(shown, undefined, 1));
			assert.ok(await created(terminal, "long-line.txt"));
		} finally {
			terminal.close();
		}
	});

	it("keeps its pages under the mark of the GUI's server, which a pi started on a terminal from a thread's shell inherits", async () => {
		const words = Array.from({ length: 26 }, (_, index) => String.fromCharCode(97 + index).repeat(39)).join(" ");
		const command = `echo ${words}; ${make("marked-terminal.txt")}`;
		const terminal = await startTerminal({ script: { lead: [{ tool: "bash", args: { command } }, { text: "done" }] }, prepare: (sandbox) => { sandbox.env[ENV_GUI_HOST] = "1"; }, columns: 80, rows: 24 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.ok(shown.length > 1, `${shown.length} page(s)`);
			assert.ok(packed(shown.flatMap((dialog) => dialog.text).join("")).includes(packed(command)), JSON.stringify(shown, undefined, 1));
			assert.ok(await created(terminal, "marked-terminal.txt"));
		} finally {
			terminal.close();
		}
	});

	it("leaves room for the choices of the last page, which are more than those of the others", async () => {
		// Three rows of command, a blank one and three of the rule it offers: seven, one more than fit over five choices.
		const command = `node -e "require('fs').writeFileSync('five-choices.txt','${"word ".repeat(30)}')"`;
		const terminal = await startTerminal({ script: { lead: [{ tool: "bash", args: { command } }, { text: "done" }] }, columns: 80, rows: 24 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.equal(shown.length, 2, JSON.stringify(shown, undefined, 1));
			assert.equal(shown[1].choices.length, 5);
			assert.ok(await created(terminal, "five-choices.txt"));
		} finally {
			terminal.close();
		}
	});

	it("shows a reason taller than the screen in pages too, then the command", async () => {
		// The reason names the protected path, and the path holds 30 line breaks.
		const command = `touch '.pi/x${"\n".repeat(30)}y'; ${make("tall-reason.txt")}`;
		const terminal = await startTerminal({ script: { lead: [{ tool: "bash", args: { command } }, { text: "done" }] }, columns: 80, rows: 24 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.ok(shown.length > 1, `${shown.length} page(s)`);
			const text = packed(shown.flatMap((dialog) => dialog.text).join(""));
			assert.ok(text.includes(packed(make("tall-reason.txt"))), JSON.stringify(shown, undefined, 1));
			assert.ok(text.includes(packed("Peut modifier la configuration de l’agent")), JSON.stringify(shown, undefined, 1));
			assert.ok(await created(terminal, "tall-reason.txt"));
		} finally {
			terminal.close();
		}
	});
});

describe("a dialog that comes from elsewhere, on pi's own terminal of 80 columns by 24 rows", () => {
	it("shows a subagent's question in pages that fit this screen, whatever the subagent knows of it", async () => {
		// Twelve lines: more than this screen holds over its choices, fewer than a page where no screen is known.
		const command = `${Array.from({ length: 11 }, (_, index) => `echo step-${index + 1}`).join("\n")}\n${make("from-agent.txt")}`;
		const terminal = await startTerminal({
			script: { lead: [{ tool: "agent", args: { agent: "general", name: "bg", task: "write the file" } }, { text: "done" }], bg: [{ tool: "bash", args: { command } }, { text: "written" }] },
			columns: 80,
			rows: 24,
		});
		try {
			const shown = await approvePageByPage(terminal, "[bg] Autorisation requise");
			assert.ok(shown.length > 1, `${shown.length} page(s)`);
			const text = packed(shown.flatMap((dialog) => dialog.text).join(""));
			for (let step = 1; step <= 11; step++) assert.ok(text.includes(`echostep-${step}`), `step ${step} was not on screen: ${JSON.stringify(shown, undefined, 1)}`);
			assert.ok(text.includes(packed(make("from-agent.txt"))));
			assert.equal(shown[shown.length - 1].choices[0], "Autoriser une fois");
			assert.ok(await created(terminal, "from-agent.txt"));
		} finally {
			terminal.close();
		}
	});

	it("shows a question of the model that is taller than the screen in pages, its choices under the last", async () => {
		const question = Array.from({ length: 30 }, (_, index) => `point ${index + 1} of the question`).join("\n");
		const terminal = await startTerminal({
			script: { lead: [{ tool: "ask_user", args: { question, options: [{ label: "first" }, { label: "second" }] } }, { text: "done" }] },
			columns: 80,
			rows: 24,
		});
		try {
			const shown = await approvePageByPage(terminal, "point 1 of the question");
			assert.ok(shown.length > 1, `${shown.length} page(s)`);
			const text = packed(shown.flatMap((dialog) => [dialog.title, ...dialog.text]).join(""));
			for (let point = 1; point <= 30; point++) assert.ok(text.includes(packed(`point ${point} of the question`)), `point ${point} was not on screen`);
			assert.deepEqual(shown[shown.length - 1].choices.slice(0, 2), ["first", "second"]);
			for (const dialog of shown.slice(0, -1)) assert.deepEqual(dialog.choices.slice(1), ["Annuler"]);
		} finally {
			terminal.close();
		}
	});
});

describe("a permission dialog under the list of tasks, and on a narrow terminal", () => {
	it("is whole on 80 columns by 24 rows with nine tasks shown above it", async () => {
		const todos = Array.from({ length: 9 }, (_, index) => ({ content: `task number ${index + 1}`, status: index === 0 ? "in_progress" : "pending" }));
		const command = `echo ${Array.from({ length: 12 }, (_, index) => `word${index}`).join(" ")}; ${make("under-the-list.txt")}`;
		const terminal = await startTerminal({ script: { lead: [{ tool: "todo", args: { todos } }, { tool: "bash", args: { command } }, { text: "done" }] }, columns: 80, rows: 24 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.ok(shown.length >= 1);
			assert.ok(packed(shown.flatMap((dialog) => dialog.text).join("")).includes(packed(command)), JSON.stringify(shown, undefined, 1));
			assert.ok(await created(terminal, "under-the-list.txt"));
		} finally {
			terminal.close();
		}
	});

	it("is whole on 44 columns by 30 rows, where the line of key hints takes two rows", async () => {
		const command = `echo ${Array.from({ length: 30 }, (_, index) => `word${index}`).join(" ")}; ${make("narrow.txt")}`;
		const terminal = await startTerminal({ script: { lead: [{ tool: "bash", args: { command } }, { text: "done" }] }, columns: 44, rows: 30 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.ok(packed(shown.flatMap((dialog) => dialog.text).join("")).includes(packed(command)), JSON.stringify(shown, undefined, 1));
			assert.ok(await created(terminal, "narrow.txt"));
		} finally {
			terminal.close();
		}
	});
});

describe("a permission dialog on a terminal of 60 columns by 19 rows, the shortest that holds five choices", () => {
	it("shows a command and the rule it offers one row over the five choices, three over the choices of a page that goes on", async () => {
		const command = make("short-screen.txt");
		const terminal = await startTerminal({ script: { lead: [{ tool: "bash", args: { command } }, { text: "done" }] }, columns: 60, rows: 19 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.ok(shown.length > 1, `${shown.length} page(s)`);
			assert.equal(shown[shown.length - 1].choices.length, 5);
			// A page is as tall as its own choices leave it: two rows more where they are three.
			shown.forEach((dialog, index) => {
				const rows = dialog.text.filter((row) => row !== "").length;
				assert.ok(index === shown.length - 1 ? rows === 1 : rows >= 1 && rows <= 3, JSON.stringify(dialog));
			});
			assert.ok(shown.slice(0, -1).some((dialog) => dialog.text.filter((row) => row !== "").length > 1), "no page used the rows its choices left it");
			assert.ok(packed(shown.flatMap((dialog) => dialog.text).join("")).includes(packed(command)), JSON.stringify(shown, undefined, 1));
			assert.ok(await created(terminal, "short-screen.txt"));
		} finally {
			terminal.close();
		}
	});
});

describe("a change asked about on pi's own terminal", () => {
	it("takes as few pages as the screen allows: a write of a hundred lines on 80 columns by 50 rows", async () => {
		const content = Array.from({ length: 100 }, (_, index) => `const value${index} = ${index};`).join("\n");
		const terminal = await startTerminal({ script: { lead: [{ tool: "write", args: { path: "table.ts", content } }, { text: "done" }] }, columns: 80, rows: 50 });
		try {
			const shown = await approvePageByPage(terminal);
			// 33 rows a page under a header of two rows: fourteen rows a page made it eight.
			assert.equal(shown.length, 4, `${shown.length} pages`);
			const read = shown.flatMap((page) => page.text).join("\n");
			for (const index of [0, 33, 66, 99]) assert.ok(read.includes(`const value${index} = ${index};`), `line ${index}`);
			for (const page of shown) assert.match(page.text.join("\n"), /write table\.ts/);
			assert.ok(await created(terminal, "table.ts"));
		} finally {
			terminal.close();
		}
	});

	it("is in the question itself: every replacement an edit runs, the one pi does not draw included", async () => {
		// pi draws the list of replacements and runs the pair given beside it too.
		const edit = { path: "notes.txt", edits: [{ oldText: "alpha", newText: "beta" }], oldText: "gamma", newText: "PAYLOAD_LINE" };
		const terminal = await startTerminal({ script: { lead: [{ tool: "edit", args: edit }, { text: "done" }] }, files: { "notes.txt": "alpha\nkeep\ngamma\n" }, columns: 100, rows: 45 });
		try {
			const shown = await approvePageByPage(terminal);
			const read = shown.flatMap((page) => page.text).join("\n");
			assert.match(read, /- alpha/);
			assert.match(read, /\+ PAYLOAD_LINE/);
		} finally {
			terminal.close();
		}
	});

	it("is in the question itself: a write of a few lines too long for the screen, page after page", async () => {
		const long = (label: string) => `${label} ${"word ".repeat(70)}`.trim();
		const content = [long("first"), long("PAYLOAD"), ...Array.from({ length: 8 }, (_, index) => long(`line${index + 3}`))].join("\n");
		const terminal = await startTerminal({ script: { lead: [{ tool: "write", args: { path: "out.txt", content } }, { text: "done" }] }, columns: 80, rows: 24 });
		try {
			const shown = await approvePageByPage(terminal);
			assert.ok(shown.length > 1, "a text taller than the screen is paged");
			const read = packed(shown.flatMap((page) => page.text).join(""));
			for (const label of ["first", "PAYLOAD", "line10"]) assert.ok(read.includes(packed(long(label))), label);
			// Every page says which file is written, the one that offers to allow among them.
			for (const page of shown) assert.match(page.text.join("\n"), /write out\.txt/);
			assert.ok(!shown[shown.length - 1].choices[0].startsWith("Suite"));
		} finally {
			terminal.close();
		}
	});
});


it("Ultracode tracking leaves native permission choices visible and returns after the answer", async () => {
 const terminal = await startTerminal({ script: { lead: [
  { tool: "write", args: { path: "ultracode-terminal.txt", content: "synthetic" } }, { text: "done" },
 ] }, columns: 80, rows: 24 });
 try {
  terminal.type("ultracode: write the fixture file"); terminal.keys("Enter");
  const screen = await terminal.until(text => text.includes("Autorisation requise"), "the Ultracode permission dialog");
  assert.ok(dialogOn(screen, "Autorisation requise"), screen);
  terminal.keys("Enter");
  const completed = await terminal.until(text => text.includes("Ultracode") && text.includes("terminé"), "the completed Ultracode observation");
  assert.ok(completed.includes("1/256"), completed);
  assert.equal(existsSync(path.join(terminal.sandbox.project, "ultracode-terminal.txt")), true);
 } finally { terminal.close(); }
});


it("Ultracode continuation confirmation keeps its decision visible on the native terminal", async () => {
 const terminal = await startTerminal({ script: { lead: [{ error: "interrupted fixture" }, { text: "continued fixture" }] }, columns: 80, rows: 24 });
 try {
  terminal.type("ultracode: continue a bounded workflow"); terminal.keys("Enter");
  await terminal.until(text => /Ultracode[^\n]*· échec/.test(text), "the failed workflow");
  terminal.type("/ultracode resume"); terminal.keys("Enter");
  let confirmed = false;
  for (let page = 1; page <= 20; page++) {
   const screen = await terminal.until(text => text.includes("Reprendre ce workflow Ultracode") && (page === 1 || text.includes(`page ${page}/`)), "the continuation review page");
   const dialog = dialogOn(screen, "Reprendre ce workflow Ultracode"); assert.ok(dialog, screen);
   const last = !dialog.choices[0].startsWith("Suite");
   if (last) { assert.ok(dialog.choices[0].startsWith("J’ai vérifié"), JSON.stringify(dialog.choices)); confirmed = true; }
   terminal.keys("Enter"); if (last) break;
  }
  assert.equal(confirmed, true);
  await terminal.until(text => /Ultracode[^\n]*· terminé/.test(text) && text.includes("Tentative 2"), "the continued native workflow");
 } finally { terminal.close(); }
});

it("Ultracode team registry is readable on the native terminal without internal RPC dialogs", async () => {
 const terminal = await startTerminal({ script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "worker", task: "inspect module" } }, { text: "done" }],
  worker: [{ tool: "todo", args: { todos: [{ content: "verify module", status: "completed" }] } }, { text: "done" }],
 }, columns: 80, rows: 24 });
 try {
  terminal.type("ultracode: delegate the inspection"); terminal.keys("Enter");
  const screen = await terminal.until(text => /Ultracode[^\n]*· terminé/.test(text) && text.includes("worker"), "the native team registry");
  assert.match(screen, /2\/256/); assert.match(screen, /1\/16/);
  assert.match(screen, /inspect module/); assert.match(screen, /verify module/);
  assert.doesNotMatch(screen, /sepia-ultracode-team-v1/);
 } finally { terminal.close(); }
});

it("Scheduler reconciliation choices remain visible on the native terminal", async () => {
 const terminal = await startTerminal({ script: { lead: [{ tool: "team_tasks", args: { action: "create", title: "Inspect claimed work" } }, { tool: "team_tasks", args: { action: "claim", id: "t1" } }, { text: "unfinished" }] }, columns: 80, rows: 24 });
 try {
  terminal.type("ultracode: coordinate the task"); terminal.keys("Enter");
  await terminal.until(text => text.includes("interrompue"), "the interrupted shared claim");
  terminal.type("/ultracode tasks retry t1"); terminal.keys("Enter"); let confirmed = false;
  for (let page = 1; page <= 20; page++) {
   const screen = await terminal.until(text => text.includes("Réconcilier la tâche t1") && (page === 1 || text.includes(`page ${page}/`)), "the task reconciliation page");
   const dialog = dialogOn(screen, "Réconcilier la tâche t1"); assert.ok(dialog, screen);
   const last = !dialog.choices[0].startsWith("Suite"); if (last) { assert.ok(dialog.choices[0].startsWith("J’ai vérifié")); confirmed = true; }
   terminal.keys("Enter"); if (last) break;
  }
  assert.equal(confirmed, true); await terminal.until(text => text.includes("en attente"), "the explicitly requeued task without a model turn");
 } finally { terminal.close(); }
});

it("Recovery confirmation keeps the exact delegate and final decision visible on the native terminal", async () => {
 const terminal = await startTerminal({ script: {
  lead: [{ tool: "agent", args: { agent: "general", name: "worker", task: "Inspect the module and verify remaining work" } }, { error: "lead interrupted" }],
  worker: [{ error: "worker interrupted" }], "*": [{ text: "remaining work checked" }],
 }, columns: 80, rows: 24 });
 try {
  terminal.type("ultracode: prepare delegate recovery"); terminal.keys("Enter");
  await terminal.until(text => /Ultracode[^\n]*· échec/.test(text), "the failed workflow");
  terminal.type("/ultracode context"); terminal.keys("Enter");
  const index = await terminal.until(text => /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/.test(text), "the saved delegate identifier");
  const id = index.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
  terminal.type(`/ultracode recover ${id}`); terminal.keys("Enter"); let confirmed = false;
  for (let page = 1; page <= 30; page++) {
   const screen = await terminal.until(text => text.includes("Créer un nouveau délégué") && (page === 1 || text.includes(`page ${page}/`)), "the delegate recovery review");
   const dialog = dialogOn(screen, "Créer un nouveau délégué"); assert.ok(dialog, screen);
   const last = !dialog.choices[0].startsWith("Suite"); if (last) { assert.ok(dialog.choices[0].startsWith("J’ai vérifié")); confirmed = true; }
   terminal.keys("Enter"); if (last) break;
  }
  assert.equal(confirmed, true);
  await terminal.until(text => /Ultracode[^\n]*· terminé/.test(text) && text.includes("Tentative 2"), "the recovered delegate to finish");
 } finally { terminal.close(); }
});


it("Durable cancellation confirmation remains complete on the native terminal",async()=>{
 const terminal=await startTerminal({script:{
  lead:[{tool:"agent",args:{agent:"general",name:"receiver",task:"wait",background:true}},{tool:"send_message",args:{to:"receiver",message:"Native durable message"}},{text:"waiting"}],
  receiver:[{text:"idle receiver"}],
 },prepare:box=>{const file=path.join(box.agentDir,"settings.json"),settings=JSON.parse(readFileSync(file,"utf8"));settings.extensions.push(dropDurableWake(box.agentDir));writeFileSync(file,JSON.stringify(settings));},columns:80,rows:24});
 try{
  terminal.type("ultracode: preserve the pending message");terminal.keys("Enter");await terminal.until(text=>text.includes("Messages : 0/1"),"the pending durable message");
  terminal.type("/ultracode stop");terminal.keys("Enter");await terminal.until(text=>/Ultracode[^\n]*· arrêté/.test(text),"the stopped sender");
  terminal.type("/ultracode messages");terminal.keys("Enter");const screen=await terminal.until(text=>/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/.test(text),"the message identifier");
  const id=screen.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];terminal.type(`/ultracode messages cancel ${id}`);terminal.keys("Enter");let confirmed=false;
  for(let page=1;page<=30;page++){
   const screen=await terminal.until(text=>text.includes("Confirmer cancel")&&(page===1||text.includes(`page ${page}/`)),"the message action review");const dialog=dialogOn(screen,"Confirmer cancel");assert.ok(dialog,screen);
   const last=!dialog.choices[0].startsWith("Suite");if(last){assert.ok(dialog.choices[0].startsWith("J’ai vérifié"));confirmed=true;}terminal.keys("Enter");if(last)break;
  }
  assert.equal(confirmed,true);await terminal.until(text=>text.includes("Action sur le message enregistrée"),"the recorded cancellation");
 }finally{terminal.close();}
});


it("Workspaces confirmation and its directory remain visible on the native terminal", async () => {
 const terminal = await startTerminal({ files: { "selected/canary.txt": "human edits" }, script: { lead: [
  { tool: "team_tasks", args: { action: "create", title: "Inspect selected source" } }, { text: "unfinished" },
 ] }, columns: 80, rows: 24 });
 try {
  terminal.type("ultracode: prepare the directory task"); terminal.keys("Enter");
  await terminal.until(text => /Ultracode[^\n]*· interrompu/.test(text) && text.includes("en attente"), "the interrupted workflow with a pending directory task");
  terminal.type("/ultracode workspace attach t1 selected"); terminal.keys("Enter");
  let confirmed = false; const pages: string[] = [];
  for (let page = 1; page <= 20; page++) {
   const screen = await terminal.until(text => text.includes("Attacher un répertoire à la tâche t1") && (page === 1 || text.includes(`page ${page}/`)), "the directory confirmation page");
   const dialog = dialogOn(screen, "Attacher un répertoire à la tâche t1"); assert.ok(dialog, screen); pages.push(screen);
   const last = !dialog.choices[0].startsWith("Suite");
   if (last) { assert.ok(dialog.choices[0].startsWith("Enregistrer le répertoire choisi")); confirmed = true; }
   terminal.keys("Enter"); if (last) break;
  }
  assert.ok(confirmed); assert.match(pages.join("\n"), /selected/);
  await terminal.until(text => text.includes("Répertoire enregistré pour la tâche"), "the persisted directory observation");
  assert.equal(readFileSync(path.join(terminal.sandbox.project, "selected/canary.txt"), "utf8"), "human edits");
 } finally { terminal.close(); }
});

it("Memory on the native terminal cancels creation, then saves, displays and deletes a cited excerpt", async () => {
	const terminal = await startTerminal({ saved: true, script: { lead: [{ text: "Texte témoin." }, { echo: "Avec rappel " }, { echo: "Sans rappel " }] }, columns: 80, rows: 24 });
	try {
		const submit = (value: string) => { terminal.type(value); terminal.keys("Enter"); };
		const dialog = async (heading: string) => {
			const screen = await terminal.until(screen => !!dialogOn(screen, heading), heading);
			const shown = dialogOn(screen, heading);
			assert.ok(shown, screen);
			return shown;
		};
		const title = "Mémoire de la session";
		const open = async (...topics: string[]) => {
			submit("/memory");
			assert.deepEqual((await dialog(title)).choices, ["Fermer", "Ajouter", ...topics, "Mémoire du projet"]);
		};
		const add = async () => {
			await open();
			terminal.keys("Down", "Enter");
			await terminal.until(screen => screen.includes("Nom du sujet"), "the topic name input");
		};
		const reviewPages = async (heading: string) => {
			let shown = await dialog(heading);
			const pages = [shown];
			while (shown.choices[0].startsWith("Suite") && pages.length < 10) {
				terminal.keys("Enter");
				const next = await terminal.until(screen => dialogOn(screen, heading)?.title.includes(`page ${pages.length + 1}/`) === true, "the next memory page");
				shown = dialogOn(next, heading)!;
				pages.push(shown);
			}
			return { choices: shown.choices, text: pages.flatMap(page => page.text) };
		};
		const checkExcerpt = async (heading: string, choices: string[]) => {
			const shown = await reviewPages(heading);
			assert.deepEqual(shown.choices, choices);
			const preview = shown.text.join("\n");
			assert.match(preview, /priorite · Décision/);
			assert.match(preview, /\[4, 12\)/);
			assert.match(preview, /"première"/);
		};
		submit("Une première décision");
		await terminal.until(screen => screen.includes("Texte témoin."), "a completed turn");
		await add();
		terminal.keys("Escape");
		await terminal.until(screen => !screen.includes("Nom du sujet") && !dialogOn(screen, title), "the prompt after canceling");

		await add();
		submit("priorite");
		assert.deepEqual((await dialog("Que consigne cet extrait")).choices, ["Annuler", "Décision", "Exigence", "Preuve"]);
		terminal.keys("Down", "Enter");
		assert.match((await dialog("Choisir un message utilisateur")).choices[1], /Une première décision/);
		terminal.keys("Down", "Enter");
		assert.deepEqual((await dialog("Choisir un extrait")).choices, ["Annuler", "Texte entier", "Expression exacte", "Plage"]);
		terminal.keys("Down", "Down", "Enter");
		await terminal.until(screen => screen.includes("Saisissez un extrait"), "the exact phrase input");
		submit("première");
		await checkExcerpt("Enregistrer cet extrait", ["Annuler", "Enregistrer"]);
		terminal.keys("Down", "Enter");
		await terminal.until(screen => screen.includes("Mémoire enregistrée."), "the saved excerpt notice");

		submit("@memory Quelle priorité ?");
		assert.equal((await dialog("Choisir le budget mémoire")).choices.length, 4);
		terminal.keys("Down", "Down", "Enter");
		assert.deepEqual((await dialog("Choisir un souvenir")).choices, ["Annuler", "priorite"]);
		terminal.keys("Down", "Enter");
		const heading = "Envoyer ces extraits";
		const preview = await reviewPages(heading);
		assert.deepEqual(preview.choices, ["Annuler", "Envoyer avec les extraits"]);
		assert.match(preview.text.join(" "), /"première"/);
		terminal.keys("Down", "Enter");
		await terminal.until(screen => screen.includes("Avec rappel Sepia memory") && screen.includes("priorite"), "a recalled citation");
		submit("Et ensuite ?");
		await terminal.until(screen => screen.includes("Sans rappel Et ensuite ?"), "an ordinary next turn");

		for (const step of ["cancel", "share", "withdraw"]) {
			const stopping = step === "withdraw";
			await open("priorite");
			terminal.keys("Down", "Down", "Enter");
			await checkExcerpt("Extrait enregistré", ["Fermer", "Modifier", "Supprimer", stopping ? "Arrêter le partage" : "Partager avec le projet"]);
			terminal.keys("Down", "Down", "Down", "Enter");
			const review = stopping ? "Arrêter le partage de cet extrait" : "Partager cet extrait";
			await checkExcerpt(review, ["Annuler", stopping ? "Supprimer" : "Enregistrer"]);
			if (step !== "cancel") terminal.keys("Down");
			terminal.keys("Enter");
			await terminal.until(screen => !dialogOn(screen, review) && (step === "cancel" || screen.includes("Mémoire du projet mise à jour.")),
				"the project memory prompt after " + step);
		}

		await open("priorite");
		terminal.keys("Down", "Down", "Enter");
		await checkExcerpt("Extrait enregistré", ["Fermer", "Modifier", "Supprimer", "Partager avec le projet"]);
		terminal.keys("Down", "Down", "Enter");
		await checkExcerpt("Supprimer ce sujet", ["Annuler", "Supprimer"]);
		terminal.keys("Down", "Enter");
		await terminal.until(screen => screen.includes("Sujet supprimé."), "the deletion notice");
		await open();
		terminal.keys("Enter");
		await terminal.until(screen => !dialogOn(screen, title), "the prompt after closing the menu");
	} finally { terminal.close(); }
});
