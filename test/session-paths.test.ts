import { ThreadChild } from "../gui/child.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionPaths } from "../gui/session-paths.ts";
import { SessionFolder, Handles } from "../gui/sessions.ts";

it("session namespace mapping admits only the bound directory and exact owner arguments", () => {
 const paths = new SessionPaths("/host/sessions", "/host/project");
 assert.equal(paths.toGuest("/host/sessions/current.jsonl"), "/session/current.jsonl");
 assert.equal(paths.toHost("/session/current.jsonl"), "/host/sessions/current.jsonl");
 assert.equal(paths.hostCwd("/project"), "/host/project");
 assert.deepEqual(paths.arguments(["--session-dir", paths.sessions, "--session", paths.sessions + "/a.jsonl"]), ["--session-dir", "/session", "--session", "/session/a.jsonl"]);
 assert.equal(Object.isFrozen(paths), true);
 for (const root of ["/", "relative", "/x/", "/x/../y", "/x//y", "/x\n", "/" + "x".repeat(4096)]) assert.throws(() => new SessionPaths(root, "/project"));
 assert.throws(() => new SessionPaths("/same", "/same"));
 for (const name of ["../a.jsonl", "/a.jsonl", "sub/a.jsonl", ".a.jsonl", "a..b.jsonl", "a.jsonl\n", "é.jsonl", "x".repeat(155) + ".jsonl", "a.json", "a.jsonl\0"]) {
  assert.throws(() => paths.toHost("/session/" + name));
  assert.equal(paths.holds(paths.sessions + "/" + name), false);
 }
 for (const file of ["/foreign/a.jsonl", "/session-two/a.jsonl", "/host/sessions/a.jsonl", "a.jsonl"]) assert.throws(() => paths.toHost(file));
 for (const cwd of ["/project/", "/project/sub", "/elsewhere", paths.project]) assert.throws(() => paths.hostCwd(cwd));
 for (const args of [[], ["--session-dir", "/other", "--session", paths.sessions + "/a.jsonl"], ["--session", paths.sessions + "/a.jsonl", "--session-dir", paths.sessions], ["--session-dir", paths.sessions, "--session", paths.sessions + "/a.jsonl", "--resume"]]) assert.throws(() => paths.arguments(args));
});

it("mapped session folders bind guest headers and fork files to one host workspace", async () => {
 const root = mkdtempSync(join(tmpdir(), "sepia-mapping-")); const data = join(root, "data"); mkdirSync(data);
 const paths = new SessionPaths(data, join(root, "workspace"));
 const handles = new Handles(Buffer.alloc(32, 7));
 const folder = new SessionFolder(data, "group", cwd => cwd === paths.project, handles, paths);
 assert.throws(() => new SessionFolder(root, "group", () => true, handles, paths));
 const file = join(data, "a.jsonl"); const other = join(root, "other.jsonl");
 const body = (cwd: string) => JSON.stringify({ type: "session", id: "known", version: 3, cwd, timestamp: "2026-12-05T12:00:00.000Z" }) + "\n";
 writeFileSync(file, body("/project")); writeFileSync(other, body("/project"));
 assert.equal(folder.holds(file), true); assert.equal(folder.holds(other), false);
 assert.equal(folder.ofTheFolder(file, paths.project, "known"), true);
 assert.equal(folder.ofTheFolder(file, paths.project, "wrong"), false);
 assert.equal(folder.ofTheFolder(file, "/another", "known"), false);
 assert.equal(folder.ofTheFolder(other, paths.project, "known"), false);
 const opened = folder.located(Buffer.from("a.jsonl")).opened;
 assert.equal(opened.cwd, paths.project); assert.equal(folder.stillOpened(opened, paths.project), true);
 assert.throws(() => folder.located(Buffer.from("../other.jsonl")));
 for (const cwd of [paths.project, "/foreign", "/project/sub"]) {
  writeFileSync(file, body(cwd));
  assert.equal(folder.ofTheFolder(file, paths.project), false);
  assert.throws(() => folder.located(Buffer.from("a.jsonl")));
 }
});


it("GUI session state maps only bound worker paths and refuses foreign claims", async () => {
 const paths = new SessionPaths("/host/sessions", "/host/project");
 for (const [file, mapped] of [["/session/a.jsonl", true], ["/foreign/a.jsonl", true], [undefined, true], ["/legacy/a.jsonl", false]] as const) {
  const script = `import {createInterface} from 'node:readline'; createInterface({input:process.stdin}).on('line',line=>{ const r=JSON.parse(line); process.stdout.write(JSON.stringify({type:'response',id:r.id,success:true,data:{sessionId:'id',sessionFile:${JSON.stringify(file)}}})+'\\n'); });`;
  const child = new ThreadChild({ launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script], sessions: mapped ? paths : undefined }), cwd: process.cwd(), env: {}, emit: () => {}, requestMs: 2000 });
  try {
   if (file === "/foreign/a.jsonl") await assert.rejects(child.sessionOf(), /./);
   else assert.deepEqual(await child.sessionOf(), { id: "id", file: mapped && file ? "/host/sessions/a.jsonl" : file });
  } finally { await child.stop(); }
 }
});
