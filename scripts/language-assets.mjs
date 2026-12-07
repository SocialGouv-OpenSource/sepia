/** Explicit build-time download, never called by the product launcher. */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync, realpathSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
export const PYRIGHT_VERSION='1.1.407';
export const PYRIGHT_INTEGRITY='zU+peTFEVUdokNQyUBhGQYt+NWI/3aiNlvBbDBSsn5Ti334XElFUs+GDjQzCbchYfkT+DvMAT3OkMcV4CuEfDg==';
export function verifiedPyright(body){return body.length<=32<<20&&createHash('sha512').update(body).digest('base64')===PYRIGHT_INTEGRITY;}
async function main(){
 if(process.argv.length!==3||process.argv[2]!=='fetch'){process.stderr.write('usage: language-assets.mjs fetch\n');process.exitCode=2;return;}
 const response=await fetch('https://registry.npmjs.org/pyright/-/pyright-1.1.407.tgz',{redirect:'error',signal:AbortSignal.timeout(60000)});
 if(!response.ok||!response.body)throw new Error('language asset refused');
 const pieces=[];let bytes=0;for await(const chunk of response.body){bytes+=chunk.length;if(bytes>32<<20)throw new Error('language asset refused');pieces.push(chunk);}
 const body=Buffer.concat(pieces);if(!verifiedPyright(body))throw new Error('language asset refused');
 const at=resolve('.scratch/language-assets/pyright-1.1.407.tgz');mkdirSync(dirname(at),{recursive:true});writeFileSync(at,body,{mode:0o600});
 process.stdout.write('Verified Pyright '+PYRIGHT_VERSION+' build input.\n');
}
if(process.argv[1]&&existsSync(process.argv[1])&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url)))await main();
