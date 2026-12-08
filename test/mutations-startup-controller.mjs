export const mutations = [
  {
    "name": "S1 startup 1 decoder.DisallowUnknownFields()",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "decoder.DisallowUnknownFields()",
    "replace": "// unknown accepted",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 startup 2 err != io.EOF",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "err != io.EOF",
    "replace": "false",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 startup 3 request.Version != 1",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "request.Version != 1",
    "replace": "false",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 startup 4 (request.Operation != \"provision\" && request.Operation != \"run\")",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "(request.Operation != \"provision\" && request.Operation != \"run\" && request.Operation != \"manage\" && request.Operation != \"provider\" && request.Operation != \"language\")",
    "replace": "false",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 startup 5 len(request.Selection) > 4096",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "len(request.Selection) > 4096",
    "replace": "false",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 startup 6 len(request.Args) > 128",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "len(request.Args) > 128",
    "replace": "false",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 startup 7 len(request.Settings) > 1<<20",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "len(request.Settings) > 1<<20",
    "replace": "false",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 startup 8 len(request.Models) > 256<<10",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "len(request.Models) > 256<<10",
    "replace": "false",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 startup 9 fd, 1033, 15",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "fd, 1033, 15",
    "replace": "fd, 1033, 0",
    "expect": "TestControllerPublicConfigIsAnonymousAndSealed",
    "runner": "go"
  },
  {
    "name": "S1 startup 10 f.Chmod(0400)",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "f.Chmod(0400)",
    "replace": "f.Chmod(0500)",
    "expect": "TestControllerPublicConfigIsAnonymousAndSealed",
    "runner": "go"
  },
  {
    "name": "S1 startup 11 filepath.IsAbs(name)",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "filepath.IsAbs(name)",
    "replace": "true",
    "expect": "TestControllerRejectsNoncanonicalInputs",
    "runner": "go"
  },
  {
    "name": "S1 startup 12 filepath.Clean(name) == name",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "filepath.Clean(name) == name",
    "replace": "true",
    "expect": "TestControllerRejectsNoncanonicalInputs",
    "runner": "go"
  },
  {
    "name": "S1 startup 13 name != \"/\"",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "name != \"/\"",
    "replace": "true",
    "expect": "TestControllerRejectsNoncanonicalInputs",
    "runner": "go"
  },
  {
    "name": "S1 startup 14 !strings.ContainsAny(name, \"\\x00\\r\\n\")",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "!strings.ContainsAny(name, \"\\x00\\r\\n\")",
    "replace": "(!strings.ContainsAny(name, \"\\x00\\r\\n\") || true)",
    "expect": "TestControllerRejectsNoncanonicalInputs",
    "runner": "go"
  },
  {
    "name": "S1 startup 15 a.Size <= 0",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "a.Size <= 0",
    "replace": "false",
    "expect": "TestControllerRejectsNoncanonicalInputs",
    "runner": "go"
  },
  {
    "name": "S1 startup 16 a.Size > 1<<30",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "a.Size > 1<<30",
    "replace": "false",
    "expect": "TestControllerRejectsNoncanonicalInputs",
    "runner": "go"
  },
  {
    "name": "S1 startup 17 len(bytes) != 32",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "len(bytes) != 32",
    "replace": "false",
    "expect": "TestControllerRejectsNoncanonicalInputs",
    "runner": "go"
  },
  {
    "name": "S1 startup 18 if err := ctx.Err(); err != nil {",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "if err := ctx.Err(); err != nil {",
    "replace": "if err := ctx.Err(); false {",
    "expect": "TestControllerProvisionsCatalogAndRevalidatesSource",
    "runner": "go"
  },
  {
    "name": "S1 startup 19 filepath.Join(r.Vault, \"slots\", r.ID, \"data\")",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "filepath.Join(r.Vault, \"slots\", r.ID, \"data\")",
    "replace": "filepath.Join(r.Vault, \"slots\", r.ID, \"foreign\")",
    "expect": "TestControllerProvisionsCatalogAndRevalidatesSource",
    "runner": "go"
  },
  {
    "name": "S1 startup 20 ||authorities.length<1",
    "file": "supervisor/session-controller.ts",
    "find": "||authorities.length<1",
    "replace": "",
    "expect": "controller preparation rejects forged bindings, duplicate slots and malformed replies",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 21 ||slots.has(r.Vault+\"/\"+r.ID)",
    "file": "supervisor/session-controller.ts",
    "find": "||slots.has(r.Vault+\"/\"+r.ID)",
    "replace": "",
    "expect": "controller preparation rejects forged bindings, duplicate slots and malformed replies",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 22 ||binding.version!==1",
    "file": "supervisor/session-controller.ts",
    "find": "||binding.version!==1",
    "replace": "",
    "expect": "controller preparation rejects forged bindings, duplicate slots and malformed replies",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 23 ||binding.id!==r.ID",
    "file": "supervisor/session-controller.ts",
    "find": "||binding.id!==r.ID",
    "replace": "",
    "expect": "controller preparation rejects forged bindings, duplicate slots and malformed replies",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 24 ||binding.project!==r.Project",
    "file": "supervisor/session-controller.ts",
    "find": "||binding.project!==r.Project",
    "replace": "",
    "expect": "controller preparation rejects forged bindings, duplicate slots and malformed replies",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 25 ||binding.sessions!==paths.sessions",
    "file": "supervisor/session-controller.ts",
    "find": "||binding.sessions!==paths.sessions",
    "replace": "",
    "expect": "controller preparation rejects forged bindings, duplicate slots and malformed replies",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 26 ||Object.keys(binding).sort().join(\",\")!==\"id,project,sessions,versi",
    "file": "supervisor/session-controller.ts",
    "find": "||Object.keys(binding).sort().join(\",\")!==\"id,project,sessions,version\"",
    "replace": "",
    "expect": "controller preparation rejects forged bindings, duplicate slots and malformed replies",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 27 code!==0||bytes>16384",
    "file": "supervisor/session-controller.ts",
    "find": "if(code!==0)throw nativeFailure(child,code);",
    "replace": "",
    "expect": "controller preparation rejects forged bindings, duplicate slots and malformed replies",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 28 ||authorities.length>64",
    "file": "supervisor/session-controller.ts",
    "find": "||authorities.length>64",
    "replace": "",
    "expect": "controller refuses invalid host authorities before provisioning",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 29 r.Version!==1||",
    "file": "supervisor/session-controller.ts",
    "find": "r.Version!==1||",
    "replace": "",
    "expect": "controller refuses invalid host authorities before provisioning",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 30 !pathOK(r.Project)||",
    "file": "supervisor/session-controller.ts",
    "find": "!pathOK(r.Project)||",
    "replace": "",
    "expect": "controller refuses invalid host authorities before provisioning",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 31 !pathOK(r.Vault)||",
    "file": "supervisor/session-controller.ts",
    "find": "!pathOK(r.Vault)||",
    "replace": "",
    "expect": "controller refuses invalid host authorities before provisioning",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 32 !/^[-_A-Za-z0-9]{16,64}$/.test(r.ID)||",
    "file": "supervisor/session-controller.ts",
    "find": "!/^[-_A-Za-z0-9]{16,64}$/.test(r.ID)||",
    "replace": "",
    "expect": "controller refuses invalid host authorities before provisioning",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 33 JSON.parse(JSON.stringify(a.request)) as NativeRequest",
    "file": "supervisor/session-controller.ts",
    "find": "JSON.parse(JSON.stringify(a.request)) as NativeRequest",
    "replace": "a.request",
    "expect": "prepared controller snapshots authority and maps only its own session tuple",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 34 if(language!==\"en\"&&language!==\"fr\")",
    "file": "supervisor/session-controller.ts",
    "find": "if(language!==\"en\"&&language!==\"fr\")",
    "replace": "if(false)",
    "expect": "prepared controller snapshots authority and maps only its own session tuple",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 35 words.length!==3||words[0]!==\"--mode\"||!((words[1]===\"rpc\"&&words[2]",
    "file": "supervisor/session-controller.ts",
    "find": "words.length!==3||words[0]!==\"--mode\"||!((words[1]===\"rpc\"&&words[2]===\"--no-mcp\")||(words[1]===\"json\"&&words[2]===\"-p\"))",
    "replace": "false",
    "expect": "prepared controller snapshots authority and maps only its own session tuple",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 36 if(args.length!==7||args[0]!==\"--mode\"||args[1]!==\"rpc\"||args[2]!==\"",
    "file": "supervisor/session-controller.ts",
    "find": "if(args.length!==7||args[0]!==\"--mode\"||args[1]!==\"rpc\"||args[2]!==\"--no-mcp\")",
    "replace": "if(false)",
    "expect": "prepared controller snapshots authority and maps only its own session tuple",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 37 authority.models.revoke();throw error;",
    "file": "supervisor/session-controller.ts",
    "find": "authority.models.revoke();throw error;",
    "replace": "throw error;",
    "expect": "controller revokes a broker when its directory cannot be used",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 38 if(!pathOK(authority.directory))",
    "file": "supervisor/session-controller.ts",
    "find": "if(!pathOK(authority.directory)||authority.catalog!==undefined&&(typeof authority.catalog!==\"string\"||!/^[a-f0-9]{64}$/.test(authority.catalog)))",
    "replace": "if(false)",
    "expect": "controller revokes a broker when its directory cannot be used",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 39 env: {}",
    "file": "supervisor/native-session.ts",
    "find": "env: {}",
    "replace": "env: process.env",
    "expect": "native transport clears ambient Node configuration and keeps private data out of argv",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 40 control.length > 2 << 20",
    "file": "supervisor/native-session.ts",
    "find": "control.length > 2 << 20",
    "replace": "false",
    "expect": "native transport clears ambient Node configuration and keeps private data out of argv",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 41 packet.Args.push(\"--\",options.prompt)",
    "file": "supervisor/cli-start.ts",
    "find": "packet.Args.push(\"--\",options.prompt)",
    "replace": "packet.Args.push(options.prompt)",
    "expect": "CLI places prompt after the owned tuple and preserves failure and cancellation",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 42 if(code!==0)",
    "file": "supervisor/cli-start.ts",
    "find": "if(code!==0)",
    "replace": "if(false)",
    "expect": "CLI rejects a failed native run and aborts even during broker acquisition",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 43 if(options.signal?.aborted)stop();",
    "file": "supervisor/cli-start.ts",
    "find": "if(options.signal?.aborted)stop();",
    "replace": "",
    "expect": "CLI rejects a failed native run and aborts even during broker acquisition",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 44 Buffer.byteLength(options.prompt)>1<<20",
    "file": "supervisor/cli-start.ts",
    "find": "Buffer.byteLength(options.prompt)>1<<20",
    "replace": "false",
    "expect": "CLI rejects a failed native run and aborts even during broker acquisition",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 45 if (!paths.holds(file))",
    "file": "gui/sessions.ts",
    "find": "if (!paths.holds(file))",
    "replace": "if (false)",
    "expect": "GUI holds only mapped external sessions and keeps their ownership exclusive",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup 46 sessionInit === undefined || transcriptClient === undefined",
    "file": "scripts/payload.mjs",
    "find": "sessionInit === undefined || transcriptClient === undefined",
    "replace": "sessionInit === undefined",
    "expect": "carries the native init by explicit source and replaces its payload tree",
    "tests": [
      "test/payload.test.ts"
    ]
  },
  {
    "name": "S1 startup 47 chmodSync(controller,0o555);",
    "file": "scripts/payload.mjs",
    "find": "chmodSync(controller,0o555);",
    "replace": "chmodSync(controller,0o444);",
    "expect": "carries the native init by explicit source and replaces its payload tree",
    "tests": [
      "test/payload.test.ts"
    ]
  },
  {
    "name": "S1 startup 48 cpSync(realpathSync(sessionController),controller);",
    "file": "scripts/payload.mjs",
    "find": "cpSync(realpathSync(sessionController),controller);",
    "replace": "cpSync(realpathSync(sessionInit),controller);",
    "expect": "carries the native init by explicit source and replaces its payload tree",
    "tests": [
      "test/payload.test.ts"
    ]
  },
  {
    "name": "S1 startup 49 for (const project of options.controller?.projects() ?? []) await fo",
    "file": "gui/server.ts",
    "find": "for (const project of options.controller?.projects() ?? []) await folders.addReal(project, { confirmed: true });",
    "replace": "",
    "expect": "real GUI startup and CLI share the provisioned catalog and refuse historical fallback",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 startup 50 if (paths) dir = paths.sessions;",
    "file": "gui/server.ts",
    "find": "if (paths) dir = paths.sessions;",
    "replace": "",
    "expect": "real GUI startup and CLI share the provisioned catalog and refuse historical fallback",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 startup 51 options.controller ? options.controller.gui(folder.path, language ??",
    "file": "gui/server.ts",
    "find": "preparedLaunch ? ()=>{if(used)throw new GuiError(409,\"sandbox.operation\");used=true;return preparedLaunch!;} : options.launch ?? checkoutLaunch",
    "replace": "options.launch ?? checkoutLaunch",
    "expect": "real GUI startup and CLI share the provisioned catalog and refuse historical fallback",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 startup 52 if (options.controller) throw new GuiError(409, \"sandbox.project\");",
    "file": "gui/server.ts",
    "find": "if (options.controller) throw new GuiError(409, \"sandbox.project\");",
    "replace": "",
    "expect": "real GUI startup and CLI share the provisioned catalog and refuse historical fallback",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 startup 53 if (options.controller && (route === \"/api/sessions/measure\"",
    "file": "gui/server.ts",
    "find": "if (options.controller && (route === \"/api/sessions/measure\"",
    "replace": "if (false && (route === \"/api/sessions/measure\"",
    "expect": "real GUI startup and CLI share the provisioned catalog and refuse historical fallback",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 startup 54 owner.Read(b[:]); cancel()",
    "file": "carrier/cmd/session-controller/main_linux_amd64.go",
    "find": "owner.Read(b[:]); cancel()",
    "replace": "owner.Read(b[:]); /* no cancellation */",
    "expect": "native controller owner loss cancels the real worker before releasing its slot",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 startup cancelled native success",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "if err == nil {\n\t\terr = ctx.Err()\n\t}",
    "replace": "",
    "expect": "native controller owner loss cancels the real worker before releasing its slot",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 startup packet byte bound",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "len(data) > 2<<20",
    "replace": "false",
    "runner": "go",
    "expect": "TestControllerPacketIsBoundedAndClosed"
  },
  {
    "name": "S1 startup execution limit ignored",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "Limit: time.Duration(r.LimitMS) * time.Millisecond",
    "replace": "Limit: 60*time.Second",
    "expect": "native controller deadline cancels the real worker before releasing its slot",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 startup split UTF-8 binding",
    "file": "supervisor/session-controller.ts",
    "find": "Buffer.concat(output).toString(\"utf8\")",
    "replace": "output.map(chunk=>chunk.toString(\"utf8\")).join(\"\")",
    "expect": "controller preserves UTF-8 catalog bindings across transport chunks",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup argv guard",
    "file": "carrier/cmd/session-controller/main_linux_amd64.go",
    "find": "len(os.Args) != 1",
    "replace": "false",
    "expect": "native controller rejects argv and incomplete control transports",
    "tests": [
      "test/native-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup packet deadline",
    "file": "carrier/cmd/session-controller/main_linux_amd64.go",
    "find": "5*time.Second",
    "replace": "50*time.Second",
    "expect": "native controller rejects argv and incomplete control transports",
    "tests": [
      "test/native-controller.test.ts"
    ]
  },
  {
    "name": "S1 startup pipe transport",
    "file": "carrier/cmd/session-controller/main_linux_amd64.go",
    "find": "info.Mode()&os.ModeSocket == 0 && info.Mode()&os.ModeNamedPipe == 0",
    "replace": "(info.Mode()&os.ModeSocket == 0 && info.Mode()&os.ModeNamedPipe == 0) && false",
    "expect": "native controller rejects argv and incomplete control transports",
    "tests": [
      "test/native-controller.test.ts"
    ]
  }
];
