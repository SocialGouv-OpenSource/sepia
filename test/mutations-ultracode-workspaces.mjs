export const mutations = [
  {
    "name": "Workspaces relative parent refusal",
    "file": "extensions/shared/ultracode-workspaces.ts",
    "find": "p !== \"..\"",
    "replace": "true",
    "expect": "command schema bounds",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces path byte bound",
    "file": "extensions/shared/ultracode-workspaces.ts",
    "find": "Buffer.byteLength(value) > 1024",
    "replace": "Buffer.byteLength(value) > 2048",
    "expect": "command schema bounds",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces path depth bound",
    "file": "extensions/shared/ultracode-workspaces.ts",
    "find": "parts.length <= 32",
    "replace": "parts.length <= 64",
    "expect": "command schema bounds",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces directory identity schema",
    "file": "extensions/shared/ultracode-workspaces.ts",
    "find": "identity(v.directory)",
    "replace": "true",
    "expect": "restore rejects malformed",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces exclusive declared path",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "workspaceOverlap(old, workspace)",
    "replace": "false",
    "expect": "metadata is bounded immutable",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces attachment count bound",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "attached.length >= WORKSPACE_LIMIT",
    "replace": "false",
    "expect": "metadata is bounded immutable",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces pending task only",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "task.status !== \"pending\" || task.workspace",
    "replace": "false || task.workspace",
    "expect": "metadata is bounded immutable",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces public identity projection",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "workspace: { path: workspace.path }",
    "replace": "workspace: structuredClone(workspace)",
    "expect": "team replies carry historical",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces restore attachment",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "...(raw.workspace ? { workspace: structuredClone(raw.workspace) } : {})",
    "replace": "...({})",
    "expect": "root requires stopped exact",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces journal single attach revision",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "task.workspace !== undefined && tasks.get(task.id)?.workspace === undefined && raw.taskDelta.length !== 1",
    "replace": "task.workspace !== undefined && tasks.get(task.id)?.workspace === undefined && false",
    "expect": "journal refuses two attachment",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces post wait authorization",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "  try { if (!authorize()) return false; } catch { return false; }",
    "replace": "  try { if (false && !authorize()) return false; } catch { return false; }",
    "expect": "root requires stopped exact",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces attachment acknowledgement",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "  if (!published) this.state.taskBoard = before;\n  return published;",
    "replace": "  if (!published) this.state.taskBoard = before;\n  return true;",
    "expect": "recording failure refuses acknowledgement",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces attachment rollback",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "  if (!published) this.state.taskBoard = before;",
    "replace": "  if (false && !published) this.state.taskBoard = before;",
    "expect": "recording failure refuses acknowledgement",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces live directory policy",
    "file": "extensions/shared/workspace-directory.ts",
    "find": " const held: number[] = [];",
    "replace": " allowed = () => true; const held: number[] = [];",
    "expect": "inspection refuses revoked policy",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces saved directory identity",
    "file": "extensions/shared/workspace-directory.ts",
    "find": "if (expected && (expected.path",
    "replace": "if (expected && false && (expected.path",
    "expect": "inspection refuses revoked policy",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces invalid CLI separator",
    "file": "extensions/ultracode.ts",
    "find": "if (/^workspace(?:\\s|$)/.test(request))",
    "replace": "if (request === \"workspace\" || request.startsWith(\"workspace \"))",
    "expect": "invalid operator separator",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Workspaces consent directory revalidation",
    "file": "extensions/ultracode.ts",
    "find": "return inspectWorkspace(ctx.cwd, command.path, readPolicy(ctx), before.workspace).state === \"current\";",
    "replace": "return true;",
    "expect": "confirmation revalidates branch",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Workspaces GUI closed control recognition",
    "file": "gui/protocol.ts",
    "find": "workspaceCommand(value.slice(11))",
    "replace": "false",
    "expect": "command schema bounds",
    "tests": [
      "test/ultracode-workspaces.test.ts"
    ]
  },
  {
    "name": "Workspaces GUI route witness",
    "file": "gui/protocol.ts",
    "find": "workspaceCommand(value.slice(11))",
    "replace": "false",
    "expect": "Workspaces GUI confirms a directory",
    "tests": [
      "test/e2e/gui.e2e.ts"
    ]
  },
  {
    "name": "Workspaces CLI persisted observation witness",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "  const published = this.publish();\n  if (!published) this.state.taskBoard = before;",
    "replace": "  const published = true;\n  if (!published) this.state.taskBoard = before;",
    "expect": "Workspaces CLI records a confirmed directory",
    "tests": [
      "test/e2e/ultracode.e2e.ts"
    ]
  },
  {
    "name": "Workspaces CLI replacement consent witness",
    "file": "extensions/ultracode.ts",
    "find": "return inspectWorkspace(ctx.cwd, command.path, readPolicy(ctx), before.workspace).state === \"current\";",
    "replace": "return true;",
    "expect": "Workspaces CLI refuses a directory replaced",
    "tests": [
      "test/e2e/ultracode.e2e.ts"
    ]
  },
  {
    "name": "Workspaces terminal final choice witness",
    "file": "gui/page/fr.js",
    "find": "\"dialog.ultraWorkspaceConfirm\": \"Enregistrer le répertoire choisi\"",
    "replace": "\"dialog.ultraWorkspaceConfirm\": \"Continuer sans précision\"",
    "expect": "Workspaces confirmation and its directory remain visible",
    "tests": [
      "test/e2e/terminal.e2e.ts"
    ]
  }
];
