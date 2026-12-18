import './fixtures/own-agent-directory.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { it } from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const moduleURL = new URL('../bin/session-storage.mjs', import.meta.url).href;
const { sessionStorage, persist } = await import(moduleURL);
const patcher = await import(new URL('../bin/session-patch.mjs', import.meta.url).href);
const pack = fs.realpathSync(join(root, 'node_modules/@earendil-works/pi-coding-agent'));
if (process.env.SEPIA_R0_BASELINE !== '1') patcher.installSessionStorage(pack);
const { SessionManager } = await import(new URL(`file://${pack}/dist/core/session-manager.js`).href);
const fresh = () => fs.mkdtempSync(join(tmpdir(), 'session-durable-'));
const header = { type: 'session', id: 'test', version: 3, cwd: '/fixture', timestamp: '2026-12-04T00:00:00Z' };
const message = { type: 'message', id: 'one', parentId: null, message: { role: 'user', content: 'hello', timestamp: 1 } };
const entries = [header, message];
const user = { role: 'user', content: 'hello', timestamp: 1 };

function brokenWrite<T>(body: () => T): T {
  const before = fs.writeFileSync;
  fs.writeFileSync = (() => { throw Object.assign(new Error('synthetic disk full'), { code: 'ENOSPC' }); }) as typeof before;
  syncBuiltinESMExports();
  try { return body(); } finally { fs.writeFileSync = before; syncBuiltinESMExports(); }
}

it('session durability excludes stale appends and rewrites after a memory change', () => {
  for (const rewrite of [false, true]) {
    const dir = fresh();
    const first = SessionManager.create(dir, dir);
    first.appendMessage(user);
    const file = first.getSessionFile();
    const stale = SessionManager.open(file, dir);
    first.appendCustomEntry('sepia-task-memory-v1', { revision: 1 });
    const expected = fs.readFileSync(file);
    assert.throws(() => rewrite ? stale._rewriteFile() : stale.appendMessage(user), /WRITER_STALE/);
    assert.deepEqual(fs.readFileSync(file), expected);
    const resumed = SessionManager.open(file, dir);
    resumed.appendMessage(user);
    assert.equal(SessionManager.open(file, dir).getEntries().length, 3);
    assert.throws(() => first.appendMessage(user), /WRITER_STALE/);
  }
});

it('session memory freshness follows the pinned writer but not external changes', () => {
  const dir = fresh(), manager = SessionManager.create(dir, dir);
  manager.appendMessage(user);
  const file = manager.getSessionFile();
  const current = Reflect.get(manager.getHeader(), Symbol.for('sepia.sessionCurrent.v1'));
  assert.ok(current(file));
  assert.equal(current(join(dir, 'unrelated')), false);
  manager.appendCustomEntry('note', {});
  assert.ok(current(file));
  fs.appendFileSync(file, '\n');
  assert.equal(current(file), false);
  assert.equal(JSON.stringify(manager.getHeader()).includes('sessionCurrent'), false);
});

it('session durability respects an existing writer lease even when the file has not changed', () => {
  const dir = fresh();
  const first = SessionManager.create(dir, dir);
  first.appendMessage(user);
  const file = first.getSessionFile(), fd = fs.openSync(dir, 'r');
  const before = fs.readFileSync(file);
  try {
    assert.equal(spawnSync('/usr/bin/flock', ['-n', '3'], { env: {}, stdio: ['ignore', 'ignore', 'ignore', fd] }).status, 0);
    assert.throws(() => first.appendMessage(user), /WRITER_BUSY/);
    assert.deepEqual(fs.readFileSync(file), before);
  } finally { fs.closeSync(fd); }
  SessionManager.open(file, dir).appendMessage(user);
});

it('session durability refuses to acknowledge deletion during append or replacement', () => {
  for (const replace of [false, true]) {
    const dir = fresh(), file = join(dir, 'gone.jsonl');
    sessionStorage().publish(file, entries, false);
    let removed = false;
    const racing = sessionStorage({ ...fs, fsyncSync(fd: number) {
      fs.fsyncSync(fd);
      if (!removed) { fs.unlinkSync(file); removed = true; }
    } });
    assert.throws(() => replace ? racing.publish(file, entries, true) : racing.append(file, message), /WRITER_STALE/);
    assert.ok(removed);
    assert.deepEqual(fs.readdirSync(dir), []);
  }
});

it('session durability releases the local writer lease after a killed append', () => {
  const dir = fresh(), first = SessionManager.create(dir, dir);
  first.appendMessage(user);
  const file = first.getSessionFile();
  const code = `import fs from 'node:fs';
    import {load, persist} from ${JSON.stringify(moduleURL)};
    const sessionFile = ${JSON.stringify(file)};
    const owner = { sessionFile, fileEntries: load(sessionFile), persist: true, flushed: true };
    fs.writeFileSync = () => { process.kill(process.pid, 'SIGKILL'); };
    persist(owner, {id:'m2',type:'label',parentId:null});`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 5000 });
  assert.equal(child.signal, 'SIGKILL');
  first.appendMessage(user);
  assert.equal(SessionManager.open(file, dir).getEntries().length, 2);
});

it('session durability keeps the previous transcript when rewriting fails', () => {
  const dir = fresh();
  const session = SessionManager.create(dir, dir);
  session.appendMessage(user);
  const file = session.getSessionFile();
  const before = fs.readFileSync(file);
  brokenWrite(() => assert.throws(() => session._rewriteFile(), /synthetic disk full/));
  assert.deepEqual(fs.readFileSync(file), before);
});

it('session durability does not publish an incomplete first message', () => {
  const dir = fresh();
  const session = SessionManager.create(dir, dir);
  brokenWrite(() => assert.throws(() => session.appendMessage(user), /synthetic disk full/));
  assert.equal(fs.existsSync(session.getSessionFile()), false);
});

it('session durability reads a valid unterminated record without modifying the original', () => {
  const dir = fresh();
  const file = join(dir, 'source.jsonl');
  const text = JSON.stringify(header);
  fs.writeFileSync(file, text);
  const session = SessionManager.open(file, dir);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  session.appendMessage(user);
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 2);
});

it('session durability refuses corrupt records and leaves their evidence unchanged', () => {
  const dir = fresh();
  const file = join(dir, 'source.jsonl');
  const text = `${JSON.stringify(header)}\n{"type":`;
  fs.writeFileSync(file, text);
  assert.throws(() => SessionManager.open(file, dir), /CORRUPT_LINE:2/);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
});

it('session durability stops an uncertain writer after a sync failure', () => {
  const dir = fresh();
  const session = SessionManager.create(dir, dir);
  session.appendMessage(user);
  const before = fs.fsyncSync;
  fs.fsyncSync = () => { throw new Error('synthetic sync failure'); };
  syncBuiltinESMExports();
  try { assert.throws(() => session.appendMessage(user), /synthetic sync failure/); }
  finally { fs.fsyncSync = before; syncBuiltinESMExports(); }
  const bytes = fs.readFileSync(session.getSessionFile());
  assert.throws(() => session.appendMessage(user), /WRITER_POISONED/);
  assert.deepEqual(fs.readFileSync(session.getSessionFile()), bytes);
});

it('session durability rejects missing, duplicate and forward graph links instead of hiding history', () => {
  for (const tail of [
    { ...message, id: 'two', parentId: 'missing' },
    { ...message, parentId: 'one' },
    { ...message, id: 'two', parentId: 'two' },
    header,
  ]) {
    const dir = fresh(); const file = join(dir, 'source.jsonl');
    const text = [...entries, tail].map(entry => JSON.stringify(entry)).join('\n') + '\n';
    fs.writeFileSync(file, text);
    assert.throws(() => SessionManager.open(file, dir), /CORRUPT_(GRAPH|HEADER)/);
    assert.equal(fs.readFileSync(file, 'utf8'), text);
  }
});

it('session durability publishes private files without clobbering and rejects linked paths', () => {
  const dir = fresh(); const file = join(dir, 'one.jsonl'); const linked = join(dir, 'link.jsonl');
  const storage = sessionStorage();
  storage.publish(file, entries, false);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.throws(() => storage.publish(file, [header], false), /EEXIST/);
  assert.deepEqual(storage.load(file), entries);
  fs.symlinkSync(file, linked);
  assert.throws(() => storage.load(linked), /ELOOP/);
  assert.throws(() => storage.append(linked, message), /ELOOP/);
  fs.unlinkSync(linked); fs.linkSync(file, linked);
  assert.throws(() => storage.load(linked), /UNSAFE_FILE/);
  assert.throws(() => storage.append(file, message), /UNSAFE_FILE/);
});

it('session durability preserves new and old transcripts across killed publications', () => {
  for (const replace of [false, true]) for (const point of ['writeFileSync', 'fsyncSync', replace ? 'renameSync' : 'linkSync']) {
    const dir = fresh(); const file = join(dir, 'one.jsonl');
    const old = `${JSON.stringify(header)}\n`;
    if (replace) fs.writeFileSync(file, old);
    const code = `import fs from 'node:fs';import{sessionStorage}from ${JSON.stringify(moduleURL)};const original=fs[${JSON.stringify(point)}];fs[${JSON.stringify(point)}]=(...args)=>{const r=original(...args);process.kill(process.pid,'SIGKILL');return r};sessionStorage().publish(${JSON.stringify(file)},${JSON.stringify(entries)},${replace});`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 10000, encoding: 'utf8' });
    assert.equal(run.signal, 'SIGKILL', run.stderr);
    const published = point === 'renameSync' || point === 'linkSync';
    if (published) {
      // Creation can leave the private temporary link on abrupt death; inspect content, not
      // a normal reopen (which refuses a multiply-linked file until explicit recovery).
      assert.deepEqual(fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line)), entries);
    } else if (replace) assert.equal(fs.readFileSync(file, 'utf8'), old);
    else assert.equal(fs.existsSync(file), false);
  }
});

it('session durability recovers only the valid prefix into a new private file without modifying evidence', () => {
  const dir = fresh(); const source = join(dir, 'source.jsonl'); const destination = join(dir, 'recovered.jsonl');
  const text = entries.map(e => JSON.stringify(e)).join('\n') + '\n{"type":\n' + JSON.stringify({ ...message, id: 'later' });
  fs.writeFileSync(source, text);
  const storage = sessionStorage();
  const result = storage.recover(source, destination);
  assert.deepEqual(result, { entries: 1, stoppedLine: 3 });
  assert.equal(fs.readFileSync(source, 'utf8'), text);
  const recovered = storage.load(destination);
  assert.notEqual(recovered[0].id, header.id);
  assert.equal(recovered[0].parentSession, source);
  assert.equal(recovered.length, 2);
  assert.throws(() => storage.recover(source, destination), /EEXIST/);
  fs.linkSync(source, join(dir, 'publication-temp'));
  const other = join(dir, 'recovered-link.jsonl');
  storage.recover(source, other);
  assert.equal(fs.statSync(other).nlink, 1);
  assert.equal(fs.readFileSync(source, 'utf8'), text);
});

it('session durability rejects a changed bootstrap instead of silently missing its patch', () => {
  const dir = fresh(); fs.mkdirSync(join(dir, 'dist/bundle'), { recursive: true });
  const entries = JSON.parse(fs.readFileSync(join(root, 'bin/session-patches.json'), 'utf8')).entries;
  for (const file of Object.keys(entries)) fs.copyFileSync(join(pack, file), join(dir, file));
  fs.appendFileSync(join(dir, 'dist/bundle/cli-runtime.js'), '\n');
  assert.throws(() => patcher.installSessionStorage(dir, join(dir, 'dist/bundle/cli.js')), /ENTRY_MISMATCH/);
  assert.throws(() => patcher.installSessionStorage(pack, '/unqualified/pi'), /ENTRY_MISMATCH/);
});

it('session durability bounds bootstrap reads and refuses pipes and symlinks', () => {
  const dir = fresh(); fs.mkdirSync(join(dir, 'dist/bundle'), { recursive: true });
  const bootstraps = JSON.parse(fs.readFileSync(join(root, 'bin/session-patches.json'), 'utf8')).entries;
  for (const file of Object.keys(bootstraps)) fs.copyFileSync(join(pack, file), join(dir, file));
  const target = join(dir, 'dist/bundle/cli.js');
  fs.writeFileSync(target, Buffer.alloc(65537));
  assert.throws(() => patcher.installSessionStorage(dir, join(dir, 'dist/bundle/cli.js')), /ENTRY_MISMATCH/);
  fs.unlinkSync(target);
  fs.symlinkSync(join(pack, 'dist/bundle/cli.js'), target);
  assert.throws(() => patcher.installSessionStorage(dir, join(dir, 'dist/bundle/cli.js')), /ENTRY_MISMATCH/);
  fs.unlinkSync(target);
  assert.equal(spawnSync('mkfifo', [target]).status, 0);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { installSessionStorage } = await import(${JSON.stringify(new URL('../bin/session-patch.mjs', import.meta.url).href)});
    try { installSessionStorage(${JSON.stringify(dir)}, ${JSON.stringify(join(dir, 'dist/bundle/cli.js'))}); process.exit(10); }
    catch (error) { if (!String(error).includes('ENTRY_MISMATCH')) throw error; }
  `], { timeout: 5000, encoding: 'utf8' });
  assert.equal(child.status, 0, String(child.error ?? child.stderr));
});

it('session durability recovers intact UTF-8 records before a torn multibyte character', () => {
  const dir = fresh(); const source = join(dir, 'source.jsonl'); const destination = join(dir, 'new.jsonl');
  const original = Buffer.concat([Buffer.from(entries.map(e => JSON.stringify(e)).join('\n') + '\n{"text":"'), Buffer.from([0xe2, 0x82])]);
  fs.writeFileSync(source, original);
  const storage = sessionStorage();
  assert.throws(() => storage.load(source));
  assert.deepEqual(storage.recover(source, destination), { entries: 1, stoppedLine: 3 });
  assert.equal(storage.load(destination).length, 2);
  assert.deepEqual(fs.readFileSync(source), original);
});

it('session durability refuses oversized evidence and never follows a linked destination directory', () => {
  const dir = fresh(); const source = join(dir, 'large.jsonl');
  fs.writeFileSync(source, ''); fs.truncateSync(source, 256 * 1024 * 1024 + 1);
  const storage = sessionStorage();
  assert.throws(() => storage.load(source), /TOO_LARGE/);
  assert.throws(() => storage.recover(source, join(dir, 'new.jsonl')), /TOO_LARGE/);
  fs.symlinkSync(dir, join(dir, 'alias'));
  assert.throws(() => storage.publish(join(dir, 'alias/escape.jsonl'), entries, false));
  assert.equal(fs.existsSync(join(dir, 'escape.jsonl')), false);
});

it('session durability rejects a future format and invalid identity before publishing', () => {
  const dir = fresh(); const source = join(dir, 'source.jsonl');
  const storage = sessionStorage();
  for (const bad of [{ ...header, version: 4 }, { ...header, id: 3 }]) {
    fs.writeFileSync(source, JSON.stringify(bad) + '\n');
    assert.throws(() => storage.load(source), /VERSION_UNSUPPORTED|CORRUPT_HEADER/);
    assert.throws(() => storage.publish(join(dir, 'new.jsonl'), [bad], false), /VERSION_UNSUPPORTED|CORRUPT_HEADER/);
    assert.equal(fs.existsSync(join(dir, 'new.jsonl')), false);
  }
});

it('session durability reports directory sync failure even after a complete publication', () => {
  const dir = fresh(); const file = join(dir, 'new.jsonl');
  const storage = sessionStorage({ ...fs, fsyncSync(fd: number) {
    if (fs.fstatSync(fd).isDirectory()) throw new Error('synthetic directory sync failure');
    fs.fsyncSync(fd);
  } });
  assert.throws(() => storage.publish(file, entries, false), /synthetic directory sync failure/);
  assert.deepEqual(sessionStorage().load(file), entries);
});

it('session durability applies its byte budget before publishing or appending', () => {
  const dir = fresh(); const file = join(dir, 'new.jsonl');
  const storage = sessionStorage(fs, 128);
  assert.throws(() => storage.publish(file, entries, false), /TOO_LARGE/);
  assert.equal(fs.existsSync(file), false);
  sessionStorage().publish(file, [header], false);
  const before = fs.readFileSync(file);
  assert.throws(() => storage.append(file, message), /TOO_LARGE/);
  assert.deepEqual(fs.readFileSync(file), before);
});

it('session durability refuses unowned files and externally writable publication directories', () => {
  const dir = fresh(); const file = join(dir, 'source.jsonl');
  sessionStorage().publish(file, entries, false);
  const foreign = sessionStorage({ ...fs, fstatSync(fd: number) {
    const stat = fs.fstatSync(fd);
    return new Proxy(stat, { get(target, prop) { return prop === 'uid' ? process.getuid!() + 1 : Reflect.get(target, prop); } });
  } });
  assert.throws(() => foreign.load(file), /UNSAFE_FILE/);
  assert.throws(() => foreign.publish(join(dir, 'foreign.jsonl'), entries, false), /UNSAFE_DIRECTORY/);
  const nested = join(dir, 'nested'); fs.mkdirSync(nested); fs.chmodSync(nested, 0o775);
  sessionStorage().publish(join(nested, 'protected-by-private-ancestor.jsonl'), entries, false);
  // A private /tmp can protect even a 0777 child. Model traversable ancestors
  // on the actual directory descriptors without opening the test tree to others.
  const exposed = sessionStorage({ ...fs, fstatSync(fd: number) {
    const stat = fs.fstatSync(fd);
    if (stat.isDirectory()) stat.mode |= 0o011;
    return stat;
  } });
  for (const mode of [0o775, 0o757, 0o777]) {
    fs.chmodSync(nested, mode);
    const target = join(nested, 'shared.jsonl');
    assert.throws(() => exposed.publish(target, entries, false), /UNSAFE_DIRECTORY/);
    assert.equal(fs.existsSync(target), false);
  }
});

it('session durability preserves ordinary branches and static forks with the pinned writer', () => {
  const dir = fresh(); const session = SessionManager.create(dir, dir);
  const id = session.appendMessage(user);
  const original = session.getSessionFile();
  const fork = session.createBranchedSession(id);
  assert.notEqual(fork, original);
  assert.equal(SessionManager.open(fork, dir).getEntries().length, 1);
  const copied = SessionManager.forkFrom(original, dir, dir);
  assert.notEqual(copied.getSessionFile(), original);
  assert.equal(copied.getEntries().length, 1);
});

it('session durability recovery command reports its result in both languages and refuses overwrite', () => {
  const command = fileURLToPath(new URL('../bin/session-recover.mjs', import.meta.url));
  for (const language of ['en', 'fr']) {
    const dir = fresh(); const source = join(dir, 'source.jsonl'); const destination = join(dir, 'new.jsonl');
    fs.writeFileSync(source, entries.map(e => JSON.stringify(e)).join('\n') + '\n{"type":');
    const env = { ...process.env, SEPIA_LANGUAGE: language };
    const missing = spawnSync(process.execPath, [command, source], { env, encoding: 'utf8', timeout: 10000 });
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, language === 'fr' ? /Utilisation/ : /Usage/);
    const run = spawnSync(process.execPath, [command, source, destination], { env, encoding: 'utf8', timeout: 10000 });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, language === 'fr' ? /Récupération enregistrée/ : /Recovery saved/);
    assert.match(run.stdout, /3/);
    const before = fs.readFileSync(destination);
    const repeated = spawnSync(process.execPath, [command, source, destination], { env, encoding: 'utf8', timeout: 10000 });
    assert.equal(repeated.status, 1);
    assert.deepEqual(fs.readFileSync(destination), before);
  }
});

it('session durability patch refuses changed upstream source before executing it', () => {
  const patches = JSON.parse(fs.readFileSync(join(root, 'bin/session-patches.json'), 'utf8')).modules;
  for (const patch of patches) {
    const original = fs.readFileSync(join(pack, patch.file), 'utf8');
    assert.match(patcher.transformSessionModule(original, patch), /__sepiaSessionStorage/);
    assert.throws(() => patcher.transformSessionModule(`${original}\n`, patch), /VERSION_MISMATCH/);
    assert.throws(() => patcher.transformSessionModule(original, { ...patch, changes: [{ before: 'absent-source-anchor', after: '' }] }), /ANCHOR_MISMATCH/);
  }
});
