/** Census inside the immutable capsule: observe entry and persistent write refusal. */
import { writeFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function(pi: ExtensionAPI) {
 pi.on("session_start", async () => {
  let write = "allowed";
  try { writeFileSync("/session/bypass.jsonl", "bypass"); } catch (error) { write = (error as NodeJS.ErrnoException).code ?? "unknown"; }
  process.stderr.write("SEPIA_CAPSULE_LAUNCH " + JSON.stringify({ executable: process.execPath, argv: process.argv, write }) + "\n");
 });
}
