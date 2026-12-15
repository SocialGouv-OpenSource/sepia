/** Explicit strict CLI task operations share the GUI's proven command adapter. */
import { join } from "node:path";
import type { Writable } from "node:stream";
import { ThreadChild } from "../gui/child.ts";
import type { SessionController } from "./session-controller.ts";
export interface TaskCLIAction {mode:"tasks";session:string;action:"list"|"launch"|"inspect"|"release"|"delete-archive";id?:string;revision?:string}
export async function startTaskCLI(options:{controller:SessionController;project:string;action:TaskCLIAction;language:"en"|"fr";output:Writable;signal:AbortSignal}):Promise<number>{
 const {controller,project,action}=options,paths=controller.paths(project),file=join(paths.sessions,action.session);
 const invocation=await controller.open(project,["--mode","rpc","--no-mcp"],["--session-dir",paths.sessions,"--session",file],options.language);
 let child:ThreadChild;
 child=new ThreadChild({launch:()=>invocation,cwd:"/",env:{SEPIA_LANGUAGE:options.language},file,emit:record=>{
  // Headless mode cannot answer a new permission question. Refuse it instead of
  // accepting a wider mode or leaving an unattended worker waiting forever.
  if(record.type==="dialogs"&&Array.isArray(record.dialogs))for(const dialog of record.dialogs)if(dialog&&typeof dialog.id==="string")child.dialogs.answer({type:"extension_ui_response",id:dialog.id,cancelled:true});
 }});
 const stop=()=>{void child.stop();};options.signal.addEventListener("abort",stop,{once:true});
 try{
  if(options.signal.aborted)throw new Error("SEPIA_TASK_REFUSED");await child.trust("/opt/sepia/pkg");
  const tasks=controller.tasks(project,file);
  if(action.action==="launch"){
   const launched=await child.taskWorkspace(action.id!,tasks);const result=await launched.finished;
   options.output.write(JSON.stringify(result)+"\n");
   const records=Array.isArray(result.records)?result.records:[result.record];
   return records.length===action.id!.split(",").length&&records.every(record=>record?.outcome==="completed"&&record.phase==="settled"&&record.publication==="confirmed")?0:3;
  }
  if(action.action==="list"){options.output.write(JSON.stringify({version:1,attempts:tasks.list()})+"\n");return 0;}
  const record=tasks.list().find(r=>r.native===action.id);if(!record)throw new Error("SEPIA_TASK_REFUSED");
  const binding={run:record.run,task:record.task,claim:record.claim,actor:record.actor};
  options.output.write(JSON.stringify(await tasks.manage(binding,action.action,action.revision))+"\n");return 0;
 }finally{options.signal.removeEventListener("abort",stop);await child.stop();}
}
