/** Turn server edits into bounded data only. No workspace resource operation,
 * command, annotation or server-selected path can reach the filesystem here. */
export type Position={line:number;character:number};
export type TextEdit={range:{start:Position;end:Position};newText:string};
export type FileEdits={path:string;edits:TextEdit[]};
const fail=()=>new Error('SEPIA_LSP_REFUSED');
const object=(v:any)=>v&&typeof v==='object'&&!Array.isArray(v);
export function validTextEdits(value:any):value is TextEdit[]{
 const point=(v:any)=>object(v)&&Object.keys(v).sort().join(',')==='character,line'&&Number.isSafeInteger(v.line)&&v.line>=0&&Number.isSafeInteger(v.character)&&v.character>=0;
 return Array.isArray(value)&&value.length<=4096&&value.every(v=>object(v)&&Object.keys(v).sort().join(',')==='newText,range'&&typeof v.newText==='string'&&Buffer.byteLength(v.newText)<=256<<10&&object(v.range)&&Object.keys(v.range).sort().join(',')==='end,start'&&point(v.range.start)&&point(v.range.end)&&(v.range.end.line>v.range.start.line||v.range.end.line===v.range.start.line&&v.range.end.character>=v.range.start.character));
}
export function workspaceEdits(value:unknown,paths:ReadonlySet<string>):FileEdits[]{
 const v=value as any;if(!object(v)||Object.keys(v).length!==1||!('changes' in v)&&!('documentChanges' in v))throw fail();
 const pathOf=(uri:unknown)=>{
  if(typeof uri!=='string')throw fail();let u:URL;try{u=new URL(uri);}catch{throw fail();}
  if(u.protocol!=='file:'||u.host||u.search||u.hash)throw fail();let path:string;try{path=decodeURIComponent(u.pathname);}catch{throw fail();}
  if(!path.startsWith('/project/')||!paths.has(path.slice(9)))throw fail();return path.slice(9);
 };
 const result:FileEdits[]=[],seen=new Set<string>();let count=0;
 const add=(uri:unknown,edits:unknown)=>{const path=pathOf(uri);if(seen.has(path)||!validTextEdits(edits)||++count>256)throw fail();seen.add(path);result.push({path,edits});};
 if('changes' in v){if(!object(v.changes))throw fail();for(const [uri,edits] of Object.entries(v.changes))add(uri,edits);}
 else {if(!Array.isArray(v.documentChanges)||v.documentChanges.length>256)throw fail();for(const edit of v.documentChanges){if(!object(edit)||Object.keys(edit).sort().join(',')!=='edits,textDocument'||!object(edit.textDocument)||Object.keys(edit.textDocument).sort().join(',')!=='uri,version'||![null,1].includes(edit.textDocument.version))throw fail();add(edit.textDocument.uri,edit.edits);}}
 if(Buffer.byteLength(JSON.stringify(result))>256<<10)throw fail();return result;
}
export function editResult(action:string,value:any,path:string,paths:ReadonlySet<string>):unknown{
 if(action==='rename')return {changes:workspaceEdits(value,paths)};
 if(action==='formatting'){if(!validTextEdits(value))throw fail();return {changes:[{path,edits:value}]};}
 if(action==='code_actions'){
  if(value===null)value=[];
  if(!Array.isArray(value)||value.length>128)throw fail();const actions=[];
  for(const item of value){
   // Commands and unresolved actions are reported as unavailable, never executed
   // or resolved by a second, more privileged channel.
   if(!object(item)||typeof item.title!=='string'||item.title.length>512)throw fail();
   if(item.command!==undefined||item.disabled!==undefined||item.edit===undefined)continue;
   actions.push({title:item.title,kind:typeof item.kind==='string'?item.kind:'',changes:workspaceEdits(item.edit,paths)});
  }
  return {actions};
 }
 throw fail();
}
