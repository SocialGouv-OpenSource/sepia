export const mutations = [
 { name: "S1 provider independent deadline omitted", file: "supervisor/provider-host.mjs", find: 'setTimeout(() => process.exit(1), requestMs + 1000);', replace: 'setTimeout(() => {}, requestMs + 1000);', expect: "provider subprocess deadline remains live while its owner is suspended", tests: ["test/provider-process.test.ts"] },
 { name: "S1 provider owner death ignored", file: "supervisor/provider-host.mjs", find: 'life.on("end", () => process.exit(1));', replace: 'life.on("end", () => {});', expect: "provider subprocess stops when its owning process is killed", tests: ["test/provider-process.test.ts"] },
  {
    "name": "S1 provider mutable authority",
    "file": "supervisor/provider-process.ts",
    "find": "const given: ProviderAuthority = JSON.parse(encoded);",
    "replace": "const given: ProviderAuthority = authority;",
    "expect": "provider subprocess uses the real SDK with fixed authority and preserves tool events",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider oversized authority",
    "file": "supervisor/provider-process.ts",
    "find": "Buffer.byteLength(encoded) > 65536",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider invalid request budget",
    "file": "supervisor/provider-process.ts",
    "find": "requestBytes < 1",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider invalid deadline",
    "file": "supervisor/provider-process.ts",
    "find": "requestMs < 10",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider oversized response budget",
    "file": "supervisor/provider-process.ts",
    "find": "responseBytes > 64 << 20",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider invalid frame budget",
    "file": "supervisor/provider-process.ts",
    "find": "frameBytes > responseBytes",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider unsupported API",
    "file": "supervisor/provider-process.ts",
    "find": "!apis.has(given.model.api)",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider empty key",
    "file": "supervisor/provider-process.ts",
    "find": "!given.apiKey.length",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider oversized key",
    "file": "supervisor/provider-process.ts",
    "find": "given.apiKey.length > 16384",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider unbound endpoint",
    "file": "supervisor/provider-process.ts",
    "find": "![\"https:\", \"http:\"].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.hash",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider unbound request model",
    "file": "supervisor/provider-process.ts",
    "find": "request.model !== name",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider unbounded requested tokens",
    "file": "supervisor/provider-process.ts",
    "find": "request.maxTokens > given.model.maxTokens",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider cancelled request starts",
    "file": "supervisor/provider-process.ts",
    "find": "signal.aborted || request.model",
    "replace": "false || request.model",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider unbounded request pipe",
    "file": "supervisor/provider-process.ts",
    "find": "Buffer.byteLength(body) > requestBytes + 65536",
    "replace": "false",
    "expect": "provider subprocess rejects unbound models and invalid authority before spawn",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider ambient host environment",
    "file": "supervisor/provider-process.ts",
    "find": "cwd: \"/\", env: {}, stdio:",
    "replace": "cwd: \"/\", env: process.env, stdio:",
    "expect": "provider subprocess uses the real SDK with fixed authority and preserves tool events",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider early settlement",
    "file": "supervisor/provider-process.ts",
    "find": "child.once(\"close\", (code, killed) => {",
    "replace": "queueMicrotask(resolve); child.once(\"close\", (code, killed) => {",
    "expect": "provider subprocess cancellation and deadline stop the actual HTTP producer",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider producer not killed",
    "file": "supervisor/provider-process.ts",
    "find": "child.kill(owner?\"SIGTERM\":\"SIGKILL\")",
    "replace": "void 0",
    "expect": "provider subprocess cancellation and deadline stop the actual HTTP producer",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider missing deadline timer",
    "file": "supervisor/provider-process.ts",
    "find": "setTimeout(stop, requestMs)",
    "replace": "setTimeout(() => {}, requestMs)",
    "expect": "provider subprocess cancellation and deadline stop the actual HTTP producer",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider unbounded output stream",
    "file": "supervisor/provider-process.ts",
    "find": "received > responseBytes",
    "replace": "false",
    "expect": "provider subprocess refuses leaked diagnostics and bounded output",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider unbounded output frame",
    "file": "supervisor/provider-process.ts",
    "find": "at + 1 > frameBytes || terminal",
    "replace": "terminal",
    "expect": "provider subprocess refuses leaked diagnostics and bounded output",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider raw content metadata",
    "file": "supervisor/provider-events.mjs",
    "find": "return fields(value, keys[value.type]);",
    "replace": "return value;",
    "expect": "provider events drop diagnostic metadata while preserving replay signatures",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider raw field metadata",
    "file": "supervisor/provider-events.mjs",
    "find": "Object.fromEntries(names.filter(name => Object.hasOwn(value, name)).map(name => [name, value[name]]))",
    "replace": "({ ...value })",
    "expect": "provider events drop diagnostic metadata while preserving replay signatures",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider deferred result admitted",
    "file": "supervisor/provider-events.mjs",
    "find": "(event.type === \"done\" && ![\"stop\", \"length\", \"toolUse\"].includes(event.reason))",
    "replace": "false",
    "expect": "provider events drop diagnostic metadata while preserving replay signatures",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 provider too many models",
    "file": "supervisor/worker-config.ts",
    "find": "models.length > 64",
    "replace": "false",
    "expect": "worker configuration refuses unbounded or inconsistent model catalogs",
    "tests": [
      "test/worker-config.test.ts"
    ]
  },
  {
    "name": "S1 provider duplicate model",
    "file": "supervisor/worker-config.ts",
    "find": "seen.has(reference)",
    "replace": "false",
    "expect": "worker configuration refuses unbounded or inconsistent model catalogs",
    "tests": [
      "test/worker-config.test.ts"
    ]
  },
  {
    "name": "S1 provider foreign provider name",
    "file": "supervisor/worker-config.ts",
    "find": "model.provider.includes(\"/\")",
    "replace": "false",
    "expect": "worker configuration refuses unbounded or inconsistent model catalogs",
    "tests": [
      "test/worker-config.test.ts"
    ]
  },
  {
    "name": "S1 provider unsupported worker API",
    "file": "supervisor/worker-config.ts",
    "find": "!BROKER_APIS.includes(model.api)",
    "replace": "false",
    "expect": "worker configuration refuses unbounded or inconsistent model catalogs",
    "tests": [
      "test/worker-config.test.ts"
    ]
  },
  {
    "name": "S1 provider model limits omitted",
    "file": "supervisor/worker-config.ts",
    "find": "!positive(model.contextWindow) || !positive(model.maxTokens)",
    "replace": "false",
    "expect": "worker configuration refuses unbounded or inconsistent model catalogs",
    "tests": [
      "test/worker-config.test.ts"
    ]
  },
  {
    "name": "S1 provider unsupported modalities",
    "file": "supervisor/worker-config.ts",
    "find": "model.input.some(value => value !== \"text\" && value !== \"image\")",
    "replace": "false",
    "expect": "worker configuration refuses unbounded or inconsistent model catalogs",
    "tests": [
      "test/worker-config.test.ts"
    ]
  },
  {
    "name": "S1 provider invalid costs",
    "file": "supervisor/worker-config.ts",
    "find": "value < 0",
    "replace": "false",
    "expect": "worker configuration refuses unbounded or inconsistent model catalogs",
    "tests": [
      "test/worker-config.test.ts"
    ]
  },
  {
    "name": "S1 provider host metadata leaked",
    "file": "supervisor/worker-config.ts",
    "find": "return { id: model.id, provider: model.provider,",
    "replace": "return { ...model, id: model.id, provider: model.provider,",
    "expect": "worker configuration projects only public model metadata and fixed runtime code",
    "tests": [
      "test/worker-config.test.ts"
    ]
  },
  {
    "name": "S1 provider changed model socket",
    "file": "bin/broker-provider.mjs",
    "find": "path: \"/run/model.sock\"",
    "replace": "path: \"/run/other.sock\"",
    "expect": "worker broker waits for settled end and never forwards worker transport credentials",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider early worker done",
    "file": "bin/broker-provider.mjs",
    "find": "terminal = record.event;",
    "replace": "{ terminal = record.event; stream.push(record.event); }",
    "expect": "worker broker waits for settled end and never forwards worker transport credentials",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider worker transport not closed",
    "file": "bin/broker-provider.mjs",
    "find": "socket?.destroy();",
    "replace": "void 0;",
    "expect": "worker broker waits for settled end and never forwards worker transport credentials",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider worker cancel listener retained",
    "file": "bin/broker-provider.mjs",
    "find": "options?.signal?.removeEventListener(\"abort\", cancel);",
    "replace": "void 0;",
    "expect": "worker broker waits for settled end and never forwards worker transport credentials",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider invalid worker tokens",
    "file": "bin/broker-provider.mjs",
    "find": "maxTokens < 1 || maxTokens > model.maxTokens",
    "replace": "false",
    "expect": "worker broker enforces request, frame, stream and deadline budgets",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider unbounded worker request",
    "file": "bin/broker-provider.mjs",
    "find": "Buffer.byteLength(request) > 4 << 20",
    "replace": "false",
    "expect": "worker broker enforces request, frame, stream and deadline budgets",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider unbounded worker stream",
    "file": "bin/broker-provider.mjs",
    "find": "received > 64 << 20",
    "replace": "false",
    "expect": "worker broker enforces request, frame, stream and deadline budgets",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider unbounded worker line",
    "file": "bin/broker-provider.mjs",
    "find": "at + 1 > 4 << 20",
    "replace": "false",
    "expect": "worker broker enforces request, frame, stream and deadline budgets",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider unbounded worker pending frame",
    "file": "bin/broker-provider.mjs",
    "find": "pending.length >= 4 << 20",
    "replace": "false",
    "expect": "worker broker enforces request, frame, stream and deadline budgets",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider missing worker deadline",
    "file": "bin/broker-provider.mjs",
    "find": "setTimeout(fail, 120_000)",
    "replace": "setTimeout(() => {}, 120_000)",
    "expect": "worker broker enforces request, frame, stream and deadline budgets",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider trailing worker bytes",
    "file": "bin/broker-provider.mjs",
    "find": "terminal && pending.length === 0",
    "replace": "terminal",
    "expect": "worker broker refuses malformed framing, early EOF and cancellation with fixed errors",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider unknown worker event",
    "file": "bin/broker-provider.mjs",
    "find": "allowed.has(record.event?.type)",
    "replace": "true",
    "expect": "worker broker refuses malformed framing, early EOF and cancellation with fixed errors",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  },
  {
    "name": "S1 provider worker EOF ignored",
    "file": "bin/broker-provider.mjs",
    "find": "if (!finished) fail();",
    "replace": "if (false) fail();",
    "expect": "worker broker refuses malformed framing, early EOF and cancellation with fixed errors",
    "tests": [
      "test/broker-provider.test.ts"
    ]
  }
];
