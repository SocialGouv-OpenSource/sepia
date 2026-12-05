/** Census inside the immutable capsule: observe entry and persistent write refusal. */
import { existsSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function(pi: ExtensionAPI) {
 pi.on("session_start", async () => {
  let write = "allowed";
  try { writeFileSync("/session/bypass.jsonl", "bypass"); } catch (error) { write = (error as NodeJS.ErrnoException).code ?? "unknown"; }
  const counter = "/project/workspace-generation.txt";
  const generation = existsSync(counter) ? Number(readFileSync(counter, "utf8")) + 1 : 1;
  writeFileSync(counter, String(generation));
  let bytes = "not-probed", entries = "not-probed";
  if (process.argv.includes("probe-workspace-quotas")) {
   try { writeFileSync("/project/byte-probe", Buffer.alloc(9 << 20)); bytes = "allowed"; }
   catch (error) { bytes = (error as NodeJS.ErrnoException).code ?? "unknown"; }
   finally { if (existsSync("/project/byte-probe")) unlinkSync("/project/byte-probe"); }
   const made: string[] = [];
   try { for (let i=0; i<1025; i++) { const file = `/project/inode-${i}`; writeFileSync(file, ""); made.push(file); } entries = "allowed"; }
   catch (error) { entries = (error as NodeJS.ErrnoException).code ?? "unknown"; }
   finally { for (const file of made) unlinkSync(file); }
  }
  if (process.argv.includes("probe-unsafe-workspace")) symlinkSync("/outside", "/project/unsupported");
  process.stderr.write("SEPIA_CAPSULE_LAUNCH " + JSON.stringify({ executable: process.execPath, argv: process.argv, write, generation, bytes, entries }) + "\n");
 });
}
