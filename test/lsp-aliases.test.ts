import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {parseJsonc,typescriptAliases,aliasTargets,nativePaths,validTypescriptPaths,CONFIG_BYTES,EXTENDS_DEPTH,type ConfigIo} from '../extensions/lsp/ts-config.ts';
import {SourceIndex,candidateRevision} from '../extensions/lsp/source-index.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
import {languageInput} from '../supervisor/language-service.ts';
import {leastThreadTimeOf} from './fixtures/thread-time.ts';

const plain=(v:unknown)=>JSON.parse(JSON.stringify(v));
it('LSP config reader takes comments, trailing commas and escapes, and refuses the rest',()=>{
 const v=parseJsonc('\uFEFF{\n // line\n "a": [1, 2,], /* block */ "s":"x\\u0041\\n\\"", "n":-1.5e2, "t":true, "f":false, "z":null, "o":{"k":{},},\n}') as any;
 assert.deepEqual(plain(v),{a:[1,2],s:'xA\n"',n:-150,t:true,f:false,z:null,o:{k:{}}});assert.equal(Object.getPrototypeOf(v),null);
 const proto=parseJsonc('{"__proto__":{"polluted":1},"a":1,"a":2}') as any;assert.equal(({} as any).polluted,undefined);assert.deepEqual(Object.keys(proto),['__proto__','a']);assert.equal(proto.a,2);
 for(const bad of ['','{','{,}',"{'a':1}",'[1,,2]','{"a":1}x','/* open','{"a":"\u0001"}','{"a" 1}','01','1.','-','tru','{"a":"\\x"}','[1 2]','{"a":"\\u12"}','[,]'])assert.throws(()=>parseJsonc(bad),/SEPIA_LSP_CONFIG_MALFORMED/,JSON.stringify(bad));
 assert.doesNotThrow(()=>parseJsonc('['.repeat(33)+']'.repeat(33)));assert.throws(()=>parseJsonc('['.repeat(34)+']'.repeat(34)));
 assert.doesNotThrow(()=>parseJsonc('['+'0,'.repeat(16382)+'0]'));assert.throws(()=>parseJsonc('['+'0,'.repeat(16384)+'0]'));
});
it('LSP config reader is linear in its text',()=>{
 const cost=(n:number)=>leastThreadTimeOf(()=>{parseJsonc('{"s":"'+'\\n'.repeat(n)+'"'+' // x\n'.repeat(n)+'}');try{parseJsonc('/*'.repeat(n));}catch{}});
 cost(20000);const small=cost(40000),large=cost(320000);assert.ok(large<Math.max(small,1)*24,`${small} ${large}`);
});

function io(files:Record<string,string>,denied:string[]=[],hidden=true){
 const reads:string[]=[],probes:string[]=[];
 const value:ConfigIo={permitted:f=>f.startsWith('/w/')&&!denied.includes(f),hidden:()=>hidden,probe:f=>{probes.push(f);return Object.hasOwn(files,f)?'file':'missing';},
  read:f=>{reads.push(f);if(!Object.hasOwn(files,f))return 'missing';return files[f]!.length>CONFIG_BYTES?'too-large':new TextEncoder().encode(files[f]);}};
 return {io:value,reads,probes};
}
const config=(options:object,extended?:unknown)=>JSON.stringify({...(extended===undefined?{}:{extends:extended}),compilerOptions:options});
it('LSP aliases follow a relative extends chain and merge baseUrl and paths as tsc does',()=>{
 const base={'/w/tsconfig.base.json':config({paths:{'@app/*':['src/*']}})};
 let r=typescriptAliases('/w/apps/web/use.ts','/w',io({...base,'/w/apps/web/tsconfig.json':config({},'../../tsconfig.base')}).io);
 assert.deepEqual(plain(r),{config:'apps/web/tsconfig.json',aliases:[{pattern:'@app/*',targets:['/w/src/*']}],notFollowed:[]});
 r=typescriptAliases('/w/apps/web/use.ts','/w',io({...base,'/w/apps/web/tsconfig.json':config({baseUrl:'.'},'../../tsconfig.base.json')}).io);
 assert.deepEqual(plain(r.aliases),[{pattern:'@app/*',targets:['/w/apps/web/src/*']},{pattern:'*',targets:['/w/apps/web/*']}]);
 r=typescriptAliases('/w/apps/web/use.ts','/w',io({...base,'/w/apps/web/tsconfig.json':config({paths:{'@own/*':['own/*']}},'../../tsconfig.base.json')}).io);
 assert.deepEqual(plain(r.aliases),[{pattern:'@own/*',targets:['/w/apps/web/own/*']}]);
 const both=io({'/w/apps/tsconfig.json':config({paths:{'@t/*':['t/*']}}),'/w/apps/jsconfig.json':config({paths:{'@j/*':['j/*']}}),'/w/jsconfig.json':config({paths:{'@r/*':['r/*']}})});
 assert.equal(typescriptAliases('/w/apps/web/use.ts','/w',both.io).config,'apps/tsconfig.json');
 assert.equal(typescriptAliases('/w/use.js','/w',both.io).config,'jsconfig.json');
 assert.deepEqual(plain(typescriptAliases('/w/use.ts','/w',io({}).io)),{config:null,aliases:[],notFollowed:[]});
});
it('LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them',()=>{
 const chain:Record<string,string>={};for(let i=0;i<=EXTENDS_DEPTH+1;i++)chain[`/w/tsconfig${i?'.'+i:''}.json`]=config({},`./tsconfig.${i+1}.json`);
 const deep=io(chain);assert.deepEqual(typescriptAliases('/w/a.ts','/w',deep.io).notFollowed,['too-deep']);assert.equal(deep.reads.length,EXTENDS_DEPTH+1);
 const cycle=io({'/w/tsconfig.json':config({paths:{'@a/*':['a/*']}},'./tsconfig.b.json'),'/w/tsconfig.b.json':config({},'./tsconfig.json')});
 const cyclic=typescriptAliases('/w/a.ts','/w',cycle.io);assert.deepEqual(cyclic.notFollowed,['cycle']);assert.equal(cycle.reads.length,2);assert.equal(cyclic.aliases.length,1);
 for(const [extended,kind] of [['@tsconfig/node20/tsconfig.json','package'],['base','package'],[['./tsconfig.b.json'],'unsupported'],['/w/tsconfig.b.json','unsupported'],['./base.json','unsupported'],['../outside/tsconfig.json','outside'],['./.config/tsconfig.json','unsupported'],['./vendor/tsconfig.base.json','unsupported'],['./__pycache__/tsconfig.json','unsupported'],['./tsconfig.gone.json','missing'],[42,'malformed']] as const){
  const files=io({'/w/tsconfig.json':config({paths:{'@a/*':['a/*']}},extended),'/w/tsconfig.b.json':config({}),'/w/base.json':config({}),'/w/vendor/tsconfig.base.json':config({paths:{'@v/*':['v/*']}}),'/w/__pycache__/tsconfig.json':config({})});
  const r=typescriptAliases('/w/a.ts','/w',files.io);assert.deepEqual(r.notFollowed,[kind],String(extended));assert.equal(files.reads.length,1);assert.ok(files.probes.every(p=>!p.includes('node_modules')&&p.startsWith('/w/')));assert.equal(r.aliases.length,1);
 }
 const deniedNear=io({'/w/apps/tsconfig.json':config({paths:{'@x/*':['x/*']}}),'/w/tsconfig.json':config({paths:{'@y/*':['y/*']}})},['/w/apps/tsconfig.json']);
 assert.deepEqual(plain(typescriptAliases('/w/apps/a.ts','/w',deniedNear.io)),{config:null,aliases:[],notFollowed:['denied']});assert.deepEqual(deniedNear.reads,[]);
 const absent=io({'/w/tsconfig.json':config({paths:{'@y/*':['y/*']}})},['/w/apps/tsconfig.json'],false);
 assert.equal(typescriptAliases('/w/apps/a.ts','/w',absent.io).config,'tsconfig.json');
 const deniedBase=io({'/w/tsconfig.json':config({paths:{'@a/*':['a/*']}},'./tsconfig.b.json'),'/w/tsconfig.b.json':config({})},['/w/tsconfig.b.json']);
 assert.deepEqual(typescriptAliases('/w/a.ts','/w',deniedBase.io).notFollowed,['denied']);assert.deepEqual(deniedBase.reads,['/w/tsconfig.json']);
 const escape=typescriptAliases('/w/a.ts','/w',io({'/w/tsconfig.json':config({paths:{'@a/*':['../../etc/*','.cache/*','node_modules/x/*','ok/*'],'@b/*':['../b/*']}})}).io);
 assert.deepEqual(plain(escape.aliases),[{pattern:'@a/*',targets:['/w/ok/*']}]);assert.deepEqual(escape.notFollowed.sort(),['outside','unsupported']);
 assert.deepEqual(typescriptAliases('/w/a.ts','/w',io({'/w/tsconfig.json':'{"compilerOptions":'}).io).notFollowed,['malformed']);
 assert.deepEqual(typescriptAliases('/w/a.ts','/w',io({'/w/tsconfig.json':' '.repeat(CONFIG_BYTES+1)}).io).notFollowed,['too-large']);
});
it('LSP alias patterns match as tsc does and reach the native server rebased and bounded',()=>{
 const aliases=[{pattern:'@app/*',targets:['/w/src/*','/w/lib/*']},{pattern:'@app/utils/*',targets:['/w/utils/*']},{pattern:'@app/exact',targets:['/w/exact.ts']},{pattern:'*',targets:['/w/base/*']}];
 assert.deepEqual(aliasTargets(aliases,'@app/x'),['/w/src/x','/w/lib/x']);assert.deepEqual(aliasTargets(aliases,'@app/utils/y'),['/w/utils/y']);
 assert.deepEqual(aliasTargets(aliases,'@app/exact'),['/w/exact.ts']);assert.deepEqual(aliasTargets(aliases,'react'),['/w/base/react']);
 assert.deepEqual(aliasTargets(aliases.slice(0,3),'react'),[]);assert.deepEqual(aliasTargets(aliases,'@app/$&x'),['/w/src/$&x','/w/lib/$&x']);
 assert.deepEqual(plain(nativePaths(aliases,'/w')),{paths:{'@app/*':['src/*','lib/*'],'@app/utils/*':['utils/*'],'@app/exact':['exact.ts'],'*':['base/*']}});
 assert.equal(nativePaths([],'/w'),undefined);
 assert.equal(validTypescriptPaths({paths:{'@a/*':['src/*']}}),true);
 for(const bad of [{paths:{'@a/*':['../x/*']}},{paths:{'@a/*':['/x/*']}},{paths:{'@a/*':['.hidden/*']}},{paths:{'@a/*':['node_modules/x/*']}},{paths:{'@a/*':['*/*']}},{paths:{'@a/*':['a\tb']}},{paths:{'@a/*':[]}},{paths:{}},{paths:{'@a/*':['a']},baseUrl:'.'},{paths:{'a*b*':['a']}},{paths:Object.fromEntries(Array.from({length:65},(_,i)=>[`p${i}`,['a']]))},{paths:{'@a/*':Array(9).fill('a')}}])assert.equal(validTypescriptPaths(bad),false,JSON.stringify(bad));
 const input={query:{action:'definition',path:'use.ts',line:0,character:0},sources:[{path:'use.ts',text:'x'}]};
 assert.deepEqual(languageInput({...input,typescriptPaths:{paths:{'@a/*':['src/*']}}}).typescriptPaths,{paths:{'@a/*':['src/*']}});
 for(const typescriptPaths of [{paths:{'@a/*':['.git/*']}},{paths:{'@a/*':['node_modules/*']}},{paths:{'@a/*':['../x']}},{paths:{'@a/*':['src/*']},extra:1}])assert.throws(()=>languageInput({...input,typescriptPaths}));
 assert.throws(()=>languageInput({query:{action:'definition',path:'use.py',line:0,character:0},sources:[{path:'use.py',text:'x'}],typescriptPaths:{paths:{'@a/*':['src/*']}}}));
});

function workspace(files:Record<string,string>){
 const root=mkdtempSync(join(tmpdir(),'sepia-aliases-'));const write=(p:string,text:string)=>{mkdirSync(dirname(join(root,p)),{recursive:true});writeFileSync(join(root,p),text);};
 for(const [p,text] of Object.entries(files))write(p,text);const index=new SourceIndex(root);
 return {root,index,write,close:()=>{index.close();rmSync(root,{recursive:true,force:true});}};
}
it('LSP projection follows aliases to permitted sources of its language and leaves the rest unresolved',()=>{
 const w=workspace({'tsconfig.json':'{\n // aliases\n "compilerOptions":{"paths":{"@app/*":["src/missing/*","src/*"],},},\n}','src/value.ts':'export const answer=42;','src/logo.svg':'<svg/>','outside.ts':'export const x=1;','use.ts':"import {answer} from '@app/value';import 'react';import '@app/nope';import '@app/logo.svg';import '@app/../outside';import '@app/../../escape';\nanswer;"});
 try{
  const s=w.index.snapshot('use.ts',()=>true);
  assert.deepEqual(s.sources.map(v=>v.path).sort(),['outside.ts','src/value.ts','use.ts']);assert.deepEqual([...s.unresolved].sort(),['@app/../../escape','@app/logo.svg','@app/nope','react']);
  assert.deepEqual(plain(s.typescriptPaths),{paths:{'@app/*':['src/missing/*','src/*']}});assert.deepEqual(plain(s.aliases),{config:'tsconfig.json',patterns:1,notFollowed:[]});
  assert.ok(s.versions.has(join(w.root,'tsconfig.json')));assert.equal(s.resolutions.get(join(w.root,'jsconfig.json')),undefined);
  const denied=w.index.snapshot('use.ts',(p:string)=>!p.endsWith('/tsconfig.json'));
  assert.deepEqual(denied.sources.map(v=>v.path),['use.ts']);assert.equal(denied.typescriptPaths,undefined);assert.deepEqual(denied.aliases?.notFollowed,['denied']);assert.equal(denied.versions.has(join(w.root,'tsconfig.json')),false);
 }finally{w.close();}
 const b=workspace({'tsconfig.json':'{"compilerOptions":{"baseUrl":"src"}}','src/value.ts':'export const answer=42;','use.ts':"import {answer} from 'value';answer;"});
 try{const s=b.index.snapshot('use.ts',()=>true);assert.deepEqual(s.sources.map(v=>v.path).sort(),['src/value.ts','use.ts']);assert.deepEqual(plain(s.typescriptPaths),{paths:{'*':['src/*']}});}finally{b.close();}
 const p=workspace({'src/a.py':'import value','src/value.py':'x=1','tsconfig.json':'{"compilerOptions":{"paths":{"*":["src/*"]}}}'});
 try{const s=p.index.snapshot('src/a.py',()=>true);assert.equal(s.typescriptPaths,undefined);assert.equal(s.aliases,undefined);}finally{p.close();}
});
it('LSP alias resolution is bounded in the candidates it examines',()=>{
 // The import cap is 256 a file; 256 names × 8 targets × 12 candidates far exceed ALIAS_PROBES.
 const imports=Array.from({length:256},(_,i)=>`import '@app/m${i}';`).join('\n');
 const w=workspace({'tsconfig.json':JSON.stringify({compilerOptions:{paths:{'@app/*':Array.from({length:8},(_,i)=>`t${i}/*`)}}}),'use.ts':imports});
 try{const s=w.index.snapshot('use.ts',()=>true);assert.deepEqual(s.aliases?.notFollowed,['budget']);assert.equal(s.unresolved.length,256);assert.ok(s.resolutions.size<=4096+2);}finally{w.close();}
});
it('LSP projection and catalog are invalidated by any config of the chain',async()=>{
 const w=workspace({'tsconfig.base.json':'{"compilerOptions":{"paths":{"@app/*":["src/*"]}}}','apps/web/tsconfig.json':'{"extends":"../../tsconfig.base"}','src/value.ts':'export const answer=42;','apps/web/use.ts':"import {answer} from '@app/value';answer;"});
 try{
  let s=w.index.snapshot('apps/web/use.ts',()=>true);assert.deepEqual(s.sources.map(v=>v.path).sort(),['apps/web/use.ts','src/value.ts']);s.verify(()=>true);
  w.write('tsconfig.base.json','{"compilerOptions":{"paths":{"@app/*":["lib/*","lib2/*"]}}}');assert.throws(()=>s.verify(()=>true));
  s=w.index.snapshot('apps/web/use.ts',()=>true);assert.deepEqual(s.sources.map(v=>v.path),['apps/web/use.ts']);s.verify(()=>true);
  // A config made nearer than the one followed changes which config is nearest.
  w.write('apps/web/sub/x.ts','');const deep=w.index.snapshot('apps/web/sub/x.ts',()=>true);assert.equal(deep.aliases?.config,'apps/web/tsconfig.json');deep.verify(()=>true);
  w.write('apps/web/sub/jsconfig.json','{}');assert.throws(()=>deep.verify(()=>true));
 }finally{w.close();}
 const m=workspace({'tsconfig.base.json':'{"compilerOptions":{"paths":{"@app/*":["src/*"]}}}','apps/web/tsconfig.json':'{"extends":"../../tsconfig.base.json"}','src/value.ts':'export const answer=42;','apps/web/use.ts':"import {answer} from '@app/value';answer;"});
 const catalog=new MonorepoIndex(m.index,()=>'policy');
 try{
  const sent:unknown[]=[];const symbol={name:'answer',kind:13,range:{start:{line:0,character:0},end:{line:0,character:1}},selectionRange:{start:{line:0,character:0},end:{line:0,character:1}}};
  const query:any=async(input:any)=>{if(input.query.action==='symbols_batch'){sent.push(input.typescriptPaths);return {result:input.query.targets.map((uri:string)=>({uri,symbols:[symbol]}))};}throw new Error('unexpected');};
  const build=async()=>{let page=await catalog.refresh(undefined,()=>true,query);while(page.cursor)page=await catalog.refresh(page.cursor,()=>true,query);};
  await build();assert.ok(sent.some(v=>JSON.stringify(v)===JSON.stringify({paths:{'@app/*':['src/*']}})));assert.equal((await catalog.search('answer',0,()=>true)).total,2);
  // A catalog entry keeps no directory stamps for TypeScript: the probed config names
  // are what keep a refresh from reusing a projection a new nearer config changes.
  m.write('src/tsconfig.json','{"compilerOptions":{"paths":{"@s/*":["./*"]}}}');await assert.rejects(catalog.search('answer',0,()=>true));
  await build();assert.ok(sent.some(v=>JSON.stringify(v)===JSON.stringify({paths:{'@s/*':['src/*']}})));assert.equal((await catalog.search('answer',0,()=>true)).total,2);
  m.write('tsconfig.base.json','{"compilerOptions":{"paths":{"@app/*":["src/*"]}},"files":[]}');await assert.rejects(catalog.search('answer',0,()=>true));
 }finally{catalog.close();m.close();}
});
it('LSP config candidates are recorded as resolutions of the projection',()=>{
 const w=workspace({'tsconfig.json':'{"compilerOptions":{"paths":{"@app/*":["src/*"]}}}','apps/web/use.ts':'export {};'});
 try{
  const s=w.index.snapshot('apps/web/use.ts',()=>true);
  // Recorded by name, apart from any directory stamp: a catalog entry keeps no stamps for TypeScript.
  for(const name of ['apps/web/tsconfig.json','apps/web/jsconfig.json','apps/tsconfig.json','apps/jsconfig.json'])assert.equal(s.resolutions.get(join(w.root,name)),'missing',name);
  assert.equal(s.resolutions.get(join(w.root,'tsconfig.json')),'file');assert.equal(s.resolutions.has(join(w.root,'jsconfig.json')),false);
 }finally{w.close();}
});
it('LSP candidates through a file are missing, for aliases and relative imports alike',()=>{
 const w=workspace({'tsconfig.json':'{"compilerOptions":{"paths":{"@app/*":["src/*"]}}}','src/logo.svg':'<svg/>','src/value.ts':'export {};','use.ts':"import '@app/logo.svg';import './src/value.ts/sub';"});
 try{
  assert.equal(candidateRevision(join(w.root,'src/value.ts/index.ts'),()=>true),'missing');
  assert.throws(()=>candidateRevision(join(w.root,'src/value.ts'),()=>false));
  const s=w.index.snapshot('use.ts',()=>true);
  assert.deepEqual(s.sources.map(v=>v.path),['use.ts']);assert.deepEqual([...s.unresolved].sort(),['./src/value.ts/sub','@app/logo.svg']);
  assert.equal(s.resolutions.get(join(w.root,'src/logo.svg/index.ts')),'missing');s.verify(()=>true);
 }finally{w.close();}
});


it('LSP alias soft budget does not charge non-source exact candidates',()=>{
 // 158 imports with two targets use 3792 source candidates, within both the
 // 256-import and 4096-alias limits. Charging non-source spellings exhausts
 // the latter before the final source.
 const imports=Array.from({length:158},(_,i)=>`import '@miss/m${i}';`).join('\n');
 const w=workspace({'tsconfig.json':config({paths:{'@miss/*':['first/*','second/*'],'@ok':['real.ts']}}),'use.ts':imports+"\nimport '@ok';",'real.ts':'export const value=1;'});
 try{
  const projection=w.index.snapshot('use.ts',()=>true);
  assert.deepEqual(projection.sources.map(s=>s.path),['use.ts','real.ts']);
  assert.equal(projection.aliases?.notFollowed.includes('budget'),false);
  projection.verify(()=>true);
 }finally{w.close();}
});
