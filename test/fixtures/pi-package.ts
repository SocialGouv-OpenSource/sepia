/**
 * pi's own tools as the tests run them: loaded once an agent directory of the test's own is
 * named (`own-agent-directory.ts`, which this imports first), so that pi's grep and find start
 * the ripgrep and the fd of the PATH. `searchProgram` is pi's own lookup of those programs.
 */
import "./own-agent-directory.ts";
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition, createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "@earendil-works/pi-coding-agent";
export { getToolPath as searchProgram } from "../../node_modules/@earendil-works/pi-coding-agent/dist/utils/tools-manager.js";
