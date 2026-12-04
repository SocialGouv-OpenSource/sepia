// Concrete storage and launch defects; each names its observed regression.
export const mutations = [
  {
    "name": "R0 allows linked transcripts",
    "file": "bin/session-storage.mjs",
    "find": "(!allowLinks && stat.nlink !== 1)",
    "replace": "false",
    "expect": "session durability publishes private files without clobbering and rejects linked paths",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 allows foreign file ownership",
    "file": "bin/session-storage.mjs",
    "find": "|| stat.uid !== process.getuid())",
    "replace": " )",
    "expect": "session durability refuses unowned files and externally writable publication directories",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 allows shared publication directory",
    "file": "bin/session-storage.mjs",
    "find": "|| ((stat.mode & 0o022) !== 0 && !privateAncestor(fd))",
    "replace": "",
    "expect": "session durability refuses unowned files and externally writable publication directories",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 drops read size bound",
    "file": "bin/session-storage.mjs",
    "find": "if (stat.size > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');",
    "replace": "",
    "expect": "session durability refuses oversized evidence and never follows a linked destination directory",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 drops publication size bound",
    "file": "bin/session-storage.mjs",
    "find": "if (size > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');",
    "replace": "",
    "expect": "session durability applies its byte budget before publishing or appending",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 drops append size bound",
    "file": "bin/session-storage.mjs",
    "find": "if (stat.size + Buffer.byteLength(line) > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');",
    "replace": "",
    "expect": "session durability applies its byte budget before publishing or appending",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 drops directory durability",
    "file": "bin/session-storage.mjs",
    "find": "io.fsyncSync(held.fd);",
    "replace": "",
    "expect": "session durability reports directory sync failure even after a complete publication",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 replaces an existing new session",
    "file": "bin/session-storage.mjs",
    "find": "else io.linkSync(temporary, held.target);",
    "replace": "else io.renameSync(temporary, held.target);",
    "expect": "session durability publishes private files without clobbering and rejects linked paths",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 continues poisoned writer",
    "file": "bin/session-storage.mjs",
    "find": "if (poisoned.has(owner)) throw new Error('SEPIA_SESSION_WRITER_POISONED');",
    "replace": "",
    "expect": "session durability stops an uncertain writer after a sync failure",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 drops append data sync",
    "file": "bin/session-storage.mjs",
    "find": "io.writeFileSync(fd, line);\n      io.fsyncSync(fd);",
    "replace": "io.writeFileSync(fd, line);",
    "expect": "session durability stops an uncertain writer after a sync failure",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 accepts broken parents",
    "file": "bin/session-storage.mjs",
    "find": "(entry.parentId !== null && (typeof entry.parentId !== 'string' || !ids.has(entry.parentId)))",
    "replace": "false",
    "expect": "session durability rejects missing, duplicate and forward graph links instead of hiding history",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 accepts repeated IDs",
    "file": "bin/session-storage.mjs",
    "find": "|| ids.has(entry.id)",
    "replace": "",
    "expect": "session durability rejects missing, duplicate and forward graph links instead of hiding history",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 accepts future formats",
    "file": "bin/session-storage.mjs",
    "find": "if (entries[0].version !== undefined && ![1, 2, 3].includes(entries[0].version)) throw new Error('SEPIA_SESSION_VERSION_UNSUPPORTED');",
    "replace": "",
    "expect": "session durability rejects a future format and invalid identity before publishing",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 skips corrupt JSON",
    "file": "bin/session-storage.mjs",
    "find": "catch { throw new Error(`SEPIA_SESSION_CORRUPT_LINE:${index + 1}`); }",
    "replace": "catch { continue; }",
    "expect": "session durability refuses corrupt records and leaves their evidence unchanged",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 reads recovery with strict whole-file decoder",
    "file": "bin/session-storage.mjs",
    "find": "const text = content(source, true);",
    "replace": "const text = content(source, true); if (text) new TextDecoder('utf-8', { fatal: true }).decode(text);",
    "expect": "session durability recovers intact UTF-8 records before a torn multibyte character",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 resumes recovery after corruption",
    "file": "bin/session-storage.mjs",
    "find": "stoppedLine = line; break;",
    "replace": "stoppedLine = line; continue;",
    "expect": "session durability recovers only the valid prefix into a new private file without modifying evidence",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 ignores source identity",
    "file": "bin/session-patch.mjs",
    "find": "if (createHash('sha256').update(source).digest('hex') !== patch.sha256) throw new Error('SEPIA_SESSION_PATCH_VERSION_MISMATCH');",
    "replace": "",
    "expect": "session durability patch refuses changed upstream source before executing it",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 ignores patch anchor",
    "file": "bin/session-patch.mjs",
    "find": "if (source.split(change.before).length !== 2) throw new Error('SEPIA_SESSION_PATCH_ANCHOR_MISMATCH');",
    "replace": "",
    "expect": "session durability patch refuses changed upstream source before executing it",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 ignores bootstrap identity",
    "file": "bin/session-patch.mjs",
    "find": "if (!('bytes' in read) || createHash('sha256').update(read.bytes).digest('hex') !== hash) throw new Error('SEPIA_SESSION_PATCH_ENTRY_MISMATCH');",
    "replace": "",
    "expect": "session durability rejects a changed bootstrap instead of silently missing its patch",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 disconnects launcher",
    "file": "bin/pi",
    "find": "installSessionStorage(pack, entry);",
    "replace": "",
    "expect": "session durability RPC stops before a tool after its assistant record cannot be saved",
    "tests": [
      "test/e2e/session-durability.e2e.ts"
    ]
  },
  {
    "name": "R0 recovery command accepts missing arguments",
    "file": "bin/session-recover.mjs",
    "find": "if (args.length !== 2)",
    "replace": "if (false)",
    "expect": "session durability recovery command reports its result in both languages and refuses overwrite",
    "tests": [
      "test/session-durability.test.ts"
    ]
  },
  {
    "name": "R0 follows bootstrap links",
    "file": "bin/session-patch.mjs",
    "find": "{ follow: false }",
    "replace": "{ follow: true }",
    "expect": "session durability bounds bootstrap reads and refuses pipes and symlinks",
    "tests": [
      "test/session-durability.test.ts"
    ]
  }
];
