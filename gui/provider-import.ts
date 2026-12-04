/** Explicit, bounded provider import. Nothing is written by a scan and no credential is returned. */
import { randomBytes } from "node:crypto";
import { isAbsolute, join, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import { folderReader, readRegularFile, withNoLeaseWait } from "../extensions/shared/regular-file.ts";
import { isPlainEndpoint, type Revision } from "../extensions/shared/provider-store.ts";
import { claudeConfig, codexAuth, codexConfig, kimiConfig, openCodeAuth, openCodeConfig, openCodeRows, zcodeConfig, type ImportCandidate, type ImportTool } from "./import-formats.ts";
import { jsonConfig, record, tomlConfig, type Table } from "./import-text.ts";
import { GuiError } from "./protocol.ts";
import { Providers } from "./providers.ts";

export const IMPORT_BYTES = 2 << 20;
export const IMPORT_TOTAL_BYTES = 8 << 20;
export const IMPORT_SECRET_CHARS = 256 << 10;
export const IMPORT_ENTRIES = 128;
export const IMPORT_MS = 10 * 60_000;
type Format = "openConfig" | "openAuth" | "openDb" | "codex" | "codexAuth" | "kimi" | "claude" | "zcode" | "zcodeCredentials";
interface Source { tool: ImportTool; path: string; format: Format; state?: "tooLarge" }
interface Held { candidate: ImportCandidate; busy: boolean }
export interface ImportPreview { scan: string; expires: number; revision: unknown; sources: {tool:ImportTool;path:string|null;state:string}[]; entries: Record<string,unknown>[] }
const absolute = (value: string | undefined, otherwise: string): string => value !== undefined && isAbsolute(value) ? value : otherwise;

/** Fixed candidates and a bounded listing of profile/database names, never a recursive home scan. */
export function importSources(env: NodeJS.ProcessEnv, cwd: string): Source[] {
	if (env.HOME === undefined || !isAbsolute(env.HOME)) throw new GuiError(400,"import.home");
	const home = env.HOME, data = absolute(env.XDG_DATA_HOME,join(home,".local","share")), config = absolute(env.XDG_CONFIG_HOME,join(home,".config"));
	const claude = absolute(env.CLAUDE_CONFIG_DIR,join(home,".claude")), codex = absolute(env.CODEX_HOME,join(home,".codex"));
	const kimi = absolute(env.KIMI_CODE_HOME,join(home,".kimi-code")), zcode = join(absolute(env.ZCODE_DATA_BASE_DIR,home),".zcode","v2");
	const sources: Source[] = [];
	const add = (tool:ImportTool,path:string,format:Format) => { if (!sources.some(s=>s.path===path)) sources.push({tool,path,format}); };
	for (const name of ["config.json","opencode.json","opencode.jsonc"]) add("opencode",join(config,"opencode",name),"openConfig");
	if (env.OPENCODE_CONFIG !== undefined) add("opencode",resolve(cwd,env.OPENCODE_CONFIG),"openConfig");
	if (env.OPENCODE_CONFIG_DIR !== undefined) for (const name of ["config.json","opencode.json","opencode.jsonc"]) add("opencode",resolve(cwd,env.OPENCODE_CONFIG_DIR,name),"openConfig");
	for (const name of ["opencode.json","opencode.jsonc"]) add("opencode",join(cwd,name),"openConfig");
	add("opencode",join(data,"opencode","auth.json"),"openAuth");
	if (env.OPENCODE_DB!==":memory:") add("opencode",resolve(data,"opencode",env.OPENCODE_DB??"opencode.db"),"openDb");
	add("codex",join(codex,"config.toml"),"codex");
	add("codex",join(codex,"auth.json"),"codexAuth");
	add("kimi",join(kimi,"config.toml"),"kimi");
	add("kimi",join(absolute(env.KIMI_SHARE_DIR,join(home,".kimi")),"config.toml"),"kimi");
	add("claude",join(claude,"settings.json"),"claude");
	for (const name of ["settings.json","settings.local.json"]) add("claude",join(cwd,".claude",name),"claude");
	add("zcode",absolute(env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE,join(zcode,"provider_config.json")),"zcode");
	add("zcode",absolute(env.ZCODE_CREDENTIALS_FILE,join(zcode,"credentials.json")),"zcodeCredentials");
	for (const [directory,tool,pattern,format] of [[codex,"codex",/\.config\.toml$/,"codex"],[join(data,"opencode"),"opencode",/^opencode-[A-Za-z0-9._-]+\.db$/,"openDb"]] as const) {
		try {
			const reader=folderReader(directory),names:string[]=[];let count=0;
			try{for(let entry=reader.next();entry!==null;entry=reader.next()){if(++count>4096)break;const name=entry.name.toString("utf8");if(Buffer.from(name).equals(entry.name)&&pattern.test(name))names.push(name);}}finally{reader.close();}
			if(count>4096||names.length>32)sources.push({tool,path:directory,format,state:"tooLarge"});
			for(const name of names.sort().slice(0,32))add(tool,join(directory,name),format);
		} catch { /* Missing/unreadable optional directory: the fixed file reports it. */ }
	}
	return sources;
}
/** Collect all secret-like leaves before projecting metadata, including OAuth fields never imported. */
function secretsOf(value: unknown): string[] {
	const result: string[]=[]; const stack: {value:unknown;secret:boolean;depth:number}[]=[{value,secret:false,depth:0}]; let count=0;
	while(stack.length){const next=stack.pop()!; if(++count>20000||next.depth>32) throw new Error("unsupported depth"); if(typeof next.value==="string"){if(next.secret&&next.value!=="") result.push(next.value);} else if(next.value!==null&&typeof next.value==="object") for(const [name,child] of Object.entries(next.value)) stack.push({value:child,secret:next.secret||/(?:key|token|secret|password|authorization|cookie|headers)/i.test(name)||name==="access"||name==="refresh",depth:next.depth+1});}
	return result;
}
/** Fixed-length fingerprints also remove an echoed fragment of a credential from metadata. */
function redactor(secrets: string[]): (value:string)=>string|null {
	const fragments=new Set<string>(),short:string[]=[];
	for(const secret of secrets){if(secret.length<12)short.push(secret);else for(let i=0;i+12<=secret.length;i++)fragments.add(secret.slice(i,i+12));}
	return value=>{if(short.some(secret=>value.includes(secret)))return null;for(let i=0;i+12<=value.length;i++)if(fragments.has(value.slice(i,i+12)))return null;return value;};
}
function database(file:string,signal:AbortSignal):Promise<{state:string;rows?:Table[]}> {
	return new Promise(resolve=>{
		if(signal.aborted){resolve({state:"unreadable"});return;}
		const worker=new Worker(new URL("./import-database-worker.ts",import.meta.url),{workerData:{file},resourceLimits:{maxOldGenerationSizeMb:96},stdout:true,stderr:true});
		worker.stdout.resume();worker.stderr.resume();
		let done=false;const finish=(value:{state:string;rows?:Table[]})=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener("abort",aborted);void worker.terminate();resolve(value);};
		const aborted=()=>finish({state:"unreadable"});
		const timer=setTimeout(()=>finish({state:"unreadable"}),5000);
		signal.addEventListener("abort",aborted,{once:true});
		worker.once("message",value=>finish(record(value)&&typeof value.state==="string"?value as {state:string;rows?:Table[]}:{state:"unreadable"}));
		worker.once("error",()=>finish({state:"unreadable"}));worker.once("exit",()=>finish({state:"unreadable"}));
	});
}

export class ProviderImports {
	private providers:Providers;
	private env:NodeJS.ProcessEnv;
	private cwd:string;
	private scan="";
	private expires=0;
	private entries=new Map<string,Held>();
	private generation=0;
	private readAbort=new AbortController();
	private credentialSnapshot=new Map<string,Revision>();
	private timer?:ReturnType<typeof setTimeout>;
	constructor(options:{providers:Providers;env:NodeJS.ProcessEnv;cwd:string}){this.providers=options.providers;this.env={...options.env};this.cwd=options.cwd;}
	/** One snapshot per GUI instance. A new scan invalidates old handles; overlap never restores them. */
	async preview(data:Table):Promise<ImportPreview>{
		if(Object.keys(data).length!==0)throw new GuiError(400,"provider.invalid");
		this.close();const generation=this.generation;
		const signal=this.readAbort.signal,current=()=>{if(generation!==this.generation)throw new GuiError(409,"import.expired");};
		const entries=new Map<string,Held>(),publicEntries:Record<string,unknown>[]=[];
		const listing=this.providers.list(),known=new Set([...(listing.custom as {id:string}[]),...(listing.builtin as {id:string}[])].map(p=>p.id));
		const credentialSnapshot=this.providers.importCredentials(),custom=new Set((listing.custom as {id:string}[]).map(p=>p.id));
		const sources:ImportPreview["sources"]=[];const secrets:string[]=[];let total=0,secretChars=0,overLimit=false;
		const collect=(value:unknown)=>{const values=secretsOf(value);secretChars+=values.reduce((sum,value)=>sum+value.length,0);if(secretChars>IMPORT_SECRET_CHARS){overLimit=true;throw new Error("too large");}secrets.push(...values);};
		for(const source of importSources(this.env,this.cwd)){
			current();
			if(source.state!==undefined){sources.push({tool:source.tool,path:source.path,state:source.state});continue;}
			let found:ImportCandidate[]=[];let state="read";
			try {
				if(source.format==="openDb"){
					const read=await database(source.path,signal);state=read.state;
					if(read.rows!==undefined){total+=Buffer.byteLength(JSON.stringify(read.rows));if(total>IMPORT_TOTAL_BYTES){overLimit=true;throw new Error("too large");}for(const row of read.rows)collect(JSON.parse(String(row.value)));found=openCodeRows(read.rows);}
				}else{
					const read=withNoLeaseWait(()=>readRegularFile(source.path,IMPORT_BYTES));
					if(!("text"in read)){state="missing"in read?"missing":read.problem==="too large"?"tooLarge":"unreadable";}
					else{
						total+=Buffer.byteLength(read.text);if(total>IMPORT_TOTAL_BYTES){sources.push({tool:source.tool,path:null,state:"tooLarge"});break;}
						const parsed=source.format==="codex"||source.format==="kimi"?tomlConfig(read.text):jsonConfig(read.text);collect(parsed);
						if(source.format==="zcodeCredentials")state=read.text.includes("enc:v2:")||read.text.includes("enc:v1:")?"encrypted":"unsupported";
						else found=({openConfig:openCodeConfig,openAuth:openCodeAuth,codex:codexConfig,codexAuth:codexAuth,kimi:kimiConfig,claude:claudeConfig,zcode:zcodeConfig} as Record<string,(v:Table)=>ImportCandidate[]>)[source.format](parsed);
					}
				}
			}catch{state=overLimit?"tooLarge":"unsupported";}
			sources.push({tool:source.tool,path:source.path,state});
			if(overLimit){for(const source of sources)source.path=null;entries.clear();publicEntries.length=0;break;}
			for(const candidate of found){
				// OpenCode keeps a custom provider's key apart from its definition. Join only by
				// exact normalized id, and show both source paths; explicit inline keys win.
				if((source.format==="openAuth"||source.format==="openDb")&&candidate.key!==undefined){
					let joined=false;
					for(const entry of [...publicEntries]){
						const target=entries.get(String(entry.handle))!.candidate;
						if(entry.tool==="opencode"&&target.id===candidate.id&&target.definition!==undefined&&target.key===undefined&&target.state!=="unsupported"){
							if(entries.size>=IMPORT_ENTRIES){sources[sources.length-1].state="tooLarge";break;}
							const combined={...structuredClone(target),key:candidate.key,state:"ready" as const},handle=randomBytes(18).toString("base64url");entries.set(handle,{candidate:combined,busy:false});publicEntries.push({...entry,handle,state:"ready",credentialPath:source.path});joined=true;
						}
					}
					if(!known.has(candidate.id)){if(joined)continue;candidate.state="unsupported";}
				}
				if(entries.size>=IMPORT_ENTRIES){sources[sources.length-1].state="tooLarge";break;}
				const id=randomBytes(18).toString("base64url");entries.set(id,{candidate,busy:false});publicEntries.push({handle:id,tool:source.tool,path:source.path,credentialPath:null,id:candidate.id,name:candidate.name,state:candidate.state,login:candidate.login??null,baseUrl:candidate.definition?.baseUrl??null,models:candidate.definition?.models.map(m=>m.id)??[],headers:Object.keys(candidate.definition?.headers??{}),needsModel:candidate.definition!==undefined&&candidate.definition.models.length===0});
			}
		}
		current();
		const safe=redactor(secrets);
		for(const source of sources)source.path=source.path===null?null:safe(source.path);
		for(const entry of publicEntries){
			const held=entries.get(String(entry.handle))!;
			if(held.candidate.definition===undefined&&custom.has(held.candidate.id)){entry.state="unsupported";held.candidate.state="unsupported";}
			if(typeof entry.baseUrl==="string"&&!isPlainEndpoint(entry.baseUrl)){entry.baseUrl=null;entry.state="unsupported";held.candidate.state="unsupported";}
			for(const field of ["path","credentialPath","id","name","baseUrl","login"]){const value=entry[field];if(typeof value==="string"&&safe(value)===null){entry[field]=field==="id"||field==="name"?"":null;entry.state="unsupported";held.candidate.state="unsupported";}}
			for(const field of ["models","headers"]){const values=entry[field] as string[];if(values.some(value=>safe(value)===null)){entry[field]=[];entry.state="unsupported";held.candidate.state="unsupported";}}
		}
		const existing=new Set([...custom,...credentialSnapshot.keys()]);
		for(const entry of publicEntries)entry.replaces=existing.has(String(entry.id));
		this.scan=randomBytes(24).toString("base64url");this.entries=entries;this.credentialSnapshot=credentialSnapshot;this.expires=Date.now()+IMPORT_MS;this.timer=setTimeout(()=>this.close(),IMPORT_MS);this.timer.unref();
		return {scan:this.scan,expires:this.expires,revision:listing.revision,sources,entries:publicEntries};
	}
	/** Save exactly the reviewed candidate snapshot; no page-supplied path/definition/key is accepted. */
	async save(data:Table):Promise<{revision:Revision;replaced:boolean;warnings:unknown[]}>{
		if(!["scan","entry","revision"].every(k=>Object.hasOwn(data,k))||Object.keys(data).some(k=>!["scan","entry","revision","handle","model","keyInClear"].includes(k)))throw new GuiError(400,"provider.invalid");
		const held=typeof data.entry==="string"?this.entries.get(data.entry):undefined;
		if(data.scan!==this.scan||Date.now()>=this.expires||held===undefined)throw new GuiError(409,"import.expired");
		if(held.busy)throw new GuiError(409,"import.busy");
		if(held.candidate.state==="unsupported"||held.candidate.state==="login")throw new GuiError(400,"import.unsupported");
		if(data.handle!==undefined&&typeof data.handle!=="string")throw new GuiError(400,"provider.invalid");
		const candidate=held.candidate;const definition=candidate.definition===undefined?undefined:structuredClone(candidate.definition);
		if(definition!==undefined){definition.headers??={};definition.authHeader??=false;}
		if(definition!==undefined&&definition.models.length===0){if(typeof data.model!=="string"||data.model.trim()==="")throw new GuiError(400,"import.model");definition.models=[{id:data.model,contextWindow:128000,reasoning:false,images:false}];}
		else if(data.model!==undefined)throw new GuiError(400,"provider.invalid");
		if(candidate.key===undefined&&data.handle===undefined)throw new GuiError(400,"import.key");
		held.busy=true;let generated:string|undefined;
		try{
			const handle=data.handle??(generated=this.providers.credentials.put(candidate.key!).handle);
			const saved=await this.providers.save({id:candidate.id,revision:data.revision,handle,...(data.keyInClear===undefined?{}:{keyInClear:data.keyInClear})},definition,{credential:this.credentialSnapshot.get(candidate.id)??"missing"});
			this.entries.delete(data.entry as string);candidate.key=undefined;return saved;
		}finally{if(generated!==undefined)this.providers.credentials.forget(generated);held.busy=false;}
	}
	close():void{this.readAbort.abort();this.readAbort=new AbortController();this.generation++;clearTimeout(this.timer);for(const held of this.entries.values())held.candidate.key=undefined;this.entries.clear();this.credentialSnapshot.clear();this.scan="";this.expires=0;}
}
