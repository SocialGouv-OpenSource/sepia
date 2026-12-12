/** Fixed language families. Project configuration cannot select an executable. */
export const languages = {
 typescript: { extensions: ["ts","tsx","mts","cts","js","jsx","mjs","cjs"], description: "TypeScript/JavaScript" },
 python: { extensions: ["py","pyi"], description: "Python" },
 go: { extensions: ["go"], description: "Go" },
} as const;
export type Language = keyof typeof languages;
export function languageOf(path: string): Language | undefined {
 const dot=path.lastIndexOf(".");if(dot<=path.lastIndexOf("/")+1)return undefined;
 const extension=path.slice(dot+1);
 return (Object.keys(languages) as Language[]).find(language=>(languages[language].extensions as readonly string[]).includes(extension));
}
export function validModule(module:unknown):module is string {
 return typeof module==="string" && module.length>0 && module.length<=200 && module.split("/").every(p=>/^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(p));
}
/** Bounds of a path the LSP projects, indexes or attests, relative to its root. */
export const PATH_BYTES=512;
export const PATH_DEPTH=24;
/** What pi's read tool always rewrites before it opens a path, and the read policy therefore
 * judges rewritten (`filePath` of the permission engine): one of pi's Unicode spaces, made an
 * ASCII space. The LSP opens the path as written. The other spellings pi's read tool tries
 * (`readPath`) apply only when nothing stands at the path as written; a leading `@`, `~` or
 * `file://` is no rewrite here: the policy is handed absolute paths. */
const REWRITTEN=/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/;
/** A project-relative path the LSP decides on: projected, probed, indexed or attested. Not
 * empty and not the root itself; at most PATH_BYTES bytes and PATH_DEPTH segments; no control
 * character or backslash; no empty, hidden or dependency/cache segment; nothing the read
 * policy would judge under another spelling than the one opened. One predicate for the host
 * catalog, the projection, the config chain and the read view a worker sends. */
export function representablePath(path:string):boolean {
 if(path===''||path==='.'||Buffer.byteLength(path)>PATH_BYTES||/[\\\x00-\x1f\x7f]/.test(path)||REWRITTEN.test(path))return false;
 const parts=path.split('/');
 return parts.length<=PATH_DEPTH&&!parts.some(s=>!s||s.startsWith('.')||s==='node_modules'||s==='vendor'||s==='__pycache__');
}
