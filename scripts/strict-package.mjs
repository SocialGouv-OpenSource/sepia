/** Offline release input builder. The carrier embeds the result; no user receipt
 * or artifact path is consulted by public strict startup. */
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, readdirSync, lstatSync, existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { interpreterOf } from "./elf.mjs";
// Fail closed for a loader whose compiled-in search paths are not masked by Init.
export function strictLoaderPaths(diagnostics) {
 const lines=diagnostics.split("\n").filter(line=>line.startsWith("path.system_dirs["));
 const roots=new Set(["/lib/","/usr/lib/","/lib64/","/lib/x86_64-linux-gnu/","/usr/lib/x86_64-linux-gnu/"]);
 if(lines.length===0||lines.some(line=>{const match=/^path\.system_dirs\[0x[0-9a-f]+\]="([^"\\]+)"$/.exec(line);return !match||!roots.has(match[1]);}))throw new Error("strict loader search paths refused");
}
// SDK sources for pure-Go navigation: compiler binaries are carried separately;
// command sources, test fixtures and optional cgo/boringcrypto objects are not inputs.
export const strictGoSource=name=>!name.split('/').includes('testdata')&&!name.startsWith('cmd/')&&name!=='cmd'&&!name.endsWith('_test.go')&&!name.endsWith('.syso');
export const strictLanguageFile=name=>name==="tsc"||/^lib(?:\.[A-Za-z0-9]+)*\.d\.ts$/.test(name);
export function verifiedTypeScriptFile(manifest,name,body){
 const entry=manifest?.version==="7.0.2"&&Object.hasOwn(manifest.files??{},name)?manifest.files[name]:undefined;
 return !!entry&&entry.size===body.length&&createHash("sha256").update(body).digest("hex")===entry.sha256;
}
export const pinnedGopls=info=>info?.Path==="golang.org/x/tools/gopls"&&info.Version==="v0.21.1"&&info.Replace===undefined;
export const runtimeFitsProduct=receipt=>Number.isSafeInteger(receipt?.dataBytes)&&receipt.dataBytes>=0&&Number.isSafeInteger(receipt.entries)&&receipt.entries>=0&&receipt.entries<=1<<20&&receipt.dataBytes+receipt.entries*8192<=768*1024*1024;
export const runtimeFitsHost=receipt=>runtimeFitsProduct(receipt)&&receipt.entries>0&&receipt.entries<=65536&&Number.isSafeInteger(receipt.size)&&receipt.size>0&&receipt.size+receipt.dataBytes+receipt.entries*8192<=1536*1024*1024;
function main() {
const [payload,launcher]=process.argv.slice(2);
if(!payload||!launcher||process.argv.length!==4){process.stderr.write("usage: strict-package.mjs <payload tree> <static bwrap>\n");process.exitCode=2;return;}
mkdirSync(".scratch/strict",{recursive:true});const work=mkdtempSync(resolve(".scratch/strict/build-"));
function run(args,extra={}){const child=spawnSync("go",args,{stdio:"inherit",env:{...process.env,CGO_ENABLED:"0",GOPROXY:"off",GOTOOLCHAIN:"local",GOENV:"off",...extra}});if(child.status!==0)throw new Error("strict package build refused");}
run(["build","-C","carrier","-trimpath","-ldflags","-s -w","-o",join(work,"public-bootstrap"),"./cmd/public-bootstrap"]);
run(["build","-C","carrier","-o",join(work,"runtime-pack"),"./cmd/runtime-pack"]);
// Copy only the pinned native server and standard declarations; no executable
// from workspace configuration can join this immutable closure.
const languageSource=resolve("node_modules/@typescript/typescript-linux-x64");
const languagePackage=JSON.parse(readFileSync(join(languageSource,"package.json"),"utf8"));
if(languagePackage.version!=="7.0.2")throw new Error("language server version refused");
const languageTarget=join(resolve(payload),"libexec/typescript");mkdirSync(languageTarget,{recursive:true});
const languageManifest=JSON.parse(readFileSync(new URL("../language-servers/typescript-7.0.2.json",import.meta.url),"utf8"));
const languageFiles=["LICENSE","NOTICE.txt",...readdirSync(join(languageSource,"lib")).filter(strictLanguageFile).map(n=>"lib/"+n)];
if(JSON.stringify([...languageFiles].sort())!==JSON.stringify(Object.keys(languageManifest.files).sort()))throw new Error("TypeScript asset inventory refused");
for(const name of languageFiles){
 const body=readFileSync(join(languageSource,name));if(!verifiedTypeScriptFile(languageManifest,name,body))throw new Error("TypeScript asset identity refused");
 writeFileSync(join(languageTarget,name.startsWith("lib/")?name.slice(4):name),body,{mode:name==="lib/tsc"?0o755:0o644});
}
if(interpreterOf(join(languageTarget,"tsc"))!==undefined)throw new Error("TypeScript server must be static");
// Additional language assets are pinned inputs, verified before joining the closure.
run(["build","-C","carrier","-o",join(work,"language-pack"),"./cmd/language-pack"]);
const archive=resolve(process.env.SEPIA_LANGUAGE_ASSETS??".scratch/language-assets","pyright-1.1.407.tgz");
const pythonTarget=join(resolve(payload),"libexec/pyright");
if(spawnSync(join(work,"language-pack"),[archive,pythonTarget],{stdio:"inherit"}).status!==0)throw new Error("Python language asset refused; run task language:fetch first");
const goTarget=join(resolve(payload),"libexec/gopls");mkdirSync(goTarget,{recursive:true});
run(["mod","verify","-C","language-servers"],process.env.SEPIA_LANGUAGE_GOMODCACHE?{GOMODCACHE:process.env.SEPIA_LANGUAGE_GOMODCACHE}:{});
run(["build","-C","language-servers","-mod=readonly","-trimpath","-ldflags","-s -w","-o",join(goTarget,"gopls"),"golang.org/x/tools/gopls"],process.env.SEPIA_LANGUAGE_GOMODCACHE?{GOMODCACHE:process.env.SEPIA_LANGUAGE_GOMODCACHE}:{});
const toolchain=spawnSync("go",["env","-json","GOROOT","GOVERSION"],{encoding:"utf8",env:{...process.env,GOENV:"off",GOTOOLCHAIN:"local"}});
if(toolchain.status!==0)throw new Error("Go language runtime refused");
const goInfo=JSON.parse(toolchain.stdout);if(!/^go1\.26(?:\.[0-9]+)?$/.test(goInfo.GOVERSION))throw new Error("Go language runtime version refused");
function copyLanguageTree(source,target,relative){
 if(relative!==undefined&&!strictGoSource(relative))return;
 const info=lstatSync(source);if(info.isSymbolicLink())throw new Error("language runtime link refused");
 if(info.isDirectory()){mkdirSync(target,{recursive:true});for(const name of readdirSync(source))copyLanguageTree(join(source,name),join(target,name),relative===undefined?undefined:(relative?relative+"/":"")+name);}
 else if(info.isFile())copyFileSync(source,target);else throw new Error("language runtime special file refused");
}
for(const name of ["bin/go","pkg/tool/linux_amd64","src","lib","go.env","VERSION"]){const target=join(goTarget,"go",name);mkdirSync(join(target,".."),{recursive:true});copyLanguageTree(join(goInfo.GOROOT,name),target,name==="src"?"":undefined);}
for(const name of ["bin/go",...readdirSync(join(goTarget,"go/pkg/tool/linux_amd64")).map(n=>"pkg/tool/linux_amd64/"+n)])if(interpreterOf(join(goTarget,"go",name))!==undefined)throw new Error("Go language runtime must be static");
const moduleInfo=spawnSync("go",["list","-C","language-servers","-m","-json","golang.org/x/tools/gopls"],{encoding:"utf8",env:{...process.env,GOENV:"off",GOTOOLCHAIN:"local",GOPROXY:"off",...(process.env.SEPIA_LANGUAGE_GOMODCACHE?{GOMODCACHE:process.env.SEPIA_LANGUAGE_GOMODCACHE}:{})}});
if(moduleInfo.status!==0)throw new Error("Go language license refused");
const moduleMetadata=JSON.parse(moduleInfo.stdout);if(!pinnedGopls(moduleMetadata))throw new Error("Go language server version refused");
if(interpreterOf(join(goTarget,"gopls"))!==undefined)throw new Error("Go language server must be static");
const moduleDir=moduleMetadata.Dir;copyFileSync(join(moduleDir,"LICENSE"),join(goTarget,"LICENSE"));
for(const name of ["LICENSE","PATENTS"])copyFileSync(join(goInfo.GOROOT,"src/vendor/golang.org/x/sys",name),join(goTarget,"go",name));
const packed=spawnSync(join(work,"runtime-pack"),[resolve(payload),resolve(launcher),join(work,"runtime.tar"),"/bin/bash","/usr/bin/git","/usr/bin/env"],{stdio:"inherit"});if(packed.status!==0)throw new Error("strict runtime pack refused");
const receipt=JSON.parse(readFileSync(join(work,"runtime.tar.json"),"utf8"));if(!runtimeFitsHost(receipt))throw new Error("strict runtime exceeds mount budget");const init=receipt.files["opt/sepia/libexec/session-init"];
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
