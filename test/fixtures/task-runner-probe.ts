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
 const pair=scenario.startsWith("pair");
 await run.begin({...DEFAULT_BUDGET,agents:pair&&scenario!=="pair-budget"?2:1});run.anchorRequest("request");run.admitTool("create",undefined,"team_tasks");run.tasks("lead",{action:"create",title:"owned task"},"create");run.result("create",false);
 if(pair){
  run.admitTool("create2",undefined,"team_tasks");
  run.tasks("lead",{action:"create",title:"second task",dependsOn:scenario==="pair-blocked"?["t1"]:[]},"create2");run.result("create2",false);
 }
 await run.stop();
 const resume=run.resume.bind(run);
 if(scenario==="resume")run.resume=async()=>false;
 if(scenario==="reserve")run.reserveIsolatedTask=()=>undefined;
 if(scenario==="foreign")run.resume=async(source,budget,authorize)=>{await resume(source,budget,authorize,randomUUID());return false;};
 let command:any;const statuses:any[]=[],calls:string[]=[];
 const ctx:any={sessionManager:{getLeafId:()=>"before",getBranch:()=>[{id:"before"}]},ui:{
  setStatus:(_key:string,text:string)=>statuses.push(JSON.parse(text)),
  input:async(_title:string,text:string)=>{const value=JSON.parse(text);calls.push(value.op);
   if(value.op==="start")return JSON.stringify({accepted:true});
   if(pair&&value.op==="next"){
    if(!value.index)await new Promise(yes=>setTimeout(yes,10));
    const stopped=scenario==="pair-stop"&&value.index===0;
    return JSON.stringify({kind:"result",result:{publication:randomUUID(),nativeOK:!stopped,checkpoint:{turn:1,text:"result "+value.index,truncated:false,outcome:stopped?"stopped":"completed"}}});
   }
   if(value.op==="published"){calls.push("ack"+value.index);return JSON.stringify({confirmed:true});}
   if(value.op==="next")return JSON.stringify({kind:"result",result:{publication:randomUUID(),nativeOK:false,checkpoint:{turn:1,text:"stopped",truncated:false,outcome:"stopped"}}});
   if(value.op==="cancel")return JSON.stringify({stopped:scenario==="confirmed"||scenario==="pair-stop"});
   throw new Error("unexpected bridge");
  },
 }};
 installTaskWorkspaces({registerCommand:(_name:string,c:any)=>{command=c;}} as any,run,{ready:()=>true,source:()=>true});
 await command.handler(JSON.stringify({op:"prepare",task:pair?"t1,t2":"t1",request:randomUUID()}),ctx);const prepared=statuses.at(-1);if(prepared?.ok!==true&&!pair)throw new Error("preparation failed");
 if(prepared?.ok===true)await command.handler(JSON.stringify({op:"execute",plan:prepared.plan,order:"owned",request:randomUUID()}),ctx);
 const state=run.snapshot();console.log(JSON.stringify({calls,shutdown,agents:state?.agents,activeAgents:state?.activeAgents,tasks:state?.taskBoard?.tasks.map(t=>t.status),status:state?.status,reason:state?.reason,active:run.active}));
}finally{await run.stop();await new Promise<void>(yes=>server.close(()=>yes()));}
