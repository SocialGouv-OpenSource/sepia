import assert from "node:assert/strict";
import { it } from "node:test";
import { page, type ElementDouble } from "./fixtures/gui-page.ts";

const within=(node:ElementDouble):ElementDouble[]=>[node,...node.children.flatMap(within)];
const until=async(test:()=>boolean)=>{for(let i=0;i<100&&!test();i++)await new Promise(r=>setTimeout(r,10));assert.ok(test(),"page settled");};
type Panel={element:ElementDouble;controls:()=>ElementDouble[];close:()=>void};
type ImportModule={importPanel(options:{refresh:()=>Promise<void>;login:(provider:string)=>Promise<void>}):Panel};

it("imports only after a click and confirmation, keeps keys out of the preview and clears a typed key before handoff",async()=>{
	const requests:{route:string;body:Record<string,unknown>}[]=[];let refreshes=0,saves=0;
	const preview={scan:"snapshot",revision:"rev1",entries:[{handle:"candidate",tool:"codex",path:"/synthetic/config.toml",id:"gateway",name:"Gateway",state:"keyNeeded",login:null,baseUrl:"http://example.test/v1",models:[],headers:["X-Private"],needsModel:true,replaces:true}],sources:[]};
	const p=await page("",(route,body)=>{
		requests.push({route,body:body as Record<string,unknown>});
		if(route==="/api/providers/import/preview")return {status:200,body:preview};
		if(route==="/api/providers/credential")return {status:200,body:{handle:"held",expires:123,uses:8}};
		if(route==="/api/providers/import/save"){saves++;return saves===1?{status:428,body:{error:"destination.keyInClear",params:{}}}:{status:200,body:{revision:"rev2",threads:{refreshed:0,unrefreshed:[]}}};}
		return {status:200,body:{}};
	});
	const module=await p.module("provider-import.js") as ImportModule;
	const panel=module.importPanel({refresh:async()=>{refreshes++;},login:async()=>{}});
	assert.equal(requests.length,0);panel.controls()[0].onclick?.();
	await until(()=>within(panel.element).some(node=>node.localName==="input"));
	const inputs=within(panel.element).filter(node=>node.localName==="input"),key=inputs.find(node=>node.getAttribute("type")==="password")!,model=inputs.find(node=>node!==key)!;
	assert.ok(key);assert.equal(key.getAttribute("autocomplete"),"off");key.value="synthetic-typed-canary";model.value="model-one";
	const language=await p.module("i18n.js") as {speak(choice:string):void};language.speak("en");assert.equal(key.value,"synthetic-typed-canary");
	const save=panel.controls().find(node=>node.localName==="button"&&node.textContent==="Import this provider")!;save.onclick?.();
	await until(()=>saves===1);assert.equal(key.value,"");assert.equal(refreshes,0);
	assert.deepEqual(requests.find(request=>request.route.endsWith("/save"))?.body,{scan:"snapshot",entry:"candidate",revision:"rev1",handle:"held",model:"model-one"});
	const confirm=panel.controls().find(node=>node.textContent==="Allow and import")!;assert.ok(confirm);confirm.onclick?.();
	await until(()=>refreshes===1);assert.equal(saves,2);
	assert.equal(requests.filter(request=>request.route.endsWith("/credential")).length,1);
	assert.equal(requests.filter(request=>request.route.endsWith("/save"))[1].body.keyInClear,true);
	assert.ok(!panel.element.textContent.includes("synthetic-typed-canary"));
	assert.equal(within(panel.element).filter(node=>node.localName==="input").length,0);
});

it("offers a new Sepia login for a detected subscription and never attempts a credential import",async()=>{
	const calls:string[]=[];
	const p=await page("",(route)=>{calls.push(route);return {status:200,body:{scan:"s",revision:"r",sources:[],entries:[{handle:"c",tool:"codex",path:"/synthetic/auth.json",id:"openai-codex",name:"OpenAI",state:"login",login:"openai-codex",baseUrl:null,models:[],headers:[],needsModel:false,replaces:false}]}};});
	let logged="",refreshed=false;
	const module=await p.module("provider-import.js") as ImportModule;
	const panel=module.importPanel({refresh:async()=>{refreshed=true;},login:async(provider)=>{assert.ok(refreshed);logged=provider;}});
	panel.controls()[0].onclick?.();await until(()=>panel.controls().filter(node=>node.localName==="button").length===2);
	panel.controls().filter(node=>node.localName==="button")[1].onclick?.();await until(()=>logged!=="");
	assert.equal(logged,"openai-codex");assert.deepEqual(calls,["/api/providers/import/preview"]);
});

it("clears typed import keys and confirmation consent on close while keeping nonsecret model input",async()=>{
	const bodies:Record<string,unknown>[]=[];
	const p=await page("",(route,body)=>{
		if(route.endsWith("/preview"))return {status:200,body:{scan:"s",revision:"r",sources:[],entries:[{handle:"c",tool:"codex",id:"gateway",state:"keyNeeded",models:[],headers:[],needsModel:true}]}};
		if(route.endsWith("/credential"))return {status:200,body:{handle:"private-held"}};
		bodies.push(body as Record<string,unknown>);return {status:428,body:{error:"destination.keyInClear",params:{}}};
	});
	const panel=(await p.module("provider-import.js") as ImportModule).importPanel({refresh:async()=>{},login:async()=>{}});
	(await p.module("i18n.js") as {speak(choice:string):void}).speak("en");
	panel.controls()[0].onclick?.();await until(()=>within(panel.element).some(node=>node.getAttribute("type")==="password"));
	const key=within(panel.element).find(node=>node.getAttribute("type")==="password")!, model=within(panel.element).find(node=>node.localName==="input"&&node!==key)!;
	key.value="synthetic-close-key";model.value="model-preserved";panel.close();assert.equal(key.value,"");assert.equal(model.value,"model-preserved");
	const save=panel.controls().find(node=>node.textContent==="Import this provider")!;key.value="synthetic-next-key";save.onclick?.();
	await until(()=>panel.controls().some(node=>node.textContent==="Allow and import"));panel.close();
	assert.ok(!panel.controls().some(node=>node.textContent==="Allow and import"));save.onclick?.();await until(()=>bodies.length===2);
	assert.equal(bodies[0].handle,"private-held");assert.equal(bodies[1].handle,undefined);assert.equal(bodies[1].keyInClear,undefined);
});

it("suppresses a late credential response after close and permits a fresh import attempt",async()=>{
	let release:(value:{status:number;body:unknown})=>void=()=>{};let handed=0,saved=0;
	const p=await page("",route=>{
		if(route.endsWith("/preview"))return {status:200,body:{scan:"s",revision:"r",sources:[],entries:[{handle:"c",tool:"codex",id:"gateway",state:"keyNeeded",models:[],headers:[]}]}};
		if(route.endsWith("/credential")){handed++;return handed===1?new Promise(resolve=>{release=resolve;}):{status:200,body:{handle:"fresh"}};}
		saved++;return {status:200,body:{revision:"next"}};
	});
	let refreshes=0;const panel=(await p.module("provider-import.js") as ImportModule).importPanel({refresh:async()=>{refreshes++;},login:async()=>{}});
	(await p.module("i18n.js") as {speak(choice:string):void}).speak("en");
	panel.controls()[0].onclick?.();await until(()=>within(panel.element).some(node=>node.getAttribute("type")==="password"));
	const key=within(panel.element).find(node=>node.getAttribute("type")==="password")!,save=panel.controls().find(node=>node.textContent==="Import this provider")!;
	key.value="synthetic-late-key";save.onclick?.();await until(()=>handed===1);panel.close();release({status:200,body:{handle:"late"}});
	await new Promise(resolve=>setTimeout(resolve,30));assert.equal(saved,0);assert.equal(refreshes,0);assert.equal(key.value,"");
	key.value="synthetic-new-key";save.onclick?.();await until(()=>saved===1&&refreshes===1);assert.equal(handed,2);
});

it("does not revive a late save confirmation or refresh hidden import controls",async()=>{
	for(const status of [200,428]){
		let release:(value:{status:number;body:unknown})=>void=()=>{},saving=false,refreshes=0;
		const p=await page("",route=>route.endsWith("/preview")?{status:200,body:{scan:"s",revision:"r",sources:[],entries:[{handle:"c",tool:"codex",id:"openai",state:"ready",models:[],headers:[]}]}}:new Promise(resolve=>{saving=true;release=resolve;}));
		const panel=(await p.module("provider-import.js") as ImportModule).importPanel({refresh:async()=>{refreshes++;},login:async()=>{}});
		(await p.module("i18n.js") as {speak(choice:string):void}).speak("en");
		panel.controls()[0].onclick?.();await until(()=>panel.controls().some(node=>node.textContent==="Import this provider"));
		panel.controls().find(node=>node.textContent==="Import this provider")!.onclick?.();await until(()=>saving);panel.close();release({status,body:status===200?{revision:"next"}:{error:"destination.keyInClear",params:{}}});
		await new Promise(resolve=>setTimeout(resolve,30));assert.equal(refreshes,0);assert.ok(!panel.controls().some(node=>node.textContent==="Allow and import"));assert.ok(panel.controls().some(node=>node.textContent==="Import this provider"));
	}
});
