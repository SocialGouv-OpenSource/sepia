import assert from 'node:assert/strict';
import {it} from 'node:test';
import {spawn,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
const binary=process.env.SEPIA_TEST_PUBLIC_CARRIER;
async function until<T>(p:Promise<T>,child?:ChildProcess):Promise<T>{let timer:ReturnType<typeof setTimeout>;try{return await Promise.race([p,new Promise<T>((_,no)=>{timer=setTimeout(()=>{child?.kill('SIGKILL');no(new Error('strict alias deadline'));},120000);})]);}finally{clearTimeout(timer!);}}
it('strict LSP follows tsconfig path aliases through a relative extends chain',{timeout:240000},async t=>{
 if(!binary||!process.env.SEPIA_TEST_CGROUP){t.skip('requires strict release binary and owned cgroup');return;}
 const root=mkdtempSync(join(tmpdir(),'sepia-alias-e2e-')),data=join(root,'data/sepia'),project=join(root,'project');for(const d of [project,join(data,'agent')])mkdirSync(d,{recursive:true,mode:0o700});
 const files:Record<string,string>={
  'tsconfig.base.json':'{\n // shared aliases\n "compilerOptions":{"paths":{"@app/*":["src/*"],},},\n}\n',
  'apps/web/tsconfig.json':'{"extends":"../../tsconfig.base"}\n',
  'src/value.ts':'export const answer = 42;\n',
  'apps/web/use.ts':"import { answer } from '@app/value';\nconsole.log(answer);\n",
 };
 for(const [path,text] of Object.entries(files)){mkdirSync(dirname(join(project,path)),{recursive:true});writeFileSync(join(project,path),text);}
 const failures:string[]=[];let finished=0;
 const http=createServer((req,res)=>{let raw='';req.on('data',d=>raw+=d);req.on('end',()=>{try{
  assert.equal(req.headers.authorization,'Bearer SYNTHETIC_ALIAS_KEY');const body=JSON.parse(raw),prompt=[...body.messages].reverse().find((m:any)=>m.role==='user'),at=body.messages.indexOf(prompt);
  const tools=body.messages.slice(at+1).filter((m:any)=>m.role==='tool');let tool:any,text='';
  const value=(m:any)=>JSON.parse(typeof m.content==='string'?m.content:m.content.map((c:any)=>c.text??'').join(''));
  if(tools.length===0)tool={name:'lsp',arguments:{action:'definition',path:'apps/web/use.ts',line:1,character:14}};
  else if(tools.length===1){
   const definition=value(tools[0]);assert.match(JSON.stringify(definition.result),/"src\/value\.ts"/);
   assert.deepEqual(definition.projection.aliases,{config:'apps/web/tsconfig.json',patterns:1,notFollowed:[]});assert.ok(definition.projection.files.includes('src/value.ts'));
   tool={name:'lsp',arguments:{action:'references',path:'apps/web/use.ts',line:1,character:14}};
  }else{
   const references=JSON.stringify(value(tools[1]).result);assert.match(references,/"src\/value\.ts"/);assert.match(references,/"apps\/web\/use\.ts"/);text='aliases followed';finished++;
  }
  const delta=tool?{role:'assistant',tool_calls:[{index:0,id:'call_alias_'+tools.length,type:'function',function:{name:tool.name,arguments:JSON.stringify(tool.arguments)}}]}:{role:'assistant',content:text};
  res.writeHead(200,{'content-type':'text/event-stream'});for(const [d,finish] of [[delta,null],[{},tool?'tool_calls':'stop']])res.write('data: '+JSON.stringify({id:'local',object:'chat.completion.chunk',created:1,model:'main',choices:[{index:0,delta:d,finish_reason:finish}]})+'\n\n');res.end('data: [DONE]\n\n');
 }catch(error){failures.push(String(error));res.writeHead(500);res.end('synthetic alias test failed');}});});
 http.listen(0,'127.0.0.1');await once(http,'listening');t.after(async()=>{http.closeAllConnections();await new Promise<void>(yes=>http.close(()=>yes()));});
 const model={provider:'fixture',id:'main',name:'Fixture',api:'openai-completions',baseUrl:`http://127.0.0.1:${(http.address() as any).port}/v1`,reasoning:false,input:['text'],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 writeFileSync(join(data,'sandbox.json'),JSON.stringify({version:1,cgroup:process.env.SEPIA_TEST_CGROUP,projects:[{path:project,selection:Object.keys(files)}],provider:{model,credential:'fixture'}}),{mode:0o600});
 writeFileSync(join(data,'agent/auth.json'),JSON.stringify({fixture:{type:'api_key',key:'SYNTHETIC_ALIAS_KEY'}}),{mode:0o600});
 const child=spawn(binary,['--mode','json','-p','--','follow the alias'],{cwd:project,env:{HOME:root,XDG_DATA_HOME:join(root,'data'),SEPIA_SANDBOX:'required',SEPIA_LANGUAGE:'en',PATH:'/no/ambient/programs'},stdio:['ignore','pipe','pipe']});
 let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);t.after(()=>child.kill('SIGKILL'));
 assert.equal((await until(once(child,'close'),child))[0],0,err);assert.deepEqual(failures,[]);assert.equal(finished,1);assert.match(out,/aliases followed/);
});
