import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { approveGrant, authorityFingerprint, findGrant, GrantError, grantsFile, grantViewOf, leaseAllowed, leaseOf, listGrants, MAX_GRANTS, privateGrant, publishLease, readLease, removeLease, setGrantActive, type GrantLease, type GrantTarget } from "../extensions/shared/agent-grants.ts";
import { addProfile, readProfiles, updateProfile, type Profile } from "../extensions/shared/profiles.ts";
const profile: Profile = { id: "pr_abcdefghijklmnopqrstuv", name: "Review", provider: "other", model: "main", thinking: "high", classifier: "other/judge" };
const target: GrantTarget = { profile, provider: "other", model: "other/main", authority: "a".repeat(64) };
function fixture() { return { agent: mkdtempSync(join(tmpdir(), "sepia-grant-")), project: "/project", session: randomUUID() }; }
const lease = (session: string, value: GrantTarget = target): GrantLease => ({ id: randomUUID(), version: 1, project: "/project", session, baseline: "b".repeat(64), target: structuredClone(value), grant: null });

describe("agent grant authority", () => {
 it("binds provider, endpoint, transport headers, credential and environment without exposing them", () => {
  const auth = { ok: true, apiKey: "fixture-secret", headers: { B: "two", A: "one" }, env: { account: "fixture" } };
  const base = authorityFingerprint("one", "https://one.invalid", auth, { tenant: "a" });
  assert.match(base, /^[a-f0-9]{64}$/); assert.ok(!base.includes("fixture-secret"));
  assert.equal(base, authorityFingerprint("one", "https://one.invalid", { ...auth, headers: { A: "one", B: "two" } }, { tenant: "a" }));
  for (const value of [authorityFingerprint("two", "https://one.invalid", auth, { tenant: "a" }), authorityFingerprint("one", "https://two.invalid", auth, { tenant: "a" }), authorityFingerprint("one", "https://one.invalid", { ...auth, apiKey: "changed" }, { tenant: "a" }), authorityFingerprint("one", "https://one.invalid", { ...auth, headers: {} }, { tenant: "a" }), authorityFingerprint("one", "https://one.invalid", { ...auth, env: {} }, { tenant: "a" }), authorityFingerprint("one", "https://one.invalid", auth, { tenant: "b" })]) assert.notEqual(value, base);
  assert.throws(() => authorityFingerprint("one", "url", { ok: false, error: "secret" }), (error: unknown) => error instanceof GrantError && error.message === "grants.unavailable");
 });
 it("holds session approvals to their session and physical project, and project approvals to their project", async () => {
  const f = fixture(); await approveGrant(f.agent, f.project, f.session, target, "session");
  assert.ok(findGrant(f.agent, f.project, f.session, target));
  assert.equal(findGrant(f.agent, f.project, randomUUID(), target), undefined);
  assert.equal(findGrant(f.agent, "/other", f.session, target), undefined);
  await approveGrant(f.agent, f.project, f.session, target, "project");
  assert.ok(findGrant(f.agent, f.project, randomUUID(), target));
  assert.equal(findGrant(f.agent, "/other", f.session, target), undefined);
 });
 it("never reuses an approval after a profile rename, repoint, settings change or authority change", async () => {
  const f = fixture(); await approveGrant(f.agent, f.project, f.session, target, "session");
  for (const edit of [{ name: "Renamed" }, { provider: "elsewhere" }, { model: "second" }, { thinking: "low" as const }, { classifier: "other/second" }, { id: "pr_vutsrqponmlkjihgfedcba" }]) assert.equal(findGrant(f.agent, f.project, f.session, { ...target, profile: { ...profile, ...edit } }), undefined);
  assert.equal(findGrant(f.agent, f.project, f.session, { ...target, authority: "c".repeat(64) }), undefined);
  assert.equal(findGrant(f.agent, f.project, f.session, { ...target, profile: null }), undefined);
 });
 it("returns only safe labels and opaque random grant ids to the interface", async () => {
  const f = fixture(); await approveGrant(f.agent, f.project, f.session, target, "session");
  const view = listGrants(f.agent, f.project, f.session);
  assert.deepEqual(Object.keys(view.grants[0]).sort(), ["active", "id", "model", "name", "provider", "scope"]);
  assert.ok(!JSON.stringify(view).includes(target.authority)); assert.ok(!JSON.stringify(view).includes(f.project));
  assert.deepEqual(grantViewOf(view), view); assert.equal(grantViewOf({ ...view, revision: -1 }), undefined);
 });
 it("revokes immediately and never revives an existing lease when explicitly re-enabled", async () => {
  const f = fixture(); const granted = await approveGrant(f.agent, f.project, f.session, target, "session");
  const held = { ...lease(f.session), grant: { id: granted.id, generation: granted.generation } };
  assert.equal(leaseAllowed(f.agent, held, target, [profile]), true);
  const stored=JSON.parse(readFileSync(grantsFile(f.agent),"utf8")); stored.grants[0].active=false;writeFileSync(grantsFile(f.agent),JSON.stringify(stored));
  assert.equal(leaseAllowed(f.agent,held,target,[profile]),false,"inactive persisted approval is never usable even before a generation changes");
  stored.grants[0].active=true;writeFileSync(grantsFile(f.agent),JSON.stringify(stored));
  await setGrantActive(f.agent, f.project, f.session, granted.id, false, listGrants(f.agent, f.project, f.session).revision);
  assert.equal(leaseAllowed(f.agent, held, target, [profile]), false);
  await setGrantActive(f.agent, f.project, f.session, granted.id, true, listGrants(f.agent, f.project, f.session).revision);
  assert.equal(leaseAllowed(f.agent, held, target, [profile]), false);
  const current = privateGrant(f.agent, f.project, f.session, granted.id)!;
  assert.equal(leaseAllowed(f.agent, { ...held, grant: { id: current.id, generation: current.generation } }, target, [profile]), true);
 });
 it("checks the actual authority and the current profile on every lease use", async () => {
  const f = fixture(); const granted = await approveGrant(f.agent, f.project, f.session, target, "session");
  const held = { ...lease(f.session), grant: { id: granted.id, generation: granted.generation } };
  assert.equal(leaseAllowed(f.agent, held, { ...target, authority: "c".repeat(64) }, [profile]), false);
  assert.equal(leaseAllowed(f.agent, held, target, []), false);
  assert.equal(leaseAllowed(f.agent, held, target, [{ ...profile, name: "Renamed" }]), false);
 });
 it("allows an unprofiled inherited authority only while it matches the lead baseline", () => {
  const f = fixture(); const raw = { ...target, profile: null, authority: "b".repeat(64) };
  assert.equal(leaseAllowed(f.agent, lease(f.session, raw), raw, []), true);
  assert.equal(leaseAllowed(f.agent, lease(f.session, { ...raw, authority: "c".repeat(64) }), { ...raw, authority: "c".repeat(64) }, []), false);
  assert.equal(leaseAllowed(f.agent, { ...lease(f.session), baseline: target.authority }, target, [profile]), false);
 });
 it("does not overwrite a concurrent revocation from an old settings view", async () => {
  const f = fixture(); const one = await approveGrant(f.agent, f.project, f.session, target, "session"); const revision = listGrants(f.agent, f.project, f.session).revision;
  await setGrantActive(f.agent, f.project, f.session, one.id, false, revision);
  await assert.rejects(setGrantActive(f.agent, f.project, f.session, one.id, true, revision), (e: unknown) => e instanceof GrantError && e.code === "conflict");
  assert.equal(privateGrant(f.agent, f.project, f.session, one.id)?.active, false);
 });
 it("serializes approvals without losing another writer's entry", async () => {
  const f = fixture(); await Promise.all([approveGrant(f.agent, f.project, f.session, target, "session"), approveGrant(f.agent, f.project, f.session, { ...target, authority: "d".repeat(64) }, "session")]);
  assert.equal(listGrants(f.agent, f.project, f.session).grants.length, 2);
 });
 it("fails closed for malformed, linked, oversized and future stores without rewriting them", async () => {
  for (const form of ["malformed", "linked", "oversized", "future"]) {
   const f = fixture(); const file = grantsFile(f.agent); mkdirSync(join(f.agent, "sepia"));
   if (form === "linked") { writeFileSync(join(f.agent, "target"), '{"version":1,"revision":0,"grants":[]}'); symlinkSync(join(f.agent, "target"), file); }
   else writeFileSync(file, form === "malformed" ? "private credential text" : form === "oversized" ? '{"version":1,"revision":0,"grants":[]}'+" ".repeat(1024 * 1024 + 1) : '{"version":2,"revision":0,"grants":[]}');
   const before = readFileSync(file); assert.throws(() => listGrants(f.agent, f.project, f.session), GrantError);
   await assert.rejects(approveGrant(f.agent, f.project, f.session, target, "session"), GrantError); assert.deepEqual(readFileSync(file), before);
  }
 });
 it("bounds the private grant list and does not discard an existing authorization to fit another", async () => {
  const f = fixture(); for (let i = 0; i < MAX_GRANTS; i++) await approveGrant(f.agent, f.project, f.session, { ...target, authority: i.toString(16).padStart(64, "0") }, "session");
  await assert.rejects(approveGrant(f.agent, f.project, f.session, target, "session"), (e: unknown) => e instanceof GrantError && e.code === "full");
  assert.equal(listGrants(f.agent, f.project, f.session).grants.length, MAX_GRANTS);
 });
 it("stores each launch lease privately and refuses malformed or mismatched lease records", () => {
  const f = fixture(); const held = lease(f.session); publishLease(f.agent, held); assert.deepEqual(readLease(f.agent, held.id), held);
  assert.equal(leaseOf({ ...held, target: { ...held.target, authority: "no" } }), undefined);
  assert.equal(leaseOf({ ...held, grant: { id: randomUUID(), generation: -1 } }), undefined);
  assert.throws(() => publishLease(f.agent, held), GrantError); removeLease(f.agent, held.id); assert.equal(readLease(f.agent, held.id), undefined);
 });
 it("permanently revokes a saved profile approval through rename and undo", async()=>{
  const f=fixture();const created=await addProfile(f.agent,{name:"Original",provider:"other",model:"main"});assert.ok(created.ok);const original=readProfiles(f.agent).profiles[0];const wanted={...target,profile:original};
  const granted=await approveGrant(f.agent,f.project,f.session,wanted,"session");
  assert.ok((await updateProfile(f.agent,original.id,{...original,name:"Renamed"},original)).ok);
  const renamed=readProfiles(f.agent).profiles[0];assert.ok((await updateProfile(f.agent,original.id,original,renamed)).ok);
  assert.equal(findGrant(f.agent,f.project,f.session,wanted),undefined);assert.equal(privateGrant(f.agent,f.project,f.session,granted.id)?.active,false);
 });

});
