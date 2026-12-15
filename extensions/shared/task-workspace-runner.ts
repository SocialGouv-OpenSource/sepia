import { TASK_PERMISSIONS, publishedTaskPolicy } from "./task-permissions.ts";
import { ask } from "./dialogs.ts";
import { printable } from "./visible.ts";
/** Explicit operator command. A model cannot mint the host order it consumes. */
import { createHash, randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RpcExtensionUIRequest, RpcExtensionUIResponse } from "@earendil-works/pi-coding-agent";
import { strictBootstrap, strictParent, strictWorker } from "./strict-control.ts";
import { TASK_COMMAND, TASK_STATUS, TASK_OPERATOR, taskSelection, validTaskDefinition, type TaskDefinition } from "./task-workspace-protocol.ts";
import { TeamScope, TEAM_RPC } from "./ultracode-team.ts";
import { resumable, type UltracodeRun, type RunSnapshot } from "./ultracode-run.ts";
import { validCheckpoint } from "./ultracode-recovery.ts";
import type { TaskLaunchPlan } from "../../supervisor/task-orders.ts";
const refused=():never=>{throw new Error("SEPIA_TASK_REFUSED");};
export function installTaskWorkspaces(pi:ExtensionAPI,run:UltracodeRun,options:{ready:(ctx:ExtensionContext)=>boolean;source:(source:RunSnapshot,ctx:ExtensionContext)=>boolean}){
 type Item={plan:TaskLaunchPlan;definition:TaskDefinition};
 let pending:{source:RunSnapshot;generation:number;leaf:string;items:Item[];deadline:number}|undefined;
 let busy=false;
 pi.registerCommand(TASK_COMMAND,{description:"Internal confined-task operator command",handler:async(args,ctx)=>{
  let requestID="";
  try{
   if(!strictWorker()||strictParent()!==null||!options.ready(ctx)||Buffer.byteLength(args)>16384)return refused();
   const request=JSON.parse(args);requestID=request.request;
   if(typeof requestID!=="string"||!/^[a-f0-9-]{36}$/.test(requestID))return refused();
   if(request.op==="prepare"){
    if(busy||Object.keys(request).sort().join(",")!=="op,request,task")return refused();pending=undefined;
    const source=run.snapshot(),leaf=ctx.sessionManager.getLeafId(),generation=run.generation;
    const ids=taskSelection(request.task);
    if(run.active||!source||!ids||!leaf||!options.source(source,ctx)||!resumable(source,source.budget)
      ||source.agents+ids.length>source.budget.agents||!source.taskBoard||source.taskBoard.revision+ids.length>99_000)return refused();
    const tasks=ids.map(id=>{
     const task=source.taskBoard!.tasks.find(t=>t.id===id);
     if(!task||task.status!=="pending"||task.isolation||task.dependsOn.some(dep=>source.taskBoard!.tasks.find(t=>t.id===dep)?.status!=="completed"))return refused();
     return task;
    });
    const bootstrap=await strictBootstrap();
    if(!options.ready(ctx)||run.generation!==generation||ctx.sessionManager.getLeafId()!==leaf||JSON.stringify(run.snapshot())!==JSON.stringify(source))return refused();
    const batch=randomUUID();
    const items=tasks.map(task=>{
     const definition={prompt:`Complete this task in your confined workspace. Report the result and verification.\n\n${task.title}\n${task.detail}`,limitMS:Math.min(3_600_000,Math.floor(source.budget.minutes*60_000-source.elapsedMs))};
     if(!validTaskDefinition(definition))return refused();
     const plan:TaskLaunchPlan={owner:bootstrap.identity,run:batch,task:task.id,claim:randomUUID(),actor:randomUUID(),branch:leaf,generation:generation+1,agent:"general",definition:createHash("sha256").update(JSON.stringify(definition)).digest("hex")};
     return {plan,definition};
    });
    pending={source,generation,leaf,items,deadline:performance.now()+30_000};
    ctx.ui.setStatus(TASK_STATUS,JSON.stringify({request:requestID,ok:true,...items[0],partner:items[1]}));return;
   }
   if(request.op!=="execute"||busy||Object.keys(request).sort().join(",")!=="op,order,plan,request"||typeof request.order!=="string")return refused();
   const selected=pending;pending=undefined;
   if(!selected||JSON.stringify(request.plan)!==JSON.stringify(selected.items[0]!.plan)||selected.deadline<=performance.now())return refused();
   const before=()=>options.ready(ctx)&&!run.active&&run.generation===selected.generation&&ctx.sessionManager.getLeafId()===selected.leaf&&options.source(selected.source,ctx);
   if(!before())return refused();busy=true;
   let cancelled=false,quiescent=false,startSent=false;let stopping:Promise<void>|undefined;
   const items=selected.items,primary=items[0]!,plan=primary.plan,owns=()=>run.generation===plan.generation&&run.snapshot()?.id===plan.run;
   const bridge=async(value:Record<string,unknown>)=>{
    const answer=await ctx.ui.input(TASK_OPERATOR,JSON.stringify({request:requestID,...value}));
    if(answer===undefined||Buffer.byteLength(answer)>64<<10)return refused();return JSON.parse(answer);
   };
   const stop=()=>stopping??=(async()=>{cancelled=true;if(startSent&&!quiescent){
    const receipt=await bridge({op:"cancel"});if(receipt?.stopped!==true)return refused();quiescent=true;
   }})().catch(error=>{if(owns())run.shutdownUnconfirmed();throw error;});
   const current=()=>!cancelled&&options.ready(ctx)&&run.active&&run.generation===plan.generation&&run.snapshot()?.id===plan.run&&ctx.sessionManager.getBranch().some(e=>e.id===selected.leaf);
   const done:Array<()=>void>=[];let completed=false;
   try{
    if(!await run.resume(selected.source,selected.source.budget,before,plan.run))return refused();
    // Claim and publish every actor before attaching or starting either worker.
    const admissions=items.map(({plan})=>{
     const admission=run.reserveIsolatedTask(plan.task,plan.actor,plan.claim,current);if(!admission)return refused();
     return admission;
    });
    const scopes=admissions.map((admission,i)=>{
     done.push(admission.attach(stop));
     return new TeamScope(run,items[i]!.plan.actor,stop,undefined,()=>admission.allowed());
    });
    if(!current()||admissions.some(a=>!a.allowed()))return refused();
    startSent=true;if((await bridge({op:"start",order:request.order,...primary,partner:items[1]})).accepted!==true)return refused();
    const execute=async({plan}:Item,index:number)=>{
     const scope=scopes[index]!,lane=items.length===2?{index}:{};
     let sequence=0;
     while(current()){
     const next=await bridge({op:"next",...lane,sequence:++sequence});
     if(!current())return refused();
     if(next.kind==="waiting")continue;
     if(next.kind==="result"){
      const result=next.result;
      if(!result||typeof result.nativeOK!=="boolean"||!validCheckpoint(result.checkpoint)||result.checkpoint.turn!==1||typeof result.publication!=="string"||!/^[a-f0-9-]{36}$/.test(result.publication))return refused();
      const publication={version:1 as const,plan,publication:result.publication,nativeOK:result.nativeOK,checkpoint:result.checkpoint};
      if(!run.settleIsolatedTask(plan.task,plan.actor,plan.claim,result.checkpoint,result.nativeOK,publication))return refused();
      const successful=result.nativeOK&&result.checkpoint.outcome==="completed"&&!result.checkpoint.truncated&&!!result.checkpoint.text.trim();
      const entry=ctx.sessionManager.getLeafId();
      const receipt={entry,publication:result.publication};
      const recorded=items.length===1||(await bridge({op:"published",index,receipt})).confirmed===true;
      done[index]!();
      return {receipt,successful:successful&&recorded,drained:result.nativeOK};
     }
     if(next.kind!=="question"||typeof next.ticket!=="string"||!next.question)return refused();
     const question=next.question as RpcExtensionUIRequest;
     let response:RpcExtensionUIResponse={type:"extension_ui_response",id:question.id,cancelled:true};
     if(question.method==="input"&&question.title===TASK_PERMISSIONS){
      try{response={type:"extension_ui_response",id:question.id,value:JSON.stringify(publishedTaskPolicy(ctx,JSON.parse(question.placeholder??"null")))};}catch{/* Missing parent policy grants nothing. */}
     }else if(question.method==="input"&&question.title===TEAM_RPC){
      try{const value=JSON.parse(question.placeholder??"");
       if(["probe","tool","result"].includes(value.op))response={type:"extension_ui_response",id:question.id,value:JSON.stringify(await scope.request(value))};
      }catch{/* Invalid budget questions remain cancelled. */}
     }else{
      response=await ask(ctx,async ui=>{
       const cancelled:RpcExtensionUIResponse={type:"extension_ui_response",id:question.id,cancelled:true};if(!current())return cancelled;
       if(items.length===2&&(await bridge({op:"dialog",index,ticket:next.ticket})).active!==true)return cancelled;
       try{
       if(!current())return cancelled;
       const titled=(title:string)=>`[${plan.task}] ${printable(title)}`;
       if(question.method==="select"){const index=await ui.choose(titled(question.title),question.options.map(printable));return index===undefined?cancelled:{type:"extension_ui_response",id:question.id,value:question.options[index]!};}
       if(question.method==="confirm")return {type:"extension_ui_response",id:question.id,confirmed:await ui.confirm(titled(question.title),printable(question.message))};
       if(question.method==="input"){const value=await ui.input(titled(question.title),question.placeholder===undefined?undefined:printable(question.placeholder));return value===undefined?cancelled:{type:"extension_ui_response",id:question.id,value};}
       if(question.method==="editor"){const value=await ui.editor(titled(question.title),question.prefill===undefined?undefined:printable(question.prefill));return value===undefined?cancelled:{type:"extension_ui_response",id:question.id,value};}
       return cancelled;
       }finally{if(items.length===2)await bridge({op:"dismiss",index,ticket:next.ticket});}
      });
     }
     if(!current())return refused();
     await bridge({op:"answer",...lane,sequence:++sequence,ticket:next.ticket,response});
    }
     return refused();
    };
    const results=await Promise.all(items.map(execute));
    quiescent=results.every(r=>r.drained);completed=results.every(r=>r.successful);
    const reply=items.length===1?results[0]!.receipt:{receipts:results.map(r=>r.receipt)};
    ctx.ui.setStatus(TASK_STATUS,JSON.stringify({request:requestID,ok:true,...reply}));
   }finally{try{await stop();}finally{for(const release of done)release();if(owns()&&run.active)run.settled(false,!completed);busy=false;}}
  }catch{ctx.ui.setStatus(TASK_STATUS,JSON.stringify({request:requestID,ok:false}));}
 }});
}
