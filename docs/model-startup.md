# Initial model authentication

The pi 1.5.2 startup service registers native providers and awaits a model refresh.
Native registration also schedules a background refresh. Availability publication
has a generation fence: a superseded pass returns without publishing its snapshot.
Consequently an awaited pass can finish while the later pass is still pending.
Initial model selection and resume formerly treated that empty authentication
snapshot as authoritative. The GUI could start with pi's placeholder `unknown`
model and later refuse the prompt with `No API key found`.

The pinned in-memory adapter now checks the explicitly configured or restored
provider directly through `ModelRuntime.checkAuth`. Each check carries the existing
model-operation signal, bounded to ten seconds and shortened by a caller deadline.
Source modules and the shipped bundle are independently hash-pinned. No installed
dependency is rewritten, no fake credential is persisted, and no global refresh
queue is introduced. Ordinary fallback discovery still uses pi's snapshot.

A missing credential can still take pi's ordinary fallback path. A thrown auth
error or cancellation instead refuses startup: silently switching provider after
an authentication failure is not an acceptable substitute for the selected one.
The deadline is per check, not an aggregate startup deadline. Credential-free
virtual providers remain valid: pi's virtual-only provider resolves a non-secret
`virtual` auth result. The unused exported `restoreModelFromSession` compatibility
helper is unchanged; the shipped CLI/GUI creates and resumes through the SDK.

## Evidence and review

Evidence lives under `.scratch/hardening/runtime-closure/`:

- `gui-auth-diagnosis-v1`: the previous strict binary selected `unknown` despite
  the explicit fixture model. Only public model metadata was recorded.
- `gui-auth-red-v1`: a deterministic barrier reproduces a superseded awaited
  publication; live broker auth succeeds while the snapshot is still empty.
- `gui-auth-targeted-v2`: source and bundled SDK tests exercise new/resumed
  sessions, stale negative and positive caches, and cancellation; eight new
  mutations are killed. Background barriers are released after restoring the
  test auth function. The earlier targeted-v1 timeout was a fixture cleanup bug.
- `gui-auth-build-v2`: the final product code is rebuilt into the immutable strict
  carrier; the real CLI/resume/GUI/reconciliation E2E asserts the exact model before
  sending. The affected existing patch mutations are also checked.
- `gui-auth-closure-v1`: additional virtual-model and auth-store failure checks.

GLM 5.4 was actually served through the authorized Claude Code/Z.ai source-review
route (`glm-gui-auth-r1`, bounded closure `glm-gui-auth-r2`). The first proposed
serialization fix was discarded after review identified head-of-line blocking
and remaining publication paths. Its successful tests/build are historical and
are not credited to the final fix. The final closure found no substantiated
high/critical. Its proposed virtual-model regression is contradicted by the
pinned virtual provider's auth implementation and covered by SDK tests. Its
fail-closed auth-error observation is the deliberate contract above. Existing
setModel deadline patches predate this change. R1's command-journal review remains
excluded and was never retried or rerouted.

Tests use synthetic data, private network/HOME/PID namespaces and finite quotas.
No paid provider, full release gate, installation, push or main advance is implied.

Final qualification: 36 Node tests, TypeScript, 20 affected mutations (12 new),
and 5,797 unique anchors. The final strict E2E passed in 58.955 seconds. All nine
owned test units were collected. Product patch bytes match the built capsule;
final test bytes match the closure run. Evidence index: `gui-auth-evidence.json`.

## Rejecting stale session test capsules

The December 8 recurrence in `runtime-session.e2e.ts` used the historical
`startup-build-v3` synthetic capsule. Its actual patch table predates the fix
above: two old `setModel` auth replacements, instead of the current six including
initial/default and restored selection. Its SDK and bundle source hashes match
the current pin. Running the deterministic barrier tests against that archive's
own package and patch loader selects `unknown` in all four cases; the current
eight source/bundle tests pass. A successful replay of an old capsule was not
proof that the race was absent. This identifies a concrete defect still executed
by that test artifact; the original failed run did not record its scheduling.

The session E2E suite now compares the actual capsule members
`bin/session-patches.json` and `bin/session-patch.mjs` with the checkout before
allocating listeners, leases or native helpers. Tar reads use fixed member names,
a ten-second deadline and a 128 KiB output bound, with sanitized failure text.
A matching old sidecar does not establish freshness. This is a startup-adapter
freshness check, not an attestation of every carried file or a replacement for
the native archive digest/size admission. Inputs must remain immutable during
qualification. No additional product auth retry, delay or credential was added.

Build the synthetic fixture from the current payload inside the usual confined
qualification harness (no personal HOME/network, finite CPU/memory/PID budgets):

```sh
task test:session-capsule BWRAP=/absolute/path/to/static-bwrap CAPSULE_DIR=.scratch/session-capsule-new
SEPIA_TEST_SESSION_CAPSULE="$PWD/.scratch/session-capsule-new/session-runtime.tar" \
  node scripts/scratch.mjs node --test --test-concurrency=1 test/e2e/runtime-session.e2e.ts
```

The task rebuilds the payload. The destination must be new; nothing is deleted or
overwritten. The builder checks the input adapter, adds only the two synthetic
fixture extensions, builds the offline native packer, and checks the packed
adapter again. The test also requires the harness's owned `SEPIA_TEST_CGROUP`.
Do not export a previous wave's capsule path as a default for a fresh build.

Fresh-runtime qualification also exposed four synthetic-host fixtures that lacked
the strict `bootstrap` handshake introduced after their historical capsule was
built. The fixture now accepts only that exact root request and returns its own
catalog. Provider registration and profile startup are counted explicitly. This
updates the test host; it does not relax product control checks or grant access.
