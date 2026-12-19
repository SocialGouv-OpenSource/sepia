import { strictWorker, strictCall, strictParent, strictPrepare, strictBootstrap } from "../shared/strict-control.ts";
import { text as p, joined, render } from "../shared/presentation.ts";
/** One authorization boundary for every subagent start and each later use of its mailbox. */
import { randomUUID } from "node:crypto";
import { getAgentDir, resolveCliModel, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Api, Model } from "@earendil-works/pi-ai";
import { ask, notify } from "../shared/dialogs.ts";
import { isSubagent } from "../shared/env.ts";
import type { SessionState } from "../shared/state.ts";
import { physicalPath } from "../permissions/paths.ts";
import { readProfiles, sameProfile, type Profile, type ThinkingLevel } from "../shared/profiles.ts";
import { approveGrant, authorityFingerprint, ENV_AGENT_GRANT, findGrant, GrantError, GRANT_ENTRY, GRANTS_STATUS, leaseAllowed, leaseOf, listGrants, privateGrant, readLease, setGrantActive, type GrantLease, type GrantTarget, type GrantView, publishLease, removeLease } from "../shared/agent-grants.ts";

/** pi's exported resolver reads exactly these two methods (pi 1.5.2 model-resolver.js:315).
 * Adapt its registry facade instead of maintaining another fuzzy/provider resolution algorithm. */
export function resolveAgentModel(ctx: Pick<ExtensionContext, "modelRegistry">, text: string, thinking?: ThinkingLevel): { model: Model<Api>; thinking?: ThinkingLevel } {
 const registry = ctx.modelRegistry;
 const facade = { getModels: () => registry.getAll(), hasConfiguredAuth: (provider: string) => registry.getAll().some((m) => m.provider === provider && registry.hasConfiguredAuth(m)) };
 const answer = resolveCliModel({ cliModel: text, cliThinking: thinking, modelRuntime: facade as unknown as Parameters<typeof resolveCliModel>[0]["modelRuntime"] });
 if (!answer.model || answer.error) throw new GrantError("unavailable");
 return { model: answer.model, thinking: answer.thinkingLevel };
}
const canonical = (model: Model<Api>): string => `${model.provider}/${model.id}`;
export async function resolvedTarget(ctx: Pick<ExtensionContext, "modelRegistry">, model: Model<Api>, profile: Profile | null): Promise<GrantTarget> {
 // Apply profile constraints to fresh starts and persisted leases/regrants alike.
 if (profile && model.provider !== profile.provider) throw new GrantError("unavailable");
 if (profile?.model && canonical(resolveAgentModel(ctx, `${profile.provider}/${profile.model}`).model) !== canonical(model)) throw new GrantError("unavailable");
 let auth: unknown; try { auth = await ctx.modelRegistry.getApiKeyAndHeaders(model); } catch { throw new GrantError("unavailable"); }
 return { profile, provider: model.provider, model: canonical(model), authority: authorityFingerprint(model.provider, model.baseUrl, auth, model.headers) };
}
/** An immutable bootstrap value, consumed once before any shell/tool can inherit it. */
function inheritedLease(): GrantLease | undefined {
 const key = Symbol.for("sepia.agentGrantBootstrap");
 const holder = globalThis as { [key: symbol]: { lease?: GrantLease } | undefined };
 if (process.env[ENV_AGENT_GRANT] !== undefined) {
  const raw = process.env[ENV_AGENT_GRANT]; delete process.env[ENV_AGENT_GRANT];
  let value: unknown; try { value = raw && raw.length <= 16 * 1024 ? JSON.parse(raw) : undefined; } catch {}
  holder[key] = { lease: leaseOf(value) };
 }
 return holder[key]?.lease;
}
export interface PreparedAgent { model: string; thinking?: string; profile: Profile | null; lease: GrantLease; }
export class AgentGrants {
 readonly agentDir = getAgentDir();
 readonly strict = strictWorker();
 private strictValidity = new Map<string,boolean>();
 private checking = new Set<string>();
 private checkedAt = new Map<string,number>();
 readonly project: string;
 readonly session: string;
 readonly own: GrantLease | undefined;
 private revoked = false;
 private pending = new Map<string, Promise<GrantLease>>();
 private lastView: string | undefined;
 private pi: ExtensionAPI;
 private ctx: ExtensionContext;
 constructor(pi: ExtensionAPI, ctx: ExtensionContext, state: SessionState) {
  this.pi = pi; this.ctx = ctx;
  this.own = isSubagent() ? inheritedLease() : undefined;
  this.project = this.own?.project ?? physicalPath(ctx.cwd) ?? ctx.cwd;
  const entry = ctx.sessionManager.getBranch().filter((item) => item.type === "custom" && item.customType === GRANT_ENTRY).at(-1);
  const stored = entry?.type === "custom" && typeof entry.data === "string" && /^[a-f0-9-]{36}$/.test(entry.data) ? entry.data : undefined;
  this.session = this.own?.session ?? state.agentGrantSession ?? stored ?? randomUUID();
  state.agentGrantSession = this.session;
  if (!isSubagent() && !stored) pi.appendEntry(GRANT_ENTRY, this.session);
  if (isSubagent() && !this.own) this.revoked = true;
 }
 update(ctx: ExtensionContext): void { this.ctx = ctx; }
 view(): GrantView { if(this.strict)return {revision:0,grants:[]};return listGrants(this.agentDir, this.project, this.session); }
 publish(): void {
  if (isSubagent()||this.strict) return;
  const value = JSON.stringify(this.view());
  if (value !== this.lastView) { this.ctx.ui.setStatus(GRANTS_STATUS, value); this.lastView = value; }
 }
 /** Disk-only polling does not execute configured credential commands or refresh OAuth in the background. */
 stillGranted(lease = this.own): boolean {
  if (!lease) return !isSubagent();
  if(this.strict){
   if(!this.checking.has(lease.id)&&Date.now()-(this.checkedAt.get(lease.id)??0)>=5000){this.checking.add(lease.id);this.checkedAt.set(lease.id,Date.now());void strictCall("valid",{id:lease.id}).then(v=>this.strictValidity.set(lease.id,v.valid===true),()=>this.strictValidity.set(lease.id,false)).finally(()=>this.checking.delete(lease.id));}
   return this.strictValidity.get(lease.id)===true;
  }
  try { return leaseAllowed(this.agentDir, lease, lease.target, readProfiles(this.agentDir).profiles); } catch { return false; }
 }
 async valid(ctx = this.ctx): Promise<boolean> {
  if (this.revoked) return false;
  if(this.strict){try{const id=strictParent();const v=await strictCall("valid",{id});if(id)this.strictValidity.set(id,v.valid===true);return v.valid===true;}catch{return false;}}
  if (!this.own) return !isSubagent();
  try {
   if (!readLease(this.agentDir, this.own.id)) return false;
   if (!ctx.model || canonical(ctx.model) !== this.own.target.model) return false;
   const actual = await resolvedTarget(ctx, ctx.model, this.own.target.profile);
   return leaseAllowed(this.agentDir, this.own, actual, readProfiles(this.agentDir).profiles);
  } catch { return false; }
 }
 markRevoked(): void {
  if (this.revoked) return;
  this.revoked = true;
  const presentation = p("dialog.grantsRevokedAgent");
  const content = render("en", presentation);
  this.pi.sendMessage({ customType: "sepia-agent-grant-revoked", content, display: true, details: { presentation } }, { deliverAs: "steer", triggerTurn: false });
  notify(this.ctx, presentation, "warning");
 }
 async prepare(options: { model?: string; profile?: string }, definition: { model?: string; profile?: string; thinking?: string }, ctx: ExtensionContext, fallback: string | null = null): Promise<PreparedAgent> {
  this.update(ctx);
  if (!await this.valid(ctx)) throw new GrantError("unavailable");
  const useDefault = fallback !== null && options.model === undefined && options.profile === undefined && definition.model === undefined && definition.profile === undefined;
  if(this.strict){
   const request={model:options.model??definition.model,profile:options.profile??definition.profile,thinking:definition.thinking};
   if(useDefault) {
    const bootstrap = await strictCall("bootstrap", {});
    request.profile = bootstrap.profiles?.find((p: Profile) => p.id === fallback)?.name;
    if (!request.profile) throw new GrantError("unavailable");
   }
   const answer=await strictPrepare(Object.fromEntries(Object.entries(request).filter(([,v])=>v!==undefined)));
   // A concurrent rename must not switch the fallback to a different profile.
   if(useDefault && answer.lease.target.profile?.id !== fallback) {
    this.removeLease(answer.lease.id);
    throw new GrantError("unavailable");
   }
   this.strictValidity.set(answer.lease.id,true);return answer;
  }
  const profileName = options.profile ?? definition.profile;
  const profiles = readProfiles(this.agentDir);
  const profile = useDefault ? profiles.profiles.find(p => p.id === fallback) : profileName === undefined ? null : profiles.profiles.find((p) => p.name === profileName);
  if (profile === undefined) throw new GrantError("unavailable");
  const inherited = options.model === undefined && profile === null && definition.model === undefined;
  const thinking = (profile?.thinking ?? definition.thinking ?? (inherited ? ctx.thinkingLevel : undefined)) as ThinkingLevel | undefined;
  const first = profile ? ctx.modelRegistry.getAvailable().find((m) => m.provider === profile.provider) : undefined;
  const text = options.model ?? definition.model ?? (profile ? profile.model ? `${profile.provider}/${profile.model}` : ctx.model?.provider === profile.provider ? canonical(ctx.model) : first && canonical(first) : (ctx.model && canonical(ctx.model)));
  if (!text) throw new GrantError("unavailable");
  const resolved = resolveAgentModel(ctx, text, thinking);

  const target = await resolvedTarget(ctx, resolved.model, profile);
  if (!ctx.model) throw new GrantError("unavailable");
  const baseline = this.own?.baseline ?? (await resolvedTarget(ctx, ctx.model, null)).authority;
  const key = JSON.stringify({ target, baseline });
  let pending = this.pending.get(key);
  if (!pending) {
   pending = this.authorize(target, baseline, ctx).finally(() => { if (this.pending.get(key) === pending) this.pending.delete(key); });
   this.pending.set(key, pending);
  }
  const lease = { ...await pending, id: randomUUID() };
  // Approval can outlive a provider/profile change or another action revoking this parent.
  const actual = await resolvedTarget(ctx, resolved.model, profile);
  if (!await this.valid(ctx) || !leaseAllowed(this.agentDir, lease, actual, readProfiles(this.agentDir).profiles)) throw new GrantError("unavailable");
  this.publish();
  return { model: canonical(resolved.model), thinking: thinking ?? resolved.thinking, profile, lease };
 }
 private async authorize(target: GrantTarget, baseline: string, ctx: ExtensionContext): Promise<GrantLease> {
  const lease: GrantLease = { id: randomUUID(), version: 1, project: this.project, session: this.session, baseline, target: structuredClone(target), grant: null };
  if (target.profile === null && target.authority === baseline) return lease;
  let grant = findGrant(this.agentDir, this.project, this.session, target);
  if (!grant) {
   if (!ctx.hasUI) throw new GrantError("unavailable");
   grant = await ask(ctx, async (ui) => {
    const existing = findGrant(this.agentDir, this.project, this.session, target); if (existing) return existing;
    const params = { name: target.profile?.name ?? target.provider, provider: target.provider };
    const body = target.profile?.model === null ? p("dialog.grantsAskProviderBody", params) : p("dialog.grantsAskBody", { ...params, model: target.model });
    const title = joined([p("dialog.grantsAskTitle"), body], "\n\n");
    const choice = await ui.choose(title, [p("dialog.grantsSession"), p("dialog.grantsProject"), p("dialog.grantsDeny")]);
    if (choice !== 0 && choice !== 1) throw new GrantError("unavailable");
    const current = resolveAgentModel(ctx, target.model).model;
    const actual = await resolvedTarget(ctx, current, target.profile);
    if (actual.authority !== target.authority || target.profile && !sameProfile(readProfiles(this.agentDir).profiles.find((p) => p.id === target.profile?.id), target.profile)) throw new GrantError("unavailable");
    return approveGrant(this.agentDir, this.project, this.session, target, choice === 0 ? "session" : "project");
   });
  }
  lease.grant = { id: grant.id, generation: grant.generation }; return lease;
 }
 publishLease(lease:GrantLease):void {if(this.strict){if(!this.strictValidity.get(lease.id))throw new GrantError("unavailable");return;}publishLease(this.agentDir,lease);}
 removeLease(id:string):void {if(this.strict){this.strictValidity.set(id,false);void strictCall("release",{id}).catch(()=>{});return;}removeLease(this.agentDir,id);}
 async destination(id: string): Promise<boolean> {
  if(this.strict){try{return (await strictCall("valid",{id})).valid===true;}catch{return false;}}
  try {
   const lease = readLease(this.agentDir, id);
   if (!lease || lease.project !== this.project || lease.session !== this.session) return false;
   const model = resolveAgentModel(this.ctx, lease.target.model).model;
   const actual = await resolvedTarget(this.ctx, model, lease.target.profile);
   return leaseAllowed(this.agentDir, lease, actual, readProfiles(this.agentDir).profiles);
  } catch { return false; }
 }
 async change(data: unknown): Promise<void> {
  if(this.strict)throw new GrantError("unavailable");
  if (isSubagent() || typeof data !== "object" || data === null || Array.isArray(data)) throw new GrantError("invalid");
  const request = data as Record<string, unknown>;
  if (Object.keys(request).some((key) => !["id", "active", "revision"].includes(key)) || typeof request.id !== "string" || typeof request.active !== "boolean" || !Number.isSafeInteger(request.revision)) throw new GrantError("invalid");
  if (request.active) {
   const grant = privateGrant(this.agentDir, this.project, this.session, request.id); if (!grant) throw new GrantError("unavailable");
   const actual = await resolvedTarget(this.ctx, resolveAgentModel(this.ctx, grant.model).model, grant.profile);
   if (actual.authority !== grant.authority || grant.profile && !sameProfile(readProfiles(this.agentDir).profiles.find((p) => p.id === grant.profile?.id), grant.profile)) throw new GrantError("unavailable");
  }
  await setGrantActive(this.agentDir, this.project, this.session, request.id, request.active, Number(request.revision)); this.publish();
 }
}
