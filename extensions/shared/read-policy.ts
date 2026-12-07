/** Same-process permission bridge, shared across native and extension loaders.
 * It grants no host authority. Missing permission checks refuse index reads. */
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
export type ReadPolicy=(ctx:ExtensionContext)=>(file:string)=>boolean;
const key=Symbol.for('sepia.readPolicy');
const revisionKey=Symbol.for('sepia.readPolicyRevision');
export function publishReadPolicy(policy:ReadPolicy,revision?:(ctx:ExtensionContext)=>string){(globalThis as any)[key]=policy;(globalThis as any)[revisionKey]=revision;}
export function readPolicyRevision(ctx:ExtensionContext):string {const revision=(globalThis as any)[revisionKey];if(typeof revision!=='function')throw new Error('SEPIA_LSP_REFUSED');return revision(ctx);}
export function readPolicy(ctx:ExtensionContext):(file:string)=>boolean {
 const policy=(globalThis as any)[key] as ReadPolicy|undefined;
 if(!policy)throw new Error('SEPIA_LSP_REFUSED');return policy(ctx);
}
