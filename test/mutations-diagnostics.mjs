export const mutations = [
  {
    "name": "S1 diagnostics buffer bound",
    "file": "supervisor/native-session.ts",
    "find": "state.body.length+chunk.length>64",
    "replace": "state.body.length+chunk.length>65536",
    "expect": "private native diagnostic buffering stays bounded under a noisy helper",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics failure exit",
    "file": "supervisor/native-session.ts",
    "find": "exit===78",
    "replace": "true",
    "expect": "private native diagnostics are bounded closed frames tied to failure exit",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics private EOF",
    "file": "supervisor/native-session.ts",
    "find": "report?.ended",
    "replace": "report!==undefined",
    "expect": "private diagnostic classification waits for EOF",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics sticky overflow",
    "file": "supervisor/native-session.ts",
    "find": "state.invalid=true;state.body=Buffer.alloc(0)",
    "replace": "state.invalid=false;state.body=Buffer.alloc(0)",
    "expect": "private native diagnostic buffering stays bounded under a noisy helper",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics exact frame",
    "file": "supervisor/native-session.ts",
    "find": "report.body.equals(",
    "replace": "report.body.includes(",
    "expect": "private native diagnostics are bounded closed frames tied to failure exit",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics public CAPACITY",
    "file": "supervisor/native-session.ts",
    "find": "CAPACITY:{exit:79",
    "replace": "CAPACITY:{exit:78",
    "expect": "admission presentation has fixed stable public codes",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics public BUSY",
    "file": "supervisor/native-session.ts",
    "find": "BUSY:{exit:80",
    "replace": "BUSY:{exit:78",
    "expect": "admission presentation has fixed stable public codes",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics public RECOVERY",
    "file": "supervisor/native-session.ts",
    "find": "RECOVERY:{exit:81",
    "replace": "RECOVERY:{exit:78",
    "expect": "admission presentation has fixed stable public codes",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics typed origin",
    "file": "supervisor/native-session.ts",
    "find": "error instanceof SessionFailure",
    "replace": "true",
    "expect": "admission presentation has fixed stable public codes",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics GUI broker mapping",
    "file": "supervisor/session-controller.ts",
    "find": "if(detail)throw new GuiError(detail.status,detail.code);",
    "replace": "",
    "expect": "GUI launch maps a busy broker to a public conflict without revoking its active owner",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics GUI private admission",
    "file": "gui/child.ts",
    "find": "if(diagnostic)this.admissionError=new GuiError(diagnostic.status,diagnostic.code);",
    "replace": "",
    "expect": "GUI handshake preserves native admission codes without exposing child text",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics GUI handshake reason",
    "file": "gui/child.ts",
    "find": "if(this.admissionError)return this.admissionError;",
    "replace": "",
    "expect": "GUI handshake preserves native admission codes without exposing child text",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics native pipe",
    "file": "carrier/cmd/session-controller/main_linux_amd64.go",
    "find": "fmt.Fprintln(diagnostic, product.ControlCode(err))",
    "replace": "fmt.Fprintln(os.Stderr, product.ControlCode(err))",
    "expect": "real native controller reports finite capacity through its private descriptor",
    "tests": [
      "test/native-controller.test.ts"
    ]
  },
  {
    "name": "S1 diagnostics quota kind",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "errors.Is(err, transcriptstore.ErrQuota)",
    "replace": "false",
    "expect": "TestControllerReturnsOnlyFixedFailureCodes",
    "runner": "go"
  },
  {
    "name": "S1 diagnostics staging kind",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "errors.Is(err, transcriptstore.ErrRecovery)",
    "replace": "false",
    "expect": "TestControllerReturnsOnlyFixedFailureCodes",
    "runner": "go"
  },
  {
    "name": "S1 diagnostics reserved staging",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if _, err := root.Lstat(\".pending-transcript\"); err == nil {\n\t\treturn nil, ErrRecovery",
    "replace": "if _, err := root.Lstat(\".pending-transcript\"); err == nil {\n\t\treturn nil, ErrUnsafe",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 diagnostics lower exit",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "exit.ExitCode() >= 79",
    "replace": "exit.ExitCode() >= 78",
    "expect": "TestBootstrapKeepsOnlyAuthenticatedAdmissionExitStatuses",
    "runner": "go"
  },
  {
    "name": "S1 diagnostics upper exit",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "exit.ExitCode() <= 82",
    "replace": "exit.ExitCode() <= 83",
    "expect": "TestBootstrapKeepsOnlyAuthenticatedAdmissionExitStatuses",
    "runner": "go"
  },
  {
    "name": "S1 diagnostics bootstrap propagation",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "if code := FailureExit(err); code != 0 {",
    "replace": "if code := FailureExit(err); code == 0 {",
    "expect": "authenticated public launcher runs strict CLI, resumes it, and serves its GUI catalog",
    "tests": [
      "test/e2e/public-start.e2e.ts"
    ]
  },
  {
    "name": "S1 diagnostics carrier propagation",
    "file": "carrier/strict_linux_amd64.go",
    "find": "if code := bootstrap.FailureExit(err); code != 0 {",
    "replace": "if code := bootstrap.FailureExit(err); code == 0 {",
    "expect": "authenticated public launcher runs strict CLI, resumes it, and serves its GUI catalog",
    "tests": [
      "test/e2e/public-start.e2e.ts"
    ]
  },
  {"name": "S1 diagnostics bootstrap spurious refusal", "file": "carrier/bootstrap/bootstrap_linux_amd64.go", "find": "return code != 0 && (code < 79 || code > 82) && !resultStatus(code)", "replace": "return code != 0 && !resultStatus(code)", "expect": "TestBootstrapPassesOnlyItsHostsStatuses", "runner": "go"},
  {"name": "A2 bootstrap headless range", "file": "carrier/bootstrap/bootstrap_linux_amd64.go", "find": "func resultStatus(code int) bool { return code >= 83 && code <= 85 }", "replace": "func resultStatus(code int) bool { return code >= 1 && code <= 85 }", "expect": "TestHeadlessExitAdmitsOnlyResultStatuses", "runner": "go"},
  {"name": "A2 bootstrap init passes headless exit", "file": "carrier/bootstrap/bootstrap_linux_amd64.go", "find": "if code := HeadlessExit(err); code != 0 {", "replace": "if code := HeadlessExit(err); code == 0 {", "expect": "TestBootstrapPassesOnlyItsHostsStatuses", "runner": "go"},
  {"name": "A2 bootstrap headless exit is no bootstrap failure", "file": "carrier/bootstrap/bootstrap_linux_amd64.go", "find": " && !resultStatus(code)", "replace": "", "expect": "TestBootstrapPassesOnlyItsHostsStatuses", "runner": "go"},
  {"name": "A2 bootstrap init reads its host's status", "file": "carrier/bootstrap/bootstrap_linux_amd64.go", "find": "return HostStatus(err, ctx.Err() != nil)", "replace": "return HostStatus(err, true)", "expect": "strict CLI ends with one headless result and its exit status", "tests": ["test/e2e/public-start.e2e.ts"]}
];
