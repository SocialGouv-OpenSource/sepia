/** Durable storage used by the pinned pi session writer, not a second transcript writer. */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { remoteSessionStorage } from './remote-session-storage.mjs';
import { nativeDesktop, readPrivateFile, loadSessionFile, commitSession, sessionVersion } from './desktop-store.mjs';
import { randomUUID } from 'node:crypto';
import { basename, dirname } from 'node:path';

export const MAX_SESSION_BYTES = 256 * 1024 * 1024;

export function sessionStorage(io = fs, maxBytes = MAX_SESSION_BYTES, remote) {
  const c = io.constants;
  function regular(fd, allowLinks = false) {
    const stat = io.fstatSync(fd);
    if (!stat.isFile() || (!allowLinks && stat.nlink !== 1) || stat.uid !== process.getuid()) {
      throw new Error('SEPIA_SESSION_UNSAFE_FILE');
    }
    return stat;
  }
  function folder(file) {
    const fd = io.openSync(dirname(file), c.O_RDONLY | c.O_DIRECTORY | c.O_NOFOLLOW);
    try {
      const stat = io.fstatSync(fd);
      if (!stat.isDirectory() || stat.uid !== process.getuid() || ((stat.mode & 0o022) !== 0 && !privateAncestor(fd))) throw new Error('SEPIA_SESSION_UNSAFE_DIRECTORY');
      return { fd, target: `/proc/self/fd/${fd}/${basename(file)}` };
    } catch (error) { io.closeSync(fd); throw error; }
  }
  function privateAncestor(fd) {
    // pi creates nested session folders with the process umask. A group-writable child
    // remains inaccessible to others when an owned 0700 ancestor protects its pathname.
    let current = io.openSync(`/proc/self/fd/${fd}`, c.O_RDONLY | c.O_DIRECTORY);
    try {
      for (let depth = 0; depth < 256; depth++) {
        const here = io.fstatSync(current);
        if (here.uid === process.getuid() && (here.mode & 0o077) === 0) return true;
        const parent = io.openSync(`/proc/self/fd/${current}/..`, c.O_RDONLY | c.O_DIRECTORY);
        const above = io.fstatSync(parent);
        io.closeSync(current); current = parent;
        if (above.dev === here.dev && above.ino === here.ino) return false;
      }
      return false;
    } finally { io.closeSync(current); }
  }
  function content(file, allowLinks = false) {
    // Recovery on desktop intentionally retains the single-link requirement.
    if (nativeDesktop) return readPrivateFile(file, maxBytes);
    let fd;
    try { fd = io.openSync(file, c.O_RDONLY | c.O_NOFOLLOW | c.O_NONBLOCK); }
    catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
    try {
      const stat = regular(fd, allowLinks);
      if (stat.size > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');
      // Read a bounded buffer even if another writer grows the file after fstat.
      const bytes = Buffer.alloc(Math.min(stat.size + 1, maxBytes + 1));
      let n = 0;
      for (;;) {
        const got = io.readSync(fd, bytes, n, bytes.length - n, n);
        if (got === 0) break;
        n += got;
        if (n === bytes.length) throw new Error('SEPIA_SESSION_CHANGED_DURING_READ');
      }
      return bytes.subarray(0, n);
    } finally { io.closeSync(fd); }
  }
  function parse(text) {
    const entries = [];
    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      if (!line.trim()) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { throw new Error(`SEPIA_SESSION_CORRUPT_LINE:${index + 1}`); }
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.type !== 'string') {
        throw new Error(`SEPIA_SESSION_CORRUPT_LINE:${index + 1}`);
      }
      entries.push(entry);
    }
    if (entries.length && (entries[0].type !== 'session' || typeof entries[0].id !== 'string' || !entries[0].id)) {
      throw new Error('SEPIA_SESSION_CORRUPT_HEADER');
    }
    validate(entries);
    return entries;
  }
  function validate(entries) {
    if (entries.length === 0) return;
    if (entries[0].type !== 'session' || typeof entries[0].id !== 'string' || !entries[0].id) throw new Error('SEPIA_SESSION_CORRUPT_HEADER');
    if (entries[0].version !== undefined && ![1, 2, 3].includes(entries[0].version)) throw new Error('SEPIA_SESSION_VERSION_UNSUPPORTED');
    const ids = new Set();
    for (const entry of entries.slice(1)) accept(entry, entries[0], ids);
  }
  function accept(entry, header, ids) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.type !== 'string') throw new Error('SEPIA_SESSION_CORRUPT_RECORD');
    if (entry.type === 'session') throw new Error('SEPIA_SESSION_CORRUPT_HEADER');
    // Older formats receive IDs during pi's migration; validate the migrated rewrite too.
    if (header.version !== 3) return;
    if (typeof entry.id !== 'string' || !entry.id || ids.has(entry.id) ||
        (entry.parentId !== null && (typeof entry.parentId !== 'string' || !ids.has(entry.parentId)))) {
      throw new Error('SEPIA_SESSION_CORRUPT_GRAPH');
    }
    ids.add(entry.id);
  }
  function load(file) {
    const text = content(file);
    return text === undefined ? [] : parse(new TextDecoder('utf-8', { fatal: true }).decode(text));
  }
  function publish(file, entries, replace, lease) {
    validate(entries);
    if (remote || nativeDesktop) {
      const chunks = []; let remoteBytes = 0;
      for (const entry of entries) {
        const bytes = Buffer.from(`${JSON.stringify(entry)}\n`);
        remoteBytes += bytes.length;
        if (remoteBytes > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');
        chunks.push(bytes);
      }
      if (remote) remote.publish(file, Buffer.concat(chunks, remoteBytes), replace);
      else commitSession(replace ? 'replace' : 'create', file, Buffer.concat(chunks, remoteBytes), maxBytes, lease);
      return;
    }
    const held = lease ?? folder(file);
    const original = replace ? version(held.target) : undefined;
    const temporary = `/proc/self/fd/${held.fd}/.sepia-session-${randomUUID()}.tmp`;
    let fd;
    let made = false;
    try {
      if (replace) {
        const old = io.openSync(held.target, c.O_RDONLY | c.O_NOFOLLOW | c.O_NONBLOCK);
        try { regular(old); } finally { io.closeSync(old); }
      }
      fd = io.openSync(temporary, c.O_WRONLY | c.O_CREAT | c.O_EXCL | c.O_NOFOLLOW, 0o600);
      made = true;
      let size = 0;
      for (const entry of entries) {
        const line = `${JSON.stringify(entry)}\n`;
        size += Buffer.byteLength(line);
        if (size > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');
        io.writeFileSync(fd, line);
      }
      io.fsyncSync(fd);
      io.closeSync(fd); fd = undefined;
      if (replace && version(held.target) !== original) throw new Error('SEPIA_SESSION_WRITER_STALE');
      if (replace) io.renameSync(temporary, held.target);
      else io.linkSync(temporary, held.target); // Atomic publication without replacing an existing session.
      if (!replace) io.unlinkSync(temporary);
      made = false;
      io.fsyncSync(held.fd);
    } finally {
      if (fd !== undefined) io.closeSync(fd);
      if (made) { try { io.unlinkSync(temporary); } catch { /* Preserve the original storage error. */ } }
      if (!lease) io.closeSync(held.fd);
    }
  }
  function append(file, entry, lease) {
    if (remote || nativeDesktop) {
      const bytes = Buffer.from(`${JSON.stringify(entry)}\n`);
      if (bytes.length > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');
      if (remote) remote.append(file, bytes);
      else commitSession('append', file, bytes, maxBytes, lease);
      return;
    }
    const held = lease ?? folder(file);
    let fd;
    try {
      fd = io.openSync(held.target, c.O_RDWR | c.O_APPEND | c.O_NOFOLLOW | c.O_NONBLOCK);
      const stat = regular(fd);
      const tail = Buffer.alloc(1);
      if (stat.size && io.readSync(fd, tail, 0, 1, stat.size - 1) !== 1) throw new Error('SEPIA_SESSION_CHANGED_DURING_READ');
      const prefix = stat.size && tail[0] !== 10 ? '\n' : '';
      const line = `${prefix}${JSON.stringify(entry)}\n`;
      if (stat.size + Buffer.byteLength(line) > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');
      io.writeFileSync(fd, line);
      io.fsyncSync(fd);
      const linked = io.lstatSync(held.target, { throwIfNoEntry: false });
      if (!linked || linked.ino !== stat.ino || linked.dev !== stat.dev) throw new Error('SEPIA_SESSION_WRITER_STALE');
    } finally { if (fd !== undefined) io.closeSync(fd); if (!lease) io.closeSync(held.fd); }
  }
  function recover(source, destination) {
    // Explicit recovery can read an owned multiply-linked file left by interrupted publication;
    // it never unlinks aliases or changes the source. Normal loading still refuses such files.
    const text = content(source, true);
    if (text === undefined) throw new Error('SEPIA_SESSION_NOT_FOUND');
    const entries = []; const ids = new Set();
    let stoppedLine = null;
    for (let start = 0, line = 1; start < text.length; line++) {
      const end = text.indexOf(10, start);
      const bytes = text.subarray(start, end === -1 ? text.length : end);
      start = end === -1 ? text.length : end + 1;
      try {
        const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: line !== 1 }).decode(bytes);
        if (!decoded.trim()) continue;
        const entry = JSON.parse(decoded);
        if (entries.length === 0) validate([entry]);
        else accept(entry, entries[0], ids);
        entries.push(entry);
      } catch (error) {
        if (entries.length === 0) throw error;
        stoppedLine = line; break;
      }
    }
    if (!entries.length) throw new Error('SEPIA_SESSION_CORRUPT_HEADER');
    entries[0] = { ...entries[0], id: randomUUID(), parentSession: source };
    publish(destination, entries, false);
    return { entries: entries.length - 1, stoppedLine };
  }
  // Bind each loaded entry array to its file generation. All pinned local Pi
  // writers, including ordinary messages and rewrites, must acquire the same
  // short lease before checking it. Never steal a lease from a suspended writer.
  const versions = new WeakMap();
  function version(file) {
    if (nativeDesktop) return sessionVersion(file);
    const s = io.lstatSync(file, { bigint: true, throwIfNoEntry: false });
    return s && [s.dev, s.ino, s.ctimeNs, s.mtimeNs, s.size].join('/');
  }
  function loadSession(file) {
    if (remote) return load(file);
    if (nativeDesktop) {
      const read = loadSessionFile(file, maxBytes);
      const entries = read ? parse(new TextDecoder('utf-8', { fatal: true }).decode(read.bytes)) : [];
      versions.set(entries, read?.version);
      return entries;
    }
    const before = version(file);
    const entries = load(file);
    if (version(file) !== before) throw new Error('SEPIA_SESSION_CHANGED_DURING_READ');
    versions.set(entries, before);
    return entries;
  }
  function writeSession(owner, work) {
    if (remote) return work();
    const file = owner.sessionFile;
    if (nativeDesktop) {
      // The helper performs the compare and the write in one critical
      // section. Never stat afterwards and accept another writer's stamp.
      const initial = !versions.has(owner.fileEntries) && !owner.flushed;
      const lease = { expected: initial ? 'initial' : versions.get(owner.fileEntries) ?? '' };
      work(lease);
      if (lease.committed) versions.set(owner.fileEntries, lease.committed);
      return;
    }
    const held = folder(file);
    // flock(2) belongs to this open directory description. The short-lived
    // helper inherits only fd 3. Closing our fd (including on SIGKILL) releases
    // the kernel lock even after a rename. Bound contention with other files.
    try {
      const lease = spawnSync('/usr/bin/flock', ['-x', '-w', '1', '3'], {
        env: {}, stdio: ['ignore', 'ignore', 'ignore', held.fd], timeout: 2000, killSignal: 'SIGKILL',
      });
      if (lease.status !== 0) throw new Error('SEPIA_SESSION_WRITER_BUSY');
      const generation = version(held.target);
      // An explicitly opened empty file receives a new array from Pi.
      const initializing = !versions.has(owner.fileEntries) && !owner.flushed
        && generation !== undefined && io.lstatSync(held.target).size === 0;
      if (!initializing && generation !== versions.get(owner.fileEntries)) throw new Error('SEPIA_SESSION_WRITER_STALE');
      work(held);
      const after = version(held.target);
      if (version(file) !== after) throw new Error('SEPIA_SESSION_WRITER_STALE');
      versions.set(owner.fileEntries, after);
    } finally { io.closeSync(held.fd); }
  }
  function current(entries, file) {
    if (remote) return true; // Remote writes are serialized by the supervisor.
    const expected = versions.get(entries);
    return expected !== undefined && expected === version(file);
  }
  return { load, publish, append, recover, loadSession, writeSession, current };
}

const mode = process.env.SEPIA_SESSION_STORAGE;
if (nativeDesktop && mode === 'broker') throw new Error('SEPIA_SESSION_BROKER_UNAVAILABLE');
if (mode !== undefined && mode !== 'broker') throw new Error('SEPIA_SESSION_STORAGE_SELECTION');
const storage = sessionStorage(fs, MAX_SESSION_BYTES, mode === 'broker' ? remoteSessionStorage() : undefined);
const poisoned = new WeakSet();
// Keep a non-serialized capability on the actual header object. Loading
// Sepia's extensions into an unpatched system Pi must not enable writes.
const writer = Symbol.for('sepia.sessionWriter.v1');
function mark(entries, file) {
  const header = entries[0];
  if (!header || Object.hasOwn(header, writer)) return;
  Object.defineProperty(header, writer, { value: mode ?? 'local' });
  // Reuse the same generation the writer proved on load or last commit.
  // Never serialize this capability or let a caller select a file to stat.
  Object.defineProperty(header, Symbol.for('sepia.sessionCurrent.v1'), {
    value: target => target === file && storage.current(entries, file),
  });
}
export function load(file) {
  const entries = storage.loadSession(file);
  mark(entries, file);
  return entries;
}
export const publish = storage.publish;
export const recover = storage.recover;
export function rewrite(owner, replace = true) {
  if (!owner.persist || !owner.sessionFile) return;
  guarded(owner, lease => storage.publish(owner.sessionFile, owner.fileEntries, replace, lease));
}
export function persist(owner, entry) {
  if (!owner.persist || !owner.sessionFile) return;
  guarded(owner, lease => {
    if (owner.flushed) storage.append(owner.sessionFile, entry, lease);
    else {
      if (!owner._hasConversation()) return;
      storage.publish(owner.sessionFile, owner.fileEntries, false, lease);
      owner.flushed = true;
    }
  });
}
function guarded(owner, work) {
  if (poisoned.has(owner)) throw new Error('SEPIA_SESSION_WRITER_POISONED');
  try {
    storage.writeSession(owner, work);
    mark(owner.fileEntries, owner.sessionFile);
  }
  catch (error) { poisoned.add(owner); throw error; }
}
