import assert from "node:assert/strict";
import { it } from "node:test";
// @ts-ignore executable ESM shim shared with the pinned writer
import { remoteSessionStorage } from "../bin/remote-session-storage.mjs";
// @ts-ignore executable ESM shim shared with the pinned writer
import { sessionStorage } from "../bin/session-storage.mjs";

it("remote transcript transport sends only a scoped operation and no inherited environment", () => {
 const calls: unknown[][] = [];
 const remote = remoteSessionStorage((...args: unknown[]) => { calls.push(args); return { status: 0, stdout: "", stderr: "" }; });
 remote.publish("/session/current.jsonl", Buffer.from("hello"), false);
 remote.publish("/session/current.jsonl", Buffer.from("new"), true);
 remote.append("/session/current.jsonl", Buffer.from("last"));
 assert.deepEqual(calls.map(c => c.slice(0, 2)), ["create", "replace", "append"].map(op => ["/opt/sepia/libexec/transcript-client", [op, "current.jsonl"]]));
 assert.deepEqual(calls[0]?.[2], { input: Buffer.from("hello"), env: {}, encoding: "utf8", timeout: 35000, maxBuffer: 1024 });
 for (const name of ["/outside.jsonl", "/session/../a.jsonl", "/session/.hidden.jsonl", "/session/a/b.jsonl", "/session/a..b.jsonl", "/session/a.jsonl\n", "/session/a.jsonl/", "/session/" + "a".repeat(161) + ".jsonl"]) {
  assert.throws(() => remote.append(name, Buffer.from("x")), /STORAGE_SCOPE/);
 }
 assert.equal(calls.length, 3);
});

it("remote transcript transport refuses failed or ambiguous helper acknowledgement", () => {
 for (const result of [{status:1},{status:0,signal:"SIGKILL"},{status:0,error:new Error("synthetic")},{status:0,stdout:"unexpected"},{status:0,stderr:"unexpected"}]) {
  assert.throws(() => remoteSessionStorage(() => result).append("/session/a.jsonl",Buffer.from("x")), /STORAGE_REFUSED/);
 }
});

it("pinned transcript writer routes bounded validated records without opening writable files", () => {
 const calls: unknown[][]=[];
 const io={ constants:{}, openSync(){throw new Error("local write attempted");} };
 const remote={publish(...args:unknown[]){calls.push(["publish",...args]);},append(...args:unknown[]){calls.push(["append",...args]);}};
 const storage=sessionStorage(io,256,remote);
 const entries=[{type:"session",id:"fixture",version:3},{type:"message",id:"first",parentId:null}];
 storage.publish("/session/current.jsonl",entries,false);
 storage.append("/session/current.jsonl",{type:"message",id:"second",parentId:"first"});
 assert.deepEqual(calls[0],["publish","/session/current.jsonl",Buffer.from(entries.map(x=>JSON.stringify(x)+"\n").join("")),false]);
 assert.deepEqual(calls[1],["append","/session/current.jsonl",Buffer.from('{"type":"message","id":"second","parentId":"first"}\n')]);
 assert.throws(()=>storage.publish("/session/current.jsonl",[{type:"session",id:"fixture",version:3},{type:"message",id:"bad",parentId:"absent"}],false),/CORRUPT_GRAPH/);
 assert.throws(()=>storage.publish("/session/current.jsonl",[{type:"session",id:"x".repeat(256)}],false),/TOO_LARGE/);
 assert.throws(()=>storage.append("/session/current.jsonl",{text:"x".repeat(256)}),/TOO_LARGE/);
 assert.equal(calls.length,2);
});
