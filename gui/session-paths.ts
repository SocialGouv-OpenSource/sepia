/** Trusted namespace binding for one leased transcript directory and workspace.
 * Pure spelling conversion, never filesystem authorization or a lease substitute.
 * The controller retains the directory descriptors and gives workers RO /session.
 */
import { posix } from "node:path";

const refused = (): never => { throw new Error("SEPIA_SESSION_MAPPING_REFUSED"); };
const directory = (value: string): boolean => typeof value === "string" && value.length <= 4096 && value !== "/" && posix.isAbsolute(value) && posix.normalize(value) === value && !value.endsWith("/") && !/[\x00-\x1f\x7f]/.test(value);
/** A transcript's own name as every reader of this package admits it: 7 to 160 characters, a
 * letter or a digit first, then letters, digits, `_`, `.` or `-`, ending in `.jsonl`, never `..`.
 * The names the GUI gives the files it creates satisfy it, and a name handed back to a strict
 * command is read by it: one grammar says what a session file is called. Spelling alone: it
 * grants nothing. */
export const sessionBasename = (value: string): boolean => value.length >= 7 && value.length <= 160 && /^[A-Za-z0-9][A-Za-z0-9_.-]*\.jsonl$/.test(value) && !value.includes("..");
const basename = sessionBasename;

export class SessionPaths {
 readonly sessions: string;
 readonly project: string;
 constructor(sessions: string, project: string) {
  if (!directory(sessions) || !directory(project) || sessions === project) refused();
  this.sessions = sessions; this.project = project;
  Object.freeze(this);
 }
 private name(file: string, folder: string): string {
  if (typeof file !== "string" || !file.startsWith(folder + "/")) return refused();
  const name = file.slice(folder.length + 1);
  if (!basename(name)) return refused();
  return name;
 }
 toGuest(file: string): string { return "/session/" + this.name(file, this.sessions); }
 toHost(file: string): string { return this.sessions + "/" + this.name(file, "/session"); }
 hostCwd(cwd: string): string { if (cwd !== "/project") return refused(); return this.project; }
 holds(file: string): boolean { try { this.toGuest(file); return true; } catch { return false; } }
 /** Only the owner-generated session argument tuple is translated. Arbitrary CLI
  * flags, resume aliases and prompt text must never be scanned as path options. */
 arguments(args: readonly string[]): string[] {
  if (args.length !== 4 || args[0] !== "--session-dir" || args[1] !== this.sessions || args[2] !== "--session") return refused();
  return ["--session-dir", "/session", "--session", this.toGuest(args[3]!)];
 }
}
