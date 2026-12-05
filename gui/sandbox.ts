import { tr } from "../extensions/shared/words.ts";

/** Host selection is checked before state, listener creation or any legacy launch.
 * A caller's worker environment can require isolation but cannot cancel the host's
 * requirement. No worker-supplied policy, path or boolean can admit a runtime.
 */
export function sandboxAdmission(host: NodeJS.ProcessEnv, worker?: NodeJS.ProcessEnv): void {
 for (const env of [host, worker]) {
  if (env?.SEPIA_SANDBOX === undefined) continue;
  const message = env.SEPIA_SANDBOX === "required"
   ? tr("sandbox.unavailable", {}, host)
   : tr("sandbox.selection", {}, host);
  throw new Error(message);
 }
}
