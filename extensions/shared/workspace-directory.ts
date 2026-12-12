/** Inspect directory metadata through held descriptors; never run Git or read contents. */
import { closeSync, fstatSync, realpathSync } from "node:fs";
import { resolve, join } from "node:path";
import { holdFolder } from "./regular-file.ts";
import { workspacePath, sameDirectory, type TaskWorkspace, type DirectoryIdentity } from "./ultracode-workspaces.ts";
export type WorkspaceInspection = { state: "current"; workspace: TaskWorkspace } | { state: "denied" | "unavailable" | "changed" };
/** Relative paths address only descendants; a root alias or symlink component refuses. */
export function inspectWorkspace(root: string, relative: string, allowed: (path: string) => boolean, expected?: TaskWorkspace): WorkspaceInspection {
 if (!workspacePath(relative)) return { state: "unavailable" };
 const held: number[] = [];
 const facts = (fd: number): DirectoryIdentity => { const s = fstatSync(fd, { bigint: true }); return { device: String(s.dev), inode: String(s.ino) }; };
 try {
  const base = resolve(root);
  if (!allowed(base)) return { state: "denied" };
  if (realpathSync(base) !== base) return { state: "unavailable" };
  let fd = holdFolder(base); held.push(fd); const rootIdentity = facts(fd);
  if (realpathSync(`/proc/self/fd/${fd}`) !== base) return { state: "changed" };
  let absolute = base;
  for (const part of relative.split("/")) {
   absolute = join(absolute, part);
   if (!allowed(absolute)) return { state: "denied" };
   fd = holdFolder(`/proc/self/fd/${fd}/${part}`); held.push(fd);
   if (realpathSync(`/proc/self/fd/${fd}`) !== absolute) return { state: "changed" };
  }
  const workspace: TaskWorkspace = { path: relative, root: rootIdentity, directory: facts(fd) };
  // Recheck the named chain while all descriptors remain held. This is a bounded
  // observation, not a promise that a future cwd lookup cannot be replaced.
  for (let i = 0; i < held.length; i++) {
   const path = i === 0 ? base : join(base, ...relative.split("/").slice(0, i));
   if (!allowed(path)) return { state: "denied" };
   if (realpathSync(`/proc/self/fd/${held[i]}`) !== path) return { state: "changed" };
   const check = holdFolder(path);
   try { if (!sameDirectory(facts(held[i]!), facts(check))) return { state: "changed" }; } finally { closeSync(check); }
  }
  if (expected && (expected.path !== relative || !sameDirectory(expected.root, workspace.root) || !sameDirectory(expected.directory, workspace.directory))) return { state: "changed" };
  return { state: "current", workspace };
 } catch { return { state: "unavailable" }; } finally { for (const fd of held.reverse()) closeSync(fd); }
}
