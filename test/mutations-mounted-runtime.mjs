export const mutations = [
  {
    "name": "GIT2-D private mount marker missing",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "args = append(args, taskRuntimeWord)",
    "replace": "// marker removed",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "GIT2-D ordinary workspace gets task mount",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "w.lease.task != \"\"",
    "replace": "true",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "GIT2-D private runtime without workspace accepted",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "len(tail) < 2 || tail[1] != workspaceWord",
    "replace": "false",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "GIT2-D private runtime projects full image",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "expand = archive.ExpandTask",
    "replace": "expand = archive.Expand",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "GIT2-D private runtime consumes workspace marker",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "tail = tail[1:]",
    "replace": "tail = tail[2:]",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "S1 mounted omits tmpfs mount",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "syscall.Mount(\"sepia-runtime\", runtimeMount, \"tmpfs\", syscall.MS_NOSUID|syscall.MS_NODEV, options)",
    "replace": "func() error { _ = options; return nil }()",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "S1 mounted omits readonly remount",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "syscall.MS_REMOUNT|syscall.MS_RDONLY|syscall.MS_NOSUID|syscall.MS_NODEV",
    "replace": "syscall.MS_REMOUNT|syscall.MS_NOSUID|syscall.MS_NODEV",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "S1 mounted retains archive descriptor",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "defer input.Close()",
    "replace": "// archive not closed",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "S1 mounted selects wrong launcher",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "return runtimeMount + \"/libexec/bwrap\", tail, nil",
    "replace": "return runtimeMount + \"/other\", tail, nil",
    "expect": "TestRuntimeMountIsReadOnlyBeforeLauncher",
    "runner": "go"
  },
  {
    "name": "S1 mounted minimum tmpfs",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "bytes >= 1<<20",
    "replace": "bytes >= 0",
    "expect": "TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem",
    "runner": "go"
  },
  {
    "name": "S1 mounted maximum tmpfs",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "bytes <= 2<<30",
    "replace": "bytes <= 4<<30",
    "expect": "TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem",
    "runner": "go"
  },
  {
    "name": "S1 mounted aligned tmpfs",
    "file": "carrier/sessiond/runtime_linux_amd64.go",
    "find": "bytes%4096 == 0",
    "replace": "true",
    "expect": "TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem",
    "runner": "go"
  },
  {
    "name": "S1 mounted ignores sealed init",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "s.Runtime != nil && (s.InitImage == nil ||",
    "replace": "s.Runtime != nil && (false ||",
    "expect": "TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem",
    "runner": "go"
  },
  {
    "name": "S1 mounted ignores resources",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "s.InitImage == nil || s.Resources == nil ||",
    "replace": "s.InitImage == nil || false ||",
    "expect": "TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem",
    "runner": "go"
  },
  {
    "name": "S1 mounted ignores launcher path",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "s.Resources == nil || s.Program != \"/libexec/bwrap\"",
    "replace": "s.Resources == nil || false",
    "expect": "TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem",
    "runner": "go"
  },
  {
    "name": "S1 mounted accepts detached budget",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "s.RuntimeBytes != 0 || s.Program == capsuleEntry",
    "replace": "false || s.Program == capsuleEntry",
    "expect": "TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem",
    "runner": "go"
  },
  {
    "name": "S1 mounted accepts reserved entry",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "s.RuntimeBytes != 0 || s.Program == capsuleEntry",
    "replace": "s.RuntimeBytes != 0 || false",
    "expect": "TestRuntimeAdmissionRequiresSealedInitBudgetAndBoundedFilesystem",
    "runner": "go"
  },
  {
    "name": "S1 mounted omits archive handoff",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "command.ExtraFiles = append(command.ExtraFiles, runtimeFile)",
    "replace": "// archive not handed off",
    "expect": "TestRuntimeCapsuleIsReadOnlyAndDelegatesOnlyAssignedSocket",
    "runner": "go"
  },
  {
    "name": "S1 mounted loses admitted identity",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "return a.description, nil",
    "replace": "return Description{}, nil",
    "expect": "TestArchiveDescriptionIsOwnedAndClosesWithArchive",
    "runner": "go"
  },
  {
    "name": "S1 mounted accepts empty search component",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "if value != \"\" {",
    "replace": "if true {",
    "expect": "TestRuntimePackReadsBoundedProgramDependencyMetadata",
    "runner": "go"
  },
  {
    "name": "S1 mounted drops dependency",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "result.needed = append(result.needed, value)",
    "replace": "_ = value",
    "expect": "TestRuntimePackReadsBoundedProgramDependencyMetadata",
    "runner": "go"
  },
  {
    "name": "S1 mounted drops search root",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "result.paths = append(result.paths, strings.Split(value, \":\")...)",
    "replace": "_ = strings.Split(value, \":\")",
    "expect": "TestRuntimePackReadsBoundedProgramDependencyMetadata",
    "runner": "go"
  },
  {
    "name": "S1 mounted ignores dynamic terminator",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "if !terminated {",
    "replace": "if false && !terminated {",
    "expect": "TestRuntimePackReadsBoundedProgramDependencyMetadata",
    "runner": "go"
  },
  {
    "name": "S1 mounted ignores string budget",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "tableSize > 16<<20",
    "replace": "false",
    "expect": "TestRuntimePackReadsBoundedProgramDependencyMetadata",
    "runner": "go"
  },
  {
    "name": "S1 mounted rejects foreign prebuild",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "if le.Uint16(body[18:]) != 62 {\n\t\treturn nil, nil",
    "replace": "if le.Uint16(body[18:]) != 62 {\n\t\treturn nil, errInput",
    "expect": "TestRuntimePackReadsBoundedProgramDependencyMetadata",
    "runner": "go"
  },
  {
    "name": "S1 mounted ignores file collision",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "if previous.SHA256 != sum {",
    "replace": "if false && previous.SHA256 != sum {",
    "expect": "TestRuntimePackRefusesConflictingNamesAndRelativeLookup",
    "runner": "go"
  },
  {
    "name": "S1 mounted ignores canonical filename",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "if !canonical(name) || p.dirs[name] {",
    "replace": "if p.dirs[name] {",
    "expect": "TestRuntimePackRefusesConflictingNamesAndRelativeLookup",
    "runner": "go"
  },
  {
    "name": "S1 mounted permits relative search",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "if !filepath.IsAbs(root) || strings.Contains(root, \"$\") {",
    "replace": "if strings.Contains(root, \"$\") {",
    "expect": "TestRuntimePackRefusesConflictingNamesAndRelativeLookup",
    "runner": "go"
  },
  {
    "name": "S1 mounted makes payload writable",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "permissions := int64(0444)",
    "replace": "permissions := int64(0644)",
    "expect": "TestRuntimePackIsDeterministicAndAdmittedByCapsule",
    "runner": "go"
  },
  {
    "name": "S1 mounted overwrites archive",
    "file": "carrier/cmd/runtime-pack/main.go",
    "find": "f, err := os.OpenFile(output, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)",
    "replace": "f, err := os.OpenFile(output, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)",
    "expect": "TestRuntimePackIsDeterministicAndAdmittedByCapsule",
    "runner": "go"
  },
  {
    "name": "S1 mounted ignores source digest",
    "file": "scripts/static-launcher.py",
    "find": "hashlib.sha256(raw).hexdigest() != SOURCES[name]",
    "replace": "False",
    "expect": "static launcher builder refuses unpinned archives and special source files before extraction",
    "tests": [
      "test/static-launcher.test.ts"
    ]
  },
  {
    "name": "S1 mounted permits dynamic launcher",
    "file": "scripts/static-launcher.py",
    "find": "if 1 not in kinds or 2 in kinds or 3 in kinds:",
    "replace": "if 1 not in kinds:",
    "expect": "static launcher builder rejects a dynamic or malformed program table",
    "tests": [
      "test/static-launcher.test.ts"
    ]
  }
];
