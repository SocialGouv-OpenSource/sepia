import assert from "node:assert/strict";
import { it } from "node:test";
import { recallPrefix, recallSuffix } from "../extensions/shared/recall-options.ts";
import { resumePrompts, resumeTopic, seen } from "./fixtures/resume-request.ts";

it("the counters of a request see a recall and a note when one is there",()=>{
 // A recall as pi sends one: the envelope in a user message of its own, then the request.
 const recalled=JSON.stringify({model:"main",messages:[
  {role:"system",content:"You are pi."},
  {role:"user",content:resumePrompts[0]},
  {role:"assistant",content:"Review scheduled."},
  {role:"user",content:"Continue."+recallPrefix+"launch · "+resumeTopic+recallSuffix},
  {role:"user",content:[{type:"text",text:resumePrompts[1]!}]},
 ]});
 assert.deepEqual(seen(recalled,resumePrompts,resumeTopic),{model:"main",users:3,firstIsPrompt:true,lastIsPrompt:true,recalls:1,notes:1});
 // A recall joined to the new prompt: found too, and the prompt is then no longer alone.
 const joined=JSON.stringify({model:"main",messages:[
  {role:"user",content:resumePrompts[0]},
  {role:"assistant",content:"Review scheduled."},
  {role:"user",content:resumePrompts[1]+"\n"+recallPrefix+resumeTopic},
 ]});
 assert.deepEqual(seen(joined,resumePrompts,resumeTopic),{model:"main",users:2,firstIsPrompt:true,lastIsPrompt:false,recalls:1,notes:1});
 // A note carried by a message of another role, an image beside the prompt, another prompts: each is seen.
 const elsewhere=JSON.stringify({model:"main",messages:[
  {role:"system",content:"Cited: "+resumeTopic},
  {role:"user",content:[{type:"text",text:resumePrompts[0]},{type:"image_url",image_url:{url:"data:,"}}]},
  {role:"user",content:"Another request."},
 ]});
 assert.deepEqual(seen(elsewhere,resumePrompts,resumeTopic),{model:"main",users:2,firstIsPrompt:false,lastIsPrompt:false,recalls:0,notes:1});
 // The conversation the scenario expects: two prompts and nothing of memory.
 const plain=JSON.stringify({model:"main",messages:[
  {role:"user",content:resumePrompts[0]},
  {role:"assistant",content:"Review scheduled."},
  {role:"user",content:resumePrompts[1]},
 ]});
 assert.deepEqual(seen(plain,resumePrompts,resumeTopic),{model:"main",users:2,firstIsPrompt:true,lastIsPrompt:true,recalls:0,notes:0});
});
