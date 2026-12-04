import assert from "node:assert/strict";
import { it } from "node:test";
import * as path from "node:path";
import { call, files, load, place, type Handler } from "./loaded-permissions.ts";
import { QUESTION_KEY, questionIn, matchesQuestion } from "../extensions/shared/question-presentation.ts";
import { render } from "../extensions/shared/presentation.ts";

it("keeps auto-mode judge confirmation structured for explicit and absent judges", async () => {
 const kept = { language: process.env.SEPIA_LANGUAGE, gui: process.env.SEPIA_GUI_HOST };
 try {
  process.env.SEPIA_GUI_HOST = "1"; process.env.SEPIA_LANGUAGE = "en";
  for (const startup of [false, true]) for (const models of [[], ["synthetic/judge"]]) {
   const fixture = place();
   files(fixture.agentDir, {"sepia/permissions.json": JSON.stringify({classifier: {models, useSessionModel: false}})});
   const loaded = await load(fixture.project, startup ? "auto" : "default");
   const ctx = loaded.ctx() as {ui: {confirm: (title: string, message: string) => Promise<boolean>}};
   let confirmed = 0;
   ctx.ui.confirm = async (title, message) => {
    confirmed++;
    const sent = loaded.seen.filter(event => "widget" in event && event.widget === QUESTION_KEY && event.lines !== undefined).at(-1);
    assert.ok(sent && "lines" in sent);
    const view = questionIn(sent.lines); assert.ok(view);
    assert.equal(matchesQuestion({method:"confirm", title, message}, view), true);
    assert.equal(render("en", view.title), "Enable auto mode?");
    assert.equal(render("fr", view.title), "Activer le mode auto ?");
    assert.ok(view.message);
    assert.match(render("fr", view.message), /Les actions qui exigent une décision/);
    assert.ok(render("fr", view.message).includes(models.length ? "synthetic/judge" : "Aucun classifieur configuré"));
    return false;
   };
   if (startup) await loaded.handlers.get("before_agent_start")!({prompt:"synthetic",systemPromptOptions:{sections:{},contextFiles:[]}}, ctx);
   else await loaded.commands.get("permissions")!("auto", ctx);
   assert.equal(confirmed, 1);
  }
 } finally {
  if (kept.language === undefined) delete process.env.SEPIA_LANGUAGE; else process.env.SEPIA_LANGUAGE = kept.language;
  if (kept.gui === undefined) delete process.env.SEPIA_GUI_HOST; else process.env.SEPIA_GUI_HOST = kept.gui;
 }
});

it("the real permission handler shows its owned reason in EN or FR, publishes the matching presentation and leaves model refusals in English", async () => {
	const kept = { language: process.env.SEPIA_LANGUAGE, gui: process.env.SEPIA_GUI_HOST };
	try {
		process.env.SEPIA_GUI_HOST = "1";
		for (const language of ["en", "fr"]) {
			process.env.SEPIA_LANGUAGE = language;
			const fixture = place(); files(fixture.root, { "outside.txt": "synthetic" });
			const loaded = await load(fixture.project, "default", { answer: (_title, options) => options.find(option => option === "Deny" || option === "Refuser")! });
			const result = await call(loaded, "read", { path: path.join(fixture.root, "outside.txt") });
			assert.ok(result.asked?.includes(language === "fr" ? "Lit en dehors de l’espace de travail" : "Reads outside the workspace"), result.asked ?? "no question");
			assert.equal(result.refused, "The user refused this action. Do not retry it; ask what they would prefer.");
			const sent = loaded.seen.find(event => "widget" in event && event.widget === QUESTION_KEY && event.lines !== undefined);
			assert.ok(sent && "lines" in sent);
			const view = questionIn(sent.lines)!;
			assert.ok(view);
			const dialog = loaded.dialogs.at(-1)!;
			assert.equal(matchesQuestion({ method: "select", ...dialog }, view), true);
			assert.match(render("fr", view.title), /Lit en dehors de l’espace de travail/);
			assert.match(render("en", view.title), /Reads outside the workspace/);
			assert.ok(loaded.seen.some(event => "widget" in event && event.widget === QUESTION_KEY && event.lines === undefined));
			const noUi = { ...(loaded.ctx() as object), hasUI: false };
			const refused = await (loaded.handlers.get("tool_call") as Handler)({ toolName: "read", toolCallId: "no-ui", input: { path: path.join(fixture.root, "outside.txt") } }, noUi) as { reason: string };
			assert.equal(refused.reason, "Reads outside the workspace. This needs the user's approval and no interactive session is attached.");
		}
	} finally {
		if (kept.language === undefined) delete process.env.SEPIA_LANGUAGE; else process.env.SEPIA_LANGUAGE = kept.language;
		if (kept.gui === undefined) delete process.env.SEPIA_GUI_HOST; else process.env.SEPIA_GUI_HOST = kept.gui;
	}
});
