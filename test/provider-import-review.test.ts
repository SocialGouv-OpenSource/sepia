/** Regression cases from Sol's independent U3-2 review. Synthetic stores, no provider request. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it, mock } from "node:test";
import { Providers } from "../gui/providers.ts";
import { ProviderImports } from "../gui/provider-import.ts";
import { OPEN_CODE_MIGRATIONS } from "../gui/import-database-worker.ts";
import { readCredentialSnapshot, readModels, saveProvider, type ProviderDefinition, type Revision } from "../extensions/shared/provider-store.ts";
import { takePiLock } from "../extensions/shared/pi-lock.ts";

const KEY="synthetic-reviewed-import-key", OLD="synthetic-old-private-header";
const definition=(url="https://old.example.test/v1"):ProviderDefinition=>({name:"Gateway",baseUrl:url,api:"openai-responses",key:"stored",headers:{"X-Private":OLD},authHeader:true,models:[{id:"m",contextWindow:8192,reasoning:false,images:false}]});
function fixture(){
	const root=mkdtempSync(join(tmpdir(),"sepia-import-review-")),home=join(root,"home"),agent=join(root,"agent"),cwd=join(root,"project");for(const dir of [home,agent,cwd])mkdirSync(dir);
	const providers=new Providers({agent,resolve:async()=>[{address:"127.0.0.1",family:4}]}),imports=new ProviderImports({providers,env:{HOME:home},cwd});
	const put=(file:string,value:unknown)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,typeof value==="string"?value:JSON.stringify(value));};
	const revision=()=>{const read=readModels(agent);assert.ok(!("refused"in read));return read.revision;};
	return {root,home,agent,cwd,providers,imports,put,revision,close:()=>{imports.close();providers.close();rmSync(root,{recursive:true,force:true});}};
}
const body=(preview:Awaited<ReturnType<ProviderImports["preview"]>>,entry=preview.entries[0])=>({scan:preview.scan,entry:entry.handle,revision:preview.revision});
const conflict={said:{code:"providers.conflict",params:{}}};
const pause=()=>new Promise(resolve=>setTimeout(resolve,35));

it("refuses credential-only imports whose id already has a custom destination across source families",async()=>{
	for(const source of ["codex","opencode","claude","database"]){
		const f=fixture();let db:DatabaseSync|undefined;try{
			const id=source==="claude"?"anthropic":"openai";
			assert.ok((await saveProvider(f.agent,{id,definition:definition(),credential:"old-key",expected:f.revision()})).ok);
			if(source==="codex")f.put(join(f.home,".codex/auth.json"),{OPENAI_API_KEY:KEY});
			if(source==="opencode")f.put(join(f.home,".local/share/opencode/auth.json"),{openai:{type:"api",key:KEY}});
			if(source==="claude")f.put(join(f.home,".claude/settings.json"),{env:{ANTHROPIC_API_KEY:KEY}});
			if(source==="database"){
				const file=join(f.home,".local/share/opencode/opencode.db");mkdirSync(dirname(file),{recursive:true});db=new DatabaseSync(file);db.exec("CREATE TABLE migration(id TEXT PRIMARY KEY,time_completed INTEGER NOT NULL); CREATE TABLE credential(id TEXT PRIMARY KEY,integration_id TEXT,label TEXT NOT NULL,value TEXT NOT NULL,connector_id TEXT,method_id TEXT,active INTEGER,time_created INTEGER NOT NULL,time_updated INTEGER NOT NULL)");
				for(const name of OPEN_CODE_MIGRATIONS)db.prepare("INSERT INTO migration VALUES(?,1)").run(name);
				db.prepare("INSERT INTO credential VALUES('1','openai','key',?,null,null,1,1,1)").run(JSON.stringify({type:"key",key:KEY}));
			}
			const preview=await f.imports.preview({}),entry=preview.entries.find(e=>e.id===id)!;assert.ok(entry,source);assert.equal(entry.state,"unsupported",source);
			await assert.rejects(f.imports.save(body(preview,entry)),{said:{code:"import.unsupported",params:{}}});
			assert.equal(JSON.parse(readFileSync(join(f.agent,"auth.json"),"utf8"))[id].key,"old-key");assert.ok(!JSON.stringify(preview).includes(OLD));
		}finally{db?.close();f.close();}
	}
});

it("checks a credential-only import's actual definition under the models lock",async()=>{
	const f=fixture();try{
		f.put(join(f.agent,"models.json"),{providers:{}});f.put(join(f.home,".codex/auth.json"),{OPENAI_API_KEY:KEY});
		const preview=await f.imports.preview({});assert.equal(preview.entries[0].state,"ready");
		const future=JSON.stringify({providers:{openai:{baseUrl:"https://unexpected.example.test/v1",api:"openai-responses",apiKey:"none",models:[{id:"m"}]}}});
		const revision=`sha256:${createHash("sha256").update(future).digest("hex")}` as Revision;
		const lock=await takePiLock(join(f.agent,"models.json"));
		const saving=f.imports.save({...body(preview),revision});const rejected=assert.rejects(saving,conflict);
		try{await pause();writeFileSync(lock.target,future);}finally{lock.release();}
		await rejected;assert.equal(readFileSync(join(f.agent,"models.json"),"utf8"),future);
	}finally{f.close();}
});

it("replaces imported transport authoritatively while ordinary same-destination edits retain omitted values",async()=>{
	for(const headers of [undefined,{}, {"X-New":"synthetic-new-header"}] as (Record<string,string>|undefined)[]){
		const f=fixture();try{
			assert.ok((await saveProvider(f.agent,{id:"gateway",definition:definition(),credential:"old-key",expected:f.revision()})).ok);
			const {headers:omitted,authHeader,...edit}=definition();void omitted;void authHeader;
			assert.ok((await saveProvider(f.agent,{id:"gateway",definition:edit,expected:f.revision()})).ok);
			assert.equal(JSON.parse(readFileSync(join(f.agent,"models.json"),"utf8")).providers.gateway.headers["X-Private"],OLD);
			f.put(join(f.home,".config/opencode/opencode.json"),{provider:{gateway:{npm:"@ai-sdk/openai",options:{baseURL:"https://new.example.test/v1",apiKey:KEY,...(headers===undefined?{}:{headers})},models:{m:{}}}}});
			const preview=await f.imports.preview({});assert.deepEqual(preview.entries[0].headers,Object.keys(headers??{}));await f.imports.save(body(preview));
			const saved=JSON.parse(readFileSync(join(f.agent,"models.json"),"utf8")).providers.gateway;
			assert.deepEqual(saved.headers,headers??{});assert.equal(saved.authHeader,false);assert.equal(saved.baseUrl,"https://new.example.test/v1");
		}finally{f.close();}
	}
});

it("does not inherit hidden transport when an ordinary edit changes the destination or API",async()=>{
	for(const change of [{baseUrl:"https://different.example.test"},{api:"anthropic-messages" as const}]){
		const f=fixture();try{
			assert.ok((await saveProvider(f.agent,{id:"gateway",definition:definition(),credential:"old-key",expected:f.revision()})).ok);
			const {headers,authHeader,...edit}=definition();void headers;void authHeader;
			assert.ok((await saveProvider(f.agent,{id:"gateway",definition:{...edit,...change},expected:f.revision()})).ok);
			const saved=JSON.parse(readFileSync(join(f.agent,"models.json"),"utf8")).providers.gateway;
			assert.equal(saved.headers,undefined);assert.notEqual(saved.authHeader,true);
		}finally{f.close();}
	}
});

it("keeps authoritative replacement safe at the writer boundary even when the import omits transport fields",async()=>{
	const f=fixture();try{
		assert.ok((await saveProvider(f.agent,{id:"gateway",definition:definition(),credential:"old-key",expected:f.revision()})).ok);
		const snapshot=readCredentialSnapshot(f.agent);assert.ok(snapshot instanceof Map);
		const {headers,authHeader,...edit}=definition();void headers;void authHeader;
		assert.ok((await saveProvider(f.agent,{id:"gateway",definition:edit,credential:KEY,expected:f.revision(),imported:{credential:snapshot.get("gateway")!}})).ok);
		const saved=JSON.parse(readFileSync(join(f.agent,"models.json"),"utf8")).providers.gateway;
		assert.deepEqual(saved.headers,{});assert.equal(saved.authHeader,false);
	}finally{f.close();}
});

it("binds import replacement consent to exact per-provider credentials under the auth lock",async()=>{
	for(const initial of [undefined,"old-key"]){for(const next of [undefined,"changed-key"]){
		if(initial===next)continue;
		const f=fixture();try{
			f.put(join(f.agent,"auth.json"),initial===undefined?{}:{openai:{type:"api_key",key:initial}});f.put(join(f.home,".codex/auth.json"),{OPENAI_API_KEY:KEY});
			const preview=await f.imports.preview({});assert.equal(preview.entries[0].replaces,initial!==undefined);assert.ok(!JSON.stringify(preview).includes("sha256:"));
			const lock=await takePiLock(join(f.agent,"auth.json"));
			const saving=f.imports.save(body(preview)),rejected=assert.rejects(saving,conflict);
			try{await pause();writeFileSync(lock.target,JSON.stringify(next===undefined?{}:{openai:{type:"api_key",key:next}}));}finally{lock.release();}
			await rejected;assert.equal(JSON.parse(readFileSync(join(f.agent,"auth.json"),"utf8")).openai?.key,next);
		}finally{f.close();}
	}}
});

it("keeps unrelated candidates importable from one scan but requires a new review for the same credential",async()=>{
	const f=fixture();try{
		f.put(join(f.home,".codex/auth.json"),{OPENAI_API_KEY:KEY});f.put(join(f.home,".local/share/opencode/auth.json"),{openai:{type:"api",key:"another-key"},anthropic:{type:"api",key:"anthropic-key"}});
		const preview=await f.imports.preview({}),openai=preview.entries.filter(e=>e.id==="openai"),anthropic=preview.entries.find(e=>e.id==="anthropic")!;
		await f.imports.save(body(preview,openai[0]));await f.imports.save(body(preview,anthropic));
		await assert.rejects(f.imports.save(body(preview,openai[1])),conflict);
		const auth=JSON.parse(readFileSync(join(f.agent,"auth.json"),"utf8"));assert.equal(auth.anthropic.key,"anthropic-key");
	}finally{f.close();}
});

it("does not recreate a removed auth store when reviewed replacement consent is stale",async()=>{
	const f=fixture();try{
		const auth=join(f.agent,"auth.json");f.put(auth,{openai:{type:"api_key",key:"old-key"}});f.put(join(f.home,".codex/auth.json"),{OPENAI_API_KEY:KEY});
		const preview=await f.imports.preview({});rmSync(auth);await assert.rejects(f.imports.save(body(preview)),conflict);
		assert.equal(existsSync(auth),false);assert.equal(existsSync(join(f.agent,"models.json")),false);
	}finally{f.close();}
});

it("keeps the previous complete definition when a full import conflicts with a credential changed under lock",async()=>{
	const f=fixture();try{
		assert.ok((await saveProvider(f.agent,{id:"gateway",definition:definition(),credential:"old-key",expected:f.revision()})).ok);
		const original=readFileSync(join(f.agent,"models.json"),"utf8");
		f.put(join(f.home,".config/opencode/opencode.json"),{provider:{gateway:{npm:"@ai-sdk/openai",options:{baseURL:"https://new.example.test/v1",apiKey:KEY},models:{m:{}}}}});
		const preview=await f.imports.preview({}),lock=await takePiLock(join(f.agent,"auth.json"));
		const rename=fs.renameSync,published:string[]=[];
		const observer=mock.method(fs,"renameSync",(from:fs.PathLike,to:fs.PathLike)=>{rename(from,to);if(String(to)===join(f.agent,"models.json"))published.push(readFileSync(to,"utf8"));});syncBuiltinESMExports();
		try{
			const saving=f.imports.save(body(preview)),rejected=assert.rejects(saving,conflict);
			let whileBlocked;
			try{await pause();whileBlocked=readFileSync(join(f.agent,"models.json"),"utf8");writeFileSync(lock.target,JSON.stringify({gateway:{type:"api_key",key:"concurrent-key"}}));}finally{lock.release();}
			await rejected;assert.equal(whileBlocked,original);assert.deepEqual(published,[],"a conflicting import never publishes a temporary definition");assert.equal(readFileSync(join(f.agent,"models.json"),"utf8"),original);assert.equal(JSON.parse(readFileSync(join(f.agent,"auth.json"),"utf8")).gateway.key,"concurrent-key");
		}finally{observer.mock.restore();syncBuiltinESMExports();}
	}finally{f.close();}
});
