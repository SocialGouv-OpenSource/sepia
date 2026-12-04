/** Synthetic fixtures derived from the pinned source paths in gui/IMPORT.md; no user store. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { Providers } from "../gui/providers.ts";
import { ProviderImports, importSources, IMPORT_BYTES, IMPORT_SECRET_CHARS, IMPORT_MS } from "../gui/provider-import.ts";
import { OPEN_CODE_MIGRATIONS } from "../gui/import-database-worker.ts";
import { claudeConfig, codexConfig, kimiConfig, openCodeConfig, zcodeConfig } from "../gui/import-formats.ts";
import { jsonConfig, tomlConfig } from "../gui/import-text.ts";
import { readModels, saveProvider, type ProviderDefinition } from "../extensions/shared/provider-store.ts";
import { check, IMPORT_PREVIEW } from "./fixtures/gui-l9a-api.ts";
import { startGui } from "../gui/server.ts";

const CANARY="canary-import-secret-abcdefghijklmnopqrst";
const header="!printf definitely-not-executed-$HOME";
const normalize=(value:unknown)=>JSON.parse(JSON.stringify(value));
function fixture(){
	const root=mkdtempSync(join(tmpdir(),"sepia-import-")),home=join(root,"home"),agent=join(root,"agent"),cwd=join(root,"project");
	for(const dir of [home,agent,cwd])mkdirSync(dir);
	const providers=new Providers({agent,resolve:async()=>[{address:"127.0.0.1",family:4}]});
	const imports=new ProviderImports({providers,env:{HOME:home},cwd});
	const put=(path:string,value:unknown)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,typeof value==="string"?value:JSON.stringify(value));};
	return {root,home,agent,cwd,providers,imports,put,close:()=>{imports.close();providers.close();rmSync(root,{recursive:true,force:true});}};
}
const config=(apiKey=CANARY)=>({provider:{gateway:{npm:"@ai-sdk/openai-compatible",name:"Gateway",options:{baseURL:"http://127.0.0.1:9/v1",apiKey,headers:{"X-Private":header}},models:{"model-one":{limit:{context:8192},reasoning:true}}}}});

describe("data-only import formats",()=>{
	it("reads common Codex and Kimi TOML forms like Python's independent TOML parser",()=>{
		const text=`model = "model-one"
model_provider = "gateway"
ignored = ["a", # comment
 "b",]
description = """
multi
line"""
[model_providers."gateway"]
base_url = 'http://127.0.0.1:9/v1'
wire_api = "responses"
experimental_bearer_token = '${CANARY}'
http_headers = { "X-Key" = "literal" }
[[permission.rules]]
tool = "shell"
[[permission.rules]]
tool = "read"
[models."model.alias"]
provider = "gateway"
model = "model-one"
capabilities = ["thinking", "image_in"]
`;
		const independent=spawnSync("python3",["-c","import sys,tomllib,json;print(json.dumps(tomllib.loads(sys.stdin.read())))"],{input:text,encoding:"utf8"});
		assert.equal(independent.status,0,independent.stderr);assert.deepEqual(normalize(tomlConfig(text)),JSON.parse(independent.stdout));
		assert.equal(codexConfig(tomlConfig(text))[0].definition?.api,"openai-responses");
		for(const bad of ['a=1979-05-27','a=0xFF','a="x"\na="y"','[a]\n[a]','a="{env:KEY}"\n???','a = ['.repeat(40)])assert.throws(()=>tomlConfig(bad));
	});
	it("reads JSONC without changing strings, and refuses broken comments or nonobjects",()=>{
		assert.deepEqual(jsonConfig('{/* comment */"url":"https://host//a", "quoted":"a,]", "a":[1,],//line\n}'),{url:"https://host//a",quoted:"a,]",a:[1]});
		for(const bad of ['{"a":1}/*','[]','null'])assert.throws(()=>jsonConfig(bad));
	});
	it("maps the pinned source shapes and leaves helpers, interpolation, OAuth and encryption explicit",()=>{
		assert.equal(openCodeConfig(config())[0].definition?.headers?.["X-Private"],header);
		const v2=openCodeConfig({providers:{gateway:{package:"@ai-sdk/anthropic",settings:{baseURL:"http://127.0.0.1",apiKey:CANARY},models:{alias:{modelID:"real-model",capabilities:{reasoning:{supported:true},input:["text","image"]},limit:{context:64000}}}}}})[0];
		assert.deepEqual(v2.definition?.models,[{id:"real-model",contextWindow:64000,reasoning:true,images:true}]);assert.equal(v2.definition?.api,"anthropic-messages");
		assert.equal(openCodeConfig({provider:{gateway:{npm:"@ai-sdk/openai",options:{baseURL:"http://127.0.0.1"},models:{alias:{id:"real-model",modalities:{input:["image"]}}}}}})[0].definition?.models[0].images,true);
		assert.equal(openCodeConfig(config("{file:/never-read}"))[0].state,"unsupported");
		assert.equal(openCodeConfig({provider:{x:{npm:"unknown",options:{}}}})[0].state,"unsupported");
		assert.equal(codexConfig({model_providers:{x:{base_url:"http://127.0.0.1",env_key:"SECRET"}}})[0].state,"unsupported");
		const kimi=kimiConfig({providers:{custom:{type:"kimi",base_url:"http://127.0.0.1",api_key:CANARY}},models:{alias:{provider:"custom",model:"m",max_context_size:42,capabilities:["thinking","image_in"]}}})[0];
		assert.deepEqual(kimi.definition?.models,[{id:"m",contextWindow:42,reasoning:true,images:true}]);
		assert.equal(kimiConfig({providers:{kimi:{type:"kimi",api_key:CANARY}}})[0].definition?.baseUrl,"https://api.moonshot.ai/v1");
		assert.equal(kimiConfig({providers:{custom:{type:"anthropic",base_url:"http://127.0.0.1",env:{KIMI_API_KEY:"wrong",ANTHROPIC_API_KEY:CANARY}}}})[0].key,CANARY);
		assert.equal(kimiConfig({providers:{google:{type:"google-genai",env:{VERTEXAI_API_KEY:CANARY}}}})[0].state,"unsupported");
		assert.equal(kimiConfig({providers:{custom:{type:"kimi",api_key:CANARY}},models:{alias:{provider:"custom",model:"m",protocol:"anthropic"}}})[0].state,"unsupported");
		assert.equal(kimiConfig({providers:{"managed:kimi-code":{oauth:{}}}})[0].state,"login");
		const claude=claudeConfig({env:{ANTHROPIC_AUTH_TOKEN:CANARY,ANTHROPIC_CUSTOM_HEADERS:`X-Test: ${header}`,ANTHROPIC_MODEL:"m"}})[0];
		assert.equal(claude.definition?.authHeader,true);assert.equal(claude.definition?.headers?.["X-Test"],header);
		assert.equal(claudeConfig({apiKeyHelper:"touch /never-run"})[0].state,"unsupported");
		const zcode=zcodeConfig({schemaVersion:1,config:{providerConfigRules:{providerRules:[{providerId:"custom",config:{api:{type:"openai-responses",baseUrl:"http://127.0.0.1"},access:{apiKey:"enc:v2:os:opaque"},personalModelIds:["m"]}}]}}})[0];
		assert.equal(zcode.state,"encrypted");assert.equal(zcode.key,undefined);assert.equal(zcode.definition?.models[0].id,"m");
		assert.equal(zcodeConfig({schemaVersion:2,config:{providerConfigRules:{providerRules:[{providerId:"bigmodel",templateId:"bigmodel-api",config:{}}]}}})[0].state,"unsupported");
		assert.equal(zcodeConfig({schemaVersion:1,config:{providerConfigRules:{providerRules:[{providerId:"bigmodel",templateId:"bigmodel-api",config:{access:{apiKey:"enc:v2:os:opaque"}}}]}}})[0].definition?.baseUrl,"https://open.bigmodel.cn/api/anthropic");
		assert.throws(()=>openCodeConfig({provider:Object.fromEntries(Array.from({length:129},(_,i)=>[String(i),{}]))}));
	});
});

describe("an explicit server-held import",()=>{
	it("bounds redaction work and optional profile listings, and expires previews by time",async(t)=>{
		const f=fixture();try{
			const file=join(f.home,".config/opencode/opencode.json");f.put(file,{secret:"s".repeat(IMPORT_SECRET_CHARS+1),...config()});
			const exceeded=await f.imports.preview({});assert.deepEqual(exceeded.entries,[]);assert.ok(exceeded.sources.some(s=>s.state==="tooLarge"));assert.ok(exceeded.sources.every(s=>s.path===null));
			f.put(file,config());for(let i=0;i<34;i++)f.put(join(f.home,`.codex/p${i}.config.toml`),"");
			assert.equal(importSources({HOME:f.home},f.cwd).filter(s=>s.path.endsWith(".config.toml")).length,32);assert.ok(importSources({HOME:f.home},f.cwd).some(s=>s.state==="tooLarge"));
			const preview=await f.imports.preview({});const now=Date.now();t.mock.method(Date,"now",()=>now+IMPORT_MS+1);
			await assert.rejects(f.imports.save({scan:preview.scan,entry:preview.entries[0].handle,revision:preview.revision}),{said:{code:"import.expired",params:{}}});
		}finally{f.close();}
	});
	it("does not reinstate an earlier overlapping scan",async()=>{
		const f=fixture();try{
			f.put(join(f.home,".config/opencode/opencode.json"),config());
			const [earlier,later]=await Promise.allSettled([f.imports.preview({}),f.imports.preview({})]);
			assert.equal(earlier.status,"rejected");assert.equal(later.status,"fulfilled");
			if(later.status==="fulfilled")await f.imports.save({scan:later.value.scan,entry:later.value.entries[0].handle,revision:later.value.revision});
		}finally{f.close();}
	});
	it("pairs OpenCode custom settings with separately stored keys without choosing an account silently",async()=>{
		const f=fixture();try{
			const raw=config();delete (raw.provider.gateway.options as {apiKey?:string}).apiKey;
			f.put(join(f.home,".config/opencode/opencode.json"),raw);
			const auth=join(f.home,".local/share/opencode/auth.json");f.put(auth,{gateway:{type:"api",key:CANARY}});
			const preview=await f.imports.preview({}),combined=preview.entries.find(e=>e.credentialPath===auth)!;
			assert.ok(combined);assert.equal(combined.state,"ready");assert.ok(preview.entries.some(e=>e.id==="gateway"&&e.state==="keyNeeded"));
			await f.imports.save({scan:preview.scan,entry:combined.handle,revision:preview.revision});
			assert.equal(JSON.parse(readFileSync(join(f.agent,"auth.json"),"utf8")).gateway.key,CANARY);
		}finally{f.close();}
	});
	it("keeps the HTTP import routes authenticated, uses opaque handles and returns only the contract",async()=>{
		const f=fixture();let gui:Awaited<ReturnType<typeof startGui>>|undefined;
		try{
			f.put(join(f.home,".config/opencode/opencode.json"),config());
			gui=await startGui({cwd:f.cwd,env:{HOME:f.home,PI_CODING_AGENT_DIR:f.agent,PATH:process.env.PATH},start:false});
			const post=async(route:string,data:unknown,key=gui!.key)=>{const response=await fetch(gui!.origin+route,{method:"POST",headers:{Origin:gui!.origin,"X-Sepia-Key":key,"Content-Type":"application/json"},body:JSON.stringify(data)});return {status:response.status,body:await response.json() as Record<string,unknown>};};
			assert.equal((await post("/api/providers/import/preview",{},"wrong")).status,403);
			const preview=await post("/api/providers/import/preview",{});assert.equal(preview.status,200);assert.deepEqual(check(IMPORT_PREVIEW,preview.body),[]);assert.ok(!JSON.stringify(preview).includes(CANARY));
			const entry=(preview.body.entries as {handle:string}[])[0];
			const saved=await post("/api/providers/import/save",{scan:preview.body.scan,entry:entry.handle,revision:preview.body.revision});assert.equal(saved.status,200);assert.ok(!JSON.stringify(saved).includes(CANARY));
			assert.deepEqual(saved.body.threads,{refreshed:0,unrefreshed:[]});
			const malicious=await post("/api/providers/save",{id:"gateway",revision:saved.body.revision,definition:{name:"x",baseUrl:"http://127.0.0.1",api:"openai-completions",key:"stored",models:[],headers:{Authorization:CANARY}}});
			assert.equal(malicious.status,400);assert.ok(!JSON.stringify(malicious).includes(CANARY));
		}finally{await gui?.close();f.close();}
	});
	it("previews without writes or secrets, saves the selected snapshot literally, and expires its handle",async()=>{
		const f=fixture();try{
			const file=join(f.home,".config/opencode/opencode.jsonc");f.put(file,config());
			f.put(join(f.home,".claude/.credentials.json"),"INVALID-NEVER-READ");
			assert.ok(importSources({HOME:f.home},f.cwd).every(source=>!source.path.endsWith(".credentials.json")));
			const preview=await f.imports.preview({});assert.deepEqual(check(IMPORT_PREVIEW,preview),[]);
			assert.equal(preview.entries.length,1);const entry=preview.entries[0];
			assert.equal(entry.state,"ready");assert.deepEqual(entry.headers,["X-Private"]);
			assert.doesNotMatch(JSON.stringify(preview),new RegExp(`${CANARY}|definitely-not|\$HOME`));
			assert.deepEqual(readdirSync(f.agent),[]);
			f.put(file,config("different-source-key"));
			const saved=await f.imports.save({scan:preview.scan,entry:entry.handle,revision:preview.revision});
			assert.equal(saved.replaced,false);assert.equal(f.providers.credentials.size,0);
			const auth=JSON.parse(readFileSync(join(f.agent,"auth.json"),"utf8"));assert.equal(auth.gateway.key,CANARY);
			const model=JSON.parse(readFileSync(join(f.agent,"models.json"),"utf8")).providers.gateway;
			const {resolveConfigValue}=await import(new URL("../node_modules/@earendil-works/pi-coding-agent/dist/core/resolve-config-value.js",import.meta.url).href);
			assert.equal(resolveConfigValue(model.headers["X-Private"]),header);
			assert.equal(JSON.parse(readFileSync(file,"utf8")).provider.gateway.options.apiKey,"different-source-key");
			await assert.rejects(f.imports.save({scan:preview.scan,entry:entry.handle,revision:saved.revision}),{said:{code:"import.expired",params:{}}});
		}finally{f.close();}
	});
	it("redacts credential fragments echoed in metadata and reports oversized or unsupported input",async()=>{
		const f=fixture();try{
			const crafted=config();crafted.provider.gateway.name=CANARY.slice(4,20);f.put(join(f.home,".config/opencode/opencode.json"),crafted);
			f.put(join(f.home,".codex/config.toml"),"x".repeat(IMPORT_BYTES+1));
			f.put(join(f.home,".kimi-code/config.toml"),"value = 2026-01-01");
			const preview=await f.imports.preview({});assert.doesNotMatch(JSON.stringify(preview),new RegExp(CANARY.slice(4,20)));
			assert.equal(preview.entries[0].state,"unsupported");assert.ok(preview.sources.some(s=>s.tool==="codex"&&s.state==="tooLarge"));assert.ok(preview.sources.some(s=>s.tool==="kimi"&&s.state==="unsupported"));
			await assert.rejects(f.imports.save({scan:preview.scan,entry:preview.entries[0].handle,revision:preview.revision}),{said:{code:"import.unsupported",params:{}}});
		}finally{f.close();}
	});
	it("rejects extra fields, replaced scans and conflicts, without accumulating credential handles",async()=>{
		const f=fixture();try{
			f.put(join(f.home,".config/opencode/opencode.json"),config());
			await assert.rejects(f.imports.preview({path:"/anywhere"}),{said:{code:"provider.invalid",params:{}}});
			const old=await f.imports.preview({}),preview=await f.imports.preview({});
			await assert.rejects(f.imports.save({scan:old.scan,entry:old.entries[0].handle,revision:old.revision}),{said:{code:"import.expired",params:{}}});
			const body={scan:preview.scan,entry:preview.entries[0].handle,revision:preview.revision};
			await assert.rejects(f.imports.save({...body,key:CANARY}),{said:{code:"provider.invalid",params:{}}});
			for(let i=0;i<8;i++){await assert.rejects(f.imports.save({...body,revision:123}),{said:{code:"provider.invalid",params:{}}});assert.equal(f.providers.credentials.size,0);}
			f.put(join(f.agent,"models.json"),{providers:{other:{baseUrl:"http://127.0.0.1"}}});
			await assert.rejects(f.imports.save(body),{said:{code:"providers.conflict",params:{}}});assert.equal(f.providers.credentials.size,0);
		}finally{f.close();}
	});
	it("requires a separate credential handoff and a model when the source has neither",async()=>{
		const f=fixture();try{
			f.put(join(f.home,".codex/config.toml"),'[model_providers.x]\nbase_url="http://127.0.0.1:9/v1"');
			const preview=await f.imports.preview({}),entry=preview.entries[0],body={scan:preview.scan,entry:entry.handle,revision:preview.revision};
			assert.equal(entry.needsModel,true);await assert.rejects(f.imports.save(body),{said:{code:"import.model",params:{}}});
			await assert.rejects(f.imports.save({...body,model:"m"}),{said:{code:"import.key",params:{}}});
			const credential=f.providers.credential({key:CANARY});await f.imports.save({...body,model:"m",handle:credential.handle});
			assert.equal(f.providers.credentials.size,0);
		}finally{f.close();}
	});
});

describe("OpenCode's pinned live SQLite schema",()=>{
	it("reads committed WAL rows in a read-only transaction and rejects unknown migrations",async()=>{
		const f=fixture();let db:DatabaseSync|undefined;try{
			const file=join(f.home,".local/share/opencode/opencode.db");mkdirSync(dirname(file),{recursive:true});db=new DatabaseSync(file);
			db.exec("PRAGMA journal_mode=WAL; CREATE TABLE migration(id TEXT PRIMARY KEY,time_completed INTEGER NOT NULL); CREATE TABLE credential(id TEXT PRIMARY KEY, integration_id TEXT, label TEXT NOT NULL, value TEXT NOT NULL, connector_id TEXT, method_id TEXT, active INTEGER, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL)");
			for(const name of OPEN_CODE_MIGRATIONS)db.prepare("INSERT INTO migration VALUES(?,1)").run(name);
			db.prepare("INSERT INTO credential VALUES('1','anthropic','key',?,null,null,1,1,1)").run(JSON.stringify({type:"key",key:CANARY}));
			db.prepare("INSERT INTO credential VALUES('2','openai-codex','oauth',?,null,null,1,1,1)").run(JSON.stringify({type:"oauth",access:CANARY,refresh:CANARY,expires:1,methodID:"x"}));
			const before=readFileSync(file),wal=readFileSync(file+"-wal");
			const preview=await f.imports.preview({});assert.equal(preview.sources.find(s=>s.path===file)?.state,"read");
			assert.equal(preview.entries.find(e=>e.id==="anthropic")?.state,"ready");assert.equal(preview.entries.find(e=>e.id==="openai-codex")?.state,"login");assert.ok(!JSON.stringify(preview).includes(CANARY));
			assert.deepEqual(readFileSync(file),before);assert.deepEqual(readFileSync(file+"-wal"),wal);
			db.exec("ALTER TABLE credential ADD COLUMN future TEXT");assert.equal((await f.imports.preview({})).sources.find(s=>s.path===file)?.state,"unsupported");db.exec("ALTER TABLE credential DROP COLUMN future");
			db.exec("ALTER TABLE credential RENAME TO saved_credential; CREATE TABLE credential(id TEXT PRIMARY KEY, integration_id TEXT, label TEXT NOT NULL, value BLOB NOT NULL, connector_id TEXT, method_id TEXT, active INTEGER, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL); INSERT INTO credential SELECT * FROM saved_credential");
			assert.equal((await f.imports.preview({})).sources.find(s=>s.path===file)?.state,"unsupported");db.exec("DROP TABLE credential; ALTER TABLE saved_credential RENAME TO credential");
			db.prepare("INSERT INTO migration VALUES('future-version',1)").run();
			assert.equal((await f.imports.preview({})).sources.find(s=>s.path===file)?.state,"unsupported");
			db.close();db=undefined;assert.ok(!existsSync(file+"-wal"));assert.ok(!existsSync(file+"-shm"));
			assert.equal((await f.imports.preview({})).sources.find(s=>s.path===file)?.state,"unreadable");assert.ok(!existsSync(file+"-wal"));assert.ok(!existsSync(file+"-shm"));
		}finally{db?.close();f.close();}
	});
});

it("keeps database opening read-only and never enables extension loading or migration",()=>{
	const source=readFileSync(new URL("../gui/import-database-worker.ts",import.meta.url),"utf8");
	assert.match(source,/new DatabaseSync\(file,\{readOnly:true,timeout:100\}\)/);
	assert.doesNotMatch(source,/enableLoadExtension|loadExtension|db\.exec\("(?!BEGIN|ROLLBACK)/);
});

describe("private provider headers",()=>{
	it("escapes literal values, preserves omitted headers under the revision lock and validates their bounds",async()=>{
		const f=fixture();try{
			const definition:ProviderDefinition={name:"x",baseUrl:"http://127.0.0.1:9",api:"anthropic-messages",key:"stored",models:[{id:"m",contextWindow:42,images:false,reasoning:false}],headers:{"X-Private":header},authHeader:true};
			const first=await saveProvider(f.agent,{id:"x",definition,credential:CANARY,expected:(readModels(f.agent) as {revision:import("../extensions/shared/provider-store.ts").Revision}).revision});assert.ok(first.ok,JSON.stringify(first));
			const {headers,authHeader,...edited}=definition;void headers;void authHeader;
			assert.ok((await saveProvider(f.agent,{id:"x",definition:edited,expected:first.revision})).ok);
			const read=readModels(f.agent);assert.ok(!("refused"in read));assert.equal(read.content.providers?.x.authHeader,true);
			assert.equal((read.content.providers?.x.headers as Record<string,string>)["X-Private"],"$"+header.split("$").join("$$"));
			for(const bad of [{"Bad Header":"v"},{X:"a\nb"},{X:"x".repeat(16385)}] as Record<string,string>[])assert.deepEqual(await saveProvider(f.agent,{id:"x",definition:{...definition,headers:bad},expected:read.revision}),{ok:false,refused:"badDefinition"});
			assert.ok(!JSON.stringify(f.providers.list()).includes(header));
		}finally{f.close();}
	});
});
