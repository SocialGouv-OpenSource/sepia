import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, renameSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceSnapshot } from "../extensions/lsp/snapshot.ts";

it("LSP navigation ignores unrelated source volume", { timeout: 30000 }, () => {
 const root = mkdtempSync(join(tmpdir(), "sepia-large-index-"));
 try {
  mkdirSync(join(root, "lib"));
  writeFileSync(join(root, "main.ts"), 'import { answer } from "./lib/value"; answer;');
  writeFileSync(join(root, "lib/value.ts"), 'export const answer = 42;');
  for (let i=0;i<20000;i++) writeFileSync(join(root, `unused-${i}.ts`), "export const unused = 0;");
  const snapshot = sourceSnapshot(root, "main.ts", () => true);
  assert.deepEqual(snapshot.sources.map(s=>s.path).sort(), ["lib/value.ts", "main.ts"]);
 } finally { rmSync(root, {recursive:true,force:true}); }
});

import {SourceIndex} from "../extensions/lsp/source-index.ts";
import {literalImports} from "../extensions/lsp/imports.ts";
import {projectLocations} from "../extensions/lsp/index.ts";
function fixture(){const root=mkdtempSync(join(tmpdir(),"sepia-index-"));const index=new SourceIndex(root);return {root,index,write:(p:string,text:string)=>{mkdirSync(join(root,p,'..'),{recursive:true});writeFileSync(join(root,p),text);},close:()=>{index.close();rmSync(root,{recursive:true,force:true});}};}
it("LSP discovery pages a bounded cursor without reading source contents",async()=>{
 const f=fixture();try{
  for(let i=0;i<450;i++)f.write(`src/${i}.py`,'x'.repeat(1024));f.write('.hidden/a.go','hidden');f.write('node_modules/a.ts','hidden');symlinkSync(join(f.root,'src'),join(f.root,'linked'));f.write('denied.ts','denied');
  const allowed=(p:string)=>!p.endsWith('denied.ts');let page=await f.index.files({},allowed);assert.equal(page.files.length,200);assert.equal(page.complete,false);const all=[...page.files];const first=page.cursor!;
  while(page.cursor){page=await f.index.files({cursor:page.cursor},allowed);all.push(...page.files);}
  assert.equal(all.length,450);assert.equal(new Set(all).size,450);assert.ok(all.every(p=>p.startsWith('src/')));assert.equal(page.complete,true);await assert.rejects(f.index.files({cursor:first},allowed));
 }finally{f.close();}
});
it("LSP discovery invalidates changed directories, revoked permissions and closed cursors",async()=>{
 for(const mode of ['directory','permission','close','abort','eviction']){const f=fixture();try{
  for(let i=0;i<210;i++)f.write(`${i}.ts`,'');const page=await f.index.files({},()=>true);assert.ok(page.cursor);
  if(mode==='directory')f.write('new.ts','');if(mode==='close')f.index.close();if(mode==='eviction'){await f.index.files({},()=>true);await f.index.files({},()=>true);}
  const signal=mode==='abort'?AbortSignal.abort():undefined;
  await assert.rejects(f.index.files({cursor:page.cursor!},()=>mode!=='permission',signal),/SEPIA_LSP_REFUSED/);
  await assert.rejects(f.index.files({cursor:page.cursor!},()=>true),/SEPIA_LSP_REFUSED/);
 }finally{f.close();}}
});
it("LSP discovery rechecks permissions after yielding and closes on concurrent shutdown",async()=>{
 for(const mode of ['revoke','close']){const f=fixture();try{
  for(let i=0;i<400;i++)f.write(`${i}.ts`,'');let permitted=true;
  const pending=f.index.files({},()=>permitted);
  if(mode==='revoke')permitted=false;else f.index.close();
  await assert.rejects(pending,/SEPIA_LSP_REFUSED/);
 }finally{f.close();}}
});
it("LSP projections reread changed imports and never reuse cached source content",()=>{
 const f=fixture();try{
  f.write('main.ts',`import './one';`);f.write('one.ts','export const one=1;');f.write('two.ts','export const two=2;');
  assert.deepEqual(f.index.snapshot('main.ts',()=>true).sources.map(s=>s.path),['main.ts','one.ts']);
  f.write('main.ts',`import './two';`);f.write('two.ts','export const two=3;');const result=f.index.snapshot('main.ts',()=>true);assert.deepEqual(result.sources.map(s=>s.path),['main.ts','two.ts']);assert.match(result.sources[1]!.text,/two=3/);
  assert.throws(()=>result.verify(p=>!p.endsWith('two.ts')),/SEPIA_LSP_REFUSED/);
  unlinkSync(join(f.root,'two.ts'));const missing=f.index.snapshot('main.ts',()=>true);assert.equal(missing.sources.length,1);assert.deepEqual(missing.unresolved,['./two']);
  symlinkSync(join(f.root,'one.ts'),join(f.root,'two.ts'));assert.equal(f.index.snapshot('main.ts',()=>true).sources.length,1);
 }finally{f.close();}
});
it("LSP Python and Go projections follow local imports and pin module permission",()=>{
 const f=fixture();try{
  f.write('app.py','from pkg.value import answer');f.write('pkg/value.py','answer: int = 42');
  assert.deepEqual(f.index.snapshot('app.py',()=>true).sources.map(s=>s.path),['app.py','pkg/value.py']);
  f.write('backend/go.mod','module example.test/app\n\ngo 1.26\n');f.write('backend/main.go','package main; import v "example.test/app/value"; var Answer=v.Answer');f.write('backend/sibling.go','package main');f.write('backend/value/value.go','package value; const Answer=42');
  const result=f.index.snapshot('backend/main.go',()=>true);assert.equal(result.module,'example.test/app');assert.equal(result.base,'backend');assert.deepEqual(result.sources.map(s=>s.path).sort(),['main.go','sibling.go','value/value.go']);assert.throws(()=>result.verify(p=>!p.endsWith('go.mod')));
  f.write('backend/go.mod','module changed.test/app\n');assert.throws(()=>result.verify(()=>true));
  assert.deepEqual(projectLocations([{uri:'value/value.go'},{targetUri:'go:src/fmt/print.go'}],result.base,new Set(result.sources.map(s=>s.path))),[{uri:'backend/value/value.go'},{targetUri:'go:src/fmt/print.go'}]);
  assert.deepEqual(projectLocations({scope:{files:['main.go','value/value.go']}},'backend',new Set(['main.go','value/value.go'])),{scope:{files:['backend/main.go','backend/value/value.go']}});
 }finally{f.close();}
});
it("LSP source projection refuses escapes, mixed families and excess explicit includes",()=>{
 const f=fixture();try{
  f.write('a.ts','');f.write('b.py','');f.write('folder/a.ts','');symlinkSync(join(f.root,'folder'),join(f.root,'alias'));
  for(const [target,options] of [['../a.ts',{}],['a.ts',{include:['b.py']}],['a.ts',{include:Array(65).fill('a.ts')}],['alias/a.ts',{}],['a.ts',{signal:AbortSignal.abort()}]] as const)assert.throws(()=>f.index.snapshot(target,()=>true,options),/SEPIA_LSP_REFUSED/);
  assert.throws(()=>f.index.snapshot('a.ts',()=>false));
 }finally{f.close();}
});
it("LSP literal imports cover common language forms without executing strings",()=>{
 assert.deepEqual(literalImports(`// import 'bad'\nimport './side'; export {x} from './one'; require('./two'); import('./three'); const s="import fake";`,'typescript'),['./side','./one','./two','./three']);
 assert.deepEqual(literalImports('import alias "a/b"; import . "c/d"; import (`e/f`; _ "g/h")','go'),['a/b','c/d','e/f','g/h']);
 assert.deepEqual(literalImports('import os, pkg.value as v\nfrom .sub import answer as a\n# import denied','python'),['os','pkg.value','.sub','.sub.answer']);
 assert.deepEqual(literalImports(`import(variable); const text=\`import 'fake'\`;`,'typescript'),[]);
 assert.throws(()=>literalImports(Array.from({length:257},(_,i)=>`import './${i}';`).join(''),'typescript'));
 assert.throws(()=>literalImports(`import './${'a'.repeat(513)}';`,'typescript'));
});

import {languageOf} from '../extensions/lsp/languages.ts';
it('LSP projection omits unrepresentable imported paths before host validation',()=>{
 const f=fixture();try{
  f.write('main.ts',`import './node_modules/dep'; import './.hidden/value'; import './ok';`);f.write('node_modules/dep.ts','export const x=1;');f.write('.hidden/value.ts','export const y=2;');f.write('ok.ts','export const ok=3;');
  const result=f.index.snapshot('main.ts',()=>true);assert.deepEqual(result.sources.map(s=>s.path),['main.ts','ok.ts']);assert.equal(result.unresolved.length,2);
 }finally{f.close();}
});
it('LSP Go refuses an unusable nearest module instead of adopting its ancestor',()=>{
 for(const mode of ['large','link','directory']){const f=fixture();try{
  f.write('go.mod','module root.test/app\n');f.write('backend/main.go','package main');
  if(mode==='large')f.write('backend/go.mod','module nested.test/app\n'+'// pad\n'.repeat(12000));
  else if(mode==='link')symlinkSync(join(f.root,'go.mod'),join(f.root,'backend/go.mod'));
  else mkdirSync(join(f.root,'backend/go.mod'));
  assert.throws(()=>f.index.snapshot('backend/main.go',()=>true),/SEPIA_LSP_REFUSED/);
 }finally{f.close();}}
});
it('LSP registry requires a basename extension',()=>{
 for(const path of ['ts','py','go','.ts','folder/.py','folder.ts/noextension'])assert.equal(languageOf(path),undefined);
 for(const path of ['a.ts','a.py','folder/file.go'])assert.ok(languageOf(path));
});
it('LSP Python literal imports handle multiline continuations',()=>{
 assert.deepEqual(literalImports('from pkg import (alpha,\n    beta)\n','python'),['pkg','pkg.alpha','pkg.beta']);
 assert.deepEqual(literalImports('import a, '+String.fromCharCode(92)+'\n b\n','python'),['a','b']);
});
it('LSP import review probes with assignments do not create false dependencies',()=>{
 assert.deepEqual(literalImports('const from = "./config.json";','typescript'),[]);
 assert.deepEqual(literalImports('var import = "x/y"','go'),[]);
});

it('LSP discovery yields a cursor even when its bounded page has no matches',async()=>{
 const f=fixture();try{
  for(let i=0;i<8300;i++)f.write(`${i}.txt`,'');const page=await f.index.files({query:'absent'},()=>true);
  assert.equal(page.files.length,0);assert.equal(page.complete,false);assert.equal(page.visited,8192);assert.ok(page.cursor);
  const end=await f.index.files({cursor:page.cursor!},()=>true);assert.equal(end.complete,true);assert.equal(end.visited,8300);
 }finally{f.close();}
});
it('LSP discovery expires cursor descriptors on the session clock',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture();try{
  for(let i=0;i<210;i++)f.write(`${i}.ts`,'');const page=await f.index.files({},()=>true);assert.ok(page.cursor);
  t.mock.timers.tick(120001);await assert.rejects(f.index.files({cursor:page.cursor!},()=>true),/SEPIA_LSP_REFUSED/);
 }finally{f.close();t.mock.timers.reset();}
});

it('LSP import comments follow the selected language grammar',()=>{
 assert.deepEqual(literalImports('x = 8 // 2; import local','python'),['local']);
 assert.deepEqual(literalImports("class C { #p=1; m(){const v=this.#p; return import('./y');}}",'typescript'),['./y']);
});

it('LSP raw Go strings preserve imports',()=>{
 assert.deepEqual(literalImports('package p\nvar a = `x\\`\nvar b = `\nimport "hidden"\n`\n','go'),[]);
});
it('LSP Python statement separators preserve imports',()=>{
 assert.deepEqual(literalImports('import a; import b\n','python'),['a','b']);
});

// A bind mount changes pathname identity without renaming or changing the held inode.
it('LSP discovery refuses a replacement mount over its held directory',()=>{
 const f=fixture();try{
  for(let i=0;i<210;i++)f.write(`scope/${i}.ts`,'');f.write('replacement/other.ts','');
  const code=`
   import assert from 'node:assert/strict';
   import {spawnSync} from 'node:child_process';
   import {SourceIndex} from ${JSON.stringify(new URL('../extensions/lsp/source-index.ts',import.meta.url).href)};
   const root=process.argv[1];const index=new SourceIndex(root+'/scope');
   try {
    const page=await index.files({},()=>true);assert.ok(page.cursor);
    const mounted=spawnSync('mount',['--bind',root+'/replacement',root+'/scope'],{encoding:'utf8'});
    assert.equal(mounted.status,0,mounted.stderr);
    await assert.rejects(index.files({cursor:page.cursor},()=>true),/SEPIA_LSP_REFUSED/);
   } finally {index.close();}
  `;
  const run=spawnSync('unshare',['-rm',process.execPath,'--input-type=module','-e',code,f.root],{encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,run.stderr);
 }finally{f.close();}
});
