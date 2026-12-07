/** Call-hierarchy state belongs to this single confined server invocation. Never
 * accept an item from the worker or return the server's opaque data to it. */
export type HierarchyAction='incoming_calls'|'outgoing_calls';
const fail=():never=>{throw new Error('SEPIA_LSP_REFUSED');};
const object=(v:any)=>v&&typeof v==='object'&&!Array.isArray(v);
const point=(p:any)=>object(p)&&Object.keys(p).sort().join(',')==='character,line'&&Number.isSafeInteger(p.line)&&p.line>=0&&Number.isSafeInteger(p.character)&&p.character>=0;
const before=(a:any,b:any)=>a.line<b.line||a.line===b.line&&a.character<=b.character;
const range=(r:any)=>object(r)&&Object.keys(r).sort().join(',')==='end,start'&&point(r.start)&&point(r.end)&&before(r.start,r.end);
function item(value:any){
 if(!object(value)||Object.keys(value).some(k=>!['name','kind','uri','range','selectionRange','detail','tags','data'].includes(k))||typeof value.name!=='string'||value.name.length>1024||!Number.isInteger(value.kind)||value.kind<1||value.kind>26||typeof value.uri!=='string'||value.uri.length>2048||!range(value.range)||!range(value.selectionRange)||!before(value.range.start,value.selectionRange.start)||!before(value.selectionRange.end,value.range.end))return fail();
 if(value.detail!==undefined&&(typeof value.detail!=='string'||value.detail.length>2048)||value.tags!==undefined&&(!Array.isArray(value.tags)||value.tags.length>1||value.tags.some((v:unknown)=>v!==1)))return fail();
 return {name:value.name,kind:value.kind,uri:value.uri,range:value.range,selectionRange:value.selectionRange,...(value.detail===undefined?{}:{detail:value.detail}),...(value.tags===undefined?{}:{tags:value.tags})};
}
function call(value:any,action:HierarchyAction){
 const key=action==='incoming_calls'?'from':'to';
 if(!object(value)||Object.keys(value).sort().join(',')!==[key,'fromRanges'].sort().join(',')||!Array.isArray(value.fromRanges)||value.fromRanges.length>4096||!value.fromRanges.every(range))return fail();
 return {[key]:item(value[key]),fromRanges:value.fromRanges};
}
function opaque(value:any,depth=0):void{
 if(depth>16)return fail();
 if(value&&typeof value==='object')for(const v of Object.values(value))opaque(v,depth+1);
}
export function validHierarchyResult(value:any,action:HierarchyAction):boolean{
 try{
  if(!object(value)||Object.keys(value).join(',')!=='items'||!Array.isArray(value.items)||value.items.length>16)return false;
  let calls=0,ranges=0;
  for(const entry of value.items){
   if(!object(entry)||Object.keys(entry).sort().join(',')!=='calls,item'||!Array.isArray(entry.calls))return false;
   item(entry.item);if(Object.hasOwn(entry.item,'data'))return false;
   calls+=entry.calls.length;if(calls>1024)return false;
   for(const c of entry.calls){call(c,action);if(Object.hasOwn(c[action==='incoming_calls'?'from':'to'],'data'))return false;ranges+=c.fromRanges.length;if(ranges>4096)return false;}
  }
  return Buffer.byteLength(JSON.stringify(value))<=256<<10;
 }catch{return false;}
}
export async function queryHierarchy(client:{request(method:string,params?:unknown):Promise<any>},action:HierarchyAction,params:unknown,uris:ReadonlySet<string>){
 const prepared=await client.request('textDocument/prepareCallHierarchy',params);
 if(prepared!==null&&(!Array.isArray(prepared)||prepared.length>16))return fail();
 const items=(prepared??[]).map((value:any)=>{
  const clean=item(value);if(!uris.has(value.uri))return fail();
  if(value.data!==undefined){if(Buffer.byteLength(JSON.stringify(value.data))>16384)return fail();opaque(value.data);}
  return {original:value,clean};
 });
 const result:{items:{item:ReturnType<typeof item>;calls:ReturnType<typeof call>[]}[]}={items:[]};
 for(const entry of items){
  const response=await client.request(action==='incoming_calls'?'callHierarchy/incomingCalls':'callHierarchy/outgoingCalls',{item:entry.original});
  if(response!==null&&(!Array.isArray(response)||response.length>1024))return fail();
  result.items.push({item:entry.clean,calls:(response??[]).map((v:any)=>call(v,action))});
  if(!validHierarchyResult(result,action))return fail();
 }
 return result;
}
