import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { DatabaseSync, constants } from "node:sqlite";
import { it, type TestContext } from "node:test";
import { commandJournal, canonicalJSON, JournalError, type Owner, type DispatchPermit, type JournalLimits } from "../supervisor/command-journal.ts";

const limits: JournalLimits={maxCommands:1000,maxBytes:4<<20,maxSessions:100,busyMs:50};
const payload='{"type":"prompt","message":"synthetic"}';
const code=(name:string)=>(error:unknown):boolean=>error instanceof JournalError && error.code===name;
function fixture(t:TestContext, configured:JournalLimits=limits) {
 const dir=mkdtempSync(join(tmpdir(),"sepia-command-journal-"));
 const file=join(dir,"commands.sqlite");
 const db=new DatabaseSync(file,{allowExtension:false});
 const journal=commandJournal(db,configured);
 t.after(()=>journal.close());
 return {dir,file,db,journal};
}

it("journal canonicalizes bounded command JSON without changing values",()=>{
 assert.equal(canonicalJSON('{"z":2,"a":{"b":true,"a":[1,null,"é"]}}',true),'{"a":{"a":[1,null,"é"],"b":true},"z":2}');
 assert.equal(canonicalJSON('{"__proto__":{"x":1}}',true),'{"__proto__":{"x":1}}');
 for(const input of ['null','[]','"text"','1','{"x":1e999}','{',JSON.stringify({x:"x".repeat(256<<10)}),'['.repeat(70)+'0'+']'.repeat(70)]) assert.throws(()=>canonicalJSON(input,true),code("INPUT"));
 assert.equal(canonicalJSON('null'),'null');
});

it("journal keeps identity and completed responses beyond 64 sends and restart",t=>{
 const {file,journal}=fixture(t);const owner=journal.createSession("session");
 for(let i=0;i<100;i++) {
  const id=`cmd-${i}`;
  const accepted=journal.accept(owner,id,payload);assert.equal(accepted.state,"accepted_durable");
  const dispatched=journal.dispatch(owner,id);assert.ok(dispatched.permit);
  assert.equal(journal.complete(dispatched.permit,'{"answer":"saved"}').state,"completed_durable");
 }
 assert.equal(journal.accept(owner,"cmd-0",'{ "message":"synthetic", "type":"prompt" }').state,"completed_durable");
 assert.equal(journal.dispatch(owner,"cmd-0").permit,null);
 assert.throws(()=>journal.accept(owner,"cmd-0",'{"type":"prompt","message":"different"}'),code("PAYLOAD_MISMATCH"));
 journal.close();
 const reopened=commandJournal(new DatabaseSync(file),limits);t.after(()=>reopened.close());
 const next=reopened.recoverSession("session",1);
 assert.equal(reopened.accept(next,"cmd-0",payload).result,'{"answer":"saved"}');
 assert.equal(reopened.dispatch(next,"cmd-0").permit,null);
});

it("journal fences stale handles and recovers only undispatched work",t=>{
 const {journal}=fixture(t);const first=journal.createSession("session");
 journal.accept(first,"pending",payload);journal.accept(first,"uncertain",payload);
 const intent=journal.dispatch(first,"uncertain");assert.ok(intent.permit);
 assert.equal(journal.dispatch(first,"uncertain").permit,null);
 const second=journal.recoverSession("session",1);
 assert.equal(second.generation,2);
 assert.equal(journal.get("session","uncertain")?.state,"interrupted_unknown");
 assert.equal(journal.dispatch(second,"uncertain").permit,null);
 assert.ok(journal.dispatch(second,"pending").permit);
 assert.throws(()=>journal.accept(first,"stale",payload),code("STALE_OWNER"));
 assert.throws(()=>journal.complete(intent.permit!,"null"),code("STALE_OWNER"));
 assert.throws(()=>journal.recoverSession("session",1),code("STALE_OWNER"));
 assert.throws(()=>journal.accept({...second} as Owner,"forged",payload),code("HANDLE"));
 assert.throws(()=>journal.complete({} as DispatchPermit,"null"),code("HANDLE"));
});

it("journal cancels only accepted work and refuses conflicting completions",t=>{
 const {journal}=fixture(t);const owner=journal.createSession("session");
 journal.accept(owner,"cancel",payload);assert.equal(journal.cancel(owner,"cancel").state,"cancelled_before_dispatch");
 assert.equal(journal.dispatch(owner,"cancel").permit,null);
 journal.accept(owner,"run",payload);const {permit}=journal.dispatch(owner,"run");assert.ok(permit);
 assert.throws(()=>journal.cancel(owner,"run"),code("STATE"));
 assert.equal(journal.complete(permit,'{"saved":true}').result,'{"saved":true}');
 assert.equal(journal.complete(permit,'{ "saved" : true }').result,'{"saved":true}');
 assert.throws(()=>journal.complete(permit,'{"saved":false}'),code("RESULT_MISMATCH"));
});

it("journal preserves refusal tombstones when logical quotas are full",t=>{
 const {journal}=fixture(t,{...limits,maxCommands:2,maxSessions:1});const owner=journal.createSession("session");
 journal.accept(owner,"one",payload);journal.cancel(owner,"one");journal.accept(owner,"two",payload);
 assert.throws(()=>journal.accept(owner,"three",payload),code("QUOTA"));
 assert.equal(journal.accept(owner,"one",payload).state,"cancelled_before_dispatch");
 assert.throws(()=>journal.createSession("other"),code("QUOTA"));
});

it("journal refuses foreign schema and memory storage without inventing durability",()=>{
 const db=new DatabaseSync(":memory:");try{assert.throws(()=>commandJournal(db,limits),code("MODE"));}finally{db.close();}
 const dir=mkdtempSync(join(tmpdir(),"sepia-journal-schema-"));const foreign=new DatabaseSync(join(dir,"foreign.sqlite"));
 foreign.exec("CREATE TABLE original(value TEXT);INSERT INTO original VALUES ('preserved');PRAGMA user_version=9;");
 try {
  assert.throws(()=>commandJournal(foreign,limits),code("SCHEMA"));
  assert.equal(foreign.prepare("SELECT value FROM original").get()?.value,"preserved");
  assert.equal(foreign.prepare("PRAGMA journal_mode").get()?.journal_mode,"delete");
 } finally {foreign.close();}
});

it("journal returns no acknowledgement on denied commit and poisons later dispatch",t=>{
 const {db,journal}=fixture(t);const owner=journal.createSession("session");
 db.setAuthorizer((action,arg)=>action===constants.SQLITE_TRANSACTION&&arg==="COMMIT"?constants.SQLITE_DENY:constants.SQLITE_OK);
 assert.throws(()=>journal.accept(owner,"never-accepted",payload),code("STORAGE"));
 db.setAuthorizer(null);
 assert.equal(db.prepare("SELECT count(*) AS n FROM commands").get()?.n,0);
 assert.throws(()=>journal.accept(owner,"later",payload),code("UNUSABLE"));
});

it("journal produces no dispatch permit on disk-full storage failure",t=>{
 const {db,journal}=fixture(t);const owner=journal.createSession("session");
 const pages=db.prepare("PRAGMA page_count").get()?.page_count;assert.equal(typeof pages,"number");
 db.exec(`PRAGMA max_page_count=${pages};`);
 assert.throws(()=>journal.accept(owner,"full",JSON.stringify({data:"x".repeat(128<<10)})),code("STORAGE"));
 assert.throws(()=>journal.dispatch(owner,"full"),code("UNUSABLE"));
});

it("journal refuses changed durability settings before dispatch",t=>{
 const {db,journal}=fixture(t);const owner=journal.createSession("session");journal.accept(owner,"command",payload);
 db.exec("PRAGMA synchronous=OFF;");
 assert.throws(()=>journal.dispatch(owner,"command"),code("STORAGE"));
 assert.throws(()=>journal.dispatch(owner,"command"),code("UNUSABLE"));
});

it("journal bounds contention instead of accepting unsaved work",t=>{
 const {file,journal}=fixture(t);const owner=journal.createSession("session");
 const other=new DatabaseSync(file);other.exec("BEGIN IMMEDIATE;");
 const started=Date.now();
 try{assert.throws(()=>journal.accept(owner,"blocked",payload),code("STORAGE"));assert.ok(Date.now()-started<1000);}finally{other.exec("ROLLBACK");other.close();}
 assert.throws(()=>journal.dispatch(owner,"blocked"),code("UNUSABLE"));
});

for(const stage of ["accepted","intent","effect","completed"] as const) it(`journal recovers ${stage} crash without replaying unknown effects`,t=>{
 const dir=mkdtempSync(join(tmpdir(),"sepia-journal-crash-"));const file=join(dir,"commands.sqlite");const marker=join(dir,"effect");
 const child=spawnSync(process.execPath,[fileURLToPath(new URL("./fixtures/journal-crash.ts",import.meta.url)),file,stage,marker],{encoding:"utf8",timeout:10000,killSignal:"SIGKILL"});
 assert.equal(child.signal,"SIGKILL",child.stdout+child.stderr);assert.equal(child.error,undefined);
 const journal=commandJournal(new DatabaseSync(file),limits);t.after(()=>journal.close());
 const owner=journal.recoverSession("crash-session",1);const saved=journal.get("crash-session","command");assert.ok(saved);
 if(stage==="accepted"){assert.equal(saved.state,"accepted_durable");assert.ok(journal.dispatch(owner,"command").permit);}
 else {assert.equal(saved.state,stage==="completed"?"completed_durable":"interrupted_unknown");assert.equal(journal.dispatch(owner,"command").permit,null);}
 if(stage==="effect"||stage==="completed")assert.equal(readFileSync(marker,"utf8"),"one synthetic effect");
 if(stage==="completed")assert.equal(saved.result,'{"answer":"saved"}');
});

it("journal binds the dispatch permit to immutable persisted payload",t=>{
 const {journal}=fixture(t);const owner=journal.createSession("session");
 const input={type:"prompt",message:"original"};journal.accept(owner,"command",JSON.stringify(input));input.message="changed";
 const {permit,command}=journal.dispatch(owner,"command");assert.ok(permit);
 assert.equal(permit.payload,'{"message":"original","type":"prompt"}');
 assert.equal(permit.hash,createHash("sha256").update(permit.payload).digest("hex"));
 assert.equal(command.payload,permit.payload);assert.ok(Object.isFrozen(command));assert.ok(Object.isFrozen(permit));
 assert.throws(()=>Object.assign(permit,{payload:'{"message":"changed"}'}),TypeError);
});

it("journal reserves completion capacity and fences even at its logical limit",t=>{
 const {journal}=fixture(t,{...limits,maxBytes:300<<10});const owner=journal.createSession("session");
 journal.accept(owner,"command",payload);const {permit}=journal.dispatch(owner,"command");assert.ok(permit);
 assert.throws(()=>journal.accept(owner,"over-quota",payload),code("QUOTA"));
 assert.throws(()=>journal.complete(permit,JSON.stringify("x".repeat(256<<10))),code("INPUT"));
 const result=JSON.stringify("x".repeat(200<<10));assert.equal(journal.complete(permit,result).result,result);
 assert.equal(journal.accept(owner,"command",payload).result,result);
 const next=journal.recoverSession("session",1);assert.equal(next.generation,2);
 assert.equal(journal.get("session","command")?.result,result);
});

it("journal refuses TEMP shadowing, extra triggers and active transactions",t=>{
 const {file,journal}=fixture(t);journal.createSession("session");journal.close();
 const db=new DatabaseSync(file);t.after(()=>db.close());
 db.exec("CREATE TEMP TABLE commands(invented TEXT);");assert.throws(()=>commandJournal(db,limits),code("SCHEMA"));
 db.exec("DROP TABLE temp.commands; CREATE TRIGGER unexpected AFTER INSERT ON main.commands BEGIN SELECT 1; END;");
 assert.throws(()=>commandJournal(db,limits),code("SCHEMA"));
 db.exec("DROP TRIGGER main.unexpected; BEGIN IMMEDIATE;");assert.throws(()=>commandJournal(db,limits),code("SCHEMA"));db.exec("ROLLBACK");
});

it("journal fences later writes from a separate stale connection",t=>{
 const {file,journal}=fixture(t);const stale=journal.createSession("session");journal.accept(stale,"before",payload);
 // Synthetic violation of the future Go-owner precondition isolates the SQL
 // generation guard; it does not claim that a database lease kills a worker.
 const newer=commandJournal(new DatabaseSync(file),limits);t.after(()=>newer.close());const active=newer.recoverSession("session",1);
 assert.throws(()=>journal.dispatch(stale,"before"),code("STALE_OWNER"));
 assert.ok(newer.dispatch(active,"before").permit);
});

it("journal refuses invalid budgets and identifiers without creating work",()=>{
 for(const field of ["maxCommands","maxBytes","maxSessions","busyMs"] as const){
  const db=new DatabaseSync(":memory:");try{assert.throws(()=>commandJournal(db,{...limits,[field]:0}),code("INPUT"));}finally{db.close();}
 }
});

for(const stage of ["accept","dispatch","complete"] as const)it(`journal treats ${stage} post-commit failure as uncertain without losing committed state`,t=>{
 const {file,db,journal}=fixture(t);const owner=journal.createSession("session");
 if(stage!=="accept")journal.accept(owner,"command",payload);
 const permit=stage==="complete"?journal.dispatch(owner,"command").permit:null;
 const execute=db.exec.bind(db);
 db.exec=(sql:string)=>{execute(sql);if(sql==="COMMIT")throw new Error("synthetic failure after successful COMMIT");};
 assert.throws(()=>{if(stage==="accept")journal.accept(owner,"command",payload);else if(stage==="dispatch")journal.dispatch(owner,"command");else journal.complete(permit!,"null");},code("STORAGE"));
 db.exec=execute;assert.throws(()=>journal.get("session","command"),code("UNUSABLE"));journal.close();
 const reopened=commandJournal(new DatabaseSync(file),limits);t.after(()=>reopened.close());const next=reopened.recoverSession("session",1);
 const saved=reopened.get("session","command");assert.ok(saved);
 assert.equal(saved.state,stage==="accept"?"accepted_durable":stage==="dispatch"?"interrupted_unknown":"completed_durable");
 if(stage!=="accept")assert.equal(reopened.dispatch(next,"command").permit,null);
});

it("journal rejects SQL objects with a misleading sqlite prefix before permits",t=>{
 const {file,journal}=fixture(t);journal.createSession("session");journal.close();
 const db=new DatabaseSync(file);t.after(()=>db.close());
 db.exec(`CREATE TRIGGER sqliteX AFTER UPDATE OF state ON main.commands
 WHEN NEW.state='dispatch_intent' BEGIN
 UPDATE commands SET state='accepted_durable' WHERE session_id=NEW.session_id AND command_id=NEW.command_id;
 END;`);
 let reopened:ReturnType<typeof commandJournal>|undefined;
 let refusal:unknown;
 try{reopened=commandJournal(db,limits);}catch(error){refusal=error;}
 if(reopened){
  const owner=reopened.recoverSession("session",1);reopened.accept(owner,"command",payload);
  const first=reopened.dispatch(owner,"command");const second=reopened.dispatch(owner,"command");
  t.diagnostic(JSON.stringify({firstPermit:first.permit!==null,secondPermit:second.permit!==null,durableState:reopened.get("session","command")?.state}));
 }
 assert.ok(code("SCHEMA")(refusal),"unrecognized sqliteX trigger must be refused before any permit");
});

it("journal refuses UTF16 storage before acknowledging a command",t=>{
 const dir=mkdtempSync(join(tmpdir(),"sepia-journal-utf16-"));const file=join(dir,"commands.sqlite");
 const db=new DatabaseSync(file);db.exec("PRAGMA encoding='UTF-16le';");
 let opened:ReturnType<typeof commandJournal>|undefined;let refusal:unknown;
 try{opened=commandJournal(db,limits);}catch(error){refusal=error;}
 if(opened){
  const owner=opened.createSession("session");const accepted=opened.accept(owner,"command",payload);opened.close();
  const next=new DatabaseSync(file);let reopenError:unknown;
  try{commandJournal(next,limits);}catch(error){reopenError=error;}finally{next.close();}
  t.diagnostic(JSON.stringify({acknowledged:accepted.state,reopenError:reopenError instanceof JournalError?reopenError.code:"none"}));
 }else{assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,0);db.close();}
 assert.ok(code("MODE")(refusal),"unsupported text encoding must be refused before an acknowledgement");
});

it("journal refuses numeric precision loss before deriving command identity",t=>{
 const {journal}=fixture(t);const owner=journal.createSession("session");
 let first:ReturnType<typeof journal.accept>|undefined;let refusal:unknown;
 try{first=journal.accept(owner,"precision",'{"value":9007199254740993}');}catch(error){refusal=error;}
 if(first){const retry=journal.accept(owner,"precision",'{"value":9007199254740992}');t.diagnostic(JSON.stringify({persisted:first.payload,distinctTextTreatedAsRetry:first.hash===retry.hash}));}
 assert.ok(code("INPUT")(refusal),"precision-losing numeric source must be refused");
});

it("journal refuses duplicate JSON members and precision-losing decimals",()=>{
 for(const source of ['{"x":1,"x":2}','{"x":1,"\\u0078":2}','{"n":0.10000000000000001}','{"n":1e-9999}','{"n":9007199254740991.1}'])assert.throws(()=>canonicalJSON(source,true),code("INPUT"),source);
 assert.equal(canonicalJSON('{"n":1e3,"d":0.1000}',true),'{"d":0.1,"n":1000}');
});

it("journal bounds structural depth nodes and expanded canonical output",()=>{
 for(const source of ['{"v":'+'['.repeat(70)+'0'+']'.repeat(70)+'}','{"v":['+Array(17000).fill('0').join(',')+']}','{"v":['+Array(14000).fill('1e20').join(',')+']}'])assert.throws(()=>canonicalJSON(source,true),code("INPUT"));
});

it("journal preserves unambiguous JSON across escaped key and numeric layouts",()=>{
 const keys=['x','\\','"','}\n',':',',','__proto__','é','💛','a\0b','01'];
 for(const key of keys){
  const encoded=JSON.stringify(key);let escaped='"';for(let i=0;i<key.length;i++)escaped+='\\u'+key.charCodeAt(i).toString(16).padStart(4,'0');escaped+='"';
  // JSON.stringify builds values with punctuation so the duplicate-key pass must
  // distinguish keys, values, arrays and independent nested object scopes.
  const object=JSON.parse(`{${encoded}:null}`);object[key]={same:'text with , : " [ }'};object.list=[{[key]:1},{[key]:2}];
  const valid=JSON.stringify(object);assert.deepEqual(JSON.parse(canonicalJSON(valid,true)),JSON.parse(valid));
  assert.throws(()=>canonicalJSON(`{${encoded}:1,${escaped}:2}`,true),code("INPUT"));
 }
 for(const number of [0,-0,1,-1,0.1,Number.MIN_VALUE,Number.MAX_VALUE,Number.MAX_SAFE_INTEGER,9007199254740992,1.0000000000000002,1e20,1e21,1e-7,1.5e30]){
  const source=JSON.stringify({number});assert.equal(canonicalJSON(source,true),source);
 }
 for(const [source,expected] of [['1.2300e+2','123'],['-0.00','0'],['0e99999999999999999999','0'],['10e-1','1']])assert.equal(canonicalJSON('{"v":'+source+'}',true),'{"v":'+expected+'}');
});

it("journal refuses known unsupported runtime and format metadata",t=>{
 const dir=mkdtempSync(join(tmpdir(),"sepia-journal-runtime-"));const badRuntime=new DatabaseSync(join(dir,"old.sqlite"));
 badRuntime.function("sqlite_version",()=>"3.51.2");assert.throws(()=>commandJournal(badRuntime,limits),code("RUNTIME"));badRuntime.close();
 const {file,journal}=fixture(t);journal.createSession("session");journal.close();const db=new DatabaseSync(file);t.after(()=>db.close());
 db.exec("PRAGMA user_version=9;");assert.throws(()=>commandJournal(db,limits),code("SCHEMA"));db.exec("PRAGMA user_version=1;");
 const application=db.prepare("PRAGMA application_id").get()?.application_id;assert.equal(typeof application,"number");
 db.exec("PRAGMA application_id=1;");assert.throws(()=>commandJournal(db,limits),code("SCHEMA"));db.exec(`PRAGMA application_id=${application};`);
 db.exec("ALTER TABLE main.commands ADD COLUMN unexpected TEXT;");assert.throws(()=>commandJournal(db,limits),code("SCHEMA"));
});

it("journal refuses corrupted accounting and changed reopen limits",t=>{
 const {file,journal}=fixture(t);const owner=journal.createSession("session");journal.accept(owner,"one",payload);journal.close();
 const changed=new DatabaseSync(file);assert.throws(()=>commandJournal(changed,{...limits,maxBytes:8<<20}),code("LIMITS"));changed.close();
 const damaged=new DatabaseSync(file);t.after(()=>damaged.close());damaged.exec("UPDATE main.journal_meta SET bytes=bytes+1;");assert.throws(()=>commandJournal(damaged,limits),code("STORAGE"));
});

it("journal checks durable state before issuing a permit or completion",t=>{
 const {db,journal}=fixture(t);const owner=journal.createSession("session");journal.accept(owner,"command",payload);
 // Deliberate fault injection through the transferred handle, which production
 // callers must not reuse. The postcondition must still prevent a false permit.
 db.exec(`CREATE TRIGGER fault AFTER UPDATE OF state ON main.commands WHEN NEW.state='dispatch_intent' BEGIN UPDATE commands SET state='accepted_durable' WHERE session_id=NEW.session_id AND command_id=NEW.command_id; END;`);
 assert.throws(()=>journal.dispatch(owner,"command"),code("STORAGE"));assert.throws(()=>journal.dispatch(owner,"command"),code("UNUSABLE"));
});

it("journal rejects a rewritten terminal result instead of acknowledging it",t=>{
 const {db,journal}=fixture(t);const owner=journal.createSession("session");journal.accept(owner,"command",payload);const {permit}=journal.dispatch(owner,"command");assert.ok(permit);
 db.exec(`CREATE TRIGGER fault AFTER UPDATE OF state ON main.commands WHEN NEW.state='completed_durable' BEGIN UPDATE commands SET result='"different"' WHERE session_id=NEW.session_id AND command_id=NEW.command_id; END;`);
 assert.throws(()=>journal.complete(permit,'"requested"'),code("STORAGE"));
});

it("journal refuses invalid identities and oversized configuration before writes",t=>{
 const {journal}=fixture(t);const owner=journal.createSession("session");
 for(const id of ["","bad/path","x".repeat(129)]){
  assert.throws(()=>journal.createSession(id),code("INPUT"));assert.throws(()=>journal.accept(owner,id,payload),code("INPUT"));
 }
 for(const [field,value] of [["maxCommands",100001],["maxBytes",(256<<20)+1],["maxSessions",10001],["busyMs",1001]] as const){
  const db=new DatabaseSync(":memory:");try{assert.throws(()=>commandJournal(db,{...limits,[field]:value}),code("INPUT"));}finally{db.close();}
 }
});

it("journal refuses attached storage outside its single main database",t=>{
 const {file,journal}=fixture(t);journal.close();const db=new DatabaseSync(file);t.after(()=>db.close());
 db.exec("ATTACH ':memory:' AS unexpected;");assert.throws(()=>commandJournal(db,limits),code("SCHEMA"));
});

it("journal rechecks every mandatory storage setting before dispatch",t=>{
 for(const setting of ["main.journal_mode=DELETE","foreign_keys=OFF","trusted_schema=ON","busy_timeout=0"]){
  const {db,journal}=fixture(t);const owner=journal.createSession("session");journal.accept(owner,"command",payload);
  db.exec(`PRAGMA ${setting};`);assert.throws(()=>journal.dispatch(owner,"command"),code("STORAGE"),setting);
 }
});

it("journal refuses command generation inconsistent with its owner",t=>{
 const {db,journal}=fixture(t);const first=journal.createSession("session");journal.accept(first,"command",payload);const current=journal.recoverSession("session",1);
 db.exec("UPDATE main.commands SET generation=1;");assert.throws(()=>journal.dispatch(current,"command"),code("STALE_OWNER"));
});
