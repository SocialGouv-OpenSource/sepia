/** Synchronous transport for the isolated writer; no credentials or host paths. */
import { spawnSync } from 'node:child_process';

export function remoteSessionStorage(run = spawnSync) {
  function write(operation, file, body) {
    if (typeof file !== 'string' || !/^\/session\/[A-Za-z0-9][A-Za-z0-9_.-]*\.jsonl$/.test(file) ||
        file.includes('..') || file.length > 169 || !Buffer.isBuffer(body) || body.length > 256 * 1024 * 1024) {
      throw new Error('SEPIA_SESSION_STORAGE_SCOPE');
    }
    const result = run('/opt/sepia/libexec/transcript-client', [operation, file.slice('/session/'.length)], {
      input: body, env: {}, encoding: 'utf8', timeout: 35_000, maxBuffer: 1024,
    });
    if (result.error || result.signal || result.status !== 0 || result.stdout || result.stderr) {
      throw new Error('SEPIA_SESSION_STORAGE_REFUSED');
    }
  }
  return {
    publish(file, body, replace) { write(replace ? 'replace' : 'create', file, body); },
    append(file, body) { write('append', file, body); },
  };
}
