/** Synchronous adapter for pinned Pi writes and bounded desktop reads.
 * Only the adjacent, installed executable is used, never a project or PATH.
 * File contents travel over anonymous pipes. Diagnostics carry codes only.
 */
import { execFile, spawn, spawnSync } from 'node:child_process';
import { dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const nativeDesktop = process.platform === 'win32' || process.platform === 'darwin';
const program = fileURLToPath(new URL(process.platform === 'win32' ? './desktop-store.exe' : './desktop-store', import.meta.url));
const options = { cwd: dirname(program), windowsHide: true, shell: false,
  env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {} };
const max = 256 << 20;
const error = (kind = 'IO') => Object.assign(new Error('SEPIA_SESSION_' + kind),
  { code: kind === 'NOT_FOUND' ? 'ENOENT' : kind === 'EXISTS' ? 'EEXIST' : kind });

function args(op, file, { root = process.env.PI_CODING_AGENT_DIR, mode = 'full', expected = 'any', limit = 0, input } = {}) {
  if (op === 'public' || op === 'local') root = '-';
  else if (!root || !isAbsolute(root)) throw error('UNSAFE_DIRECTORY');
  if (!isAbsolute(file)) throw error('UNSAFE_FILE');
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > max || (input && input.length > limit)) throw error('TOO_LARGE');
  return [op, root, file, mode, expected, String(limit), String(input?.length ?? 0)];
}

function request(op, file, config = {}) {
  const reading = op === 'public' || op === 'read';
  const result = spawnSync(program, args(op, file, config), {
    ...options, input: config.input, maxBuffer: (reading ? config.limit : 0) + 1024,
    timeout: 30_000, killSignal: 'SIGKILL',
  });
  if (result.error || result.signal) throw error();
  if (result.status !== 0 || result.stderr.length) {
    const code = result.stderr.toString('utf8');
    throw error(/^(?:NOT_FOUND|EXISTS|TOO_LARGE|WRITER_BUSY|WRITER_STALE|UNSAFE_FILE|UNSAFE_DIRECTORY|INVALID)$/.test(code) ? code : 'IO');
  }
  return result.stdout;
}

export function ensurePrivateFolder(path, root) { request('mkdir', path, { root }); }
export function checkLocalFolder(path) { request('local', path); }
// Probing projects from a GUI request must not block other requests.
export function checkLocalFolderAsync(path, timeout) {
  return new Promise((resolve, reject) => {
    execFile(program, args('local', path), { ...options, timeout, killSignal: 'SIGKILL', maxBuffer: 256 },
      (failure, output, status) => {
        if (failure || output || status) reject(error(status === 'NOT_FOUND' ? 'NOT_FOUND' : 'UNSAFE_DIRECTORY'));
        else resolve();
      });
  });
}
export function checkPrivateFile(path, root) { request('check', path, { root }); }

function snapshot(file, { limit, cut, tail, publicFile, root, versionOnly }) {
  let data;
  try {
    data = request(versionOnly ? 'version' : publicFile ? 'public' : 'read', file,
      { limit, mode: tail ? 'tail' : cut ? 'cut' : 'full', root });
  } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; }
  const end = data.indexOf(10);
  if (end < 0 || end > 256) throw error();
  const header = /^([a-f0-9.-]+) (\d+) (\d+)$/.exec(data.toString('utf8', 0, end));
  const bytes = data.subarray(end + 1);
  if (!header || !Number.isSafeInteger(Number(header[2])) || Number(header[3]) !== bytes.length || bytes.length > limit) throw error();
  return { bytes, from: Number(header[2]), version: header[1] };
}

export function safeRead(file, config) {
  try {
    const read = snapshot(file, config);
    if (!read) return { missing: true };
    return config.tail ? { bytes: read.bytes, from: read.from } : { bytes: read.bytes };
  } catch (e) {
    const problem = e.code === 'TOO_LARGE' ? 'too large' : e.code === 'UNSAFE_FILE' ? 'not a regular file' : 'unreadable';
    return { problem, detail: problem };
  }
}

export function readPrivateFile(file, limit, root) {
  return snapshot(file, { limit, root })?.bytes;
}

export function writePrivateFile(file, bytes, replace, root) {
  request(replace ? 'put' : 'create', file, { input: Buffer.from(bytes), limit: max, root });
}

export function loadSessionFile(file, limit) { return snapshot(file, { limit }); }
export function sessionVersion(file) { return snapshot(file, { limit: 0, versionOnly: true })?.version; }

export function commitSession(op, file, input, limit, lease) {
  const result = request(op, file, { input, limit, expected: lease?.expected ?? 'any' }).toString('utf8');
  if (!/^[a-f0-9.-]+\n$/.test(result)) throw error();
  if (lease) lease.committed = result.trim();
}

// Release is synchronous from the caller's point of view. A rapid reopen
// waits for this process's previous helper to have actually exited.
const releasing = new Map();
export async function holdPrivateFile(path, root) {
  await releasing.get(path);
  return new Promise((resolve, reject) => {
    const child = spawn(program, args('hold', path, { root }), { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
    let held = false, released = false, response = '', status = '';
    const timeout = setTimeout(() => { child.kill('SIGKILL'); reject(error()); }, 10_000);
    const closed = new Promise(done => child.once('close', done));
    function lost() {
      if (held && !released) {
        // The server can no longer guarantee exclusive access. Continuing
        // or transparently reacquiring could create two owners.
        process.exit(74);
      }
    }
    child.on('error', () => { clearTimeout(timeout); lost(); reject(error()); });
    child.on('exit', lost);
    child.stdin.on('error', lost);
    child.stdout.on('error', lost);
    child.stderr.on('error', lost);
    child.stderr.on('data', chunk => { if (status.length < 64) status += chunk.toString('utf8'); });
    child.stdout.on('data', chunk => {
      response += chunk.toString('utf8');
      if (!'held\n'.startsWith(response)) { child.kill('SIGKILL'); return; }
      if (response !== 'held\n' || held) return;
      clearTimeout(timeout);
      held = true;
      resolve({ async release() {
        if (released) { await closed; return; }
        released = true;
        releasing.set(path, closed);
        closed.then(() => { if (releasing.get(path) === closed) releasing.delete(path); });
        child.stdin.end();
        await closed;
      } });
    });
    closed.then(code => {
      clearTimeout(timeout);
      lost();
      if (!held && code === 1 && status === 'WRITER_BUSY') resolve(undefined);
      else if (!held) reject(error());
    });
  });
}
