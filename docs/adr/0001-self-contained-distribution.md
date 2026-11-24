# ADR 0001: Self-contained distribution: pi from devbox, a standalone carrier binary, a GUI inside it

Status: accepted (2026-11-14).

## Context

sepia is a pi package loaded from a checkout. pi itself comes from three places that nothing
ties together: a managed install on the host (what a bare `pi` finds), an npm devDependency
pinned at 1.5.2 (what the tests start), and nothing from devbox. The release gate is mixed:
every session runs the npm pi, the egress check runs whichever `pi` the PATH holds.

Three things are asked for:

1. pi provided by devbox inside the repository, so that the repository is self-contained.
2. A standalone binary that launches the whole setup, with an embedded pi by default and the
   locally installed pi as an alternative.
3. The GUI inside that binary.

What shapes the options:

- The gate certifies the permission code on Node, with the npm pi. A pi compiled with Bun
  runs that code on another engine, which no test has used: the bounded regular expressions,
  `realpath`, the listing of a folder by bytes.
- Bypass mode allows before the protected-path question. Code extracted to disk is kept from
  the agent by a deny rule alone.
- pi dispatches on its first word, and a subagent reads its caller's command line again. A
  launcher's own words must not reach pi.
- A subagent is trusted only if it registered `permissions` from a real path under the
  package root. An extension handed to pi as an inline factory has no such path.
- pi loads the code of an extension through jiti, whose file cache is on, and Node keeps a
  compile cache: both live outside the package, under the temporary directory by default.
  Read in the sources, not run yet.
- pi's RPC mode has a `bash` command that runs a shell line for its host, outside the
  permission checks: a GUI that forwards what a page sends must not forward that.
- pi-gui is an Electron application that runs pi 1.4.0 in its own process and asks GitHub for
  updates at start. Its own packaging is an AppImage: one file that mounts itself, about 283 MB
  once unpacked.
- Upstream's compiled pi is a directory, not one file.

## Options

**A. Where pi comes from in devbox**

- A1. Keep the npm pin and expose it through a tracked `bin/pi` wrapper on devbox's PATH.
- A2. pi's nix flake at the tag: a second pin, Node 22, another dependency tree, built from
  source on each machine with a fetch from pi.dev.

**B. The standalone artifact**

- B1. A static carrier (Go, standard library only) that embeds Node, the npm tree of pi and
  this package, extracts them to a read-only store named by its content, verifies the store
  at every start and execs Node on pi.
- B2. A single executable of Node (SEA): one language and the same engine, but files of the
  package still on disk and pi's own handling of that form to learn. Not tried.
- B3. Upstream's Bun binary directory behind a sh launcher, shipped as a tar.gz.
- B4. An own Bun compile with pi in process.

**C. The GUI**

- C1. A thin web UI written here over pi's RPC, one `pi --mode rpc` child per thread.
- C2. A fork of the most mature existing GUI (pi-gui or another), assimilated into this
  repository.
- C3. No GUI in the binary.

## Decision

- **A1.** One pin, one pi for the gate and for the user's shell. `bin/pi` is a node script:
  it reads in the manifest of pi's npm package which program is `pi` and runs it in its own
  process, of which it stays the script. A subagent, which this package starts as node on
  that script, passes through the launcher again, and a shell handed the file stops at its
  first line of code. The tests take the pi they start from one definition; no test or script starts a bare
  `pi`, which each run of the tests holds by a decoy for that name first on its PATH.
  A gate run through another launcher (`SEPIA_PI_UNDER_TEST`) holds that launcher for the
  starts the tests make themselves. A subagent is started as node on the script of its
  session's process, which a launcher that is no node script staying that script is not: such
  a gate does not exercise the launcher for subagents, and `test/e2e/pi-under-test.e2e.ts`
  says so in a diagnostic. How a carrier is entered again by a subagent is part B's.
- **B1.** The embedded engine is the one the gate certifies. The carrier's words are
  `--pi=embedded|system` as its first argument and `self …`. The package is given to pi by
  `-e`; a path into the store is never persisted. `PI_OFFLINE` is set before pi starts.
- **The agent directory of the binary is its own**, under its data directory: nothing of
  `~/.pi/agent` is read or changed, and `PI_CODING_AGENT_DIR` still selects another one.
- **The system pi of another version than the tested one is refused**, both versions named;
  `--pi=system-untested` runs it for that start and says what is not held. The version that
  counts is the one the program says of itself: the carrier takes the first `pi` of the PATH
  given by a full path, asks it `--version` with the environment pi will get, and hands the
  package to that path only on the certified answer (one number of three parts). Not held: a
  program that answers one version and runs another, and a file put under that path between
  the question and the start.
- **ripgrep and fd come from devbox**, pinned, and go into the payload at the same versions:
  they are the two programs pi needs at run time, and today they are another tool's copies.
  pi takes them from `<agent directory>/bin` before the PATH when that folder holds them, and
  downloads them there when the PATH holds none: devbox's are the ones a session runs as long
  as its agent directory holds neither. The tests name an agent directory of their own before
  pi loads. In the binary, the store's copies stand first on the PATH the carrier hands pi
  (unless `<agent directory>/bin` holds one, pi's own order).
- **C1.** A thin web UI written here: a `node:http` server and a page (the conversation, the
  composer, the list of threads, the dialogs), one `pi --mode rpc` child per thread, held to
  the same proof as a subagent. It listens on the loopback alone, with a token for each launch
  sent as a header and exact Host and Origin checks; the server itself sets and reads no cookie, while the page keeps one, sepia-theme, its theme choice alone; it forwards only the RPC
  commands of a list; it shows what a model writes as text; it connects to nothing by itself;
  a page cannot loosen the permission mode without a question.

Why not a fork (C2). Eight existing GUIs were read in their sources
(`.scratch/gui-study/etude-gui.md`). Two relay none of pi's extension dialogs, so that no
question of this package would reach the user; one does not run pi's coding agent; two need
Electron; one is a multi-agent product of 600 000 lines. The most mature and the one that
relays the extension UI best, agegr/pi-web (Next.js, MIT, served by Node alone), is about
117 000 lines and 854 packages against the 13 000 lines of this repository. It runs pi through
the SDK inside its own server, where nothing shows that a session loaded this package, and as
it ships it installs third-party packages from the page, starts subagents without the user's
extensions, renders raw HTML, has no authentication by default, sends the keys of
`models.json` to the page, lets the page open a terminal, and connects at start. Its way of
relaying dialogs (a queue, a replay when the page reconnects, time limits) is the model for
ours.

Before the payload is built (part B), a throwaway spike shows:

- a forged entry of jiti's cache and of Node's compile cache is ignored, with the caches
  turned off (`JITI_FS_CACHE`, `NODE_DISABLE_COMPILE_CACHE`) or kept inside the store;
- the environment handed to Node holds nothing that loads code before pi (`NODE_OPTIONS`,
  `NODE_PATH`, `NODE_COMPILE_CACHE`, the variables jiti reads; after the review of step 4, whole
  families: `LD_*`, `NODE_*` but three that load no code, `OPENSSL_*`, `JITI_*`, `GCONV_PATH`);
- the manifest of the store says what each entry is, and a start refuses an entry that is
  extra, missing or changed (after the review of step 4 the payload holds no link at all, and
  a manifest that lists one is refused);
- the deny rule on the store costs nothing on the lines of `test/everyday-lines.test.ts`;
- the rule on pi's credentials covers every form the carrier accepts
  (`sepia --pi=system auth …`).

The checkout form does not guess that it is a store: `bin/pi` never takes a file beside the
repository for a manifest.

## Consequences

- `task update` is replaced by two tasks: `task pin -- <version>` bumps the pin, and
  `task update:models` refreshes the model catalogs of the providers that have credentials.
  pi no longer updates itself for this repository.
- A second gate, `task check:standalone`, is to run the suites through the carrier, in a
  place where the pi of the checkout cannot be reached: a test that starts the pinned pi by a
  path of its own then fails, where the decoy of a run sees only the name `pi`. The guides
  call the binary verified only after it. Step 4 made it: the programs of pi's package are a
  decoy for the time of the run (`scripts/standalone-gate.mjs`), and a start of one fails it.
- jiti's file cache stays off in the binary, and jiti compiling this package's sources at each
  start cost a session about 1.5 s. The store carries instead jiti's own transforms of those
  sources, made at build from what pi's loader asks for and sealed by the manifest, and the
  launcher it is started through (`bin/pi-store`) hands them to every jiti pi makes, through
  jiti's `transform` option: a session answers in about half a second. It depends on pi's bundle
  taking `createJiti` from `jiti` when it first loads an extension; a pi that stops doing so
  fails the build of the store.
- Go enters the repository and devbox. The mutation runner covers it.
- The binary takes about 380 MB on disk per version (measured on pi 1.5.2: 77 MB of binary, 302
  MB of store) and needs a glibc host
  with a data directory that allows execution.
- Credentials entered for the binary live in its own agent directory: one more login.
- The repository owns a GUI and its local security surface. Its first version has no file
  pane, no terminal and no diff view.
- Step 5 carries the GUI in the payload, as sources and page files outside jiti's table (the
  server runs on the store's Node with its type stripping). `sepia self gui [--port N]`
  verifies and locks the store, keeps the lock across the exec of the store's Node on the
  server, and each thread re-enters the carrier by its absolute path with `--pi=embedded`: a
  thread verifies and locks the store on its own and gets the carrier's environment. The
  system modes are refused (status 2). A carrier moved or replaced while the GUI runs is seen
  by its identity at the next thread, which is refused with a word to restart the GUI; no
  executable is pinned. The GUI is a consent channel: an authenticated page answers the
  permission questions, which proves no person read them. The same-user limit above holds for
  the GUI too, its page files reread at each request included.
- Locked decision 4 keeps its meaning for the checkout. The binary writes no `AGENTS.md` link
  and merges nothing (the review of step 4: a merge into the agent directory raced pi's own
  writers and doubled the package): when the package runs from a store, the permissions
  extension reads the store's shipped `deny` and `ask` rules as a layer under the user's (its
  `allow` rules, mode and classifier are not taken, and a shipped rule cannot be removed, as a
  built-in one cannot), `config/AGENTS.md` of the running version is put first in the context
  files of every pi process, and the carrier creates `settings.json` and `keybindings.json` in
  its own agent directory where they are absent, never merged.
- A module of the store resolves nothing outside it by the ways it loads code (`bin/pi-store`
  holds node's resolutions and jiti's to the store). A reload never runs on a store that changed:
  the extension keeps the package's entries at its first load and ends the process when they
  differ at a reload, `/new`, `/resume`, `/fork` or a subagent's start; the agent may not write
  the folder of stores in any mode. A start locks the folder of its store; `self gc` keeps a store
  a pi runs from. A data root that is a link is followed; a `store` folder that is a link is
  refused.
- A stated limit: a process of the same user, outside the checks, can alter the store between
  a verification and a load, a subagent's load later in the session included; the next start
  refuses.
- Not covered: macOS, Windows, arm64, musl; a signature beside the checksums if the file
  leaves this machine.

## Order of work

1. One definition of the pi under test; `bin/pi`, the devbox PATH, the tasks, the guide;
   ripgrep and fd from devbox. Each behind `task check`.
2. The class fixes a second root and a second name need (a session that finds `permissions`
   from two roots runs nothing; `sepia` among the agent programs).
3. The spike above, thrown away.
4. The payload tree and its manifest, the carrier, the first start, then
   `task check:standalone`.
5. The GUI: the server and what it forwards, then the page, inside the payload.
