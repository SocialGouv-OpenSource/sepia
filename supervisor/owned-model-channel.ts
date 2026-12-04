import type { ChildProcess } from "node:child_process";
import type { ModelLease } from "./model-channel.ts";

/** A host-issued model capability ends with its actual host-spawned owner.
 * This is revocation, never evidence of namespace cleanup or provider settlement.
 */
export function modelsUntilExit(lease: ModelLease | undefined, child: ChildProcess): () => void {
 let revoked = false;
 const revoke = (): void => { if (!revoked) { revoked = true; lease?.revoke(); } };
 if (!lease) return revoke;
 const closed = (): void => { revoke(); child.off("exit", revoke); child.off("error", revoke); };
 child.once("exit", revoke);
 child.on("error", revoke);
 child.once("close", closed);
 if (child.exitCode !== null || child.signalCode !== null) {
  closed(); child.off("close", closed);
 }
 return revoke;
}
