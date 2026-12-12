# Model qualification

What this package claims of the models it is used with, how each claim is checked, and what is
not checked. Two kinds of evidence, never mixed:

- **synthetic**: real pi processes against a provider of the loopback that fails on purpose
  (`test/fixtures/fault-provider.ts`, driven by `test/e2e/provider-faults.e2e.ts`). Part of
  `task test:e2e`. It qualifies pi's handling of a provider, not any model.
- **live**: seven sessions against a real model (`test/real/sessions.ts`, `task test:real`). Not part
  of `task check`: it needs a provider's credentials and spends a little quota.

## Support matrix

| API family (pi) | Synthetic faults | Live |
|---|---|---|
| `openai-completions` | all of the list below | through OpenCode Go (`opencode-go/glm-5.3`, `kimi-k3`), the classifier `glm-5.3-flash` |
| `openai-responses` | all of the list below | not qualified |
| `anthropic-messages` | all of the list below | not qualified (`/login anthropic` is the user's step) |
| other families of pi (Google, Bedrock, Mistral, Codex…) | none | none |

Synthetic faults, each in a real pi session in bypass mode, per family:

- 401, and 403 then a 429 that names an exhausted quota: the error reaches RPC as an assistant
  message with `stopReason: "error"` and the status in its message; none is retried; the next
  answer is taken.
- 429, 500 then 529 (Anthropic's overloaded): each is retried by the session, three retries, the
  answer arrives, `auto_retry_end` says success.
- 500 four times: the first request and three retries, no more; the error is shown; the session goes on.
- A stream cut between two events, a tool call begun (the failed answer holds the call): no tool
  runs, the error is the family's own ("Stream ended without finish_reason", "OpenAI Responses
  stream ended before a terminal response event", "Anthropic stream ended before message_stop"),
  retried once, the saved session resumes.
- A tool call whose arguments are not whole JSON, in a stream that ends normally: the call is
  refused before it runs (`Invalid arguments for tool "write"`), the file is not written, the model
  is asked again, no retry of the provider's, the saved session resumes.
- A connection reset mid-stream, and a stream cut inside an event: a visible error each, no tool
  runs, the session goes on (whether pi retries them by itself depends on the words of the error,
  which the test does not hold).
- A stream that never ends: an RPC `abort` ends the run within 5 s, `stopReason: "aborted"`, never
  retried, the provider sees the connection dropped.
- A 500 while pi waits 30 s to retry it: an RPC `abort` ends the run within 5 s,
  `auto_retry_end` says `success: false` with `finalError: "Retry cancelled"`, and the provider
  gets no further request.
- `Retry-After: 1` with the provider layer on (`retry.provider.maxRetries: 1`): the retry comes at
  least 950 ms after the 429, and the session sees no error.
- `Retry-After: 120` above the cap (`retry.provider.maxRetryDelayMs: 1000`): the provider layer
  refuses to wait ("Server requested 120s retry delay (max: 1s)"), and the session's own retry
  answers at once.
- In every case: the session file pi saved parses line by line, and a new pi started on it with
  `--continue` holds the earlier prompt and answers the next good answer of the provider.
- In every case: the key, given by a variable of the environment (`$FAULT_PROVIDER_API_KEY` in
  models.json) and unique to the session, is sent with every request and appears in nothing pi
  wrote: its output, its error output, and every file under the sandbox, the session files, the
  home folder and the temporary directory of each process included (both are put under the
  sandbox). The data root of a store (`XDG_DATA_HOME`) stays where the run has it and is not read.

The fault provider keeps the terms of a real one: a request without the key is refused with 401
whatever the script says; a request that is no POST of a JSON object holding the family's required
fields (`model` and `messages`, `model` and `input`, `model`, `messages` and `max_tokens`) with
`stream: true` is refused with 400 `invalid_request_error`; for `openai-completions` and
`anthropic-messages`, whose models are given `compat.sendSessionAffinityHeaders`, a request that
names no session (by an affinity header of pi's, or by `x-opencode-session`, the header pi sends to
OpenCode) is refused with 400 MissingSessionID, as OpenCode's gateway refuses one; an answer to a
request whose output ceiling is below 2048 tokens, or that gives none, is cut with a length stop,
as a model that reasons before it answers is. A request to another path is refused with 404 and
counted. Its models have a context of 200 000 tokens and an output ceiling of 8192, so pi's own cap
of the ceiling to what the context leaves (`clampMaxTokensToContext`) never brings it under that
term.
`test/fault-provider.test.ts` holds these terms without a pi.

## How pi 1.5.2 handles a provider error

Read in `.repos/pi/packages` at the pinned tag; the tests assert what is written here.

- Two retry layers. The provider's HTTP layer (`ai/src/utils/provider-retry.ts`) retries 408, 409,
  429 and 5xx, honours `retry-after-ms` and `Retry-After`, and refuses a delay above
  `retry.provider.maxRetryDelayMs` (60 s by default) with an error. It is **off by default**:
  `retry.provider.maxRetries` is unset, and the SDKs are called with `maxRetries: 0`.
- The session's layer (`coding-agent/src/core/agent-session.ts`, `_prepareRetry`) retries an answer
  whose error text matches `isRetryableAssistantError` (`ai/src/utils/retry.ts`): 429 and 5xx as
  tokens, "overloaded", rate limits, a stream that ended early, transport errors, "retry delay".
  An exhausted quota (`insufficient_quota`, `GoUsageLimitError`, "available balance", billing, Z.ai's
  1308) is not retried; neither is a 401 or a 403. Defaults: 3 retries, 2 s, 4 s, 8 s; Retry-After is
  not read at this layer. It emits `auto_retry_start` and `auto_retry_end` over RPC, and keeps the
  failed attempt in the session file while leaving it out of what the model is sent.
- An answer that ended on an error or an abort runs none of its tool calls
  (`agent/src/agent-loop.ts`). A call whose arguments are not whole JSON at its end carries
  `argumentsError` (`ai/src/utils/json-parse.ts`: the repair only escapes, it never closes JSON),
  and validation refuses it before the permission checks are asked.
- An error body is shown as the provider wrote it, up to 4000 characters
  (`ai/src/utils/error-body.ts`). pi does not redact it.

The synthetic tests bound the session's retries in the agent directory's `settings.json`
(`retry: { maxRetries: 3, baseDelayMs: 20, maxAgentDelayMs: 100, provider: { maxRetries: 0,
maxRetryDelayMs: 1000 } }`, the provider layer turned on only where a test says so), so that a
retry costs milliseconds; the code paths are the defaults'.

## Live runs: held, failed, blocked

Each scenario of `test/real/sessions.ts` is judged by `test/real/classify.ts`:

- **held**: the session ran its prompts, its last answer did not end on an error, and every check
  held, whatever the provider refused on the way and pi recovered from.
- **blocked**: the session stopped short, and what stopped it is a refusal for quota (a 429, an
  exhausted quota, a usage limit, billing, Z.ai's 1308) or for authentication (a 401, a 403, a key
  missing or invalid). Stopped short means the harness threw, or the session's last answer ended on
  an error. Only the last answer's error is read from the session file, then the first line of the
  harness's error: pi keeps an attempt it retried in the file, and a refusal it recovered from says
  nothing of why a later check failed.
- **failed**: anything else: a check that failed after pi recovered from a refusal, a session that
  stopped on an error that is no refusal (every check true or not), a scenario that judged nothing.

A scenario whose checks only say that nothing happened has a check that the model answered (`plan`:
the last answer holds text), and a check of what a tool reported reads that tool's own result
(`agent`, `browser`: the agent tool's result names the files or the heading, never the lead's
words or another tool's result).

**Blocked is never a pass** (Jo's decision, 2026-12-11): it says nothing of the model. The run ends
with **0** when every scenario held, **1** when one failed (blocked ones beside it or not, and when
no scenario ran), **3** when none failed and one was blocked; **2** for an unknown scenario name.

The outcome is the receipt and the status together. The receipt carries the counts of each status
and the exit status the run computed; before anything else the run replaces the file `REAL_RECEIPT`
names with one that says `incomplete: true` and `exitCode: null`, so a run that ends before its last
line (a throw, a kill, `--plan`, an unknown name) leaves no earlier receipt behind. The status of
`node test/real/sessions.ts` run directly is the receipt's `exitCode`. Run through
`scripts/scratch.mjs`, the status may be the script's own: it gives its verdict once the run has
written its receipt, so a pi started by its name alone ends with 3 beside a receipt that may say 0;
a 2 may be a misuse of the script. Run through `task`, every non-zero status becomes 201. **A status
that differs from the receipt's `exitCode` is a failed run**: a 3 whose receipt says 0 is the decoy,
not a blocked scenario; an `incomplete` receipt is a run that did not finish.

The receipt is JSON: the model, the other model, the time, and per scenario its name, status,
reason code (`all-checks-held`, `check-failed`, `session-error`, `no-check`, `provider-auth`,
`provider-quota`), model, duration, and the descriptions of the checks that failed. It holds no
error text: a provider may put in an error anything it was sent, a key included. Nor does what the
run prints: of a session, each dialog's answer, each tool's name and whether its result was an
error, and the size of every text (a question's title, a result, a notification, the last answer,
the session's error), never the text.

## How to run

```sh
# What a live run would do and need, starting nothing and spending nothing: the scenarios, and the
# names of the variables pi reads each model's key from (never their values).
REAL_MODEL=opencode-go/glm-5.3 node scripts/scratch.mjs node test/real/sessions.ts --plan

# Live: every scenario, or the ones named; the receipt to a file, or printed at the end.
REAL_MODEL=opencode-go/glm-5.3 REAL_OTHER_MODEL=opencode-go/kimi-k3 REAL_RECEIPT=/tmp/receipt.json task test:real
task test:real -- write plan

# Synthetic.
node scripts/scratch.mjs node --test test/fault-provider.test.ts test/real-sessions-classify.test.ts
node scripts/scratch.mjs node --test test/e2e/provider-faults.e2e.ts
```

`--plan` reads the names from pi's own table (`findEnvKeys` of `@earendil-works/pi-ai/compat`),
handed an environment of its own in which every name is set: the real one is not read. The
credentials of a live run come from the environment alone: each scenario's agent directory is new,
with no login.

## Limits

- Live qualification covers one gateway (OpenCode Go) of one family. Nothing qualifies a real
  `openai-responses` or `anthropic-messages` endpoint, or a model's judgement as the classifier
  beyond the five runs of one scenario written in `CLAUDE.md`.
- A refusal is recognised by the status pi writes, and only where pi's producers write one: at the
  start of the message (`<status> <message>`, `<status>: <body>`), after a prefix
  (`<provider> API error (<status>):`), behind the notice of a retry delay refused, or as the
  `error.code` of a body the Google SDK folds into its message. 401 and 403 are refusals for
  authentication, 429 for quota, and any other status is none whatever its body says: Anthropic's
  answer to a spent credit balance and Google's to an invalid key, both said to come as a 400, are
  failures, not blocks. Without a status, by pi's own messages (`No API key found for`,
  `Authentication failed for`, `API key auth failed for provider`, `OAuth refresh failed for`,
  `Provider is not configured:`), the type of an error event inside a stream
  (`authentication_error`, `permission_error`, `rate_limit_error`), the account limits pi itself does
  not retry (`ai/src/utils/retry.ts`), and the name of a Bedrock exception. A provider that refuses in
  other words is a failure, not a block: the narrow reading keeps a model's failure from passing for a
  block. `test/real-sessions-classify.test.ts` holds it on texts the SDKs pi depends on and pi's own
  formatting make, in both directions. A refusal on the last answer blocks the scenario even where
  that answer was a step the checks did not need. The classifier of auto mode refused for quota shows as a question and a failed check,
  not as a block; so does a subagent's provider error.
- The synthetic provider streams each answer in a few events: pacing, very long streams, HTTP/2,
  WebSocket transports (Codex) and a provider that echoes the key in its error body are not
  exercised. pi would show such a body as written.
- Whether pi retries a reset connection or a stream cut inside an event depends on the text of the
  error the SDK or the transport gives; the tests take the next answer either way and do not hold it.
- `Retry-After` given as an HTTP date, and `retry-after-ms`, are read by pi but not exercised.
