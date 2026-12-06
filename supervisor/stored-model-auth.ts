/** One session's private account binding. Only the trusted controller owns this
 * object; neither the credential, its fingerprint nor the store reaches a worker.
 * SDK OAuth refresh is allowed to rotate this binding under the existing pi lock.
 * An external account replacement revokes it, including already active requests.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
// This pinned SDK class is intentionally not exported by the package facade.
// Resolve relative to the installed package entry, never to a worker path.
const { AuthStorage } = await import(new URL("./core/auth-storage.js", import.meta.resolve("@earendil-works/pi-coding-agent")).href) as typeof import("../node_modules/@earendil-works/pi-coding-agent/dist/core/auth-storage.js");
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import type { Credential, CredentialStore, ModelAuth, Models } from "@earendil-works/pi-ai";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { isStorableKey, LARGEST_AUTH_FILE } from "../extensions/shared/provider-store.ts";

const refused = (): never => { throw new Error("SEPIA_SESSION_AUTH_REFUSED"); };
const digest = (credential: unknown): string => createHash("sha256").update(JSON.stringify(credential)).digest("hex");
// Decode only the GUI writer's literal escaping, in one pass. Never expand a
// variable or execute a command; unescaped legacy values remain literal too.
function literalKey(value:string):string {
 let result="";
 for(let i=0;i<value.length;i++) {
  if(value[i]==="$"&&(value[i+1]==="$"||i===0&&value[i+1]==="!"))result+=value[++i];
  else result+=value[i];
 }
 return result;
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function credentialAt(file: string, id: string): Credential {
 const read = readRegularBytes(file, LARGEST_AUTH_FILE, { follow: false });
 if (!("bytes" in read)) return refused();
 let value: unknown; try { value = JSON.parse(read.bytes.toString("utf8")); } catch { return refused(); }
 const entry = object(value) ? value[id] : undefined;
 if (!object(entry) || Buffer.byteLength(JSON.stringify(entry))>65536 || entry.env!==undefined) return refused();
 if (entry.type === "api_key" && isStorableKey(entry.key)) return structuredClone(entry) as unknown as Credential;
 if (entry.type === "oauth" && typeof entry.access === "string" && entry.access.length > 0 && entry.access.length <= 16384 && typeof entry.refresh === "string" && entry.refresh.length <= 16384 && Number.isFinite(entry.expires)) return structuredClone(entry) as unknown as Credential;
 return refused();
}
export class StoredModelAuth {
 readonly #file: string;
 readonly #id: string;
 readonly #provider: string;
 #expected: string;
 #revoked = false;
 #candidate?: string;
 readonly #writes = new Set<Promise<unknown>>();
 #engine?: Pick<Models, "getAuth">;
 readonly #factory: (store: CredentialStore) => Pick<Models, "getAuth">;
 constructor(agent: string, id: string, provider: string, factory?: (store: CredentialStore) => Pick<Models, "getAuth">) {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(id) || !/^[A-Za-z0-9._-]{1,128}$/.test(provider)) refused();
  this.#file = join(agent, "auth.json"); this.#id = id; this.#provider = provider;
  this.#expected = digest(credentialAt(this.#file, id));
  this.#factory = factory ?? (credentials => builtinModels({ credentials, authContext: { env: async () => undefined, fileExists: async () => false } }));
 }
 /** No refresh, command, ambient environment or network access during polling. */
 live(): boolean {
  if (this.#revoked) return false;
  try { const current = digest(credentialAt(this.#file, this.#id)); if (current === this.#expected || current === this.#candidate) return true; } catch { /* Fixed refusal. */ }
  this.#revoked = true; return false;
 }
 private current():Credential {
  if(!this.live())return refused();
  const value=credentialAt(this.#file,this.#id),stamp=digest(value);
  if(stamp!==this.#expected&&stamp!==this.#candidate){this.#revoked=true;return refused();}
  return value;
 }
 kind(): Credential["type"] { return this.current().type; }
 revoke(): void { this.#revoked = true; }
 async settled(): Promise<void> { while (this.#writes.size) await Promise.allSettled([...this.#writes]); }
 private engine(): Pick<Models, "getAuth"> {
  if (this.#engine) return this.#engine;
  const storage = AuthStorage.create(this.#file);
  const checked = (id: string): void => { if (id !== this.#provider || !this.live()) refused(); };
  const credentials: CredentialStore = {
   read: async (id, options) => { options?.signal?.throwIfAborted(); checked(id); return this.current(); },
   list: async () => { if (!this.live()) return refused(); return [{ providerId: this.#provider, type: credentialAt(this.#file, this.#id).type }]; },
   delete: async () => refused(),
   modify: (id, fn, options) => {
    checked(id);
    // OAuth cancellation may abandon the caller while a rotating write must
    // finish. Track that write separately from the cancelled getAuth wait.
    const operation = (async () => {
     try {
      const result = await storage.modify(this.#id, async current => {
       if (this.#revoked || digest(current) !== this.#expected) return refused();
       const next = await fn(current);
       if(!this.live())return refused();
       if (next && Buffer.byteLength(JSON.stringify(next)) > 65536) return refused();
       this.#candidate = next ? digest(next) : undefined;
       return next;
      }, options);
      if (!result || this.#revoked || ![this.#expected, this.#candidate].includes(digest(result))) return refused();
      this.#expected = digest(result);
      if (!this.live()) return refused();
      return result;
     } finally { this.#candidate = undefined; }
    })();
    this.#writes.add(operation);
    void operation.then(() => this.#writes.delete(operation), () => this.#writes.delete(operation));
    return operation;
   },
  };
  return this.#engine = this.#factory(credentials);
 }
 async resolve(signal: AbortSignal): Promise<ModelAuth> {
  try {
   signal.throwIfAborted(); if (!this.live()) return refused();
   const credential = this.current();
   if (credential.type === "api_key") return { apiKey: literalKey(credential.key!) };
   const result = await this.engine().getAuth(this.#provider, { signal });
   signal.throwIfAborted(); if (!result || !this.live()) return refused();
   // Provider-scoped environment features are not part of the fixed SDK adapter.
   if (result.env && Object.keys(result.env).length) return refused();
   const auth = structuredClone(result.auth);
   if (JSON.stringify(auth).length > 32768 || typeof auth.apiKey !== "string" || !auth.apiKey.length) return refused();
   return auth;
  } catch { return refused(); }
 }
}
