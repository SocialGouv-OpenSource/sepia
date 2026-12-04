// Transaction, ownership, schema and recovery guards of the internal journal.
export const mutations = [
  {
    "name": "R1 journal widens record bytes",
    "file": "supervisor/command-journal.ts",
    "find": "const RECORD_BYTES = 256 << 10;",
    "replace": "const RECORD_BYTES = 512 << 10;",
    "expect": "journal canonicalizes bounded command JSON without changing values",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal widens nesting depth",
    "file": "supervisor/command-journal.ts",
    "find": "const MAX_DEPTH = 64;",
    "replace": "const MAX_DEPTH = 128;",
    "expect": "journal bounds structural depth nodes and expanded canonical output",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal drops node bound",
    "file": "supervisor/command-journal.ts",
    "find": "++nodes > 16384",
    "replace": "++nodes > 100000",
    "expect": "journal bounds structural depth nodes and expanded canonical output",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts nonobject commands",
    "file": "supervisor/command-journal.ts",
    "find": "if (objectOnly &&",
    "replace": "if (false && objectOnly &&",
    "expect": "journal canonicalizes bounded command JSON without changing values",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal rounds numeric identity",
    "file": "supervisor/command-journal.ts",
    "find": "decimalKey(context.source) !== decimalKey(JSON.stringify(parsed))",
    "replace": "false",
    "expect": "journal refuses numeric precision loss before deriving command identity",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts duplicate members",
    "file": "supervisor/command-journal.ts",
    "find": "if (current.keys.has(key))",
    "replace": "if (false && current.keys.has(key))",
    "expect": "journal refuses duplicate JSON members and precision-losing decimals",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal ignores UTF8 storage contract",
    "file": "supervisor/command-journal.ts",
    "find": "if (pragma(\"main.encoding\") !== \"UTF-8\")",
    "replace": "if (false && pragma(\"main.encoding\") !== \"UTF-8\")",
    "expect": "journal refuses UTF16 storage before acknowledging a command",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal hides misleading sqlite objects",
    "file": "supervisor/command-journal.ts",
    "find": "WHERE sql IS NOT NULL ORDER BY name LIMIT 4",
    "replace": "WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 4",
    "expect": "journal rejects SQL objects with a misleading sqlite prefix before permits",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal ignores exact schema SQL",
    "file": "supervisor/command-journal.ts",
    "find": "row.sql !== expected[i][1]",
    "replace": "false",
    "expect": "journal refuses known unsupported runtime and format metadata",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal ignores future schema version",
    "file": "supervisor/command-journal.ts",
    "find": "version !== VERSION",
    "replace": "false",
    "expect": "journal refuses known unsupported runtime and format metadata",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal ignores application identity",
    "file": "supervisor/command-journal.ts",
    "find": "application !== APPLICATION_ID",
    "replace": "false",
    "expect": "journal refuses known unsupported runtime and format metadata",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts TEMP objects",
    "file": "supervisor/command-journal.ts",
    "find": "database.prepare(\"SELECT name FROM temp.sqlite_schema WHERE sql IS NOT NULL LIMIT 1\").all().length !== 0",
    "replace": "false",
    "expect": "journal refuses TEMP shadowing, extra triggers and active transactions",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts attached databases",
    "file": "supervisor/command-journal.ts",
    "find": "database.prepare(\"PRAGMA database_list\").all().some(row => row.name !== \"main\" && row.name !== \"temp\")",
    "replace": "false",
    "expect": "journal refuses attached storage outside its single main database",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts known unpatched WAL",
    "file": "supervisor/command-journal.ts",
    "find": "Number(match[3]) < 3",
    "replace": "false",
    "expect": "journal refuses known unsupported runtime and format metadata",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts unbounded configuration",
    "file": "supervisor/command-journal.ts",
    "find": "n <= max",
    "replace": "true",
    "expect": "journal refuses invalid identities and oversized configuration before writes",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts empty limits",
    "file": "supervisor/command-journal.ts",
    "find": "n > 0",
    "replace": "true",
    "expect": "journal refuses invalid budgets and identifiers without creating work",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts oversized identities",
    "file": "supervisor/command-journal.ts",
    "find": "{1,128}",
    "replace": "{1,1024}",
    "expect": "journal refuses invalid identities and oversized configuration before writes",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal changes reopen quota",
    "file": "supervisor/command-journal.ts",
    "find": "meta?.max_commands !== maxCommands || meta.max_bytes !== maxBytes || meta.max_sessions !== maxSessions",
    "replace": "false",
    "expect": "journal refuses corrupted accounting and changed reopen limits",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal ignores stored byte accounting",
    "file": "supervisor/command-journal.ts",
    "find": "number(meta,\"bytes\") !== number(used,\"bytes\")",
    "replace": "false",
    "expect": "journal refuses corrupted accounting and changed reopen limits",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal does not reserve final response",
    "file": "supervisor/command-journal.ts",
    "find": "const cost = RECORD_OVERHEAD + Buffer.byteLength(payload) + RECORD_BYTES;",
    "replace": "const cost = RECORD_OVERHEAD + Buffer.byteLength(payload);",
    "expect": "journal reserves completion capacity and fences even at its logical limit",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts payload mismatch",
    "file": "supervisor/command-journal.ts",
    "find": "existing.hash !== hash || existing.payload !== payload",
    "replace": "false",
    "expect": "journal keeps identity and completed responses beyond 64 sends and restart",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts stale owners",
    "file": "supervisor/command-journal.ts",
    "find": "if (row?.generation !== lease.generation)",
    "replace": "if (false && row?.generation !== lease.generation)",
    "expect": "journal fences stale handles and recovers only undispatched work",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts forged owner objects",
    "file": "supervisor/command-journal.ts",
    "find": "const lease = owners.get(owner);",
    "replace": "const lease = owner;",
    "expect": "journal fences stale handles and recovers only undispatched work",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal dispatches terminal commands",
    "file": "supervisor/command-journal.ts",
    "find": "if (command.state !== \"accepted_durable\") return { fresh: false, command };",
    "replace": "if (false && command.state !== \"accepted_durable\") return { fresh: false, command };",
    "expect": "journal cancels only accepted work and refuses conflicting completions",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal dispatches mismatched generation",
    "file": "supervisor/command-journal.ts",
    "find": "if (command.generation !== lease.generation) return fail(\"STALE_OWNER\");\n    database.prepare",
    "replace": "if (false && command.generation !== lease.generation) return fail(\"STALE_OWNER\");\n    database.prepare",
    "expect": "journal refuses command generation inconsistent with its owner",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal ignores durable intent postcondition",
    "file": "supervisor/command-journal.ts",
    "find": "intent.state !== \"dispatch_intent\" || intent.generation !== lease.generation || intent.payload !== command.payload || intent.hash !== command.hash",
    "replace": "false",
    "expect": "journal checks durable state before issuing a permit or completion",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal replays interrupted intents",
    "file": "supervisor/command-journal.ts",
    "find": "SET state='interrupted_unknown',cost=cost-?",
    "replace": "SET state='accepted_durable',cost=cost-?",
    "expect": "journal fences stale handles and recovers only undispatched work",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal loses accepted work on recovery",
    "file": "supervisor/command-journal.ts",
    "find": "UPDATE main.commands SET generation=? WHERE session_id=? AND state='accepted_durable'",
    "replace": "UPDATE main.commands SET generation=? WHERE session_id=? AND state='accepted_durable' AND 0",
    "expect": "journal fences stale handles and recovers only undispatched work",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal reuses old takeover generation",
    "file": "supervisor/command-journal.ts",
    "find": "if (old?.generation !== expectedGeneration)",
    "replace": "if (false && old?.generation !== expectedGeneration)",
    "expect": "journal fences stale handles and recovers only undispatched work",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal returns after uncertain commit",
    "file": "supervisor/command-journal.ts",
    "find": "try { if (database.isTransaction) database.exec(\"ROLLBACK\"); } catch { /* poisoned below */ }\n   return poison();",
    "replace": "try { if (database.isTransaction) database.exec(\"ROLLBACK\"); } catch { /* poisoned below */ }\n   return value;",
    "expect": "journal treats dispatch post-commit failure as uncertain without losing committed state",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal continues after storage failure",
    "file": "supervisor/command-journal.ts",
    "find": "unusable = true; return fail(\"STORAGE\");",
    "replace": "unusable = false; return fail(\"STORAGE\");",
    "expect": "journal returns no acknowledgement on denied commit and poisons later dispatch",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts disabled synchronous writes",
    "file": "supervisor/command-journal.ts",
    "find": "pragma(\"main.synchronous\") !== 2",
    "replace": "false",
    "expect": "journal refuses changed durability settings before dispatch",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts non-WAL mode",
    "file": "supervisor/command-journal.ts",
    "find": "pragma(\"main.journal_mode\") !== \"wal\"",
    "replace": "false",
    "expect": "journal rechecks every mandatory storage setting before dispatch",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts disabled foreign keys",
    "file": "supervisor/command-journal.ts",
    "find": "pragma(\"foreign_keys\") !== 1",
    "replace": "false",
    "expect": "journal rechecks every mandatory storage setting before dispatch",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts trusted schema",
    "file": "supervisor/command-journal.ts",
    "find": "pragma(\"trusted_schema\") !== 0",
    "replace": "false",
    "expect": "journal rechecks every mandatory storage setting before dispatch",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts unbounded lock wait",
    "file": "supervisor/command-journal.ts",
    "find": "pragma(\"busy_timeout\") !== busyMs",
    "replace": "false",
    "expect": "journal rechecks every mandatory storage setting before dispatch",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal acknowledges rewritten result",
    "file": "supervisor/command-journal.ts",
    "find": "saved.state !== state || saved.result !== result || saved.payload !== command.payload || saved.hash !== command.hash || saved.generation !== command.generation",
    "replace": "false",
    "expect": "journal rejects a rewritten terminal result instead of acknowledging it",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal accepts conflicting completion",
    "file": "supervisor/command-journal.ts",
    "find": "if (command.result !== result)",
    "replace": "if (false && command.result !== result)",
    "expect": "journal cancels only accepted work and refuses conflicting completions",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal cancels dispatched work",
    "file": "supervisor/command-journal.ts",
    "find": "if (command.state !== \"accepted_durable\") return fail(\"STATE\");",
    "replace": "if (false && command.state !== \"accepted_durable\") return fail(\"STATE\");",
    "expect": "journal cancels only accepted work and refuses conflicting completions",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal exceeds session quota",
    "file": "supervisor/command-journal.ts",
    "find": "number(metadata(),\"sessions\") >= maxSessions",
    "replace": "false",
    "expect": "journal preserves refusal tombstones when logical quotas are full",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal exceeds command quota",
    "file": "supervisor/command-journal.ts",
    "find": "number(meta,\"commands\") >= maxCommands",
    "replace": "false",
    "expect": "journal preserves refusal tombstones when logical quotas are full",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal exceeds reserved byte quota",
    "file": "supervisor/command-journal.ts",
    "find": "number(meta,\"bytes\") + cost > maxBytes",
    "replace": "false",
    "expect": "journal reserves completion capacity and fences even at its logical limit",
    "tests": [
      "test/command-journal.test.ts"
    ]
  },
  {
    "name": "R1 journal evicts identity after 64 sends",
    "file": "supervisor/command-journal.ts",
    "find": "database.prepare(\"UPDATE main.journal_meta SET commands=commands+1,bytes=bytes+? WHERE id=1\").run(cost);",
    "replace": "database.prepare(\"UPDATE main.journal_meta SET commands=commands+1,bytes=bytes+? WHERE id=1\").run(cost);\n    database.exec(\"DELETE FROM main.commands WHERE command_id=(SELECT min(command_id) FROM main.commands) AND (SELECT count(*) FROM main.commands)>64\");",
    "expect": "journal keeps identity and completed responses beyond 64 sends and restart",
    "tests": [
      "test/command-journal.test.ts"
    ]
  }
];
