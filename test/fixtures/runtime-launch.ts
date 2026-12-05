/** Census inside the immutable capsule: observe the actual pi entry for CLI and RPC. */
import { writeFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function(pi: ExtensionAPI) {
 pi.on("session_start", async () => {
  writeFileSync("/session/launch.json", JSON.stringify({ executable: process.execPath, argv: process.argv }), { mode: 0o600 });
 });
}
