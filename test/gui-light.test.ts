import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { page } from "./fixtures/gui-page.ts";

const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

it("folds empty workshop panels, omits empty badges, and respects a panel deliberately folded or opened", async () => {
	const p = await page();
	const workshop = await p.module("atelier.js") as { retell(): void; tasksAre(lines: string[]): void; openPanel(id: string): void; changesAre(value: {files: number; plus: number; minus: number}): void; sessionStatsAre(value: unknown): void };
	workshop.retell();
	await settled();
	for (const id of ["p-background", "p-todo", "p-changes", "p-context"]) assert.equal(p.element(id).hasAttribute("open"), false, id);
	assert.equal(p.element("chips").children.length, 0);
	assert.equal(p.element("rail-chips").children.length, 0);
	assert.equal(p.element("count-background").textContent, "");
	assert.equal(p.element("count-context").textContent, "");
	workshop.changesAre({files: 2, plus: 3, minus: 1});
	workshop.sessionStatsAre({contextUsage: {percent: 20}});
	await settled();
	assert.equal(p.element("p-changes").hasAttribute("open"), true);
	assert.equal(p.element("p-context").hasAttribute("open"), true);
	assert.equal(p.element("chips").textContent, "2 fichiers20 %");
	workshop.changesAre({files: 0, plus: 0, minus: 0});
	workshop.sessionStatsAre(undefined);
	workshop.tasksAre(["☐ Verify the interface"]);
	await settled();
	assert.equal(p.element("p-todo").hasAttribute("open"), true);
	assert.equal(p.element("chips").textContent, "0/1");
	p.element("h-todo").onclick!();
	// The native details element performs this default action after the summary click.
	p.dom.set(p.element("p-todo"), "open", false);
	workshop.tasksAre(["☑ Verify the interface"]);
	await settled();
	assert.equal(p.element("p-todo").hasAttribute("open"), false);
	workshop.openPanel("p-todo");
	workshop.tasksAre([]);
	await settled();
	assert.equal(p.element("p-todo").hasAttribute("open"), true);
	assert.equal(p.element("chips").children.length, 0);
});

it("keeps session actions in one native disclosure and closes it when changing the session", async () => {
	const p = await page();
	const menu = p.element("session-menu");
	assert.equal(menu !== undefined, true);
	for (const id of ["rename", "fork", "compact", "end"]) assert.equal(menu.contains(p.element(id)), true, id);
	assert.equal(p.element("settings").contains(p.element("model")), true);
	assert.equal(p.element("settings").contains(p.element("level")), true);
	p.dom.set(menu, "open", true);
	const settings = await p.module("settings.js") as { settingsFor(id: string | undefined): void };
	settings.settingsFor("another-thread");
	assert.equal(menu.hasAttribute("open"), false);
	assert.equal(menu.hidden, false);
	p.dom.set(menu, "open", true);
	let stopped = false;
	p.window("keydown", { key: "Escape", target: p.element("message"), preventDefault() {}, stopPropagation() { stopped = true; } });
	assert.equal(stopped, true);
	await settled();
	assert.equal(menu.hasAttribute("open"), false);
	p.dom.set(menu, "open", true);
	p.window("click", { target: p.element("message") });
	assert.equal(menu.hasAttribute("open"), false);
	settings.settingsFor(undefined);
	assert.equal(p.element("session-actions-anchor").hidden, true);
});
