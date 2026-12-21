# Models and authority in strict sessions

The public strict launcher selects a host policy before admitting a CLI or GUI
worker. A new CLI session uses the saved default profile unless the operator supplies
`--profile "Exact name"` before `--`. The GUI can choose a profile or skip the default,
then override the model, thinking level and classifier for that draft. The profile
snapshot, its chosen model and a random host
identity are persisted in `agent/sepia/session-model-bindings.json`. Reopening the
same project/transcript retains that selection, independently of profile edits and
worker-authored transcript entries. A selected classifier is admitted separately.
No unavailable classifier silently falls back to another provider. An older
transcript without a host binding starts from the current host default on its
first admission; its transcript cannot nominate an authoritative profile.

The native controller mounts the generated model catalog and profile snapshot as
read-only data. Only public model capabilities and profile fields enter the worker.
Private endpoints, headers, credentials, grant fingerprints and lease records do
not. The immutable payload carries the host modules explicitly. The GUI waits for
policy preparation while holding its transcript lock; a refusal releases that lock
and cannot fall through to historical launch.

## Authentication

Stored API keys remain literal, including a leading `!` or `$`. The GUI writer's
`$$`/`$!` storage escaping is decoded once without expansion. Resolved custom
headers match the pinned SDK's case-insensitive model overrides and grant
fingerprint; they are not attached to public catalog model metadata. Custom models use
stored credentials and literal headers; shell/environment credential expressions
and custom OAuth configuration are refused. The GUI's explicit provider import,
credential and `Models.login` routes operate on the host. A GUI can start without
an API key so that these setup routes remain reachable. Existing strict workers
are reported as requiring restart after provider configuration changes.

OAuth resolution uses the pinned SDK credential-store lock. The session accepts
its own persisted token rotation, but an observed external replacement revokes
that account binding permanently. After cancellation, the broker waits for any
rotating credential write to settle. Refresh and resolved-authority bounds apply
before provider admission. External replacement during refresh prevents the stale
refresh result from overwriting the new account. Errors remain generic.

OAuth is accepted only for an unmodified built-in model using one of the four
existing broker APIs: OpenAI Completions, OpenAI Responses, Anthropic Messages or
Google Generative AI. A custom endpoint cannot receive a built-in OAuth account.
Codex Responses, Gemini CLI and provider-specific environment features are not
supported by this route. OAuth behavior is tested with synthetic credentials and
an SDK provider fixture; no personal subscription or paid provider was exercised.
Another session/process refreshing the same account may revoke an older binding;
seamless shared account rotation across controllers remains unqualified.

## Grants

Existing host grants in the project's or bound session's scope contribute exact
models to the admission catalog. A provider-wide profile grant contributes only
its recorded model, not an arbitrary provider catalog. At request admission and
again after authentication resolves, the broker checks the profile snapshot,
account/endpoint/header fingerprint, scope and grant generation. It polls live
bindings every 100 ms while provider work is active. Revocation cancels the native
provider operation; releasing the broker slot still requires actual settlement.
Revoking and re-enabling a grant never revives a previously issued lease.

The authenticated GUI lists and changes grants through the host controller, using
the host session identity and an expected revision. Re-enabling additionally checks
the current account authority. Worker status messages cannot replace that view.
The worker never receives the private grants file. Its agent tool requests a
host-issued opaque lease over the existing model socket. New profile/account
access uses the GUI's authenticated consent queue; worker dialogs cannot claim
its reserved identifiers or resolve the host decision. Print CLI delegation can
use its existing authority or an already approved project grant; it cannot ask a
new interactive host question.

Each delegated request names its lease and exact model. Parent revocation also
invalidates descendants. Turning a grant back on never revives an old lease. Releasing a parent also
revokes and reclaims all descendant leases, so their reservations cannot accumulate.
Background agents, mailbox turns, nested delegation and codemode batches use the
same admission path. The root and its agents share one OS session sandbox: this
is not independent process isolation between potentially hostile sibling agents.

## Live profile changes

The strict GUI can change a session's saved profile between idle turns. The host
freezes provider admission, prepares the selected policy, asks the worker to apply
that exact selection, verifies the effective model and atomically replaces the
persisted binding. A failed or ambiguous transaction closes the authority;
reopening uses the last durably committed choice. Active provider work or pending
consent refuses the change. The worker cannot nominate a different profile through
the control socket or a transcript record. A provider-wide or thinking-only change
retains the effective model when it is compatible with the selected provider.

## Limits and qualification

There are at most four concurrent delegated leases and four provider operations
per strict session, including nested agents. A session can issue 1024 leases over
its lifetime; the transport admits 10,000 connections and 16 concurrent channels.
Control polling is bounded; active provider authority is rechecked every 100 ms.
The native session budget is 2 GiB with no swap, 256 tasks and two CPUs; each Node
worker receives a 256 MiB old-space limit. These are shared limits, not per-agent
reservations. The prior 768 MiB budget exhausted memory under real nested
runtime startup; the diagnostic recorded the owned cgroup's OOM counter.

The broker catalog is limited to 64 models, including the primary and classifier.
Host binding metadata is limited to 1 MiB and 1024 records and refuses exhaustion.
It is retained across transcript recovery and archives. Automatic reclamation of
unused or failed-admission bindings and explicit fork inheritance remain open.

See the hardening evidence and cumulative review documents for exact test controls.
GLM review of the preceding binding increment was attempted through the approved
route but returned HTTP 429 before any review, so it is not credited. Independent
review of live selection/delegation is also pending; its source packets are prepared. The earlier GUI
startup race fix has its own completed GLM reviews. R1 command replay stays
inactive and excluded. No default activation, installation, main advance or push
is part of this increment.

## Review hardening of live transitions

A successful live profile commit retires all implicit delegates of the previous
root choice, recursively. Independently granted leases remain subject to their
own grant and parent-chain checks. The host consent text distinguishes a single
model from a provider-wide profile. Unavailable optional grant targets are omitted
from admission; they cannot prevent a valid primary from reopening, and this never
reactivates or changes the grant. A page prompt awaiting acceptance blocks a profile
transaction. Missing or failed worker profile initialization blocks input, including
a reload after an earlier valid controller.

Same-target requests coalesce consent. Cancelling its first requester may deny
other waiters; they can retry. A worker question or failed application during a
profile transaction can cause bounded fail-closed revocation, never a false commit.
Native producer slots are retained until verified settlement; forcibly forgetting
a stuck producer would violate the resource-ownership contract. Non-controller
local mode remains a trusted-local route outside this strict transaction contract.
The LSP capability uses the same host lease lifecycle; see `confined-lsp.md`.
