import assert from "node:assert/strict";
import {it} from "node:test";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {createServer} from "node:http";
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync,statSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
const sleep=(n:number)=>new Promise(resolve=>setTimeout(resolve,n));
// This cumulative scenario includes multilingual indexing, edits and several session restarts.
// Keep per-step waits bounded; allow their total to finish under the qualification's two-CPU quota.
it('strict public GUI switches profile and delegates nested agents through host consent', {timeout:300000}, async t=>{
 const binary=process.env.SEPIA_TEST_PUBLIC_CARRIER;
 if(!binary||!process.env.SEPIA_TEST_CGROUP){t.skip('requires strict binary and owned cgroup');return;}
 const root=mkdtempSync(join(tmpdir(),'sepia-strict-delegation-')),data=join(root,'data/sepia'),project=join(root,'project');
 for(const d of [project,join(data,'agent')])mkdirSync(d,{recursive:true,mode:0o700});
 writeFileSync(join(project,'seed.txt'),'strict selected workspace');
 for(const [name,text] of Object.entries({'value.ts':'export const answer = 42;\nexport function leaf() { return 1; }\nexport function branch() { return leaf(); }\n','other.ts':'import {answer} from "./value";\nexport const sibling=answer;\n','use.ts':'import { answer, branch } from "./value";\nconsole.log(answer);\nexport function root() { return branch(); }\n','broken.ts':'export const wrong: number = "broken";\n','secret.ts':'export const secret = "SYNTHETIC_LSP_DENIED";\n'}))writeFileSync(join(project,name),text);
 for(const [name,text] of Object.entries({'value.py':'answer: int = 42\n','use.py':'from value import answer\nresult = answer\n','backend/go.mod':'module example.test/app\n\ngo 1.26\n','backend/fix.go':'package main\nimport "fmt"\nvar Fix = 1\n','backend/main.go':'package main\nimport "example.test/app/value"\nvar Result = value.Answer\n','backend/value/value.go':'package value\nconst Answer = 42\n'})){mkdirSync(join(project,name,'..'),{recursive:true});writeFileSync(join(project,name),text);}
 mkdirSync(join(project,'.pi/sepia'),{recursive:true});writeFileSync(join(project,'.pi/sepia/permissions.json'),JSON.stringify({deny:['Read(**/secret.ts)']}));
 let languageWorker=0,languageBudget=false;

 let phase='nested',teamStep=0,heldProvider=false,heldClosed=false;
 const progress=setInterval(()=>console.log('strict phase: '+phase),10000);t.after(()=>clearInterval(progress));
 let sampledBudget=false,oomKills=0;
 const counts:Record<string,number>={},requests:any[]=[],errors:string[]=[],events:any[]=[],memory:any[]=[];
 const group=join(process.env.SEPIA_TEST_CGROUP!,'product-'+createHash('sha256').update(project).digest('hex'));
 const sampler=setInterval(()=>{for(const name of readdirSync(process.env.SEPIA_TEST_CGROUP!))if(name.startsWith('language-')){try{languageBudget ||= readFileSync(join(process.env.SEPIA_TEST_CGROUP!,name,'memory.max'),'utf8').trim()==='536870912';}catch{}}try{sampledBudget=readFileSync(join(group,'memory.max'),'utf8').trim()==='2147483648';oomKills=Math.max(oomKills,Number(readFileSync(join(group,'memory.events'),'utf8').match(/^oom_kill (\d+)$/m)?.[1]??0));memory.push({events:readFileSync(join(group,'memory.events'),'utf8'),current:readFileSync(join(group,'memory.current'),'utf8').trim(),peak:readFileSync(join(group,'memory.peak'),'utf8').trim()});if(memory.length>12)memory.shift();}catch{}},25);t.after(()=>clearInterval(sampler));
 const http=createServer((req,res)=>{let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{try{
  assert.equal(req.headers.authorization,'Bearer SYNTHETIC_STRICT_KEY');
  const body=JSON.parse(raw);requests.push(body);const turn=counts[body.model]=(counts[body.model]??0)+1;
  assert.ok(body.messages.some((m:any)=>m.role==='system'),'system context lost');
  assert.ok(body.tools.some((x:any)=>x.function.name===(body.model==='grand'||phase==='language'&&body.model==='worker'?'read':phase==='scheduler'&&body.model==='worker'?'team_tasks':'agent')),'tool schemas lost');
  let tool:any,text='';
  if(phase==='language'){
   assert.ok(body.tools.some((x:any)=>x.function.name==='lsp'),'LSP tool missing');
   assert.doesNotMatch(JSON.stringify(body.messages),/SYNTHETIC_LSP_DENIED/);
   for(const name of readdirSync(process.env.SEPIA_TEST_CGROUP!))if(name.startsWith('language-')){try{languageBudget ||= readFileSync(join(process.env.SEPIA_TEST_CGROUP!,name,'memory.max'),'utf8').trim()==='536870912';}catch{}}
  }
  if((phase==='revoke'||phase==='ultra-stop'||phase==='recovery-stop')&&body.model==='worker'){
   heldProvider=true;res.on('close',()=>{heldClosed=true;});res.writeHead(200,{'content-type':'text/event-stream'});
   res.write('data: '+JSON.stringify({id:'held',object:'chat.completion.chunk',created:1,model:'worker',choices:[{index:0,delta:{role:'assistant'},finish_reason:null}]})+'\n\n');return;
  }
  if(phase==='durable'&&body.model==='alternate'){
   const step=++teamStep;
   if(step===1)tool={name:'agent',arguments:{agent:'general',name:'durableReader',task:'Send the strict durable finding',profile:'Peer'}};
   else if(step===2)tool={name:'team_messages',arguments:{}};
   else {assert.match(JSON.stringify(body.messages),/strict durable finding/);assert.match(JSON.stringify([...body.messages].reverse().find((m:any)=>m.role==='tool')?.content),/received/);text='strict durable messaging result';}
  }else if(phase==='durable'&&body.model==='worker'){
   if(!body.messages.some((m:any)=>m.role==='tool'))tool={name:'send_message',arguments:{to:'lead',message:'strict durable finding'}};
   else text='strict durable sender result';
  }else if(phase==='semantic'&&body.model==='alternate'){
   const step=++teamStep,content=[...body.messages].reverse().find((m:any)=>m.role==='tool')?.content;
   const rawText=typeof content==='string'?content:Array.isArray(content)?content.map((c:any)=>c.text??'').join(''):'';
   const value=step>1&&![6,7,8,11,15].includes(step)?JSON.parse(rawText):undefined;
   if(step===1)tool={name:'lsp',arguments:{action:'index'}};
   else if(step===2){if(!value.complete){teamStep--;tool={name:'lsp',arguments:{action:'index',cursor:value.cursor}};}else{assert.equal(value.files,9);tool={name:'lsp',arguments:{action:'indexed_symbols',query:'answer'}};}}
   else if(step===3){assert.ok(value.total>=2);tool={name:'lsp',arguments:{action:'indexed_references',path:'use.ts',line:1,character:14}};}
   else if(step===4){assert.match(rawText,/other.ts/);tool={name:'lsp',arguments:{action:'rename',path:'value.ts',line:0,character:14,newName:'renamed'}};}
   else if(step===5){assert.equal(value.complete,true);assert.equal(value.files.length,3);tool={name:'codemode',arguments:{code:'return await tools.lsp_apply('+JSON.stringify({proposal:value.proposal})+')'}};}
   else if(step===6){assert.match(rawText,/'completed'|"completed"/);assert.doesNotMatch(rawText,/complete.*false/);tool={name:'read',arguments:{path:'other.ts'}};}
   else if(step===7){assert.match(rawText,/sibling=renamed/);tool={name:'lsp',arguments:{action:'indexed_symbols',query:'answer'}};}
   else if(step===8){assert.match(rawText,/could not complete/);tool={name:'lsp',arguments:{action:'formatting',path:'backend/main.go'}};}
   else if(step===9){assert.equal(value.files.length,1);tool={name:'lsp_apply',arguments:{proposal:value.proposal}};}
   else if(step===10){assert.equal(value.complete,true);tool={name:'read',arguments:{path:'backend/main.go'}};}
   else if(step===11){assert.match(rawText,/value.Answer/);tool={name:'lsp',arguments:{action:'code_actions',path:'backend/main.go',line:2,character:0}};}
   else if(step===12){assert.deepEqual(value.actions,[]);tool={name:'lsp',arguments:{action:'code_actions',path:'backend/fix.go',line:1,character:0}};}
   else if(step===13){assert.ok(value.actions.length>0);tool={name:'lsp_apply',arguments:{proposal:value.actions[0].proposal}};}
   else if(step===14){assert.equal(value.complete,true);tool={name:'read',arguments:{path:'backend/fix.go'}};}
   else{assert.doesNotMatch(rawText,/fmt/);assert.match(rawText,/var Fix = 1/);text='strict semantic edits result';}
  }else if(phase==='graph'&&body.model==='alternate'){
   const step=++teamStep,last=[...body.messages].reverse().find((m:any)=>m.role==='tool')?.content;
   const rawText=typeof last==='string'?last:Array.isArray(last)?last.map((c:any)=>c.text??'').join(''):'';let value:any;try{value=JSON.parse(rawText);}catch{value={};}
   if(step===1)tool={name:'lsp',arguments:{action:'index'}};
   else if(step===2){if(!value.complete){teamStep--;tool={name:'lsp',arguments:{action:'index',cursor:value.cursor}};}else{assert.equal(value.files,9);assert.equal(Object.hasOwn(value,'persisted'),false);tool={name:'lsp',arguments:{action:'indexed_incoming_calls',path:'value.ts',line:2,character:18}};}}
   else if(step===3){assert.match(rawText,/root/);assert.match(rawText,/use.ts/);assert.equal(Object.hasOwn(value,'cache'),false);tool={name:'codemode',arguments:{code:'return await tools.lsp({action:"indexed_outgoing_calls",path:"value.ts",line:2,character:18})'}};}
   else if(step===4){assert.match(rawText,/leaf/);tool={name:'lsp',arguments:{action:'call_graph'}};}
   else if(step===5){assert.ok(value.total>0);assert.ok(Array.isArray(value.items));tool={name:'lsp',arguments:{action:'indexed_incoming_calls',path:'secret.ts',line:0,character:14}};}
   else{assert.match(rawText,/could not complete/);assert.doesNotMatch(rawText,/SYNTHETIC_LSP_DENIED/);text='strict persistent graph result';}
  }else if(phase==='hierarchy'&&body.model==='alternate'){
   const step=++teamStep,last=JSON.stringify([...body.messages].reverse().find((m:any)=>m.role==='tool')?.content);
   if(step===1)tool={name:'codemode',arguments:{code:'return await tools.lsp({action:"outgoing_calls",path:"value.ts",line:2,character:18})'}};
   else if(step===2){assert.match(last,/leaf/);assert.match(last,/fromRanges/);tool={name:'lsp',arguments:{action:'incoming_calls',path:'value.ts',line:2,character:18,include:['use.ts']}};}
   else if(step===3){assert.match(last,/root/);assert.match(last,/use.ts/);tool={name:'lsp',arguments:{action:'incoming_calls',path:'secret.ts',line:0,character:14}};}
   else{assert.match(last,/could not complete/);assert.doesNotMatch(last,/SYNTHETIC_LSP_DENIED/);text='strict call hierarchy result';}
  }else if(phase==='language'&&body.model==='alternate'){
   const step=++teamStep,last=JSON.stringify([...body.messages].reverse().find((m:any)=>m.role==='tool')?.content);
   if(step===1)tool={name:'codemode',arguments:{code:'return await tools.lsp({action:"definition",path:"use.ts",line:1,character:14})'}};
   else if(step===2){assert.match(last,/value.ts/);tool={name:'lsp',arguments:{action:'references',path:'use.ts',line:1,character:14}};}
   else if(step===3){assert.match(last,/use.ts/);tool={name:'lsp',arguments:{action:'hover',path:'use.ts',line:1,character:14}};}
   else if(step===4){assert.match(last,/answer.*42/);tool={name:'lsp',arguments:{action:'symbols',path:'value.ts'}};}
   else if(step===5){assert.match(last,/answer/);tool={name:'lsp',arguments:{action:'diagnostics',path:'broken.ts'}};}
   else if(step===6){assert.match(last,/2322/);tool={name:'lsp',arguments:{action:'symbols',path:'secret.ts'}};}
   else if(step===7){assert.match(last,/could not complete/);tool={name:'lsp',arguments:{action:'files',query:'.py'}};}
   else if(step===8){assert.match(last,/use.py/);assert.doesNotMatch(last,/secret.ts/);tool={name:'codemode',arguments:{code:'return await tools.lsp({action:"definition",path:"use.py",line:1,character:10})'}};}
   else if(step===9){assert.match(last,/value.py/);tool={name:'lsp',arguments:{action:'definition',path:'backend/main.go',line:2,character:20}};}
   else if(step===10){assert.match(last,/backend\/value\/value.go/);tool={name:'agent',arguments:{agent:'explore',name:'navigator',task:'strict LSP child',profile:'Peer'}};}
   else{assert.match(last,/strict LSP child result/);text='strict LSP root result';}
  }else if(phase==='language'&&body.model==='worker'){
   if(++languageWorker===1)tool={name:'lsp',arguments:{action:'hover',path:'use.ts',line:1,character:14}};
   else{assert.match(JSON.stringify([...body.messages].reverse().find((m:any)=>m.role==='tool')?.content),/answer.*42/);text='strict LSP child result';}
  }else if((phase==='ultra-stop'||phase==='recovery-stop')&&body.model==='alternate'){
   if(++teamStep===1)tool={name:'agent',arguments:{agent:'general',name:phase==='recovery-stop'?'recovery-waiter':'ultra-waiter',task:'strict held provider',profile:'Peer',background:true}};
   else text=phase==='recovery-stop'?'strict recovery waiting':'strict ultra waiting';
   }else if(phase==='delegate-recovery'&&body.model==='alternate'){
   assert.match(JSON.stringify(body.messages),/operator explicitly authorized a new delegate/);
   assert.match(JSON.stringify(body.messages),/No settled turn was recorded/);
   if(++teamStep===1)tool={name:'team_context',arguments:{}};
   else{assert.match(JSON.stringify(body.messages),/recovery-waiter/);text='strict recovered delegate result';}
  }else if(phase==='ultra-resume'&&body.model==='alternate'){
   assert.ok(JSON.stringify(body.messages).includes('Observed checkpoint:'),'confirmed checkpoint missing from strict provider context');
   assert.ok(JSON.stringify(body.messages).includes('not a replay'),'continuation contract missing');
   if(++teamStep===1)tool={name:'read',arguments:{path:'/project/seed.txt'}};
   else text='strict explicit continuation result';
  }else if(phase==='revoke'&&body.model==='alternate'){
   if(++teamStep===1)tool={name:'agent',arguments:{agent:'general',name:'revocable',task:'strict held provider',profile:'Peer',background:true}};
   else text='strict revocation ready';
  }else if(phase==='revoked'&&body.model==='alternate'){
   if(++teamStep===1)tool={name:'send_message',arguments:{to:'revocable',message:'must not revive'}};
   else text='strict revoked mailbox checked';
  }else if(phase==='revoked'&&body.model==='worker')throw new Error('revoked delegate was revived');
  else if(phase==='team'&&body.model==='alternate'){
   const step=++teamStep;
   if(step===1)tool={name:'agent',arguments:{agent:'general',name:'messenger',task:'strict mailbox wait',profile:'Peer',background:true}};
   else if(step===2)tool={name:'send_message',arguments:{to:'messenger',message:'strict mailbox token'}};
   else if(step===3)tool={name:'list_agents',arguments:{}};
   else {assert.match(JSON.stringify([...body.messages].reverse().find((m:any)=>m.role==='tool')?.content),/messenger/);text='strict team root ready';}
  }else if(phase==='team'&&body.model==='worker'){
   text=JSON.stringify(body.messages).includes('strict mailbox token')?'strict mailbox echoed':'strict mailbox waiting';
  }else if(phase==='stop'&&body.model==='alternate'){
   if(++teamStep===1)tool={name:'stop_agent',arguments:{name:'messenger'}};
   else {assert.match(JSON.stringify([...body.messages].reverse().find((m:any)=>m.role==='tool')?.content),/messenger.*stopped/);text='strict team stopped';}
   }else if(phase==='scheduler'&&body.model==='alternate'){
   const step=++teamStep;
   if(step===1)tool={name:'team_tasks',arguments:{action:'create',title:'strict shared inspection'}};
   else if(step===2)tool={name:'agent',arguments:{agent:'explore',name:'taskReader',task:'Claim t1 and verify the selected workspace',profile:'Peer'}};
   else {assert.ok(JSON.stringify(body.messages).includes('strict task complete'));text='strict scheduler result';}
  }else if(phase==='scheduler'&&body.model==='worker'){
   const last=[...body.messages].reverse().find((m:any)=>m.role==='tool')?.content;
   const rawText=typeof last==='string'?last:Array.isArray(last)?last.map((c:any)=>c.text??'').join(''):'';let value:any;try{value=JSON.parse(rawText);}catch{value={};}
   if(!last)tool={name:'team_tasks',arguments:{action:'claim',id:'t1'}};
   else if(value.tasks?.[0]?.status==='claimed')tool={name:'team_tasks',arguments:{action:'complete',id:'t1',claim:value.tasks[0].claim,result:'strict inspection verified'}};
   else {assert.equal(value.tasks?.[0]?.status,'completed');text='strict task complete';}
  }else if(phase==='batch'&&body.model==='alternate'){
   assert.ok(JSON.stringify(body.messages).includes('Ultracode is on'),'ultracode playbook not injected');
   if(++teamStep===1)tool={name:'codemode',arguments:{code:'return await tools.agent({tasks:[{agent:"general",name:"batchOne",task:"strict batch one",profile:"Peer"},{agent:"general",name:"batchTwo",task:"strict batch two",profile:"Peer"}]})'}};
   else {assert.ok(JSON.stringify(body.messages).includes('strict batch one result'));assert.ok(JSON.stringify(body.messages).includes('strict batch two result'));text='strict codemode batch result';}
  }else if(phase==='batch'&&body.model==='worker'){
   text=JSON.stringify(body.messages).includes('strict batch one')?'strict batch one result':'strict batch two result';
  }else if(phase==='resumed'&&body.model==='alternate')text='strict resumed profile';
  else if(body.model==='main'){
   const lastUser=[...body.messages].reverse().find((m:any)=>m.role==='user');const textOf=JSON.stringify(lastUser?.content);
   if(textOf.includes('CLI child'))text='CLI child result';
   else if(textOf.includes('CLI delegate')){
    if(body.messages.some((m:any)=>m.role==='tool'&&JSON.stringify(m).includes('CLI child result')))text='CLI root result';
    else tool={name:'agent',arguments:{agent:'general',name:'cliPeer',task:'CLI child',model:'fixture/main'}};
   }else text='main before switch';
  }
  else if(body.model==='alternate'&&turn===1)tool={name:'agent',arguments:{agent:'general',name:'peer',task:'strict peer task',profile:'Peer'}};
  else if(body.model==='worker'&&turn===1)tool={name:'agent',arguments:{agent:'general',name:'nested',task:'strict nested task',profile:'Grand'}};
  else if(body.model==='grand'&&turn===1)tool={name:'read',arguments:{path:'/project/seed.txt'}};
  else if(body.model==='grand'){assert.ok(JSON.stringify(body.messages).includes('strict selected workspace'),'nested read did not return selected file');text='strict nested result';}
  else if(body.model==='worker'){assert.ok(JSON.stringify(body.messages).includes('strict nested result'),'peer did not receive nested result');text='strict peer result';}
  else {assert.ok(JSON.stringify(body.messages).includes('strict peer result'),'parent did not receive child result');text='strict root result';}
  const delta=tool?{role:'assistant',tool_calls:[{index:0,id:'call_'+body.model+'_'+turn,type:'function',function:{name:tool.name,arguments:JSON.stringify(tool.arguments)}}]}:{role:'assistant',content:text};
  res.writeHead(200,{'content-type':'text/event-stream'});
  for(const [d,finish] of [[delta,null],[{},tool?'tool_calls':'stop']])res.write('data: '+JSON.stringify({id:'local',object:'chat.completion.chunk',created:1,model:body.model,choices:[{index:0,delta:d,finish_reason:finish}]})+'\n\n');
  res.end('data: [DONE]\n\n');
 }catch(error){errors.push(String(error));res.writeHead(500);res.end();}});});
 http.listen(0,'127.0.0.1');await once(http,'listening');t.after(async()=>{http.closeAllConnections();await new Promise<void>(r=>http.close(()=>r()));});
 const model={provider:'fixture',id:'main',name:'Fixture',api:'openai-completions',baseUrl:`http://127.0.0.1:${(http.address() as any).port}/v1`,reasoning:false,input:['text'],contextWindow:32000,maxTokens:256,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 writeFileSync(join(data,'sandbox.json'),JSON.stringify({version:1,cgroup:process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:['seed.txt','value.ts','use.ts','other.ts','broken.ts','secret.ts','value.py','use.py','backend/go.mod','backend/main.go','backend/fix.go','backend/value/value.go','.pi/sepia/permissions.json']}],provider:{model,credential:'fixture'}}),{mode:0o600});
 writeFileSync(join(data,'agent/auth.json'),JSON.stringify({fixture:{type:'api_key',key:'SYNTHETIC_STRICT_KEY'}}),{mode:0o600});
 writeFileSync(join(data,'agent/models.json'),JSON.stringify({providers:{fixture:{api:model.api,baseUrl:model.baseUrl,models:['main','alternate','worker','grand'].map(id=>({...model,id}))}}}));
 const gui=spawn(binary,['self','gui'],{cwd:project,env:{HOME:root,XDG_DATA_HOME:join(root,'data'),SEPIA_SANDBOX:'required',SEPIA_LANGUAGE:'en',PATH:'/no/ambient/programs'},stdio:['ignore','pipe','pipe']});
 let out='',err='';gui.stdout.on('data',b=>out+=b);gui.stderr.on('data',b=>err+=b);const closed=once(gui,'close');t.after(()=>gui.kill('SIGKILL'));
 let address='';for(let i=0;i<1200;i++){address=out.match(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/)?.[0]??'';if(address)break;if(gui.exitCode!==null)break;await sleep(25);}assert.ok(address,err);
 const url=new URL(address);let key='';
 const post=async(route:string,body:any)=>{const response=await fetch(url.origin+'/api/'+route,{signal:AbortSignal.timeout(15000),method:'POST',headers:{Origin:url.origin,'Content-Type':'application/json',...(key?{'X-Sepia-Key':key}:{})},body:JSON.stringify(body)}).catch(error=>{throw new Error('GUI API '+route+' failed in '+phase+': '+String(error)+'; '+errors.join('; '));});return {status:response.status,body:await response.json() as any};};
 key=(await post('key',{code:url.hash.slice(1)})).body.key;
 const ids:Record<string,string>={};
 for(const [name,id] of [['Main','main'],['Alternate','alternate'],['Peer','worker'],['Grand','grand']]){const saved=await post('profiles/save',{fields:{name,provider:'fixture',model:id,thinking:'off'}});assert.equal(saved.status,200,JSON.stringify(saved.body));ids[name!]=saved.body.id;}
 const made=await post('new',{path:project,profileId:ids.Main});assert.equal(made.status,201,JSON.stringify(made.body)+' '+err);let thread=made.body.id;
 const send=async(message:string)=>{const answer=await post('command',{thread,command:{type:'prompt',message,streamingBehavior:'followUp'}});assert.equal(answer.status,200,JSON.stringify(answer.body));};
 const idle=async(expected:string)=>{for(let i=0;i<1200;i++){const state=await post('command',{thread,command:{type:'get_state'}});if(state.body.data?.isStreaming===false){const history=await post('command',{thread,command:{type:'get_messages'}});if(JSON.stringify(history.body).includes(expected))return;}if(errors.length)break;await sleep(50);}const latest=await post('command',{thread,command:{type:'get_messages'}});assert.fail('result missing: '+expected+' '+JSON.stringify({errors,counts,stderr:err.slice(-2000),events:events.slice(-8),memory,lastMessages:JSON.stringify(latest.body).slice(-6000)}));};
 await send('before switch');await idle('main before switch');
 const changed=await post('profile',{thread,profileId:ids.Alternate});assert.equal(changed.status,200,JSON.stringify(changed.body)+' '+err);
 const current=await post('command',{thread,command:{type:'get_state'}});assert.equal(current.body.data.model.id,'alternate');
 const stream=await fetch(url.origin+'/api/events',{method:'POST',headers:{Origin:url.origin,'Content-Type':'application/json','X-Sepia-Key':key},body:JSON.stringify({thread})});assert.equal(stream.status,200);
 const reader=stream.body!.getReader(),decoder=new TextDecoder(),asked=new Set<string>();let questions=0;
 const watch=(async()=>{let buffer='';for(;;){const chunk=await reader.read();if(chunk.done)return;buffer+=decoder.decode(chunk.value,{stream:true});let at;
  while((at=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+1);if(!line)continue;const record=JSON.parse(line);events.push(record.type==='snapshot'?{type:record.type}:record);if(events.length>100)events.shift();if(record.type==='child_exit')errors.push('native child ended '+record.code);
   for(const question of record.dialogs??[]){if(asked.has(question.id))continue;asked.add(question.id);assert.ok(question.id.startsWith('sepia-host:'),JSON.stringify(question));assert.match(question.title,/Agent provider access/);questions++;
    const answer=await post('answer',{thread,response:{type:'extension_ui_response',id:question.id,value:question.options.find((x:string)=>x==='Allow for this session')}});assert.equal(answer.status,200,JSON.stringify(answer.body));
   }
  }
 }})();void watch.catch(error=>errors.push(String(error)));
 await send('/ultracode budget tools=200 agents=15 minutes=30');
 await send('ultracode: delegate with strict profiles');await idle('strict root result');
 await send('/ultracode status');
 for(let i=0;i<100&&!events.some(e=>e.widgetKey==='sepia-ultracode-run'&&e.widgetLines?.some((line:string)=>line.includes('2/15')));i++)await sleep(20);
 assert.ok(events.some(e=>e.widgetKey==='sepia-ultracode-run'&&e.widgetLines?.some((line:string)=>line.includes('2/15'))),'strict GUI did not track both Ultracode delegation levels');
 assert.ok(events.some(e=>e.widgetKey==='sepia-ultracode-run'&&e.widgetLines?.some((line:string)=>line.includes('3/200'))),'strict GUI did not count the grandchild read');
 assert.deepEqual(errors,[]);assert.equal(questions,2);assert.equal(counts.worker,2);assert.equal(counts.grand,2);
 const grants=await post('grants/list',{thread});assert.equal(grants.body.grants.length,2);assert.ok(grants.body.grants.every((g:any)=>g.scope==='session'));
 const sessionState=await post('command',{thread,command:{type:'get_state'}});const file=sessionState.body.data.sessionFile;
 await reader.cancel();await watch;assert.equal((await post('end',{thread})).status,200);
 // Reopen the actual transcript through its authenticated catalog handle.
 const catalog=await post('sessions',{});const entries=catalog.body.groups.flatMap((g:any)=>g.sessions);
 assert.equal(entries.length,1,JSON.stringify(catalog.body));assert.equal(typeof entries[0].handle,'string');
 const binding=JSON.parse(readFileSync(join(data,'agent/sepia/session-model-bindings.json'),'utf8')).records[0];assert.equal(binding.model,'fixture/alternate');
 const reopened=await post('open',{handle:entries[0].handle});assert.equal(reopened.status,201,JSON.stringify(reopened.body));thread=reopened.body.id;
 const resumed=await post('command',{thread,command:{type:'get_state'}});assert.equal(resumed.body.data.model.id,'alternate');
 assert.equal((await post('grants/list',{thread})).body.grants.length,2,'session grant identity changed');
 phase='resumed';await send('resume profile');await idle('strict resumed profile');
 phase='team';teamStep=0;await send('strict background and mailbox');await idle('strict mailbox echoed');
 assert.ok(requests.some(r=>r.model==='worker'&&JSON.stringify(r.messages).includes('strict mailbox token')),'mailbox was not delivered to child');
 phase='stop';teamStep=0;await send('stop strict messenger');await idle('strict team stopped');
 // The resumed session has no old child leases. A codemode batch uses the same host grants.
 phase='batch';teamStep=0;await send('ultracode strict batch');await idle('strict codemode batch result');
 phase='scheduler';teamStep=0;await send('ultracode strict shared tasks');await idle('strict scheduler result');await send('/ultracode tasks');
 phase='language';teamStep=0;await send('strict LSP navigation');await idle('strict LSP root result');
 assert.equal(languageWorker,2);assert.equal(languageBudget,true,'native LSP quota not observed');assert.equal(readdirSync(process.env.SEPIA_TEST_CGROUP!).filter(n=>n.startsWith('language-')).length,0,'LSP native scope not collected');
 phase='hierarchy';teamStep=0;await send('strict LSP call hierarchy');await idle('strict call hierarchy result');
 phase='graph';teamStep=0;await send('strict monorepo graph');await idle('strict persistent graph result');
 const catalogueFolder=join(data,'agent/sepia/semantic-catalog-v1');const catalogueStamp=()=>readdirSync(catalogueFolder).sort().map(n=>{const s=statSync(join(catalogueFolder,n));return [n,s.ino,s.size,s.mtimeMs];});const coldCatalogue=catalogueStamp();assert.equal(coldCatalogue.length,1,'host catalogue was not persisted');
 const cacheFolder=join(data,'agent/sepia/semantic-index-v1');const coldArtifacts=readdirSync(cacheFolder).filter(n=>n.endsWith('.json')).sort();assert.ok(coldArtifacts.length>0,'public launcher did not persist semantic artifacts');
 const cacheHashes=Object.fromEntries(coldArtifacts.map(n=>[n,createHash('sha256').update(readFileSync(join(cacheFolder,n))).digest('hex')]));
 assert.equal((await post('end',{thread})).status,200);
 const graphSessions=(await post('sessions',{})).body.groups.flatMap((g:any)=>g.sessions);
 const graphOpened=await post('open',{handle:graphSessions[0].handle});assert.equal(graphOpened.status,201);thread=graphOpened.body.id;
 phase='graph';teamStep=0;await send('resume persistent monorepo graph');await idle('strict persistent graph result');
 assert.deepEqual(catalogueStamp(),coldCatalogue,'GUI resume rebuilt its persistent semantic catalogue');
 assert.deepEqual(readdirSync(cacheFolder).filter(n=>n.endsWith('.json')).sort(),coldArtifacts,'same resumed graph changed cache scope');for(const n of coldArtifacts)assert.equal(createHash('sha256').update(readFileSync(join(cacheFolder,n))).digest('hex'),cacheHashes[n]);

 // Real nested edit dialogs must flow through the GUI while lsp_apply is running.
 const editStream=await fetch(url.origin+'/api/events',{method:'POST',headers:{Origin:url.origin,'Content-Type':'application/json','X-Sepia-Key':key},body:JSON.stringify({thread})});
 const editReader=editStream.body!.getReader(),editDecoder=new TextDecoder(),editAsked=new Set<string>();let editQuestions=0,ultraStopped=false,continuationSeen=false,resumeQuestions=0,recoveryQuestions=0;const recoveryNotices:string[]=[];
 const editWatch=(async()=>{let buffer='';for(;;){const chunk=await editReader.read();if(chunk.done)return;buffer+=editDecoder.decode(chunk.value,{stream:true});let at;
  while((at=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+1);if(!line)continue;const record=JSON.parse(line);
   if(record.type==='extension_ui_request'&&record.method==='notify')recoveryNotices.push(record.message);
   if(record.type==='extension_ui_request'&&record.method==='setStatus'&&record.statusKey==='sepia-agent-stopped-v1:ultra-waiter'&&record.statusText===undefined)ultraStopped=true;
   if(record.type==='extension_ui_request'&&record.widgetKey==='sepia-ultracode-run'&&record.widgetLines?.some((line:string)=>line.includes('Attempt 2')))continuationSeen=true;
   for(const question of record.dialogs??[]){if(editAsked.has(question.id))continue;editAsked.add(question.id);
    if(question.title.startsWith('Start a new delegate from ')){const value=question.options.find((option:string)=>option.startsWith('Continue (')||option.startsWith('I checked the effects'));assert.equal(typeof value,'string',JSON.stringify({title:question.title,options:question.options}));if(value.startsWith('I checked the effects'))recoveryQuestions++;assert.equal((await post('answer',{thread,response:{type:'extension_ui_response',id:question.id,value}})).status,200);continue;}
    if(question.title.startsWith('Continue this Ultracode workflow?')){resumeQuestions++;const value=question.options.find((option:string)=>option.startsWith('I checked the effects'));assert.equal(typeof value,'string');assert.equal((await post('answer',{thread,response:{type:'extension_ui_response',id:question.id,value}})).status,200);continue;}
    assert.ok(question.options.includes('Allow once'),JSON.stringify(question));assert.match(question.title,/value.ts|use.ts|other.ts|main.go|fix.go/);editQuestions++;
    const value=editQuestions===1?question.options.find((option:string)=>option.startsWith('Always allow ')&&option.endsWith(' — this session')):'Allow once';assert.equal(typeof value,'string');
    assert.equal((await post('answer',{thread,response:{type:'extension_ui_response',id:question.id,value}})).status,200);
   }
  }
 }})();void editWatch.catch(error=>(errors as string[]).push(String(error)));
 phase='durable';teamStep=0;await send('ultracode: inspect strict durable messaging');await idle('strict durable messaging result');
 phase='semantic';teamStep=0;await send('strict incremental semantic index and edits');await idle('strict semantic edits result');
 phase='ultra-stop';teamStep=0;await send('ultracode: hold a strict delegate');await idle('strict ultra waiting');
 for(let i=0;i<400&&!heldProvider;i++)await sleep(25);assert.equal(heldProvider,true,'Ultracode background provider never started');
 await send('/ultracode stop');
 for(let i=0;i<400&&(!heldClosed||!ultraStopped);i++)await sleep(25);
 assert.equal(heldClosed,true,'Ultracode did not cancel its strict provider');assert.equal(ultraStopped,true,'strict GUI did not observe confirmed Ultracode child shutdown');
 heldProvider=false;heldClosed=false;
 const beforeResumeWorkers=counts.worker;phase='ultra-resume';teamStep=0;await send('/ultracode resume');await idle('strict explicit continuation result');
 assert.equal(resumeQuestions,1);assert.equal(continuationSeen,true,'strict GUI lost continuation lineage');assert.equal(counts.worker,beforeResumeWorkers,'continuation restarted the old delegate');
 phase='recovery-stop';teamStep=0;await send('ultracode: retain a strict delegate context');await idle('strict recovery waiting');
 for(let i=0;i<400&&!heldProvider;i++)await sleep(25);assert.equal(heldProvider,true);await send('/ultracode stop');
 for(let i=0;i<400&&!heldClosed;i++)await sleep(25);assert.equal(heldClosed,true);heldProvider=false;heldClosed=false;
 await send('/ultracode context');
 for(let i=0;i<400&&!recoveryNotices.some(n=>n.includes('recovery-waiter'));i++)await sleep(25);
 const sourceId=recoveryNotices.find(n=>n.includes('recovery-waiter'))!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
 const priorWorkers=counts.worker;phase='delegate-recovery';teamStep=0;await send('/ultracode recover '+sourceId);
 for(let i=0;i<800&&!recoveryNotices.some(n=>n.startsWith('The new delegate finished.'));i++)await sleep(25);
 assert.equal(recoveryQuestions,1);assert.ok(recoveryNotices.some(n=>n.startsWith('The new delegate finished.')),JSON.stringify(recoveryNotices));
 assert.equal(counts.worker,priorWorkers,'recovery reused the historical Peer profile');assert.equal(teamStep,2,'recovery started an extra coordinator turn');
 recoveryNotices.length=0;await send('/ultracode context');
 for(let i=0;i<400&&!recoveryNotices.some(n=>n.includes('recovery-waiter'));i++)await sleep(25);
 const recoveryIds=recoveryNotices.find(n=>n.includes('recovery-waiter'))!.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/g)!;assert.equal(recoveryIds.length,2);
 const fresh=recoveryIds.find(id=>id!==sourceId)!;recoveryNotices.length=0;await send('/ultracode context '+fresh);
 for(let i=0;i<400&&!recoveryNotices.some(n=>n.includes('resumedFrom'));i++)await sleep(25);
 const recovered=JSON.parse(recoveryNotices.find(n=>n.includes('resumedFrom'))!);assert.equal(recovered.resumedFrom,sourceId);assert.equal(recovered.checkpoint.text,'strict recovered delegate result');
 await editReader.cancel();await editWatch;assert.equal(editQuestions,1,'ordinary session edit consent must cover the remaining writes');
 // The selected host workspace remains unchanged; edits belong to the strict slot.
 assert.match(readFileSync(join(project,'other.ts'),'utf8'),/sibling=answer/);
 phase='revoke';teamStep=0;await send('start revocable delegate');await idle('strict revocation ready');
 for(let i=0;i<400&&!heldProvider;i++)await sleep(25);assert.equal(heldProvider,true,'background provider never started');
 assert.equal((await post('profile',{thread,profileId:ids.Main})).status,409,'profile changed while child provider was active');
 let view=(await post('grants/list',{thread})).body;const revoked=view.grants.find((g:any)=>g.name==='Peer');assert.ok(revoked,JSON.stringify(view));
 const disabled=await post('grants/change',{thread,id:revoked.id,active:false,revision:view.revision});assert.equal(disabled.status,200,JSON.stringify(disabled.body));
 for(let i=0;i<400&&!heldClosed;i++)await sleep(25);assert.equal(heldClosed,true,'revocation did not cancel active provider');
 const workerCalls=counts.worker;view=(await post('grants/list',{thread})).body;
 const enabled=await post('grants/change',{thread,id:revoked.id,active:true,revision:view.revision});assert.equal(enabled.status,200,JSON.stringify(enabled.body));
 phase='revoked';teamStep=0;await send('try revoked mailbox');await idle('strict revoked mailbox checked');assert.equal(counts.worker,workerCalls);
 assert.equal((await post('end',{thread})).status,200);
 const slot=join(data,'sandbox-v1/slots',createHash('sha256').update(project).digest('hex'),'data');assert.ok(readdirSync(slot).length>=1);
 assert.doesNotMatch(out+err,/SYNTHETIC_STRICT_KEY/);
 gui.kill('SIGTERM');await closed;
 const cli=spawn(binary,['--mode','json','-p','--','CLI delegate'],{cwd:project,env:{HOME:root,XDG_DATA_HOME:join(root,'data'),SEPIA_SANDBOX:'required',SEPIA_LANGUAGE:'en',PATH:'/no/ambient/programs'},stdio:['ignore','pipe','pipe']});
 let cliOut='',cliErr='';cli.stdout.on('data',b=>cliOut+=b);cli.stderr.on('data',b=>cliErr+=b);const kill=setTimeout(()=>cli.kill('SIGKILL'),30000);t.after(()=>cli.kill('SIGKILL'));
 try{assert.equal((await once(cli,'close'))[0],0,cliErr);assert.ok(cliOut.includes('CLI root result'),'CLI delegation failed: '+cliOut.slice(-2000));assert.doesNotMatch(cliOut+cliErr,/SYNTHETIC_STRICT_KEY/);}finally{clearTimeout(kill);}
 assert.deepEqual(errors,[]);assert.equal(sampledBudget,true,'strict session budget not observed');assert.equal(oomKills,0,'strict delegation exhausted the session memory budget');
});
