/**
 * Prints which ripgrep and which fd pi's own tools start in this process, once a module named
 * on the command line has loaded: `rg` and `fd` alone when they are the PATH's, a path when
 * pi found one in the agent directory it loaded with.
 */
import * as path from "node:path";
import { pathToFileURL } from "node:url";

await import(pathToFileURL(path.resolve(process.argv[2])).href);
const { searchProgram } = await import("./pi-package.ts");
console.log(JSON.stringify({ rg: searchProgram("rg"), fd: searchProgram("fd") }));
