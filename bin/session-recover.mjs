/** Explicit prefix recovery: a new private transcript; never an in-place repair. */
import { resolve } from 'node:path';
import { recover } from './session-storage.mjs';
import { tr } from '../extensions/shared/words.ts';

const args = process.argv.slice(2);
if (args.length !== 2) {
  process.stderr.write(`${tr("session.recoveryUsage")}\n`);
  process.exitCode = 2;
} else {
  try {
    const result = recover(resolve(args[0]), resolve(args[1]));
    process.stdout.write(`${tr("session.recoverySaved", { count: result.entries, line: result.stoppedLine ?? '-' })}\n`);
  } catch (error) {
    process.stderr.write(`${tr("session.recoveryFailed", { detail: error.code ?? error.message })}\n`);
    process.exitCode = 1;
  }
}
