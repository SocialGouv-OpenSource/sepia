/** Guards of the local GUI, each paired with the test that observes its removal. */
export const guiMutations = [
	{
		name: "GUI preview survives a settled turn without a final message",
		file: "gui/server.ts",
		find: '|| record.type === "agent_settled" ||',
		replace: '||',
		expect: "replays a streamed assistant preview and retains only the authoritative final",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI preview ignores the UTF-8 byte cap",
		file: "gui/assistant-preview.ts",
		find: 'if (added > available) {',
		replace: 'if (false) {',
		expect: "bounds the preview by UTF-8 bytes including a pair split across updates",
		tests: ["test/gui-preview.test.ts"],
	},
	{
		name: "GUI preview ignores the block cap",
		file: "gui/assistant-preview.ts",
		find: 'if (index >= MAX_BLOCKS) { this.limit = "truncated"; return true; }',
		replace: '',
		expect: "caps the block index without allocating sparse preview entries",
		tests: ["test/gui-preview.test.ts"],
	},
	{
		name: "GUI preview is absent on reconnect",
		file: "gui/server.ts",
		find: 'active: thread.preview.snapshot(),',
		replace: '',
		expect: "replays a streamed assistant preview and retains only the authoritative final",
		tests: ["test/gui-limits.test.ts"],
	},
{
  "name": "GUI integration: smoke uses host Node",
  "file": "scripts/payload.mjs",
  "find": "const gui = spawnSync(path.join(tree, \"node\"),",
  "replace": "const gui = spawnSync(process.execPath,",
  "expect": "imports the GUI with the assembled Node and only the named smoke environment",
  "tests": [
    "test/gui-payload.test.ts"
  ]
},
{
  "name": "GUI integration: smoke inherits the host environment",
  "file": "scripts/payload.mjs",
  "find": "cwd: scratch, env: { PATH: \"/usr/bin:/bin\", HOME: scratch, TMPDIR: scratch, LANG: \"C.UTF-8\", PI_OFFLINE: \"1\", XDG_DATA_HOME: scratch },",
  "replace": "cwd: scratch, env: process.env,",
  "expect": "imports the GUI with the assembled Node and only the named smoke environment",
  "tests": [
    "test/gui-payload.test.ts"
  ]
},
{
  "name": "GUI integration: build omits the GUI import",
  "file": "scripts/payload.mjs",
  "find": "\t\tcheckGui(tree, scratch, timeout);",
  "replace": "",
  "expect": "refuses a GUI the assembled Node cannot import before starting pi",
  "tests": [
    "test/pi-store.test.ts"
  ]
},
{
  "name": "GUI integration: reconnection loses exit status",
  "file": "gui/page/app.js",
  "find": "if (record.exited) putText($(\"connection\"), childExitText(record.code, record.signal));",
  "replace": "",
  "expect": "shows the child status and disables prompts on exit and reconnection",
  "tests": [
    "test/gui-page.test.ts"
  ]
},
{
  "name": "GUI integration: live exit loses numeric status",
  "file": "gui/page/app.js",
  "find": "if (record.type === \"child_exit\") { enabled(false); $(\"end\").disabled = false; putText($(\"connection\"), childExitText(record.code, record.signal)); return; }",
  "replace": "if (record.type === \"child_exit\") { enabled(false); $(\"end\").disabled = false; putText($(\"connection\"), \"Terminé.\"); return; }",
  "expect": "shows the child status and disables prompts on exit and reconnection",
  "tests": [
    "test/gui-page.test.ts"
  ]
},
{
  "name": "GUI integration: late output revives consent",
  "file": "gui/child.ts",
  "find": "private record(record: RecordData): void {\n\t\tif (this.exited) return;",
  "replace": "private record(record: RecordData): void {",
  "expect": "shows no question a child writes once its thread has ended on an error, while the process still runs",
  "tests": [
    "test/gui-lifecycle.test.ts"
  ]
},
	{
	  "name": "GUI integration: system mode is accepted",
	  "file": "carrier/gui.go",
	  "find": "if chosen.selectsSystem() {",
	  "replace": "if false {",
	  "expect": "TestGuiArgumentsBeforeStartup",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: port exceeds 65535",
	  "file": "carrier/gui.go",
	  "find": "strconv.ParseUint(words[2], 10, 16)",
	  "replace": "strconv.ParseUint(words[2], 10, 32)",
	  "expect": "TestGuiArgumentsBeforeStartup",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: dispatch goes to self",
	  "file": "carrier/main.go",
	  "find": "if guiCommand(chosen) {\n\t\tif _, err := guiPort(chosen);",
	  "replace": "if false {\n\t\tif _, err := guiPort(chosen);",
	  "expect": "TestGuiArgumentsBeforeStartup",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: server uses PATH node",
	  "file": "carrier/gui.go",
	  "find": "program := storeNode(store)",
	  "replace": "program := \"node\"",
	  "expect": "TestGuiExecAndDirectoryHold",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: server uses pi launcher",
	  "file": "carrier/gui.go",
	  "find": "filepath.Join(storePackage(store), \"gui\", \"server.ts\")",
	  "replace": "storeLauncher(store)",
	  "expect": "TestGuiExecAndDirectoryHold",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: package argument is omitted",
	  "file": "carrier/gui.go",
	  "find": "\"--package-root\", storePackage(store),",
	  "replace": "",
	  "expect": "TestGuiExecAndDirectoryHold",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: launcher comes from argv zero",
	  "file": "carrier/gui.go",
	  "find": "launcher, err := os.Executable()",
	  "replace": "launcher, err := os.Args[0], error(nil)",
	  "expect": "TestGuiExecAndDirectoryHold",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: server loses its hold",
	  "file": "carrier/gui.go",
	  "find": "if err := hold.keepAcrossExec(); err != nil {",
	  "replace": "if err := error(nil); err != nil {",
	  "expect": "TestGuiExecAndDirectoryHold",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: server keeps unsafe environment",
	  "file": "carrier/gui.go",
	  "find": "environment(data, store, os.Environ())",
	  "replace": "os.Environ()",
	  "expect": "TestGuiExecAndDirectoryHold",
	  "runner": "go"
	},
	{
	  "name": "GUI integration: GUI is not carried",
	  "file": "scripts/payload.mjs",
	  "find": "\"config\", \"gui\", \"package.json\"",
	  "replace": "\"config\", \"package.json\"",
	  "expect": "carries the GUI and shared formatter bytes in the manifest and archive",
	  "tests": [
	    "test/payload.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: page asset is not carried",
	  "file": "scripts/payload.mjs",
	  "find": "filter: (source) => !leftOut.has(source)",
	  "replace": "filter: (source) => !leftOut.has(source) && !source.endsWith(\"/gui/page/app.js\")",
	  "expect": "carries the GUI and shared formatter bytes in the manifest and archive",
	  "tests": [
	    "test/payload.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: shared formatter is not carried",
	  "file": "scripts/payload.mjs",
	  "find": "filter: (source) => !leftOut.has(source)",
	  "replace": "filter: (source) => !leftOut.has(source) && !source.endsWith(\"/extensions/shared/visible.ts\")",
	  "expect": "carries the GUI and shared formatter bytes in the manifest and archive",
	  "tests": [
	    "test/payload.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: GUI enters the transform table",
	  "file": "scripts/payload.mjs",
	  "find": " && full !== path.join(pkg, \"gui\")",
	  "replace": "",
	  "expect": "excludes only the GUI subtree while keeping shared and unobserved extension transforms",
	  "tests": [
	    "test/pi-store.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: shared extensions leave the table",
	  "file": "scripts/payload.mjs",
	  "find": "full !== path.join(pkg, \"gui\")",
	  "replace": "full !== path.join(pkg, \"gui\") && full !== path.join(pkg, \"extensions/shared\")",
	  "expect": "excludes only the GUI subtree while keeping shared and unobserved extension transforms",
	  "tests": [
	    "test/pi-store.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: unsupported plain Node GUI is accepted",
	  "file": "scripts/payload.mjs",
	  "find": "if (gui.error || gui.status !== 0) throw new Error",
	  "replace": "if (false) throw new Error",
	  "expect": "refuses a GUI the assembled Node cannot import before starting pi",
	  "tests": [
	    "test/pi-store.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: host pair is optional",
	  "file": "gui/launch.ts",
	  "find": "if ((launcher === undefined) !== (pkg === undefined))",
	  "replace": "if (false)",
	  "expect": "refuses incomplete or wrong host configuration without a checkout fallback",
	  "tests": [
	    "test/gui-launch.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: relative host paths are accepted",
	  "file": "gui/launch.ts",
	  "find": "if (!isAbsolute(launcher) || !isAbsolute(pkg))",
	  "replace": "if (false)",
	  "expect": "refuses incomplete or wrong host configuration without a checkout fallback",
	  "tests": [
	    "test/gui-launch.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: wrong package root is accepted",
	  "file": "gui/launch.ts",
	  "find": "if (realpathSync(pkg) !== realpathSync(packageRoot))",
	  "replace": "if (false)",
	  "expect": "refuses incomplete or wrong host configuration without a checkout fallback",
	  "tests": [
	    "test/gui-launch.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: direct store falls back to checkout",
	  "file": "gui/launch.ts",
	  "find": "if (runsFromAStore(resolve(packageRoot)))",
	  "replace": "if (false)",
	  "expect": "refuses incomplete or wrong host configuration without a checkout fallback",
	  "tests": [
	    "test/gui-launch.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: replacement carrier is accepted",
	  "file": "gui/launch.ts",
	  "find": "if (current.dev !== identity.dev || current.ino !== identity.ino || current.size !== identity.size || current.mtimeMs !== identity.mtimeMs || current.ctimeMs !== identity.ctimeMs)",
	  "replace": "if (false)",
	  "expect": "requires a GUI restart when the captured carrier moves or is replaced",
	  "tests": [
	    "test/gui-launch.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: thread bypasses carrier",
	  "file": "gui/launch.ts",
	  "find": "program: launcher, args: [\"--pi=embedded\", \"--\", ...threadArgs]",
	  "replace": "program: resolve(pkg, \"bin/pi\"), args: [...threadArgs]",
	  "expect": "captures the absolute carrier and embedded thread arguments without another package",
	  "tests": [
	    "test/gui-launch.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: thread loses embedded selection",
	  "file": "gui/launch.ts",
	  "find": "args: [\"--pi=embedded\", \"--\", ...threadArgs]",
	  "replace": "args: [...threadArgs]",
	  "expect": "captures the absolute carrier and embedded thread arguments without another package",
	  "tests": [
	    "test/gui-launch.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: thread forces a looser initial mode",
	  "file": "gui/child.ts",
	  "find": "[\"--mode\", \"rpc\", \"--no-session\", \"--no-mcp\"] as const",
	  "replace": "[\"--mode\", \"rpc\", \"--no-session\", \"--no-mcp\", \"--permission-mode\", \"default\"] as const",
	  "expect": "captures the absolute carrier and embedded thread arguments without another package",
	  "tests": [
	    "test/gui-launch.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: a thread ends at the exit, before the last output",
	  "file": "extensions/shared/child-output.ts",
	  "find": "\t\tchild.stderr?.on(\"data\", again);\n\t\tagain();",
	  "replace": "\t\tchild.stderr?.on(\"data\", again);\n\t\tfinish(code, signal);",
	  "expect": "delivers what the child wrote between its exit and the close of its output",
	  "tests": [
	    "test/gui-lifecycle.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: exit status is discarded",
	  "file": "gui/child.ts",
	  "find": "this.exitCode = code;",
	  "replace": "this.exitCode = null;",
	  "expect": "records status 127 and signals, cancels consent and rejects all post-exit work",
	  "tests": [
	    "test/gui-lifecycle.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: exit signal is discarded",
	  "file": "gui/child.ts",
	  "find": "this.exitSignal = signal;",
	  "replace": "this.exitSignal = null;",
	  "expect": "records status 127 and signals, cancels consent and rejects all post-exit work",
	  "tests": [
	    "test/gui-lifecycle.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: exit leaves consent pending",
	  "file": "gui/child.ts",
	  "find": "this.pending.clear();\n\t\tthis.dialogs.cancelAll();",
	  "replace": "this.pending.clear();",
	  "expect": "records status 127 and signals, cancels consent and rejects all post-exit work",
	  "tests": [
	    "test/gui-lifecycle.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: shutdown returns before reaping",
	  "file": "gui/shutdown.ts",
	  "find": "await gui.close();",
	  "replace": "void gui.close();",
	  "expect": "keeps both signal handlers until cleanup finishes even during startup",
	  "tests": [
	    "test/gui-lifecycle.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: signal handler disappears during cleanup",
	  "file": "gui/shutdown.ts",
	  "find": "const stop = (code: number) => { if (status === 0)",
	  "replace": "const stop = (code: number) => { signals.removeListener(\"SIGTERM\", terminate); if (status === 0)",
	  "expect": "keeps both signal handlers until cleanup finishes even during startup",
	  "tests": [
	    "test/gui-lifecycle.test.ts"
	  ]
	},
	{
	  "name": "GUI integration: page loses the 127 explanation",
	  "file": "gui/page/text.js",
	  "find": "if (code === 127) return",
	  "replace": "if (false) return",
	  "expect": "shows a fixed explanation and numeric child status without diagnostic text",
	  "tests": [
	    "test/gui-exit.test.ts"
	  ]
	},
	{
		name: "GUI accepts a rebinding Host",
		file: "gui/security.ts",
		find: 'if (request.headers.host !== new URL(origin).host) return false;',
		replace: 'if (false) return false;',
		expect: "accepts only the exact Host, Origin and case-sensitive key",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI accepts a foreign Origin",
		file: "gui/security.ts",
		find: 'if (api ? from !== origin : from !== undefined && from !== origin) return false;',
		replace: 'if (false) return false;',
		expect: "accepts only the exact Host, Origin and case-sensitive key",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI ignores the launch key",
		file: "gui/security.ts",
		find: 'return actual.length === wanted.length && timingSafeEqual(actual, wanted);',
		replace: 'return true;',
		expect: "accepts only the exact Host, Origin and case-sensitive key",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI accepts duplicate security headers",
		file: "gui/security.ts",
		find: '.length > 1) return false;',
		replace: '.length > 100) return false;',
		expect: "refuses duplicate security headers and cross-site requests",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI allows RPC bash through the command list",
		file: "gui/protocol.ts",
		find: 'if (value.type === "bash") throw new GuiError(403, "Le shell RPC est interdit.");',
		replace: 'if (value.type === "bash") return value;',
		expect: "refuses bash, unknown commands and fields that pi would interpret",
		tests: ["test/gui-protocol.test.ts"],
	},
	{
		name: "GUI forwards unknown RPC commands",
		file: "gui/protocol.ts",
		find: 'if (!Object.hasOwn(COMMANDS, value.type)) throw new GuiError(403, "Commande RPC interdite.");',
		replace: 'if (false) throw new GuiError(403, "Commande RPC interdite.");',
		expect: "refuses bash, unknown commands and fields that pi would interpret",
		tests: ["test/gui-protocol.test.ts"],
	},
	{
		name: "GUI accepts extra RPC fields",
		file: "gui/protocol.ts",
		find: 'if (Object.keys(value).some((key) => !fields.includes(key)))',
		replace: 'if (false)',
		expect: "refuses bash, unknown commands and fields that pi would interpret",
		tests: ["test/gui-protocol.test.ts"],
	},
	{
		name: "GUI changes modes without a question",
		file: "gui/protocol.ts",
		find: 'value.message.trimStart().startsWith("/") && value.message !== `/${permissionCommand}`',
		replace: 'false',
		expect: "makes mode selection a question and refuses every other slash command",
		tests: ["test/gui-protocol.test.ts"],
	},
	{
		name: "GUI trusts a permissions command by its name, not by the package it comes from",
		file: "gui/child.ts",
		find: 'commands.find((command) => loadedPermissions([command], packageRoot))',
		replace: 'commands.find((command) => /^permissions(?::\\d+)?$/.test(command.name))',
		expect: "stops a child without package permissions before any prompt can reach it",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI reports a child that ends before its proof by its end alone",
		file: "gui/child.ts",
		find: '.catch((error: unknown) => { throw this.unproven(error); })',
		replace: '',
		expect: "reports a child that ends or refuses before its proof as one without this package",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI listens on every address",
		file: "gui/server.ts",
		find: 'server.listen(options.port ?? 0, "127.0.0.1",',
		replace: 'server.listen(options.port ?? 0, "0.0.0.0",',
		expect: "listens on 127.0.0.1 alone",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI starts a thread looser than the mode the user's configuration gives",
		file: "gui/child.ts",
		find: 'export const THREAD_ARGS = ["--mode", "rpc", "--no-session", "--no-mcp"] as const;',
		replace: 'export const THREAD_ARGS = ["--mode", "rpc", "--no-session", "--no-mcp", "--permission-mode", "default"] as const;',
		expect: "starts a thread in the mode the user's configuration gives, as a terminal session does",
		tests: ["test/e2e/gui.e2e.ts"],
	},
	{
		name: "GUI sends a child's error output to the page",
		file: "gui/child.ts",
		find: "this.logErrors(options.log);",
		replace: 'this.logErrors((line) => this.emit({ type: "stderr", line }));',
		expect: "writes it to the server's console under the name of the thread, and into no record or answer the page gets",
		tests: ["test/gui-server.test.ts"],
	},
	{
		name: "GUI drops a child's error output",
		file: "gui/server.ts",
		find: "log: (line) => console.error(`[${thread.name}] ${line}`), ",
		replace: "",
		expect: "writes it to the server's console under the name of the thread, and into no record or answer the page gets",
		tests: ["test/gui-server.test.ts"],
	},
	{
		name: "GUI writes a child's error output to the console as the child wrote it",
		file: "gui/child.ts",
		find: "const line = (text: string) => log(printable(withoutColours(",
		replace: "const line = (text: string) => log(String(withoutColours(",
		expect: "hands its error output to the log line by line, shown as text and without colours, and never to what it emits",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI shows the colours of a status as text",
		file: "gui/page/app.js",
		find: 'statuses.set(id, withoutColours(record.statusText ?? record.widgetLines?.join("\\n") ?? ""));',
		replace: 'statuses.set(id, record.statusText ?? record.widgetLines?.join("\\n") ?? "");',
		expect: "shows a status and a widget without their colours, and every other control as text",
		tests: ["test/gui-page.test.ts"],
	},
	{
		name: "GUI takes off controls of a status that are no colours",
		file: "gui/page/text.js",
		find: "const COLOURS = /\\x1b\\[[0-9;:]*m/g;",
		replace: "const COLOURS = /\\x1b\\[[0-9;:]*[A-Za-z]/g;",
		expect: "takes the colours off a status and leaves every other control to be shown",
		tests: ["test/gui-rendering.test.ts"],
	},
	{
		name: "GUI spells text out with a list of its own",
		file: "gui/page/text.js",
		find: "export function visibleText(value) { return printable(String(value ?? \"\")); }",
		replace: "export function visibleText(value) {\n\treturn String(value ?? \"\").replace(/[\\x00-\\x08\\x0b-\\x1f\\x7f-\\x9f‪-‮⁦-⁩]/g, (character) => {\n\t\tconst code = character.charCodeAt(0);\n\t\treturn code <= 255 ? `\\\\x${code.toString(16).padStart(2, \"0\")}` : `\\\\u${code.toString(16).padStart(4, \"0\")}`;\n\t});\n}",
		expect: "spells out every character printable() of the package spells out, and no other",
		tests: ["test/gui-rendering.test.ts"],
	},
	{
		name: "GUI serves the package's TypeScript as it is",
		file: "gui/server.ts",
		find: "response.end(asset.strip ? stripTypeScriptTypes(read.text) : read.text);",
		replace: "response.end(read.text);",
		expect: "spells text out with the package's own printable(), from the file the server serves at the URL text.js imports",
		tests: ["test/gui-server.test.ts"],
	},
	{
		name: "GUI spells out the tabs of a prefill",
		file: "gui/page/app.js",
		find: "input.value = editableText(request.prefill ?? \"\");",
		replace: "input.value = visibleText(request.prefill ?? \"\");",
		expect: "gives a question's prefill and the editor's text with their tabs, and every other such character spelled out",
		tests: ["test/gui-page.test.ts"],
	},
	{
		name: "GUI prompts before the trust proof",
		file: "gui/child.ts",
		find: 'if (!this.ready) throw new GuiError(409, "Les permissions de ce fil ne sont pas vérifiées.");',
		replace: 'if (false) throw new GuiError(409, "Les permissions de ce fil ne sont pas vérifiées.");',
		expect: "gates commands on the shared permissions proof before forwarding them",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI takes a later or already answered question",
		file: "gui/dialogs.ts",
		find: 'const first = this.pending.values().next().value;',
		replace: 'const first = this.pending.get(value.id);',
		expect: "replays unanswered questions in order without consuming them",
		tests: ["test/gui-dialogs.test.ts"],
	},
	{
		name: "GUI accepts an unoffered permission answer",
		file: "gui/dialogs.ts",
		find: 'if (request.method === "select" && (!Array.isArray(request.options) || !request.options.includes(value.value)))',
		replace: 'if (false)',
		expect: "validates the answer against the outstanding method and offered choices",
		tests: ["test/gui-dialogs.test.ts"],
	},
	{
		name: "GUI leaves expired questions answerable",
		file: "gui/dialogs.ts",
		find: 'if (typeof request.timeout === "number" && request.timeout > 0)',
		replace: 'if (false)',
		expect: "expires a timed question, replays its deadline, and refuses a late answer",
		tests: ["test/gui-dialogs.test.ts"],
	},
	{
		name: "GUI renders extension text as HTML",
		file: "gui/page/text.js",
		find: 'element.textContent = visibleText(value);',
		replace: 'element.innerHTML = visibleText(value);',
		expect: "writes HTML and remote images as text without invoking an HTML sink",
		tests: ["test/gui-rendering.test.ts"],
	},
	{
		name: "GUI hides terminal control characters",
		file: "gui/page/text.js",
		find: 'export function visibleText(value) { return printable(String(value ?? "")); }',
		replace: 'export function visibleText(value) { return String(value ?? ""); }',
		expect: "makes terminal escapes, carriage returns and bidi overrides visible",
		tests: ["test/gui-rendering.test.ts"],
	},
	{
		name: "printable() leaves the characters of \\p{Cc} as they are",
		file: "extensions/shared/visible.ts",
		find: "[\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}]",
		replace: "[\\p{Cf}\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}]",
		expect: "spells out every character Unicode says does not show as itself, and no other",
		tests: ["test/shown-and-filtered.test.ts"],
	},
	{
		name: "printable() leaves the characters of \\p{Cf} as they are",
		file: "extensions/shared/visible.ts",
		find: "[\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}]",
		replace: "[\\p{Cc}\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}]",
		expect: "spells out every character Unicode says does not show as itself, and no other",
		tests: ["test/shown-and-filtered.test.ts"],
	},
	{
		name: "printable() leaves the characters of \\p{Default_Ignorable_Code_Point} as they are",
		file: "extensions/shared/visible.ts",
		find: "[\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}]",
		replace: "[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}]",
		expect: "spells out every character Unicode says does not show as itself, and no other",
		tests: ["test/shown-and-filtered.test.ts"],
	},
	{
		name: "printable() leaves the line and paragraph separators as they are",
		file: "extensions/shared/visible.ts",
		find: "[\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}]",
		replace: "[\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}]",
		expect: "spells out every character Unicode says does not show as itself, and no other",
		tests: ["test/shown-and-filtered.test.ts"],
	},
	{
		name: "printable() writes a code point beyond the first plane as two code units",
		file: "extensions/shared/visible.ts",
		find: "code <= 0xffff ? `\\\\u${hex.padStart(4, \"0\")}` : `\\\\u{${hex}}`;",
		replace: "`\\\\u${hex.padStart(4, \"0\")}`;",
		expect: "spells out the invisible characters that reorder or hide text",
		tests: ["test/shown-and-filtered.test.ts"],
	},
	{
		name: "actsOnScreen() takes a tab for a character that acts on the screen",
		file: "extensions/shared/visible.ts",
		find: "const ACTS_ON_SCREEN = new RegExp(String.raw`(?![\\n\\t])${NOT_SHOWN}`, \"u\");",
		replace: "const ACTS_ON_SCREEN = new RegExp(String.raw`(?![\\n])${NOT_SHOWN}`, \"u\");",
		expect: "spells out every character Unicode says does not show as itself, and no other",
		tests: ["test/shown-and-filtered.test.ts"],
	},
	{
		name: "showsAsItself() takes a line feed or a tab for a character that shows as itself",
		file: "extensions/shared/visible.ts",
		find: "\treturn !ONE_NOT_SHOWN.test(text);",
		replace: "\treturn !ACTS_ON_SCREEN.test(text);",
		expect: "spells out every character Unicode says does not show as itself, and no other",
		tests: ["test/shown-and-filtered.test.ts"],
	},
	{
		name: "always-allow saves a line with a character a list written by hand leaves out",
		file: "extensions/permissions/engine.ts",
		find: "\treturn /[*?]/.test(command) || !showsAsItself(command) ? undefined : `bash(${command.trim()})`;",
		replace: "\treturn /[*?]/.test(command) || /[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]/.test(command) ? undefined : `bash(${command.trim()})`;",
		expect: "is nothing when the rule would carry a control character into the dialog",
		tests: ["test/permission-engine.test.ts"],
	},
	{
		name: "GUI draws a question by the bidi algorithm",
		file: "gui/page/style.css",
		find: "#question *, pre.call {",
		replace: "pre.call {",
		expect: "draws a command in the order of its text, in a question, its rules and a tool call, and spells out its invisible characters",
		tests: ["test/e2e/gui-browser.e2e.ts"],
	},
	{
		name: "GUI draws a tool call by the bidi algorithm",
		file: "gui/page/style.css",
		find: "#question *, pre.call {",
		replace: "#question * {",
		expect: "draws a command in the order of its text, in a question, its rules and a tool call, and spells out its invisible characters",
		tests: ["test/e2e/gui-browser.e2e.ts"],
	},
	{
		name: "GUI draws a tool call as prose",
		file: "gui/page/app.js",
		find: " if (block.call) node.className = \"call\";",
		replace: "",
		expect: "draws a tool call in a block of its own, marked as a command, and prose in blocks of their own",
		tests: ["test/gui-page.test.ts"],
	},
	{
		name: "GUI reads records of any length up to eight mebibytes",
		file: "extensions/shared/record-reader.ts",
		find: "export const MAX_RECORD = 4 * 1024 * 1024;",
		replace: "export const MAX_RECORD = 8 * 1024 * 1024;",
		expect: "passes over a record longer than a thread reads, refuses its question, rejects the command waiting on it, and keeps the thread",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI passes over a record of exactly the length it reads",
		file: "extensions/shared/record-reader.ts",
		find: "else if (this.line.length + part.length > MAX_RECORD) {",
		replace: "else if (this.line.length + part.length >= MAX_RECORD) {",
		expect: "passes over a record longer than a thread reads, refuses its question, rejects the command waiting on it, and keeps the thread",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI ends the thread on a record longer than it reads",
		file: "gui/child.ts",
		find: "\t\tconst { type, id, method } = leadingFields(head);",
		replace: "\t\tvoid this.stop();\n\t\tconst { type, id, method } = leadingFields(head);",
		expect: "passes over a record longer than a thread reads, refuses its question, rejects the command waiting on it, and keeps the thread",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI leaves the command waiting on a response it passes over",
		file: "gui/child.ts",
		find: "if (waiter) { this.pending.delete(id); clearTimeout(waiter.timer); waiter.reject(new GuiError(502, \"La réponse de pi dépasse ce qu’un fil lit : elle est ignorée.\")); }",
		replace: "",
		expect: "passes over a record longer than a thread reads, refuses its question, rejects the command waiting on it, and keeps the thread",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI leaves a question it passes over unanswered",
		file: "gui/child.ts",
		find: "} else if (refused) this.write({ type: \"extension_ui_response\", id, cancelled: true });",
		replace: "}",
		expect: "passes over a record longer than a thread reads, refuses its question, rejects the command waiting on it, and keeps the thread",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI reads the type alone from the head of a record it passes over",
		file: "extensions/shared/record-reader.ts",
		find: "if (name === \"type\" || name === \"id\" || name === \"method\") fields[name] = value;",
		replace: "if (name === \"type\") fields[name] = value;",
		expect: "passes over a record longer than a thread reads, refuses its question, rejects the command waiting on it, and keeps the thread",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI tells the page of every record it passes over",
		file: "gui/server.ts",
		find: "\t\t\t\t\tif (passedOver && !KEPT.has(String(record.recordType))) return;\n",
		replace: "",
		expect: "tells the page of a record it passes over that the page would show",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI keeps no record it passed over for a new page",
		file: "gui/server.ts",
		find: "if (passedOver || KEPT.has(String(record.type))) {",
		replace: "if (KEPT.has(String(record.type))) {",
		expect: "tells the page of a record it passes over that the page would show",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI page says nothing of a record passed over",
		file: "gui/page/app.js",
		find: "\tif (record.type === \"record_skipped\") drawMessage(",
		replace: "\tif (false) drawMessage(",
		expect: "says what a record too long for it was, and that a question too long was refused",
		tests: ["test/gui-page.test.ts"],
	},
	{
		name: "GUI ends a thread whose pi answers later than a request waits",
		file: "gui/child.ts",
		find: "if (this.ready) { reject(new GuiError(504, \"Pi n’a pas encore répondu ; le fil continue, et ce qu’il fait s’affiche ici.\")); return; }",
		replace: "",
		expect: "keeps a thread whose pi answers a command later than a request waits",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI trades a code more than once",
		file: "gui/server.ts",
		find: "\t\t\t\tcode = secret();\n",
		replace: "",
		expect: "opens with a one-time code, traded once for the key and replaced by a new address",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI trades any code for the key",
		file: "gui/server.ts",
		find: "if (!sameSecret(data.code, code)) throw",
		replace: "if (false) throw",
		expect: "opens with a one-time code, traded once for the key and replaced by a new address",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI trades a code with fields beside it",
		file: "gui/server.ts",
		find: "if (Object.keys(data).join(\",\") !== \"code\") throw",
		replace: "if (false) throw",
		expect: "opens with a one-time code, traded once for the key and replaced by a new address",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI says no new address once a code is spent",
		file: "gui/server.ts",
		find: "\t\t\t\toptions.announce?.(`${origin}/#${code}`);\n",
		replace: "",
		expect: "opens with a one-time code, traded once for the key and replaced by a new address",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI opens every API without its key",
		file: "gui/server.ts",
		find: "route === \"/api/key\" ? undefined : key, api)",
		replace: "undefined, api)",
		expect: "protects every HTTP API, serves only fixed assets and never sets a cookie",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI trades a code for a request without Origin",
		file: "gui/server.ts",
		find: "route === \"/api/key\" ? undefined : key, api)",
		replace: "route === \"/api/key\" ? undefined : key, api && route !== \"/api/key\")",
		expect: "opens with a one-time code, traded once for the key and replaced by a new address",
		tests: ["test/gui-security.test.ts"],
	},
	{
		name: "GUI page leaves the code in its tab's URL",
		file: "gui/page/app.js",
		find: "\tif (code) history.replaceState(null, \"\", location.pathname);",
		replace: "",
		expect: "takes the one-time code out of its tab's URL, trades it for the key, and sends the key alone",
		tests: ["test/gui-page.test.ts"],
	},
	{
		name: "GUI page ignores an address opened in its own tab",
		file: "gui/page/app.js",
		find: "addEventListener(\"hashchange\", () => { const code = codeOfTheAddress(); if (code) begin(code); });",
		replace: "",
		expect: "takes the code of an address opened in its own tab, which changes the fragment alone",
		tests: ["test/gui-page.test.ts"],
	},
	{
		name: "GUI takes a body past 256 000 characters",
		file: "gui/server.ts",
		find: "if (text.length > 256_000) throw",
		replace: "if (text.length > 512_000) throw",
		expect: "refuses a body past 256 000 characters with 413, and takes one of that size",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI takes a body of another type than JSON",
		file: "gui/server.ts",
		find: "if (request.headers[\"content-type\"] !== \"application/json\") throw",
		replace: "if (false) throw",
		expect: "takes JSON under its exact type alone, with 415 for any other",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI keeps seventeen threads",
		file: "gui/server.ts",
		find: "if (threads.size + starting.size >= 16) throw",
		replace: "if (threads.size + starting.size >= 17) throw",
		expect: "keeps 16 threads at most, the ones still proving themselves counted",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI does not count the threads still proving themselves",
		file: "gui/server.ts",
		find: "if (threads.size + starting.size >= 16) throw",
		replace: "if (threads.size >= 16) throw",
		expect: "keeps 16 threads at most, the ones still proving themselves counted",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI streams a thread to nine pages",
		file: "gui/server.ts",
		find: "if (thread.clients.size >= 8) throw",
		replace: "if (thread.clients.size >= 9) throw",
		expect: "streams a thread to 8 pages at most",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI holds thirty-three commands waiting for pi",
		file: "gui/child.ts",
		find: "if (this.pending.size >= 32) return",
		replace: "if (this.pending.size >= 33) return",
		expect: "holds at most 32 commands waiting for pi",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "GUI holds 160 MB for a page that does not read",
		file: "gui/server.ts",
		find: "if (response.writableLength > 16_000_000) {",
		replace: "if (response.writableLength > 160_000_000) {",
		expect: "cuts a page that does not read once the server holds 16 MB for it",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI waits 20 s for the headers of a request",
		file: "gui/server.ts",
		find: "server.headersTimeout = 10_000;",
		replace: "server.headersTimeout = 20_000;",
		expect: "ends a request whose headers take more than 10 s, or which takes more than 30 s to arrive, with 408",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI waits 60 s for a request to arrive",
		file: "gui/server.ts",
		find: "server.requestTimeout = 30_000;",
		replace: "server.requestTimeout = 60_000;",
		expect: "ends a request whose headers take more than 10 s, or which takes more than 30 s to arrive, with 408",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI looks for late requests every 30 s",
		file: "gui/server.ts",
		find: "createServer({ connectionsCheckingInterval: 1_000 },",
		replace: "createServer({ connectionsCheckingInterval: 30_000 },",
		expect: "ends a request whose headers take more than 10 s, or which takes more than 30 s to arrive, with 408",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI answers without Content-Security-Policy",
		file: "gui/server.ts",
		find: "\t\tresponse.setHeader(\"Content-Security-Policy\", CSP);\n",
		replace: "",
		expect: "gives every answer its security headers",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI answers without X-Content-Type-Options",
		file: "gui/server.ts",
		find: "\t\tresponse.setHeader(\"X-Content-Type-Options\", \"nosniff\");\n",
		replace: "",
		expect: "gives every answer its security headers",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI answers without Referrer-Policy",
		file: "gui/server.ts",
		find: "\t\tresponse.setHeader(\"Referrer-Policy\", \"no-referrer\");\n",
		replace: "",
		expect: "gives every answer its security headers",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI answers without Cache-Control",
		file: "gui/server.ts",
		find: "\t\tresponse.setHeader(\"Cache-Control\", \"no-store\");\n",
		replace: "",
		expect: "gives every answer its security headers",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI answers without Cross-Origin-Resource-Policy",
		file: "gui/server.ts",
		find: "\t\tresponse.setHeader(\"Cross-Origin-Resource-Policy\", \"same-origin\");\n",
		replace: "",
		expect: "gives every answer its security headers",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "GUI answers without X-Frame-Options",
		file: "gui/server.ts",
		find: "\t\tresponse.setHeader(\"X-Frame-Options\", \"DENY\");\n",
		replace: "",
		expect: "gives every answer its security headers",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "the GUI server reached through a link does nothing",
		file: "gui/server.ts",
		find: "if (process.argv[1] !== undefined && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {",
		replace: "if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {",
		expect: "starts the checkout's GUI server reached through a link, as it starts by its own path",
		tests: ["test/entry-points.test.ts"],
	},
	{
		name: "a stopping GUI server closes the connections before what acts on a thread answers",
		file: "gui/server.ts",
		find: "\t\t\t\tif (acting.size > 0) await Promise.all(acting);\n",
		replace: "",
		expect: "answers a thread's start in flight with 503 before it closes the connections",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "a request that acts on a thread is not waited for by a stopping GUI server",
		file: "gui/server.ts",
		find: "\t\t\tacting.add(answering);\n",
		replace: "",
		expect: "answers a thread's start in flight with 503 before it closes the connections",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "what fails while the GUI server stops is answered with its own status",
		file: "gui/server.ts",
		find: "\t\t\tif (ending && answered !== undefined) { json(response, 503, { error: STOPPING }); return; }\n",
		replace: "",
		expect: "answers a command in flight with 503 before it closes the connections",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "a body that arrives while the GUI server stops starts a thread",
		file: "gui/server.ts",
		find: "\t\t\tif (ending) throw new GuiError(503, STOPPING);\n\t\t\tlet settle",
		replace: "\t\t\tlet settle",
		expect: "starts nothing for a request whose body arrives once it stops, and answers it 503",
		tests: ["test/gui-limits.test.ts"],
	},
	{
		name: "the import check of the GUI holds no resolution",
		file: "scripts/payload.mjs",
		find: "registerHooks({",
		replace: "void ({",
		expect: "refuses a GUI any module of which resolves outside the tree, and takes one whose modules all stand in it",
		tests: ["test/gui-payload.test.ts"],
	},
	{
		name: "the import check of the GUI refuses the builtins",
		file: "scripts/payload.mjs",
		find: "\t\tif (resolved.url.startsWith(\"node:\")) return resolved;\n",
		replace: "",
		expect: "refuses a GUI any module of which resolves outside the tree, and takes one whose modules all stand in it",
		tests: ["test/gui-payload.test.ts"],
	},
	{
		name: "the import check of the GUI takes a file outside the tree",
		file: "scripts/payload.mjs",
		find: "if (file === undefined || !file.startsWith(tree + sep))",
		replace: "if (file === undefined)",
		expect: "refuses a GUI any module of which resolves outside the tree, and takes one whose modules all stand in it",
		tests: ["test/gui-payload.test.ts"],
	},
	{
		name: "the import check of the GUI names the tree by the path it is given",
		file: "scripts/payload.mjs",
		find: "const tree = realpathSync(${JSON.stringify(tree)});",
		replace: "const tree = ${JSON.stringify(tree)};",
		expect: "refuses a GUI any module of which resolves outside the tree, and takes one whose modules all stand in it",
		tests: ["test/gui-payload.test.ts"],
	},
	{
		name: "a thread whose child exited waits for the close of an output another process holds",
		file: "extensions/shared/child-output.ts",
		find: "\t\tchild.stderr?.on(\"data\", again);\n\t\tagain();",
		replace: "\t\tchild.stderr?.on(\"data\", again);",
		expect: "ends a thread whose child exited while a process it left holds its output, with that output read to its end and the exit's status",
		tests: ["test/gui-lifecycle.test.ts"],
	},
	{
		name: "a chunk of the output after the exit does not take the grace again",
		file: "extensions/shared/child-output.ts",
		find: "\t\tchild.stdout?.on(\"data\", again);\n",
		replace: "",
		expect: "reads a process the child left behind for as long as it writes, the grace taken again at each chunk of either output",
		tests: ["test/gui-lifecycle.test.ts"],
	},
	{
		name: "a chunk of the error output after the exit does not take the grace again",
		file: "extensions/shared/child-output.ts",
		find: "\t\tchild.stderr?.on(\"data\", again);\n",
		replace: "",
		expect: "reads a process the child left behind for as long as it writes, the grace taken again at each chunk of either output",
		tests: ["test/gui-lifecycle.test.ts"],
	},
	{
		name: "the output of a child that ended after its grace is still read",
		file: "extensions/shared/child-output.ts",
		find: "\t\tchild.stdout?.destroy();\n\t\tchild.stderr?.destroy();\n",
		replace: "",
		expect: "ends a thread whose child exited while a process it left holds its output, with that output read to its end and the exit's status",
		tests: ["test/gui-lifecycle.test.ts"],
	},
	{
		name: "a thread ended after its grace drops the record its child left without a line end",
		file: "gui/child.ts",
		find: "whenOutputEnds(this.child, (code, signal) => { reader.end(); flushErrors();",
		replace: "whenOutputEnds(this.child, (code, signal) => { flushErrors();",
		expect: "ends a thread whose child exited while a process it left holds its output, with that output read to its end and the exit's status",
		tests: ["test/gui-lifecycle.test.ts"],
	},
	{
		name: "a thread ended after its grace drops the last line of its child's error output",
		file: "gui/child.ts",
		find: "whenOutputEnds(this.child, (code, signal) => { reader.end(); flushErrors();",
		replace: "whenOutputEnds(this.child, (code, signal) => { reader.end();",
		expect: "ends a thread whose child exited while a process it left holds its output, with that output read to its end and the exit's status",
		tests: ["test/gui-lifecycle.test.ts"],
	},
	{
		name: "the GUI server waits without bound for an output a process the child left holds",
		file: "gui/child.ts",
		find: "\t\t\twhenOutputEnds(this.child, (code, signal) =>",
		replace: "\t\t\tthis.child.on(\"close\", (code, signal) =>",
		expect: "ends a thread and closes while a process its child left behind holds the child's output",
		tests: ["test/gui-server.test.ts"],
	},
	{
		name: "a question written once a thread's input ended is shown",
		file: "gui/dialogs.ts",
		find: "\t\tif (this.closed) return true;\n",
		replace: "",
		expect: "shows no question written once the thread's input has ended, and takes no answer to it",
		tests: ["test/gui-server.test.ts"],
	},
	{
		name: "a thread's end cancels the questions and takes later ones",
		file: "gui/child.ts",
		find: "\t\tthis.dialogs.close();\n",
		replace: "\t\tthis.dialogs.cancelAll();\n",
		expect: "shows no question written once the thread's input has ended, and takes no answer to it",
		tests: ["test/gui-server.test.ts"],
	},
	{
		name: "a thread's end leaves its questions pending",
		file: "gui/dialogs.ts",
		find: "\t\tthis.closed = true;\n\t\tthis.cancelAll();\n",
		replace: "\t\tthis.closed = true;\n",
		expect: "decodes UTF-8 split across chunks and cancels pending questions at shutdown",
		tests: ["test/gui-child.test.ts"],
	},
	{
		name: "the page does not name the signal that ended a thread",
		file: "gui/page/text.js",
		find: "\treturn typeof signal === \"string\" && /^SIG[A-Z0-9]{1,12}$/.test(signal) ? `Le processus de ce fil est terminé (signal ${signal}).` : \"Le processus de ce fil est terminé.\";",
		replace: "\treturn \"Le processus de ce fil est terminé.\";",
		expect: "names the signal that ended a thread, and nothing else the page is given in its place",
		tests: ["test/gui-exit.test.ts"],
	},
	{
		name: "the page shows any text it is given for a signal",
		file: "gui/page/text.js",
		find: "typeof signal === \"string\" && /^SIG[A-Z0-9]{1,12}$/.test(signal) ?",
		replace: "typeof signal === \"string\" ?",
		expect: "names the signal that ended a thread, and nothing else the page is given in its place",
		tests: ["test/gui-exit.test.ts"],
	},
	{
		name: "the page does not name the signal of a thread that ends while it is open",
		file: "gui/page/app.js",
		find: "putText($(\"connection\"), childExitText(record.code, record.signal)); return; }",
		replace: "putText($(\"connection\"), childExitText(record.code)); return; }",
		expect: "names the signal that ended a thread, on its end and on reconnection",
		tests: ["test/gui-page.test.ts"],
	},
	{
		name: "the page does not name the signal of a thread that ended before it opened",
		file: "gui/page/app.js",
		find: "if (record.exited) putText($(\"connection\"), childExitText(record.code, record.signal));",
		replace: "if (record.exited) putText($(\"connection\"), childExitText(record.code));",
		expect: "names the signal that ended a thread, on its end and on reconnection",
		tests: ["test/gui-page.test.ts"],
	},
	{
		name: "the page loses the dark scheme of its identity",
		file: "gui/page/style.css",
		find: "@media (prefers-color-scheme: dark) {\n\t:root {\n\t\t--bg: #181310;\n\t\t--bg-side: #211a14;\n\t\t--bg-card: #251e17;\n\t\t--bg-raise: #2d241b;\n\t\t--fg: #e7dac1;\n\t\t--fg-dim: #a99879;\n\t\t--line: #403528;\n\t\t--line-soft: #332a20;\n\t\t--accent: #c9a561;\n\t\t--accent-quiet: #5d4c2c;\n\t\t--on-accent: #1d160e;\n\t\t--danger: #dc9282;\n\t}\n}\n",
		replace: "",
		expect: "is sepia in the scheme the system asks for, light and dark from the same tokens",
		tests: ["test/gui-page.test.ts"],
	},
];
