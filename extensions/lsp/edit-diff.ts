/** Bounded unified diffs of prepared proposals. Hunks come from the proposal's own
 * splice ranges, so the work is linear in the file and edit sizes: no sequence
 * alignment and no regular expression runs over text a project or a server wrote.
 * Every shown line is spelled out by printable(); the budget is counted in UTF-8
 * bytes across all files of one preview, and what it leaves out is counted. */
import {printable} from '../shared/visible.ts';
/** A replacement in the coordinates of the original text, ascending and disjoint. */
export type Splice={start:number;end:number;text:string};
export const DIFF_BYTES=64<<10;
export const CONTEXT_LINES=3;
export type DiffBudget={left:number;truncated:boolean;omittedLines:number;cutLines:number};
export const diffBudget=():DiffBudget=>({left:DIFF_BYTES,truncated:false,omittedLines:0,cutLines:0});
type Side={text:string;starts:number[];count:number;eol:boolean;crlf:boolean};
function side(text:string):Side{
 const starts=[0];for(let i=0;i<text.length;i++)if(text.charCodeAt(i)===10)starts.push(i+1);
 const eol=text===''||text.charCodeAt(text.length-1)===10;
 return {text,starts,count:text===''?0:eol?starts.length-1:starts.length,eol,crlf:text.includes('\r\n')};
}
/** The index of the line holding an offset: the last start at or before it. */
function lineOf(s:Side,offset:number):number{
 let lo=0,hi=s.starts.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(s.starts[mid]!<=offset)lo=mid;else hi=mid-1;}return lo;
}
const atLineStart=(s:Side,offset:number)=>offset===0||s.text.charCodeAt(offset-1)===10;
function lineText(s:Side,i:number):string{
 const end=i+1<s.starts.length?s.starts[i+1]!-1:s.text.length;let line=s.text.slice(s.starts[i],end);
 if(s.crlf&&line.endsWith('\r'))line=line.slice(0,-1);return line;
}
/** Half-open line regions [b0,b1) of the original and [a0,a1) of the result.
 * Outside the regions both sides hold the same lines in the same order. */
type Region={b0:number;b1:number;a0:number;a1:number};
function regions(b:Side,a:Side,splices:readonly Splice[]):Region[]{
 const out:Region[]=[];let delta=0;
 for(const s of splices){
  const start=s.start,end=s.end,aStart=start+delta,aEnd=aStart+s.text.length;delta+=s.text.length-(end-start);
  // When both ends fall at a line start, the lines that hold them are equal and unchanged.
  const whole=atLineStart(b,end)&&atLineStart(a,aEnd);
  const r={b0:Math.min(lineOf(b,start),b.count),b1:Math.min(lineOf(b,end)+(whole?0:1),b.count),a0:Math.min(lineOf(a,aStart),a.count),a1:Math.min(lineOf(a,aEnd)+(whole?0:1),a.count)};
  r.b1=Math.max(r.b1,r.b0);r.a1=Math.max(r.a1,r.a0);if(r.b0===r.b1&&r.a0===r.a1)continue;
  const last=out[out.length-1];
  // Regions that overlap or disagree on the gap between them are joined: the union
  // still leaves equal lines outside it, and only shows more lines as changed.
  if(last&&(r.b0<last.b1||r.a0<last.a1||r.b0-last.b1!==r.a0-last.a1)){last.b1=Math.max(last.b1,r.b1);last.a1=Math.max(last.a1,r.a1);continue;}
  out.push(r);
 }
 return out;
}
type Hunk={b0:number;b1:number;a0:number;a1:number;regions:Region[]};
function hunks(b:Side,a:Side,list:Region[]):Hunk[]{
 const out:Hunk[]=[];let previous=0;
 for(const r of list){
  const last=out[out.length-1];
  if(last&&r.b0-last.regions[last.regions.length-1]!.b1<=2*CONTEXT_LINES){last.regions.push(r);previous=r.b1;continue;}
  const lead=Math.min(CONTEXT_LINES,r.b0-previous,r.a0);out.push({b0:r.b0-lead,b1:0,a0:r.a0-lead,a1:0,regions:[r]});previous=r.b1;
 }
 for(const h of out){const r=h.regions[h.regions.length-1]!;const trail=Math.max(0,Math.min(CONTEXT_LINES,b.count-r.b1,a.count-r.a1));h.b1=r.b1+trail;h.a1=r.a1+trail;}
 return out;
}
const range=(lo:number,hi:number)=>hi-lo===0?`${lo},0`:hi-lo===1?`${lo+1}`:`${lo+1},${hi-lo}`;
const NO_EOL='\\ No newline at end of file';
/** One file's diff within the shared budget. Lines past the budget are counted,
 * never formatted; a line that does not fit is cut and counted as cut. */
export function unifiedDiff(path:string,before:string,after:string,splices:readonly Splice[],budget:DiffBudget):{diff:string;shown:number;lines:number}{
 const b=side(before),a=side(after),shown:string[]=[];let lines=0;
 const put=(prefix:string,raw:string)=>{
  lines++;if(budget.truncated){budget.omittedLines++;return;}
  // printable() never shortens a text, and a UTF-16 unit is at least one UTF-8 byte:
  // the first `left` units decide whether the line fits.
  let piece=raw.length>budget.left?raw.slice(0,budget.left):raw;
  const high=piece.charCodeAt(piece.length-1);if(piece.length<raw.length&&high>=0xD800&&high<=0xDBFF)piece=piece.slice(0,-1);
  const line=prefix+printable(piece),need=Buffer.byteLength(line)+1;
  if(piece.length===raw.length&&need<=budget.left){shown.push(line);budget.left-=need;return;}
  budget.truncated=true;
  let kept='',used=0;for(const ch of line){const n=Buffer.byteLength(ch);if(used+n+1>budget.left)break;kept+=ch;used+=n;}
  if(kept.length>prefix.length){shown.push(kept);budget.left-=used+1;budget.cutLines++;}else budget.omittedLines++;
 };
 const list=hunks(b,a,regions(b,a,splices));if(!list.length)return {diff:'',shown:0,lines:0};
 put('--- a/',path);put('+++ b/',path);
 for(const h of list){
  put('',`@@ -${range(h.b0,h.b1)} +${range(h.a0,h.a1)} @@`);
  let i=h.b0;
  const context=(to:number)=>{for(;i<to;i++){put(' ',lineText(b,i));if(i===b.count-1&&!b.eol)put('',NO_EOL);}};
  for(const r of h.regions){
   context(r.b0);
   for(let k=r.b0;k<r.b1;k++){put('-',lineText(b,k));if(k===b.count-1&&!b.eol)put('',NO_EOL);}
   for(let k=r.a0;k<r.a1;k++){put('+',lineText(a,k));if(k===a.count-1&&!a.eol)put('',NO_EOL);}
   i=r.b1;
  }
  context(h.b1);
 }
 return {diff:shown.join('\n'),shown:shown.length,lines};
}
