/** Runs only with synthetic /agent and /run inside the owned test namespace. */
import { createServer } from "node:net";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { installTaskWorkspaces } from "../../extensions/shared/task-workspace-runner.ts";
import { UltracodeRun,DEFAULT_BUDGET } from "../../extensions/shared/ultracode-run.ts";
const scenario=process.argv[2],identity=randomUUID(),server=createServer(socket=>{
 socket.once("data",()=>socket.end(JSON.stringify({type:"event",event:{identity,models:[]}})+"\n"+JSON.stringify({type:"end"})+"\n"));
});server.listen("/run/model.sock");await once(server,"listening");
const run=new UltracodeRun(()=>{},()=>{},()=>0);let shutdown=0;const actualShutdown=run.shutdownUnconfirmed.bind(run);run.shutdownUnconfirmed=()=>{shutdown++;actualShutdown();};
try{
 await run.begin({...DEFAULT_BUDGET,agents:1});run.anchorRequest("request");run.admitTool("create",undefined,"team_tasks");run.tasks("lead",{action:"create",title:"owned task"},"create");run.result("create",false);await run.stop();
 const resume=run.resume.bind(run);
 if(scenario==="resume")run.resume=async()=>false;
 if(scenario==="reserve")run.reserveIsolatedTask=()=>undefined;
 if(scenario==="foreign")run.resume=async(source,budget,authorize)=>{await resume(source,budget,authorize,randomUUID());return false;};
 let command:any;const statuses:any[]=[],calls:string[]=[];
 const ctx:any={sessionManager:{getLeafId:()=>"before",getBranch:()=>[{id:"before"}]},ui:{
  setStatus:(_key:string,text:string)=>statuses.push(JSON.parse(text)),
  input:async(_title:string,text:string)=>{const value=JSON.parse(text);calls.push(value.op);
   if(value.op==="start")return JSON.stringify({accepted:true});
   if(value.op==="next")return JSON.stringify({kind:"result",result:{publication:randomUUID(),nativeOK:false,checkpoint:{turn:1,text:"stopped",truncated:false,outcome:"stopped"}}});
   if(value.op==="cancel")return JSON.stringify({stopped:scenario==="confirmed"});
   throw new Error("unexpected bridge");
  },
 }};
 installTaskWorkspaces({registerCommand:(_name:string,c:any)=>{command=c;}} as any,run,{ready:()=>true,source:()=>true});
 await command.handler(JSON.stringify({op:"prepare",task:"t1",request:randomUUID()}),ctx);const prepared=statuses.at(-1);if(prepared?.ok!==true)throw new Error("preparation failed");
 await command.handler(JSON.stringify({op:"execute",plan:prepared.plan,order:"owned",request:randomUUID()}),ctx);
 const state=run.snapshot();console.log(JSON.stringify({calls,shutdown,status:state?.status,reason:state?.reason,active:run.active}));
}finally{await run.stop();await new Promise<void>(yes=>server.close(()=>yes()));}
