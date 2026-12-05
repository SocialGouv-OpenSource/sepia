// Immutable bootstrap, kernel policy and product admission.
export const mutations = [
  {
    "name": "S1 product digest",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "string(hash.Sum(nil)) != string(expected[:])",
    "replace": "false && string(hash.Sum(nil)) != string(expected[:])",
    "expect": "TestSealedImageRejectsDigestAndSizeMismatch",
    "runner": "go"
  },
  {
    "name": "S1 product static ABI",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "image.Machine != elf.EM_X86_64",
    "replace": "false",
    "expect": "TestSealedImageRejectsWrongABIAndDynamicPrograms",
    "runner": "go"
  },
  {
    "name": "S1 product executable type",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "image.Type != elf.ET_EXEC",
    "replace": "false",
    "expect": "TestSealedImageRejectsWrongABIAndDynamicPrograms",
    "runner": "go"
  },
  {
    "name": "S1 product no interpreter",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "program.Type == elf.PT_INTERP",
    "replace": "false",
    "expect": "TestSealedImageRejectsWrongABIAndDynamicPrograms",
    "runner": "go"
  },
  {
    "name": "S1 product no dynamic table",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "program.Type == elf.PT_DYNAMIC",
    "replace": "false",
    "expect": "TestSealedImageRejectsWrongABIAndDynamicPrograms",
    "runner": "go"
  },
  {
    "name": "S1 product seal installation",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "file.Fd(), 1033, imageSeals",
    "replace": "file.Fd(), 1034, imageSeals",
    "expect": "TestSealedImageRunsTheSnapshotAfterSourceChanges",
    "runner": "go"
  },
  {
    "name": "S1 product exec mode seal",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "const imageSeals = 0x2f",
    "replace": "const imageSeals = 0x0f",
    "expect": "TestSealedImageRejectsWriteResizeAndExecModeChanges",
    "runner": "go"
  },
  {
    "name": "S1 product write seal",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "const imageSeals = 0x2f",
    "replace": "const imageSeals = 0x07",
    "expect": "TestSealedImageRejectsWriteResizeAndExecModeChanges",
    "runner": "go"
  },
  {
    "name": "S1 product explicit environment",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "cmd.Env == nil",
    "replace": "false",
    "expect": "TestSealedImageRequiresExplicitStartEnvironment",
    "runner": "go"
  },
  {
    "name": "S1 product absolute cwd",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "!filepath.IsAbs(cmd.Dir)",
    "replace": "false && !filepath.IsAbs(cmd.Dir)",
    "expect": "TestSealedImageRequiresExplicitStartEnvironment",
    "runner": "go"
  },
  {
    "name": "S1 product bounded descriptors",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "len(cmd.ExtraFiles) > 32",
    "replace": "false",
    "expect": "TestSealedImageRequiresExplicitStartEnvironment",
    "runner": "go"
  },
  {
    "name": "S1 product descriptor slot",
    "file": "carrier/immutable/executable_linux_amd64.go",
    "find": "slot := 3 + len(cmd.ExtraFiles)",
    "replace": "slot := 3",
    "expect": "TestSealedImageHandlesHighExplicitSourceDescriptors",
    "runner": "go"
  },
  {
    "name": "S1 product TSYNC",
    "file": "carrier/workerpolicy/policy_linux_amd64.go",
    "find": "syscall.RawSyscall(317, 1, 1,",
    "replace": "syscall.RawSyscall(317, 1, 0,",
    "expect": "TestWorkerPolicyKeepsFileThreadsAndChildExec",
    "runner": "go"
  },
  {
    "name": "S1 product x32 rejection",
    "file": "carrier/workerpolicy/policy_linux_amd64.go",
    "find": "K: 0x40000000",
    "replace": "K: 0",
    "expect": "TestWorkerPolicyKillsWrongX32ABI",
    "runner": "go"
  },
  {
    "name": "S1 product default deny",
    "file": "carrier/workerpolicy/policy_linux_amd64.go",
    "find": "return append(code, ret(denied))",
    "replace": "return append(code, ret(allow))",
    "expect": "TestWorkerPolicyDeniesNetworkAndNamespaceExpansion",
    "runner": "go"
  },
  {
    "name": "S1 product socket family",
    "file": "carrier/workerpolicy/policy_linux_amd64.go",
    "find": "restrict(41, 16, syscall.AF_UNIX)",
    "replace": "restrict(41, 16, syscall.AF_UNIX, syscall.AF_INET)",
    "expect": "TestWorkerPolicyDeniesNetworkAndNamespaceExpansion",
    "runner": "go"
  },
  {
    "name": "S1 product terminal injection",
    "file": "carrier/workerpolicy/policy_linux_amd64.go",
    "find": "0x5421, 0x802c542a)",
    "replace": "0x5421, 0x802c542a, 0x5412)",
    "expect": "TestWorkerPolicyDeniesNetworkAndNamespaceExpansion",
    "runner": "go"
  },
  {
    "name": "S1 product dumpable control",
    "file": "carrier/workerpolicy/policy_linux_amd64.go",
    "find": "restrict(157, 16, 3, 15, 16, 21, 23, 39)",
    "replace": "restrict(157, 16, 3, 4, 15, 16, 21, 23, 39)",
    "expect": "TestWorkerPolicyDeniesNetworkAndNamespaceExpansion",
    "runner": "go"
  },
  {
    "name": "S1 product clone namespace",
    "file": "carrier/workerpolicy/policy_linux_amd64.go",
    "find": "K: 0x7e020080",
    "replace": "K: 0",
    "expect": "TestWorkerPolicyDeniesNetworkAndNamespaceExpansion",
    "runner": "go"
  },
  {
    "name": "S1 product clone3 fallback",
    "file": "carrier/workerpolicy/policy_linux_amd64.go",
    "find": "ret(0x00050000|uint32(syscall.ENOSYS))",
    "replace": "ret(denied)",
    "expect": "TestWorkerPolicyDeniesNetworkAndNamespaceExpansion",
    "runner": "go"
  },
  {
    "name": "S1 product exclusive init source",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "s.InitImage != nil && s.Init != \"\"",
    "replace": "false && s.InitImage != nil && s.Init != \"\"",
    "expect": "TestWorkerRejectsInvalidSpecBeforeReservation",
    "runner": "go"
  },
  {
    "name": "S1 product native main admission",
    "file": "carrier/main.go",
    "find": "instance.SandboxAdmission(os.LookupEnv(\"SEPIA_SANDBOX\")); err != nil",
    "replace": "instance.SandboxAdmission(os.LookupEnv(\"SEPIA_SANDBOX\")); false && err != nil",
    "expect": "TestSandboxRequiredRefusesBeforeStartupAndReuse",
    "runner": "go"
  },
  {
    "name": "S1 product required admission",
    "file": "carrier/instance/sandbox.go",
    "find": "return Error(\"sandbox.unavailable\", nil)",
    "replace": "return nil",
    "expect": "TestSandboxAdmissionHasNoImplicitFallback",
    "runner": "go"
  },
  {
    "name": "S1 product unknown admission",
    "file": "carrier/instance/sandbox.go",
    "find": "return Error(\"sandbox.selection\", nil)",
    "replace": "return nil",
    "expect": "TestSandboxAdmissionHasNoImplicitFallback",
    "runner": "go"
  },
  {
    "name": "S1 product GUI host admission",
    "file": "gui/sandbox.ts",
    "find": "[host, worker]",
    "replace": "[worker]",
    "expect": "refuses required sandbox in the real GUI before state, listener or launch",
    "tests": [
      "test/sandbox-admission.test.ts"
    ]
  },
  {
    "name": "S1 product GUI worker admission",
    "file": "gui/sandbox.ts",
    "find": "[host, worker]",
    "replace": "[host]",
    "expect": "refuses required sandbox in the real GUI before state, listener or launch",
    "tests": [
      "test/sandbox-admission.test.ts"
    ]
  },
  {
    "name": "S1 product GUI server admission",
    "file": "gui/server.ts",
    "find": "\tsandboxAdmission(process.env, options.env);",
    "replace": "\t// admission omitted",
    "expect": "refuses required sandbox in the real GUI before state, listener or launch",
    "tests": [
      "test/sandbox-admission.test.ts"
    ]
  },
  {
    "name": "S1 product GUI command admission",
    "file": "gui/server.ts",
    "find": "\t\tsandboxAdmission(process.env);",
    "replace": "\t\t// admission omitted",
    "expect": "refuses required sandbox in the GUI command before launcher path inspection",
    "tests": [
      "test/sandbox-admission.test.ts"
    ]
  },
  {
    "name": "S1 product native payload copied",
    "file": "scripts/payload.mjs",
    "find": "if (sessionInit !== undefined) {",
    "replace": "if (false && sessionInit !== undefined) {",
    "expect": "carries the native init by explicit source and replaces its payload tree",
    "tests": [
      "test/payload.test.ts"
    ]
  },
  {
    "name": "S1 product native payload executable",
    "file": "scripts/payload.mjs",
    "find": "chmodSync(native, 0o555);",
    "replace": "chmodSync(native, 0o444);",
    "expect": "carries the native init by explicit source and replaces its payload tree",
    "tests": [
      "test/payload.test.ts"
    ]
  },
  {
    "name": "S1 product fixture omits worker filter",
    "file": "test/fixtures/session-lease/main.go",
    "find": "sessiond.GuestDirectory, \"--seccomp\", \"4\")",
    "replace": "sessiond.GuestDirectory)",
    "expect": "resumes real pi through a held session directory without exposing another history or the controller lock",
    "tests": [
      "test/e2e/session-isolation.e2e.ts"
    ]
  }
];
