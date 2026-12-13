// Run only inside the qualification wrapper, with one owned output directory.
// This small synthetic capsule tests product.Run composition, not the pi runtime.
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const [directory, launcher] = process.argv.slice(2);
if (!directory || !launcher || !directory.startsWith('/') || !launcher.startsWith('/')) throw new Error('explicit owned output and pinned launcher required');
const root = resolve(import.meta.dirname, '../..');
const payload = join(directory, 'payload');
mkdirSync(join(payload, 'pkg/bin'), {recursive: true, mode: 0o700});
copyFileSync(process.execPath, join(payload, 'node'));
copyFileSync(join(root, 'test/fixtures/task-workspace-worker.cjs'), join(payload, 'pkg/bin/pi'));
function run(command, args) {
 const result = spawnSync(command, args, {cwd: join(root, 'carrier'), stdio: 'pipe', maxBuffer: 1 << 20, timeout: 120000});
 if (result.status !== 0 || result.error) throw new Error(String(result.error ?? result.stderr));
}
run('go', ['build', '-o', join(directory,'init'), './cmd/session-init']);
run('go', ['build', '-o', join(directory,'pack'), './cmd/runtime-pack']);
run(join(directory,'pack'), [payload, launcher, join(directory,'runtime.tar')]);
console.log('GIT2-A synthetic native capsule built');
