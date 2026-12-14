import { isInside, physicalPath } from "../permissions/paths.ts";
import { targetLocation, ruleMatches, pathRuleMatches, type ToolCall, type RuleSet, type PathContext } from "../permissions/rules.ts";
/** The proven task operator carries only tightening permission state. */
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isMode, stricterMode, type Mode } from "./modes.ts";
export const TASK_PERMISSIONS="sepia-task-permissions-v1";
export interface TaskTarget { toolName:"read"|"edit"|"write";paths:string[] }
export interface TaskPolicy { mode:"default"|"plan";ask:string[];deny:string[] }
const key=Symbol.for("sepia.taskPermissionPolicies");
function policies():WeakMap<object,(target:TaskTarget)=>TaskPolicy>{const g=globalThis as any;return g[key]??=new WeakMap();}
export function validTaskPolicy(value:unknown):value is TaskPolicy{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const p=value as TaskPolicy;
 return Object.keys(p).sort().join(",")==="ask,deny,mode"&&(p.mode==="default"||p.mode==="plan")
  &&[p.ask,p.deny].every(rules=>Array.isArray(rules)&&rules.length<=512&&rules.every(rule=>typeof rule==="string"&&rule.length>0&&Buffer.byteLength(rule)<=4096))
  &&Buffer.byteLength(JSON.stringify(value))<=48<<10;
}
export function taskMode(mode:Mode|undefined):"default"|"plan"{return isMode(mode)?stricterMode("default",mode) as "default"|"plan":"plan";}
export function publishTaskPolicy(ctx:ExtensionContext,read:(target:TaskTarget)=>TaskPolicy){policies().set(ctx.sessionManager,read);}
export function publishedTaskPolicy(ctx:ExtensionContext,target:TaskTarget):TaskPolicy{
 if(!validTaskTarget(target))throw new Error("SEPIA_TASK_POLICY_REFUSED");
 const value=policies().get(ctx.sessionManager)?.(target);if(!validTaskPolicy(value))throw new Error("SEPIA_TASK_POLICY_REFUSED");return structuredClone(value);
}
export async function followedTaskPolicy(ctx:Pick<ExtensionContext,"ui">,target:TaskTarget):Promise<TaskPolicy>{
 if(!validTaskTarget(target))throw new Error("SEPIA_TASK_POLICY_REFUSED");
 const text=await ctx.ui.input(TASK_PERMISSIONS,JSON.stringify(target));
 if(typeof text!=="string"||Buffer.byteLength(text)>48<<10)throw new Error("SEPIA_TASK_POLICY_REFUSED");
 const value:unknown=JSON.parse(text);if(!validTaskPolicy(value))throw new Error("SEPIA_TASK_POLICY_REFUSED");return value;
}

/** Both spellings are checked in the lead and in the task projection. This
 * preserves restrictions on lead-only aliases without treating its files as the
 * task's files or handing any allow decision back. */
export function validTaskTarget(value:unknown):value is TaskTarget{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const t=value as TaskTarget;return Object.keys(t).sort().join(",")==="paths,toolName"&&["read","edit","write"].includes(t.toolName)
  &&Array.isArray(t.paths)&&t.paths.length>=1&&t.paths.length<=2&&t.paths.every(p=>typeof p==="string"&&(p==="/project"||p.startsWith("/project/"))&&Buffer.byteLength(p)<=4096&&!p.includes("\0")&&!p.split("/").some(c=>c==="."||c===".."));
}
export function taskFileTarget(call:ToolCall,cwd:string,home:string):TaskTarget|undefined{
 if(cwd!=="/project"||!["read","edit","write"].includes(call.toolName)||typeof call.input.path!=="string"||call.input.path.includes("\0"))return;
 try{const location=targetLocation(call,cwd,home);if(!location||!isInside(location,["/project"]))return;
  const target={toolName:call.toolName,paths:[...new Set([location.lexical,location.physical!])]};return validTaskTarget(target)?target:undefined;
 }catch{return;}
}
export function taskFileCall(call:ToolCall,cwd:string,home:string):boolean{return taskFileTarget(call,cwd,home)!==undefined;}

export function restrictTaskPolicy(mode:Mode|undefined,rules:Pick<RuleSet,"ask"|"deny">,context:PathContext,target:TaskTarget):TaskPolicy{
 const restrictions=(kind:"ask"|"deny")=>{
  const hit=target.paths.some(path=>rules[kind].some(rule=>{
   if(["read","edit","write"].includes(rule.tool)){
    if(rule.tool==="read"?kind!=="deny"&&target.toolName!=="read":target.toolName==="read")return false;
    return rule.pattern===undefined||pathRuleMatches(rule.pattern,{lexical:path,physical:physicalPath(path,{self:true}),makesFolders:target.toolName!=="read"},{...context,foldersMayAppear:true,freshPatterns:true},false);
   }
   return ruleMatches(rule,{toolName:target.toolName,input:{path}},{...context,foldersMayAppear:true,freshPatterns:true},kind);
  }));
  return [...rules[kind].map(r=>r.raw),...(hit?[target.toolName]:[])];
 };
 return {mode:taskMode(mode),ask:restrictions("ask"),deny:restrictions("deny")};
}
