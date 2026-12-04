/** A second scripted provider plus a deterministic run barrier, used only by grant e2e tests. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fauxProvider, fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { toMessage } from "./fake-provider.ts";
export default function(pi: ExtensionAPI) {
 const all=JSON.parse(readFileSync(process.env.SEPIA_FAKE_SCRIPT!,"utf8"));
 const steps=all[process.env.SEPIA_AGENT_NAME??"lead"]??[];let next=0;
 const peer=fauxProvider({provider:"fakepeer",models:[{id:"main"}]});
 peer.setResponses(Array.from({length:200},()=>context=>{const step=steps[next++];const answer=step?toMessage(step):fauxAssistantMessage("(peer finished)");return typeof answer==="function"?answer(context):answer;}));
 pi.registerProvider(peer.provider);
 pi.registerTool({name:"grant_pause",label:"Grant pause",description:"Test barrier",parameters:Type.Object({}),async execute(_id,_args,_signal,_update,ctx){
  const file=process.env.SEPIA_GRANT_GATE!;writeFileSync(`${file}.ready`,"");ctx.ui.notify("GRANT-PAUSED","info");
  for(let n=0;n<1000&&!existsSync(file);n++)await sleep(10);
  if(!existsSync(file))throw new Error("grant test barrier was not released");
  return {content:[{type:"text",text:"released"}],details:{}};
 }});
}
