export const mutations = [
  {
    "name": "S1 public 1 args.some(x=>typeof x!==\"string\"||x.includes(\"\\0\"))",
    "file": "supervisor/public-start.ts",
    "find": "args.some(x=>typeof x!==\"string\"||x.includes(\"\\0\"))",
    "replace": "false",
    "expect": "strict public invocation accepts only bounded print sessions and GUI words",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 2 Number(args[3])<=65535",
    "file": "supervisor/public-start.ts",
    "find": "Number(args[3])<=65535",
    "replace": "true",
    "expect": "strict public invocation accepts only bounded print sessions and GUI words",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 3 /^(0|[1-9][0-9]{0,4})$/.test(args[3])",
    "file": "supervisor/public-start.ts",
    "find": "/^(0|[1-9][0-9]{0,4})$/.test(args[3])",
    "replace": "true",
    "expect": "strict public invocation accepts only bounded print sessions and GUI words",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 4 args.length===5&&args[0]===\"--mode\"&&args[1]===\"json\"&&args[2]===",
    "file": "supervisor/public-start.ts",
    "find": "args.length===5&&args[0]===\"--mode\"&&args[1]===\"json\"&&args[2]===\"-p\"&&args[3]===\"--\"&&Buffer.byteLength(args[4])<=1<<20",
    "replace": "args.length===5&&args[0]===\"--mode\"&&args[1]===\"json\"&&args[2]===\"-p\"&&args[3]===\"--\"",
    "expect": "strict public invocation accepts only bounded print sessions and GUI words",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 5 sessionNames.holds(\"/session/\"+args[4])",
    "file": "supervisor/public-start.ts",
    "find": "args[3]===\"--session\"&&sessionNames.holds(\"/session/\"+args[4])&&args[5]===\"--\"",
    "replace": "args[3]===\"--session\"&&args[5]===\"--\"",
    "expect": "strict public invocation accepts only bounded print sessions and GUI words",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 5b a print session by a UUID name alone",
    "file": "supervisor/public-start.ts",
    "find": "args[3]===\"--session\"&&sessionNames.holds(\"/session/\"+args[4])&&args[5]===\"--\"",
    "replace": "args[3]===\"--session\"&&/^[a-f0-9-]{36}\\.jsonl$/.test(args[4])&&args[5]===\"--\"",
    "expect": "strict print resumes GUI transcript names through the session mapping",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 6 !exact(c,[\"version\",\"cgroup\",\"projects\",\"provider\"])",
    "file": "supervisor/public-start.ts",
    "find": "!exact(c,[\"version\",\"cgroup\",\"projects\",\"provider\"])",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 7 c.version!==1",
    "file": "supervisor/public-start.ts",
    "find": "c.version!==1",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 8 !absolute(c.cgroup)",
    "file": "supervisor/public-start.ts",
    "find": "!absolute(c.cgroup)",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 9 !c.cgroup.startsWith(\"/sys/fs/cgroup/\")",
    "file": "supervisor/public-start.ts",
    "find": "!c.cgroup.startsWith(\"/sys/fs/cgroup/\")",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 11 c.projects.length>8",
    "file": "supervisor/public-start.ts",
    "find": "c.projects.length>8",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 12 !exact(c.provider,[\"model\",\"credential\"])",
    "file": "supervisor/public-start.ts",
    "find": "!exact(c.provider,[\"model\",\"credential\"])",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 13 !/^[A-Za-z0-9_-]{1,128}$/.test(c.provider.credential)",
    "file": "supervisor/public-start.ts",
    "find": "!/^[A-Za-z0-9_-]{1,128}$/.test(c.provider.credential)",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 14 seen.has(p.path)",
    "file": "supervisor/public-start.ts",
    "find": "seen.has(p.path)",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 15 p.selection.length>4096",
    "file": "supervisor/public-start.ts",
    "find": "p.selection.length>4096",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 16 !seen.has(project)",
    "file": "supervisor/public-start.ts",
    "find": "!seen.has(project)",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 17 p.selection.some((x:unknown)=>typeof x!==\"string\"||!x||isAbsolute",
    "file": "supervisor/public-start.ts",
    "find": "p.selection.some((x:unknown)=>typeof x!==\"string\"||!x||isAbsolute(x)||normalize(x)!==x||x===\"..\"||x.startsWith(\"../\")||/[\\x00-\\x1f\\x7f]/.test(x))",
    "replace": "false",
    "expect": "strict deployment pins finite project selection and never imports host authority into worker configuration",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 public 18 d.DisallowUnknownFields()",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "d.DisallowUnknownFields()",
    "replace": "// unknown fields accepted",
    "expect": "TestBootstrapPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 public 19 d.Decode(new(any)) != io.EOF",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "d.Decode(new(any)) != io.EOF",
    "replace": "false",
    "expect": "TestBootstrapPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 public 20 (len(p.Configuration) == 0 || bytes.Equal(p.Configuration, []byte",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "(len(p.Configuration) == 0 || bytes.Equal(p.Configuration, []byte(\"null\")))",
    "replace": "false",
    "expect": "TestBootstrapPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 public 21 len(p.Args) > 8",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "len(p.Args) > 8",
    "replace": "false",
    "expect": "TestBootstrapPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 public 22 p.InitSize < 1",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "p.InitSize < 1",
    "replace": "false",
    "expect": "TestBootstrapPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 public 23 len(p.InitSHA256) != 64",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "len(p.InitSHA256) != 64",
    "replace": "false",
    "expect": "TestBootstrapPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 public 24 syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS | syscall.CLONE_NEWPI",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS | syscall.CLONE_NEWPID",
    "replace": "syscall.CLONE_NEWUSER | syscall.CLONE_NEWPID",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "S1 public 25 return errors.Join(ctx.Err(), err)",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "return errors.Join(ctx.Err(), err)",
    "replace": "return nil",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "S1 public 26 if syscall.Mount(\"proc\", \"/proc\", \"proc\", syscall.MS_NOSUID|sysca",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "if syscall.Mount(\"proc\", \"/proc\", \"proc\", syscall.MS_NOSUID|syscall.MS_NODEV|syscall.MS_NOEXEC, \"\") != nil {",
    "replace": "if false {",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "S1 public 27 syscall.CloseOnExec(n)",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "syscall.CloseOnExec(n)",
    "replace": "_ = n",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "S1 public 28 []string{\"/lib64\", \"/lib/x86_64-linux-gnu\", \"/usr/lib/x86_64-linu",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "for _, dir := range hostLibraryRoots {",
    "replace": "for _, dir := range []string{} {",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "S1 public 29 exec.Command(\"/mnt/opt/sepia/node\", \"/mnt/opt/sepia/pkg/superviso",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "exec.Command(\"/mnt/opt/sepia/node\", \"/mnt/opt/sepia/pkg/supervisor/public-start.ts\")",
    "replace": "exec.Command(\"/mnt/lib64/ld-linux-x86-64.so.2\", \"/mnt/opt/sepia/node\", \"/mnt/opt/sepia/pkg/supervisor/public-start.ts\")",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "S1 public 30 \tif root.Chmod(\".\", 0555) != nil || syscall.Mount(\"\", \"/mnt\", \"\",",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "\tif root.Chmod(\".\", 0555) != nil || syscall.Mount(\"\", \"/mnt\", \"\", syscall.MS_REMOUNT|syscall.MS_RDONLY|syscall.MS_NOSUID|syscall.MS_NODEV, \"\") != nil {\n\t\treturn 78\n\t}\n\tvar fs syscall.Statfs_t\n\tif syscall.Statfs(\"/mnt\", &fs) != nil || fs.Flags&1 == 0 {\n\t\treturn 78\n\t}",
    "replace": "\t// runtime left writable",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "S1 public 31 host loader policy",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "[]string{\"/etc/ld.so.cache\", \"/etc/ld.so.preload\"}",
    "replace": "[]string{}",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "S1 public 32 no host fallback for missing capsule roots",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "for _, dir := range hostLibraryRoots {",
    "replace": "for _, dir := range hostLibraryRoots {\n if _,err:=os.Stat(\"/mnt\"+dir);os.IsNotExist(err){continue}",
    "expect": "TestBootstrapNeverFallsBackToHostLibraries",
    "runner": "go"
  },
  {
    "name": "S1 public 33 conflicting authenticated libraries refused",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "e != nil || a != b",
    "replace": "e != nil || (a != b && false)",
    "expect": "TestBootstrapLibraryUnionRejectsConflictingCopies",
    "runner": "go"
  },
  {
    "name": "S1 public 34 required dispatch never enters historical startup",
    "file": "carrier/main.go",
    "find": "if os.Getenv(\"SEPIA_SANDBOX\") == \"required\" && strictAvailable {",
    "replace": "if false {",
    "expect": "authenticated public launcher runs strict CLI, resumes it, and serves its GUI catalog",
    "tests": [
      "test/e2e/public-start.e2e.ts"
    ]
  }
,
 {name:"S1 public 35 broad compiled-in loader roots masked",file:"carrier/bootstrap/bootstrap_linux_amd64.go",find:'[...]string{"/lib", "/usr/lib", "/lib64", "/lib/x86_64-linux-gnu", "/usr/lib/x86_64-linux-gnu"}',replace:'[...]string{"/lib64", "/lib/x86_64-linux-gnu", "/usr/lib/x86_64-linux-gnu"}',runner:"go",expect:"TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime"},
 {name:"S1 public 36 reject missing loader diagnostics",file:"scripts/strict-package.mjs",find:"lines.length===0||",replace:"",expect:"strict packaging rejects any unmasked compiled-in loader search path",tests:["test/public-start.test.ts"]},
 {name:"S1 public 37 reject unexpected loader defaults",file:"scripts/strict-package.mjs",find:"!roots.has(match[1])",replace:"false",expect:"strict packaging rejects any unmasked compiled-in loader search path",tests:["test/public-start.test.ts"]}
,
 {name:"S1 public 38 tmpfs budgets authenticated union hard links",file:"carrier/bootstrap/bootstrap_linux_amd64.go",find:"3*p.Runtime.Limits.Entries+32",replace:"p.Runtime.Limits.Entries+32",runner:"go",expect:"TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime"},
  {"name": "A1 strict check private data root", "file": "carrier/strictcheck/strictcheck.go", "find": "if instance.PrivateFolder(data) != nil {", "replace": "if false {", "expect": "TestPreflightReachesEachRefusalAlone", "runner": "go"},
  {"name": "A1 strict check data root visible", "file": "carrier/strictcheck/strictcheck.go", "find": "if !h.Visible(data) {", "replace": "if false {", "expect": "TestPreflightReachesEachRefusalAlone", "runner": "go"},
  {"name": "A1 strict check project visible", "file": "carrier/strictcheck/strictcheck.go", "find": "if !h.Visible(project) {", "replace": "if false {", "expect": "TestPreflightReachesEachRefusalAlone", "runner": "go"},
  {"name": "A1 strict check project missing code", "file": "carrier/strictcheck/strictcheck.go", "find": "return out, ProjectMissing", "replace": "return out, ProjectUnresolved", "expect": "TestPreflightReachesEachRefusalAlone", "runner": "go"},
  {"name": "A1 strict check config missing", "file": "carrier/strictcheck/strictcheck.go", "find": "case errors.Is(err, fs.ErrNotExist):", "replace": "case errors.Is(err, fs.ErrNotExist) && false:", "expect": "TestPreflightReachesEachRefusalAlone", "runner": "go"},
  {"name": "A1 strict check config link", "file": "carrier/strictcheck/strictcheck.go", "find": "case errors.As(err, &refused), errors.Is(err, syscall.ELOOP):", "replace": "case errors.As(err, &refused):", "expect": "TestPreflightReachesEachRefusalAlone", "runner": "go"},
  {"name": "A1 strict check config bound", "file": "carrier/strictcheck/strictcheck.go", "find": "if len(raw) > ConfigLimit {", "replace": "if len(raw) > ConfigLimit+1 {", "expect": "TestPreflightReachesEachRefusalAlone", "runner": "go"},
  {"name": "A1 strict check config read bound", "file": "carrier/strictcheck/strictcheck.go", "find": "io.LimitReader(config, ConfigLimit+1)", "replace": "io.LimitReader(config, ConfigLimit)", "expect": "TestPreflightReachesEachRefusalAlone", "runner": "go"},
  {"name": "A1 strict check receipt", "file": "carrier/strictcheck/strictcheck.go", "find": "if in.Receipt() {", "replace": "if true {", "expect": "TestInspectRefusesABadReceiptAndABadShape", "runner": "go"},
  {"name": "A1 strict check auto cgroup", "file": "carrier/strictcheck/strictcheck.go", "find": "if auto {", "replace": "if !auto {", "expect": "TestInspectDoesNotProbeAnAutomaticCgroup", "runner": "go"},
  {"name": "A1 strict check shape after refusal", "file": "carrier/strictcheck/strictcheck.go", "find": "if !refused {", "replace": "if true {", "expect": "TestInspectStopsAtTheFirstRefusal", "runner": "go"},
  {"name": "A1 strict check not reached", "file": "carrier/strictcheck/strictcheck.go", "find": "if refused {", "replace": "if false {", "expect": "TestInspectStopsAtTheFirstRefusal", "runner": "go"},
  {"name": "A1 strict check verdict", "file": "carrier/strictcheck/strictcheck.go", "find": "if c.Status != Passed && c.Status != Skipped {", "replace": "if c.Status != Passed && c.Status != Skipped && false {", "expect": "TestInspectStopsAtTheFirstRefusal", "runner": "go"},
  {"name": "A1 strict check exact words", "file": "carrier/strictcheck/strictcheck.go", "find": "len(args) == 3 &&", "replace": "", "expect": "TestOnlySelfStrictCheckIsACheck", "runner": "go"},
  {"name": "A1 strict check refusal text", "file": "carrier/strictcheck/strictcheck.go", "find": "instance.Text(language, \"sandbox.unavailable\", nil) + \" \" + ", "replace": "", "expect": "TestReportsAndRefusalsNameNoPath", "runner": "go"},
  {"name": "A1 strict check classify acquires nothing", "file": "carrier/delegation/delegation_linux_amd64.go", "find": "auto = true; return \"\", errClassified", "replace": "return \"\", errClassified", "expect": "TestClassifyReadsTheShapeResolveReadsWithoutAcquiring", "runner": "go"},
  {"name": "A1 strict launch answers check", "file": "carrier/strict_linux_amd64.go", "find": "if strictcheck.CheckCommand(args) {", "replace": "if false {", "expect": "strict check names each pre-bootstrap refusal, writes nothing and matches the launch", "tests": ["test/e2e/public-start.e2e.ts"]},
  {"name": "A1 strict launch typed preflight code", "file": "carrier/strict_linux_amd64.go", "find": "return refuse(code)", "replace": "return refuse(strictcheck.BootstrapFailed)", "expect": "strict check names each pre-bootstrap refusal, writes nothing and matches the launch", "tests": ["test/e2e/public-start.e2e.ts"]},
  {"name": "A1 strict launch schema before delegation", "file": "carrier/strict_linux_amd64.go", "find": "if _, shape := delegation.Classify(raw); shape != nil {", "replace": "if false {", "expect": "strict check names each pre-bootstrap refusal, writes nothing and matches the launch", "tests": ["test/e2e/public-start.e2e.ts"]},
  {"name": "A1 strict launch headless exit", "file": "carrier/strict_linux_amd64.go", "find": "if code := strictcheck.ResultExit(bootstrap.HeadlessExit(err)); code != 0 {", "replace": "if code := strictcheck.ResultExit(bootstrap.HeadlessExit(err)); code == 0 {", "expect": "strict CLI ends with one headless result and its exit status", "tests": ["test/e2e/public-start.e2e.ts"]},
  {"name": "A1 strict launch SIGINT status", "file": "carrier/strictcheck/strictcheck.go", "find": "if received == syscall.SIGINT {", "replace": "if false {", "expect": "TestSignalExitIsTheSignalsStatus", "runner": "go"},
  {"name": "A1 strict launch signal status", "file": "carrier/strict_linux_amd64.go", "find": "interruptedExit := func() int { return int(interrupted.Load()) }", "replace": "interruptedExit := func() int { return 130 }", "expect": "strict CLI ends with one headless result and its exit status", "tests": ["test/e2e/public-start.e2e.ts"]},
  {"name": "A1 deployment version code", "file": "supervisor/public-start.ts", "find": "return deny(\"CONFIG_VERSION\");", "replace": "return deny(\"CONFIG_SHAPE\");", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 deployment cgroup code", "file": "supervisor/public-start.ts", "find": "return deny(\"CONFIG_CGROUP\");", "replace": "return deny(\"CONFIG_SHAPE\");", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 deployment projects code", "file": "supervisor/public-start.ts", "find": "return deny(\"CONFIG_PROJECTS\");", "replace": "return deny(\"CONFIG_SHAPE\");", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 deployment provider code", "file": "supervisor/public-start.ts", "find": "return deny(\"CONFIG_PROVIDER\");", "replace": "return deny(\"CONFIG_SHAPE\");", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 deployment project code", "file": "supervisor/public-start.ts", "find": "return deny(\"CONFIG_PROJECT\");", "replace": "return deny(\"CONFIG_SELECTION\");", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 deployment duplicate code", "file": "supervisor/public-start.ts", "find": "return deny(\"CONFIG_PROJECT_DUPLICATE\");", "replace": "return deny(\"CONFIG_PROJECT\");", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 deployment selection code", "file": "supervisor/public-start.ts", "find": "return deny(\"CONFIG_SELECTION\");", "replace": "return deny(\"CONFIG_PROJECT\");", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 deployment not listed code", "file": "supervisor/public-start.ts", "find": "return deny(\"CONFIG_PROJECT_NOT_LISTED\");", "replace": "return deny(\"CONFIG_PROJECT\");", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 deployment message carries code", "file": "supervisor/public-start.ts", "find": "super(\"SEPIA_BOOTSTRAP_REFUSED: \"+code)", "replace": "super(\"SEPIA_BOOTSTRAP_REFUSED\")", "expect": "strict deployment names a closed refusal code for each defect", "tests": ["test/strict-check.test.ts"]},
  {"name": "A1 host prints deployment code", "file": "supervisor/public-start.ts", "find": "error instanceof DeploymentRefusal?error.message+\"\\n\":", "replace": "", "expect": "the host says only a closed code when it refuses", "tests": ["test/strict-check.test.ts"]},
  {"name": "A2 host returns print exit", "file": "supervisor/public-start.ts", "find": "signal,trailer})).code;", "replace": "signal,trailer})).code*0;", "expect": "strict CLI ends with one headless result and its exit status", "tests": ["test/e2e/public-start.e2e.ts"]},
  {"name": "A2 host exits with print status", "file": "supervisor/public-start.ts", "find": "if(code)process.exitCode=hostExit(code);", "replace": "", "expect": "strict CLI ends with one headless result and its exit status", "tests": ["test/e2e/public-start.e2e.ts"]},
  {"name": "S1 public refusal says why a session is absent", "file": "supervisor/public-start.ts", "find": "\"SEPIA_CONTROLLER_ABSENT: \"+tr(\"console.session.absent\")", "replace": "\"SEPIA_CONTROLLER_ABSENT: \"", "expect": "the host says why it refuses a session that is not there, and nothing else of it", "tests": ["test/public-start.test.ts"]},
  {"name": "A2 carrier result range", "file": "carrier/strictcheck/strictcheck.go", "find": "if internal >= 83 && internal <= 85 {", "replace": "if internal >= 1 && internal <= 85 {", "expect": "TestResultExitMapsOnlyInternalStatusesBack", "runner": "go"},
  {"name": "A2 carrier result mapping", "file": "carrier/strictcheck/strictcheck.go", "find": "return internal - 82", "replace": "return internal", "expect": "TestResultExitMapsOnlyInternalStatusesBack", "runner": "go"},
  {"name": "A2 host records a refusal before the CLI", "file": "supervisor/public-start.ts", "find": "catch(error){trailer?.failed(error,abort.signal);throw error;}", "replace": "catch(error){throw error;}", "expect": "a recognised print invocation refused by the host leaves one refused record", "tests": ["test/strict-check.test.ts"]},
  {"name": "A2 host trailer only for print", "file": "supervisor/public-start.ts", "find": "const trailer=action.mode===\"cli\"?new HeadlessTrailer(output):undefined;", "replace": "const trailer=new HeadlessTrailer(output);", "expect": "a recognised print invocation refused by the host leaves one refused record", "tests": ["test/strict-check.test.ts"]}
];
