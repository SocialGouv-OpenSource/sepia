/** Host-owned content-addressed LSP artifacts. Workers supply authorized source
 * projections, never cache paths, keys or stored results. Only successful native
 * answers are persisted; restarting still rescans/rechecks worker read authority. */
import {createHash} from 'node:crypto';
import {mkdirSync,lstatSync,realpathSync,readlinkSync,closeSync,openSync,fsyncSync,writeFileSync,renameSync,unlinkSync,constants} from 'node:fs';
import {isAbsolute,normalize} from 'node:path';
import {holdFolder,folderReader,readRegularBytes} from '../shared/regular-file.ts';
import {withPiLock} from '../shared/pi-lock.ts';
const fail=()=>new Error('SEPIA_LSP_CACHE_REFUSED');
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const FILE_BYTES=512<<10;
export type CacheAuthority={key:string;valid:()=>boolean};
export class SemanticCache {
 readonly #folder:string;readonly #entries:number;readonly #bytes:number;readonly #fileBytes:number;
 constructor(folder:string,limits={entries:8192,bytes:64<<20},kind:"artifact"|"catalog"="artifact"){
  if(kind!=="artifact"&&kind!=="catalog")throw fail();this.#fileBytes=kind==="catalog"?64<<20:FILE_BYTES;
  if(!isAbsolute(folder)||normalize(folder)!==folder||folder==='/'||!Number.isSafeInteger(limits.entries)||limits.entries<1||limits.entries>8192||!Number.isSafeInteger(limits.bytes)||limits.bytes<512||limits.bytes>64<<20)throw fail();
  this.#folder=folder;this.#entries=limits.entries;this.#bytes=limits.bytes;
 }
 async #locked<T>(signal:AbortSignal,valid:()=>boolean,scan:boolean,run:(path:string,files:{name:string;size:number;time:number}[])=>T):Promise<T>{
  if(signal.aborted||!valid())throw fail();mkdirSync(this.#folder,{recursive:true,mode:0o700});
  if(realpathSync(this.#folder)!==this.#folder)throw fail();
  const fd=holdFolder(this.#folder),path=`/proc/self/fd/${fd}`;
  try{return await withPiLock(path+'/guard',()=>{
   if(signal.aborted||!valid()||readlinkSync(path)!==this.#folder)throw fail();
   const directory=lstatSync(this.#folder);if(directory.uid!==process.getuid!()||(directory.mode&0o077)!==0)throw fail();
   const files:{name:string;size:number;time:number}[]=[];if(!scan)return run(path,files);
   const reader=folderReader(path);let count=0,total=0;
   try{for(;;){const entry=reader.next();if(!entry)break;if(++count>this.#entries+2)throw fail();const name=entry.name.toString('utf8');
    if(name==='guard.lock'&&entry.isDirectory())continue;
    if(name!=='pending'&&!/^[a-f0-9]{64}\.json$/.test(name)||!entry.isFile())throw fail();
    const stat=lstatSync(path+'/'+name);if(!stat.isFile()||stat.nlink!==1||stat.uid!==process.getuid!()||(stat.mode&0o077)!==0||stat.size>this.#fileBytes)throw fail();
    if(name==='pending'){unlinkSync(path+'/'+name);continue;}
    files.push({name,size:stat.size,time:stat.mtimeMs});total+=stat.size;
   }}finally{reader.close();}
   if(files.length>this.#entries||total>this.#bytes)throw fail();
   const result=run(path,files);if(signal.aborted||!valid()||readlinkSync(path)!==this.#folder)throw fail();return result;
  },{waitMs:1000});}finally{closeSync(fd);}
 }
 async run<T>(namespace:string,input:unknown,signal:AbortSignal,compute:()=>Promise<T>,valid:()=>boolean=()=>true,replace=false):Promise<{value:T;cache:'hit'|'stored'|'bypassed'}>{
  if(typeof replace!=='boolean'||!/^[a-f0-9]{64}$/.test(namespace)||signal.aborted||!valid())throw fail();const encoded=JSON.stringify(input);if(Buffer.byteLength(encoded)>2<<20)throw fail();
  const key=digest('sepia-semantic-v1\n'+namespace+'\n'+encoded),name=key+'.json';
  const cached=replace?undefined:await this.#locked(signal,valid,false,(path)=>{
   const stat=lstatSync(path+'/'+name,{throwIfNoEntry:false});if(!stat)return undefined;
   if(!stat.isFile()||stat.nlink!==1||stat.uid!==process.getuid!()||(stat.mode&0o077)!==0||stat.size>this.#fileBytes)throw fail();
   const read=readRegularBytes(path+'/'+name,this.#fileBytes,{follow:false});if(!('bytes' in read))throw fail();
   try{const saved=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(read.bytes));
    if(Object.keys(saved).sort().join(',')!=='data,key,sha256,version'||saved.version!==1||saved.key!==key||typeof saved.data!=='string'||saved.sha256!==digest(saved.data))throw fail();
    return {value:JSON.parse(saved.data) as T};
   }catch{unlinkSync(path+'/'+name);return undefined;}
  });
  if(signal.aborted||!valid())throw fail();if(cached)return {value:cached.value,cache:'hit'};
  const value=await compute();if(signal.aborted||!valid())throw fail();const data=JSON.stringify(value),saved=JSON.stringify({version:1,key,data,sha256:digest(data)}),size=Buffer.byteLength(saved);
  if(size>this.#fileBytes||size>this.#bytes)return {value,cache:'bypassed'};
  await this.#locked(signal,valid,true,(path,files)=>{
   let total=files.reduce((n,f)=>n+f.size,0),count=files.length;const previous=files.find(f=>f.name===name);
   if(previous){total-=previous.size;count--;}
   for(const file of files.filter(f=>f.name!==name).sort((a,b)=>a.time-b.time||a.name.localeCompare(b.name))){
    if(count<this.#entries&&total+size<=this.#bytes)break;unlinkSync(path+'/'+file.name);count--;total-=file.size;
   }
   if(count>=this.#entries||total+size>this.#bytes||signal.aborted||!valid())throw fail();
   const temporary=path+'/pending';
   try{writeFileSync(temporary,saved,{flag:'wx',mode:0o600,flush:true});if(signal.aborted||!valid())throw fail();renameSync(temporary,path+'/'+name);
    const directory=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY);try{fsyncSync(directory);}finally{closeSync(directory);}
   }finally{try{unlinkSync(temporary);}catch{}}
  });
  if(signal.aborted||!valid())throw fail();return {value:JSON.parse(data),cache:'stored'};
 }
}

/** The cache is acceleration, never admission. Storage failure falls back to one
 * native computation; a completed native answer survives a failed cache write.
 * Native failure, uncertain cleanup, revocation and cancellation never retry. */
export async function queryWithCache<T>(cache:SemanticCache,namespace:string,input:unknown,signal:AbortSignal,compute:()=>Promise<T>,authority?:CacheAuthority):Promise<{value:T;cache:'hit'|'stored'|'bypassed'}>{
 if(authority&&(typeof authority.key!=='string'||authority.key.length>4096||typeof authority.valid!=='function'))throw fail();
 const valid=()=>!authority||authority.valid(),alive=()=>{if(signal.aborted||!valid())throw fail();};alive();
 const scope=authority?digest('authority-v1\n'+namespace+'\n'+authority.key):namespace;
 let attempted=false,completed:{value:T}|undefined;
 const once=async()=>{attempted=true;const value=await compute();alive();completed={value};return value;};
 try{const saved=await cache.run(scope,input,signal,once,valid);alive();return saved;}
 catch(error){alive();if(attempted&&!completed)throw error;return {value:completed?completed.value:await once(),cache:'bypassed'};}
}
