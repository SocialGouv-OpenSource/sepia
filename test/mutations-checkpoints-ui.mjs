// Run serially on a confined disposable checkout.
export const mutations = [
  {
    "name": "UNDO-C require matching pair on exit",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "if current == enabled || expected != w.history.revision {",
    "replace": "if current == enabled {",
    "expect": "TestCheckpointModeLifecycle",
    "runner": "go"
  },
  {
    "name": "UNDO-C retire only after confirmation",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "w.retireCheckpoint() != nil || ",
    "replace": "",
    "expect": "TestCheckpointModeLifecycle",
    "runner": "go"
  },
  {
    "name": "UNDO-C stop capturing after disabling",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "w.history = nil",
    "replace": "if false { w.history = nil }",
    "expect": "TestCheckpointModeLifecycle",
    "runner": "go"
  },
  {
    "name": "UNDO-C opt in explicitly",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "return l.PrepareWorkspace(source, selection)",
    "replace": "return l.PrepareCheckpointWorkspace(source, selection)",
    "expect": "TestCheckpointModeLifecycle",
    "runner": "go"
  },
  {
    "name": "UNDO-C honor persisted opt-in",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "return l.PrepareCheckpointWorkspace(source, selection)",
    "replace": "return l.PrepareWorkspace(source, selection)",
    "expect": "TestCheckpointModeLifecycle",
    "runner": "go"
  },
  {
    "name": "UNDO-C verify marker binding",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "string(body) != identity",
    "replace": "false && string(body) != identity",
    "expect": "TestCheckpointModeIntegrity",
    "runner": "go"
  },
  {
    "name": "UNDO-C refuse exported seed",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "w.history.exported || ",
    "replace": "",
    "expect": "TestCheckpointModeRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-C refuse requested catalog",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "w.catalogRequested || ",
    "replace": "",
    "expect": "TestCheckpointModeRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-C match held and named workspace",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "!os.SameFile(held, named)",
    "replace": "false && !os.SameFile(held, named)",
    "expect": "TestCheckpointModeRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-C validate both generations at mode change",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "if _, err = w.verifyCheckpoint(ctx); err != nil {",
    "replace": "if _, err = w.verifyCheckpoint(ctx); false {",
    "expect": "TestCheckpointModeHistoryConflict",
    "runner": "go"
  },
  {
    "name": "UNDO-C no implicit adoption",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": "if enabled && expected != \"\" {",
    "replace": "if false {",
    "expect": "TestCheckpointModeNoImplicitAdoption",
    "runner": "go"
  },
  {
    "name": "UNDO-C exclude task leases",
    "file": "carrier/sessiond/checkpoint_mode_linux_amd64.go",
    "find": " || l.task != \"\"",
    "replace": "",
    "expect": "TestCheckpointModeTaskRefused",
    "runner": "go"
  },
  {
    "name": "UNDO-C exclude task identifiers",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "strings.HasPrefix(r.ID, \"task-\") || ",
    "replace": "",
    "expect": "TestCheckpointOperatorRequests",
    "runner": "go"
  },
  {
    "name": "UNDO-C require native consent",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "!r.Confirm || !checkpointID(r.Revision)",
    "replace": "!checkpointID(r.Revision)",
    "expect": "TestCheckpointOperatorRequests",
    "runner": "go"
  },
  {
    "name": "UNDO-C cap selection at 24",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "len(r.Files) > 24",
    "replace": "len(r.Files) > 25",
    "expect": "TestCheckpointOperatorRequests",
    "runner": "go"
  },
  {
    "name": "UNDO-C distinct native IDs",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "!checkpointID(id) || seen[id]",
    "replace": "!checkpointID(id)",
    "expect": "TestCheckpointOperatorRequests",
    "runner": "go"
  },
  {
    "name": "UNDO-C cap access set",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "len(r.Access.Allowed) > 4096",
    "replace": "len(r.Access.Allowed) > 4097",
    "expect": "TestCheckpointOperatorRequests",
    "runner": "go"
  },
  {
    "name": "UNDO-C require rule snapshot",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "!checkpointID(r.Epoch) || ",
    "replace": "",
    "expect": "TestCheckpointOperatorRequests",
    "runner": "go"
  },
  {
    "name": "UNDO-C read without allocating",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "v.openLease(r.ID, false, r.Action != \"enable\")",
    "replace": "v.openLease(r.ID, false, false)",
    "expect": "TestCheckpointOperatorDiscovery",
    "runner": "go"
  },
  {
    "name": "UNDO-C never show partial lists over the cap",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "answer.Status = \"limited\"",
    "replace": "answer.Status = \"paths\"",
    "expect": "TestCheckpointOperatorPaths",
    "runner": "go"
  },
  {
    "name": "UNDO-C names only at discovery",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "answer.Paths = append(answer.Paths, name)",
    "replace": "answer.Paths = append(answer.Paths, \"synthetic payload\")",
    "expect": "TestCheckpointOperatorPaths",
    "runner": "go"
  },
  {
    "name": "UNDO-C bind fresh discovery",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "if summary.Revision != r.Pair {",
    "replace": "if false {",
    "expect": "TestCheckpointOperatorSelection",
    "runner": "go"
  },
  {
    "name": "UNDO-C intersect file and directory grants",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "return allow[name], nil",
    "replace": "return true, nil",
    "expect": "TestCheckpointOperatorSelection",
    "runner": "go"
  },
  {
    "name": "UNDO-C return only completed selection",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "Restored: restored.Restored",
    "replace": "Restored: nil",
    "expect": "TestCheckpointOperatorSelection",
    "runner": "go"
  },
  {
    "name": "UNDO-C compare each mutable rule file",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "got != r.Access.Digests[i]",
    "replace": "false && got != r.Access.Digests[i]",
    "expect": "TestCheckpointOperatorPolicy",
    "runner": "go"
  },
  {
    "name": "UNDO-C bind ancestor identities",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "return ancestors.String() + fmt.Sprintf",
    "replace": "return fmt.Sprintf",
    "expect": "TestCheckpointOperatorAncestor",
    "runner": "go"
  },
  {
    "name": "UNDO-C bind epoch across submissions",
    "file": "carrier/sessiond/checkpoint_operator_linux_amd64.go",
    "find": "+r.Epoch+\"\\n\"",
    "replace": "+\"\\n\"",
    "expect": "TestCheckpointOperatorAncestor",
    "runner": "go"
  },
  {
    "name": "UNDO-C advertise only strict projects",
    "file": "gui/page/panel.js",
    "find": "foldersNow()?.checkpoints?.includes(group.id)",
    "replace": "true",
    "expect": "checkpoint menu belongs only to advertised strict folders and drops obsolete grants",
    "tests": [
      "test/gui-checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C freeze only selected rows",
    "file": "gui/page/checkpoints.js",
    "find": "answer.changes.filter((row) => checked.has(row.id))",
    "replace": "answer.changes",
    "expect": "checkpoint review shows literal diffs and freezes only the checked files for one confirmation",
    "tests": [
      "test/gui-checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C confirm by opaque ID",
    "file": "gui/page/checkpoints.js",
    "find": "rows.map((row) => row.id)",
    "replace": "rows.map((row) => row.path)",
    "expect": "checkpoint review shows literal diffs and freezes only the checked files for one confirmation",
    "tests": [
      "test/gui-checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C discard only the reviewed pair",
    "file": "gui/page/checkpoints.js",
    "find": "revision: answer.pair",
    "replace": "revision: answer.revision",
    "expect": "checkpoint mode changes use separate confirmations and discard only the reviewed pair",
    "tests": [
      "test/gui-checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C bound selection before confirmation",
    "file": "gui/page/checkpoints.js",
    "find": "rows.length > 24",
    "replace": "rows.length > 25",
    "expect": "checkpoint selection bounds are enforced before confirmation",
    "tests": [
      "test/gui-checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C match full receipt",
    "file": "gui/page/checkpoints.js",
    "find": "JSON.stringify(reply.restored) !== JSON.stringify(data.files)",
    "replace": "false",
    "expect": "checkpoint failures require a new preview and never repeat a submitted write",
    "tests": [
      "test/gui-checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C reject another project",
    "file": "gui/page/checkpoints.js",
    "find": "answer.project !== project",
    "replace": "false",
    "expect": "checkpoint review drops late replies and refuses a different project",
    "tests": [
      "test/gui-checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C limit operator selection",
    "file": "supervisor/checkpoints.ts",
    "find": "files.length>24",
    "replace": "files.length>25",
    "expect": "checkpoint actions require exact fields and up to 24 distinct opaque file IDs",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C require distinct operator choices",
    "file": "supervisor/checkpoints.ts",
    "find": "new Set(files).size!==files.length",
    "replace": "false",
    "expect": "checkpoint actions require exact fields and up to 24 distinct opaque file IDs",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C forbid unconfirmed writes",
    "file": "supervisor/checkpoints.ts",
    "find": "if (confirm!==true)",
    "replace": "if (false)",
    "expect": "checkpoint actions require exact fields and up to 24 distinct opaque file IDs",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C send discovery epoch",
    "file": "supervisor/checkpoints.ts",
    "find": "Epoch:first.epoch",
    "replace": "Epoch:pair",
    "expect": "checkpoint CLI binds policy and epoch without disclosing discovery data",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C check previous policy",
    "file": "supervisor/task-review-policy.ts",
    "find": "join(root,\"previous\")",
    "replace": "join(root,\"current\")",
    "expect": "checkpoint grants intersect user project current previous and directory policies",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C recheck file permission",
    "file": "supervisor/checkpoints.ts",
    "find": "!allowed.has(row.path)",
    "replace": "false",
    "expect": "checkpoint CLI refuses incomplete discovery and unapproved previews",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C no replay on same pair",
    "file": "supervisor/checkpoints.ts",
    "find": "reply.pair===pair",
    "replace": "false",
    "expect": "checkpoint CLI reports conflicts and never replays an uncertain restore",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C disable confirmation",
    "file": "supervisor/checkpoints.ts",
    "find": "last===\"--confirm\"",
    "replace": "true",
    "expect": "checkpoint invocation requires the exact project command and explicit confirmation",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C guard public invocation",
    "file": "supervisor/public-start.ts",
    "find": "args[1]===\"checkpoints\"",
    "replace": "false",
    "expect": "checkpoint invocation requires the exact project command and explicit confirmation",
    "tests": [
      "test/checkpoints.test.ts"
    ]
  },
  {
    "name": "UNDO-C package includes the checkpoint controller",
    "file": "scripts/payload.mjs",
    "find": "\"supervisor/checkpoints.ts\", ",
    "replace": "",
    "expect": "carries the GUI and shared formatter bytes in the manifest and archive",
    "tests": [
      "test/payload.test.ts"
    ]
  },
  {
    "name": "UNDO-C settle folder activity on strict end",
    "file": "gui/server.ts",
    "find": "\t\t\t\t\ttry { folders.flush(); } catch {\n\t\t\t\t\t\tconsole.error(tr(\"said.notice.activityNotWritten\", { detail: \"GUI_ACTIVITY_WRITE\" }));\n\t\t\t\t\t}",
    "replace": "",
    "expect": "strict checkpoint CLI and GUI restore the private project only after fresh consent",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  }
];
