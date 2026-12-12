import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,chmodSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {representablePath} from '../extensions/lsp/languages.ts';
import {SourceIndex,type Policy} from '../extensions/lsp/source-index.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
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
 // Eighteen more folders are each observed once, not once per imported file.
 assert.ok(deep-shallow<18*8,`${shallow} ${deep}`);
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
  'use.ts':"import {a} from '@x/a';\n",'go.mod':'module example.com/m\n','cmd/main.go':'package main\nimport _ "example.com/m/golink"\nfunc main(){}\n','gopkg/p.go':'package gopkg\n',
 });
 symlinkSync('real',join(root,'linkdir'));symlinkSync('gopkg',join(root,'golink'));const index=new SourceIndex(root);
 try{
  assert.deepEqual(index.snapshot('use.ts',()=>true).sources.map(s=>s.path),['use.ts','fallback/a.ts']);
  const go=index.snapshot('cmd/main.go',()=>true);assert.deepEqual(go.sources.map(s=>s.path),['cmd/main.go']);assert.deepEqual(go.unresolved,['example.com/m/golink']);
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
  const saved={version:1,root:'/saved',policy:'a'.repeat(64),records:[],directories:[['/saved/a\u00A0b','0:0:0:0']]};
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
