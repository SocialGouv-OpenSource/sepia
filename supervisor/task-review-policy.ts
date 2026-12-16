/** Trusted operator policy. Never ask a worker to grant access to host files. */
import { createHash } from "node:crypto";
import { dirname, join, normalize } from "node:path";
import { parseUserConfig, userConfigPath, projectConfigPath } from "../extensions/permissions/config.ts";
import { parseRules, ruleMatches } from "../extensions/permissions/rules.ts";
import { readRegularBytes, withNoLeaseWait } from "../extensions/shared/regular-file.ts";

const refuse = ():never => { throw new Error("SEPIA_TASK_POLICY_REFUSED"); };
const digest = (raw:Uint8Array|string) => createHash("sha256").update(raw).digest("hex");

function layer(file:string, user=false, required=false) {
 const result = readRegularBytes(file, 1<<20, {follow:false,authorize:actual=>actual===file});
 if ("missing" in result && !required) return {digest:"absent", deny:[], ask:[], plan:false};
 if (!("bytes" in result)) return refuse();
 // Compute the digest of the parsed bytes, without reopening a mutable path.
 const raw = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(result.bytes));
 if (!raw || typeof raw!=="object" || Array.isArray(raw)) return refuse();
 const config = parseUserConfig(user ? raw : {deny:raw.deny,ask:raw.ask}, file);
 return {digest:digest(result.bytes),deny:config.deny,ask:config.ask,plan:user && config.defaultMode==="plan"};
}

export function reviewAccess(vault:string, project:string, slot:string, changes:unknown[]) {
 const task=join(vault,slot.includes(".")?"archives":"slots",slot,"control/workspace");
 const roots=[project,join(vault,"slots",digest(project),"control/workspace/current"),join(task,"baseline"),join(task,"current")];
 return evaluate(vault,project,roots,changes,false);
}

// Only the private controller supplies candidate names. A grant for a file
// never implicitly grants creation of its missing ancestors.
export function checkpointAccess(vault:string,project:string,id:string,paths:string[]) {
 const root=join(vault,"slots",id,"control/workspace");
 const roots=[project,join(root,"current"),join(root,"previous")];
 const names=new Set<string>();
 for(const path of paths){
  if(typeof path!=="string"||!path||path.startsWith("/")||normalize(path)!==path||path.split("/").some(part=>!part||part.startsWith(".")))return refuse();
  for(let name=path;name!==".";name=dirname(name))names.add(name);
 }
 return evaluate(vault,project,roots,[...names].sort().map(path=>({path,id:path})),true);
}

function evaluate(vault:string,project:string,roots:string[],changes:unknown[],checkpoint:boolean) {
 try {
  return withNoLeaseWait(()=>{
   const data=dirname(vault);
   const sources=[layer(userConfigPath(join(data,"agent")),true),...roots.map(root=>layer(projectConfigPath(root,".pi")))];
   const shipped=layer(join(import.meta.dirname,"../config/permissions.json"),false,true);
   const rules=[...sources,shipped];
   // A review is an explicit operator request. Ask-before-read files stay
   // hidden. A write always requires a second, file-specific confirmation.
   const deny=parseRules(rules.flatMap(s=>s.deny)), ask=parseRules(rules.flatMap(s=>s.ask));
   if (deny.length+ask.length>2048) return refuse();
   const Allowed:string[]=[];
   for (const change of changes) {
    if (!change || typeof change!=="object" || !("id" in change) || !("path" in change)
        || typeof change.id!=="string" || (!checkpoint && !/^[a-f0-9]{64}$/.test(change.id)) || typeof change.path!=="string") return refuse();
    const name=change.path;
    if (name.length>512 || !name || normalize(name)!==name || name.startsWith("/") || name.split("/").some(part=>part.startsWith("."))) continue;
    if (sources.some(s=>s.plan)) continue;
    const destination=join(project,name);
    if([vault,join(data,"agent"),join(data,"stores")].some(root=>destination===root||destination.startsWith(root+"/")))continue;
    const restricted=[project,"/project"].some(cwd=>{
     const context={cwd,home:cwd==="/project"?"/home/worker":data,ruleBase:cwd,freshPatterns:true,foldersMayAppear:true};
     const input={path:join(cwd,name)};
     return ask.some(rule=>ruleMatches(rule,{toolName:"read",input},context,"ask"))
       || ["read","edit","write"].some(toolName=>deny.some(rule=>ruleMatches(rule,{toolName,input},context,"deny")));
    });
    if (!restricted) Allowed.push(change.id);
   }
   return {Digests:sources.map(s=>s.digest),Allowed};
  });
 } catch {return refuse();}
}
