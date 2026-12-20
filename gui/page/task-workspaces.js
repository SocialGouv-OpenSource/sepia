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
 const input = make("input", { "aria-label": t("task.id"), placeholder: "t1, t2", maxlength: "10", autocomplete: "off" });
 const row = make("div", { class: "choices" });row.append(input, button(t("task.launch"), async () => {
  const ids=input.value.split(",").map(id=>id.trim()),task=ids.join(",");
  if(selectedThread()!==thread||ids.length>2||ids.some(id=>!/^t[1-9][0-9]{0,2}$/.test(id)||Number(id.slice(1))>128)||new Set(ids).size!==ids.length)return;
  openPicker(t(ids.length===2?"task.pairTitle":"task.launchTitle", { task }), [{label: t("task.confirm"),choose:async()=>{
   if(selectedThread()!==thread)return;await action(thread,{action:"launch",task});await showTaskWorkspaces();
  }}], [t(ids.length===2?"task.pairNote":"task.launchNote")]);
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
 if(record.publication==="confirmed"&&record.outcome==="completed"&&["settled","archived"].includes(record.phase)){
  choices.push({label:t("task.review"),choose:()=>review(thread,record)});
 }
 if(["reserved","running"].includes(record.phase))choices.push({label:t("task.stop"),choose:async()=>{if(selectedThread()!==thread)return;await action(thread,{action:"stop",id:record.native});await showTaskWorkspaces();}});
 const op=["archived","deleting"].includes(record.phase)?"delete-archive":["settled","reaped","uncertain","releasing"].includes(record.phase)?"release":undefined;
 if(op&&reservation?.revision&&!(reservation.state==="recovery"&&record.outcome==="completed"))choices.push({label:t(op==="release"?"task.archive":"task.delete"),choose:()=>{
  openPicker(t(op==="release"?"task.archive":"task.delete"),[{label:t("task.confirm"),choose:async()=>{
   if(selectedThread()!==thread)return;await action(thread,{action:op,id:record.native,revision:reservation.revision,confirm:true});await showTaskWorkspaces();
  }}],[t(op==="release"?"task.archiveNote":"task.deleteNote")]);
 }});
 openPicker(`${record.task} · ${phaseText(answer.record.phase)}`,choices,[t("task.usage",{bytes:reservation?.bytes??0,entries:reservation?.entries??0}),t("task.result",{outcome:outcomeText(answer.record.outcome)}),t("task.publication",{status:t(answer.record.publication==="confirmed"?"task.publication.confirmed":"task.publication.unconfirmed")})]);
 keepPicker(()=>inspect(thread,record));
}

// Render task text only through the page's literal builder. The second screen
// freezes the selected IDs and repeats the exact target and paths.
async function review(thread, record) {
 if (selectedThread() !== thread) return;
 const answer = await action(thread, { action:"review", id:record.native });
 if (selectedThread() !== thread) return;
 const selected = new Map();
 const title = t("task.reviewTitle", { task:record.task });
 const refresh = () => review(thread,record);
 const confirm = (op) => {
  if(selectedThread() !== thread) return;
  const rows = answer.changes.filter(row => row.state === op && selected.get(row.id)?.checked);
  if(!rows.length || rows.length > 24) {
   openPicker(title,[{ label:t("task.returnReview"), choose:refresh }],[t("task.selectionLimit")]);return;
  }
  let submitted=false;
  openPicker(t(op==="apply"?"task.applyTitle":"task.undoTitle"),[
   { label:t(op==="apply"?"task.applyConfirm":"task.undoConfirm"), choose:async()=>{
    if(submitted || selectedThread()!==thread)return;
    submitted=true;
    let result;
    try {
     result=await action(thread,{action:op,id:record.native,revision:answer.revision,files:rows.map(r=>r.id),confirm:true});
    } catch {
     // A transport failure can also occur after the host committed the change.
     if(selectedThread()===thread){
      openPicker(title,[{label:t("task.refresh"),choose:refresh}],[t("task.reviewAgain")]);
      keepPicker(refresh);
     }
     return;
    }
    if(selectedThread()!==thread)return;
    const done = rows.filter(r=>result.completed.includes(r.id));
    openPicker(t(result.status==="complete"?"task.applied":"task.partial"),
      [{label:t("task.refresh"),choose:refresh}], [answer.project,...done.map(r=>r.path)]);
    keepPicker(refresh);
   }},
   { label:t("task.returnReview"), choose:refresh },
  ],[t("task.project",{path:answer.project}),...rows.map(row=>op==="apply"&&row.competingTask?t("task.chooseVersion",{path:row.path,task:record.task,other:row.competingTask}):row.path)]);
  keepPicker(refresh);
 };
 const choices=[];
 if(answer.changes.some(r=>r.state==="apply"))choices.push({label:t("task.apply"),choose:()=>confirm("apply")});
 if(answer.changes.some(r=>r.state==="undo"))choices.push({label:t("task.undo"),choose:()=>confirm("undo")});
 choices.push({label:t("task.refresh"),choose:refresh});
 openPicker(title,choices,[t("task.project",{path:answer.project}),t(answer.changes.length?"task.diffNote":"task.noChanges")]);
 const box=make("div",{class:"task-review literal"});
 for(const row of answer.changes){
  const item=make("div",{class:"task-change"});
  const kind=t(row.kind==="add"?"task.add":row.kind==="delete"?"task.remove":"task.modify");
  const caption=make("span",{},row.path?kind+" · "+row.path:"");
  if(row.state==="apply"||row.state==="undo"){
   const label=make("label",{class:"task-select"});
   const input=make("input",{type:"checkbox","aria-label":row.path});
   selected.set(row.id,input);
   label.append(input,caption,make("span",{class:"note"},t(row.state==="undo"?"task.canUndo":row.lastAction==="undo"?"task.undone":"task.pendingChange")));
   item.append(label);
  }else{
   item.append(caption);
   const note=text=>item.append(make("p",{class:"note"},text));
   if(row.state==="blocks"){
    const blocks=row.appliedBlocks.join(", ");
    note(row.blockMode==="merge"?t("task.mergedReceipt",{blocks}):t("task.blockReceipt",{blocks}));
   }else if(row.state==="preview")note(t("task.blockPreview"));
   else note(t(row.state==="conflict"?"task.conflict":row.state==="uncertain"?"task.uncertainChange":"task.blockedChange"));
   if(row.state==="uncertain"&&row.pendingBlocks)note(t("task.pendingBlocks",{blocks:row.pendingBlocks.join(", ")}));
   if(row.recovery)item.append(make("code",{},row.recovery+"/old · "+row.recovery+"/new"));
  }
  if(row.competingTask)item.append(make("p",{class:"note"},t("task.competing",{task:row.competingTask})));
  if(row.diff){
   const diff=make("pre",{class:"diff"});
   const lines=row.diff.split("\n");
   for(let i=0;i<lines.length-1;i++){
    const line=lines[i];
    diff.append(make("span",{class:i<2?"same":line.startsWith("+")?"add":line.startsWith("-")?"del":"same"},line));
   }
   item.append(diff);
  }
  box.append(item);
 }
 const picker=$("picker"),children=[...picker.children];
 picker.replaceChildren(children[0],...children.slice(2,-1),box,children[1],children.at(-1));
 keepPicker(refresh);
}
