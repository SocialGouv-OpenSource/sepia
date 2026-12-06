# Models and authority in strict sessions

The public strict launcher selects a host policy before admitting a CLI or GUI
worker. A new CLI session uses the saved default profile; GUI creation can select
another saved profile. The profile snapshot, its chosen model and a random host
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
The worker never receives the private grants file. Its legacy agent-tool approval
and lease-publication flow has not yet been transported to this host controller;
this increment does not claim complete strict subagent delegation.

## Limits and qualification

Live profile changes remain refused. Choose a profile for a new session; restarting
an existing transcript retains its stored choice. Catalog/grant additions require
a fresh admission; account, definition or grant revocation affects active calls.
The broker catalog is limited to 64 models, including the primary and classifier.
Host binding metadata is limited to 1 MiB and 1024 records and refuses exhaustion.
It is retained across transcript recovery and archives. Automatic reclamation of
unused or failed-admission bindings and explicit fork inheritance remain open.

See the hardening evidence and cumulative review documents for exact test controls.
GLM review of these new binding modules was attempted through the approved route
but returned HTTP 429 before any review, so it is not credited. The earlier GUI
startup race fix has its own completed GLM reviews. R1 command replay stays
inactive and excluded. No default activation, installation, main advance or push
is part of this increment.
