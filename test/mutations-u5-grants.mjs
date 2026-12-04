const core="extensions/shared/agent-grants.ts";
const cases=[
 ["project scope is ignored",'grant.project === project && (grant.session === null || grant.session === session)','(grant.session === null || grant.session === session)',"holds session approvals to their session and physical project"],
 ["session scope is ignored",'(grant.session === null || grant.session === session)','true',"holds session approvals to their session and physical project"],
 ["profile snapshots are ignored",'(a.profile === null ? b.profile === null : b.profile !== null && sameProfile(a.profile, b.profile))','true',"never reuses an approval after a profile rename"],
 ["credential identity is ignored",'a.authority === b.authority','true',"never reuses an approval after a profile rename"],
 ["API key is absent from authority",'apiKey: resolved.apiKey','apiKey: null',"binds provider, endpoint, transport headers"],
 ["transport headers are absent from authority",'headers: resolved.headers','headers: null',"binds provider, endpoint, transport headers"],
 ["provider environment is absent from authority",'env: resolved.env','env: null',"binds provider, endpoint, transport headers"],
 ["endpoint is absent from authority",'baseUrl: resolved.baseUrl ?? modelBaseUrl','baseUrl: null',"binds provider, endpoint, transport headers"],
 ["model headers are absent from authority",'headers: resolved.headers, modelHeaders,','headers: resolved.headers, modelHeaders: null,',"binds provider, endpoint, transport headers"],
 ["revoked leases remain usable",'grant !== undefined && grant.active && grant.generation === lease.grant.generation','grant !== undefined && grant.generation === lease.grant.generation',"revokes immediately and never revives an existing lease"],
 ["a regrant revives old leases",'grant.generation === lease.grant.generation','true',"revokes immediately and never revives an existing lease"],
 ["deleted or changed profiles leave leases usable",'if (lease.target.profile && !sameProfile(profiles.find((p) => p.id === lease.target.profile?.id), lease.target.profile)) return false;','',"checks the actual authority and the current profile"],
 ["baseline identities accept another account",'actual.authority === lease.baseline','true',"allows an unprofiled inherited authority only"],
 ["named profiles bypass their grant on the baseline account",'lease.target.profile === null && actual.authority === lease.baseline','actual.authority === lease.baseline',"allows an unprofiled inherited authority only"],
 ["a stale revocation overwrites a newer choice",'if (store.revision !== revision) return fail("conflict");','',"does not overwrite a concurrent revocation"],
 ["private grant files follow links",'readRegularBytes(grantsFile(agentDir), GRANTS_BYTES, { follow: false })','readRegularBytes(grantsFile(agentDir), GRANTS_BYTES)',"fails closed for malformed, linked, oversized"],
 ["private grant reads exceed their byte bound",'readRegularBytes(grantsFile(agentDir), GRANTS_BYTES, { follow: false })','readRegularBytes(grantsFile(agentDir), GRANTS_BYTES * 2, { follow: false })',"fails closed for malformed, linked, oversized"],
 ["grant lists grow beyond their count bound",'if (store.grants.length >= MAX_GRANTS) return fail("full");','',"bounds the private grant list"],
];
export const mutations=cases.map(([name,find,replace,expect])=>({name:`U5 grants ${name}`,file:core,find,replace,expect,tests:["test/agent-grants.test.ts"]}));
mutations.push(
 {name:"U5 grants profile rename and undo revives approval",file:"extensions/shared/profiles.ts",find:'await revokeProfileGrants(agentDir, read.profiles, next.profiles);',replace:'',expect:"permanently revokes a saved profile approval through rename and undo",tests:["test/agent-grants.test.ts"]},
 {name:"U5 grants an unproven command is sent to the model",file:"gui/child.ts",find:'this.closing || !this.ready || this.grantCommand === undefined',replace:'this.closing || !this.ready',expect:"refuses an unproven grants command",tests:["test/gui-agent-grants.test.ts"]},
 {name:"U5 grants failed command claims a saved change",file:"gui/child.ts",find:'if (this.grantFailure) throw new GuiError(this.grantFailure === "grants.invalid" ? 400 : 409, this.grantFailure);',replace:'',expect:"serializes explicit revocation",tests:["test/gui-agent-grants.test.ts"]},
 {name:"U5 grants status churn drops the consent list",file:"gui/thread-state.ts",find:'if (grants !== undefined) { this.statuses.delete(GRANTS_STATUS); this.statuses.set(GRANTS_STATUS, grants); }',replace:'',expect:"retains maximum-size grants and a profile together",tests:["test/gui-agent-grants.test.ts"]},
 {name:"U5 grants a large consent list is cut into invalid JSON",file:"gui/thread-state.ts",find:'record.statusKey === GRANTS_STATUS ? GRANTS_STATUS_CHARS : MAX_STATUS',replace:'MAX_STATUS',expect:"retains maximum-size grants and a profile together",tests:["test/gui-agent-grants.test.ts"]},
 {name:"U5 grants a raw model avoids the approval dialog",file:"extensions/subagents/grants.ts",find:'if (target.profile === null && target.authority === baseline) return lease;',replace:'if (target.profile === null) return lease;',expect:"cannot evade a provider grant by omitting profile",tests:["test/e2e/profile-grants.e2e.ts"]},
 {name:"U5 grants a named profile on the current provider avoids approval",file:"extensions/subagents/grants.ts",find:'if (target.profile === null && target.authority === baseline) return lease;',replace:'if (target.authority === baseline) return lease;',expect:"asks once for a named profile",tests:["test/e2e/profile-grants.e2e.ts"]},
 {name:"U5 grants a descendant drops its requested profile",file:"extensions/subagents/index.ts",find:'model: params.model, profile: params.profile, cwd: params.cwd',replace:'model: params.model, cwd: params.cwd',expect:"requires a separate profile approval for a descendant",tests:["test/e2e/profile-grants.e2e.ts"]},
 {name:"U5 grants mailbox destination is not revalidated",file:"extensions/subagents/index.ts",find:'if (member.name === LEAD_AGENT_NAME ? member.grantLease !== undefined || member.agent !== LEAD_AGENT_NAME : !member.grantLease || !await grants.destination(member.grantLease)) throw new Error(grantError());',replace:'',expect:"revokes new starts while allowing the active provider turn to finish",tests:["test/e2e/profile-grants.e2e.ts"]},
 {name:"U5 grants private files can be read or changed by agents",file:"extensions/permissions/index.ts",find:'...["agent-grants.json", "agent-grants.json.*", "agent-leases/**"].flatMap((name) => [',replace:'...[].flatMap((name) => [',expect:"keeps private consent and lease files unreadable",tests:["test/e2e/profile-grants.e2e.ts"]},
 {name:"U5 grants model resolution ignores configured providers",file:"extensions/subagents/grants.ts",find:'registry.getAll().some((m) => m.provider === provider && registry.hasConfiguredAuth(m))',replace:'true',expect:"uses pi's canonical provider selection",tests:["test/agent-grant-resolution.test.ts"]}
);
