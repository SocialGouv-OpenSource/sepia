/** Verify the fixed execution result in the mapped, durable transcript. */
import { readRegularBytes, withNoLeaseWait } from "../extensions/shared/regular-file.ts";
import type { TaskLaunchPlan } from "./task-orders.ts";
import type { TaskResult } from "./task-worker.ts";
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function taskPublication(file:string,plan:TaskLaunchPlan,result:TaskResult,publication:string,entry:unknown):boolean{
 if(typeof entry!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(entry))return false;
 const read=withNoLeaseWait(()=>readRegularBytes(file,8<<20,{follow:false,tail:true}));
 if(!("bytes" in read)||!read.bytes.length||read.bytes.at(-1)!==10)return false;
 const lines=read.bytes.toString("utf8").split("\n");if(read.from)lines.shift();lines.pop();if(lines.length>10000)return false;
 const entries=new Map<string,Record<string,unknown>>();
 try{for(const line of lines){const row:unknown=JSON.parse(line);if(!object(row))return false;if(row.type==="session")continue;
  if(typeof row.id!=="string"||entries.has(row.id))return false;entries.set(row.id,row);}}
 catch{return false;}
 const receipt=entries.get(entry);
 if(!receipt||receipt.type!=="custom"||receipt.customType!=="sepia-ultracode-run-v1"||!object(receipt.data)||receipt.data.id!==plan.run
  ||!same(receipt.data.taskPublication,{version:1,plan,publication,...result}))return false;
 const data=receipt.data;
 if(!Array.isArray(data.taskDelta)||!Array.isArray(data.teamDelta)||data.taskDelta.length!==1||data.teamDelta.length!==1)return false;
 const task=data.taskDelta[0],member=data.teamDelta[0];
 const completed=result.nativeOK&&result.checkpoint.outcome==="completed"&&!result.checkpoint.truncated&&!!result.checkpoint.text.trim();
 if(!object(task)||!object(member)||task.id!==plan.task||member.id!==plan.actor||task.owner!==plan.actor||task.claim!==plan.claim||!same(task.isolation,{run:plan.run,actor:plan.actor,claim:plan.claim})
  ||task.status!==(completed?"completed":"interrupted")||task.result!==(completed?result.checkpoint.text.trim().slice(0,512):undefined)
  ||member.status!==(result.nativeOK?result.checkpoint.outcome:"interrupted")
  ||!same(member.checkpoint,{...result.checkpoint,outcome:result.nativeOK?result.checkpoint.outcome:"failed"}))return false;
 let at:Record<string,unknown>|undefined=receipt;const seen=new Set<string>();
 while(at){if(at.id===plan.branch)return true;if(typeof at.id!=="string"||seen.has(at.id))return false;seen.add(at.id);at=entries.get(String(at.parentId));}
 return false;
}
