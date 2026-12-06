/** Only authorized source bytes enter the index. Filtering result paths alone
 * cannot prevent inferred types or diagnostics leaking excluded content. */
import { folderEntries } from '../shared/folder-entries.ts';
import { resolve, relative, join } from 'node:path';
import { readRegularBytes, withNoLeaseWait } from '../shared/regular-file.ts';
export function sourceSnapshot(root:string,target:string,allowed:(file:string)=>boolean){
 const sources:Array<{path:string;text:string}>=[];const checked:string[]=[];let bytes=0,entries=0,omitted=0;
 const within=(file:string)=>{const p=relative(root,file);return !!p&&!p.startsWith('../')&&!p.startsWith('/')&&p!=='..';};
 const accept=(file:string)=>within(file)&&allowed(file);
 function visit(folder:string,depth:number){
  if(depth>24)throw new Error('SEPIA_LSP_REFUSED');
  for(const entry of folderEntries(folder).sort((a,b)=>Buffer.compare(a.bytes,b.bytes))){
   if(++entries>4096)throw new Error('SEPIA_LSP_REFUSED');
   if(!entry.spelled){omitted++;continue;}
   if(entry.text.startsWith('.')||entry.text==='node_modules'){omitted++;continue;}
   const file=join(folder,entry.text);if(!accept(file)){omitted++;continue;}
   if(entry.kind==='directory'){visit(file,depth+1);continue;}
   if(entry.kind!=='file'||! /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.text)){omitted++;continue;}
   if(sources.length>=256)throw new Error('SEPIA_LSP_REFUSED');
   const read=withNoLeaseWait(()=>readRegularBytes(file,256<<10,{follow:false,authorize:accept}));
   if(!('bytes' in read))throw new Error('SEPIA_LSP_REFUSED');
   const text=new TextDecoder('utf-8',{fatal:true}).decode(read.bytes),path=relative(root,file);bytes+=read.bytes.length+Buffer.byteLength(path);if(bytes>1<<20)throw new Error('SEPIA_LSP_REFUSED');
   sources.push({path,text});checked.push(file);
  }
 }
 const path=relative(root,resolve(root,target));if(!within(resolve(root,target))||!allowed(resolve(root,target)))throw new Error('SEPIA_LSP_REFUSED');
 visit(root,0);if(!sources.some(s=>s.path===path))throw new Error('SEPIA_LSP_REFUSED');
 return {path,sources,omitted,verify:(policy:(file:string)=>boolean)=>{if(checked.some(file=>!policy(file)))throw new Error('SEPIA_LSP_REFUSED');}};
}
