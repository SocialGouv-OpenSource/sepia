/** Compatibility facade for one-shot callers. Live sessions retain their own
 * bounded SourceIndex; only immutable dependency summaries are cached. */
import { SourceIndex, type ProjectionOptions } from "./source-index.ts";
export function sourceSnapshot(root:string,target:string,allowed:(file:string)=>boolean,options:ProjectionOptions={}){
 const index=new SourceIndex(root);try{return index.snapshot(target,allowed,options);}finally{index.close();}
}
