import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { REPO_ROOT } from "./pi-under-test.ts";

const check = (body: string) => {
 const root = mkdtempSync(path.join(os.tmpdir(), "sepia-static-build-"));
 const run = spawnSync("python3", ["-B", "-c", `import importlib.util, pathlib, sys, struct, os
spec=importlib.util.spec_from_file_location('builder',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
root=pathlib.Path(sys.argv[2])
${body}`, path.join(REPO_ROOT, "scripts/static-launcher.py"), root], {
  encoding: "utf8", timeout: 5000,
  env: { PATH: process.env.PATH ?? "/usr/bin:/bin", PYTHONDONTWRITEBYTECODE: "1" },
 });
 assert.equal(run.status, 0, run.stdout + run.stderr);
};

it("static launcher builder refuses unpinned archives and special source files before extraction", () => check(`
bad=root/'bad.tar.xz';bad.write_bytes(b'not a pinned release')
try:m.unpack(bad,root/'out','bubblewrap-0.13.1');raise AssertionError('unverified source admitted')
except ValueError:pass
assert not (root/'out').exists()
fifo=root/'fifo';os.mkfifo(fifo)
try:m.unpack(fifo,root/'out','bubblewrap-0.13.1');raise AssertionError('FIFO admitted')
except ValueError:pass
link=root/'link';link.symlink_to(bad)
try:m.unpack(link,root/'out','bubblewrap-0.13.1');raise AssertionError('source symlink admitted')
except OSError:pass
`));

it("static launcher builder rejects a dynamic or malformed program table", () => check(`
body=bytearray(128);body[:7]=b'\\x7fELF\\x02\\x01\\x01'
struct.pack_into('<HH',body,16,2,62);struct.pack_into('<Q',body,32,64);struct.pack_into('<HH',body,54,56,1);struct.pack_into('<I',body,64,1)
m.static_image(body)
for kind in [2,3]:
 bad=body+bytearray(56);struct.pack_into('<H',bad,56,2);struct.pack_into('<I',bad,120,kind)
 try:m.static_image(bad);raise AssertionError('dynamic segment beside load admitted')
 except ValueError:pass
for field,value,kind in [(16,3,'H'),(18,183,'H'),(32,2**64-1,'Q'),(54,0,'H'),(56,65535,'H'),(64,2,'I'),(64,3,'I')]:
 bad=bytearray(body);struct.pack_into('<'+kind,bad,field,value)
 try:m.static_image(bad);raise AssertionError('malformed launcher admitted')
 except ValueError:pass
`));
