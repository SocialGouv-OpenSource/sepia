// Native GIT2-A boundaries; run only inside the disposable confinement.
export const mutations = [
  {
    "name": "GIT2-A ordinary sessions refuse task namespace",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "if strings.HasPrefix(id, \"task-\") {",
    "replace": "if false {",
    "expect": "TestFreshTaskAdmissionNeverAdoptsExistingSlot",
    "runner": "go"
  },
  {
    "name": "GIT2-A fresh admission refuses existing slot",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "if fresh && exists {",
    "replace": "if false {",
    "expect": "TestFreshTaskAdmissionNeverAdoptsExistingSlot",
    "runner": "go"
  },
  {
    "name": "GIT2-A fresh admission refuses archived attempt",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "if strings.HasPrefix(archive, id+\".\") {",
    "replace": "if (strings.HasPrefix(archive, id+\".\")) && false {",
    "expect": "TestFreshTaskAdmissionNeverAdoptsExistingSlot",
    "runner": "go"
  },
  {
    "name": "GIT2-A partial mkdir is charged",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "created = made // The new slot",
    "replace": "created = false // The new slot",
    "expect": "TestTaskPartialAdmissionRetainsIdentity",
    "runner": "go"
  },
  {
    "name": "GIT2-A task key validation",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "if !validTaskID(key) {",
    "replace": "if false {",
    "expect": "TestTaskWorkspaceBindingRefusesSessionModeAndGit",
    "runner": "go"
  },
  {
    "name": "GIT2-A task projection excludes Git metadata",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "if component == \".git\" {",
    "replace": "if (component == \".git\") && false {",
    "expect": "TestTaskWorkspaceBindingRefusesSessionModeAndGit",
    "runner": "go"
  },
  {
    "name": "GIT2-A workspace binds task mode",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "names, l.provision.Workspace, task})",
    "replace": "names, l.provision.Workspace, \"\"})",
    "expect": "TestTaskWorkspaceBindingRefusesSessionModeAndGit",
    "runner": "go"
  },
  {
    "name": "GIT2-A attempt never replayed",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "o.closed || o.tasks[id] != nil",
    "replace": "o.closed",
    "expect": "TestTaskOwnerAdmissionAndExplicitCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A closed owner refuses admission",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "o.closed || o.tasks[id] != nil",
    "replace": "o.tasks[id] != nil",
    "expect": "TestTaskOwnerAdmissionAndExplicitCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A admission capacity before projection",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "o.admitted >= o.capacity || len(o.tasks) >= 1024",
    "replace": "len(o.tasks) >= 1024",
    "expect": "TestTaskOwnerAdmissionAndExplicitCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A private sibling broker endpoint",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if os.SameFile(record.broker, broker) {",
    "replace": "if (os.SameFile(record.broker, broker)) && false {",
    "expect": "TestTaskOwnerAdmissionAndExplicitCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A release refunds execution admission",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "o.admitted--",
    "replace": "// admission retained",
    "expect": "TestTaskOwnerAdmissionAndExplicitCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A delete retains expected revision",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "\"delete-archive\", record.archive, revision",
    "replace": "\"delete-archive\", record.archive, \"\"",
    "expect": "TestTaskOwnerAdmissionAndExplicitCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A record retains deletion",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "record.deleted = true",
    "replace": "record.deleted = false",
    "expect": "TestTaskOwnerAdmissionAndExplicitCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A running record refuses management",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if record.running {\n\t\treturn \"\", nil, sessiond.ErrBusy",
    "replace": "if false {\n\t\treturn \"\", nil, sessiond.ErrBusy",
    "expect": "TestTaskOwnerRefusesBusyRecoveryAndForeignCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A uncertain release refused",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if record.cleanupUncertain {\n\t\treturn sessiond.Management{}, sessiond.ErrRecovery\n\t}\n\tif record.archive != \"\"",
    "replace": "if false {\n\t\treturn sessiond.Management{}, sessiond.ErrRecovery\n\t}\n\tif record.archive != \"\"",
    "expect": "TestTaskOwnerRefusesBusyRecoveryAndForeignCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A uncertain deletion refused",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if record.cleanupUncertain {\n\t\treturn sessiond.Management{}, sessiond.ErrRecovery\n\t}\n\tif record.archive == \"\"",
    "replace": "if false {\n\t\treturn sessiond.Management{}, sessiond.ErrRecovery\n\t}\n\tif record.archive == \"\"",
    "expect": "TestTaskOwnerRefusesBusyRecoveryAndForeignCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A recovery marker refuses release",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "seen.Reservations[0].State != \"idle\"",
    "replace": "false",
    "expect": "TestTaskOwnerRefusesBusyRecoveryAndForeignCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A running owner refuses close",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if record.running || record.leaf != nil || record.lease != nil {\n\t\t\treturn sessiond.ErrBusy",
    "replace": "if (record.running || record.leaf != nil || record.lease != nil) && false {\n\t\t\treturn sessiond.ErrBusy",
    "expect": "TestTaskOwnerRefusesBusyRecoveryAndForeignCleanup",
    "runner": "go"
  },
  {
    "name": "GIT2-A task key bounded",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "len(word) < 1 || len(word) > 128",
    "replace": "false",
    "expect": "TestTaskOwnerValidatesIdentityAndSelection",
    "runner": "go"
  },
  {
    "name": "GIT2-A task selection excludes Git",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if component == \".git\" {",
    "replace": "if (component == \".git\") && false {",
    "expect": "TestTaskOwnerValidatesIdentityAndSelection",
    "runner": "go"
  },
  {
    "name": "GIT2-A owner capacity bounded",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "capacity < 1 || capacity > 16",
    "replace": "false",
    "expect": "TestTaskOwnerValidatesIdentityAndSelection",
    "runner": "go"
  },
  {
    "name": "GIT2-A task attempts distinguish claim",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "Key  TaskKey\n\t}{\"task-v1\", key}",
    "replace": "Key  TaskKey\n\t}{\"task-v1\", TaskKey{key.Run,key.Task,\"\"}}",
    "expect": "TestTaskOwnerValidatesIdentityAndSelection",
    "runner": "go"
  },
  {
    "name": "GIT2-A cancellation after lock wait",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "o.mu.Lock()\n\tif err := ctx.Err(); err != nil {",
    "replace": "o.mu.Lock()\n\tif err := ctx.Err(); err != nil && false {",
    "expect": "TestTaskCancellationWhileWaitingForAdmission",
    "runner": "go"
  },
  {
    "name": "GIT2-A partial admission retains record",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if created {\n\t\t\to.tasks[id]",
    "replace": "if false {\n\t\t\to.tasks[id]",
    "expect": "TestTaskPartialAdmissionRetainsIdentity",
    "runner": "go"
  },
  {
    "name": "GIT2-A partial admission retains ID",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if created {\n\t\t\treturn id, err",
    "replace": "if false {\n\t\t\treturn id, err",
    "expect": "TestTaskPartialAdmissionRetainsIdentity",
    "runner": "go"
  },
  {
    "name": "GIT2-A cancelled native attempt is unsuccessful",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "return id, errors.Join(err, bounded.Err())",
    "replace": "return id, err",
    "expect": "TestTaskOwnerLiveWritersAreIndependentAndCancellationSettles",
    "runner": "go"
  },
  {
    "name": "GIT2-A native worker uses aggregate leaf",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "if budget == nil {",
    "replace": "if true {",
    "expect": "TestTaskOwnerLiveWritersAreIndependentAndCancellationSettles",
    "runner": "go"
  },
  {
    "name": "GIT2-A pool readbacks its limits",
    "file": "carrier/resource/pool_linux_amd64.go",
    "find": "value != control[1]",
    "replace": "(value != control[1]) && false",
    "expect": "TestPoolLiveAggregateLimitsAndRetirement",
    "runner": "go"
  },
  {
    "name": "GIT2-A pool validates admission state",
    "file": "carrier/resource/pool_linux_amd64.go",
    "find": "if err := p.verify(); err != nil {",
    "replace": "if err := p.verify(); err != nil && false {",
    "expect": "TestPoolLiveAggregateLimitsAndRetirement",
    "runner": "go"
  },
  {
    "name": "GIT2-A lease binds exact task and mode",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "|| task != l.task",
    "replace": "",
    "expect": "TestTaskWorkspaceBindingRefusesSessionModeAndGit",
    "runner": "go"
  },
  {
    "name": "GIT2-A attempt history bounded",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "len(o.tasks) >= 1024",
    "replace": "false",
    "expect": "TestTaskOwnerBoundsAttemptHistory",
    "runner": "go"
  },
  {
    "name": "GIT2-A first close error retains uncertainty",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "record.storageUncertain || leafError != nil || leaseError != nil",
    "replace": "record.storageUncertain",
    "expect": "TestTaskCleanupCannotLoseFirstCloseFailure",
    "runner": "go"
  },
  {
    "name": "GIT2-A native cleanup failure retained",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "errors.Is(result, sessiond.ErrCleanup)",
    "replace": "false",
    "expect": "TestTaskCleanupCannotLoseFirstCloseFailure",
    "runner": "go"
  },
  {
    "name": "GIT2-A storage recovery failure retained",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "errors.Is(result, sessiond.ErrRecovery)",
    "replace": "false",
    "expect": "TestTaskCleanupCannotLoseFirstCloseFailure",
    "runner": "go"
  },
  {
    "name": "GIT2-A failed leaf capability retained",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "record.leaf = leaf",
    "replace": "record.leaf = nil",
    "expect": "TestTaskOwnerLiveCleanupRetainsExactLeaf",
    "runner": "go"
  },
  {
    "name": "GIT2-A uncertainty visible in inspection",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "if record.cleanupUncertain && len(result.Reservations) == 1 {",
    "replace": "if false {",
    "expect": "TestTaskCleanupCannotLoseFirstCloseFailure",
    "runner": "go"
  }
];
