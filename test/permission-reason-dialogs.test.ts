import assert from "node:assert/strict";
import { it } from "node:test";
import { DialogQueue, MAX_PENDING_BYTES } from "../gui/dialogs.ts";
import { changeMark } from "../extensions/shared/change.ts";
import { text, textBlock, render, visibleText } from "../extensions/shared/presentation.ts";
import { QUESTION_KEY, presentationLine, questionIn, type QuestionPresentation } from "../extensions/shared/question-presentation.ts";
import { page, type ElementDouble } from "./fixtures/gui-page.ts";

const id = "11111111-2222-4333-8444-555555555555";
const model = "reason.external {rule} ENGLISH MODEL TEXT\nwith a new line";
const reason = text("reason.detail", { reason: text("reason.external"), detail: model });
const title = textBlock(text("dialog.permissionHeading", { reason: visibleText(reason) }), "  $ synthetic-command");
const view = (): QuestionPresentation => ({ id, language: "en", title, head: title, foot: "", options: [{ wire: "Allow once", text: text("dialog.allowOnce") }, { wire: "Deny", text: text("dialog.deny") }] });
const request = () => ({ type: "extension_ui_request", id: "rpc-question", method: "select", title: `${render("en", title)}\n\n${changeMark(id)}`, options: ["Allow once", "Deny"] });
const publish = (queue: DialogQueue, value = view()) => queue.add({ type: "extension_ui_request", method: "setWidget", widgetKey: QUESTION_KEY, widgetLines: [presentationLine(value)!] });
const within = (element: ElementDouble): ElementDouble[] => [element, ...element.children.flatMap(within)];
const settle = () => new Promise(resolve => setTimeout(resolve, 30));

it("keeps a permission question's presentation through language changes and snapshot replay, replying with the original wire choice", async () => {
	const answers: unknown[] = [];
	const queue = new DialogQueue(answer => answers.push(answer), () => {}, () => assert.fail("unexpected refusal"));
	assert.equal(publish(queue), true);
	queue.add(request());
	assert.ok(queue.replay()[0].sepiaPresentation, "the queued question lost its structured reason");
	const p = await page();
	const words = await p.module("words.js") as { useLanguage(language: string): void };
	const dialogs = await p.module("dialogs.js") as { dialogs(queue: unknown[], answer: (value: unknown) => void): void };
	words.useLanguage("en");
	dialogs.dialogs(queue.replay(), answer => queue.answer(answer));
	assert.match(p.element("question").textContent, /Reaches external systems/);
	words.useLanguage("fr");
	assert.match(p.element("question").textContent, /Accède à des systèmes externes/);
	assert.ok(p.element("question").textContent.includes(model.replace("\n", "\u23ce\n    ")), JSON.stringify(p.element("question").textContent));
	assert.doesNotMatch(p.element("question").textContent, /sepia-change/);
	// The replay is the actual queue snapshot, not a separately translated fixture.
	p.snapshot(queue.replay()); await settle();
	assert.match(p.element("question").textContent, /Accède à des systèmes externes/);
	words.useLanguage("en");
	assert.match(p.element("question").textContent, /Reaches external systems/);
	words.useLanguage("fr");
	dialogs.dialogs([], answer => queue.answer(answer));
	dialogs.dialogs(queue.replay(), answer => queue.answer(answer));
	await within(p.element("question")).find(element => element.localName === "button" && element.textContent === "Autoriser une fois")!.onclick!();
	assert.deepEqual(answers, [{ type: "extension_ui_response", id: "rpc-question", value: "Allow once" }]);
	assert.equal(queue.waiting, 0);
	assert.equal(render("en", reason), `Reaches external systems (${model})`);
});

it("accepts presentation only from the reserved channel for the exact next question and unchanged option identities", () => {
	const queue = new DialogQueue(() => {}, () => {}, () => {});
	queue.add({ ...request(), sepiaPresentation: view() });
	assert.equal(queue.replay()[0].sepiaPresentation, undefined);
	queue.cancelAll();
	publish(queue);
	queue.add({ ...request(), id: "wrong", title: `${render("en", title)}\n\n${changeMark("aaaaaaaa-2222-4333-8444-555555555555")}` });
	queue.add(request());
	assert.ok(queue.replay().every(question => question.sepiaPresentation === undefined));
	queue.cancelAll();
	publish(queue); queue.add({ ...request(), title: `another question\n\n${changeMark(id)}` });
	assert.equal(queue.replay()[0].sepiaPresentation, undefined);
	queue.cancelAll();
	publish(queue);
	queue.add({ ...request(), options: ["Deny", "Allow once"] });
	assert.equal(queue.replay()[0].sepiaPresentation, undefined);
	queue.cancelAll();
	publish(queue);
	queue.add({ type: "extension_ui_request", method: "setWidget", widgetKey: QUESTION_KEY, widgetLines: ["invalid"] });
	queue.add(request());
	assert.equal(queue.replay()[0].sepiaPresentation, undefined);
	queue.cancelAll();
	publish(queue); queue.cancelAll(); queue.add(request());
	assert.equal(queue.replay()[0].sepiaPresentation, undefined);
});

it("counts the structured presentation inside the pending-byte bound and releases it on refusal and close", () => {
	const answers: unknown[] = [], refused: unknown[] = [];
	const queue = new DialogQueue(answer => answers.push(answer), () => {}, value => refused.push(value));
	const target = request();
	const bare = Buffer.byteLength(JSON.stringify(target));
	const filler = { type: "extension_ui_request", id: "filler", method: "input", title: "" };
	filler.title = "x".repeat(MAX_PENDING_BYTES - Buffer.byteLength(JSON.stringify(filler)) - bare - 10);
	queue.add(filler);
	publish(queue); queue.add(target);
	assert.equal(queue.waiting, 1);
	assert.equal(refused.length, 1);
	assert.deepEqual(answers, [{ type: "extension_ui_response", id: "rpc-question", cancelled: true }]);
	queue.cancelAll(); queue.add(request());
	assert.equal(queue.replay()[0].sepiaPresentation, undefined);
	queue.close(); publish(queue); queue.add(request());
	assert.equal(queue.waiting, 0);
});

it("rejects malformed, oversized and excessive reserved metadata before retaining it", () => {
 const valid=view();
 const bad:unknown[]=[null,[],{...valid,id:"not-a-uuid"},{...valid,language:"xx"},{...valid,method:"execute"},{...valid,unexpected:1},{...valid,title:undefined},{...valid,message:{key:"not.owned",params:{}}},{...valid,placeholder:{key:"not.owned",params:{}}},{...valid,options:Array(33).fill(valid.options[0])},{...valid,options:[{wire:"a".repeat(128001),text:"choice"}]},{...valid,options:[{wire:"allow",text:{key:"not.owned",params:{}}}]},{...valid,options:[{wire:"allow",text:"choice",extra:1}]},{...valid,title:"漢".repeat(249000),head:"漢".repeat(249000)}];
 for(const value of bad) assert.equal(questionIn([JSON.stringify(value)]),undefined);
 for(const lines of [[],["{}","{}"],["{"],["x".repeat(1500001)]])assert.equal(questionIn(lines),undefined);
 const queue=new DialogQueue(()=>{},()=>{},()=>{});publish(queue);queue.add(request());publish(queue);queue.add(request());queue.answer({type:"extension_ui_response",id:"rpc-question",cancelled:true});queue.add({...request(),id:"later"});assert.equal(queue.replay()[0].sepiaPresentation,undefined,"a duplicate RPC id left metadata to lend later");
});
