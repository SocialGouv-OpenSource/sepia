/** Bounded JSON-RPC/LSP over a native-owned stdio pair. Server messages are data;
 * neither commands, workspace edits nor dynamic registrations are executed. */
import type { Readable, Writable } from 'node:stream';
import {queryHierarchy,validHierarchyResult} from '../extensions/lsp/hierarchy.ts';
import {validTextEdits} from '../extensions/lsp/edit-data.ts';
import { languageOf } from '../extensions/lsp/languages.ts';
export const lspFailure=()=>new Error('SEPIA_LSP_REFUSED');
export class LspClient {
 #input:Writable; #output:Readable; #pending=Buffer.alloc(0); #bytes=0; #frames=0; #id=0; #closed=false; #remote=false;
 #pullRegistered=false;#registrations=new Set<string>();#registration?:{resolve:()=>void;reject:(e:Error)=>void};
 #waiting=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void}>();
 constructor(input:Writable,output:Readable){
  this.#input=input;this.#output=output;
  // A peer that ends or breaks its pipes is told apart from a close of ours, which
  // includes a close on a malformed frame: only the first sets `endedRemotely`.
  const ended=()=>{if(!this.#closed)this.#remote=true;this.close();};
  input.on('error',ended);output.on('error',ended);output.on('end',ended);
  output.on('data',(chunk:Buffer)=>{try{this.#accept(chunk);}catch{this.close();}});
 }
 /** Whether the channel closed because the peer ended or broke its pipes, never by `close()`. */
 get endedRemotely(){return this.#remote;}
 close(){if(this.#closed)return;this.#closed=true;this.#registration?.reject(lspFailure());this.#registration=undefined;for(const w of this.#waiting.values())w.reject(lspFailure());this.#waiting.clear();}
 #send(value:unknown){if(this.#closed)throw lspFailure();const body=Buffer.from(JSON.stringify(value));if(body.length>2<<20||this.#input.writableLength>4<<20)throw lspFailure();this.#input.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`),body]));}
 notify(method:string,params?:unknown){this.#send({jsonrpc:'2.0',method,...(params===undefined?{}:{params})});}
 request(method:string,params?:unknown):Promise<any>{
  if(this.#closed||this.#waiting.size>=4)return Promise.reject(lspFailure());
  const id=++this.#id;return new Promise((resolve,reject)=>{this.#waiting.set(id,{resolve,reject});try{this.#send({jsonrpc:'2.0',id,method,...(params===undefined?{}:{params})});}catch{this.#waiting.delete(id);reject(lspFailure());}});
 }
 registeredDiagnostics():Promise<void>{
  if(this.#closed||this.#registration)return Promise.reject(lspFailure());
  if(this.#pullRegistered)return Promise.resolve();
  return new Promise((resolve,reject)=>{this.#registration={resolve,reject};});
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
     if(value.method==='client/registerCapability'&&validDiagnosticRegistration(value.params)&&(this.#registrations.size<2||this.#registrations.has(value.params.registrations[0].id))){
      this.#registrations.add(value.params.registrations[0].id);
      this.#pullRegistered=true;this.#send({jsonrpc:'2.0',id:value.id,result:null});this.#registration?.resolve();this.#registration=undefined;
     }else if(value.method==='workspace/diagnostic/refresh'&&this.#pullRegistered){
      // A refresh asks the client to pull again; the current request already uses
      // a fresh immutable projection. No command, watcher or background work runs.
      this.#send({jsonrpc:'2.0',id:value.id,result:null});
     }else if(value.method==='client/unregisterCapability'&&Array.isArray(value.params?.unregisterations)&&value.params.unregisterations.length===1&&value.params.unregisterations[0].method==='textDocument/diagnostic'&&this.#registrations.has(value.params.unregisterations[0].id)){
      this.#registrations.delete(value.params.unregisterations[0].id);this.#pullRegistered=this.#registrations.size>0;this.#send({jsonrpc:'2.0',id:value.id,result:null});
     }else if(value.method==='workspace/configuration'&&Array.isArray(value.params?.items)&&value.params.items.length<=32)this.#send({jsonrpc:'2.0',id:value.id,result:value.params.items.map((item:any)=>languageSettings(item?.section))});
     else this.#send({jsonrpc:'2.0',id:value.id,error:{code:-32601,message:'Unsupported client operation'}});
    }
    continue;
   }
   if(!Number.isSafeInteger(value.id))throw lspFailure();const w=this.#waiting.get(value.id);if(!w||('result' in value)===('error' in value))throw lspFailure();this.#waiting.delete(value.id);
   if('error' in value)w.reject(lspFailure());else w.resolve(value.result);
  }
 }
}
/** The sole dynamic registration we interpret is a read-only diagnostic request.
 * Selectors, executable commands, watcher registrations and other methods fail closed. */
export function validDiagnosticRegistration(value:any):boolean {
 const r=value?.registrations;
 return Array.isArray(r)&&r.length===1&&typeof r[0]?.id==='string'&&r[0].id.length>0&&r[0].id.length<=200&&r[0].method==='textDocument/diagnostic'&&r[0].registerOptions?.documentSelector===null;
}
/** These are client-owned constants, never settings supplied by the workspace. */
export function languageSettings(section:unknown):unknown {
 if(section==='python')return {pythonPath:'/disabled/python'};
 if(section==='python.analysis')return {autoSearchPaths:false,useLibraryCodeForTypes:false,diagnosticMode:'openFilesOnly',typeCheckingMode:'basic',autoImportCompletions:false};
 if(section==='pyright')return {disableOrganizeImports:true};
 return {};
}
export const actions={incoming_calls:['textDocument/prepareCallHierarchy','callHierarchyProvider'],outgoing_calls:['textDocument/prepareCallHierarchy','callHierarchyProvider'],rename:['textDocument/rename','renameProvider'],formatting:['textDocument/formatting','documentFormattingProvider'],code_actions:['textDocument/codeAction','codeActionProvider'],symbols_batch:['textDocument/documentSymbol','documentSymbolProvider'],definition:['textDocument/definition','definitionProvider'],references:['textDocument/references','referencesProvider'],hover:['textDocument/hover','hoverProvider'],symbols:['textDocument/documentSymbol','documentSymbolProvider'],diagnostics:['textDocument/diagnostic','diagnosticProvider'],workspace_symbols:['workspace/symbol','workspaceSymbolProvider']} as const;
export type LspAction=keyof typeof actions;
export type LspQuery={action:LspAction;path:string;line?:number;character?:number;query?:string;targets?:string[];newName?:string};
/** Require the operation's real result shape; a transport acknowledgement is
 * never a definition, symbol list or diagnostic report. */
export function validLspResult(action:LspAction,value:any):boolean {
 const point=(p:any)=>p&&Number.isSafeInteger(p.line)&&p.line>=0&&Number.isSafeInteger(p.character)&&p.character>=0;
 const range=(r:any)=>r&&point(r.start)&&point(r.end)&&(r.end.line>r.start.line||r.end.line===r.start.line&&r.end.character>=r.start.character);
 const location=(v:any)=>v&&typeof v.uri==='string'&&range(v.range);
 const definition=(v:any)=>location(v)||v&&typeof v.targetUri==='string'&&range(v.targetRange)&&range(v.targetSelectionRange);
 const text=(v:any)=>typeof v==='string'||v&&typeof v.value==='string'&&(v.kind==='plaintext'||v.kind==='markdown'||typeof v.language==='string');
 const symbol=(v:any,depth=0):boolean=>depth<=32&&v&&typeof v.name==='string'&&Number.isInteger(v.kind)&&v.kind>=1&&v.kind<=26&&(location(v.location)||range(v.range)&&range(v.selectionRange))&&(v.children===undefined||Array.isArray(v.children)&&v.children.every((s:any)=>symbol(s,depth+1)));
 if(action==='incoming_calls'||action==='outgoing_calls')return validHierarchyResult(value,action);
 if(action==='rename')return value!==null&&typeof value==='object'&&!Array.isArray(value);
 if(action==='formatting')return validTextEdits(value);
 if(action==='code_actions')return value===null||Array.isArray(value);
 if(action==='definition')return value===null||definition(value)||Array.isArray(value)&&value.every(definition);
 if(action==='references')return value===null||Array.isArray(value)&&value.every(location);
 if(action==='hover')return value===null||value&&(text(value.contents)||Array.isArray(value.contents)&&value.contents.every(text))&&(value.range===undefined||range(value.range));
 if(action==='symbols_batch')return Array.isArray(value)&&value.every(v=>typeof v?.uri==='string'&&validLspResult('symbols',v.symbols));
 if(action==='symbols'||action==='workspace_symbols')return Array.isArray(value)&&value.every(v=>symbol(v));
 return action==='diagnostics'&&value?.kind==='full'&&Array.isArray(value.items)&&value.items.every((v:any)=>v&&typeof v.message==='string'&&range(v.range));
}
/** gopls v0.21.1 Diagnostic constructs RelatedFullDocumentDiagnosticReport
 * with Items but omits Kind (internal/server/diagnostics.go). Only normalize that
 * exact observed shape after a completed pull request; never a push notification. */
export function completedDiagnostic(language:string,value:any):unknown {
 if(language==='go'&&value&&Object.keys(value).sort().join(',')==='items,kind'&&value.kind===''&&Array.isArray(value.items))return {...value,kind:'full'};
 return value;
}
export async function queryLsp(client:LspClient,query:LspQuery,text:string,sources:readonly {path:string;text:string}[]=[{path:query.path,text}]):Promise<unknown>{
 const language=languageOf(query.path);if(!language)throw lspFailure();
 const initialized=await client.request('initialize',{processId:null,rootUri:'file:///project',workspaceFolders:[{uri:'file:///project',name:'source snapshot'}],...(language==='go'?{initializationOptions:{pullDiagnostics:true}}:{}),capabilities:{general:{positionEncodings:['utf-16']},textDocument:{hover:{contentFormat:['plaintext']},diagnostic:{dynamicRegistration:language==='python'}}}});
 const capability=actions[query.action];const caps=initialized?.capabilities;
 // LSP defaults to UTF-16 when a server omits positionEncoding.
 if(!capability||!caps||caps.positionEncoding!==undefined&&caps.positionEncoding!=='utf-16')throw lspFailure();
 const dynamicDiagnostics=query.action==='diagnostics'&&language==='python'&&!caps.diagnosticProvider;
 if(!dynamicDiagnostics&&!caps[capability[1]])throw lspFailure();
 client.notify('initialized',{});
 if(dynamicDiagnostics)await client.registeredDiagnostics();
 const uri='file:///project/'+query.path.split('/').map(encodeURIComponent).join('/');
 const languageId=(path:string)=>language==='typescript'?(/\.tsx$/.test(path)?'typescriptreact':/\.jsx$/.test(path)?'javascriptreact':/\.[cm]?ts$/.test(path)?'typescript':'javascript'):language;
 // Open every projected source at the same explicit version. Reverse callers
 // must be known to servers that discover only open documents (notably Pyright).
 for(const source of sources){const at='file:///project/'+source.path.split('/').map(encodeURIComponent).join('/');client.notify('textDocument/didOpen',{textDocument:{uri:at,languageId:languageId(source.path),version:1,text:source.text}});}
 const params:any=query.action==='workspace_symbols'?{query:query.query??''}:{textDocument:{uri}};
 if(!['symbols','symbols_batch','diagnostics','workspace_symbols','formatting','code_actions'].includes(query.action))params.position={line:query.line,character:query.character};
 if(query.action==='rename')params.newName=query.newName;
 if(query.action==='formatting')params.options={tabSize:2,insertSpaces:true};
 if(query.action==='code_actions'){params.range={start:{line:query.line,character:query.character},end:{line:query.line,character:query.character}};params.context={diagnostics:[],only:['quickfix','refactor.rewrite','source.organizeImports']};}
 if(query.action==='references')params.context={includeDeclaration:true};
 let response:any;
 if(query.action==='incoming_calls'||query.action==='outgoing_calls'){
  response=await queryHierarchy(client,query.action,params,new Set(sources.map(s=>'file:///project/'+s.path.split('/').map(encodeURIComponent).join('/'))));
 }else if(query.action==='symbols_batch'){
  response=[];for(const source of sources.filter(s=>(query.targets??[query.path]).includes(s.path))){const at='file:///project/'+source.path.split('/').map(encodeURIComponent).join('/');
   response.push({uri:at,symbols:await client.request('textDocument/documentSymbol',{textDocument:{uri:at}})});
  }
 }else response=await client.request(capability[0],params);const result=query.action==='diagnostics'?completedDiagnostic(language,response):response;if(!validLspResult(query.action,result))throw lspFailure();
 if(await client.request('shutdown')!==null)throw lspFailure();client.notify('exit');return result;
}
