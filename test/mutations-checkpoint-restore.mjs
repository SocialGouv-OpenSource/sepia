// Exercise only on the sole disposable test copy.
export const mutations = [
  {
    "name": "UNDO-B display restore direction",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "before: a, after: b",
    "replace": "before: b, after: a",
    "expect": "TestCheckpointReviewAndPolicy",
    "runner": "go"
  },
  {
    "name": "UNDO-B show previous mode",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "PreviousMode: to.mode",
    "replace": "PreviousMode: from.mode",
    "expect": "TestCheckpointReviewAndPolicy",
    "runner": "go"
  },
  {
    "name": "UNDO-B check protected paths before grants",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "!reviewablePath(name) || ",
    "replace": "",
    "expect": "TestCheckpointReviewBoundaries",
    "runner": "go"
  },
  {
    "name": "UNDO-B hide subtree conflicts",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "p.current.dirs[name] != 0 || p.previous.dirs[name] != 0",
    "replace": "false",
    "expect": "TestCheckpointReviewBoundaries",
    "runner": "go"
  },
  {
    "name": "UNDO-B block files below a conflicting ancestor",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "if p.current.files[d].mode != 0 || p.previous.files[d].mode != 0 {",
    "replace": "if false {",
    "expect": "TestCheckpointReviewBoundaries",
    "runner": "go"
  },
  {
    "name": "UNDO-B limit current file",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "from.size > maxReviewFile || ",
    "replace": "",
    "expect": "TestCheckpointReviewBoundaries",
    "runner": "go"
  },
  {
    "name": "UNDO-B block non UTF-8",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "!utf8.Valid(a) || ",
    "replace": "",
    "expect": "TestCheckpointReviewBoundaries",
    "runner": "go"
  },
  {
    "name": "UNDO-B block binary",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "bytes.IndexByte(a, 0) >= 0 || ",
    "replace": "",
    "expect": "TestCheckpointReviewBoundaries",
    "runner": "go"
  },
  {
    "name": "UNDO-B line budget",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "strings.Count(diff, \"\\n\") > 8192",
    "replace": "strings.Count(diff, \"\\n\") > 81920",
    "expect": "TestCheckpointReviewBoundaries",
    "runner": "go"
  },
  {
    "name": "UNDO-B limit changed file count",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "if len(names) > maxChanges {",
    "replace": "if false {",
    "expect": "TestCheckpointReviewBoundaries",
    "runner": "go"
  },
  {
    "name": "UNDO-B bound total rendered bytes",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "remaining -= len(diff)",
    "replace": "remaining -= 0",
    "expect": "TestCheckpointReviewBudget",
    "runner": "go"
  },
  {
    "name": "UNDO-B hide denied proposals",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "if !allowed {\n\t\t\tcontinue\n\t\t}\n\t\tparents :=",
    "replace": "if false {\n\t\t\tcontinue\n\t\t}\n\t\tparents :=",
    "expect": "TestCheckpointParentGrant",
    "runner": "go"
  },
  {
    "name": "UNDO-B explicit parent permission",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "allowed = false\n\t\t\t\tbreak",
    "replace": "allowed = true\n\t\t\t\tbreak",
    "expect": "TestCheckpointParentGrant",
    "runner": "go"
  },
  {
    "name": "UNDO-B no denied ancestor",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "if !allowed {\n\t\t\t\tbreak",
    "replace": "if false {\n\t\t\t\tbreak",
    "expect": "TestCheckpointParentGrant",
    "runner": "go"
  },
  {
    "name": "UNDO-B parents in creation order",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "slices.Reverse(dirs)",
    "replace": "if false { slices.Reverse(dirs) }",
    "expect": "TestCheckpointParentGrant",
    "runner": "go"
  },
  {
    "name": "UNDO-B bind the policy revision to consent",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "w.history.revision, version)",
    "replace": "w.history.revision, \"fixed\")",
    "expect": "TestCheckpointPolicyRevision",
    "runner": "go"
  },
  {
    "name": "UNDO-B reject mixed policy versions",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "if current != version {",
    "replace": "if false && current != version {",
    "expect": "TestCheckpointPolicyRevision",
    "runner": "go"
  },
  {
    "name": "UNDO-B no partial review on policy error",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "allowed, err := policy.Allow(ctx, name)\n\t\tif err != nil {",
    "replace": "allowed, err := policy.Allow(ctx, name)\n\t\tif false && err != nil {",
    "expect": "TestCheckpointReviewAndPolicy",
    "runner": "go"
  },
  {
    "name": "UNDO-B check the binding during staging",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "!bytes.Equal(bound, w.history.binding)",
    "replace": "false && !bytes.Equal(bound, w.history.binding)",
    "expect": "TestCheckpointRestoreLateConflict",
    "runner": "go"
  },
  {
    "name": "UNDO-B check the receipt during staging",
    "file": "carrier/sessiond/checkpoint_review_linux_amd64.go",
    "find": "string(receipt) != w.history.revision",
    "replace": "false && string(receipt) != w.history.revision",
    "expect": "TestCheckpointRestoreLateConflict",
    "runner": "go"
  },
  {
    "name": "UNDO-B require explicit confirmation",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "!q.Confirm || ",
    "replace": "",
    "expect": "TestCheckpointRestoreRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-B require at least one file",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "len(q.Files) == 0 || ",
    "replace": "",
    "expect": "TestCheckpointRestoreRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-B refuse duplicate IDs",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "if !ok || selected[name] {",
    "replace": "if !ok {",
    "expect": "TestCheckpointRestoreRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-B reject paths and unknown IDs",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "if !ok || selected[name] {",
    "replace": "if (false && !ok) || selected[name] {",
    "expect": "TestCheckpointRestoreRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-B bind review before planning",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "if q.Revision != review.Revision {",
    "replace": "if false && q.Revision != review.Revision {",
    "expect": "TestCheckpointRestoreRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-B refuse catalog snapshots",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "w.catalogRequested || ",
    "replace": "",
    "expect": "TestCheckpointPolicyRevision",
    "runner": "go"
  },
  {
    "name": "UNDO-B do not restore without a pair",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "if w.history.revision == \"\" {",
    "replace": "if false {",
    "expect": "TestCheckpointNoHistory",
    "runner": "go"
  },
  {
    "name": "UNDO-B include all three entry counts",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "a+b+entries >",
    "replace": "a+b >",
    "expect": "TestCheckpointRestoreQuota",
    "runner": "go"
  },
  {
    "name": "UNDO-B include all three byte counts",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "x+y+size >",
    "replace": "x+y >",
    "expect": "TestCheckpointRestoreQuota",
    "runner": "go"
  },
  {
    "name": "UNDO-B classify storage exhaustion",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "errors.Is(err, syscall.ENOSPC) || ",
    "replace": "",
    "expect": "TestCheckpointStorageError",
    "runner": "go"
  },
  {
    "name": "UNDO-B restore selected deletions",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "delete(next.files, name)",
    "replace": "if false { delete(next.files, name) }",
    "expect": "TestCheckpointRestoreSelection",
    "runner": "go"
  },
  {
    "name": "UNDO-B retain unselected files",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "maps.Clone(pair.current.files)",
    "replace": "maps.Clone(pair.previous.files)",
    "expect": "TestCheckpointRestoreSelection",
    "runner": "go"
  },
  {
    "name": "UNDO-B restore file modes",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "out.Chmod(entry.mode)",
    "replace": "out.Chmod(0600)",
    "expect": "TestCheckpointRestoreSelection",
    "runner": "go"
  },
  {
    "name": "UNDO-B recreate reviewed parents",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "next.dirs[d] = 0700",
    "replace": "if false { next.dirs[d] = 0700 }",
    "expect": "TestCheckpointRestoreParents",
    "runner": "go"
  },
  {
    "name": "UNDO-B recheck policy before staging",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "if err = policy.verify(ctx, version); err != nil {\n\t\treturn zero, err",
    "replace": "if false {\n\t\treturn zero, err",
    "expect": "TestCheckpointPolicyRevision",
    "runner": "go"
  },
  {
    "name": "UNDO-B recheck policy at publication",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "if err = policy.verify(ctx, version); err != nil {\n\t\treturn err",
    "replace": "if false {\n\t\treturn err",
    "expect": "TestCheckpointPolicyRevision",
    "runner": "go"
  },
  {
    "name": "UNDO-B detect withdrawn consent",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "if fresh.Revision != revision {",
    "replace": "if false && fresh.Revision != revision {",
    "expect": "TestCheckpointRestoreLateConflict",
    "runner": "go"
  },
  {
    "name": "UNDO-B check staged image",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "!maps.Equal(image.files, plan.image.files) || ",
    "replace": "",
    "expect": "TestCheckpointRestoreLateConflict",
    "runner": "go"
  },
  {
    "name": "UNDO-B verify both live images before publication",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "w.verifyPair(ctx, parent, true)",
    "replace": "error(nil)",
    "expect": "TestCheckpointRestoreLateConflict",
    "runner": "go"
  },
  {
    "name": "UNDO-B do not clean a substituted stage",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "if !w.namedGeneration(file, \"pending\") {",
    "replace": "if false {",
    "expect": "TestCheckpointRemoveStageRefusesReplacement",
    "runner": "go"
  },
  {
    "name": "UNDO-B verify freshly installed target",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "!w.namedGeneration(target, \"current\") || ",
    "replace": "",
    "expect": "TestCheckpointInterruptedRestore",
    "runner": "go"
  },
  {
    "name": "UNDO-B verify old current after exchange",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "verifyGeneration(ctx, parent, \"pending\", w.limits, w.history.seed) != nil",
    "replace": "false",
    "expect": "TestCheckpointInterruptedRestore",
    "runner": "go"
  },
  {
    "name": "UNDO-B verify retained previous after exchange",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "verifyGeneration(ctx, parent, \"previous\", w.limits, w.history.previous) != nil",
    "replace": "false",
    "expect": "TestCheckpointInterruptedRestore",
    "runner": "go"
  },
  {
    "name": "UNDO-B verify staged content after exchange",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "verifyGeneration(ctx, parent, \"current\", w.limits, staged) != nil",
    "replace": "false",
    "expect": "TestCheckpointInterruptedRestore",
    "runner": "go"
  },
  {
    "name": "UNDO-B publish pair receipt",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "w.root.Rename(next, checkpointReceipt)",
    "replace": "error(nil)",
    "expect": "TestCheckpointRestoreSelection",
    "runner": "go"
  },
  {
    "name": "UNDO-B update held seed",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "w.seed = target",
    "replace": "w.seed = old",
    "expect": "TestCheckpointRestoreSelection",
    "runner": "go"
  },
  {
    "name": "UNDO-B quarantine uncertain exchange",
    "file": "carrier/sessiond/checkpoint_restore_linux_amd64.go",
    "find": "target.Close()\n\t\t\tw.poisoned = true",
    "replace": "target.Close()\n\t\t\tw.poisoned = false",
    "expect": "TestCheckpointRestorePublicationFailure",
    "runner": "go"
  },
  {
    "name": "UNDO-B exclude exported descriptors",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "w.history.exported = true",
    "replace": "w.history.exported = false",
    "expect": "TestCheckpointRestoreRefusals",
    "runner": "go"
  },
  {
    "name": "UNDO-B refuse poisoned seed",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "if w.poisoned {\n\t\treturn nil, ErrRecovery",
    "replace": "if false {\n\t\treturn nil, ErrRecovery",
    "expect": "TestCheckpointRestorePublicationFailure",
    "runner": "go"
  }
];
