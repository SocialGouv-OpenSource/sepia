# Local GUI

Start from the project directory with Node 24:

```sh
node /absolute/path/to/pi-claw/gui/server.ts [--port N]
```

The default port is chosen by the OS. Open the printed `http://127.0.0.1:PORT/#KEY`
address. The fragment stays in the tab URL so reloads can reconnect. It is never part of an
HTTP request; JavaScript sends its value in `X-Pi-Claw-Key`. There are no cookies or browser
storage entries. The four static assets are public, contain no private state and are the
only paths served as files. All API requests are POST with JSON, the exact Origin and Host,
and the header key. POST also makes browsers supply Origin for the streaming fetch. The
server sends newline-delimited JSON, with a snapshot before live events and a heartbeat.
No CORS permission is granted. The CSP permits scripts, styles and connections only from
this origin; all content from pi uses text sinks, including dialog titles and choices.

Nothing starts pi until a thread is created. Each thread runs in the server's starting
working directory. The child starts offline, without MCP and without a session file, in
the permission mode a terminal session would start in: the one the user's configuration
gives (`defaultMode`, `default` when it says nothing). No flag sets the mode, so a thread is
never looser than that configuration; the page changes it only through the mode question. The configured pi model/provider is used. This version has no model
picker, session resume, file pane, terminal or diff view. The server keeps at most 16 threads;
it retains the most recent 1000 conversation/UI records, bounded to 8 million characters per
thread. Pending questions are separate from that history. Restarting the server loses the
threads. Closing a browser tab leaves them running; ending a thread or stopping the server
closes stdin, escalates to SIGTERM and SIGKILL if needed, and waits for the child to close.

`startGui({ launch, cwd, env, packageRoot, port })` is the embedding entry point. `launch` is a
function given once by the host; it receives the RPC arguments and returns an absolute
`program` and its `args`. It is never supplied by the browser. The default is the current
Node on the checkout's `bin/pi`, with this package passed explicitly. The future carrier can
supply its store launcher and store package root here. `env` is host configuration, never
HTTP input; absent it, the server inherits its environment, removes inherited `PI_CLAW_*`
team state and forces `PI_OFFLINE=1` before starting pi.

A child receives only `get_commands` until `loadedPermissions` from the subagent runner
accepts its registered command paths. Failure or timeout stops and reaps it; it never
appears in the thread list. The same proof selects the package's numbered permissions
command when pi renames duplicate command names.

The forwarded list is `prompt`, `abort`, `get_messages`, `get_commands`. The comments in
`protocol.ts` tie each to pi's `RpcCommand` types. Extra fields, RPC `bash`, unknown commands
and all slash commands except this package's exact `/permissions` picker are refused.
Arguments to that picker are refused too: `/mode acceptEdits` would otherwise loosen the
mode without asking. Responses to dialogs use a separate endpoint and must match the first
pending question, its method and one of its offered choices. Duplicate/stale answers fail.
Timeouts cancel questions; a disconnect does not. Reconnecting gets every pending question.
Notifications, statuses, widgets, titles and editor text are relayed without an answer.

The host and its installed extensions remain trusted code, as with subagents: the handshake
is evidence of the registered package, not a sandbox against a malicious local process.
The launch link is private to its holder and is valid until the server stops.

Tests run through `scripts/scratch.mjs`, with the worktree's devbox tools first on PATH:

```sh
node scripts/scratch.mjs node --test 'test/gui-*.test.ts'
node scripts/scratch.mjs node --test test/e2e/gui.e2e.ts
task typecheck
task test
```

The e2e suite uses the existing sandbox harness and scripted provider, an explicit child
environment and a temporary home. Its HTTP tests require loopback listeners and child pipes
permitted by the execution environment; a denied syscall is a failure, never a skipped test. Through a launcher that carries the package (the standalone binary), the children use the
run's data root (`XDG_DATA_HOME`), the proof is held against the package that launcher loads
(`packageUnderTest` of `test/pi-under-test.ts`), and the session of a child without this package
is skipped: such a launcher brings the package to every child it starts.
