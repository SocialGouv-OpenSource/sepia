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
fields (`model` and `messages`, `model` and `input`, `model`, `messages` and `max_tokens`; a model
that is not empty, a conversation that holds something, each of its entries with the envelope its
SDK types it with (a `role` for openai-completions; a `role` and a `content` for anthropic-messages;
for openai-responses a message, without a `type` or of type `message`, with a `role` and a
`content`, or an item of another type the SDK declares,
a `function_call` with its `arguments`, `call_id` and `name`, a `function_call_output` with its
`output`), an output ceiling that is a number or null, `max_output_tokens` 16 at least) with
`stream: true` is refused with 400 `invalid_request_error`; for `openai-completions` and
`anthropic-messages`, whose models are given `compat.sendSessionAffinityHeaders`, a request that
names no session (by an affinity header of pi's, or by `x-opencode-session`, the header pi sends to
OpenCode) is refused with 400 MissingSessionID, as OpenCode's gateway refuses one; an answer to a
request whose output ceiling is below 2048 tokens, or that gives none, is cut with a length stop,
as a model that reasons before it answers is; the ceiling is read from the family's own field
(`max_tokens` or `max_completion_tokens`, `max_output_tokens`, `max_tokens`), never another
family's. A request to another path is refused with 404 and
counted. Its models have a context of 200 000 tokens and an output ceiling of 8192, so pi's own cap
of the ceiling to what the context leaves (`clampMaxTokensToContext`) never brings it under that
term.
`test/fault-provider.test.ts` holds these terms without a pi. Each comes from the SDK's type of the
request or from pi's source; the fault provider does not refuse what no source here says a real
endpoint refuses: both `max_tokens` and `max_completion_tokens`, a model or an input of blanks, a
ceiling below 1 or not whole (Anthropic takes 0 to warm its cache), a request without the
`anthropic-version` header the Anthropic SDK always sends. pi sends one ceiling field of the two
(`ai/src/api/openai-completions.ts:835`) and that header with every Anthropic request.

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

- **held**: the session ran its prompts, its last answer ended as an answer pi finished
  (`stopReason` `stop`), and every check held, whatever the provider refused on the way and pi
  recovered from.
- **blocked**: the session stopped short, and what stopped it is a refusal for quota (a 429, an
  exhausted quota or a usage limit named by the identifier a provider gives it) or for
  authentication (a 401, a 403, a key missing or invalid). Stopped short means the harness threw,
  the session saved no answer, or its last answer ended otherwise than on `stop`. Only the last
  answer's error message (`stopReason` `error`) is read from the session file, then the first line
  of the harness's error: pi keeps an attempt it retried in the file, and a refusal it recovered
  from says nothing of why a later check failed. A last answer that ended on `aborted`, `length`
  (cut at its output ceiling), `toolUse`, `pending`, `deferred` or a value pi's `StopReason` does
  not hold is never read as a refusal, nor is any text it streamed, whatever the harness's error
  says; an error without a message stops the session all the same.
- **failed**: anything else: a check that failed after pi recovered from a refusal, a session that
  stopped on an error that is no refusal or on any other stop but `stop` (every check true or not),
  a scenario that judged nothing, a session whose file cannot be read or that saved none.

Each scenario starts pi with a session id of its own (`--session-id`, a UUID), and pi creates its
session under that id in the folder of the project (`coding-agent/src/main.ts:483-495`). The
session file is the `.jsonl` file of a folder of `<agent directory>/sessions/` whose first line is
pi's session header holding that id and that project, and no other: none, or more than one, leaves
the scenario unjudged; no order of the files is read, so a session written later beside it, or any
other `.jsonl` file under the agent directory, is none of it. No scenario starts another session in
its folder (`/new`, a fork, a resume), and a subagent runs with `--no-session`. A line of the file
that is no JSON object makes it unreadable, since it may be the last answer cut short.

A scenario whose checks only say that nothing happened has a check that the model answered (`plan`:
the last answer holds text; whether that answer stopped the session is read from the file), and a check of what a tool reported reads that tool's own result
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

- A run qualified through the strict carrier's broker cannot read `blocked`. The broker hands pi a
  fixed text in the place of the provider's error, `The model request could not be completed.` (in
  French `Impossible de terminer la requête au modèle.`; the key `model.brokerRefused`, written by
  `bin/broker-provider.mjs` for a refused stream and a refused login), with no status and no
  provider message: a quota or authentication refusal of the provider reads `failed`, as any
  other error does. `task test:real` qualifies `bin/pi`, the documented path, where pi writes the
  provider's own error. `test/real-sessions-classify.test.ts` holds both texts to `failed`.
- Live qualification covers one gateway (OpenCode Go) of one family. Nothing qualifies a real
  `openai-responses` or `anthropic-messages` endpoint, or a model's judgement as the classifier
  beyond the five runs of one scenario written in `CLAUDE.md`.
- A refusal is recognised by the status pi writes, and only where pi's producers write one (each
  API in the forms of its own producer, below): at the
  start of the message (`<status> <message>`, `<status>: <body>`), after a prefix
  (`<provider> API error (<status>):`, `llama.cpp error (<status>):`), behind the notice of a retry
  delay refused, or as the `error.code` of a body the Google SDK folds into its message, alone, as
  the first item of a list, or, for an error inside a stream, behind `got status: <status>. `, the
  status read up to the first `. {`. 401 and 403 are refusals for authentication, 429 for quota,
  and any other status is none whatever its body says: Anthropic's answer to a spent credit balance
  and Google's to an invalid key, both said to come as a 400, are failures, not blocks. Without a
  status, by pi's own messages (`No API key found for`, `No API key for provider:`, `No API key
  provided for provider`, `No API key for <provider>/<model>`, `Authentication failed for`, `API key
  auth failed for provider`, `OAuth refresh failed for`, `OAuth auth derivation failed for`,
  `Provider is not configured:`, Codex's `You have hit your ChatGPT usage limit`), the AWS SDK's
  `Could not load credentials from any providers`, the type of an Anthropic error event inside a
  stream (`authentication_error`, `permission_error`, `rate_limit_error`, `billing_error`), the code
  at the start of an OpenAI Responses error or failed event (`rate_limit_exceeded`,
  `insufficient_quota`, and the two `subscription_sharing_…` limits), and the name of a Bedrock
  exception (`AccessDeniedException`, `ExpiredTokenException`, `InvalidSignatureException`,
  throttling, a service quota). No word of prose counts, the account limits pi lists in
  `ai/src/utils/retry.ts` included ("available balance", "Monthly usage limit reached", "quota
  exceeded"): a validation error or a 400 that refuses nothing may quote them.
  `test/real-sessions-classify.test.ts` holds it on texts the SDKs pi depends on and pi's own
  formatting make, in both directions, among them what pi's Bedrock, Google, Codex, OpenAI Responses
  and Anthropic stream functions write of answers given in place of the network
  (`test/fixtures/refusals-written.ts`). A refusal on the last answer blocks the scenario even where
  that answer was a step the checks did not need. The classifier of auto mode refused for quota
  shows as a question and a failed check, not as a block; so does a subagent's provider error.
- The last answer's error is read with the `api` pi saves beside it (`ai/src/types.ts:596`), as that
  API's producer writes, since some of them write a provider's own message raw, with no status: a
  status at the start counts for `anthropic-messages` and Google in every form above; for
  `openai-completions` only as `<status>: <JSON object>`, `<status> status code (no body)` or behind
  the notice of a delay refused, since the OpenAI SDK writes a stream's error event raw ("429 tokens
  requested exceed the context window" is a 400, not a 429); for `openai-responses`,
  `azure-openai-responses` and `mistral-conversations` only behind their own prefix
  (`OpenAI API error (429):`), the code of a Responses event only as `Error Code <code>:`; for
  `openai-codex-responses` neither a status nor a code, which Codex never writes (its 400 writes the
  body's message as it is), only its own sentence of a usage limit; for Bedrock its exception's name
  and the AWS SDK's missing credentials. pi's own messages of a missing or refused credential count
  for every API; an API this list does not name (one named like a property of every object
  included) is read for those alone. The first line of the harness's error, which no API wrote, is
  read in every form. The API does not tell a producer's own sentence from a provider's message that
  is exactly that sentence: a Codex 400 whose body's message is Codex's sentence of a usage limit, or
  pi's `No API key for provider:`, reads blocked (held in `test/real-sessions-classify.test.ts` on
  what the producer writes).
- Read as failures, not blocks, where pi's text does not say a refusal: a Bedrock answer without an
  exception's name, written `Unknown: <message>` with its status lost (a gateway's 403 or 429
  included), and a name the SDK does not model (`UnrecognizedClientException`); a Codex refusal
  written as its body's words alone (a 401 or a 403 whose body names no usage limit); Codex's
  `Server requested <n>s retry delay (max: <m>s)`, the same words for a 429 and a 503; an OpenAI
  Responses `error` event named as such, whose code the OpenAI SDK drops, and a failed event's
  `<code>: <message>`, the same words a raw message may start with; an OpenAI Completions 429 whose
  body is no JSON (`429 Too Many Requests`), written as a stream's raw error is; the failures of pi's
  credential store (`Credential store read failed for`, `… modify failed for`) and a token a caller
  asked to last longer (`OAuth refresh returned a token that expires too soon`); a status-less
  message of an account limit in words alone. Whether Google's endpoint sends a list as the body of
  a refused request under `alt=sse`, which its SDK asks for, is not shown here: the SDK writes one
  as it gets it.
- The synthetic provider streams each answer in a few events: pacing, very long streams, HTTP/2,
  WebSocket transports (Codex) and a provider that echoes the key in its error body are not
  exercised. pi would show such a body as written.
- Whether pi retries a reset connection or a stream cut inside an event depends on the text of the
  error the SDK or the transport gives; the tests take the next answer either way and do not hold it.
- `Retry-After` given as an HTTP date, and `retry-after-ms`, are read by pi but not exercised.
