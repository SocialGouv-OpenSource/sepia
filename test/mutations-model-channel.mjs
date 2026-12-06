// Scoped model-channel guards, including corrective review regressions.
export const mutations = [
  {
    "name": "S1 model channel oversized scope",
    "file": "supervisor/model-channel.ts",
    "find": "!integer(requestBytes, 4 << 20)",
    "replace": "false",
    "expect": "model channel refuses invalid supervisor scopes",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel mutable authority",
    "file": "supervisor/model-channel.ts",
    "find": "const models = new Map<string, ModelAdapter>();",
    "replace": "const models = givenModels as Map<string, ModelAdapter>;",
    "expect": "model channel snapshots authority and enforces a finite connection budget",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel connection budget",
    "file": "supervisor/model-channel.ts",
    "find": "attached >= maxConnections",
    "replace": "false",
    "expect": "model channel snapshots authority and enforces a finite connection budget",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel active capacity",
    "file": "supervisor/model-channel.ts",
    "find": "active.size >= maxActive",
    "replace": "false",
    "expect": "model channel cancellation keeps an uncooperative provider in its capacity slot",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel revocation",
    "file": "supervisor/model-channel.ts",
    "find": "revoked = true;",
    "replace": "revoked = false;",
    "expect": "model channel revocation aborts active work and refuses later attachments",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel input bytes",
    "file": "supervisor/model-channel.ts",
    "find": "received + bytes.length > requestBytes",
    "replace": "false",
    "expect": "model channel bounds fragmented input and rejects a second request on the same connection",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel UTF-8",
    "file": "supervisor/model-channel.ts",
    "find": "fatal: true",
    "replace": "fatal: false",
    "expect": "model channel refuses transport overrides, unknown models and malformed envelopes before calling a provider",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel transport overrides",
    "file": "supervisor/model-channel.ts",
    "find": "Object.keys(data).filter(k=>k!==\"context\").sort().join(\",\") !== \"maxTokens,messages,model,version\"",
    "replace": "false",
    "expect": "model channel refuses transport overrides, unknown models and malformed envelopes before calling a provider",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel protocol version",
    "file": "supervisor/model-channel.ts",
    "find": "data.version !== 1",
    "replace": "false",
    "expect": "model channel refuses transport overrides, unknown models and malformed envelopes before calling a provider",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel empty context",
    "file": "supervisor/model-channel.ts",
    "find": "data.messages.length === 0",
    "replace": "false",
    "expect": "model channel refuses transport overrides, unknown models and malformed envelopes before calling a provider",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel output token budget",
    "file": "supervisor/model-channel.ts",
    "find": "!integer(data.maxTokens, maxTokens)",
    "replace": "false",
    "expect": "model channel refuses transport overrides, unknown models and malformed envelopes before calling a provider",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel model selection",
    "file": "supervisor/model-channel.ts",
    "find": "adapter = resolveModel ? resolveModel(request.model) : models.get(request.model);",
    "replace": "adapter = models.values().next().value;",
    "expect": "model channel refuses transport overrides, unknown models and malformed envelopes before calling a provider",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel second frame",
    "file": "supervisor/model-channel.ts",
    "find": "if (started) { fail(\"request\"); return; }",
    "replace": "if (false && started) { fail(\"request\"); return; }",
    "expect": "model channel cancels an active request when a second frame arrives",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel request deadline",
    "file": "supervisor/model-channel.ts",
    "find": "setTimeout(() => fail(\"deadline\"), requestMs)",
    "replace": "setTimeout(() => {}, requestMs)",
    "expect": "model channel deadlines cover both partial requests and stalled providers",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel lease expiry",
    "file": "supervisor/model-channel.ts",
    "find": "setTimeout(revoke, leaseMs)",
    "replace": "setTimeout(() => {}, leaseMs)",
    "expect": "model channel lease expiry refuses new work",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel frame budget",
    "file": "supervisor/model-channel.ts",
    "find": "size > frameBytes",
    "replace": "false",
    "expect": "model channel limits each response frame and the complete stream",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel stream budget",
    "file": "supervisor/model-channel.ts",
    "find": "sent + size > responseBytes",
    "replace": "false",
    "expect": "model channel limits each response frame and the complete stream",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel cancelled capacity",
    "file": "supervisor/model-channel.ts",
    "find": "if (!closed || !finished) return;",
    "replace": "if (!closed) return;",
    "expect": "model channel cancellation keeps an uncooperative provider in its capacity slot",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel copied token authority",
    "file": "supervisor/model-channel.ts",
    "find": "integer(data.maxTokens, maxTokens)",
    "replace": "integer(data.maxTokens, scope.maxTokens)",
    "expect": "model channel snapshots authority and enforces a finite connection budget",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel source reader census",
    "file": "test/named-code.test.ts",
    "find": "...(readdirSync(path.join(root, \"supervisor\"), { recursive: true }) as string[]).filter((name) => name.endsWith(\".ts\")).map((name) => path.join(\"supervisor\", name)),",
    "replace": "",
    "expect": "is read through one function, which reads a regular file and nothing else: no other file of this package opens one by itself",
    "tests": [
      "test/named-code.test.ts"
    ]
  },
  {
    "name": "S1 model channel refuses TCP",
    "file": "supervisor/model-channel.ts",
    "find": "socket.remoteAddress !== undefined",
    "replace": "false",
    "expect": "model channel refuses a TCP connection even when a supervisor attaches it",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel duplicate ownership",
    "file": "supervisor/model-channel.ts",
    "find": "if (ownedSockets.has(socket)) return;",
    "replace": "",
    "expect": "model channel binds a connected socket to one capability only",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel forgotten refused socket",
    "file": "supervisor/model-channel.ts",
    "find": "// Diagnostics are fixed codes.",
    "replace": "if (!started) active.delete(channel);\n\t\t\t// Diagnostics are fixed codes.",
    "expect": "model channel revokes a refused connection until its socket actually closes",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel unfinished hidden producer",
    "file": "supervisor/model-channel.ts",
    "find": "await settled;\n\t\t\t\tfinished = true;",
    "replace": "finished = true;",
    "expect": "model channel retains provider work after a stream with no return method stops",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel premature terminal",
    "file": "supervisor/model-channel.ts",
    "find": "if (!await settled) throw new Error();",
    "replace": "",
    "expect": "model channel waits for producer settlement before reporting success",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel unobserved producer rejection",
    "file": "supervisor/model-channel.ts",
    "find": "settled = operation.settled.then(() => true, () => { fail(\"provider\"); return false; });",
    "replace": "settled = operation.settled.then(() => true, () => false);",
    "expect": "model channel observes producer rejection while its iterator is stalled",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel ignored write EOF",
    "file": "supervisor/model-channel.ts",
    "find": "socket.once(\"end\", () => { abort.abort(); socket.destroy(); });",
    "replace": "",
    "expect": "model channel treats client write EOF as cancellation with either server half-close setting",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel impossible terminal budget",
    "file": "supervisor/model-channel.ts",
    "find": " || frameBytes < terminalBytes",
    "replace": "",
    "expect": "model channel rejects budgets that cannot encode its terminal record",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 model channel unbounded map iteration",
    "file": "supervisor/model-channel.ts",
    "find": "++entries > 64",
    "replace": "false",
    "expect": "model channel bounds the actual model map iteration rather than trusting its size",
    "tests": [
      "test/model-channel.test.ts"
    ]
  }
];
