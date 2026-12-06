/** Bounded JSON-RPC/LSP over a native-owned stdio pair. Server messages are data;
 * neither commands, workspace edits nor dynamic registrations are executed. */
import type { Readable, Writable } from 'node:stream';
export const lspFailure=()=>new Error('SEPIA_LSP_REFUSED');
export class LspClient {
 #input:Writable; #output:Readable; #pending=Buffer.alloc(0); #bytes=0; #frames=0; #id=0; #closed=false;
 #waiting=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void}>();
 constructor(input:Writable,output:Readable){
  this.#input=input;this.#output=output;
  input.on('error',()=>this.close());output.on('error',()=>this.close());output.on('end',()=>this.close());
  output.on('data',(chunk:Buffer)=>{try{this.#accept(chunk);}catch{this.close();}});
 }
 close(){if(this.#closed)return;this.#closed=true;for(const w of this.#waiting.values())w.reject(lspFailure());this.#waiting.clear();}
 #send(value:unknown){if(this.#closed)throw lspFailure();const body=Buffer.from(JSON.stringify(value));if(body.length>2<<20||this.#input.writableLength>4<<20)throw lspFailure();this.#input.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`),body]));}
 notify(method:string,params?:unknown){this.#send({jsonrpc:'2.0',method,...(params===undefined?{}:{params})});}
 request(method:string,params?:unknown):Promise<any>{
  if(this.#closed||this.#waiting.size>=4)return Promise.reject(lspFailure());
  const id=++this.#id;return new Promise((resolve,reject)=>{this.#waiting.set(id,{resolve,reject});try{this.#send({jsonrpc:'2.0',id,method,...(params===undefined?{}:{params})});}catch{this.#waiting.delete(id);reject(lspFailure());}});
 }
 #accept(chunk:Buffer){
  this.#bytes+=chunk.length;if(this.#bytes>8<<20)throw lspFailure();this.#pending=Buffer.concat([this.#pending,chunk]);
  for(;;){
   const at=this.#pending.indexOf('\r\n\r\n');if(at<0){if(this.#pending.length>4096)throw lspFailure();return;}if(at>4096)throw lspFailure();
   const header=this.#pending.subarray(0,at).toString('ascii');
   const rows=header.split('\r\n');const lengths=rows.filter(s=>/^Content-Length:/i.test(s));
   if(lengths.length!==1||!/^Content-Length: [1-9][0-9]{0,6}$/i.test(lengths[0]!)||rows.some(s=>!/^Content-(Length|Type): /i.test(s)))throw lspFailure();
   const size=Number(lengths[0]!.split(': ')[1]);if(size>1<<20)throw lspFailure();if(this.#pending.length<at+4+size)return;
   const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(this.#pending.subarray(at+4,at+4+size)));this.#pending=this.#pending.subarray(at+4+size);
   if(++this.#frames>4096||!value||Array.isArray(value)||value.jsonrpc!=='2.0')throw lspFailure();
   if('method' in value){
    if(typeof value.method!=='string')throw lspFailure();
    if('id' in value){
     if(typeof value.id!=='string'&&!Number.isSafeInteger(value.id))throw lspFailure();
     if(value.method==='workspace/configuration'&&Array.isArray(value.params?.items)&&value.params.items.length<=32)this.#send({jsonrpc:'2.0',id:value.id,result:value.params.items.map(()=>({}))});
     else this.#send({jsonrpc:'2.0',id:value.id,error:{code:-32601,message:'Unsupported client operation'}});
    }
    continue;
   }
   if(!Number.isSafeInteger(value.id))throw lspFailure();const w=this.#waiting.get(value.id);if(!w||('result' in value)===('error' in value))throw lspFailure();this.#waiting.delete(value.id);
   if('error' in value)w.reject(lspFailure());else w.resolve(value.result);
  }
 }
}
export const actions={definition:['textDocument/definition','definitionProvider'],references:['textDocument/references','referencesProvider'],hover:['textDocument/hover','hoverProvider'],symbols:['textDocument/documentSymbol','documentSymbolProvider'],diagnostics:['textDocument/diagnostic','diagnosticProvider']} as const;
export type LspAction=keyof typeof actions;
export type LspQuery={action:LspAction;path:string;line?:number;character?:number};
/** Require the operation's real result shape; a transport acknowledgement is
 * never a definition, symbol list or diagnostic report. */
export function validLspResult(action:LspAction,value:any):boolean {
 const point=(p:any)=>p&&Number.isSafeInteger(p.line)&&p.line>=0&&Number.isSafeInteger(p.character)&&p.character>=0;
 const range=(r:any)=>r&&point(r.start)&&point(r.end)&&(r.end.line>r.start.line||r.end.line===r.start.line&&r.end.character>=r.start.character);
 const location=(v:any)=>v&&typeof v.uri==='string'&&range(v.range);
 const definition=(v:any)=>location(v)||v&&typeof v.targetUri==='string'&&range(v.targetRange)&&range(v.targetSelectionRange);
 const text=(v:any)=>typeof v==='string'||v&&typeof v.value==='string'&&(v.kind==='plaintext'||v.kind==='markdown'||typeof v.language==='string');
 const symbol=(v:any,depth=0):boolean=>depth<=32&&v&&typeof v.name==='string'&&Number.isInteger(v.kind)&&v.kind>=1&&v.kind<=26&&(location(v.location)||range(v.range)&&range(v.selectionRange))&&(v.children===undefined||Array.isArray(v.children)&&v.children.every((s:any)=>symbol(s,depth+1)));
 if(action==='definition')return value===null||definition(value)||Array.isArray(value)&&value.every(definition);
 if(action==='references')return value===null||Array.isArray(value)&&value.every(location);
 if(action==='hover')return value===null||value&&(text(value.contents)||Array.isArray(value.contents)&&value.contents.every(text))&&(value.range===undefined||range(value.range));
 if(action==='symbols')return Array.isArray(value)&&value.every(v=>symbol(v));
 return action==='diagnostics'&&value?.kind==='full'&&Array.isArray(value.items)&&value.items.every((v:any)=>v&&typeof v.message==='string'&&range(v.range));
}
export async function queryLsp(client:LspClient,query:LspQuery,text:string):Promise<unknown>{
 const initialized=await client.request('initialize',{processId:null,rootUri:'file:///project',capabilities:{general:{positionEncodings:['utf-16']},textDocument:{hover:{contentFormat:['plaintext']},diagnostic:{}}}});
 const capability=actions[query.action];if(!capability||initialized?.capabilities?.positionEncoding!=='utf-16'||!initialized.capabilities[capability[1]])throw lspFailure();
 client.notify('initialized',{});
 const uri='file:///project/'+query.path.split('/').map(encodeURIComponent).join('/');
 client.notify('textDocument/didOpen',{textDocument:{uri,languageId:/\.(?:[cm]?ts|tsx)$/.test(query.path)?'typescript':'javascript',version:1,text}});
 const params:any={textDocument:{uri}};
 if(query.action!=='symbols'&&query.action!=='diagnostics')params.position={line:query.line,character:query.character};
 if(query.action==='references')params.context={includeDeclaration:true};
 const result=await client.request(capability[0],params);if(!validLspResult(query.action,result))throw lspFailure();
 if(await client.request('shutdown')!==null)throw lspFailure();client.notify('exit');return result;
}
