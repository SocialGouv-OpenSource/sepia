/** Offline release input builder. The carrier embeds the result; no user receipt
 * or artifact path is consulted by public strict startup. */
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, readdirSync, existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
// Fail closed for a loader whose compiled-in search paths are not masked by Init.
export function strictLoaderPaths(diagnostics) {
 const lines=diagnostics.split("\n").filter(line=>line.startsWith("path.system_dirs["));
 const roots=new Set(["/lib/","/usr/lib/","/lib64/","/lib/x86_64-linux-gnu/","/usr/lib/x86_64-linux-gnu/"]);
 if(lines.length===0||lines.some(line=>{const match=/^path\.system_dirs\[0x[0-9a-f]+\]="([^"\\]+)"$/.exec(line);return !match||!roots.has(match[1]);}))throw new Error("strict loader search paths refused");
}
export const strictLanguageFile=name=>name==="tsc"||/^lib(?:\.[A-Za-z0-9]+)*\.d\.ts$/.test(name);
function main() {
const [payload,launcher]=process.argv.slice(2);
if(!payload||!launcher||process.argv.length!==4){process.stderr.write("usage: strict-package.mjs <payload tree> <static bwrap>\n");process.exitCode=2;return;}
mkdirSync(".scratch/strict",{recursive:true});const work=mkdtempSync(resolve(".scratch/strict/build-"));
function run(args){const child=spawnSync("go",args,{stdio:"inherit",env:{...process.env,CGO_ENABLED:"0",GOPROXY:"off"}});if(child.status!==0)throw new Error("strict package build refused");}
run(["build","-C","carrier","-trimpath","-ldflags","-s -w","-o",join(work,"public-bootstrap"),"./cmd/public-bootstrap"]);
run(["build","-C","carrier","-o",join(work,"runtime-pack"),"./cmd/runtime-pack"]);
// Copy only the pinned native server and standard declarations; no executable
// from workspace configuration can join this immutable closure.
const languageSource=resolve("node_modules/@typescript/typescript-linux-x64");
const languagePackage=JSON.parse(readFileSync(join(languageSource,"package.json"),"utf8"));
if(languagePackage.version!=="7.0.2")throw new Error("language server version refused");
const languageTarget=join(resolve(payload),"libexec/typescript");mkdirSync(languageTarget,{recursive:true});
for(const name of readdirSync(join(languageSource,"lib"))){
 if(strictLanguageFile(name))copyFileSync(join(languageSource,"lib",name),join(languageTarget,name));
}
for(const name of ["LICENSE","NOTICE.txt"])copyFileSync(join(languageSource,name),join(languageTarget,name));
const packed=spawnSync(join(work,"runtime-pack"),[resolve(payload),resolve(launcher),join(work,"runtime.tar"),"/bin/bash","/usr/bin/git","/usr/bin/env"],{stdio:"inherit"});if(packed.status!==0)throw new Error("strict runtime pack refused");
const receipt=JSON.parse(readFileSync(join(work,"runtime.tar.json"),"utf8"));const init=receipt.files["opt/sepia/libexec/session-init"];
if(!init||!receipt.files["opt/sepia/libexec/session-controller"]||!receipt.files["opt/sepia/pkg/supervisor/public-start.ts"])throw new Error("strict runtime incomplete");
const loader=receipt.files["lib64/ld-linux-x86-64.so.2"];
if(!loader||createHash("sha256").update(readFileSync(loader.source)).digest("hex")!==loader.sha256)throw new Error("strict loader identity refused");
const diagnostics=spawnSync(loader.source,["--list-diagnostics"],{env:{},encoding:"utf8",timeout:5000,maxBuffer:1<<20});
if(diagnostics.status!==0)throw new Error("strict loader diagnostics refused");
strictLoaderPaths(diagnostics.stdout);
if(createHash("sha256").update(readFileSync(loader.source)).digest("hex")!==loader.sha256)throw new Error("strict loader changed");
const body=readFileSync(join(work,"runtime.tar"));if(createHash("sha256").update(body).digest("hex")!==receipt.sha256)throw new Error("strict runtime changed");
mkdirSync("carrier/payload",{recursive:true});copyFileSync(join(work,"runtime.tar"),"carrier/payload/strict-runtime.tar");copyFileSync(join(work,"public-bootstrap"),"carrier/payload/public-bootstrap");
writeFileSync("carrier/payload/strict-receipt.json",JSON.stringify({SHA256:[...Buffer.from(receipt.sha256,"hex")],Size:receipt.size,Limits:{Entries:receipt.entries,Bytes:receipt.dataBytes,Depth:64},InitSHA256:init.sha256,InitSize:init.size})+"\n");
}
if(process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url)))main();
