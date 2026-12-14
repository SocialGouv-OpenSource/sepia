import type { TaskLaunchPlan } from "../../supervisor/task-orders.ts";
import type { AgentCheckpoint } from "./ultracode-recovery.ts";
/** Public bounded data, never a native path, executable, environment or grant. */
export const TASK_COMMAND="sepia-task-workspace";
export const TASK_OPERATOR="sepia-task-operator-v1";
export const TASK_PUBLICATION="sepia-task-publication-v1";
export const TASK_STATUS="sepia-task-workspace-v1";
export interface TaskDefinition { prompt:string;limitMS:number }
export function validTaskDefinition(v:unknown):v is TaskDefinition{
 if(!v||typeof v!=="object"||Array.isArray(v))return false;
 const d=v as TaskDefinition;
 return Object.keys(d).sort().join(",")==="limitMS,prompt"&&typeof d.prompt==="string"&&d.prompt.length>0&&Buffer.byteLength(d.prompt)<=4096
  &&Number.isSafeInteger(d.limitMS)&&d.limitMS>=1&&d.limitMS<=3_600_000;
}

export interface TaskPublication { version:1;plan:TaskLaunchPlan;publication:string;nativeOK:boolean;checkpoint:AgentCheckpoint }
