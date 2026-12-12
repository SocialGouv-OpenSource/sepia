export const mutations = [
  {
    "name": "Scheduler exclusive claim",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "task.status !== \"pending\" || task.dependsOn.some",
    "replace": "false || task.dependsOn.some",
    "expect": "dependency gate and exclusive",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler dependency eligibility",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "task.dependsOn.some(id => board.tasks.find(t => t.id === id)?.status !== \"completed\")",
    "replace": "false",
    "expect": "dependency gate and exclusive",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler claim fencing",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "task.claim !== action.claim",
    "replace": "false",
    "expect": "dependency gate and exclusive",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler actor ownership",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "task.owner !== actor",
    "replace": "false",
    "expect": "sibling claims serialize",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler bounded board",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "board.tasks.length >= TASK_LIMIT",
    "replace": "false",
    "expect": "bounded schema rejects",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler ordered dependency graph",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "raw.dependsOn.some(id => !tasks.some(t => t.id === id))",
    "replace": "false",
    "expect": "bounded schema rejects",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler restored claims inert",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "interrupted && raw.status === \"claimed\" ? \"interrupted\" : raw.status",
    "replace": "raw.status",
    "expect": "restores claims inert",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler serialized page ceiling",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "Buffer.byteLength(JSON.stringify(taskReply(board, board.tasks.slice(offset, end + 1), end + 1))) <= 12_288",
    "replace": "true",
    "expect": "serialized pagination bounds",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler page revision",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "action.revision !== undefined && action.revision !== board.revision",
    "replace": "false",
    "expect": "bounded schema rejects",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler tool admission",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "!this.taskCalls.delete(JSON.stringify([actor, callId])) ||",
    "replace": "",
    "expect": "refuses unadmitted",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler recording acknowledgement",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.active && published ? { ...reply, runId: this.state!.id } : undefined",
    "replace": "reply",
    "expect": "publication failure cannot acknowledge",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler terminal reconciliation rollback",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "if (!reconcileTask(this.state.taskBoard, id, action)) return false;\n\t\tconst published = this.publish();\n\t\tif (!published) this.state.taskBoard = before;",
    "replace": "if (!reconcileTask(this.state.taskBoard, id, action)) return false;\n\t\tconst published = this.publish();\n\t\t",
    "expect": "publication failure cannot acknowledge",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler open work completion",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "status === \"completed\" && this.state!.taskBoard?.tasks.some(t => t.status !== \"completed\")",
    "replace": "false",
    "expect": "incomplete tasks prevent",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler task closure",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "interruptTasks(this.state.taskBoard);",
    "replace": "",
    "expect": "restores claims inert",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler terminal actor closure",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "if (change.status && [\"completed\", \"failed\", \"stopped\", \"interrupted\"].includes(change.status)) interruptTasks(this.state?.taskBoard, id);",
    "replace": "{}",
    "expect": "sibling claims serialize",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler immutable history",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "!validTaskTransition(tasks.get(task.id), task, raw.taskCheckpoint === true)",
    "replace": "false",
    "expect": "restore refuses dropped board",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler post-wait authorization",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "const ticket = this.transition;\n\t\tawait this.stopping;\n\t\tif (ticket !== this.transition) return false;\n\t\ttry { if (!authorize()) return false; } catch { return false; }",
    "replace": "await this.stopping;",
    "expect": "rechecks authorization after waiting",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler GUI task controls",
    "file": "gui/protocol.ts",
    "find": "if (typeof value === \"string\" && /^\\/ultracode tasks (?:retry|accept) t(?:[1-9]|[1-9][0-9]|1[01][0-9]|12[0-8])$/.test(value)) return true;",
    "replace": "",
    "expect": "forwards only exact Ultracode operator controls",
    "tests": [
      "test/gui-protocol.test.ts"
    ]
  },
  {
    "name": "Scheduler codemode structured return",
    "file": "extensions/shared/ultracode-task-tool.ts",
    "find": ", structuredContent: { ...board, tasks: board.tasks.map(task => ({ ...task })) }",
    "replace": "",
    "expect": "Scheduler codemode shares dependencies",
    "tests": [
      "test/e2e/ultracode.e2e.ts"
    ]
  },
  {
    "name": "Scheduler attempt cursor",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "action.runId !== undefined && action.runId !== this.state!.id",
    "replace": "false",
    "expect": "pagination rejects a cursor",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler continuation board",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "next.id !== previous?.id && next.continuation && previous?.taskBoard",
    "replace": "false",
    "expect": "continuation cannot discard",
    "tests": [
      "test/ultracode-tasks.test.ts"
    ]
  },
  {
    "name": "Scheduler restored loadout",
    "file": "extensions/ultracode.ts",
    "find": "releaseTaskTool(true);\n\t\tpublishedRun = undefined;",
    "replace": "releaseTaskTool();\n\t\tpublishedRun = undefined;",
    "expect": "removes restored task loadout",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Scheduler bounded continuation context",
    "file": "extensions/ultracode.ts",
    "find": "JSON.stringify(checkpoint)",
    "replace": "JSON.stringify(current)",
    "expect": "resumed model context keeps only",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  }
];
