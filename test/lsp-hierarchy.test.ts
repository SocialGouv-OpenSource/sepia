import registerLsp from '../extensions/lsp/index.ts';
import assert from 'node:assert/strict';
import {it} from 'node:test';
import {validHierarchyResult} from '../extensions/lsp/hierarchy.ts';
import {languageInput,languageResult} from '../supervisor/language-service.ts';
import {queryLsp,type LspClient} from '../supervisor/lsp-client.ts';
const range={start:{line:0,character:0},end:{line:0,character:20}};
const item=(name='callee',uri='file:///project/a.ts')=>({name,kind:12,uri,range,selectionRange:{start:{line:0,character:9},end:{line:0,character:15}}});
function fixture(prepared:any=[{...item(),data:{private:'opaque-server-state'}}],calls:any=[{to:item('other'),fromRanges:[range]}],capability:any=true){
 const requests:{method:string;params:any}[]=[];
 const client={request:async(method:string,params:any)=>{requests.push({method,params:structuredClone(params)});if(method==='initialize')return {capabilities:{callHierarchyProvider:capability}};if(method==='textDocument/prepareCallHierarchy')return prepared;if(method==='shutdown')return null;return calls;},notify:()=>{}} as unknown as LspClient;
 return {requests,run:(action='outgoing_calls')=>queryLsp(client,{action:action as any,path:'a.ts',line:0,character:10},'function callee() {}')};
}
it('LSP hierarchy resolves the actual prepared item in one server and strips opaque state',async()=>{
 const f=fixture();const result=await f.run();assert.deepEqual(result,{items:[{item:item(),calls:[{to:item('other'),fromRanges:[range]}]}]});
 assert.deepEqual(f.requests.map(r=>r.method),['initialize','textDocument/prepareCallHierarchy','callHierarchy/outgoingCalls','shutdown']);
 assert.deepEqual(f.requests[2]!.params.item.data,{private:'opaque-server-state'});
 assert.doesNotMatch(JSON.stringify(result),/opaque-server-state|private|data/);
 const incoming=fixture([item()],[{from:item('caller'),fromRanges:[range]}]);assert.deepEqual(await incoming.run('incoming_calls'),{items:[{item:item(),calls:[{from:item('caller'),fromRanges:[range]}]}]});assert.equal(incoming.requests[2]!.method,'callHierarchy/incomingCalls');
});
it('LSP hierarchy distinguishes empty results from unsupported capability and malformed replies',async()=>{
 assert.deepEqual(await fixture(null).run(),{items:[]});assert.deepEqual(await fixture([]).run(),{items:[]});assert.deepEqual(await fixture([item()],null).run(),{items:[{item:item(),calls:[]}]});
 for(const capability of [false,null]){const f=fixture([item()],[],capability);await assert.rejects(f.run(),/SEPIA_LSP_REFUSED/);assert.equal(f.requests.length,1);}
 for(const prepared of [{status:'accepted'},[{}],[{...item(),kind:27}],[{...item(),selectionRange:{start:{line:3,character:0},end:{line:3,character:1}}}],[{...item(),uri:'file:///etc/private.ts'}],Array.from({length:17},()=>item()),[{...item(),data:'x'.repeat(16385)}]]){const f=fixture(prepared,[]);await assert.rejects(f.run(),/SEPIA_LSP_REFUSED/);assert.equal(f.requests.length,2,'follow-up dispatched before prepared data validation');}
 for(const calls of [{status:'accepted'},[{}],[{to:item(),fromRanges:[{start:{line:2,character:0},end:{line:1,character:0}}]}],Array.from({length:1025},()=>({to:item(),fromRanges:[]})),[{to:item(),fromRanges:Array.from({length:4097},()=>range)}]])await assert.rejects(fixture([item()],calls).run(),/SEPIA_LSP_REFUSED/);
});

it('LSP hierarchy bounds aggregate work and rejects hidden fields before follow-up',async()=>{
 let deep:any={};for(let i=0;i<18;i++)deep={nested:deep};
 for(const extra of [{data:deep},{command:'execute'},{name:'x'.repeat(1025)},{detail:'x'.repeat(2049)},{tags:[2]},{uri:3},{kind:0},{range:{...range,extra:'opaque'}},{selectionRange:{start:{line:-1,character:0},end:{line:0,character:1}}},{range:{start:{line:0,character:0,extra:true},end:range.end}}]){
  const f=fixture([{...item(),...extra}],[]);await assert.rejects(f.run(),/SEPIA_LSP_REFUSED/);assert.equal(f.requests.length,2);
 }
 await assert.rejects(fixture([item(),item()],Array.from({length:600},()=>({to:item(),fromRanges:[]}))).run(),/SEPIA_LSP_REFUSED/);
 await assert.rejects(fixture([item(),item()],[{to:item(),fromRanges:Array.from({length:3000},()=>range)}]).run(),/SEPIA_LSP_REFUSED/);
 await assert.rejects(fixture([item()],Array.from({length:300},()=>({to:item('x'.repeat(1024)),fromRanges:[]}))).run(),/SEPIA_LSP_REFUSED/);
 const result=await fixture([item()],[{to:{...item(),data:{private:'discarded'}},fromRanges:[]}]).run();assert.doesNotMatch(JSON.stringify(result),/discarded|private|data/);
});

it('LSP hierarchy validates its public envelope and rejects injected worker state',()=>{
 const good={items:[{item:item(),calls:[{to:item('other'),fromRanges:[range]}]}]};assert.equal(validHierarchyResult(good,'outgoing_calls'),true);
 for(const value of [null,[],{status:'ok'},{items:'no'},{items:Array.from({length:17},()=>good.items[0])},{items:[null]},{items:[{item:item(),calls:'no'}]},{items:[{item:{...item(),data:0},calls:[]}]},{items:[{item:item(),calls:[{to:{...item(),data:0},fromRanges:[]}]}]},{items:[{item:item(),calls:[],extra:true}]}])assert.equal(validHierarchyResult(value,'outgoing_calls'),false);
 for(const path of ['file:///etc/private.ts','file:///project/other.ts','https://outside.test/a.ts'])assert.throws(()=>languageResult({items:[{item:item('outside',path),calls:[]}]},new Set(['a.ts'])));
 for(const key of ['from','to']){
  const foreign=item('outside','file:///etc/private.ts');const result={items:[{item:item(),calls:[{[key]:foreign,fromRanges:[range]}]}]};assert.throws(()=>languageResult(result,new Set(['a.ts'])));
  foreign.uri='file:///server/lib.es5.d.ts';assert.match(JSON.stringify(languageResult(result,new Set(['a.ts']))),/typescript:lib.es5.d.ts/);
 }
 const packet={query:{action:'incoming_calls',path:'a.ts',line:0,character:10},sources:[{path:'a.ts',text:'function callee() {}'}]};assert.deepEqual(languageInput(packet),packet);
 for(const extra of [{item:item()},{data:{}},{command:'execute'},{targets:['a.ts']},{newName:'evil'}])assert.throws(()=>languageInput({...packet,query:{...packet.query,...extra}}));
});

it('LSP hierarchy operations are registered in the public tool schema',()=>{
 const tools:any[]=[];registerLsp({on:()=>{},registerTool:(tool:any)=>tools.push(tool)} as any);
 const lsp=tools.find(t=>t.name==='lsp');assert.ok(lsp);assert.equal(lsp.annotations.readOnlyHint,true);
 const actions=lsp.parameters.properties.action.anyOf.map((v:any)=>v.const);
 assert.ok(actions.includes('incoming_calls'));assert.ok(actions.includes('outgoing_calls'));
 assert.equal(lsp.parameters.properties.item,undefined);assert.equal(lsp.parameters.properties.data,undefined);
});
it('LSP tool description tells the model a completed catalog may be partial, in both languages',async()=>{
 const {tr}=await import('../extensions/shared/words.ts');
 for(const language of ['en','fr']){const text=tr('lsp.description',{},{SEPIA_LANGUAGE:language});
  for(const term of ['partial','omitted','notIndexed','projection-too-large','work-budget','unreadable','invalid-content','native-failure'])assert.ok(text.includes(term),`${language}: ${term}`);}
});

it('LSP hierarchy stops requesting after cumulative budget exhaustion',async()=>{
 const zero={start:{line:0,character:0},end:{line:0,character:0}},small={name:'',kind:12,uri:'file:///project/a.ts',range:zero,selectionRange:zero};
 for(const calls of [Array.from({length:513},()=>({to:small,fromRanges:[]}))]){
  // Two batches exceed the count budget but fit the independent byte budget.
  assert.ok(Buffer.byteLength(JSON.stringify({items:[{item:small,calls},{item:small,calls}]}))<256<<10);
  const f=fixture([item(),item(),item()],calls);await assert.rejects(f.run(),/SEPIA_LSP_REFUSED/);
  assert.equal(f.requests.length,4,'a third follow-up ran after the cumulative budget was exhausted');
 }
});
