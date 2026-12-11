/** TypeScript `paths` aliases from the nearest tsconfig.json or jsconfig.json and a
 * bounded chain of relative `extends`. Every config is read through the caller's
 * policy-checked, versioned reader; nothing is resolved through node_modules, a
 * package name or a path outside the workspace root. `baseUrl` is folded into a
 * `*` pattern, so the native server receives `paths` alone, rebased to the
 * projection and relative to its synthetic tsconfig. */
import {basename,dirname,join,relative,resolve} from 'node:path';
import {representablePath} from './languages.ts';
export const CONFIG_BYTES=64<<10;
export const JSON_DEPTH=32;
export const JSON_NODES=16384;
export const EXTENDS_DEPTH=4;
export const MAX_PATTERNS=64;
export const MAX_TARGETS=8;
export const PATTERN_LENGTH=256;
export const TARGET_LENGTH=512;
export const ALIAS_PROBES=4096;
/** Why a config, or a part of its chain, was not followed. No kind carries a path. */
export type NotFollowed='denied'|'package'|'unsupported'|'too-deep'|'cycle'|'too-large'|'malformed'|'missing'|'unreadable'|'outside'|'budget';
/** A pattern and its absolute targets, each with at most one `*`. */
export type Alias={pattern:string;targets:string[]};
export type TypescriptPaths={paths:Record<string,string[]>};
export type ConfigIo={
 /** Inside the workspace root and allowed by the live read policy. */
 permitted:(file:string)=>boolean;
 /** For a file that is not permitted: whether it may exist and is withheld by the
  * policy (denied), rather than known to be absent. Nothing is opened to tell. */
 hidden:(file:string)=>boolean;
 /** Records the candidate's presence for invalidation. */
 probe:(file:string)=>'missing'|'file'|'other';
 /** Records the file's version for invalidation. */
 read:(file:string)=>Uint8Array|'missing'|'too-large'|'unreadable';
};
export type Aliases={config:string|null;aliases:Alias[];notFollowed:NotFollowed[]};
const malformed=()=>new Error('SEPIA_LSP_CONFIG_MALFORMED');
const control=(text:string)=>{for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);if(c<32||c===127||c===92)return true;}return false;};
const stars=(text:string)=>{let n=0;for(let i=0;i<text.length;i++)if(text.charCodeAt(i)===42)n++;return n;};

/** JSON with comments and trailing commas, as tsc reads a config. Linear in the
 * text: each character is examined a bounded number of times, and no regular
 * expression runs over it. Objects have no prototype; a repeated key keeps the last value. */
export function parseJsonc(text:string):unknown {
 let i=text.charCodeAt(0)===0xFEFF?1:0,nodes=0;
 const space=()=>{
  for(;;){
   const c=text.charCodeAt(i);
   if(c===32||c===9||c===10||c===13){i++;continue;}
   if(c===47){
    const n=text.charCodeAt(i+1);
    if(n===47){i+=2;while(i<text.length&&text.charCodeAt(i)!==10&&text.charCodeAt(i)!==13)i++;continue;}
    if(n===42){const end=text.indexOf('*/',i+2);if(end<0)throw malformed();i=end+2;continue;}
   }
   return;
  }
 };
 const string=():string=>{
  if(text.charCodeAt(i)!==34)throw malformed();i++;const parts:string[]=[];let from=i;
  for(;;){
   if(i>=text.length)throw malformed();const c=text.charCodeAt(i);
   if(c===34){parts.push(text.slice(from,i));i++;return parts.join('');}
   if(c<32)throw malformed();
   if(c===92){
    parts.push(text.slice(from,i));const e=text[i+1];
    if(e==='u'){const hex=text.slice(i+2,i+6);if(hex.length!==4)throw malformed();let code=0;for(let k=0;k<4;k++){const h=parseInt(hex[k]!,16);if(Number.isNaN(h))throw malformed();code=code*16+h;}parts.push(String.fromCharCode(code));i+=6;}
    else{const simple:Record<string,string>={'"':'"','\\':'\\','/':'/',b:'\b',f:'\f',n:'\n',r:'\r',t:'\t'};if(e===undefined||!Object.hasOwn(simple,e))throw malformed();parts.push(simple[e]!);i+=2;}
    from=i;continue;
   }
   i++;
  }
 };
 const digits=()=>{const start=i;while(i<text.length&&text.charCodeAt(i)>=48&&text.charCodeAt(i)<=57)i++;return i-start;};
 const number=():number=>{
  const start=i;if(text[i]==='-')i++;
  if(text[i]==='0')i++;else if(!digits())throw malformed();
  if(text[i]==='.'){i++;if(!digits())throw malformed();}
  if(text[i]==='e'||text[i]==='E'){i++;if(text[i]==='+'||text[i]==='-')i++;if(!digits())throw malformed();}
  return Number(text.slice(start,i));
 };
 const value=(depth:number):unknown=>{
  if(depth>JSON_DEPTH||++nodes>JSON_NODES)throw malformed();space();const c=text[i];
  if(c==='{'){
   i++;const result:Record<string,unknown>=Object.create(null);space();
   if(text[i]==='}'){i++;return result;}
   for(;;){
    space();const key=string();space();if(text[i]!==':')throw malformed();i++;result[key]=value(depth+1);space();
    if(text[i]===','){i++;space();if(text[i]==='}'){i++;return result;}continue;}
    if(text[i]==='}'){i++;return result;}
    throw malformed();
   }
  }
  if(c==='['){
   i++;const result:unknown[]=[];space();
   if(text[i]===']'){i++;return result;}
   for(;;){
    result.push(value(depth+1));space();
    if(text[i]===','){i++;space();if(text[i]===']'){i++;return result;}continue;}
    if(text[i]===']'){i++;return result;}
    throw malformed();
   }
  }
  if(c==='"')return string();
  if(text.startsWith('true',i)){i+=4;return true;}
  if(text.startsWith('false',i)){i+=5;return false;}
  if(text.startsWith('null',i)){i+=4;return null;}
  if(c==='-'||c!==undefined&&c>='0'&&c<='9')return number();
  throw malformed();
 };
 const result=value(0);space();if(i!==text.length)throw malformed();return result;
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** A config tsc would also read under this name. The host catalog attests by content
 * exactly the files of these names at a `representablePath`, and a chain follows no
 * other file, so it never reaches a config the catalog does not attest. */
export function configName(file:string):boolean {
 const name=basename(file);return name.endsWith('.json')&&(name.startsWith('tsconfig')||name.startsWith('jsconfig'));
}
const inside=(root:string,file:string)=>{const p=relative(root,file);return p!==''&&p!=='..'&&!p.startsWith('../')&&!p.startsWith('/');};
/** A projection-relative alias target: what the native validator accepts as well. */
export function validTarget(path:string):boolean {
 if(!path||path.length>TARGET_LENGTH||control(path)||stars(path)>1)return false;
 const parts=path.split('/');
 return parts.length<=24&&parts.every(p=>p!==''&&!p.startsWith('.')&&p!=='node_modules');
}
export function validPattern(pattern:string):boolean {
 return pattern.length>0&&pattern.length<=PATTERN_LENGTH&&!control(pattern)&&stars(pattern)<=1;
}

/** Find the nearest config of `target` below or at `root`, follow its relative
 * `extends` chain, and return the merged aliases. What is not followed is named
 * by kind; the config reported is relative to the root. */
export function typescriptAliases(target:string,root:string,io:ConfigIo):Aliases {
 const notFollowed:NotFollowed[]=[];const note=(kind:NotFollowed)=>{if(!notFollowed.includes(kind))notFollowed.push(kind);};
 let found:string|undefined;
 search:for(let dir=dirname(target);dir===root||inside(root,dir);dir=dirname(dir)){
  for(const name of ['tsconfig.json','jsconfig.json']){
   const file=join(dir,name);
   // A denied candidate may be the nearest config: nothing above it can stand in for it.
   if(!io.permitted(file)){if(io.hidden(file)){note('denied');return {config:null,aliases:[],notFollowed};}continue;}
   const state=io.probe(file);
   if(state==='file'){found=file;break search;}
   if(state==='other'){note('unreadable');return {config:null,aliases:[],notFollowed};}
  }
  if(dir===root)break;
 }
 if(!found)return {config:null,aliases:[],notFollowed};
 type Level={dir:string;options:Record<string,unknown>};
 const chain:Level[]=[];const seen=new Set<string>();let current:string|undefined=found;
 while(current){
  if(seen.has(current)){note('cycle');break;}seen.add(current);
  const bytes=io.read(current);
  if(bytes==='missing'||bytes==='too-large'||bytes==='unreadable'){note(bytes);break;}
  let config:unknown;
  try{config=parseJsonc(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{note('malformed');break;}
  if(!object(config)||config.compilerOptions!==undefined&&!object(config.compilerOptions)){note('malformed');break;}
  chain.push({dir:dirname(current),options:(config.compilerOptions??Object.create(null)) as Record<string,unknown>});
  const extended=config.extends;current=undefined;
  if(extended===undefined)break;
  if(typeof extended!=='string'){note(Array.isArray(extended)?'unsupported':'malformed');break;}
  if(!extended.startsWith('./')&&!extended.startsWith('../')){note(extended.startsWith('/')?'unsupported':'package');break;}
  if(chain.length>EXTENDS_DEPTH){note('too-deep');break;}
  const named=resolve(chain[chain.length-1]!.dir,extended);
  if(!inside(root,named)){note('outside');break;}
  // tsc takes the name as written, then with `.json` added when nothing stands there.
  let next:string|undefined,stop:NotFollowed='missing';
  for(const candidate of named.endsWith('.json')?[named]:[named,named+'.json']){
   if(!configName(candidate)||!representablePath(relative(root,candidate))){stop='unsupported';continue;}
   if(!io.permitted(candidate)){if(io.hidden(candidate)){stop='denied';break;}stop='missing';continue;}
   const state=io.probe(candidate);
   if(state==='file'){next=candidate;break;}
   if(state==='other'){stop='unreadable';break;}
   stop='missing';
  }
  if(!next){note(stop);break;}
  current=next;
 }
 // tsc merges compilerOptions from the base up: the child overrides each option.
 // `baseUrl` is relative to the config that sets it; `paths` targets to `baseUrl`,
 // or, without one, to the config that sets `paths`.
 let baseUrl:string|undefined,paths:{map:Record<string,unknown>;dir:string}|undefined;
 for(const level of [...chain].reverse()){
  if(typeof level.options.baseUrl==='string')baseUrl=resolve(level.dir,level.options.baseUrl);
  if(object(level.options.paths))paths={map:level.options.paths,dir:level.dir};
 }
 const aliases:Alias[]=[];
 const targetOf=(base:string,written:string):string|undefined=>{
  if(typeof written!=='string'||stars(written)>1){note('unsupported');return undefined;}
  const absolute=resolve(base,written);const rel=relative(root,absolute);
  if(absolute!==root&&!inside(root,absolute)){note('outside');return undefined;}
  if(!validTarget(rel||'.')){note('unsupported');return undefined;}
  return absolute;
 };
 if(paths){
  const keys=Object.keys(paths.map);if(keys.length>MAX_PATTERNS)note('too-large');
  for(const pattern of keys.slice(0,MAX_PATTERNS)){
   const written=paths.map[pattern];
   if(!validPattern(pattern)||!Array.isArray(written)){note('unsupported');continue;}
   if(written.length>MAX_TARGETS)note('too-large');
   const targets=written.slice(0,MAX_TARGETS).map(t=>targetOf(baseUrl??paths!.dir,t as string)).filter((t):t is string=>t!==undefined);
   if(targets.length)aliases.push({pattern,targets});
  }
 }
 if(baseUrl!==undefined&&!aliases.some(a=>a.pattern==='*')&&aliases.length<MAX_PATTERNS){
  const folded=targetOf(baseUrl,'*');if(folded)aliases.push({pattern:'*',targets:[folded]});
 }
 return {config:relative(root,found),aliases,notFollowed};
}

/** tsc's choice among patterns: an exact pattern, else the wildcard pattern with
 * the longest prefix. The matched text replaces the `*` of each target, in order. */
export function aliasTargets(aliases:readonly Alias[],specifier:string):string[] {
 if(specifier.length>1024)return [];let best:Alias|undefined,prefix=-1,matched='';
 for(const alias of aliases){
  const star=alias.pattern.indexOf('*');
  if(star<0){if(alias.pattern===specifier){best=alias;matched='';break;}continue;}
  const head=alias.pattern.slice(0,star),tail=alias.pattern.slice(star+1);
  if(specifier.length>=head.length+tail.length&&specifier.startsWith(head)&&specifier.endsWith(tail)&&head.length>prefix){best=alias;prefix=head.length;matched=specifier.slice(head.length,specifier.length-tail.length);}
 }
 return best?best.targets.map(t=>t.replace('*',()=>matched)):[];
}

/** The aliases as the native server receives them: projection-relative to `base`,
 * each target written from the synthetic tsconfig that stands at the base. */
export function nativePaths(aliases:readonly Alias[],base:string):TypescriptPaths|undefined {
 if(!aliases.length)return undefined;const paths:Record<string,string[]>=Object.create(null);
 for(const alias of aliases){
  const targets=alias.targets.map(t=>relative(base,t)||'.').filter(validTarget);
  if(targets.length)paths[alias.pattern]=targets;
 }
 return Object.keys(paths).length?{paths:{...paths}}:undefined;
}

/** The host's check of a request's aliases; the native owner checks them again. */
export function validTypescriptPaths(value:unknown):value is TypescriptPaths {
 if(!object(value)||Object.keys(value).join(',')!=='paths'||!object(value.paths))return false;
 const keys=Object.keys(value.paths);if(keys.length<1||keys.length>MAX_PATTERNS)return false;
 return keys.every(pattern=>{const targets=(value.paths as Record<string,unknown>)[pattern];return validPattern(pattern)&&Array.isArray(targets)&&targets.length>=1&&targets.length<=MAX_TARGETS&&targets.every(t=>typeof t==='string'&&validTarget(t));});
}
