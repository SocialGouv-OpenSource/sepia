import { api } from "/api.js";
import {  $, make } from "/dom.js";
import { button } from "/controls.js";
import { t } from "/i18n.js";
import { selectedThread } from "/threads.js";
import { openPicker, keepPicker } from "/settings.js";
const PHASES = new Map([
 ["reserved", "task.phase.reserved"], ["running", "task.phase.running"], ["reaped", "task.phase.reaped"],
 ["settled", "task.phase.settled"], ["uncertain", "task.phase.uncertain"], ["releasing", "task.phase.releasing"],
 ["archived", "task.phase.archived"], ["deleting", "task.phase.deleting"], ["deleted", "task.phase.deleted"],
]);
const OUTCOMES = new Map([
 ["completed", "task.outcome.completed"], ["failed", "task.outcome.failed"], ["stopped", "task.outcome.stopped"], ["unknown", "task.outcome.unknown"],
]);
const phaseText = value => t(PHASES.get(value) ?? "task.phase.uncertain");
const outcomeText = value => t(OUTCOMES.get(value) ?? "task.outcome.unknown");
const priority = record => ["reserved", "running"].includes(record.phase) ? 0 : 1;
const action = async (thread, value) => (await (await api("tasks/action", { thread, ...value })).json());
export async function showTaskWorkspaces() {
 const thread = selectedThread(); if (thread === undefined) return;
 const answer = await (await api("tasks", { thread })).json(); if (selectedThread() !== thread) return;
 const attempts = (answer.attempts ?? []).filter(record => record.phase !== "deleted").toSorted((a,b)=>priority(a)-priority(b)||b.sequence-a.sequence).slice(0,32);
 openPicker(t("task.title"), attempts.map(record => ({label: `${record.task} · ${phaseText(record.phase)}`, choose: () => inspect(thread, record)})), [t("task.note")]);
 const input = make("input", { "aria-label": t("task.id"), placeholder: "t1", maxlength: "4", autocomplete: "off" });
 const row = make("div", { class: "choices" });row.append(input, button(t("task.launch"), async () => {
  const task = input.value.trim();if(selectedThread() !== thread || !/^t[1-9][0-9]{0,2}$/.test(task))return;
  openPicker(t("task.launchTitle", { task }), [{label: t("task.confirm"),choose:async()=>{
   if(selectedThread()!==thread)return;await action(thread,{action:"launch",task});await showTaskWorkspaces();
  }}], [t("task.launchNote")]);
 }));
 const children=[...$("picker").children];
 $("picker").replaceChildren(...children.slice(0,-1),row,button(t("task.refresh"),showTaskWorkspaces),children.at(-1));
 keepPicker(showTaskWorkspaces);
}
async function inspect(thread, record) {
 const answer=await action(thread,{action:"inspect",id:record.native});if(selectedThread()!==thread)return;
 record=answer.record;
 const reservation=answer.native?.reservations?.find(r=>r.id===(record.archive||record.native));
 const choices=[];
 if(["reserved","running"].includes(record.phase))choices.push({label:t("task.stop"),choose:async()=>{if(selectedThread()!==thread)return;await action(thread,{action:"stop",id:record.native});await showTaskWorkspaces();}});
 const op=["archived","deleting"].includes(record.phase)?"delete-archive":["settled","reaped","uncertain","releasing"].includes(record.phase)?"release":undefined;
 if(op&&reservation?.revision)choices.push({label:t(op==="release"?"task.archive":"task.delete"),choose:()=>{
  openPicker(t(op==="release"?"task.archive":"task.delete"),[{label:t("task.confirm"),choose:async()=>{
   if(selectedThread()!==thread)return;await action(thread,{action:op,id:record.native,revision:reservation.revision,confirm:true});await showTaskWorkspaces();
  }}],[t(op==="release"?"task.archiveNote":"task.deleteNote")]);
 }});
 openPicker(`${record.task} · ${phaseText(answer.record.phase)}`,choices,[t("task.usage",{bytes:reservation?.bytes??0,entries:reservation?.entries??0}),t("task.result",{outcome:outcomeText(answer.record.outcome)}),t("task.publication",{status:t(answer.record.publication==="confirmed"?"task.publication.confirmed":"task.publication.unconfirmed")})]);
 keepPicker(()=>inspect(thread,record));
}
