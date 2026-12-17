# Shared provider budgets in strict sessions (COST-B and COST-C)

## Watching and changing a session (COST-C)

From the configured project, use the basename of a strict session already
bound by the host. A path or an agent-selected identifier is refused. No
worker, model request or login starts when you inspect a session.

```sh
sepia-strict self budget --session "$session" show
sepia-strict self budget --session "$session" watch
```

`show` prints one JSON record. `watch` prints it immediately, then checks
every two seconds and writes one line per changed snapshot. Stop with Ctrl+C.
Short-lived calls may finish between samples. Totals include those calls.
The first read accounts for earlier receipts. Subsequent reads revisit pending
calls and newly appended receipts. An update checks the ledger independently
inside the same write transaction used for admission.

In the strict GUI, select a running session and open the budget section in
the side panel. Alerts remain visible when the section is collapsed. Changing
threads cancels the previous view. The regular launcher has no such panel.
The dashboard includes the lead, classifier and delegates, including workers
running isolated tasks. It reveals no requests, credentials or account IDs.

| Reading | Interpretation |
| --- | --- |
| `providerUsd` and `estimatedUsd` | Separate sums of known reported and catalog amounts. A null sum is unavailable. Neither sum should be added to the holds to infer an invoice. |
| `totalTokens`, `missingTokens`, `missingCost` | Known usage and counts without a usable observation, including open calls. A null total is unknown. |
| `pending` and `uncertain` | Admissions without a final receipt, and admissions whose final outcome is uncertain. |
| `committed`, `held` and `remaining` | Local admission accounting in tokens and microdollars. A null remaining amount indicates an uncapped dimension. |
| `forecast` | Full conservative reservation for the next primary call. `calls` is the number of such calls that fit without refunds or other activity. It is null without a ceiling. Delegates and classifiers may have different tariffs. |

A missing model can make the forecast unavailable. The GUI uses the active
primary model. The CLI projects the stored model against the current catalog
without looking up an account. A catalog change can affect this projection
before an already running controller switches models. The broker always makes
the binding admission decision at dispatch.

Alerts identify the affected dimension. `near` starts at 80% of a ceiling
including open holds. `insufficient` means the next full reservation cannot
fit. `exhausted` means nothing remains. `unpriced` means a required forecast
is unavailable. `unknown`, `overrun` and `overflow` mean unresolved exposure,
a call exceeding its reservation, or counters beyond safe arithmetic.
Overrun and overflow block further admissions for a capped dimension.
Treat its counters as incomplete on overflow.

To set a new ceiling or lower one, copy `revision` from the last report.
The example sets 500,000 tokens and USD 2.50. Omit an assignment to keep
that dimension. Use whole decimal digits without separators in the CLI.

```sh
sepia-strict self budget --session "$session" set "$revision" tokens=500000,microUsd=2500000 --confirm
```

The GUI accepts dollars with up to six decimal places and a point or comma.
Review the resulting limits, then confirm or cancel. Zero stops new calls.
Changes cannot raise or remove a ceiling, refund existing calls or cancel
work already admitted. They apply only to this session. The host checks both
limits together. A competing edit to either effective limit invalidates the
review. Ordinary spending does not invalidate it. After `SEPIA_BUDGET_STALE`
or `SEPIA_BUDGET_UNCONFIRMED`, use `show` to read the latest limits before
deciding again. The operator never retries a write automatically. For new sessions, configure the defaults below.

## Setting a ceiling

The host reads `sepia/provider-budget.json` below the strict agent directory
(usually `$XDG_DATA_HOME/sepia/agent`). The following example permits at most
5 million tokens and 25 US dollars of **local exposure per session**.

```json
{
  "version": 1,
  "maxTokens": 5000000,
  "maxMicroUsd": 25000000
}
```

Use one or both limits. Each value is an unsigned safe integer written in
decimal digits. Zero stops admission for that dimension. One dollar equals
1,000,000 microdollars.

Use a private regular file with one link and a maximum size of 4096 bytes.
The supervisor's user must own the agent directory, its `sepia` subdirectory
and the file. Give the owner read access and grant no group or other
permissions on the file (use 0600 or 0400). Replace the file atomically.
The broker refuses links, group or other write access to either parent,
duplicate or unknown settings and invalid values. A worker cannot supply
the file.

The file is optional. Its settings apply independently to every strict session,
including ordinary lead calls, the classifier, every Ultracode workflow,
delegates and concurrent isolated tasks in that session. There is no common
pool across unrelated sessions. Profile changes, session resume, transcript
branching within that host identity, task termination and fresh delegations do
not refill the pool. The regular launcher does not enforce these caps.

Each admission transaction reads the current defaults and keeps the lower of
each configured and previously pinned limit. A refusal for insufficient credit
also pins the tighter limit. Removing or raising a default affects new sessions
only for a previously pinned dimension. A read of the host view never writes
a policy. Settings changes apply at the next admission, without retroactive
cancellation. On first activation the broker imports earlier session calls,
including unresolved ones. Missing historical bounds block the affected
dimension until its exposure is known. A new session starts with a new pool.

## How reservations work

A request must fit in both remaining allowances. One SQLite write transaction
checks the snapshot and records the reservation with the pending call before
dispatch. A denied attempt never invokes the adapter or creates a provider row.
Each controller uses the same durable session ID. Settlement updates the
receipt and the team balance together. The original reservation stays visible
on the call. A lost acknowledgement permits an idempotent rewrite of the
receipt only. Recovery never starts a provider or replays R1.

The forecast uses the host model's full input context window and maximum output
allowance even for a short prompt. This includes room for SDK transformations
and reasoning. Responses reserves at least 16 output tokens. Where the output
field may be omitted, the forecast allows at least a full extra window. For
each tariff tier the input allowance is priced at the largest of the cache
read rate, the cache write rate and twice the input rate (one-hour writes).
The broker adds the output allowance at its output rate, then uses the largest
total across the base tariff and all tiers. It covers the SDK's highest
Responses priority multiplier and rounds the result up once to a microdollar.
A call can require much more room than its eventual bill.

A missing price, a zero base input or output rate, unsafe amount, variable
Anthropic fallback pricing or arbitrary OpenAI sampling overrides prevent a
monetary reservation. Token-only limits remain usable. A subscription with no
trustworthy monetary pricing should use a token ceiling.

| Observation | Treatment |
| --- | --- |
| Completed with positive token usage | Replace the token hold with the actual total. |
| Completed with a provider-reported price | Replace the monetary hold with that amount, rounded up. |
| Catalog estimate, missing field, failure or cancellation | Keep the corresponding hold or a larger observed amount. |
| Observed usage exceeds the forecast | Record the overrun and freeze new capped admissions for that dimension. |
| Arithmetic overflow | Preserve the receipt and freeze that dimension independently. |

These ceilings bound local admissions. Provider billing can differ because of
external charges, stale catalogs, SDK behavior or a provider exceeding a model
limit. A provider overrun cannot be undone. The remaining balance never goes
negative. With estimates alone, each call continues to occupy its full
monetary reservation even after it completes.

## Host observation and EVAL

`providerBudget(agentDirectory, session)` from `supervisor/provider-accounting.ts`
returns the effective limits, committed amounts, outstanding holds, remaining
allowances and counts of unknown or exceeded bounds. A null remaining amount
means that dimension has no ceiling. A zero remaining amount may also indicate
an unresolved exposure, overrun or overflow. In an overflowed dimension, treat
its counters as incomplete. `providerCalls` exposes the original reservation or
null for an older call without a forecast. See [the accounting contract](provider-accounting.md)
for `providerTotals`. EVAL should keep the actual observations separate from
the amounts reserved. A refusal is still surfaced as a generic broker error in
the worker. The host supplies the independent budget report and alerts described above.

## Upgrading a development COST-A store

Stop all earlier strict controllers sharing the agent directory before adopting
COST-B. Keep them stopped from review through migration of the same ledger.
Keep a private offline backup of the stopped store. The first new
admission upgrades the exact previous schema under a write lock, provided no
old row is pending. COST-B can read the legacy schema
without triggering migration. The old binary cannot use the upgraded schema.

If an earlier crash left pending rows, automatic migration refuses to proceed.
The trusted host can inspect `legacyProviderCutover(agentDirectory)`. After the
operator verifies that every old owner is stopped, review the returned pending
count and last ID. Only then call `migrateStoppedProviders(agentDirectory,
{ ...review, ownersStopped: true })` from the host module. The transaction
rechecks the pending count and last ID. It preserves every old pending row
as unresolved and does not contact the provider. This confirmation is an operator attestation.
There is no worker endpoint for it. Never overwrite newer receipts with an
old backup. Rollback after new admissions requires keeping the upgraded store
and a compatible reader to preserve all exposure.
