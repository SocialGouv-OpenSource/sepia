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
/** A project-relative path the catalog indexes and attests: no hidden segment and no
 * dependency or cache folder. One predicate for the host catalog and the config chain. */
export function representablePath(path:string):boolean {
 return path!=='.'&&!path.split('/').some(s=>s.startsWith('.')||s==='node_modules'||s==='vendor'||s==='__pycache__');
}
