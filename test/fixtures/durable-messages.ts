import { writeFileSync } from "node:fs";
import { join } from "node:path";
/** Controlled transport failure after the durable commit, before any wake reference is published. */
export function dropDurableWake(agentDir: string): string {
 const file=join(agentDir,"drop-durable-wake.mjs"), block=join(agentDir,"durable-wake-blocked"); writeFileSync(block,"synthetic transport fault");
 writeFileSync(file,`import fs from 'node:fs';import{syncBuiltinESMExports}from'node:module';
 const rename=fs.renameSync;fs.renameSync=function(from,to){if(fs.existsSync(${JSON.stringify(block)})&&String(from).includes('/inbox/')){let m;try{m=JSON.parse(fs.readFileSync(from,'utf8'));}catch{}if(m?.durable)throw Error('synthetic wake publication failure');}return rename(from,to);};syncBuiltinESMExports();export default function(){};`);
 return file;
}
