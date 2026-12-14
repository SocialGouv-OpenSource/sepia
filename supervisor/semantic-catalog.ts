/** Private host catalog storage. Bindings come from a complete native workspace
 * attestation and a freshly evaluated read view, never from a worker request.
 * No broker/tool operation accepts checkpoints, storage keys or binding objects.
 */
import {createHash} from 'node:crypto';
import {SemanticCache} from '../extensions/lsp/semantic-cache.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
import type {Policy} from '../extensions/lsp/source-index.ts';
const fail=()=>new Error('SEPIA_CATALOG_REFUSED');
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const MAX=32<<20;
export type CatalogBinding={namespace:string;workspace:string;view:string;attest:()=>Promise<void>};
export class SemanticCatalogStore {
 #cache:SemanticCache;
 constructor(folder:string,limits={entries:32,bytes:64<<20}){this.#cache=new SemanticCache(folder,limits,'catalog');}
 #key(binding:CatalogBinding){
  if(![binding.namespace,binding.workspace,binding.view].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))||typeof binding.attest!=='function')throw fail();
  return digest(JSON.stringify(['sepia-catalog-v2',binding.namespace,binding.workspace,binding.view]));
 }
 async save(catalog:MonorepoIndex,binding:CatalogBinding,allowed:Policy,signal:AbortSignal){
  const key=this.#key(binding);if(signal.aborted)throw fail();
  await binding.attest();
  // A catalog with an omission a write lease caused is never stored: after the lease, a
  // restart would restore that omission where a fresh refresh indexes the file. It is
  // judged on the generation checkpointed, after the last await before the checkpoint.
  const generation=catalog.generation;
  const checkpoint=await catalog.checkpoint(allowed,signal);
  if(catalog.generation!==generation||catalog.holdsTransient())return false;
  if(Buffer.byteLength(JSON.stringify(checkpoint))>MAX)return false;
  await binding.attest();if(signal.aborted)throw fail();let stored=false;
  try{
   // One private, atomic blob; one eviction transaction. Replacing the exact
   // binding repairs old/partial storage even after fresh inode/root mapping.
   const result=await this.#cache.run(key,{catalog:1},signal,async()=>checkpoint,()=>true,true);stored=result.cache==='stored';
  }catch{if(signal.aborted)throw fail();}
  await binding.attest();if(signal.aborted)throw fail();return stored;
 }
 async restore(catalog:MonorepoIndex,binding:CatalogBinding,allowed:Policy,signal:AbortSignal){
  const key=this.#key(binding);if(signal.aborted)throw fail();await binding.attest();let saved:unknown;
  try{
   const result=await this.#cache.run(key,{catalog:1},signal,()=>Promise.reject(fail()));saved=result.value;
   if(Buffer.byteLength(JSON.stringify(saved))>MAX)return false;
  }catch{if(signal.aborted)throw fail();return false;}
  // Attestation/permission failures are refusals, not cache misses. No catalog
  // is published until the native live view and policy both validate again.
  await catalog.restore(saved,binding.attest,allowed,signal);return true;
 }
}
