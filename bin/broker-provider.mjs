import { strictCall, strictParent, strictBridge } from "../extensions/shared/strict-control.ts";
import { tr } from "../extensions/shared/words.ts";
/** Explicitly loaded only by generated isolated-worker settings. No host auth. */
import { createConnection } from "node:net";
import { createProvider, AssistantMessageEventStream } from "@earendil-works/pi-ai";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { workerConfiguration } from "../supervisor/worker-config.ts";

const allowed = new Set(["start", "text_start", "text_delta", "text_end", "thinking_start", "thinking_delta", "thinking_end", "toolcall_start", "toolcall_delta", "toolcall_end", "done"]);
const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
export function brokerStream(model, context, options, connect = createConnection) {
 const stream = new AssistantMessageEventStream();
 let socket, timer, finished = false, terminal;
 const cleanup = () => { clearTimeout(timer); options?.signal?.removeEventListener("abort", cancel); socket?.destroy(); };
 const fail = () => {
  if (finished) return; finished = true; cleanup();
  const reason = options?.signal?.aborted ? "aborted" : "error";
  stream.push({ type: "error", reason, error: { role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, usage: zero, stopReason: reason, timestamp: Date.now(), errorMessage: tr("model.brokerRefused") } });
 };
 const cancel = () => fail();
 try {
  const maxTokens = options?.maxTokens ?? model.maxTokens;
  if (options?.signal?.aborted || !Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > model.maxTokens) throw new Error();
  const request = JSON.stringify({ version: 1, model: (strictParent() ? "lease:"+strictParent()+":" : "")+model.provider + "/" + model.id, messages: context.messages, context:{systemPrompt:context.systemPrompt,tools:context.tools?.map(({name,description,parameters})=>({name,description,parameters}))}, maxTokens }) + "\n";
  if (Buffer.byteLength(request) > 4 << 20) throw new Error();
  options?.signal?.addEventListener("abort", cancel, { once: true });
  timer = setTimeout(fail, 120_000);
  socket = connect({ path: "/run/model.sock" });
  let pending = Buffer.alloc(0), received = 0;
  socket.once("connect", () => { socket.write(request); });
  socket.on("data", bytes => {
   if (finished) return;
   try {
    received += bytes.length; if (received > 64 << 20) throw new Error();
    pending = Buffer.concat([pending, bytes]); let at;
    while ((at = pending.indexOf(10)) >= 0) {
     if (at + 1 > 4 << 20) throw new Error();
     const record = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(pending.subarray(0, at))); pending = pending.subarray(at + 1);
     if (record.type === "event" && !terminal && allowed.has(record.event?.type)) {
      if (record.event.type === "done") terminal = record.event; else stream.push(record.event);
     } else if (record.type === "end" && terminal && pending.length === 0) {
      finished = true; cleanup(); stream.push(terminal); return;
     } else throw new Error();
    }
    if (pending.length >= 4 << 20) throw new Error();
   } catch { fail(); }
  });
  socket.on("error", fail); socket.once("close", () => { if (!finished) fail(); });
 } catch { fail(); }
 return stream;
}

export default async function register(pi) {
 const read = readRegularBytes("/agent/sepia/broker.json", 256 << 10, { follow: false });
 if (!("bytes" in read)) throw new Error("SEPIA_WORKER_CONFIG_REFUSED");
 const catalog = JSON.parse(read.bytes.toString("utf8"));
 if (catalog.version !== 1 || !Array.isArray(catalog.models) || !catalog.models.length) throw new Error("SEPIA_WORKER_CONFIG_REFUSED");
 // Reuse public validation and discard any unexpected fields even in this RO file.
 const checked = JSON.parse(workerConfiguration(catalog.models, catalog.models[0].provider + "/" + catalog.models[0].id).broker).models;
 const all=new Map();
 const refresh=entries=>{
  if(!Array.isArray(entries)||!entries.length)throw new Error("SEPIA_WORKER_CONFIG_REFUSED");
  const safe=JSON.parse(workerConfiguration(entries,entries[0].provider+"/"+entries[0].id).broker).models;
  for(const m of safe)all.set(m.provider+"/"+m.id,m);
  if(all.size>64)throw new Error("SEPIA_WORKER_CONFIG_REFUSED");
  const providers = new Map();
  for (const model of all.values()) { const list = providers.get(model.provider) ?? []; list.push(model); providers.set(model.provider, list); }
  for (const [id, models] of providers) pi.registerProvider(createProvider({ id, name: id, models,
   auth: { apiKey: { name: tr("model.brokerName"), login: async () => { throw new Error(tr("model.brokerRefused")); }, resolve: async () => ({ auth: { apiKey: "broker" } }) } },
   api: { stream: brokerStream, streamSimple: brokerStream },
  }));
 };
 refresh(checked);strictBridge({refresh});
 const current=await strictCall('bootstrap');refresh(current.models);
}
