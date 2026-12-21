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
    "find": "(request.Operation != \"provision\" && request.Operation != \"run\" && request.Operation != \"manage\" && request.Operation != \"provider\" && request.Operation != \"language\" && request.Operation != \"tasks\" && request.Operation != \"task-review\")",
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
  },
  {"name": "A2 headless block ran no tool", "file": "supervisor/headless-result.ts", "find": "if (record.isError !== true || record.durationMs !== undefined) return false;", "replace": "if (record.isError !== true) return false;", "expect": "headless result counts only calls blocked for want of an approval", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless block reason at the end", "file": "supervisor/headless-result.ts", "find": "part.text.endsWith(HEADLESS_BLOCK_REASON)", "replace": "part.text.includes(HEADLESS_BLOCK_REASON)", "expect": "headless result counts only calls blocked for want of an approval", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless block one text", "file": "supervisor/headless-result.ts", "find": "content.length !== 1", "replace": "content.length < 1", "expect": "headless result counts only calls blocked for want of an approval", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless run restarted", "file": "supervisor/headless-result.ts", "find": "case \"agent_start\": this.state.settled = false; this.state.stopReason = undefined; break;", "replace": "case \"agent_start\": break;", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless run settled", "file": "supervisor/headless-result.ts", "find": "case \"agent_settled\": this.state.settled = true; this.state.aborted = event.aborted === true; break;", "replace": "case \"agent_settled\": break;", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless assistant stop only", "file": "supervisor/headless-result.ts", "find": "if (message?.role === \"assistant\")", "replace": "if (message?.role !== undefined)", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless closed stop reasons", "file": "supervisor/headless-result.ts", "find": "STOP_REASONS.has(message.stopReason)", "replace": "true", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless forged result", "file": "supervisor/headless-result.ts", "find": "case \"sepia_result\": this.state.forged++; break;", "replace": "case \"sepia_result\": break;", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless oversized", "file": "supervisor/headless-result.ts", "find": "if (o.oversized > 0) return \"oversized\";", "replace": "", "expect": "headless result reads oversized records and chunked UTF-8 as a whole stream", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless truncated", "file": "supervisor/headless-result.ts", "find": "if (!o.endsWithLineFeed) return \"truncated\";", "replace": "", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless last byte", "file": "supervisor/headless-result.ts", "find": "this.state.endsWithLineFeed = this.last === 0x0a;", "replace": "this.state.endsWithLineFeed = true;", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless unfinished", "file": "supervisor/headless-result.ts", "find": "if (o.stopReason !== \"stop\" && !MODEL_ERRORS.has(o.stopReason)) return \"unfinished\";", "replace": "", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless blocked status", "file": "supervisor/headless-result.ts", "find": "if (o.blocked > 0) return", "replace": "if (o.blocked > 0 && o.stopReason === \"stop\") return", "expect": "headless result maps a pi JSON stream to a closed status and exit", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless SIGINT exit", "file": "supervisor/headless-result.ts", "find": "return signal === \"SIGINT\" ? 130 : 143;", "replace": "return 143;", "expect": "headless result reports interruption and refusal with their own exits", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless refusal range", "file": "supervisor/headless-result.ts", "find": "ending.exit < 78 || ending.exit > 82 || ", "replace": "", "expect": "headless result reports interruption and refusal with their own exits", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless session name only", "file": "supervisor/headless-result.ts", "find": "return sessionBasename(name) ? name : null;", "replace": "return name;", "expect": "headless result is one trailing line that names no path", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless GUI session name", "file": "supervisor/headless-result.ts", "find": "return sessionBasename(name) ? name : null;", "replace": "return /^[a-f0-9-]{36}\\.jsonl$/.test(name) ? name : null;", "expect": "headless result is one trailing line that names no path", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless own line", "file": "supervisor/headless-result.ts", "find": "(o.endsWithLineFeed ? \"\" : \"\\n\") + ", "replace": "", "expect": "headless result is one trailing line that names no path", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless ended stream", "file": "supervisor/headless-result.ts", "find": "if (this.ended) throw new Error(\"SEPIA_HEADLESS_STREAM_ENDED\");", "replace": "", "expect": "headless result is one trailing line that names no path", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 CLI observes forwarded bytes", "file": "supervisor/cli-start.ts", "find": "child.stdout.on(\"data\",(chunk:Buffer)=>observer.write(chunk));", "replace": "", "expect": "CLI forwards the worker's events unchanged and ends with one headless result", "tests": ["test/session-controller.test.ts"]},
  {"name": "A2 CLI interruption result", "file": "supervisor/cli-start.ts", "find": "if(options.signal?.aborted)return {code:", "replace": "if(false)return {code:", "expect": "CLI rejects a failed native run and aborts even during broker acquisition", "tests": ["test/session-controller.test.ts"]},
  {"name": "A2 CLI SIGINT result", "file": "supervisor/headless-result.ts", "find": "signal.reason === \"SIGINT\" ? \"SIGINT\" : \"SIGTERM\"", "replace": "\"SIGTERM\"", "expect": "headless trailer writes one record whatever ends the invocation", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 CLI refusal result", "file": "supervisor/cli-start.ts", "find": "}catch(error){observer.end();trailer.failed(error,options.signal,observer.observation(),session);throw error;}", "replace": "}catch(error){throw error;}", "expect": "CLI leaves one record on every failure path before or around its worker", "tests": ["test/session-controller.test.ts"]},
  {"name": "A2 CLI exit result", "file": "supervisor/cli-start.ts", "find": "return {code:trailer.end(observer.observation(),{kind:\"exited\"},session),session};", "replace": "return {code:0,session};", "expect": "CLI forwards the worker's events unchanged and ends with one headless result", "tests": ["test/session-controller.test.ts"]},
  {"name": "A2 headless interrupted record says no exit", "file": "supervisor/headless-result.ts", "find": "if (ending.kind === \"interrupted\") return { ...base, status: \"interrupted\" };", "replace": "if (ending.kind === \"interrupted\") return { ...base, status: \"interrupted\", exit: 143 };", "expect": "headless result reports interruption and refusal with their own exits", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless closed refusal codes", "file": "supervisor/headless-result.ts", "find": "!REFUSAL_CODE.test(ending.code)", "replace": "false", "expect": "headless result reports interruption and refusal with their own exits", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless refusal controller code exact", "file": "supervisor/headless-result.ts", "find": "if (/^SEPIA_CONTROLLER_[A-Z]{1,16}$/.test(message))", "replace": "if (message.startsWith(\"SEPIA_CONTROLLER_\"))", "expect": "headless refusal names only a closed code of the failure", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless refusal deployment code", "file": "supervisor/headless-result.ts", "find": "if (deployment) return { kind: \"refused\", exit: 78, code: deployment[1]! };", "replace": "if (false) return { kind: \"refused\", exit: 78, code: deployment![1]! };", "expect": "headless refusal names only a closed code of the failure", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless trailer once", "file": "supervisor/headless-result.ts", "find": "if (this.exit !== undefined) return this.exit;", "replace": "", "expect": "headless trailer writes one record whatever ends the invocation", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless trailer interrupted", "file": "supervisor/headless-result.ts", "find": "if (signal?.aborted) return this.end(o, { kind: \"interrupted\"", "replace": "if (false) return this.end(o, { kind: \"interrupted\"", "expect": "headless trailer writes one record whatever ends the invocation", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 headless internal statuses", "file": "supervisor/headless-result.ts", "find": "return exit >= 1 && exit <= 3 ? 82 + exit : exit;", "replace": "return exit;", "expect": "headless results cross the bootstrap under internal statuses only", "tests": ["test/headless-result.test.ts"]},
  {"name": "A2 CLI interruption whatever the exit", "file": "supervisor/cli-start.ts", "find": "if(options.signal?.aborted)return {code:trailer.failed(", "replace": "if(code!==0&&options.signal?.aborted)return {code:trailer.failed(", "expect": "CLI reports an interruption even when the worker then exits cleanly", "tests": ["test/session-controller.test.ts"]}
];

mutations.push(
{"name": "A2 headless answer belongs to latest attempt", "file": "supervisor/headless-result.ts", "find": "this.state.stopReason = undefined;", "replace": "", "expect": "headless result does not reuse an earlier attempt's answer", "tests": ["test/headless-result.test.ts"]},
{"name": "A2 headless observes aborted settlement", "file": "supervisor/headless-result.ts", "find": "this.state.aborted = event.aborted === true;", "replace": "this.state.aborted = false;", "expect": "headless result refuses success after an aborted settlement", "tests": ["test/headless-result.test.ts"]},
{"name": "A2 headless aborted settlement cannot complete", "file": "supervisor/headless-result.ts", "find": "if (o.aborted || MODEL_ERRORS.has(o.stopReason!))", "replace": "if (MODEL_ERRORS.has(o.stopReason!))", "expect": "headless result refuses success after an aborted settlement", "tests": ["test/headless-result.test.ts"]}
);

mutations.push(
{"name": "A2 CLI a named session is looked at", "file": "supervisor/cli-start.ts", "find": "if(options.session!==undefined){", "replace": "if(false){", "expect": "CLI resumes a session it is given only as a transcript of the project, and never makes one", "tests": ["test/session-controller.test.ts"]},
{"name": "A2 CLI looks for a transcript inside the session directory alone", "file": "supervisor/cli-start.ts", "find": "paths.arguments([\"--session-dir\",paths.sessions,\"--session\",options.session]);", "replace": "", "expect": "CLI resumes a session it is given only as a transcript of the project, and never makes one", "tests": ["test/session-controller.test.ts"]},
{"name": "A2 CLI a named session must stand there", "file": "supervisor/cli-start.ts", "find": "standing===undefined||!standing.isFile()", "replace": "false", "expect": "CLI resumes a session it is given only as a transcript of the project, and never makes one", "tests": ["test/session-controller.test.ts"]},
{"name": "A2 CLI a folder is no transcript", "file": "supervisor/cli-start.ts", "find": "||!standing.isFile()", "replace": "", "expect": "CLI resumes a session it is given only as a transcript of the project, and never makes one", "tests": ["test/session-controller.test.ts"]},
{"name": "A2 CLI a link is no transcript", "file": "supervisor/cli-start.ts", "find": "lstatSync(session,{throwIfNoEntry:false})", "replace": "statSync(session,{throwIfNoEntry:false})", "expect": "CLI resumes a session it is given only as a transcript of the project, and never makes one", "tests": ["test/session-controller.test.ts"]}
);

// The counters the scenario of a resumed GUI session reads (test/e2e/memory.e2e.ts): one of these is
// the defect Sol found on 19 December, a recall counted in the body, where its line end is escaped.
mutations.push(
{"name": "A2 resume request counts no recall", "file": "test/fixtures/resume-request.ts", "find": "texts.split(recallPrefix.trimEnd()).length - 1", "replace": "0", "expect": "the counters of a request see a recall and a note when one is there", "tests": ["test/memory-resume-request.test.ts"]},
{"name": "A2 resume request counts a recall in the body", "file": "test/fixtures/resume-request.ts", "find": "texts.split(recallPrefix.trimEnd()).length - 1", "replace": "body.split(recallPrefix).length - 1", "expect": "the counters of a request see a recall and a note when one is there", "tests": ["test/memory-resume-request.test.ts"]},
{"name": "A2 resume request counts no note", "file": "test/fixtures/resume-request.ts", "find": "texts.split(topic).length - 1", "replace": "0", "expect": "the counters of a request see a recall and a note when one is there", "tests": ["test/memory-resume-request.test.ts"]},
{"name": "A2 resume request reads the user messages alone", "file": "test/fixtures/resume-request.ts", "find": "messages.map((message) => text(message.content)).join(\"\\n\")", "replace": "users.map((message) => text(message.content)).join(\"\\n\")", "expect": "the counters of a request see a recall and a note when one is there", "tests": ["test/memory-resume-request.test.ts"]},
{"name": "A2 resume request reads a prompt beside an image", "file": "test/fixtures/resume-request.ts", "find": "&& kinds(message?.content) === \"text\"", "replace": "", "expect": "the counters of a request see a recall and a note when one is there", "tests": ["test/memory-resume-request.test.ts"]},
{"name": "A2 resume request believes the first prompt", "file": "test/fixtures/resume-request.ts", "find": "alone(users[0], expected[0])", "replace": "true", "expect": "the counters of a request see a recall and a note when one is there", "tests": ["test/memory-resume-request.test.ts"]},
{"name": "A2 resume request believes the last prompt", "file": "test/fixtures/resume-request.ts", "find": "alone(users.at(-1), expected.at(-1))", "replace": "true", "expect": "the counters of a request see a recall and a note when one is there", "tests": ["test/memory-resume-request.test.ts"]}
);

// The same guard by the strict launcher: a mutant of a source the sealed runtime carries, judged
// by a runtime built again with it planted.
mutations.push(
{"name": "A2 CLI a named session must stand there, by the strict launcher", "file": "supervisor/cli-start.ts", "find": "standing===undefined||!standing.isFile()", "replace": "false", "expect": "authenticated public launcher runs strict CLI, resumes it, and serves its GUI catalog", "tests": ["test/e2e/public-start.e2e.ts"]}
);

// The same look under the native admission: the host tells the controller the session was named,
// and the controller requires the transcript in the slot before it allocates a runtime.
const resume = "CLI resumes a session it is given only as a transcript of the project, and never makes one";
mutations.push(
{"name": "A2 CLI tells the controller of a named session", "file": "supervisor/cli-start.ts", "find": "options.language,options.selection,options.session!==undefined);", "replace": "options.language,options.selection);", "expect": resume, "tests": ["test/session-controller.test.ts"]},
{"name": "A2 control carries the resume", "file": "supervisor/session-controller.ts", "find": "resume?{Resume:true}:{}", "replace": "{}", "expect": resume, "tests": ["test/session-controller.test.ts"]},
{"name": "A2 control opens with the resume it is given", "file": "supervisor/session-controller.ts", "find": "language,capturedSelection,resume);", "replace": "language,capturedSelection);", "expect": resume, "tests": ["test/session-controller.test.ts"]},
{"name": "A2 native absent transcript is read", "file": "supervisor/native-session.ts", "find": "if(Buffer.from(\"SEPIA_CONTROLLER_ABSENT\\n\").equals(report.body))return new SessionFailure(\"REFUSED\",\"SEPIA_CONTROLLER_ABSENT\");", "replace": "", "expect": resume, "tests": ["test/session-controller.test.ts"]},
{"name": "A2 native resume is not asked", "file": "carrier/product/control_linux_amd64.go", "find": "if r.Resume {", "replace": "if false {", "expect": "TestControllerResumeNeedsItsTranscriptUnderAdmission", "runner": "go"},
{"name": "A2 native resume needs a regular file", "file": "carrier/product/control_linux_amd64.go", "find": "info, err := root.Lstat(name)\n\tif err != nil || !info.Mode().IsRegular() {", "replace": "info, err := root.Lstat(name)\n\tif err != nil || info.Mode().IsRegular() {", "expect": "TestControllerResumeNeedsItsTranscriptUnderAdmission", "runner": "go"},
{"name": "A2 native resume follows no link", "file": "carrier/product/control_linux_amd64.go", "find": "root.Lstat(name)", "replace": "root.Stat(name)", "expect": "TestControllerResumeNeedsItsTranscriptUnderAdmission", "runner": "go"},
{"name": "A2 native resume needs one session", "file": "carrier/product/control_linux_amd64.go", "find": "if count != 1 || !inSession", "replace": "if count < 1 || !inSession", "expect": "TestControllerResumeNeedsItsTranscriptUnderAdmission", "runner": "go"},
{"name": "A2 native resume reads no word after the prompt separator", "file": "carrier/product/control_linux_amd64.go", "find": "if at := slices.Index(args, \"--\"); at >= 0 {", "replace": "if at := slices.Index(args, \"--\"); at >= 0 && false {", "expect": "TestControllerResumeNeedsItsTranscriptUnderAdmission", "runner": "go"},
{"name": "A2 native absent transcript keeps its code", "file": "carrier/product/control_linux_amd64.go", "find": "case errors.Is(err, ErrAbsent):\n\t\treturn \"SEPIA_CONTROLLER_ABSENT\"", "replace": "case errors.Is(err, ErrAbsent) && false:\n\t\treturn \"SEPIA_CONTROLLER_ABSENT\"", "expect": "TestControllerResumeNeedsItsTranscriptUnderAdmission", "runner": "go"}
);
