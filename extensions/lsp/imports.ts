/** Linear lexical import discovery, not execution or a project build graph.
 * Computed imports, re-exports through external packages and compiler aliases are
 * outside this source-only projection. The LSP server still parses every source. */
import type { Language } from "./languages.ts";
type Token={kind:"word"|"string"|"punct";value:string};
function tokens(text:string,language:Language):Token[]{
 const result:Token[]=[];let i=0;
 while(i<text.length){
  const c=text[i]!;
  if(c==="\n"){result.push({kind:"punct",value:c});i++;continue;}
  if(/\s/.test(c)){i++;continue;}
  if(language==="python"?c==="#":text.startsWith("//",i)){while(i<text.length&&text[i]!=="\n")i++;continue;}
  if(language!=="python"&&text.startsWith("/*",i)){const end=text.indexOf("*/",i+2);i=end<0?text.length:end+2;continue;}
  if(c==='"'||c==="'"||c==="`"){
   const triple=text.startsWith(c.repeat(3),i);const quote=triple?c.repeat(3):c;const start=i+quote.length;i=start;let escaped=false;
   while(i<text.length&&!text.startsWith(quote,i)){if(text[i]==="\\"&&(language!=="go"||quote!=="`")){escaped=true;i+=2;}else i++;}
   const value=text.slice(start,i);const closed=i<text.length;i+=quote.length;
   result.push({kind:"string",value:closed&&!escaped&&!triple&&/^[A-Za-z0-9_./@~-]+$/.test(value)?value:""});continue;
  }
  if(/[A-Za-z_$]/.test(c)){const start=i++;while(i<text.length&&/[A-Za-z0-9_$]/.test(text[i]!))i++;result.push({kind:"word",value:text.slice(start,i)});continue;}
  result.push({kind:"punct",value:c});i++;
 }
 return result;
}
export function literalImports(text:string,language:Language):string[]{
 const all=tokens(text,language),out=new Set<string>();const add=(s:string)=>{if(s){if(s.length>512)throw new Error("SEPIA_LSP_REFUSED");out.add(s);if(out.size>256)throw new Error("SEPIA_LSP_REFUSED");}};
 // Python's physical newlines inside delimiters or after a backslash do not
 // terminate an import statement. Normalize only tokens, never string contents.
 let nesting=0;
 const t=language==="python"?all.filter((token,i)=>{
  if(token.kind==='punct'&&['(','[','{'].includes(token.value))nesting++;
  if(token.kind==='punct'&&[')',']','}'].includes(token.value))nesting=Math.max(0,nesting-1);
  if(token.value==='\\'&&all[i+1]?.value==='\n')return false;
  return token.value!=='\n'||nesting===0&&all[i-1]?.value!=='\\';
 }):all.filter(t=>t.value!=="\n");
 for(let i=0;i<t.length;i++){
  const token=t[i]!;if(token.kind!=="word")continue;
  if(language==="typescript"){
   if(token.value==="from"&&t[i+1]?.kind==="string")add(t[i+1]!.value);
   if((token.value==="import"||token.value==="require")&&t[i+1]?.value==="("&&t[i+2]?.kind==="string")add(t[i+2]!.value);
   if(token.value==="import"&&t[i+1]?.kind==="string")add(t[i+1]!.value);
  }else if(language==="go"&&token.value==="import"){
   if(t[i+1]?.kind==="string")add(t[++i]!.value);
   else if((t[i+1]?.kind==="word"||t[i+1]?.value===".")&&t[i+2]?.kind==="string"){add(t[i+2]!.value);i+=2;}
   else if(t[i+1]?.value==="("){i+=2;for(;i<t.length&&t[i]?.value!==")";i++)if(t[i]?.kind==="string")add(t[i]!.value);}
  }else if(language==="python"&&(token.value==="from"||token.value==="import")){
   let j=i+1;let name="";
   while(j<t.length&&(t[j]!.kind==="word"&&!['import','as'].includes(t[j]!.value)||t[j]!.value===".")){name+=t[j++]!.value;}
   add(name);
   if(token.value==="from"&&t[j]?.value==="import"){
    j++;while(j<t.length&&t[j]!.value!=="\n"&&t[j]!.value!==";"){
     if(t[j]?.kind==="word"&&t[j]!.value!=="as"){add(name+(name.endsWith(".")?"":".")+t[j]!.value);if(t[j+1]?.value==="as")j+=2;}
     j++;
    }
   }else if(token.value==="import"){
    while(j<t.length&&t[j]!.value!=="\n"&&t[j]!.value!==";"){
     if(t[j]!.value===","){name="";j++;while(j<t.length&&(t[j]!.kind==="word"&&t[j]!.value!=="as"||t[j]!.value==="."))name+=t[j++]!.value;add(name);}else j++;
    }
   }
   i=j-1;
  }
 }
 return [...out];
}
