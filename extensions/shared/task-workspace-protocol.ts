import type { TaskLaunchPlan } from "../../supervisor/task-orders.ts";
import type { AgentCheckpoint } from "./ultracode-recovery.ts";
/** Public bounded data, never a native path, executable, environment or grant. */
export const TASK_COMMAND="sepia-task-workspace";
export const TASK_OPERATOR="sepia-task-operator-v1";
export const TASK_PUBLICATION="sepia-task-publication-v1";
export const TASK_STATUS="sepia-task-workspace-v1";
/** Only explicit operator choices, never "next ready" or arbitrary selectors. */
export function taskSelection(value:unknown):string[]|undefined {
 if(typeof value!=="string"||value.length>9)return;
 const ids=value.split(",");
 if(ids.length>2||new Set(ids).size!==ids.length||ids.some(id=>!/^t[1-9][0-9]{0,2}$/.test(id)||Number(id.slice(1))>128))return;
 return ids;
}
export interface TaskDefinition { prompt:string;limitMS:number }
export function validTaskDefinition(v:unknown):v is TaskDefinition{
 if(!v||typeof v!=="object"||Array.isArray(v))return false;
 const d=v as TaskDefinition;
 return Object.keys(d).sort().join(",")==="limitMS,prompt"&&typeof d.prompt==="string"&&d.prompt.length>0&&Buffer.byteLength(d.prompt)<=4096
  &&Number.isSafeInteger(d.limitMS)&&d.limitMS>=1&&d.limitMS<=3_600_000;
}

export interface TaskPublication { version:1;plan:TaskLaunchPlan;publication:string;nativeOK:boolean;checkpoint:AgentCheckpoint }
