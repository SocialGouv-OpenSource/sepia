// A separate writer owns the real SQLite lock until the test explicitly releases it.
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], {timeout: 100});
let committed = false;
const end = () => { if (!committed) { try { db.exec('ROLLBACK'); } catch {} } db.close(); };
const timer = setTimeout(() => { end(); process.exit(2); }, 5000);
process.once('SIGTERM', () => { clearTimeout(timer); end(); process.exit(3); });
try {
 db.exec('BEGIN IMMEDIATE');
 const row = db.prepare('SELECT native,payload FROM attempts LIMIT 1').get();
 const record = JSON.parse(row.payload); record.phase = 'uncertain'; record.revision++;
 db.prepare('UPDATE attempts SET payload=? WHERE native=?').run(JSON.stringify(record), row.native);
 process.stdout.write('held\n');
 let input = '';
 for await (const bytes of process.stdin) { input += bytes.toString(); if (input.length > 32) throw new Error('test input'); }
 if (input !== 'commit\n') throw new Error('test input');
 db.exec('COMMIT'); committed = true;
} finally { clearTimeout(timer); end(); }
