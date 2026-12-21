// Run with the staged application's bin directory as the sole argument.
// No user profile, real transcripts or network access are needed.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

assert.equal(process.argv.length, 3, 'usage: node smoke.mjs <staged-bin>');
const bin = resolve(process.argv[2]);
const sandbox = mkdtempSync(join(realpathSync.native(tmpdir()), 'Sepia données '));
const root = join(sandbox, 'agent');
process.env.PI_CODING_AGENT_DIR = root;
try {
  const store = await import(pathToFileURL(join(bin, 'desktop-store.mjs')).href);
  const dir = join(root, 'séances parallèles');
  store.ensurePrivateFolder(dir);
  const file = join(dir, 'une séance.jsonl');
  store.writePrivateFile(file, 'abc', false);
  assert.throws(() => store.writePrivateFile(file, 'lost', false));
  assert.throws(() => store.writePrivateFile(join(sandbox, 'outside'), 'lost', false));
  assert.equal(store.safeRead(file, { limit: 2 }).problem, 'too large');
  assert.equal(store.safeRead(file, { limit: 2, tail: true }).bytes.toString(), 'bc');
  const first = store.loadSessionFile(file, 64);
  const lease = { expected: first.version };
  const id = statSync(file, { bigint: true }).ino;
  store.commitSession('append', file, Buffer.from('ok\n'), 64, lease);
  assert.equal(statSync(file, { bigint: true }).ino, id);
  assert.equal(store.readPrivateFile(file, 64).toString(), 'abc\nok\n');
  assert.throws(() => store.commitSession('replace', file, Buffer.from('stale'), 64, lease), /WRITER_STALE/);
  assert.equal(store.sessionVersion(file), lease.committed);

  const lock = join(dir, 'server');
  const hold = await store.holdPrivateFile(lock);
  assert.ok(hold);
  try {
    assert.equal(await store.holdPrivateFile(lock), undefined);
    const parallel = await store.holdPrivateFile(join(dir, 'second'));
    assert.ok(parallel);
    await parallel.release();
  } finally { hold.release(); }
  const again = await store.holdPrivateFile(lock);
  assert.ok(again);
  await again.release();

  if (store.nativeDesktop) {
    const { load, persist, rewrite } = await import(pathToFileURL(join(bin, 'session-storage.mjs')).href);
    const sessionFile = join(dir, 'projet.jsonl');
    const header = { type: 'session', id: 'demo', version: 3, cwd: dir };
    const first = { type: 'message', id: 'one', parentId: null };
    const owner = { sessionFile, fileEntries: [header, first], persist: true, flushed: false, _hasConversation: () => true };
    persist(owner, first);
    const other = { ...owner, fileEntries: load(sessionFile) };
    const next = { type: 'message', id: 'two', parentId: 'one' };
    owner.fileEntries.push(next);
    persist(owner, next);
    assert.throws(() => rewrite(other), /WRITER_STALE/);
    assert.throws(() => rewrite(other), /WRITER_POISONED/);
    assert.deepEqual(load(sessionFile), [header, first, next]);
  }
} finally {
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 10 });
}
