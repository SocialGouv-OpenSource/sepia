/** Durable storage used by the pinned pi session writer, not a second transcript writer. */
import fs from 'node:fs';
import { remoteSessionStorage } from './remote-session-storage.mjs';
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
  function publish(file, entries, replace) {
    validate(entries);
    if (remote) {
      const chunks = []; let remoteBytes = 0;
      for (const entry of entries) {
        const bytes = Buffer.from(`${JSON.stringify(entry)}\n`);
        remoteBytes += bytes.length;
        if (remoteBytes > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');
        chunks.push(bytes);
      }
      remote.publish(file, Buffer.concat(chunks, remoteBytes), replace);
      return;
    }
    const held = folder(file);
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
      if (replace) io.renameSync(temporary, held.target);
      else io.linkSync(temporary, held.target); // Atomic publication without replacing an existing session.
      if (!replace) io.unlinkSync(temporary);
      made = false;
      io.fsyncSync(held.fd);
    } finally {
      if (fd !== undefined) io.closeSync(fd);
      if (made) { try { io.unlinkSync(temporary); } catch { /* Preserve the original storage error. */ } }
      io.closeSync(held.fd);
    }
  }
  function append(file, entry) {
    if (remote) {
      const bytes = Buffer.from(`${JSON.stringify(entry)}\n`);
      if (bytes.length > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');
      remote.append(file, bytes);
      return;
    }
    const held = folder(file);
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
    } finally { if (fd !== undefined) io.closeSync(fd); io.closeSync(held.fd); }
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
  return { load, publish, append, recover };
}

const mode = process.env.SEPIA_SESSION_STORAGE;
if (mode !== undefined && mode !== 'broker') throw new Error('SEPIA_SESSION_STORAGE_SELECTION');
const storage = sessionStorage(fs, MAX_SESSION_BYTES, mode === 'broker' ? remoteSessionStorage() : undefined);
const poisoned = new WeakSet();
export const load = storage.load;
export const publish = storage.publish;
export const recover = storage.recover;
export function rewrite(owner, replace = true) {
  if (!owner.persist || !owner.sessionFile) return;
  guarded(owner, () => storage.publish(owner.sessionFile, owner.fileEntries, replace));
}
export function persist(owner, entry) {
  if (!owner.persist || !owner.sessionFile) return;
  guarded(owner, () => {
    if (owner.flushed) storage.append(owner.sessionFile, entry);
    else {
      if (!owner._hasConversation()) return;
      storage.publish(owner.sessionFile, owner.fileEntries, false);
      owner.flushed = true;
    }
  });
}
function guarded(owner, work) {
  if (poisoned.has(owner)) throw new Error('SEPIA_SESSION_WRITER_POISONED');
  try { return work(); }
  catch (error) { poisoned.add(owner); throw error; }
}
