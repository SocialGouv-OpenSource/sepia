import assert from "node:assert/strict";
import { it } from "node:test";
import { Writable } from "node:stream";
import { DEPLOYMENT_CODES, DeploymentRefusal, deployment, publicStart, refusalText } from "../supervisor/public-start.ts";
import { SessionFailure } from "../supervisor/native-session.ts";

const model={provider:"fixture",id:"main",name:"Fixture",api:"openai-completions",baseUrl:"http://127.0.0.1:42/v1",reasoning:false,input:["text"],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
const config=()=>({version:1,cgroup:"/sys/fs/cgroup/sepia-owned",projects:[{path:"/project",selection:["seed.txt"]},{path:"/second",selection:[]}],provider:{model,credential:"fixture"}});

/** One defect at a time, with the code the host must name for it. */
const DEFECTS:Array<[string,(c:any)=>unknown]>=[
 ["CONFIG_SHAPE",c=>c.launcher="/evil"],
 ["CONFIG_SHAPE",c=>{delete c.provider;}],
 ["CONFIG_VERSION",c=>c.version=2],
 ["CONFIG_VERSION",c=>c.version="1"],
 ["CONFIG_CGROUP",c=>c.cgroup="/tmp/cgroup"],
 ["CONFIG_CGROUP",c=>c.cgroup="/sys/fs/cgroup/../evil"],
 ["CONFIG_CGROUP",c=>c.cgroup="auto"],
 ["CONFIG_PROJECTS",c=>c.projects={}],
 ["CONFIG_PROJECTS",c=>c.projects=Array.from({length:9},(_,i)=>({path:"/project"+i,selection:[]}))],
 ["CONFIG_PROVIDER",c=>c.provider.extra=1],
 ["CONFIG_PROVIDER",c=>c.provider.credential=7],
 ["CONFIG_PROVIDER",c=>c.provider.credential="a b"],
 ["CONFIG_PROJECT",c=>c.projects[1].extra=1],
 ["CONFIG_PROJECT",c=>c.projects[1].path="relative"],
 ["CONFIG_PROJECT",c=>c.projects[1].path="/mnt/hidden"],
 ["CONFIG_PROJECT_DUPLICATE",c=>c.projects[1].path="/project"],
 ["CONFIG_SELECTION",c=>c.projects[1].selection="seed.txt"],
 ["CONFIG_SELECTION",c=>c.projects[1].selection=Array(4097).fill("file")],
 ["CONFIG_SELECTION",c=>c.projects[1].selection=["../secret"]],
 ["CONFIG_SELECTION",c=>c.projects[1].selection=["a\nb"]],
 ["CONFIG_PROJECT_NOT_LISTED",c=>c.projects=[{path:"/other",selection:[]}]],
];

it("strict deployment names a closed refusal code for each defect",()=>{
 assert.doesNotThrow(()=>deployment(config(),"/project"));
 const named=new Set<string>();
 for(const [code,change] of DEFECTS){
  const c=structuredClone(config());change(c);
  assert.throws(()=>deployment(c,"/project"),(error:unknown)=>error instanceof DeploymentRefusal&&error.code===code&&error.message==="SEPIA_BOOTSTRAP_REFUSED: "+code,`${code}: ${JSON.stringify(c).slice(0,200)}`);
  named.add(code);
 }
 assert.deepEqual([...named].sort(),[...DEPLOYMENT_CODES].sort());
 for(const value of [null,[],"x",1])assert.throws(()=>deployment(value,"/project"),(error:unknown)=>error instanceof DeploymentRefusal&&error.code==="CONFIG_SHAPE");
});

it("strict deployment refusals keep a launch's order and say no value of the file",()=>{
 // A shape defect is named before a version or a cgroup defect of the same file.
 const several:any=structuredClone(config());several.version=2;several.cgroup="/tmp/x";several.extra=1;
 assert.throws(()=>deployment(several,"/project"),(error:unknown)=>error instanceof DeploymentRefusal&&error.code==="CONFIG_SHAPE");
 several.extra=undefined;delete several.extra;
 assert.throws(()=>deployment(several,"/project"),(error:unknown)=>error instanceof DeploymentRefusal&&error.code==="CONFIG_VERSION");
 // A project defect is named in the order of the list; the listed working project last.
 const project:any=structuredClone(config());project.projects[0].selection=["../x"];project.projects[1].path="/project";
 assert.throws(()=>deployment(project,"/elsewhere"),(error:unknown)=>error instanceof DeploymentRefusal&&error.code==="CONFIG_SELECTION");
 const secret:any=structuredClone(config());secret.provider.credential="SYNTHETIC SECRET VALUE";secret.projects[1].path="/private/secret-path/..";
 assert.throws(()=>deployment(secret,"/project"),(error:unknown)=>error instanceof Error&&!/SECRET|secret-path/.test(error.message));
});

/** A packet the host recognises, whose deployment is refused before anything starts. */
const packet=(args:string[],change:(c:any)=>unknown=c=>c.version=2)=>{const c:any=structuredClone(config());change(c);return {Data:"/strict-check/data",Project:"/project",Language:"en",Args:args,Configuration:c};};
async function recorded(args:string[],change?:(c:any)=>unknown){
 const parts:string[]=[];const output=new Writable({write(chunk,_e,done){parts.push(chunk.toString());done();}});
 const error=await publicStart(packet(args,change),output).then(()=>undefined,(e:unknown)=>e);
 return {error,records:parts.join("").split("\n").filter(Boolean).map(l=>JSON.parse(l))};
}

it("a recognised print invocation refused by the host leaves one refused record",async()=>{
 for(const args of [["--mode","json","-p","--","x"],["--mode","json","-p","--session","11111111-2222-4333-8444-555555555555.jsonl","--","x"]]){
  const {error,records}=await recorded(args);
  assert.ok(error instanceof DeploymentRefusal&&error.code==="CONFIG_VERSION");
  assert.deepEqual(records.map(r=>[r.type,r.status,r.exit,r.code]),[["sepia_result","refused",78,"CONFIG_VERSION"]]);
 }
 // What the host does not recognise as a print invocation leaves no record: a GUI, maintenance, a refused word.
 for(const args of [["self","gui"],["self","sessions","list"],["--mode","json","-p","x"],["--mode","rpc","-p","--","x"]]){
  const {error,records}=await recorded(args);assert.ok(error instanceof Error);assert.deepEqual(records,[]);
 }
});

it("the host says only a closed code when it refuses",()=>{
 assert.equal(refusalText(new DeploymentRefusal("CONFIG_SELECTION")),"SEPIA_BOOTSTRAP_REFUSED: CONFIG_SELECTION\n");
 assert.match(refusalText(new SessionFailure("BUSY")),/^SEPIA_CONTROLLER_BUSY: .+\n$/);
 for(const error of [new Error("ENOENT /private/path"),new SessionFailure("REFUSED"),"text",undefined])assert.equal(refusalText(error),"SEPIA_BOOTSTRAP_REFUSED\n");
});
