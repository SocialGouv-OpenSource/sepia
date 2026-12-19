export const mutations = [
  {
    "name": "S1 mapping invalid roots",
    "file": "gui/session-paths.ts",
    "find": "!directory(sessions) || !directory(project) || sessions === project",
    "replace": "false",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping mutable binding",
    "file": "gui/session-paths.ts",
    "find": "Object.freeze(this);",
    "replace": "// binding left mutable",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping foreign prefix",
    "file": "gui/session-paths.ts",
    "find": "!file.startsWith(folder + \"/\")",
    "replace": "false",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping unsafe names",
    "file": "gui/session-paths.ts",
    "find": "if (!basename(name))",
    "replace": "if (false)",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping name by the shared grammar",
    "file": "gui/session-paths.ts",
    "find": "const basename = sessionBasename;",
    "replace": "const basename = (): boolean => true;",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping name beyond 160 characters",
    "file": "gui/session-paths.ts",
    "find": "value.length <= 160 && ",
    "replace": "",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping name with two dots",
    "file": "gui/session-paths.ts",
    "find": " && !value.includes(\"..\")",
    "replace": "",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping name of other characters",
    "file": "gui/session-paths.ts",
    "find": "/^[A-Za-z0-9][A-Za-z0-9_.-]*\\.jsonl$/.test(value)",
    "replace": "value.trim().endsWith(\".jsonl\")",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping foreign cwd",
    "file": "gui/session-paths.ts",
    "find": "cwd !== \"/project\"",
    "replace": "false",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping unbound argument tuple",
    "file": "gui/session-paths.ts",
    "find": "args.length !== 4 || args[0] !== \"--session-dir\" || args[1] !== this.sessions || args[2] !== \"--session\"",
    "replace": "false",
    "expect": "session namespace mapping admits only the bound directory and exact owner arguments",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping foreign folder binding",
    "file": "gui/sessions.ts",
    "find": "paths && paths.sessions !== folder",
    "replace": "false",
    "expect": "mapped session folders bind guest headers and fork files to one host workspace",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping foreign file header",
    "file": "gui/sessions.ts",
    "find": "this.paths && !this.paths.holds(file)) return false",
    "replace": "false) return false",
    "expect": "mapped session folders bind guest headers and fork files to one host workspace",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping foreign workspace header",
    "file": "gui/sessions.ts",
    "find": "header.cwd === \"/project\" && this.paths.project === folderPath",
    "replace": "true",
    "expect": "mapped session folders bind guest headers and fork files to one host workspace",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping foreign located file",
    "file": "gui/sessions.ts",
    "find": "this.paths && !this.paths.holds(file)) throw",
    "replace": "false) throw",
    "expect": "mapped session folders bind guest headers and fork files to one host workspace",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping guest cwd returned",
    "file": "gui/sessions.ts",
    "find": "cwd: this.paths ? this.paths.hostCwd(header.cwd) : header.cwd",
    "replace": "cwd: header.cwd",
    "expect": "mapped session folders bind guest headers and fork files to one host workspace",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping missing GUI state mapping",
    "file": "gui/child.ts",
    "find": "this.sessionPaths = invocation.sessions;",
    "replace": "// no session binding",
    "expect": "GUI session state maps only bound worker paths and refuses foreign claims",
    "tests": [
      "test/session-paths.test.ts"
    ]
  },
  {
    "name": "S1 mapping unchecked GUI worker claim",
    "file": "gui/child.ts",
    "find": "host = this.sessionPaths.toHost(file);",
    "replace": "host = file;",
    "expect": "GUI session state maps only bound worker paths and refuses foreign claims",
    "tests": [
      "test/session-paths.test.ts"
    ]
  }
];
