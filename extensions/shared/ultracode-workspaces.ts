/** Directory observations only: neither an authority nor an agent/filesystem lock. */
export const WORKSPACE_LIMIT = 16;
export interface DirectoryIdentity { device: string; inode: string }
export interface TaskWorkspace { path: string; root: DirectoryIdentity; directory: DirectoryIdentity }
export type WorkspaceCommand = { action: "list" } | { action: "attach"; id: string; path: string } | { action: "inspect"; id: string };
const id = (v: string) => /^t(?:[1-9]|[1-9][0-9]|1[01][0-9]|12[0-8])$/.test(v);
export function workspacePath(value: unknown): value is string {
 if (typeof value !== "string" || !value || Buffer.byteLength(value) > 1024 || /[\u0000-\u001f\u007f\\]/.test(value) || Buffer.from(value).toString("utf8") !== value) return false;
 const parts = value.split("/");
 return parts.length <= 32 && parts.every(p => !!p && p !== "." && p !== ".." && p.trim() === p);
}
function identity(value: unknown): value is DirectoryIdentity {
 if (!value || typeof value !== "object" || Array.isArray(value)) return false;
 const v = value as DirectoryIdentity;
 return Object.keys(v).sort().join(",") === "device,inode" && typeof v.device === "string" && typeof v.inode === "string"
  && /^(?:0|[1-9][0-9]{0,31})$/.test(v.device) && /^[1-9][0-9]{0,31}$/.test(v.inode);
}
export function validTaskWorkspace(value: unknown): value is TaskWorkspace {
 if (!value || typeof value !== "object" || Array.isArray(value)) return false;
 const v = value as TaskWorkspace;
 return Object.keys(v).sort().join(",") === "directory,path,root" && workspacePath(v.path) && identity(v.root) && identity(v.directory);
}
export function sameDirectory(a: DirectoryIdentity, b: DirectoryIdentity): boolean { return a.device === b.device && a.inode === b.inode; }
export function workspaceOverlap(a: TaskWorkspace, b: TaskWorkspace): boolean {
 return a.path === b.path || a.path.startsWith(b.path + "/") || b.path.startsWith(a.path + "/") || sameDirectory(a.directory, b.directory);
}
export function workspaceCommand(text: string): WorkspaceCommand | undefined {
 if (text === "workspace") return { action: "list" };
 const inspect = /^workspace inspect (t[0-9]+)$/.exec(text);
 if (inspect && id(inspect[1]!)) return { action: "inspect", id: inspect[1]! };
 const attach = /^workspace attach (t[0-9]+) (.+)$/.exec(text);
 if (attach && id(attach[1]!) && workspacePath(attach[2])) return { action: "attach", id: attach[1]!, path: attach[2]! };
}
