import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { it } from 'node:test';
import { createSandbox, Session } from './harness.ts';

it('session durability RPC stops before a tool after its assistant record cannot be saved', async () => {
  for (const inject of [false, true]) {
    const toolPath = 'r0-outcome.txt';
    const box = createSandbox({ permissions: { allow: [`edit(${toolPath})`] }, script: { lead: [
      { tool: 'write', args: { path: toolPath, content: 'synthetic marker' } }, { text: 'completed' },
    ] } });
    const base = dirname(box.agentDir);
    const marker = join(base, 'injection-observed');
    const faultExtension = join(base, 'fault.mjs');
    if (inject) {
      fs.writeFileSync(faultExtension, `
        import fs from 'node:fs';
        import { syncBuiltinESMExports } from 'node:module';
        const original = fs.writeFileSync;
        fs.writeFileSync = function(target, data, ...rest) {
          if (typeof target === 'number' && typeof data === 'string') {
            const path = fs.readlinkSync('/proc/self/fd/' + target);
            if (path.startsWith(${JSON.stringify(box.agentDir + '/')}) && path.endsWith('.jsonl') &&
                data.includes('"role":"assistant"') && data.includes(${JSON.stringify(toolPath)})) {
              original(${JSON.stringify(marker)}, 'observed');
              throw Object.assign(new Error('SEPIA_SYNTHETIC_RPC_APPEND_FAILURE'), {code:'ENOSPC'});
            }
          }
          return original(target, data, ...rest);
        };
        syncBuiltinESMExports();
        export default function faultExtension() {}
      `);
      // The standalone launcher intentionally removes NODE_OPTIONS. Load the
      // synthetic fault as an explicit fixture extension before any prompt.
      const settingsFile = join(box.agentDir, 'settings.json');
      const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
      settings.extensions.push(faultExtension);
      fs.writeFileSync(settingsFile, JSON.stringify(settings));
    }
    const session = new Session(box, () => undefined, [], { saved: true });
    try {
      await session.prompt('Create the fixture file.');
      assert.equal(fs.existsSync(marker), inject, 'the fault must be reached only in the injected run');
      assert.equal(fs.existsSync(join(box.project, toolPath)), !inject, 'an unsaved assistant tool call must not execute');
      if (inject) assert.equal(session.transcript.toolResults.length, 0);
      else assert.ok(session.transcript.assistantTexts.includes('completed'));
    } finally { await session.close(); }
  }
});
