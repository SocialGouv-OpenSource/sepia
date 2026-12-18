/** Apply the reviewed pi 1.5.2 storage delta in memory; installed packages stay unchanged. */
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRegularBytes, withNoLeaseWait } from '../extensions/shared/regular-file.ts';
import patches from './session-patches.json' with { type: 'json' };

export function transformSessionModule(source, patch) {
  if (createHash('sha256').update(source).digest('hex') !== patch.sha256) throw new Error('SEPIA_SESSION_PATCH_VERSION_MISMATCH');
  for (const change of patch.changes) {
    if (source.split(change.before).length !== 2) throw new Error('SEPIA_SESSION_PATCH_ANCHOR_MISMATCH');
    source = source.replace(change.before, change.after);
  }
  return `import * as __sepiaSessionStorage from ${JSON.stringify(new URL('./session-storage.mjs', import.meta.url).href)};\nimport * as __sepiaModelDeadline from ${JSON.stringify(new URL('../extensions/shared/model-deadline.ts', import.meta.url).href)};\nimport * as __sepiaRecall from ${JSON.stringify(new URL('../extensions/shared/recall-options.ts', import.meta.url).href)};\n${source}`;
}

export function installSessionStorage(packageRoot, entry) {
  if (entry !== undefined && !Object.keys(patches.entries).some(file => join(packageRoot, file) === entry)) throw new Error('SEPIA_SESSION_PATCH_ENTRY_MISMATCH');
  // Library consumers load only the pinned session-manager below. A launcher must
  // additionally name its entry, so every executable bootstrap is checked first.
  for (const [file, hash] of Object.entries(entry === undefined ? {} : patches.entries)) {
    const read = withNoLeaseWait(() => readRegularBytes(join(packageRoot, file), 64 * 1024, { follow: false }));
    if (!('bytes' in read) || createHash('sha256').update(read.bytes).digest('hex') !== hash) throw new Error('SEPIA_SESSION_PATCH_ENTRY_MISMATCH');
  }
  const targets = new Map(patches.modules.map(patch => [join(packageRoot, patch.file), patch]));
  return registerHooks({
    load(url, context, next) {
      const patch = url.startsWith('file:') ? targets.get(fileURLToPath(url)) : undefined;
      const loaded = next(url, context);
      if (!patch) return loaded;
      if (loaded.format !== 'module') throw new Error('SEPIA_SESSION_PATCH_FORMAT_MISMATCH');
      const source = typeof loaded.source === 'string' ? loaded.source : Buffer.from(loaded.source).toString('utf8');
      return { ...loaded, source: transformSessionModule(source, patch) };
    },
  });
}
