/** The supervisor alone owns the worker RPC, prompt and execution verdict. */
import { AgentProcess, loadedPermissions } from "../extensions/subagents/runner.ts";
import { TaskTransport } from "../extensions/shared/task-transport.ts";
import { TEAM_COMMAND } from "../extensions/shared/ultracode-team.ts";
import { recoveryText, type AgentCheckpoint } from "../extensions/shared/ultracode-recovery.ts";
import type { TaskPort } from "./task-port.ts";
export interface TaskResult { nativeOK:boolean; checkpoint:AgentCheckpoint }
/** Both workers must answer through their private channels before either
 * receives the task. Native queue acknowledgements alone prove no readiness. */
export function pairedReadiness(){
 const gate=Promise.withResolvers<void>();
 void gate.promise.catch(()=>{});
 const checks:Array<()=>boolean>=[];
 return {
  ready:(current:()=>boolean)=>{
   checks.push(current);
   if(checks.length===2){
    if(checks.every(check=>check()))gate.resolve();
    else gate.reject(new Error("SEPIA_TASK_REFUSED"));
   }
   return gate.promise;
  },
  failed:()=>gate.reject(new Error("SEPIA_TASK_REFUSED")),
 };
}
export class TaskWorker {
 readonly #process:AgentProcess;readonly #transport:TaskTransport;readonly #current:()=>boolean;
 readonly result:Promise<TaskResult>;
 #output="";#skipped=false;#settled=false;#failed=false;#aborted=false;#prompted=false;#accepted=false;#terminal=false;#cancelled=false;
 constructor(transport:TaskTransport,port:TaskPort,current:()=>boolean){
  this.#transport=transport;this.#current=current;
  let finish!:(result:TaskResult)=>void;this.result=new Promise(yes=>{finish=yes;});
  this.#process=new AgentProcess({cwd:"/project",env:{},args:[],transport:()=>transport.child(),
   onMessage:message=>{if(message.role!=="assistant")return;if(!this.#prompted||!["stop","toolUse"].includes(message.stopReason)){this.#failed=true;return;}
    if(message.stopReason!=="stop")return;if(this.#terminal){this.#failed=true;return;}this.#terminal=true;
    for(const part of message.content)if(part.type==="text"){this.#output+=part.text;if(this.#output.length>32768){this.#output=this.#output.slice(0,32768);this.#skipped=true;}}},
   onRecordSkipped:()=>{this.#skipped=true;},
   onSettled:aborted=>{if(this.#settled||!this.#prompted)this.#failed=true;this.#settled=true;this.#aborted=aborted;void this.#process.stop(10_000);},
   onUiRequest:question=>port.ask(question),
   onExit:exit=>{
    const text=recoveryText(this.#output),nativeOK=transport.receivedNative&&transport.nativeOK&&exit.code===0&&exit.signal===null;
    const completed=nativeOK&&this.#current()&&this.#prompted&&this.#accepted&&this.#terminal&&this.#settled&&!this.#failed&&!this.#aborted&&!this.#cancelled&&!this.#skipped&&!text.truncated&&!!text.text.trim();
    const outcome=completed?"completed":this.#aborted||this.#cancelled?"stopped":"failed";
    finish({nativeOK,checkpoint:{turn:1,...text,outcome,truncated:text.truncated||this.#skipped}});
   }});
 }
 start(){this.#process.start();}
 async prompt(model:string,prompt:string,gate?:ReturnType<typeof pairedReadiness>){
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{await Promise.race([(async()=>{
   const commands=await this.#process.commands();
   if(!loadedPermissions(commands,"/opt/sepia/pkg")||!commands.some(c=>c.name===TEAM_COMMAND)||await this.#process.model()!==model||!this.#current()||this.#cancelled)throw new Error("SEPIA_TASK_REFUSED");
   if(gate){
    const live=()=>this.#current()&&!this.#cancelled&&!this.#transport.receivedNative&&!this.#settled;
    await gate.ready(live);
    if(!live())throw new Error("SEPIA_TASK_REFUSED");
   }
   this.#prompted=true;if(!(await this.#process.prompt(prompt)).started)throw new Error("SEPIA_TASK_REFUSED");this.#accepted=true;
  })(),new Promise<never>((_,no)=>{timer=setTimeout(()=>no(new Error("SEPIA_TASK_REFUSED")),15_000);})]);}
  catch(error){gate?.failed();this.#failed=true;this.stop();throw error;}finally{clearTimeout(timer);}
 }
 stop(){this.#cancelled=true;this.#transport.kill();}
 lost(){this.#cancelled=true;this.#transport.fail();}
}
