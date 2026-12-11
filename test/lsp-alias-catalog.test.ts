import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {catalogService} from '../supervisor/catalog-service.ts';
import {SemanticCatalogStore} from '../supervisor/semantic-catalog.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
import {SourceIndex} from '../extensions/lsp/source-index.ts';
import {CatalogResume} from '../extensions/lsp/catalog-resume.ts';
const signal=()=>new AbortController().signal;
/** The host catalog over a native manifest: which config is absent, which is withheld
 * by the worker's view, and which configs the native side attests by content. */
async function hostCatalog(files:Record<string,string>,denied:(path:string)=>boolean){
 const base=mkdtempSync(join(tmpdir(),'sepia-alias-catalog-')),root=join(base,'project'),folder=join(base,'catalog');mkdirSync(root);
 const entries:{path:string;directory:boolean}[]=[{path:'.',directory:true}],folders=new Set<string>();
 for(const path of Object.keys(files).sort()){
  for(let at=dirname(path);at!=='.'&&!folders.has(at);at=dirname(at))folders.add(at);
  mkdirSync(join(root,dirname(path)),{recursive:true});writeFileSync(join(root,path),files[path]!);
 }
 for(const f of [...folders].sort())entries.push({path:f,directory:true});for(const path of Object.keys(files).sort())entries.push({path,directory:false});
 const attested=new Set<string>(),sent:{targets:string[];paths:unknown}[]=[];
 const native=async(request:any)=>{if(request.action==='manifest')return {available:true,identity:'b'.repeat(64),entries};for(const i of request.indices??[])attested.add(entries[i]!.path);return {available:true,identity:'b'.repeat(64)};};
 const query=async(input:any)=>{sent.push({targets:input.query.targets,paths:input.typescriptPaths});return {result:input.query.targets.map((uri:string)=>({uri,symbols:[{name:'answer',kind:13,range:{start:{line:0,character:0},end:{line:0,character:1}}}]}))};};
 const service=catalogService({root,namespace:'c'.repeat(64),store:new SemanticCatalogStore(folder),native},query);
 const source=new SourceIndex(root),index=new MonorepoIndex(source,()=>'a'.repeat(64));
 const bridge=new CatalogResume(index,(value,s)=>service.run(value,s??signal(),{key:'session/profile',valid:()=>true}),()=>(p:string)=>!denied(p),()=>'a'.repeat(64));
 try{let cursor:string|undefined,result:any,steps=0;do{result=await bridge.refresh(cursor,()=>true,async()=>{throw new Error('unexpected classic scan');},signal());cursor=result.cursor??undefined;assert.ok(++steps<100);}while(cursor);}
 finally{bridge.close();service.close();index.close();source.close();rmSync(base,{recursive:true,force:true});}
 return {attested,sent};
}
const files={'tsconfig.json':'{"compilerOptions":{"paths":{"@app/*":["src/*"]}}}','src/value.ts':'export const answer=42;','apps/use.ts':"import {answer} from '@app/value';answer;"};
const pathsOf=(sent:{targets:string[];paths:unknown}[],file:string)=>{const batch=sent.find(b=>b.targets.includes(file));assert.ok(batch,file);return JSON.stringify(batch.paths);};
it('LSP host catalog follows aliases past absent configs and attests every config by content',async()=>{
 const {attested,sent}=await hostCatalog(files,()=>false);
 assert.equal(pathsOf(sent,'apps/use.ts'),JSON.stringify({paths:{'@app/*':['src/*']}}));assert.ok(attested.has('tsconfig.json'));
});
it('LSP host catalog follows no alias past a config the worker view withholds',async()=>{
 const {sent}=await hostCatalog({...files,'apps/tsconfig.json':'{"compilerOptions":{"paths":{"@x/*":["x/*"]}}}'},p=>p.endsWith('/apps/tsconfig.json'));
 assert.equal(pathsOf(sent,'apps/use.ts'),undefined);assert.equal(pathsOf(sent,'src/value.ts'),JSON.stringify({paths:{'@app/*':['src/*']}}));
});
