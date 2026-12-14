import assert from "node:assert/strict";
import { it } from "node:test";
import { TaskPort } from "../supervisor/task-port.ts";
it("operator questions require exact tickets, monotonic sequence and matching response types",async()=>{
 let stopped=0;const port=new TaskPort(()=>true,()=>stopped++);
 const answered=port.ask({type:"extension_ui_request",id:"permission1",method:"select",title:"Allow?",options:["once","deny"]});
 const q=await port.request({op:"next",sequence:1}) as any;
 await assert.rejects(port.request({op:"answer",sequence:2,ticket:"foreign",response:{type:"extension_ui_response",id:"permission1",value:"once"}}));
 await assert.rejects(port.request({op:"answer",sequence:3,ticket:q.ticket,response:{type:"extension_ui_response",id:"permission1",value:"always"}}));
 await assert.rejects(port.request({op:"answer",sequence:4,ticket:q.ticket,response:{type:"extension_ui_response",id:"permission1",confirmed:true}}));
 await assert.rejects(port.request({op:"next",sequence:4}));
 await port.request({op:"answer",sequence:5,ticket:q.ticket,response:{type:"extension_ui_response",id:"permission1",value:"once"}});
 assert.equal((await answered as any).value,"once");port.close();assert.equal(stopped,1);
});
it("operator loss cancels pending questions and stops without waiting for a permission answer",async()=>{
 let stopped=0;const port=new TaskPort(()=>true,()=>stopped++),answer=port.ask({type:"extension_ui_request",id:"p",method:"input",title:"question"});
 port.close();assert.equal((await answer as any).cancelled,true);assert.equal(stopped,1);await assert.rejects(port.request({op:"next",sequence:1}));
 const waiting=new TaskPort(()=>true,()=>stopped++),next=waiting.request({op:"next",sequence:1});waiting.close();await assert.rejects(next);assert.equal(stopped,2);
});
it("operator port bounds pending questions and publishes only the host-supplied result",async()=>{
 let stopped=0;const port=new TaskPort(()=>true,()=>stopped++),promises=[];
 for(let i=0;i<9;i++)promises.push(port.ask({type:"extension_ui_request",id:String(i),method:"input",title:"question"}));
 try {assert.equal(stopped,1);assert.ok((await Promise.all(promises)).every(x=>x&&"cancelled" in x&&x.cancelled));}finally{port.close();}
 const done=new TaskPort(()=>true,()=>{});const pending=done.request({op:"next",sequence:1});const result={nativeOK:false,checkpoint:{outcome:"failed"}};done.settle(result);result.nativeOK=true;
 assert.deepEqual(await pending,{kind:"result",result:{nativeOK:false,checkpoint:{outcome:"failed"}}});done.close();
});
