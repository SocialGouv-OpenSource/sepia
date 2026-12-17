/** Trusted provider work runs in a fresh process. Only native process close proves
 * settlement; iterator completion and SDK result() never release a broker slot.
 * Credentials are supplied by the controller, never read from worker requests.
 */
import { spawnNativeSession } from "./native-session.ts";
import { isAbsolute, normalize } from "node:path";
import { BROKER_APIS } from "./worker-config.ts";
import { spawn } from "node:child_process";
import type { Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import type { Api, Model, ThinkingLevel } from "@earendil-works/pi-ai";
import type { ModelAdapter } from "./model-channel.ts";

export interface ProviderAuthority {
 readonly model: Model<Api>;
 /** Already resolved by the trusted owner. No environment/file/command expansion. */
 readonly apiKey: string;
 readonly reasoning?: ThinkingLevel;
}
const failure = () => new Error("SEPIA_PROVIDER_REFUSED");
const apis = new Set(BROKER_APIS);
const events = new Set(["start", "text_start", "text_delta", "text_end", "thinking_start", "thinking_delta", "thinking_end", "toolcall_start", "toolcall_delta", "toolcall_end", "done"]);

export function providerAdapter(authority: ProviderAuthority, limits = { requestMs: 120_000, requestBytes: 4 << 20, responseBytes: 64 << 20, frameBytes: 4 << 20 }, native?: {program:string;cgroup:string}, account?: (dispatch: ModelAdapter) => ModelAdapter): ModelAdapter {
 const owner=native?{...native}:undefined;
 if(owner&&(!isAbsolute(owner.program)||normalize(owner.program)!==owner.program||!owner.cgroup.startsWith("/sys/fs/cgroup/")||normalize(owner.cgroup)!==owner.cgroup))throw failure();
 // Copy the exact owner authority once; later settings mutations cannot retarget it.
 const encoded = JSON.stringify(authority);
 if (Buffer.byteLength(encoded) > 65536) throw failure();
 const given: ProviderAuthority = JSON.parse(encoded);
 const { requestMs, requestBytes, responseBytes, frameBytes } = limits;
 if (!Number.isSafeInteger(requestMs) || requestMs < 10 || requestMs > 300_000 ||
  !Number.isSafeInteger(requestBytes) || requestBytes < 1 || requestBytes > 4 << 20 ||
  !Number.isSafeInteger(responseBytes) || responseBytes < 1 || responseBytes > 64 << 20 ||
  !Number.isSafeInteger(frameBytes) || frameBytes < 1 || frameBytes > responseBytes || frameBytes > 4 << 20) throw failure();
 if (!given.model || !apis.has(given.model.api) || typeof given.apiKey !== "string" || !given.apiKey.length || given.apiKey.length > 16384 ||
  typeof given.model.id !== "string" || typeof given.model.provider !== "string" ||
  !Number.isSafeInteger(given.model.maxTokens) || given.model.maxTokens < 1) throw failure();
 let endpoint: URL;
 try { endpoint = new URL(given.model.baseUrl); } catch { throw failure(); }
 if (!["https:", "http:"].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.hash) throw failure();
 const name = given.model.provider + "/" + given.model.id;
 return (request, signal, current) => {
  if (signal.aborted || request.model !== name || !Number.isSafeInteger(request.maxTokens) || request.maxTokens < 1 || request.maxTokens > given.model.maxTokens) throw failure();
  const body = JSON.stringify({ authority: given, messages: request.messages, context:request.context, maxTokens: request.maxTokens, requestMs });
  if (Buffer.byteLength(body) > requestBytes + 65536) throw failure();
  // A definite preflight refusal cannot have contacted the provider.
  if (!account) return dispatch(body, signal);
  return account(() => dispatch(body, signal))(request, signal, current);
 };
 function dispatch(body: string, signal: AbortSignal) {
  const child = owner ? spawnNativeSession(owner.program,Buffer.from(JSON.stringify({Version:1,Operation:"provider",Cgroup:owner.cgroup,LimitMS:requestMs}))) : spawn(process.execPath, ["--max-old-space-size=256", fileURLToPath(new URL("./provider-host.mjs", import.meta.url))], { cwd: "/", env: {}, stdio: ["pipe", "pipe", "ignore", "pipe"] });
  const life = child.stdio[owner?4:3] as Duplex;
  // The fixed four-slot stdio tuple creates these pipes; Node typings lose that overload.
  const input = child.stdin!, outputPipe = child.stdout!;
  life.on("error", () => {}); life.resume();
  let closed = false;
  const stop = () => { if (!closed) child.kill(owner?"SIGTERM":"SIGKILL"); };
  const timer = setTimeout(stop, requestMs);
  signal.addEventListener("abort", stop, { once: true });
  // Register before writing the private pipe. Secrets never enter argv/env/logs.
  const settled = new Promise<void>((resolve, reject) => {
   child.once("error", () => {});
   child.once("close", (code, killed) => {
    closed = true; clearTimeout(timer); signal.removeEventListener("abort", stop);
    if (code === 0 && killed === null && !signal.aborted) resolve(); else reject(failure());
   });
  });
  void settled.catch(() => {});
  input.on("error", stop);
  input.end(body);
  if (signal.aborted) stop();
  async function* output(): AsyncIterable<unknown> {
   let pending = Buffer.alloc(0), received = 0, terminal = false;
   try {
    for await (const chunk of outputPipe) {
     const bytes = chunk as Buffer; received += bytes.length;
     if (received > responseBytes) throw failure();
     pending = Buffer.concat([pending, bytes]);
     let at: number;
     while ((at = pending.indexOf(10)) >= 0) {
      if (at + 1 > frameBytes || terminal) throw failure();
      const event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(pending.subarray(0, at)));
      pending = pending.subarray(at + 1);
      if (!event || !events.has(event.type)) throw failure();
      terminal = event.type === "done";
      yield event;
     }
     if (pending.length >= frameBytes) throw failure();
    }
    if (pending.length || !terminal) throw failure();
    await settled;
   } catch { throw failure(); }
   finally { stop(); }
  }
  return { events: output(), settled };
 }
}
