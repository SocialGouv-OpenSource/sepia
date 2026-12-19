/** Host-only model policy for one strict session. Public catalogs are descriptions;
 * the broker enforces account and grant authority again on every request and while
 * provider work is active. Worker transcript entries are never permission input.
 */
import type { Api, Model, ModelAuth } from "@earendil-works/pi-ai";
import { authorityFingerprint, leaseAllowed, leaseOf, type GrantLease } from "../extensions/shared/agent-grants.ts";
import { defaultClassifierOf } from "../extensions/shared/classifier-defaults.ts";
import { readProfiles, type Profile, type ThinkingLevel } from "../extensions/shared/profiles.ts";
import { readHarness } from "../extensions/shared/harness.ts";
import { workerConfiguration } from "./worker-config.ts";
import { providerAdapter, type ProviderAuthority } from "./provider-process.ts";
import type { ModelAdapter, ModelOperation } from "./model-channel.ts";
import { StoredModelAuth } from "./stored-model-auth.ts";

export interface SessionModelChoice {
 readonly model: Model<Api>;
 readonly auth: StoredModelAuth;
 readonly profile: Profile | null;
 readonly thinking?: ThinkingLevel;
 readonly configuredHeaders?: Record<string,string>;
 readonly grant?: GrantLease;
 readonly live?: () => boolean;
}
const refused = (): never => { throw new Error("SEPIA_SESSION_MODEL_REFUSED"); };
const reference = (model: Model<Api>): string => model.provider + "/" + model.id;
/** Match the pinned SDK's model/header resolution before calculating an existing
 * grant fingerprint. Custom headers are resolved auth, not catalog model fields. */
export function resolvedModelAuth(model:Model<Api>,auth:ModelAuth,configuredHeaders?:Record<string,string>):ModelAuth {
 let headers=auth.headers;
 for(const source of [model.headers,configuredHeaders]) {
  if(!source)continue;
  headers={...headers};
  for(const [name,value] of Object.entries(source)) {
   for(const old of Object.keys(headers))if(old.toLowerCase()===name.toLowerCase())delete headers[old];
   headers[name]=value;
  }
 }
 return {...auth,...(headers?{headers}:{})};
}
export function sessionModels(options: {
 agent: string; project: string; session: string;
 primary: SessionModelChoice; classifier?: SessionModelChoice; classifierRef?: string; delegates?: readonly SessionModelChoice[];
 native: { program: string; cgroup: string };
 adapter?: (authority: ProviderAuthority) => ModelAdapter;
}) {
 const { agent, project, session } = options;
 if (!project.startsWith("/") || !/^[a-f0-9-]{36}$/.test(session) || options.primary.grant !== undefined) return refused();
 const native = { ...options.native };
 const buildAdapter = options.adapter ?? ((authority: ProviderAuthority) => providerAdapter(authority, undefined, native));
 const classifier=options.classifier;
 if(classifier&&(classifier.grant!==undefined||reference(classifier.model)!==(options.classifierRef??options.primary.profile?.classifier??defaultClassifierOf(options.primary.model.provider))))return refused();
 const privileged=classifier?2:1;
 const choices = [options.primary, ...(classifier?[classifier]:[]), ...(options.delegates ?? [])].map(choice => ({
  model: structuredClone(choice.model), profile: structuredClone(choice.profile), thinking: choice.thinking,
  auth: choice.auth, configuredHeaders:structuredClone(choice.configuredHeaders), live: choice.live, grant: choice.grant === undefined ? undefined : leaseOf(structuredClone(choice.grant)),
 }));
 const configuration = workerConfiguration(choices.map(c => c.model), reference(choices[0]!.model));
 const harness = readHarness(agent);
 if (harness) configuration.settings = JSON.stringify({ ...JSON.parse(configuration.settings), sepiaHarness: harness });
 if (choices.some((c, i) => !(c.auth instanceof StoredModelAuth) || i >= privileged && (!c.grant || c.grant.project !== project || c.grant.session !== session))) return refused();
 let revoked = false;
 const active = new Set<AbortController>();
 const adapters = new Map<string, ModelAdapter>();
 for (const [index, choice] of choices.entries()) {
  const name = reference(choice.model);
  const eligible = (authority = choice.grant?.target): boolean => {
   try {
    if (revoked || !choice.auth.live() || choice.live&&!choice.live()) return false;
    if (index < privileged) return true;
    return authority !== undefined && leaseAllowed(agent, choice.grant!, authority, readProfiles(agent).profiles);
   } catch { return false; }
  };
  if (!eligible()) return refused();
  adapters.set(name, (request, incoming, current): ModelOperation => {
   if (incoming.aborted || request.model !== name || !eligible()) return refused();
   const cancel = new AbortController(); active.add(cancel);
   const abort = () => cancel.abort(); incoming.addEventListener("abort", abort, { once: true }); if (incoming.aborted) abort();
   let target = choice.grant?.target;
   const timer = setInterval(() => { if (!eligible(target)) cancel.abort(); }, 100); timer.unref();
   const start = (async () => {
    const auth = resolvedModelAuth(choice.model,await choice.auth.resolve(AbortSignal.any([cancel.signal, AbortSignal.timeout(10000)])),choice.configuredHeaders);
    const actual = { profile: choice.profile, provider: choice.model.provider, model: name,
     authority: authorityFingerprint(choice.model.provider, choice.model.baseUrl, { ok: true, ...auth }, choice.model.headers) };
    target = actual;
    if (cancel.signal.aborted || !eligible(actual)) return refused();
    if(auth.headers&&Object.values(auth.headers).some(value=>typeof value!=="string"))return refused();
    const authority: ProviderAuthority = { model: { ...choice.model, baseUrl: auth.baseUrl ?? choice.model.baseUrl, headers: auth.headers as Record<string,string>|undefined }, apiKey: auth.apiKey!, reasoning: choice.thinking === "off" ? undefined : choice.thinking };
    const adapter = buildAdapter(authority);
    return adapter(request, cancel.signal, () => eligible(actual) && (current?.() ?? true));
   })();
   const settled = (async () => {
    try { const operation = await start; await operation.settled; if(cancel.signal.aborted)return refused(); }
    finally { await choice.auth.settled(); clearInterval(timer); incoming.removeEventListener("abort", abort); active.delete(cancel); }
   })();
   void settled.catch(() => {});
   return { settled, events: (async function* () {
    let finished=false;
    try { const operation = await start; yield* operation.events; finished=true; }
    catch { return refused(); }
    finally { if(!finished)cancel.abort(); }
   })() };
  });
 }
 return {
  valid:()=>!revoked&&choices.slice(0,privileged).every(c=>c.auth.live()&&(!c.live||c.live())),
  configuration, models: adapters as ReadonlyMap<string, ModelAdapter>, maxTokens: Math.max(...choices.map(c => c.model.maxTokens)),
  revoke: () => { if (revoked) return; revoked = true; for (const controller of active) controller.abort(); },
 };
}
