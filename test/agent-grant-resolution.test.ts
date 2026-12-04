import assert from "node:assert/strict";
import { it } from "node:test";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { resolveAgentModel } from "../extensions/subagents/grants.ts";
import { GrantError } from "../extensions/shared/agent-grants.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
const a=fauxProvider({provider:"one",models:[{id:"shared"},{id:"reasoning-large",name:"Reasoning large",reasoning:true}]}).models;
const b=fauxProvider({provider:"two",models:[{id:"shared"},{id:"nested/model:exacto"}]}).models;
function context(usable:string[]) { return {modelRegistry:{getAll:()=>[...a,...b],hasConfiguredAuth:(model:{provider:string})=>usable.includes(model.provider)}} as unknown as Pick<ExtensionContext,"modelRegistry">; }
it("uses pi's canonical provider selection, ambiguity and thinking suffix rules before asking for access",()=>{
 assert.equal(resolveAgentModel(context(["two"]),"shared").model.provider,"two");
 assert.throws(()=>resolveAgentModel(context(["one","two"]),"shared"),GrantError);
 const fuzzy=resolveAgentModel(context(["one","two"]),"reasoning:high");assert.equal(fuzzy.model.provider,"one");assert.equal(fuzzy.model.id,"reasoning-large");assert.equal(fuzzy.thinking,"high");
 const exact=resolveAgentModel(context(["two"]),"two/nested/model:exacto");assert.equal(exact.model.id,"nested/model:exacto");assert.equal(exact.thinking,undefined);
 const custom=resolveAgentModel(context(["one"]),"one/future-model");assert.equal(custom.model.provider,"one");assert.equal(custom.model.id,"future-model");
 assert.throws(()=>resolveAgentModel(context(["one"]),"no-such-provider/no-model"),GrantError);
});
