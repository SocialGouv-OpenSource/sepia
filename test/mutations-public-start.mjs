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
    "name": "S1 public 5 /^[a-f0-9-]{36}\\.jsonl$/.test(args[4])",
    "file": "supervisor/public-start.ts",
    "find": "/^[a-f0-9-]{36}\\.jsonl$/.test(args[4])",
    "replace": "true",
    "expect": "strict public invocation accepts only bounded print sessions and GUI words",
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
 {name:"S1 public 38 tmpfs budgets authenticated union hard links",file:"carrier/bootstrap/bootstrap_linux_amd64.go",find:"3*p.Runtime.Limits.Entries+32",replace:"p.Runtime.Limits.Entries+32",runner:"go",expect:"TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime"}
];
