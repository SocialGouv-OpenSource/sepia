import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,unlinkSync,chmodSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {representablePath} from '../extensions/lsp/languages.ts';
import {SourceIndex,ProjectionOmitted,type Policy} from '../extensions/lsp/source-index.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
import {leased,LEASES} from './fixtures/lease-holder.ts';
import {setTimeout as delay} from 'node:timers/promises';
import {CONFIG_BYTES} from '../extensions/lsp/ts-config.ts';
import {decidePresented} from '../extensions/permissions/engine.ts';
import {parseRule} from '../extensions/permissions/rules.ts';

function project(files:Record<string,string>){
 const root=mkdtempSync(join(tmpdir(),'sepia-lsp-paths-'));
 for(const [path,text] of Object.entries(files)){mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),text);}
 return root;
}
/** The read policy the permission extension publishes to the LSP, with these deny rules. */
function readPolicy(root:string,deny:string[]):Policy {
 const rules={allow:[],ask:[],deny:deny.map(s=>{const rule=parseRule(s);if(!rule)throw new Error(s);return rule;})};
 const env={cwd:root,home:join(root,'.home'),ruleBase:root,workspaceRoots:[root],readableRoots:[],protectedPaths:[]};
 return file=>decidePresented('plan',{toolName:'read',input:{path:file}},{readOnly:true,openWorld:false},rules as any,env as any).decision.action==='allow';
}
const counted=(policy:Policy=()=>true)=>{const asked:string[]=[];return {asked,policy:(file:string)=>{asked.push(file);return policy(file);}};};
const outcome=(run:()=>unknown)=>{try{return JSON.stringify(run());}catch(error){return (error as Error).message;}};

it('LSP paths exclude the spellings the read policy always judges as another path',()=>{
 for(const path of ['src/a.ts','my dir/a b.ts','@scope/pkg/x.ts','apps/AM.ts','cafe\u0301.ts','caf\u00E9.ts','\uAC00.ts',"it's.ts",'shot 10 AM.ts',Array(24).fill('a').join('/'),'a/'+'b'.repeat(510)])assert.equal(representablePath(path),true,JSON.stringify(path));
 const spaces=['\u00A0','\u2000','\u2001','\u2002','\u2003','\u2004','\u2005','\u2006','\u2007','\u2008','\u2009','\u200A','\u202F','\u205F','\u3000'];
 for(const space of spaces)assert.equal(representablePath(`secret${space}dir/key.ts`),false,space.codePointAt(0)!.toString(16));
});
it('LSP paths refuse control characters, backslashes, empty segments and paths past their bounds',()=>{
 for(const path of ['','.','a\u0000b.ts','a\u001b.ts','a\u007f.ts','a\\b.ts','a//b.ts','a/','/a.ts',Array(25).fill('a').join('/'),'a/'+'b'.repeat(511),'.git/x.ts','node_modules/x.ts','a/vendor/x.ts','__pycache__/x.py'])assert.equal(representablePath(path),false,JSON.stringify(path));
});
it('LSP projection and discovery never hand the policy a path it judges under another spelling',async()=>{
 const root=project({
  'tsconfig.json':JSON.stringify({compilerOptions:{paths:{'@u/*':['secret\u00A0dir/*'],'@l/*':['p\u00A0link/*']}}}),
  'secret\u00A0dir/key.ts':'export const SECRET=1;\n','secret\u00A0dir/tsconfig.base.json':JSON.stringify({compilerOptions:{paths:{'@b/*':['pub/*']}}}),
  'pub/ok.ts':'export const ok=1;\n','use.ts':"import {SECRET} from '@u/key';import {db} from '@l/db';\n",
  'sub/tsconfig.json':JSON.stringify({extends:'../secret\u00A0dir/tsconfig.base.json'}),'sub/use.ts':"import {ok} from '@b/ok';\n",
 });
 symlinkSync('secret',join(root,'p\u00A0link'));mkdirSync(join(root,'secret'));
 const index=new SourceIndex(root);
 try{
  const {asked,policy}=counted(readPolicy(root,['read(secret\u00A0dir/**)','read(secret/**)']));
  const shown=()=>{const s=index.snapshot('use.ts',policy);return {sources:s.sources.map(v=>v.path),unresolved:s.unresolved};};
  const absent=outcome(shown);writeFileSync(join(root,'secret/db.ts'),'export const db=1;\n');const present=outcome(shown);
  assert.equal(present,absent);assert.deepEqual(JSON.parse(absent).sources,['use.ts']);assert.equal(index.snapshot('use.ts',policy).typescriptPaths,undefined);
  const chained=index.snapshot('sub/use.ts',policy);assert.deepEqual(chained.aliases?.notFollowed,['unsupported']);assert.equal(chained.typescriptPaths,undefined);
  let page=await index.files({},policy);const listed=[...page.files];while(page.cursor){page=await index.files({cursor:page.cursor},policy);listed.push(...page.files);}
  assert.ok(!listed.some(p=>p.includes('\u00A0')),JSON.stringify(listed));
  assert.deepEqual(asked.filter(p=>p.includes('\u00A0')),[]);
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP config chain does not follow a name with a control character or a backslash',()=>{
 const root=project({'src/a.ts':'export const a=1;\n','use.ts':"import {a} from '@x/a';\n"});
 const index=new SourceIndex(root);
 try{
  for(const name of ['./tsconfig\u0000x.json','./tsconfig\u001b.json','./tsconfig\\base.json']){
   writeFileSync(join(root,'tsconfig.json'),JSON.stringify({extends:name}));
   if(!name.includes('\u0000'))writeFileSync(join(root,name.slice(2)),JSON.stringify({compilerOptions:{paths:{'@x/*':['src/*']}}}));
   const s=index.snapshot('use.ts',()=>true);
   assert.deepEqual(s.aliases?.notFollowed,['unsupported'],JSON.stringify(name));assert.deepEqual(s.sources.map(v=>v.path),['use.ts']);
  }
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP refuses a target past the depth bound before it looks for a config',()=>{
 const asked=(depth:number)=>{
  const path=Array(depth).fill('d').join('/')+'/use.ts';const root=project({[path]:'export const x=1;\n','tsconfig.json':'{}'});const index=new SourceIndex(root);
  try{const c=counted();assert.throws(()=>index.snapshot(path,c.policy),/SEPIA_LSP_REFUSED/);return c.asked.length;}finally{index.close();rmSync(root,{recursive:true,force:true});}
 };
 const counts=[32,64,128].map(asked);assert.deepEqual(counts,[0,0,0]);
});
it('LSP config chain cost does not grow with the depth of an extends target',()=>{
 const asked=(depth:number)=>{
  const deep=Array(depth).fill('a').join('/');const root=project({'use.ts':"import {x} from '@x/x';\n",'tsconfig.json':JSON.stringify({extends:`./${deep}/tsconfig.base.json`}),[`${deep}/tsconfig.base.json`]:JSON.stringify({compilerOptions:{paths:{'@x/*':['src/*']}}})});
  const index=new SourceIndex(root);
  try{const c=counted();const s=index.snapshot('use.ts',c.policy);assert.deepEqual(s.aliases?.notFollowed,['unsupported']);return c.asked.length;}finally{index.close();rmSync(root,{recursive:true,force:true});}
 };
 const counts=[50,100,200].map(asked);assert.equal(new Set(counts).size,1,JSON.stringify(counts));
});
it('LSP observes each folder once per projection',()=>{
 const asked=(depth:number)=>{
  const dir=Array(depth).fill('d').join('/'),files:Record<string,string>={};
  for(let i=0;i<40;i++)files[`${dir}/m${i}.ts`]='export const v=1;\n';
  files[`${dir}/use.ts`]=Array.from({length:40},(_,i)=>`import {v as v${i}} from './m${i}';`).join('\n')+'\n';
  const root=project(files);const index=new SourceIndex(root);
  try{const c=counted();assert.equal(index.snapshot(`${dir}/use.ts`,c.policy).sources.length,41);return c.asked.length;}finally{index.close();rmSync(root,{recursive:true,force:true});}
 };
 const shallow=asked(2),deep=asked(20);
 // Eighteen more folders are observed and checked for linked ancestry once,
 // not once per imported file; the extra prefix check has a fixed linear cost.
 assert.ok(deep-shallow<18*12,`${shallow} ${deep}`);
});
it('LSP projection stops looking for a config once it is cancelled',()=>{
 const root=project({'a/b/c/use.ts':'export const x=1;\n','tsconfig.json':'{}'});const index=new SourceIndex(root);
 try{
  const cancel=new AbortController();const c=counted(()=>{cancel.abort();return true;});
  assert.throws(()=>index.snapshot('a/b/c/use.ts',c.policy,{signal:cancel.signal}),/SEPIA_LSP_REFUSED/);
  assert.ok(c.asked.length<=2,JSON.stringify(c.asked));
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP alias candidates and Go packages reached through a linked folder are not followed',()=>{
 const root=project({
  'tsconfig.json':JSON.stringify({compilerOptions:{paths:{'@x/*':['linkdir/*','fallback/*']}}}),'real/a.ts':'export const a=1;\n','fallback/a.ts':'export const a=2;\n',
  'use.ts':"import {a} from '@x/a';\n",'go.mod':'module example.com/m\n','cmd/main.go':'package main\nimport _ "example.com/m/golink"\nimport _ "example.com/m/golink/sub"\nfunc main(){}\n','gopkg/p.go':'package gopkg\n','gopkg/sub/p.go':'package sub\n',
 });
 symlinkSync('real',join(root,'linkdir'));symlinkSync('gopkg',join(root,'golink'));const index=new SourceIndex(root);
 try{
  assert.deepEqual(index.snapshot('use.ts',()=>true).sources.map(s=>s.path),['use.ts','fallback/a.ts']);
  const go=index.snapshot('cmd/main.go',()=>true);assert.deepEqual(go.sources.map(s=>s.path),['cmd/main.go']);assert.deepEqual(go.unresolved,['example.com/m/golink','example.com/m/golink/sub']);
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP config that stands but cannot be read is an input: fixing it in place invalidates the projection',()=>{
 const paths=JSON.stringify({compilerOptions:{paths:{'@app/*':['src/*']}}});
 const cases:Array<[string,(root:string)=>void,(root:string)=>void,Record<string,string>]>=[
  ['too large',r=>writeFileSync(join(r,'tsconfig.json'),paths+' '.repeat(CONFIG_BYTES)),r=>truncateSync(join(r,'tsconfig.json'),paths.length),{}],
  ['too large in the chain',r=>writeFileSync(join(r,'tsconfig.base.json'),paths+' '.repeat(CONFIG_BYTES)),r=>truncateSync(join(r,'tsconfig.base.json'),paths.length),{'tsconfig.json':JSON.stringify({extends:'./tsconfig.base.json'})}],
  ['unreadable',r=>{writeFileSync(join(r,'tsconfig.json'),paths);chmodSync(join(r,'tsconfig.json'),0o000);},r=>chmodSync(join(r,'tsconfig.json'),0o644),{}],
 ];
 for(const [name,spoil,fix,extra] of cases){
  const root=project({'src/value.ts':'export const v=1;\n','use.ts':"import {v} from '@app/value';\n",...extra});spoil(root);const index=new SourceIndex(root);
  try{
   const s=index.snapshot('use.ts',()=>true);assert.equal(s.aliases?.patterns,0,name);
   fix(root);assert.throws(()=>s.verify(()=>true),/SEPIA_LSP_REFUSED/,name);
   assert.equal(index.snapshot('use.ts',()=>true).aliases?.patterns,1,name);
  }finally{index.close();rmSync(root,{recursive:true,force:true});}
 }
});
it('LSP catalog restore refuses a path the read policy would judge under another spelling',async()=>{
 const index=new MonorepoIndex(new SourceIndex('/project'),()=>'a'.repeat(64));const c=counted();
 try{
  const saved={version:2,root:'/saved',policy:'a'.repeat(64),records:[],folders:[],directories:[['/saved/a\u00A0b','0:0:0:0']]};
  await assert.rejects(index.restore(saved,async()=>{},c.policy),/SEPIA_LSP_REFUSED/);assert.deepEqual(c.asked,[]);
 }finally{index.close();}
});
it('LSP projects and indexes names whose spelling pi rewrites only when the path is absent',async()=>{
 const names=['caf\u00E9.ts',"don't.ts",'shot 10 AM.ts','\uAC00.ts'];
 const root=project({...Object.fromEntries(names.map(n=>[n,'export const v=1;\n'])),'use.ts':'export const u=1;\n'});
 const index=new SourceIndex(root);
 try{
  const policy=readPolicy(root,[]);
  for(const name of names)assert.deepEqual(index.snapshot(name,policy).sources.map(s=>s.path),[name]);
  assert.deepEqual(index.snapshot('use.ts',policy,{include:names}).sources.map(s=>s.path),['use.ts',...names]);
  let page=await index.files({},policy);const listed=[...page.files];while(page.cursor){page=await index.files({cursor:page.cursor},policy);listed.push(...page.files);}
  assert.deepEqual(listed.sort(),['use.ts',...names].sort());
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});

it('LSP repeated dependency resolution has linear policy cost per projection',()=>{
 const calls=(count:number)=>{
  const imports=Array.from({length:count},(_,i)=>`import './m${i}';`).join('');
  const root=project(Object.fromEntries(Array.from({length:count},(_,i)=>[`m${i}.ts`,imports]))),index=new SourceIndex(root);let calls=0;
  try{const projection=index.snapshot('m0.ts',()=>{calls++;return true;});assert.equal(projection.sources.length,count);return calls;}
  finally{index.close();rmSync(root,{recursive:true,force:true});}
 };
 const small=calls(24),large=calls(72);assert.ok(large<small*4,`${small} -> ${large}`);assert.ok(large<72*100,`policy calls ${large}`);
});
it('LSP relative dependency resolution stops at a shared projection budget',()=>{
 const files:Record<string,string>={};
 for(let i=0;i<32;i++)files[`m${i}.ts`]=`import './m${(i+1)%32}';`+Array.from({length:230},(_,j)=>`import './missing${i}_${j}';`).join('');
 const root=project(files),index=new SourceIndex(root);
 try{const asked=new Set<string>();assert.throws(()=>index.snapshot('m0.ts',p=>{asked.add(p);return true;}),/SEPIA_LSP_REFUSED/,'over-budget relative graphs must not publish incomplete dependencies');assert.ok(asked.size<=4100,`distinct policy paths ${asked.size}`);}
 finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP relative candidate probing honors cancellation before additional work',()=>{
 const root=project({'a.ts':"import './missing';import './b';",'b.ts':'export const b=1;'}),index=new SourceIndex(root),abort=new AbortController();let after=0;
 try{assert.throws(()=>index.snapshot('a.ts',file=>{if(abort.signal.aborted)after++;if(file.endsWith('/missing'))abort.abort();return true;},{signal:abort.signal}),/SEPIA_LSP_REFUSED/);assert.ok(after<=1,`policy calls after cancellation: ${after}`);}
 finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP ignores linked dependency ancestors before observing nested or missing descendants',()=>{
 const root=project({'real/sub/value.ts':'export const value=1;','fallback/value.ts':'export const value=2;',
  'tsconfig.json':JSON.stringify({compilerOptions:{paths:{'@x/*':['link/sub/*','fallback/*']}}}),
  'use.ts':"import '@x/value';import './link/sub/missing';import './loop/value';import './self/real/sub/value';",
  'py.py':'from link.sub import mod','real/sub/mod.py':'value=1',
  'go.mod':'module example.com/m\n','main.go':'package main\nimport _ "example.com/m/link/missing"\n',
  'child/tsconfig.json':JSON.stringify({extends:'../link/sub/tsconfig.base.json'}),'child/use.ts':'export const x=1;','real/sub/tsconfig.base.json':'{}'});
 symlinkSync('real',join(root,'link'));symlinkSync('loop',join(root,'loop'));symlinkSync('.',join(root,'self'));const index=new SourceIndex(root);
 try{
  const p=index.snapshot('use.ts',()=>true);assert.deepEqual(p.sources.map(s=>s.path),['use.ts','fallback/value.ts']);p.verify(()=>true);
  assert.deepEqual(index.snapshot('py.py',()=>true).sources.map(s=>s.path),['py.py']);
  assert.deepEqual(index.snapshot('main.go',()=>true).sources.map(s=>s.path),['main.go']);
  assert.deepEqual(index.snapshot('child/use.ts',()=>true).aliases?.notFollowed,['unreadable']);
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP transiently leased configs never produce a reusable projection',{skip:!LEASES,timeout:10000},async()=>{
 const root=project({'tsconfig.json':JSON.stringify({compilerOptions:{paths:{'@x/*':['src/*']}}}),'use.ts':"import '@x/value';",'src/value.ts':'export const value=1;'}),index=new SourceIndex(root);
 const holder=await leased(join(root,'tsconfig.json'),0.05);
 try{
  // A projection that read a held config is no projection: it is a transient omission.
  assert.throws(()=>index.snapshot('use.ts',()=>true),(error:any)=>error instanceof ProjectionOmitted&&error.reason==='unreadable'&&error.transient===true&&![...error.versions.values()].includes('held'));
  await delay(100);
  assert.deepEqual(index.snapshot('use.ts',()=>true).sources.map(s=>s.path),['use.ts','src/value.ts']);
 }finally{holder.end();index.close();rmSync(root,{recursive:true,force:true});}
});

it('LSP replacement of an omitted linked ancestor invalidates the semantic generation',async()=>{
 const root=project({'use.ts':"import './link/sub/value';",'target/sub/value.ts':'export const value=1;'});symlinkSync('target',join(root,'link'));
 const source=new SourceIndex(root),index=new MonorepoIndex(source);const query:any=async(input:any)=>({result:input.query.targets.map((uri:string)=>({uri,symbols:[]}))});
 const refresh=async()=>{let cursor:string|undefined;do{const p=await index.refresh(cursor,()=>true,query);cursor=p.cursor??undefined;}while(cursor);};
 try{await refresh();await index.search('',0,()=>true);unlinkSync(join(root,'link'));mkdirSync(join(root,'link/sub'),{recursive:true});writeFileSync(join(root,'link/sub/value.ts'),'export const value=2;');await assert.rejects(index.search('',0,()=>true));await refresh();assert.deepEqual(await index.dependents('link/sub/value.ts',()=>true),['use.ts']);}
 finally{index.close();source.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP missing Go subpackages stay unresolved without aborting unrelated sources',()=>{
 const root=project({'go.mod':'module example.com/m\n','main.go':'package main\nimport _ "example.com/m/missing/sub"\n'}),index=new SourceIndex(root);
 try{const p=index.snapshot('main.go',()=>true);assert.deepEqual(p.sources.map(s=>s.path),['main.go']);assert.deepEqual(p.unresolved,['example.com/m/missing/sub']);p.verify(()=>true);}
 finally{index.close();rmSync(root,{recursive:true,force:true});}
});

it('LSP Go package probing shares the finite projection work budget',()=>{
 const files:Record<string,string>={'go.mod':'module example.com/m\n'};
 for(let i=0;i<80;i++)files[`m${i}.go`]='package main\n'+Array.from({length:220},(_,j)=>`import _ "example.com/m/missing${i}_${j}"`).join('\n');
 const root=project(files),index=new SourceIndex(root);try{assert.throws(()=>index.snapshot('m0.go',()=>true),/SEPIA_LSP_REFUSED/);}finally{index.close();rmSync(root,{recursive:true,force:true});}
});


it('LSP cached barrel candidates do not consume the distinct projection work budget',()=>{
 const files:Record<string,string>={};
 for(let i=0;i<256;i++)files[`c${i}/index.tsx`]=Array.from({length:6},(_,j)=>`import '../c${(i+j+1)%256}';`).join('');
 const root=project(files),index=new SourceIndex(root);let work=0;
 try{const p=index.snapshot('c0/index.tsx',()=>true,{work:()=>{work++;}});assert.equal(p.sources.length,256);assert.ok(work<4096,`distinct work ${work}`);p.verify(()=>true);}
 finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP relative probes do not steal the documented soft alias budget',()=>{
 const root=project({'tsconfig.json':JSON.stringify({compilerOptions:{paths:{'@x/*':['first/*','second/*']}}}),
  'use.ts':"import './local';"+Array.from({length:200},(_,i)=>`import '@x/m${i}';`).join(''),'local.ts':'export const value=1;'}),index=new SourceIndex(root);
 try{const p=index.snapshot('use.ts',()=>true);assert.deepEqual(p.sources.map(s=>s.path),['use.ts','local.ts']);assert.ok(p.aliases?.notFollowed.includes('budget'));p.verify(()=>true);}
 finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP Go imports naming a regular file remain unresolved',()=>{
 const root=project({'go.mod':'module example.com/m\n','main.go':'package main\nimport _ "example.com/m/plain"\n','plain':'not a directory'}),index=new SourceIndex(root);
 try{const p=index.snapshot('main.go',()=>true);assert.deepEqual(p.sources.map(s=>s.path),['main.go']);assert.deepEqual(p.unresolved,['example.com/m/plain']);p.verify(()=>true);}
 finally{index.close();rmSync(root,{recursive:true,force:true});}
});

it('LSP replacing an unresolved Go file with a package invalidates the snapshot',()=>{
 const root=project({'go.mod':'module example.com/m\n','main.go':'package main\nimport _ "example.com/m/plain"\n','plain':'not a directory'}),index=new SourceIndex(root);
 try{
  const before=index.snapshot('main.go',()=>true);unlinkSync(join(root,'plain'));mkdirSync(join(root,'plain'));writeFileSync(join(root,'plain/value.go'),'package plain\n');
  assert.throws(()=>before.verify(()=>true),/SEPIA_LSP_REFUSED/);
  const after=index.snapshot('main.go',()=>true);assert.deepEqual(after.sources.map(s=>s.path),['main.go','plain/value.go']);after.verify(()=>true);
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});

it('LSP repeated Go package imports charge only distinct work',()=>{
 const files:Record<string,string>={'go.mod':'module example.com/m\n'};
 const imports=Array.from({length:220},(_,j)=>`import _ "example.com/m/p${j}"`).join('\n');
 for(let i=0;i<80;i++)files[`m${i}.go`]='package main\n'+imports;
 const root=project(files),index=new SourceIndex(root);let work=0;
 try{
  for(let i=0;i<220;i++)mkdirSync(join(root,`p${i}`));
  const p=index.snapshot('m0.go',()=>true,{work:()=>{work++;}});assert.equal(p.sources.length,80);assert.ok(work<2000,`distinct work ${work}`);p.verify(()=>true);
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});

it('LSP discovery of a folder it cannot open refuses without a host path',async()=>{
 const root=project({'real/a.ts':'export const a=1;'}),index=new SourceIndex(root);
 try{
  symlinkSync('real',join(root,'link'));
  await assert.rejects(index.files({path:'link'},()=>true),(error:any)=>error?.message==='SEPIA_LSP_REFUSED'&&!String(error.stack).includes(root));
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});
it('LSP Go package replacement before opening returns a bounded refusal',async()=>{
 const {default:fs}=await import('node:fs');const {syncBuiltinESMExports}=await import('node:module');
 const root=project({'go.mod':'module example.com/m\n','main.go':'package main\nimport _ "example.com/m/plain"\n','plain/value.go':'package plain\n'}),index=new SourceIndex(root);
 const original=fs.openSync;let replaced=false;
 try{
  fs.openSync=((...args:any[])=>{if(args[0]===join(root,'plain')&&!replaced){replaced=true;fs.renameSync(join(root,'plain'),join(root,'previous'));fs.writeFileSync(join(root,'plain'),'ordinary file');}return (original as any)(...args);}) as typeof fs.openSync;syncBuiltinESMExports();
  assert.throws(()=>index.snapshot('main.go',()=>true),{message:'SEPIA_LSP_REFUSED'});assert.equal(replaced,true);
 }finally{fs.openSync=original;syncBuiltinESMExports();index.close();rmSync(root,{recursive:true,force:true});}
});


it('LSP relative asset imports stay unresolved without poisoning the source projection',()=>{
 const assets=['style.css','data.json','icon.svg','config.yaml','component.vue','foreign.py','plain'];
 const text=assets.map((name,i)=>i%3===0?`import './${name}';`:i%3===1?`const a${i}=require('./${name}');`:`import('./${name}');`).join('\n')+"\nimport './value';";
 const files:Record<string,string>={'use.ts':text,'use.js':text,'value.ts':'export const value=1;'};
 for(const name of assets)files[name]='not source text';
 const root=project(files),index=new SourceIndex(root);
 try{
  for(const entry of ['use.ts','use.js']){
   const c=counted(),p=index.snapshot(entry,c.policy);
   assert.deepEqual(p.sources.map(s=>s.path),[entry,'value.ts']);
   assert.deepEqual(p.unresolved,assets.map(name=>'./'+name));
   assert.equal(p.omitted,assets.length);
   assert.ok(assets.every(name=>!p.versions.has(join(root,name))&&!p.resolutions.has(join(root,name))));
   p.verify(c.policy);
  }
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});

it('LSP asset imports still track permitted source fallbacks and their later appearance',()=>{
 const root=project({'use.ts':"import './data.json';",'data.json':'{"value":1}'}),index=new SourceIndex(root);
 const allowed=readPolicy(root,['read(data.json)']);
 try{
  const first=index.snapshot('use.ts',allowed);assert.deepEqual(first.sources.map(s=>s.path),['use.ts']);assert.deepEqual(first.unresolved,['./data.json']);
  writeFileSync(join(root,'data.json.ts'),'export const value=1;');
  assert.throws(()=>first.verify(allowed),/SEPIA_LSP_REFUSED/);
  const second=index.snapshot('use.ts',allowed);assert.deepEqual(second.sources.map(s=>s.path),['use.ts','data.json.ts']);assert.deepEqual(second.unresolved,[]);second.verify(allowed);
  const denied=index.snapshot('use.ts',readPolicy(root,['read(data.json)','read(data.json.ts)']));assert.deepEqual(denied.sources.map(s=>s.path),['use.ts']);assert.deepEqual(denied.unresolved,['./data.json']);
 }finally{index.close();rmSync(root,{recursive:true,force:true});}
});
