/** Agent use is authorized for a profile snapshot, a physical project and resolved request authority.
 * This private store contains opaque account fingerprints; no fingerprint leaves this module's
 * trusted callers. File tools and shell lines cannot read or change the store. */
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parsedAsPi } from "../permissions/json-file.ts";
import { readRegularBytes, withNoLeaseWait } from "./regular-file.ts";
import { withPiLock } from "./pi-lock.ts";
import { profileOf, sameProfile, type Profile } from "./profiles.ts";

export const GRANTS_FILE = "agent-grants.json";
export const GRANTS_COMMAND = "sepia-grants";
export const GRANTS_STATUS = "sepia-grants";
export const GRANTS_STATUS_CHARS = 128 * 1024;
export const GRANTS_BYTES = 1024 * 1024;
export const MAX_GRANTS = 64;
export const GRANT_ENTRY = "sepia-agent-grant-session";
export const ENV_AGENT_GRANT = "SEPIA_AGENT_GRANT";
const ID = /^[a-f0-9-]{36}$/;
const FINGERPRINT = /^[a-f0-9]{64}$/;
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, limit: number): value is string => typeof value === "string" && value.toWellFormed() === value && value.length > 0 && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value);
export type Scope = "session" | "project";
export interface GrantTarget { profile: Profile | null; provider: string; model: string; authority: string; }
export interface Grant extends GrantTarget { id: string; project: string; session: string | null; active: boolean; generation: number; }
interface Store { version: 1; revision: number; grants: Grant[]; }
export interface PublicGrant { id: string; name: string; provider: string; model: string; scope: Scope; active: boolean; }
export interface GrantView { revision: number; grants: PublicGrant[]; }
export interface GrantLease { id: string; version: 1; project: string; session: string; baseline: string; target: GrantTarget; grant: { id: string; generation: number } | null; }
export type GrantFailure = "invalid" | "unavailable" | "conflict" | "full" | "notWritable";
export class GrantError extends Error { readonly code: GrantFailure; constructor(code: GrantFailure) { super(`grants.${code}`); this.code = code; } }
const fail = (code: GrantFailure): never => { throw new GrantError(code); };
const sameTarget = (a: GrantTarget, b: GrantTarget): boolean => a.provider === b.provider && a.authority === b.authority && (a.profile !== null && a.profile.model === null || a.model === b.model) && (a.profile === null ? b.profile === null : b.profile !== null && sameProfile(a.profile, b.profile));
const inScope = (grant: Grant, project: string, session: string): boolean => grant.project === project && (grant.session === null || grant.session === session);

/** Stable ordering ensures equivalent header objects have the same authority. Values never appear in errors. */
function canonical(value: unknown): unknown {
 if (value === undefined) return null;
 if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;
 if (Array.isArray(value)) return value.map(canonical);
 if (!record(value)) return fail("unavailable");
 return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}
export function authorityFingerprint(provider: string, modelBaseUrl: string, resolved: unknown, modelHeaders?: unknown): string {
 if (!record(resolved) || resolved.ok !== true) return fail("unavailable");
 const authority = JSON.stringify(canonical({ provider, baseUrl: resolved.baseUrl ?? modelBaseUrl, headers: resolved.headers, modelHeaders, apiKey: resolved.apiKey, env: resolved.env }));
 if (authority.length > 256 * 1024) return fail("unavailable");
 return createHash("sha256").update(authority).digest("hex");
}
function targetOf(value: unknown): GrantTarget | undefined {
 if (!record(value) || !text(value.provider, 128) || !text(value.model, 512) || typeof value.authority !== "string" || !FINGERPRINT.test(value.authority)) return undefined;
 const profile = value.profile === null ? null : profileOf(value.profile);
 return profile === undefined ? undefined : { profile, provider: value.provider, model: value.model, authority: value.authority };
}
export function leaseOf(value: unknown): GrantLease | undefined {
 if (!record(value) || typeof value.id !== "string" || !ID.test(value.id) || value.version !== 1 || !text(value.project, 4096) || typeof value.session !== "string" || !ID.test(value.session) || typeof value.baseline !== "string" || !FINGERPRINT.test(value.baseline)) return undefined;
 const target = targetOf(value.target); if (!target) return undefined;
 if (value.grant !== null && (!record(value.grant) || typeof value.grant.id !== "string" || !ID.test(value.grant.id) || !Number.isSafeInteger(value.grant.generation) || Number(value.grant.generation) < 0)) return undefined;
 return { id: value.id, version: 1, project: value.project, session: value.session, baseline: value.baseline, target, grant: value.grant as GrantLease["grant"] };
}
export function grantViewOf(value: unknown): GrantView | undefined {
 if (!record(value) || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !Array.isArray(value.grants) || value.grants.length > MAX_GRANTS) return undefined;
 if (value.grants.some((g) => !record(g) || typeof g.id !== "string" || !ID.test(g.id) || !text(g.name, 128) || !text(g.provider, 128) || !text(g.model, 512) || !["session", "project"].includes(String(g.scope)) || typeof g.active !== "boolean")) return undefined;
 return { revision: Number(value.revision), grants: value.grants.map((g) => ({ id: g.id, name: g.name, provider: g.provider, model: g.model, scope: g.scope, active: g.active })) };
}
const empty = (): Store => ({ version: 1, revision: 0, grants: [] });
export function grantsFile(agentDir: string): string { return join(agentDir, "sepia", GRANTS_FILE); }
function read(agentDir: string): Store {
 const bytes = withNoLeaseWait(() => readRegularBytes(grantsFile(agentDir), GRANTS_BYTES, { follow: false }));
 if ("missing" in bytes) return empty();
 if (!("bytes" in bytes)) return fail("unavailable");
 let value: unknown; try { value = parsedAsPi(bytes.bytes.toString("utf8")); } catch { return fail("unavailable"); }
 if (!record(value) || value.version !== 1 || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !Array.isArray(value.grants) || value.grants.length > MAX_GRANTS) return fail("unavailable");
 const ids = new Set<string>();
 const grants = value.grants.map((item): Grant => {
  const target = targetOf(item);
  if (!target || !record(item) || typeof item.id !== "string" || !ID.test(item.id) || ids.has(item.id) || !text(item.project, 4096) || !(item.session === null || typeof item.session === "string" && ID.test(item.session)) || typeof item.active !== "boolean" || !Number.isSafeInteger(item.generation) || Number(item.generation) < 0) return fail("unavailable");
  ids.add(item.id); return { ...target, id: item.id, project: item.project, session: item.session, active: item.active, generation: Number(item.generation) };
 });
 return { version: 1, revision: Number(value.revision), grants };
}
async function change<T>(agentDir: string, fn: (store: Store) => T): Promise<T> {
 const file = grantsFile(agentDir); mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
 try {
  return await withPiLock(file, () => {
   const store = read(agentDir); const result = fn(store); store.revision++;
   if (!Number.isSafeInteger(store.revision)) return fail("full");
   const content = JSON.stringify(store); if (Buffer.byteLength(content) > GRANTS_BYTES) return fail("full");
   const temporary = `${file}.${randomUUID()}.tmp`;
   try { writeFileSync(temporary, content, { flag: "wx", mode: 0o600, flush: true }); renameSync(temporary, file); }
   finally { try { unlinkSync(temporary); } catch {} }
   return result;
  });
 } catch (error) { if (error instanceof GrantError) throw error; return fail("notWritable"); }
}
export function listGrants(agentDir: string, project: string, session: string): GrantView {
 const store = read(agentDir);
 return { revision: store.revision, grants: store.grants.filter((g) => inScope(g, project, session)).map((g) => ({ id: g.id, name: (g.profile?.name ?? g.provider).toWellFormed(), provider: g.provider, model: g.profile?.model === null ? "*" : g.model, scope: g.session === null ? "project" : "session", active: g.active })) };
}
export function findGrant(agentDir: string, project: string, session: string, target: GrantTarget): Grant | undefined {
 return read(agentDir).grants.find((g) => inScope(g, project, session) && sameTarget(g, target) && g.active);
}
/** An explicit approval writes a new generation; existing leases never revive after revocation. */
export async function approveGrant(agentDir: string, project: string, session: string, target: GrantTarget, scope: Scope): Promise<Grant> {
 return change(agentDir, (store) => {
  const forSession = scope === "project" ? null : session;
  const old = store.grants.find((g) => g.project === project && g.session === forSession && sameTarget(g, target));
  if (old) { if (!old.active) old.generation++; old.active = true; return { ...old }; }
  if (store.grants.length >= MAX_GRANTS) store.grants = store.grants.filter((grant) => grant.active);
  if (store.grants.length >= MAX_GRANTS) return fail("full");
  const grant: Grant = { ...structuredClone(target), id: randomUUID(), project, session: forSession, active: true, generation: 0 }; store.grants.push(grant); return structuredClone(grant);
 });
}
export function privateGrant(agentDir: string, project: string, session: string, id: string): Grant | undefined { return read(agentDir).grants.find((g) => g.id === id && inScope(g, project, session)); }
export async function setGrantActive(agentDir: string, project: string, session: string, id: string, active: boolean, revision: number): Promise<void> {
 await change(agentDir, (store) => {
  if (store.revision !== revision) return fail("conflict");
  const grant = store.grants.find((g) => g.id === id && inScope(g, project, session)); if (!grant) return fail("unavailable");
  if (grant.active !== active) { grant.active = active; grant.generation++; }
 });
}
export function leaseAllowed(agentDir: string, lease: GrantLease, actual: GrantTarget, profiles: readonly Profile[]): boolean {
 if (lease.target.model !== actual.model || !sameTarget(lease.target, actual)) return false;
 if (lease.target.profile && !sameProfile(profiles.find((p) => p.id === lease.target.profile?.id), lease.target.profile)) return false;
 if (lease.grant === null) return lease.target.profile === null && actual.authority === lease.baseline;
 const grant = privateGrant(agentDir, lease.project, lease.session, lease.grant.id);
 return grant !== undefined && grant.active && grant.generation === lease.grant.generation && sameTarget(grant, actual);
}

/** Private, bounded per-launch records let sibling senders validate the destination independently
 * of the public, agent-writable member description. They are removed when the owner stops it. */
const leaseFile = (agentDir: string, id: string): string => { if (!ID.test(id)) return fail("invalid"); return join(agentDir, "sepia", "agent-leases", `${id}.json`); };
export function publishLease(agentDir: string, lease: GrantLease): void {
 const file = leaseFile(agentDir, lease.id); const value = JSON.stringify(lease);
 if (!leaseOf(lease) || Buffer.byteLength(value) > 16 * 1024) return fail("invalid");
 try { mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); writeFileSync(file, value, { flag: "wx", mode: 0o600 }); } catch { return fail("notWritable"); }
}
export function readLease(agentDir: string, id: string): GrantLease | undefined {
 const read = withNoLeaseWait(() => readRegularBytes(leaseFile(agentDir, id), 16 * 1024, { follow: false }));
 if (!("bytes" in read)) return undefined;
 try { const lease = leaseOf(parsedAsPi(read.bytes.toString("utf8"))); return lease?.id === id ? lease : undefined; } catch { return undefined; }
}
export function removeLease(agentDir: string, id: string): void { try { unlinkSync(leaseFile(agentDir, id)); } catch {} }

/** Called before the sole profile writer changes its file, under the profile lock. Revocation
 * precedes the edit: a failed consent write must not leave the old approval reusable after a
 * rename/repoint and a later undo. Existing session snapshots are independent of these grants. */
export async function revokeProfileGrants(agentDir: string, before: readonly Profile[], after: readonly Profile[]): Promise<void> {
 const changed = new Set(before.filter((profile) => !sameProfile(after.find((next) => next.id === profile.id), profile)).map((profile) => profile.id));
 if (changed.size === 0 || !read(agentDir).grants.some((g) => g.active && g.profile !== null && changed.has(g.profile.id))) return;
 await change(agentDir, (store) => { for (const grant of store.grants) if (grant.active && grant.profile && changed.has(grant.profile.id)) { grant.active = false; grant.generation++; } });
}
