/** Runs only in the nested test namespace: /project and /agent are synthetic. */
import { existsSync,readFileSync,symlinkSync,unlinkSync,writeFileSync } from "node:fs";
import { load,call } from "../loaded-permissions.ts";
import { TASK_PERMISSIONS } from "../../extensions/shared/task-permissions.ts";
process.env.PI_CODING_AGENT_DIR="/agent";process.env.SEPIA_AGENT_NAME="task-t1";
const scenario=process.argv[2];let policy:any={mode:"default",ask:[],deny:[]};let policies=0,questions=0;
writeFileSync("/project/first.txt","first");writeFileSync("/project/second.txt","second");
if(scenario.startsWith("target"))symlinkSync("first.txt","/project/link");
const loaded=await load("/project","default");const ctx=loaded.ctx() as any;
ctx.ui.input=async(title:string)=>{if(title!==TASK_PERMISSIONS)throw new Error("unexpected bridge");policies++;
 if(scenario==="target-first"&&policies===1||scenario==="target-last"&&policies===2){unlinkSync("/project/link");symlinkSync("second.txt","/project/link");}
 return policy===undefined?undefined:JSON.stringify(policy);
};
if(scenario==="denied")policy={mode:"default",ask:[],deny:["edit(proof.txt)"]};
ctx.ui.select=async(_title:string,options:string[])=>{
 questions++;if(options.some(s=>/session|toujours/i.test(s)))throw new Error("grant escaped attempt");
 if(scenario==="changed")policy={mode:"default",ask:[],deny:["edit(proof.txt)"]};
 if(scenario==="lost")policy=undefined;
 if(scenario==="target"){unlinkSync("/project/link");symlinkSync("second.txt","/project/link");}
 return options.find(s=>s==="Autoriser une fois"||s==="Allow once");
};
const input={path:scenario.startsWith("target")?"/project/link":"/project/proof.txt",content:"written"};
const tool=scenario==="target-first"?"read":"write";
const decision=await call(loaded,tool,input);
if(decision.refused===undefined)await loaded.tools.get(tool)!.execute("owned-call",input,undefined,undefined,ctx);
const modes=["read","edit","write"].map(name=>(loaded.tools.get(name) as any)?.executionMode);
console.log(JSON.stringify({refused:decision.refused,questions,policies,modes,written:existsSync("/project/proof.txt"),first:readFileSync("/project/first.txt","utf8"),second:readFileSync("/project/second.txt","utf8")}));
