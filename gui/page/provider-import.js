// Import is a deliberate scan, then a save of one server-held candidate. No source key reaches
// this module. A key the user enters travels only through the dedicated credential handoff.
import { api } from "/api.js";
import { make, set } from "/dom.js";
import { putText } from "/text.js";
import { onLanguageChange, said, t } from "/i18n.js";

const stateWords = () => ({ ready:t("import.ready"), keyNeeded:t("import.keyNeeded"), login:t("import.loginNeeded"), encrypted:t("import.encrypted"), unsupported:t("import.unsupported"), missing:t("import.missing"), unreadable:t("import.unreadable"), tooLarge:t("import.tooLarge"), read:t("import.read") });

/** Mount once; the owner includes controls() in its modal's focus loop. */
export function importPanel({ refresh, login }) {
	const element = make("div"), title = make("h3"), explanation = make("p"), scanButton = make("button", {type:"button"}), result = make("div"), message = make("p");
	element.append(title, explanation, scanButton, message, result);
	let preview, busy = false, controls = [scanButton], labels = [], resets = [], failure, success = false, savedResult, generation = 0;
	const drawWords = () => {
		putText(title,t("import.title")); putText(explanation,t("import.explanation")); putText(scanButton,t(busy ? "import.working" : "import.scan"));
		const resultWords=success?[t("import.saved"),...(savedResult?.warnings??[]).map(said),...(savedResult?.threads?.unrefreshed??[]).map(thread=>t("import.restart",{name:said(thread.name),reason:said(thread.why)}))].join("\n"):"";
		putText(message,failure ? failure.said ? said(failure.said) : failure.message : resultWords);
		for(const draw of labels) draw();
	};
	const label = (node, words) => { const draw = () => putText(node,words()); labels.push(draw); draw(); return node; };
	const run = async (operation) => {
		if(busy)return; busy=true; failure=undefined; success=false;
		const current=++generation, active=()=>current===generation;
		for(const control of controls)control.tagName!=="SUMMARY"&&set(control,"disabled",true); drawWords();
		try { await operation(active); } catch(error) { if(active())failure=error; }
		finally { if(active()){busy=false; for(const control of controls)control.tagName!=="SUMMARY"&&set(control,"disabled",false); drawWords();} }
	};
	const draw = () => {
		for(const reset of resets)reset();resets=[];
		result.replaceChildren();labels=[];controls=[scanButton];
		if(!preview)return;
		if(preview.entries.length===0)result.append(label(make("p"),()=>t("import.empty")));
		for(const entry of preview.entries){
			const row=make("div",{class:"provider-import-row"});
			row.append(make("h4",{},entry.name||entry.id),make("p",{},`${entry.tool} · ${entry.path??""}`));
			if(entry.credentialPath)row.append(label(make("p"),()=>t("import.credentialSource",{path:entry.credentialPath})));
			row.append(label(make("p"),()=>stateWords()[entry.state]??t("import.unsupported")));
			if(entry.baseUrl)row.append(make("p",{},entry.baseUrl));
			if(entry.models.length)row.append(make("p",{},entry.models.join(", ")));
			if(entry.headers.length)row.append(label(make("p"),()=>t("import.headers",{names:entry.headers.join(", ")})));
			if(entry.replaces)row.append(label(make("p"),()=>t("import.replaces")));
			result.append(row);
			if(entry.state==="unsupported")continue;
			if(entry.state==="login"){
				const connect=label(make("button",{type:"button"}),()=>t("import.login")); controls.push(connect); row.append(connect);
				connect.onclick=()=>void run(async(active)=>{await refresh();if(active())await login(entry.login);});continue;
			}
			let model,credential,handle;
			if(entry.needsModel){model=make("input",{maxlength:"256"});labels.push(()=>set(model,"aria-label",t("import.model")));row.append(model);controls.push(model);}
			if(entry.state==="keyNeeded"||entry.state==="encrypted"){
				credential=make("input",{type:"password",autocomplete:"off",maxlength:"16384"});labels.push(()=>set(credential,"aria-label",t("import.key")));row.append(credential);controls.push(credential);
			}
			const save=label(make("button",{type:"button"}),()=>t("import.save"));row.append(save);controls.push(save);
			let confirmed=false,questionShown=false,question,confirm;
			const clearQuestion=()=>{row.replaceChildren(...[...row.children].filter(child=>child!==question&&child!==confirm));controls=controls.filter(control=>control!==confirm);question=undefined;confirm=undefined;questionShown=false;};
			resets.push(()=>{if(credential)credential.value="";handle=undefined;confirmed=false;clearQuestion();});
			save.onclick=()=>void run(async(active)=>{
				if(credential?.value){let key=credential.value;credential.value="";try{const held=await (await api("providers/credential",{key})).json();if(!active())return;handle=held.handle;}finally{key="";}}
				const body={scan:preview.scan,entry:entry.handle,revision:preview.revision,...(handle?{handle}:{}),...(model?{model:model.value}:{}),...(confirmed?{keyInClear:true}:{})};
				try {
					const saved=await (await api("providers/import/save",body)).json();if(!active())return;preview.revision=saved.revision;preview.entries=preview.entries.filter(candidate=>candidate.handle!==entry.handle).map(candidate=>candidate.id===entry.id?{...candidate,replaces:true}:candidate);savedResult=saved;success=true;draw();await refresh(saved);if(active())scanButton.focus();
				} catch(error) {
					if(!active())return;
					if(error.status===428&&!confirmed&&!questionShown){
						questionShown=true;
						question=label(make("p"),()=>t("import.plainKey"));confirm=label(make("button",{type:"button"}),()=>t("import.confirmPlain"));row.append(question,confirm);controls.push(confirm);
						confirm.onclick=()=>{confirmed=true;clearQuestion();save.onclick();};
					} else if(error.code==="credential.unknown") handle=undefined;
					throw error;
				}
			});
		}
		const sources=make("details"),summary=label(make("summary"),()=>t("import.sources"));sources.append(summary);controls.push(summary);
		for(const source of preview.sources)sources.append(label(make("p"),()=>`${source.tool} · ${source.path??""} · ${stateWords()[source.state]??t("import.unsupported")}`));
		result.append(sources);drawWords();
	};
	scanButton.onclick=()=>void run(async(active)=>{preview=undefined;draw();const next=await (await api("providers/import/preview")).json();if(!active())return;preview=next;draw();});
	onLanguageChange(drawWords);drawWords();
	// An already submitted save may finish on the server. Closing suppresses its late UI work,
	// and a late credential handoff can never trigger a subsequent save.
	const close=()=>{generation++;busy=false;for(const reset of resets)reset();failure=undefined;success=false;savedResult=undefined;for(const control of controls)control.tagName!=="SUMMARY"&&set(control,"disabled",false);drawWords();};
	return {element,controls:()=>controls.filter(control=>!control.disabled),close};
}
