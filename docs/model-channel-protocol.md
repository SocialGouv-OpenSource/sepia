# Supervisor model channel, version 1

Status: development component, not connected to a production launcher. This is the
bounded transport seam for the S1 broker prerequisite of ADR 0003. It does not
close H0's CLI/GUI/classifier/child integration gate.

## Authority and ownership

`supervisor/model-channel.ts` owns no listener and opens no credential file. The
trusted supervisor creates a `modelLease` with an explicit map of model references
to trusted adapter functions, finite connection/concurrency budgets, byte/token
bounds and deadlines. It attaches only connected Unix sockets belonging to the worker
launch record it created. Requests contain no session identity, child PID, grant,
profile mutation, URL, authentication header or provider override.
TCP connections are refused even if the supervisor accidentally attaches one.

This API is internal authority, not a worker-accessible RPC. The eventual launcher
must give each worker only its own channel, prevent sibling/host access, and revoke
the previous owner before takeover. Putting a shared socket address or a claimed
worker ID into an environment variable would not satisfy that contract. A socket
transport alone does not authenticate a worker.

A connected socket keeps its first assigned capability; reattaching it to the same
or another lease has no effect. The model map and scalar budgets are read once,
copied and validated when the lease is created. Map iteration is itself bounded. Model names
are opaque approved references. A provider adapter is selected only from that map;
no request can create an adapter or redirect its authenticated transport.

## Wire format

One UTF-8 JSON request followed by a single LF per connection:

```json
{"version":1,"model":"approved/model","messages":[{"role":"user","content":"hello"}],"maxTokens":128}
```

These are the only top-level fields. The model must be approved, the message array
must contain 1–1,024 entries, and the token ceiling must be a positive integer no
larger than the scope's ceiling. The complete request including LF is bounded.
The client keeps its write side open while awaiting the response: a write EOF is
cancellation, independently of the server's `allowHalfOpen` setting.
Fragmented input is copied once per chunk into a bounded buffer; it is not rebuilt
on every incoming byte. Invalid UTF-8 and additional frames are refused.

`messages` is untrusted data. The trusted adapter must validate and normalize the
current pinned pi message schema before calling a provider. The transport does not
claim full message-schema validation. The adapter receives only model, messages,
maxTokens and a cancellation signal. Authentication and fixed provider transport
options belong to the adapter; never merge message data into those options.

The adapter returns `{ events, settled }`. `events` is an async iterable;
`settled` is a promise covering the actual provider work, including any producer
independent of that iterable. Merely returning from an event iterator is not
evidence that provider work has stopped. Rejections are observed immediately.

Each adapter event is returned as `{"type":"event","event":…}` followed by LF.
After both the event iteration and producer settlement succeed, completion ends with `{"type":"end"}` and closes the socket. Each
encoded frame and the complete event stream are bounded. Both budgets must fit
at least the 15-byte terminal record. Writes wait for the
socket's write callback, so upstream iteration does not outrun backpressure.
Serialization currently occurs in the trusted adapter process before the encoded
size check; upstream response parsing/allocation needs its own bound.

Failures use fixed `request`, `model`, `deadline`, `response` or `provider` codes.
No exception text or request content is copied into a diagnostic. Those fixed
diagnostic records are outside the event-byte budget. Revocation and exhausted
connection capacity may close the socket without a record. EOF without `end` is
an interrupted request, never proof that the provider did no work or incurred no
charge. The transport does not retry it.

## Cancellation and limits

The request deadline starts at attachment, covering incomplete input, provider
work and blocked output. Disconnection aborts the provider signal. Revocation
aborts active requests and refuses later attachments; the lease also expires on
its own deadline. Malformed accepted connections consume its lifetime budget.

A channel keeps its active slot until the socket closes, producer work settles
and the event iterator exits (including `return()` after a stream failure). A
closed client cannot release that slot and start unlimited parallel provider work.
An inconsistent adapter whose producer settles but whose iterator never exits
still consumes its slot: retained iterator continuations are not abandoned to
admit more work. This conservative refusal needs supervisor recovery; it is not
a claim that every broken adapter can recover within the JavaScript process.
Refused sockets also remain revocable until their actual close.
The independent supervisor still needs to terminate a stuck broker process; a
JavaScript timer cannot terminate a blocked JavaScript event loop.

Connection/token limits are not a monetary spend guarantee. Real provider adapters
must account for usage, retry policy and possibly billable interrupted requests.
No live provider, credentials, GUI routes, namespace launcher or child-grant path
is wired through this component yet. Its tests use synthetic socket fixtures,
including a refused TCP connection on isolated loopback.
