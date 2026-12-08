/** Restore only checkpoints produced by the private host. The request names a
 * current Read view, never supplies semantic data or a storage path. */
import {randomUUID} from 'node:crypto';
import {MonorepoIndex,type LanguageQuery} from './monorepo-index.ts';
import type {Policy} from './source-index.ts';
const fail=()=>new Error('SEPIA_LSP_REFUSED');
const MAX=8<<20;
type Query=(value:any,signal?:AbortSignal)=>Promise<any>;
type State={id:string;host:string;revision:string;entries:Array<[string,boolean]>;total:number;offset:number|null;mask?:string;building:boolean;text:string;download?:number;files:number};
export class CatalogResume {
 #state?:State;#busy=false;#closed=false;
 private catalog:MonorepoIndex;private query:Query;private policy:()=>Policy;private revision:()=>string;
 constructor(catalog:MonorepoIndex,query:Query,policy:()=>Policy,revision:()=>string){this.catalog=catalog;this.query=query;this.policy=policy;this.revision=revision;}
 close(){this.#closed=true;this.#state=undefined;}
 #alive(signal?:AbortSignal){if(this.#closed||signal?.aborted)throw fail();}
 #view(state:State){
  if(this.revision()!==state.revision)throw fail();const allowed=this.policy(),mask=Buffer.alloc(Math.ceil(state.total/8));
  state.entries.forEach(([path],i)=>{if(allowed(path==='.'?'/project':'/project/'+path))mask[i>>3]!|=1<<(i&7);});
  if(this.revision()!==state.revision)throw fail();return mask.toString('base64');
 }
 #page(state:State,reply:any){
  if(reply?.available!==true||reply.cursor!==state.host||reply.total!==state.total||!Array.isArray(reply.items)||!reply.items.length||reply.items.length>48)throw fail();
  for(const entry of reply.items){
   if(!Array.isArray(entry)||entry.length!==2||typeof entry[0]!=='string'||typeof entry[1]!=='boolean'||entry[0].length>4096||entry[0].startsWith('/')||entry[0].split('/').some((s:string)=>s==='..'||s==='')||/[\\\x00-\x1f\x7f]/.test(entry[0]))throw fail();state.entries.push([entry[0],entry[1]]);
  }
  if(state.entries.length>state.total||reply.next!==(state.entries.length===state.total?null:state.entries.length))throw fail();state.offset=reply.next;
 }
 async refresh(cursor:string|undefined,allowed:Policy,query:LanguageQuery,signal?:AbortSignal):Promise<any>{
  this.#alive(signal);if(this.#busy)throw fail();this.#busy=true;
  try{
   if(cursor&&!cursor.startsWith('catalog:'))return await this.catalog.refresh(cursor,allowed,query,signal);
   if(!cursor){
    this.#state=undefined;const revision=this.revision();let first:any;
    try{first=await this.query({kind:'catalog',action:'manifest'},signal);}catch{this.#alive(signal);return await this.catalog.refresh(undefined,allowed,query,signal);}
    this.#alive(signal);if(first?.available===false)return await this.catalog.refresh(undefined,allowed,query,signal);
    if(this.revision()!==revision||first?.available!==true||typeof first.cursor!=='string'||first.cursor.length>64||!Number.isSafeInteger(first.total)||first.total<1||first.total>100000)throw fail();
    this.#state={id:'catalog:'+randomUUID(),host:first.cursor,revision,entries:[],total:first.total,offset:0,building:false,text:'',files:0};this.#page(this.#state,first);
   }
   const state=this.#state;if(!state||cursor&&state.id!==cursor||this.revision()!==state.revision)throw fail();
   const progress=()=>({cursor:state.id,complete:false,files:state.files,phase:state.offset!==null?'discovering':'indexing',generation:this.catalog.generation});
   for(let pages=0;state.offset!==null&&pages<15;pages++){
    const reply=await this.query({kind:'catalog',action:'manifest',cursor:state.host,offset:state.offset},signal);this.#alive(signal);if(this.revision()!==state.revision)throw fail();this.#page(state,reply);
   }
   if(state.offset!==null)return progress();
   const mask=this.#view(state);if(state.mask!==undefined&&state.mask!==mask)throw fail();state.mask=mask;
   if(state.download===undefined){
    const reply=await this.query({kind:'catalog',action:'index',cursor:state.host,...(state.building?{}:{mask,policy:state.revision})},signal);this.#alive(signal);
    if(reply?.available===false){this.#state=undefined;return await this.catalog.refresh(undefined,allowed,query,signal);}
    if(reply?.available!==true||typeof reply.complete!=='boolean'||!Number.isSafeInteger(reply.files)||reply.files<0||reply.files>state.total)throw fail();state.files=reply.files;state.building=true;
    if(!reply.complete)return progress();if(!Number.isSafeInteger(reply.bytes)||reply.bytes<1||reply.bytes>MAX)throw fail();state.download=0;
   }
   for(let chunks=0;chunks<8;chunks++){
    const reply=await this.query({kind:'catalog',action:'read',cursor:state.host,offset:state.download},signal);this.#alive(signal);
    if(reply?.available!==true||typeof reply.chunk!=='string'||!reply.chunk.length||reply.chunk.length>65536)throw fail();state.text+=reply.chunk;if(Buffer.byteLength(state.text)>MAX)throw fail();
    if(reply.next!==null){if(reply.next!==state.text.length)throw fail();state.download=reply.next;continue;}
    const attest=async(currentSignal?:AbortSignal)=>{
     this.#alive(currentSignal);if(this.#view(state)!==state.mask)throw fail();
     const answer=await this.query({kind:'catalog',action:'verify',cursor:state.host},currentSignal);
     this.#alive(currentSignal);if(answer?.available!==true||this.#view(state)!==state.mask)throw fail();
    };
    const result=await this.catalog.restore(JSON.parse(state.text),attest,this.policy(),signal,true);state.text='';this.#state=undefined;
    return {...result,cursor:null,phase:'ready',generation:this.catalog.generation};
   }
   return progress();
  }catch(error){this.#state=undefined;throw error;}finally{this.#busy=false;}
 }
}
