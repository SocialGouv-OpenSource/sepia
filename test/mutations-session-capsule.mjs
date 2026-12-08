export const mutations = [
  {
    "file": "scripts/session-capsule.mjs",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: patch table freshness",
    "find": "!member.stdout.equals(readFileSync(join(root, name)))",
    "replace": "false",
    "expect": "session capsule refuses stale session-patches.json bytes"
  },
  {
    "file": "scripts/session-capsule.mjs",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: patch loader freshness",
    "find": "const STARTUP_FILES = [\"bin/session-patches.json\", \"bin/session-patch.mjs\"];",
    "replace": "const STARTUP_FILES = [\"bin/session-patches.json\"];",
    "expect": "session capsule refuses stale session-patch.mjs bytes"
  },
  {
    "file": "scripts/session-capsule.mjs",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: matching input accepted",
    "find": "!member.stdout.equals(readFileSync(join(root, name)))",
    "replace": "true",
    "expect": "session capsule accepts matching startup code independently of sidecar metadata"
  },
  {
    "file": "scripts/session-capsule.mjs",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: tar status",
    "find": "member.error || member.status !== 0 || ",
    "replace": "",
    "expect": "session capsule refuses failed tar even when its empty output matches local files"
  },
  {
    "file": "scripts/session-capsule.mjs",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: member budget",
    "find": "maxBuffer: 128 * 1024",
    "replace": "maxBuffer: 1024 * 1024",
    "expect": "session capsule caps member output even when oversized bytes match local files"
  },
  {
    "file": "scripts/session-capsule.mjs",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: builder freshness",
    "find": "if (!readFileSync(join(payload, \"pkg\", name)).equals(readFileSync(join(root, name)))) throw new Error(REFUSED);",
    "replace": "",
    "expect": "session capsule builder refuses stale inputs before creating output and never overwrites an existing destination"
  },
  {
    "file": "scripts/session-capsule.mjs",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: fresh destination",
    "find": "mkdirSync(output);",
    "replace": "mkdirSync(output, { recursive: true });",
    "expect": "session capsule builder refuses stale inputs before creating output and never overwrites an existing destination"
  },
  {
    "file": "test/e2e/runtime-session.e2e.ts",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: suite admission",
    "find": "if (archive) assertSessionCapsuleCurrent(archive);",
    "replace": "",
    "expect": "runtime session suite refuses stale capsules before running or skipping any session"
  },
  {
    "file": "Taskfile.yml",
    "tests": [
      "test/session-capsule.test.ts"
    ],
    "name": "session capsule: task path quoting",
    "find": "node scripts/session-capsule.mjs {{.PAYLOAD_TREE}}",
    "replace": "node scripts/session-capsule.mjs {{shellQuote .PAYLOAD_TREE}}",
    "expect": "session capsule task preserves quoted checkout and input paths"
  },
  {
    "file": "test/e2e/runtime-session.e2e.ts",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ],
    "name": "session capsule: strict bootstrap fixture",
    "find": "[\"fixture/main\", selected], [\"sepia/control\", bootstrap]",
    "replace": "[\"fixture/main\", selected]",
    "expect": "generated worker configuration connects real CLI and GUI to the host provider SDK"
  },
  {
    "name": "session capsule: linked entry",
    "file": "scripts/session-capsule.mjs",
    "find": "realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))",
    "replace": "resolve(process.argv[1]) === fileURLToPath(import.meta.url)",
    "expect": "runs a script of this repository reached through a link, as it runs by its own path",
    "tests": [
      "test/entry-points.test.ts"
    ]
  },
  {
    "name": "session capsule: usage status",
    "file": "scripts/session-capsule.mjs",
    "find": "process.exitCode = 2;",
    "replace": "process.exitCode = 1;",
    "expect": "runs a script of this repository reached through a link, as it runs by its own path",
    "tests": [
      "test/entry-points.test.ts"
    ]
  }
];
