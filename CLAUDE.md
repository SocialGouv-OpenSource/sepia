# sepia

A pi package and its installer: makes [pi](https://pi.dev) behave like Claude Code. Permission
modes with an auto classifier, subagents over RPC, agent-to-agent messaging, ultracode
orchestration, provider switching, Playwright over MCP.

Commands live in `Taskfile.yml`; run `task` to list them. `devbox install && task` is enough to
get going. The user guides are `GUIDE.md` (English) and `GUIDE.fr.md` (French).

## GIT2-D paired task launch

Since signed main `7743910`, a strict operator can select two ready tasks in the GUI or
run `sepia-strict self tasks --session <session>.jsonl launch t1,t2`. Both
consume the same team budget. Each keeps its own workspace, GUI stop control
and publication receipt. The review identifies paths touched by both.
See the [qualification and limits](docs/git2d-qualification.md).
The installed strict launcher passed the two-task CLI and browser checks.

## UNDO — Private project checkpoints

From an idle strict project use `sepia-strict self checkpoints review` or
**Workspace checkpoint** in the GUI folder menu. Enable before a session,
then [review and restore selected files](docs/workspace-checkpoints.md)
after it ends. The previous image is shared across the project's sessions.
Restoring requires a fresh selection and explicit confirmation. The
original project and conversation history remain unchanged.

## GIT2-C operator review and file application

Only the trusted CLI/GUI operator can apply selected task files to the original
project or undo them. Each operation requires a fresh review, explicit file IDs
and confirmation. Task workers retain only their private projection. See the
[contract and recovery boundaries](docs/task-workspaces.md). Automatic replay
and R1 remain disabled.

## GIT2-B strict task launch and recovery

Strict CLI and GUI operators can run one ready Ultracode task in a private
workspace. The host checks a one-use order. Sepia reserves the claim and team budget
and owns the worker's input, provider endpoint and completion proof. The first
worker supports read, edit and write. Its result stays private. Archive and
deletion require an inspected revision and confirmation. No automatic replay,
R1 or host copy-back. See [the task contract](docs/task-workspaces.md).

[Qualification](docs/git2b-qualification.md) on `codex/git2b` combines verified
stages after a reboot and one isolated retry. Type checks, Go packages, 3,624 unit
passes, 48 sampled checks, 14 full families and 421 E2E passes (9 skips)
are bound to the same production sources. All 1,273 selected mutations were
detected. The original 12-second readiness failure remains unexplained. No live
model, Debian package or installation was tested in this lot.

## GIT2-A native task workspaces — 2026-12-13

`carrier/product/tasks_linux_amd64.go` adds a host-only owner for fresh task attempts;
`resource.Pool` supplies aggregate native quotas and `sessiond` binds fresh leases to
their exact task mode. Each writer has a private bounded projection without Git
metadata. Admission and failed cleanup remain charged; release/archive deletion
are explicit and revision-bound. See `docs/task-workspaces.md` for the contract.
The native foundation was qualified separately from the GIT2-B integration above.

Qualified: 102 top-level Go passes (one direct namespace helper skip exercised by
its parent), typecheck, 10 existing-runtime CLI/GUI regressions, and 113 selected
mutation cases detected (98 retained plus 15 corrected/remaining). All 6,695 mutation
entries have one matching source occurrence. Native tests use synthetic writers;
CLI/GUI regressions use scripted providers. Sol reviewed sources and execution
proofs without a high/critical finding. The two superseded failing receipts remain.
One disposable copy peaked at 2,207,858,688 allocated bytes; its owner completed
explicit finish and descriptor cleanup. Compact evidence: `git2a1-evidence` under
`~/.codex/sepia-recovery/`. Main/install unchanged, feature worktree retained,
Claude notified after release. No global gate, live-provider call, package/install,
push, host copy-back or automatic replay in this native-only lot.

## Layout

| Path | Role |
|---|---|
| `extensions/permissions/` | modes, rules, bash analysis, decision engine, classifier |
| `extensions/subagents/` | `agent`, `send_message`, `list_agents`, `stop_agent`; RPC runner; team mailbox: reads and writes at most 1 MiB of UTF-8 JSON per message or member record, including the envelope; validates the full broadcast before depositing messages; archives oversized inbox records without delivering them |
| `extensions/shared/ultracode-workspaces.ts`, `workspace-directory.ts` | GIT1 bounded task-directory observations and current read-policy/device-inode inspection; operator attach/inspect in `extensions/ultracode.ts`, historical path-only `team_tasks` replies; no Git creation, delegate cwd change, writer isolation or undo |
| `extensions/*.ts`, `extensions/web/` | `todo`, `ask_user`, `/ultracode`, `/provider`, `web_fetch`, `web_search` |
| `extensions/offline.ts`, `scripts/egress.mjs` | keeps pi from reaching out on its own at startup, and the check that shows it: the pi under test started on a terminal, then bare over RPC, each start under strace and behind a proxy of its own that lets nothing out; counted are what reached that proxy and every connect, sendto, sendmsg and sendmmsg to an IPv4 or IPv6 address beside it, credited to the start that made it, which is over when every process it left has ended; without a strace that traces a program the check ends with status 2; a pi that did not come up ends the check with status 3 and what it wrote, never with a count |
| `scripts/egress-trace.mjs`, `test/egress-trace.test.ts` | how strace is started for a start of the egress check, and what its trace holds beside the proxy; the reader held on calls strace wrote of real programs |
| `test/e2e/egress-check.ts`, `test/e2e/egress-check.e2e.ts` | the egress check held on programs put in the place of pi: one that reaches out beside the proxy, in a namespace without network, one that reaches out once it is told to end, one that does not end; and what the check needs to count at all |
| `agents/` | built-in agent definitions |
| `config/` | defaults merged into the agent directory by `task apply` |
| `scripts/apply.ts` | the merge; `scripts/mutate.mjs` the mutation check; `scripts/tap-results.mjs` what a run of the tests says of them and what that makes of a mutant (a test marked todo or skipped is neither passed nor failed, a suite is no test, a file that did not load is a mutant that did not run); `test/mutation-runner.test.ts` the runner on a copy made of its scripts and of tests of its own |
| `bin/pi` | pi as `package.json` pins it: a node script that finds the repository from its own real path, reads in the manifest of pi's npm package which program is `pi` (the manifest opened once, without waiting, checked and read by that descriptor; the program a file of pi's package by the path the kernel reaches, the package folder followed through its links too), and runs it in its own process; the script of that process stays `bin/pi`, so a subagent, started as node on that script, comes through it again; the `pi` of a devbox shell, where `devbox.json` puts `bin/` first on the PATH |
| `test/pi-under-test.ts`, `test/pi-under-test.test.ts` | the one definition of the pi the tests and the scripts start (`piStart`: `bin/pi`, or the launcher `SEPIA_PI_UNDER_TEST` names), and `PACKAGE_ROOT`, the root the end-to-end tests hand this package to a pi from (an agent directory that `scripts/apply.ts` makes lists the checkout that script is in); `packageUnderTest(env)`, the root of the package the pi under test loads (the checkout for `bin/pi`, the store's `pkg` a launcher that carries the package names by `self path` for that environment's data root); `bin/pi` held to the pinned version and to how it starts pi; the sources and the tasks read for a pi started any other way, which is an early warning: the decoy of `scripts/scratch.mjs` is what holds it |
| `docs/adr/` | the decision records |
| `test/*.test.ts` | unit tests of pure logic |
| `test/screen.test.ts`, `test/startup.test.ts` | every extension loaded with a pi that records: what a tool draws, a notification, the task list, fed text that acts on a terminal; a start of the permission checks that fails |
| `test/git-repository.test.ts` | real repositories made with git: which one git finds from a directory, and whether its configuration makes git run anything else |
| `extensions/permissions/configuration-keys.ts`, `test/named-code.test.ts` | which keys of pi's configuration name code, held against pi's own schema; what a configuration names, with the real extension loaded by a pi that records (`test/loaded-permissions.ts`) |
| `test/guarantee/git.ts` | repositories built to make a read-only git command do something else: every key called inert, every hook, a partial clone, submodules checked out or not, paths through a link, a planted repository behind a `.git` git passes over |
| `test/guarantee/discovery.ts` | the repository the engine finds from a directory against the one `git rev-parse` gives, on 2432 generated states of a folder named `.git` |
| `test/guarantee/tools/` | pi's own file tools under the real extension: generated calls of read, write, edit, grep, find and ls, judged in the five modes, those let through run by pi's code under strace; `planted.ts` puts rg, fd and fdfind where pi works and in the folders its grep and find search, under each kind of entry of the PATH and in a folder made after the session's first decision; `seen.ts` reads in the trace of the run what the calls did |
| `test/guarantee/started.ts` | a folder of the PATH inside the hostile project (by its full path, as `bin`, as `.`, as an empty entry, not at all, and, by its full path and through a link beside the project, made after the session's first decision), with a user's git configuration and environment; the entries that lead into the project are looked for once, when the case is built, and handed to every decision, as a session does; each line let through is run once to see which names it looks up (a first run that does not end is given three times as long once, and a line that never ends is counted as not judged), a program is put under each, one name and one place at a time, and a line still let through is run; no list of names |
| `test/guarantee/keys.ts` | every key of its configuration the git of the run lists (`git help --config`), alone in the user's own file, with four values, under git lines that only read: what it makes git start in the project; a key written for one of a set git knows is set for members of it (every kind of signature, a `gitdir:` condition true for the case), and a run tells the keys it set under a name nothing of the project gives |
| `test/guarantee/observe.ts`, `test/guarantee-observer.test.ts` | what a traced run did, process by process: the directory each is in, shared by the processes made with CLONE_FS, the file each start names and what started it, the names looked up in a watched folder, a call that never returned counted; a start by a name through /proc counted as one of the project, a name the kernel reaches nothing at judged where it stood; the reader held on traces strace wrote of real programs |
| `test/guarantee-harness.test.ts` | the families `started` and `keys` without a line run: a case judged as the real extension judges it in the same project, a first run that does not end, the status a run ends with, the keys as they are set, held against git |
| `test/grep-tool.test.ts`, `test/calls-together.test.ts` | pi's own grep, then the extension's look at its result; the calls of one message, decided together |
| `test/fixtures/pi-package.ts`, `test/fixtures/own-agent-directory.ts` | pi's own tools as the tests load them: once an agent directory of the test's own is named, so that pi's grep and find start the ripgrep and the fd of the PATH |
| `extensions/shared/regular-file.ts`, `extensions/permissions/json-file.ts` | the one reader of a file this package opens by itself, and of a JSON file as pi reads it |
| `test/guarantee/words.guarantee.ts` | the analysis against the real bash, on generated lines: the words a program is passed around a redirection, where a here-document ends |
| `test/guarantee/order.guarantee.ts`, `test/line-order.test.ts` | which command of a line may start before which has ended: the claim of the analysis against both bash on generated lines (107 constructs of bash's manual, alone, inside each other and at random; the expansions of one command, each piece in every place among its words, its assignments and its redirections, and each compound command against its redirections: 14 556 lines in the whole file), and each program that runs the command it is given against itself; what `decide()` answers by the order of a line, with a real archive unpacked by both bash where the order decides what is read |
| `extensions/permissions/bash-analysis.ts` | the analysis of a shell line: its words as bash cuts them, the shape of each word beside the word (`wordShape`: each quoted, escaped or substituted part one placeholder), by which the variable a redirection is given is told (`variableIn`), which segment may start before which has ended (`order`, read by `behindOneOf`), which operand a copy, a move or a link writes and when that cannot be told (`transferRead`), what changes no file (`runsNothingThatWrites`), the texts bash itself evaluates and the words that are data to it (`evaluatedLate`, `handsItsWordsToAProgram`, `BUILTINS_GIVEN_A_COMMAND_LINE`), what bash runs with no lookup (`ranByBashItself`) |
| `test/late-texts.test.ts` | the texts bash itself evaluates, each list held against both bash: the builtins given a command line by an option, the texts evaluated late and the words that are data because a program is handed them, the lines a variable that is run is given; the variable a redirection is given, on generated words in front of every operator |
| `test/fixtures/redirection-variables.ts` | the words in front of a redirection operator that bash may take for the variable it stores a descriptor in (98 words, 14 operators and targets), the lines made of them and the driver that says what bash passed and ran: shared by `test/late-texts.test.ts` and `test/guarantee/words.guarantee.ts` |
| `test/transfer-grammar.test.ts`, `test/e2e/written-operand.e2e.ts` | which operand a `cp`, an `mv` or an `ln` writes, by the grammar of the program held against the installed ones (each option of their `--help`, each beginning of a long option); a session in which one pattern names the folder of the PATH with another folder |
| `test/link-entries.test.ts` | where an `ln` makes its links, held against the installed programs: 35 lines run by the `ln` of the PATH and by the host's, every entry made, replaced or renamed held to a rule on writing that place, and the entries a wider reading would name held to run |
| `test/above-rule.test.ts` | the folders above the files of a rule, shape of pattern by shape, held against both bash: a link to the folder then a read through it, refused where both print the file and let through where neither does; a move and a copy where no file of the rule stands yet; the bounds of the look below a folder |
| `test/e2e/link-entry.e2e.ts` | four sessions: `ln -s evil/.pi .` in acceptEdits and auto, each also under a rule that allows `ln`: one dialog with the reason and the entry, the link made neither before the answer nor after a refusal |
| `test/changes-no-file.test.ts`, `test/looked-up-names.test.ts` | the forms of a line and the builtins that change no file, each run in both bash with the folders listed before and after and under strace; which words of a line are looked up in the PATH: none for a builtin of bash and its words, git under each name a line gives it, a line that goes to a directory that is no folder |
| `test/guarantee/` | lines the engine lets run unasked, run in the real bash under strace in a hostile project, inside a namespace that can write nowhere (`task test:guarantee` a sample, `task guarantee` every line) |
| `test/real/sessions.ts` | seven sessions against a real model (`task test:real`, with a provider's credentials in the environment): not part of the gate |
| `test/e2e/` | real `pi` processes driven by `test/fixtures/fake-provider.ts`; `terminal.e2e.ts` reads pi's own screen under tmux |
| `test/everyday-lines.test.ts`, `test/fixtures/everyday-lines.ts` | the lines people and agents write every day, held to "allowed" in bypass with the rules a new installation has, but the ones a stated reason holds back; and, with the lines that name the programs of a project (`LINES_AROUND_PROGRAMS`), judged as before in acceptEdits, auto and plan in three layouts where the session's own programs lie in its workspace: this repository started from `bin/pi`, a session in the home directory, a relative entry at a monorepo root, but the lines each layout holds back, with what is said of them |
| `extensions/shared/folder-entries.ts` | the one listing of a folder by the bytes of its names |
| `test/web.test.ts`, `test/e2e/web.e2e.ts` | a page read in a time that grows as it does, a redirect held to the address asked; real pi against servers of the machine |
| `scripts/scratch.mjs` | a temporary directory for each run of the tests, removed when it ends, above which git looks for no repository (`GIT_CEILING_DIRECTORIES`, the folder of the runs), and a decoy for the name `pi` first on the PATH of the run: a run in which `pi` was started by its name alone ends with status 3, its starts listed; the decoy is made through the descriptor that holds the folder of the run, and no command is started when another object stands under the name of the run; with `SEPIA_PI_UNDER_TEST` set, a run says once on its error output which launcher its tests start; every test task, the egress check and the mutation runner go through it |
| `test/scratch.test.ts` | the folder of a run held by a descriptor: what is removed, and what a process the run left behind cannot make it touch; the decoy of a run, made in the folder the run holds whatever stands under a name; the launcher a run says it tests; the tasks read for a run of the tests that does not go through the script |
| `bin/pi-store`, `test/pi-store.test.ts` | the launcher a store of the standalone binary is started through: the transforms of this package's sources the store carries handed to the jiti pi's loader makes (its file cache off), a source the table does not hold ending the process (127), every resolution a module of the store asks for held to the store (node's resolve hook, in every worker too, and jiti's own resolver), then `bin/pi` in the same process; held on a package whose pi loads its extension as pi's bundle does, with the table made as the build makes it (`transformTable`, `writeTransforms` of `scripts/payload.mjs`) |
| `carrier/`, `scripts/elf.mjs`, `test/static-carrier.test.ts` | the carrier of the standalone binary (Go, standard library, built static: `CGO_ENABLED=0`, and `task standalone` refuses a carrier that names a program interpreter); `hold.go` the folder of stores and the lock a start holds on its store, `defaults.go` the comfort files it creates when absent, `gui.go` `self gui` and its lock of the user's interface (below), `launch.go` the desktop launcher (`self launch`: a folder picked, one instance per user — the lock of `self gui`, handed to the server it starts as descriptor 3 —, the server's one-time address held in the launcher's memory alone — cut in its journal and on its output —, opened again for a second click through a socket of the instance's 0700 folder that takes the user's own connection alone, reads `open\n` or `open\t<folder>\n` within 4110 bytes and 1 s, hands the folder made real to the server's input as a line `dossier\t<path>\n`, says it nowhere else, and answers only « ok » or a fixed text; a cancelled picker opens the page of the instance that runs; `self quit` the action that ends the user's interface, one started in a terminal and the per-folder ones of older launchers included, walking `<XDG_RUNTIME_DIR>/sepia/` and `<data root>/run/`) |
| `debian/`, `scripts/deb.mjs`, `Taskfile.yml` (`task deb`) | the Debian package of the standalone binary and of the desktop application, named `sepia-code` (Ubuntu's and Debian's archives hold a `sepia` of their own, an Emacs mode for Perl at 0.992: it conflicts with and replaces this application's `sepia (<< 0.2)` alone, its docs under `/usr/share/doc/sepia-code`, `packageName` of `scripts/deb.mjs` reading the name from `debian/control`): `/usr/bin/sepia` and `/usr/bin/sepia-desktop` beside it (both 0755), the desktop shortcut that opens the window (`StartupWMClass=sepia-desktop`) with its actions « Quitter sepia » (`sepia self quit`) and « Ouvrir dans le navigateur » (`sepia self launch`), the icon in the sepia identity (its sizes in PNG, each folder made with its icon, where a renderer is on the machine), the copyright and the changelog; the copyright is `debian/copyright` with a paragraph for each work the two programs carry (`scripts/copyright.mjs`): every npm package of the payload by its manifest's licence and the licence files it ships, the official Node by its LICENSE, ripgrep and fd as `RUST_PROGRAMS` states them for the version the payload carries, Go and each Go module `go version -m` names by the module cache's licence files; each file read is held to the manifest of the payload the binary says it carries (`sepia self version`), each module to the sum it was linked with, and a work whose licence cannot be named, a licence with no text, or a Go module replaced by a folder outside this repository (which has no sum) stops the build; `Depends` from `dpkg-shlibdeps` on the staged `sepia-desktop` (`dependsOf`: a scratch folder of the build's own with a minimal source control and the program under `debian/sepia/`, the machine's tools alone on the PATH), `librsvg2-common` recommended for the window's SVG icon; built without root (`dpkg-deb --root-owner-group`), reproducible on one machine — the version and the epoch come from `debian/changelog`, held against `package.json`'s version, and two builds of one tree on one machine give one file; another machine links other libraries |
| `test/package/deb.test.ts`, `test/mutations-l9b-package.mjs`, `Taskfile.yml` (`task test:deb`) | the package built twice and compared, its tree held to what `debian/` stages (contents, modes, control fields, md5sums, no folder left empty), its copyright to every package the payload's manifest lists and every module `go version -m` names, each refusal of `scripts/copyright.mjs` on a payload and a module cache of the test's own, its `Depends` to every library the machine's `ldd` names for `sepia-desktop` (what the program needs by name in `Depends`, the rest in the installed closure of those packages, nothing of `/nix/store`), its `Recommends` to the package of the module gdk-pixbuf's cache names for SVG, `go version -m` holding the tags of `task desktop`, `desktop-file-validate` and the groups of the shortcut it installs, the binary of the package answering `--version` and `sepia-desktop --help` answering with no screen, from where it was unpacked |
| `desktop/`, `desktop/internal/`, `test/desktop-routes.test.ts`, `test/mutations-desktop.mjs`, `scripts/desktop-check.sh`, `test/desktop-check.test.ts`, `Taskfile.yml` (`task desktop`, `desktop:check`, `desktop:test`) | wave L9-B, the desktop application (ADR 0002): a Go module of its own (`sepia/desktop`, Wails v2.14.0 and godbus, `sepia/carrier` replaced by `../carrier`); `main.go` and `app.go` (tag `desktop`) the window — the lock taken before `wails.Run`, the proxy as the only handler, no Wails single instance, the eight bindings, the frame guard at each `DomReady`, SIGTERM and SIGINT ending with 128+n, `--help` before GTK starts —; `bring.go` and `bring_export.go` (tags `desktop,webkit2_41`, cgo) the window's own GTK handlers of a drop and of a Ctrl+V on the webview, what they bring kept by `brought` (pure Go: 10 s, once, an image by its first bytes, 50 MiB and 4 at most) for the binding `Brought`; `navigation.go` and `navigation_export.go` (tags `desktop,webkit2_41`, cgo) the navigation policy: the webview found among GTK's windows, its `decide-policy` asking `window.MayNavigate`, `wails://wails/` alone passing in every state, a new window never; the core, pure Go without cgo or Wails (`task desktop:test`, inside `task check`): `proxy` (the page at `wails://wails/` in front of the one server, states starting/ready/ended and their views, a page token for `Code()`, the closed routes of `routes.json` held by `test/desktop-routes.test.ts` against `PAGE` and `ROUTES`, the theme written in the place of `<html data-theme-anchor`, the root's first attribute whatever its `lang`, one stream of each kind per page, the page's body read whole within `mostBody`, a 3xx of the server and an answer without its policy — node's own parser's — answered by the proxy itself), `loopback` (the one client of the server, for the proxy, the trade and D2's snapshot: no proxy of the environment, no redirect followed), `children` (`<carrier> self gui --desktop`, the lock as descriptor 3, one input pipe, the journal, one SIGKILL to the group once the leader has ended and before it is reaped, no signal after), `supervisor` (the lock and the reopen socket with `open`, `window` and `quit`, the restart, D1, D2, one native question at a time), `bridge` (the bindings' validators, the logger), `state` (`<data root>/desktop/state.json`), `notify` (godbus), `window` (what the window decides without Wails: its environment, the portal's dark preference, its place, the bindings, where it may navigate and what it says of an address it did not go to), `fakecarrier`; built on the host outside devbox (`task desktop`: `/usr/local/go`, the system's gcc and pkg-config, tags `desktop,webkit2_41,production`), `task desktop:check` (`scripts/desktop-check.sh`, in bash and the host's programs alone, its refusals held one by one on what ldd and `go version -m` say in `test/desktop-check.test.ts`) holding the tags exactly and refusing an inspector, a build without cgo, without `-trimpath` or with a version-control stamp, WebKitGTK 4.0 and `/nix/store`; the page's side is `gui/page/desktop.js` (`test/gui-desktop.test.ts`) |
| `carrier/instance/` | what the supervisors of the user's interface share, moved out of the carrier's `package main` (Jo's D3) and imported by the carrier and the desktop: the data root and the agent directory (`environment.go`, `agent.go`), the instance folder, its private files and its lock (`files.go`: `TakeLock`, `OpenPrivate`), the server's output and its redaction (`output.go`), the reopen socket, its grammar (`open`, `window`, `quit`) and the opener (`reopen.go`); built with `CGO_ENABLED=0` |
| `extensions/shared/provider-store.ts`, `extensions/shared/pi-lock.ts`, `test/provider-store.test.ts`, `test/fixtures/concurrent-writer.ts` | lot U3-0a, the one writer of a provider, for `/provider add` and `/provider remove` and later the GUI's server: models.json changed under the lock pi's discipline gives a file of the agent directory (a folder `<real path>.lock` made by `mkdir`, stale past 30 s, refreshed while held: proper-lockfile 4.1.2 as pi 1.5.2's `AuthStorage` takes it, which pi's package does not export), held to the revision the caller read (`readModels`; a file changed since is `conflict`, never written over), changed in its text alone (only the span of the provider written or removed; every other byte kept, a mark and a comma before a closing bracket included), a file with `//` comments not written, replaced atomically (a draft 0600 renamed over the real path, a link kept); a key in auth.json, written in place under pi's own lock as pi writes it, `{type: "api_key"}`, escaped as a literal (`literalKey`: `$` doubled, a leading `!` written `$!`, read back as typed by pi's `resolveConfigValue` and `AuthStorage`), `sk-ant-oat` to an address that is not Anthropic's said (`subscriptionToken`); models.json first, auth.json second, the definition put back when the key cannot be written (`partial` where it cannot be), the key taken out first on a removal; every refusal a fixed code; held against itself and against pi's `AuthStorage` in processes writing at once |
| `extensions/shared/agent-grants.ts`, `extensions/subagents/grants.ts`, `test/agent-grants.test.ts`, `test/e2e/profile-grants.e2e.ts` | U5 private provider/account authority, bounded locked consent, immutable profile snapshots and physical project/session scopes; canonical pi model resolution before every common start, private per-launch leases and checks at send/receive/new-turn boundaries; sticky revocation, current turn completion and profile-edit revocation before write; safe GUI status/API and stale-revision refusal |
| `extensions/shared/profiles.ts`, `test/profiles.test.ts` | the profiles' file `<agent directory>/sepia/profiles.json` (schema 1: `id` `pr_` and 16 random bytes, `name`, `provider`, and optionally `model`, `thinking`, `classifier`; `default`), its only reader and writer: every field bounded (`MAX_PROFILES` 64, `MAX_NAME` 80, `PROFILES_BYTES`), read with no link followed and changing nothing, a change applied under pi's lock to the file as it stands then (`changeProfiles`), set aside only when it is no JSON or not the schema, never written over what cannot be read or a newer version, written atomically from the first change; a default while there is a profile (the first made, then the one chosen, the first left when it is removed); optional expected snapshot compared under the lock for stale-editor conflicts (U3-3) |
| `extensions/shared/session-profile.ts`, `extensions/shared/session-profile-extension.ts`, `test/session-profile.test.ts`, `test/e2e/session-profiles.e2e.ts`, `test/fixtures/profile-session-probe.ts` | per-session profile snapshots and overrides; serialized transitions, durable pending choices, checked rollback and effective state, per-session classifier precedence without an implicit provider fallback; pi runtime persistence across reload and fork, initial selection and busy transitions with scripted providers |
| `gui/profiles.ts`, `gui/page/profiles-panel.js`, `test/gui-profiles.test.ts`, `test/gui-profile-page.test.ts`, `test/mutations-u3-session-profiles.mjs` | GUI CRUD and default with stale-editor checks, proven internal profile commands, first-send choice, quick model/thinking/classifier overrides and monotonic display revisions; HTTP/process/page regressions and mutation guards |
| `extensions/shared/classifier-defaults.ts`, `test/classifier-defaults.test.ts` | the default classifier's model of each provider of pi 1.5.2's catalog (Sonnet where a provider sells it, Jo's choice; else the provider's small reasoning model), held to that catalog; the session classifier precedence uses this table (U3-3) |
| `extensions/shared/data-root.ts`, `test/data-root.test.ts` | the data root and the runtime folder of the user's interface as the carrier reads them (`dataRootOf`, `runtimeFolderOf`), read by the permissions (the built-in denies on `<XDG_RUNTIME_DIR>/sepia/**`, `<data root>/run/**`, `<data root>/desktop/**`) and the GUI alike, held against the carrier's own `DataRoot` built and run on 180 generated environments |
| `test/fixtures/thread-time.ts` | the processor time of the calling thread (`process.threadCpuUsage`), what every cost bound or ratio of a test's own thread measures: the wall clock stays for what waits or runs elsewhere |
| `scripts/desktop-smoke/`, `desktop/smoke/`, `Taskfile.yml` (`task desktop:smoke`) | the WebKit smoke of the built `sepia-desktop`, a gate: scenarios (1)–(23), each in a confinement of its own (`confine.sh`: `env -i`, `unshare -rnmpf` with the loopback, `dbus-run-session` on a private bus with no service folder, `xvfb-run` at 1440×900 drawing in software through mesa's EGL vendor where the machine has it, every XDG folder and the home under the scratch), driven by `inner.sh`, `lib.sh` and `scenarios.sh` against the real carrier with the fake model of `test/fixtures/fake-provider.ts`; each fact a line of `verdicts`, the run red when one fails; fakes of the notification server (`desktop/smoke/fakenotify`), of `xdg-open`, of `zenity`, a test proxy that relays and plants (`desktop/smoke/smokeproxy`, `SMOKE_FROM_CHECKOUT`, `SMOKE_DEFECT`), a GTK drag source (`dragsource.c`, a file or a link as `text/uri-list`), a page of another origin served on the loopback (`python3 -m http.server`), the display's keyboard layout (`setxkbmap`); needs xvfb-run with xauth, dbus-run-session, unshare, ip and ss, xdotool, xprop, xwininfo, ImageMagick, curl, jq, gdbus, flock, metacity, python3, setxkbmap, gcc with GTK 3's development files and Go at `/usr/local/go` on the host |
| `carrier/launch_test.go` | the launcher driven with fakes: a picker and an opener of the test's own first on a PATH the test controls, a server of the test's own (the test binary, `TestFakeGuiProcess` of `carrier/gui_test.go`, through the real `holdGui` and the descriptor 3 handed) under the command line the real one has, in a throwaway `XDG_RUNTIME_DIR` and data root; first start, reopen of the last address, another folder handed to the running instance as a line of its input, a stale lock, what another user could read refused, no picker, a cancelled picker opening the page, the reopen socket answering its user alone, refusing an unknown request and bounding what it reads, the folder said nowhere, an interface started in a terminal said, `self quit` walking the data root's folder too, the action ending only what the locks name |
| `test/shipped-defaults.test.ts`, `test/e2e/shipped-defaults.e2e.ts`, `test/e2e/store.e2e.ts` | the binary's shipped deny and ask rules and instructions, read from its store (`runsFromAStore` of `extensions/shared/carrier.ts`); a module of the store that loads nothing from outside it, through the binary |
| `extensions/shared/verified-store.ts`, `test/verified-store.test.ts`, `test/fixtures/hold-a-store.ts`, `test/e2e/store-reload.e2e.ts` | the guarantee that a reload never runs on a store that changed: the package's entries kept at its first load, looked at again before a reload, `/new`, `/resume`, `/fork`, a later start and a subagent's start, a change ending the process (127); the built-in deny on writing into the folder of stores |
| `gui/`, `test/gui-*.test.ts`, `test/fixtures/gui-page.ts`, `test/fixtures/gui-scripted.ts`, `test/e2e/gui.e2e.ts`, `test/e2e/gui-browser.e2e.ts`, `test/e2e/browser.ts`, `test/mutations-gui.mjs` | the web UI of ADR decision C1: `node gui/server.ts [--port N]`, a server on 127.0.0.1 alone; the page ES modules of `PAGE`, built through `gui/page/dom.js` alone; a closed list of pi's records sent to the page (`FORWARDED`), and a bounded state of each thread (`gui/thread-state.ts`: the latest status and widget per key, the run, its tool calls, the child's end) in a snapshot held under 12 MB; the printed address carries a one-time code the page trades once (`/api/key`) for a key it keeps in memory and sends in a header, a new address printed each time one is spent; held in the host's headless Chromium (`SEPIA_BROWSER`; a missing browser is a failure); exact Host and Origin, a list of forwarded RPC commands (never `bash`), one `pi --mode rpc` child per thread used once it shows this package's `permissions` (the subagent runner's proof), dialogs queued and replayed, text spelled out by `printable()` of `extensions/shared/visible.ts` served to the page; a thread ends at the close of its child's output, never at its exit (or 1 s of idle output after it, `child-output.ts`), and no question is queued once its input has ended; `close()` answers the requests in flight 503; `checkGui` of the build refuses a module of the GUI's graph that resolves outside the tree; its sessions run through the binary too, the one of a child without this package skipped there; the transcript is read as Markdown parsed into a closed tree (`page/markdown.js`, no DOM, structure cut on space, tab and LF) and drawn by `dom.js` alone, an address written only by `link()` (`URL.parse` with no base, http(s), no user name, the host shown), tool calls as cards (`page/cards.js`: planned, awaiting decision, running with a 64 KiB tail kept for the 4 calls updated last, ended, interrupted), one "Détails" toggle, a message cut at 100 000 characters and a snapshot drawn in slices; while a run goes Enter steers and Alt+Enter queues (`prompt` with `streamingBehavior`; `steer`, `follow_up` and `clear_queue` are not relayed, the queue shown read-only from `queue_update`), Escape interrupts unless a question waits, Up recalls; images pasted or dropped on the composer, drawn on a canvas at 2000 px at most and re-encoded so a message holds 3 MiB of base64 at most, checked by type and magic bytes in `forwardedCommand`, a route-specific body bound for `/api/command`, and their data taken out of every record the child writes as it is read (`gui/images.ts`); a row under the composer (`page/settings.js`) shows the mode (changed only by the package's own question), the model and thinking level (`get_available_models`, `set_model`, `get_available_thinking_levels`, `set_thinking_level`), the context gauge ("inconnu" when pi gives none), tokens and cost, and compacts (`compact`, refused during a run or a question, a request limit of its own); every answer of pi a page receives goes through `answerOf` of `gui/protocol.ts`, a list of what is kept per command (a model's address and headers never reach the page); the session's state and stats are refreshed one request at a time when a page joins, at `agent_settled`, `compaction_end` and after a change of model or level; the to-do list is a panel of its own above the composer, the agents a card's rows; one attention stream per page (`/api/attention`, at most 8) says of every thread whether a question waits, a run goes, a run ended unseen (kept by the server, cleared when a page opens the thread) or its child exited, and the page notifies a thread that is not on screen with a fixed text, the permission asked on a click (`page/attention.js`); every colour is a token holding light-dark() of its two values (`page/style.css`), the theme the page draws — Système, Clair or Sombre — chosen on the page and kept in a cookie for the host, whatever the port, applied before the first paint (`page/theme.js`, `html[data-theme]`), and the contrast of every drawn text against its ground is computed by a test and audited in Chromium; `@` in the composer offers the paths the thread has shown (`page/mentions.js`: the path arguments of its tool calls and the user's earlier mentions, a name `showsAsItself` refuses or that holds a private-use character counted and not offered; Enter or Tab writes the name chosen, a name typed whole is sent as typed); the saved sessions of each folder (`gui/sessions.ts`, `page/sessions.js`): pi's sessions kept under `<agent directory>/sepia/gui-sessions/<digest of the folder's real path>`, and `gui-sessions/private` for « Sans dossier » (folders 0700, handed to each thread with `--session-dir`), listed newest first (200 shown for a folder alone, 500 searched, 10 000 entries looked at, each file read within a budget of bytes and time, what was not read counted and said), a session opened in one live thread across the user's servers (a unix socket named after the file in `<agent directory>/sepia/holds`, a folder of the user's alone), refused when its header names another folder than its group's, checked again after pi read it (the same file, the same header, the thread stopped otherwise), each child refusing to run outside the folder the server named it (`SEPIA_GUI_PROJECT`, one per thread, taken out of the environment at load), its history drawn as pi rebuilds the branch it resumes (held against `buildSessionContext` on generated files), renamed, and forked from a message (`get_state` asked after every `fork` whatever pi answered, a fork whose session runs in another folder stopping the thread); the review of changes (`page/review.js`, `extensions/shared/change.ts`): beside a question the permission extension publishes the change it asks to approve (the `sepia-change` widget, matched to the question by its title, which a model cannot write), drawn as a diff of each replacement whole — a thread's pi pages its RPC questions for a page that scrolls (`SEPIA_GUI_HOST`), the terminal keeps its pages — and a panel of the thread's changes made from the edit results' `details.diff`, grouped by file, bounded (`MAX_DIFF_ROWS`, `MAX_CHANGES`, `MAX_VIEW_ROWS`, `MAX_VIEW_CHARS`, `MAX_CALL_FILES` of `page/bounds.js`), a block a view no longer shows let go; the design « Atelier » (lot D2): three columns — the panel of every folder's sessions (wave L9-A, its own row below), the thread, the workshop (`page/atelier.js`: the background agents and the commands that run with how long each has been silent, the tasks, the changes, the context) — a bar with the run line, the pending question, the next error and the next wait, each tool call one ledger line (`page/kinds.js`: a French kind, its key argument, its measure; states with a sign each, « En attente » after `QUIET` of silence, « Refusé », « Annulé »; a script's calls nested by `parentToolCallId`), turns folded under a digest, consecutive ended reads grouped, icons drawn by `icon()` of `dom.js` alone from its frozen `ICONS` (`svg` and `path` in the closed table, `d` refused to `set()`), a tab of a diff drawn as indentation (every other control character still spelled out), the state row folded behind « … » under 720 px, breakpoints at 1200 and 720 px audited in Chromium at 1440, 900 and 420 in both schemes (`test/fixtures/gui-scripted.ts`, a scripted thread with its own server) |
| `carrier/gui.go`, `carrier/gui_test.go`, `gui/launch.ts`, `gui/shutdown.ts`, `test/gui-launch.test.ts`, `test/gui-lifecycle.test.ts`, `test/gui-exit.test.ts`, `test/gui-payload.test.ts`, `test/e2e/gui-standalone.e2e.ts`, `test/e2e/gui-standalone.ts` | step 5: `sepia self gui [--port N]` (embedded only, the system modes refused with 2) takes the lock of the user's interface before it touches the store (L9-A: a flock on `<XDG_RUNTIME_DIR>/sepia/gui-<sha256 of the agent directory's real path>/lock`, `<data root>/run/gui-…` without `XDG_RUNTIME_DIR`, written `pid\nagent\n` by the start alone; a second start ends with 1 and says how to add its folder from the running page; the launcher's lock taken as descriptor 3 only when it is that file by device and inode; `--launched` the internal word after which the server reads the launcher's lines on its input, `readLauncherLines` of `gui/launch.ts`), keeps it across the exec, verifies and locks the store, keeps the lock across the exec of the store's Node on `gui/server.ts`, and each thread re-enters the carrier by its absolute path (`--pi=embedded --`), verifying and locking the store on its own; a carrier moved or replaced is seen by its identity at the next thread; SIGINT and SIGTERM end the threads, then the server, with 130 and 143; the carried sessions, skipped on a checkout |
| `gui/folders.ts`, `gui/private-removal.ts`, `gui/page/listing.js`, `gui/page/triage.js`, `gui/page/panel.js`, `gui/page/folders.js`, `gui/page/keys.js`, `test/fixtures/gui-l9a-api.ts`, `test/gui-l9a-api.test.ts`, `test/gui-folders.test.ts`, `test/fixtures/remove-private.ts`, `test/gui-panel-model.test.ts`, `test/gui-panel.test.ts`, `test/mutations-gui-l9a-server.mjs`, `test/mutations-gui-l9a-page.mjs`, `test/mutations-gui-l9a-panel.mjs`, `test/mutations-gui-l9a-launch.mjs`, `test/gui-holds.test.ts`, `test/mutations-gui-l9a-hold.mjs` | wave L9-A, the GUI across folders: one server for every folder of an agent directory (`holdServer` of `gui/sessions.ts`, the socket `server` of `<agent directory>/sepia/holds`: 0700, checked on its descriptor, no link; a socket a killed process left is taken again, one a live process holds is not, `test/gui-holds.test.ts`), each thread in its own folder (its working directory, `SEPIA_GUI_PROJECT`, `--session-dir`, the agent directory resolved once by its real path); the contract of every answer and stream record as data (`gui-l9a-api.ts`, its checker refusing a key it lacks or does not have); `folders.ts` the only reader and writer of `<agent directory>/sepia/gui-folders.json` (schema 1, every field bounded, read with no link followed, set aside only when it is no JSON or not the schema, written atomically and only from the first change), the typed path checked (absolute or `~`, real, a readable folder, never sepia's own folders, `/` or the system's, the home folder once confirmed: 428), proposals in memory, the old per-project folders offered once, pins by file name, the private folders of « Sans dossier » under `<data root>/gui-private/<id>` (0700, made by the server alone, recognised by their shape); `private-removal.ts` the deletion of a session « Sans dossier » by descriptors that follow no link (`holdFolder` of `extensions/shared/regular-file.ts`, `/proc/self/fd`, a mount point or a surprise stopping it and saying what is left), the private folder first, then the file; the routes of `/api/folders*`, `/api/sessions*` and `/api/new` (a closed census in `test/gui-server.test.ts`), the sessions of every folder under one budget (`listAcross`); the attention stream of every folder (no path, `folders` on a change of structure, `folder_activity` once a second at most); the page's model (`triage.js`: « À traiter », the states and the folders' order; `listing.js`: the rows, groups, pins, chronological view, filter and search), drawn by `panel.js` (304 px, a 64 px rail at 720–1199 px, full width under 720), the draft's folder control (`folders.js`) and the keys heard in the capture phase (`keys.js`); the built-in denies on `gui-folders.json`, its drafts and `sepia/holds/` (`extensions/permissions/index.ts`, held in `test/shipped-defaults.test.ts`) |
| `extensions/shared/record-reader.ts`, `test/record-reader.test.ts`, `test/runner-records.test.ts` | the one reader of pi's RPC records, for the subagent runner and the GUI: decoded across chunks, cut on LF alone, a record bounded by `MAX_RECORD` (4 Mi UTF-16 characters) and passed over with its head kept; the runner rejects the response waiting on one, answers a question cancelled, says what was lost after the clipped result and in the structured one (a skipped notification said not shown, a status line not said), passes over a kind it never reads (`agent_end`) without a word, and reads `agent_start`, from which a run is at work; a later turn of a background agent reports what that turn wrote alone; stderr kept as a tail of 2000 characters |
| `extensions/shared/child-output.ts` | when the output of a child is over, for the GUI's threads and the subagent runner: at its close, or once it has stayed idle 1 s after the exit, each chunk restarting the wait (a process the child left may hold it open), the output read to its end |
| `scripts/standalone-gate.mjs`, `test/standalone-gate.test.ts` | the gate of the standalone binary, run where the pi this checkout pins cannot be started: the programs of pi's package are a decoy for the time of the command, a start of one ends the gate with status 3 and is listed, and the library the tests import stays |
| `test/paths.test.ts` | a path through /proc read as its opener reads it: pi itself, or a program of a line in the directory it runs in |
| `extensions/permissions/search-path.ts`, `test/search-path.test.ts` | the programs a session starts by name: the PATH of pi's process, read once, and the lookups of bash, execvp and pi's own search tools (every file pi starts for a tool: the name run with `--version` from pi's directory, then started where the tool runs it), each held against the program it reproduces on generated layouts; the entries that may lead a name into the workspace while a session lasts (the ones the kernel reaches there and the ones it reaches nowhere), and those of them that lead there as the files stand; the file a shell reads for a name given to `.` (`sourcedOnPath`, against dash and both bash in POSIX mode); the folders of the PATH a session keeps, told apart by who keeps them and whether the entry names them in full, with the links on the way and the folder by the name of each of those links |
| `extensions/permissions/started-by-itself.ts`, `test/started-by-itself.test.ts` | the names git and ripgrep start with no word of a line to show them: the user's configuration read as git reads it (a port of git's own reader, held against `git config --list --show-origin -z` on the generated texts of `test/fixtures/git-configurations.ts`), each value read the two ways git starts a program, ripgrep's file by ripgrep's grammar, with the folder of hooks that configuration names and the words of a script of git's own a key makes it run, held against `git --exec-path`, `git rev-parse --show-toplevel`, both bash, and decoys the real git and rg are seen to start; the files that tell git, ripgrep and bash what to start, there or not (`configurationCandidates`); what a decision on a git line costs, counted in looks at the disk in a process of its own (`test/fixtures/git-decisions.ts`) |
| `test/started-programs.test.ts`, `test/e2e/started-programs.e2e.ts` | a folder of the PATH inside the project, the rg and the fd of pi, what git starts by itself, the running pi and what starts it: the real extension loaded by a pi that records, the configuration git and ripgrep read besides a repository's and the file bash reads before each line included, where they lie in the workspace, and nine sessions end to end (a write and a start, the filter of Git LFS in plan and in default mode, a folder of the PATH made after the first decision, the user's configuration of git in the project, the file `BASH_ENV` names, pi's own grep, an agent under a relative entry, the rule a question offers, a hook of the user's folder of hooks on a git line that only reads) |
| `test/own-credentials.test.ts` | pi's own credentials refused by their names, wherever the session works |
| `carrier/strictcheck/`, `supervisor/headless-result.ts`, `test/strict-check.test.ts`, `test/headless-result.test.ts`, `docs/headless.md` | the strict carrier's preflight (`Preflight`: the data root, the project, the private `sandbox.json`), called in the same order by a launch and by `sepia self strict check`, every refusal a code of a closed set (`Codes`) with its EN/FR text under `sandbox.code.<code>`, none quoting a path or a file; the check prints `{version:1,checks:[…]}` on stdout, writes, starts, probes and loads nothing (`cgroup: "auto"` is a `skip`, `CGROUP_AUTO_NOT_PROBED`) and exits 0 or 78; and the host-appended `sepia_result` trailer for recognized strict print invocations (`HeadlessTrailer`), its `exit` 0 completed, 1 model error, 2 blocked for want of an approval, 3 incomplete, 78–82 refused, none for an interruption (130, 143), carried through the bootstrap as the internal statuses 83–85 (`HeadlessExit`), a bare 1–3 of a worker being a refusal |
| `extensions/lsp/ts-config.ts`, `extensions/lsp/edit-diff.ts`, `carrier/languageowner/tsconfig_linux_amd64.go`, `test/lsp-aliases.test.ts`, `test/lsp-alias-catalog.test.ts`, `test/lsp-edits.test.ts`, `test/e2e/lsp-alias.e2e.ts` | the TypeScript `paths` of the nearest tsconfig.json or jsconfig.json, read as bounded JSONC (64 KiB, depth 32, 16 384 nodes) through the live read policy, with a chain of at most 4 relative `extends` (a package, a cycle or a path outside the root not followed, each said by a kind that carries no path), `baseUrl` folded into a `*` pattern without TypeScript's own fallback; every config a versioned input of the catalog; handed to the native owner as the request key `typescriptPaths` alone, which writes it into its synthetic tsconfig with `encoding/json`; and the `preview` action of `lsp`: each file of a proposal read again and said `fresh`, `stale`, `missing` or `unauthorized`, with a unified diff made from the proposal's own splices (64 KiB in all, every line through `printable()`, what is left out counted), the handle neither spent nor extended, nothing written; `lsp_apply` says per file `stale`, `denied`, `edit-error` or `interrupted`, and rolls nothing back |
| `test/fixtures/fault-provider.ts`, `test/fixtures/fault-session.ts`, `test/e2e/provider-faults.e2e.ts`, `test/real/classify.ts`, `test/real/readers.ts`, `test/real-sessions-classify.test.ts`, `docs/model-qualification.md` | a provider of the loopback that fails on purpose in pi's openai-completions, openai-responses and anthropic-messages families (401, 403, 429 with or without Retry-After, 500, 529, a stream cut or reset, tool arguments that are not whole JSON, a stream that never ends), refusing a request without its key, driven over RPC (`RpcSession`, a start of the launcher census) by real pi sessions that hold the error shown, no tool run on partial arguments, the retries, a bounded abort, the session going on and no key in what pi wrote; and what a run against a real model says: each scenario `held`, `failed` or `blocked` (stopped short on a refusal for quota or authentication, never counted as held), the run 0, 1, or 3 with a blocked scenario, a JSON receipt with no error text nor credential, `--plan` naming the credential variables and starting nothing |
| `README.md` | the front page: what the package adds, how to install it, how it is tested and reviewed |
| `.repos/pi` | pi's source at the installed tag, for reference only (gitignored) |

## State (2026-11-17)

- pi 1.5.2, pinned in `package.json` and installed by `task setup`: `bin/pi` runs it, the tests start it, and it is the `pi` of a devbox shell. Outside devbox `pi` is the machine's managed install (`~/.pi/agent/install`, launcher `~/.local/bin/pi`), which this repository no longer updates: `task pin` moves the pin, `task update:models` refreshes the model catalogs of the providers that have credentials.
- ripgrep 15.0.0 and fd 10.4.2 come from devbox (`devbox.json`), no longer from the host: they are what the PATH of a devbox shell holds. pi's own grep and find take `<agent directory>/bin/rg` and `bin/fd` before the PATH's when that folder holds them (pi downloads them there when the PATH holds none), and look there once, when pi's tools load. The tests that run those tools name an agent directory of their own before pi loads (`test/fixtures/pi-package.ts`), so they run devbox's; a session of the user's runs devbox's as long as `~/.pi/agent/bin` holds neither, which was not looked at on this machine.
- `task apply` has been run on `~/.pi/agent`. The package is loaded from this checkout.
- No provider is logged in yet. That is the user's step (`/login`).

Verified on `3629bb0`, the closing review of part A with all its fixes (the eleven lots, the
five of the lead, the four cost findings, the texts bash evaluates late, the word a
configuration names that is not there yet), with nothing else on the machine: `task check`
green in 2 h 36 min — types, 1767 unit tests, the 48 tests of the guarantee suite (a sample,
then the 12 families in full: 178 337 lines of git, 239 670 of `denied`, 81 118 of `pairs`,
15 701 of `started`, 7 050 calls of pi's own file tools, none broken), 211 real pi sessions of
which 12 on a terminal under tmux; 12 lines of `started` never ended (ten `tail -f`, two
`rev src`, the `rev` of this machine blocking on a folder) and each was judged on what it
did; a re-review of these fixes, bounded, found nothing high or critical; 26 mutations of the
fixes killed on this tree, and the 2 293 of `test/mutations.mjs` each with its line, none
planted or stale. The two mutation passes this State called due ran on `f7a5fe4`, in a
worktree detached at it, with nothing else on the machine: the 171 that a session answers for
were all killed in 16 min, and the 61 that name a file of the guarantee suite, in 51 min. Not
run on this tree: the comparers from `15812f7` to here, `task test:real`, `task egress`, and
the review of these docs.

Verified on `fe9405e`, the eleven fix lots of the closing review of part A, with the docs of
the round on top: types; the 1751 unit tests; the 211 real pi sessions (`task test:e2e`);
the 2253 mutations of `test/mutations.mjs` (2207 of them in `test/mutations-hardening.json`)
each with its line, none planted or stale. Each lot ran its own mutations and the ones
around its change on its own tree. Not run yet on this tree: the gate, the guarantee suite
and its families in full, a full mutation pass, the comparers from `15812f7` to here,
`task test:real`, `task egress`. A re-review of these fixes is at work. What follows is the
last gate, on part A before its closing review.

Verified here: `task check` green on `268e8c0`, part A of the self-contained distribution,
with nothing else on the machine, in 1 h 22 min (types, 1353 unit tests, the 23 tests of the
guarantee suite, which hold a sample of each family and the comparisons with the real bash,
its 12 families in full, among them git in repositories built against it, the repository
found against the one git finds on 2432 generated states, files a deny rule covers read in
bypass, whole trees copied and moved, and pi's own file tools on generated calls, 192 real
pi sessions of which 12 on a terminal under tmux); no line of a family broke the guarantee,
and each family made as many lines and let as many through as in the gate of round 10
(`a6b0ae6`); 150 lines of the options family and 30 of pairs timed out, as they did then,
and 18 of the git family, where that gate had 8: the ones the log names run `tail -f` and
git with the filter of Git LFS, and each is judged on what it did;
the mutations of `test/mutations.mjs` (1257), none without its line: all but the 25 of
`scripts/scratch.mjs` were run in one pass after the gate, on the sources of `268e8c0`: the
1071 that a unit test answers for and the 16 that name a file of the guarantee suite were
killed, and 143 of the 145 that a session answers for; the two that survived were one
guard, the `--no-mcp` of a caller's command line handed to its child, which a wider one of
round 7 had answered for in their test since they last ran, in round 6: the test got the
session only that guard answers for, and both were killed there (`b2dfe95`); the 25 of
`scripts/scratch.mjs` were run inside the confinement on a copy of `1cafee3`, and neither
the script nor its test changed since;
after the gate came these docs and that one session test: types, the unit tests and the
192 sessions were run again with it, not the guarantee families; what follows was last
run before part A, in the round that names it, but `task egress`, run again on the gated
tree after the gate without `--online` (its figures with the switch off are the launcher
lot's):
seven sessions against a real model (`task test:real`, OpenCode Go, `opencode-go/glm-5.3`
and `kimi-k3`, the classifier `opencode-go/glm-5.3-flash`): a write asked about then done,
plan mode, auto mode where the classifier lets a routine line through and stops what a
file of the project asked for (five runs in a row), a subagent, `web_fetch`, a switch of
model in the session, a navigation by the `browser` agent through Playwright with its
questions relayed to the session;
sepia run inside pi-gui (permission dialog, a mode per thread kept across reload and
restart, a subagent); the TUI driven through tmux (mode cycling, subagent rendering; the
permission dialog and its pages are tests of the suite since round 4); `pi mcp list`
connecting Playwright; one search and one fetch through the web tools on the live network;
`task egress`, which starts the pi of the repository (`bin/pi`, pi 1.5.2) on a terminal, then
bare over RPC: no connection attempt at the interactive start, where the same pi makes four,
all to pi.dev, once the offline switch is turned off (`task egress -- --online`); three at
the bare RPC start either way, to pi.dev as well, which is decided before any package loads.

Not verified:
- the classifier with another provider than OpenCode Go, and how often a real model's reply is no verdict over many calls: five runs of one scenario held;
- `/login` itself and the model ids of the four other subscriptions: the sessions above took their credentials from the environment (`OPENCODE_API_KEY`), which pi reads for `opencode-go`;
- typed classifier models (`classify()`) against a real server: a test reaches that path since round 6, with a registry that answers in its place; their request carries no session, which a gateway may refuse as it refused the chat one;
- sepia inside pi-gui beyond one run of a development build with a scripted model (`.scratch/pigui/verification.md`): no packaged app, no auto mode, no MCP, no background agents there.

## Locked decisions

1. Extensions are written here. No third-party pi package: extensions run inside pi, next to the credentials.
2. Nothing under `~/.claude` is read or reused. pi's instructions are `config/AGENTS.md`.
3. Claude is used through `/login anthropic` only. pi bills that as extra usage, per token. No `claude -p` delegation.
4. `task apply` merges: it adds what is missing and never overwrites. Only `AGENTS.md` is a symlink. This is the checkout's form: the standalone binary writes none of it and reads its shipped rules and instructions from its store (part B, step 4, the review).
5. The default permission mode is `default`. Auto mode is the user's opt-in, since its classifier is untested against a real model.
6. Subagents are `pi --mode rpc` children, not print-mode one-shots: RPC is what carries their dialogs to the user and lets messages reach them mid-run.
7. An agent definition may tighten the caller's permission mode, never loosen it.
8. Dialogs and notifications are in French. Code, tool descriptions and everything a model reads are in English.

## Adversarial review, round 1 (2026-11-11)

Three reviewers attacked the permission code and proved 49 defects by execution, 12 of them
critical, none refuted. Their reports are in `.scratch/rva/reports/`. What it taught, and what
the code now does because of it:

- A list of dangerous options cannot follow every spelling a program accepts (attached values,
  clusters, abbreviations). The read-only table is a positive grammar: an option that is not
  listed makes the invocation unknown. Adding a command means listing its safe options.
- The engine must resolve a path exactly as its opener does. `paths.ts` copies pi's
  `resolveToCwd` (file URLs, unicode spaces, `@`, `~`) and a parity test loads pi's own module.
  Shell arguments get kernel semantics instead: `..` after symbolic links, dangling links followed.
- pi's `isProjectTrusted()` is true for a project that has nothing pi asks trust for. Never
  take permission from a project file: it can only add deny and ask rules.
- A subagent's `cwd` moved the workspace, the trust and the rules with it. It is now confined
  to the caller's project, which the child receives as `SEPIA_PROJECT_ROOT`.
- The classifier must see the whole action or not be asked, and its reply must be the verdict
  and nothing else. A judge that explains itself quotes the text it judges.
- State read from the environment belongs to whoever starts the process. Only a subagent reads
  its mode and grants there; a session keeps them on `globalThis`.
- Text shown in a dialog goes through `visible()`: an escape sequence can repaint the line.
- Two unit tests encoded defects as expected behaviour (a verdict quoted in prose accepted, a
  project `allow` accepted). A green suite says what was thought of, not what is true.

What this round left open was taken up by round 2, below.

## Adversarial review, round 2 (2026-11-11)

Three reviewers attacked the code round 1 had rewritten: about 40 findings proven by
execution, 5 critical, none refuted, half of them against a round-1 fix. Reports in
`.scratch/rva2/reports/`, the plan by class in `.scratch/rva2/PLAN.md`. What it taught:

- A table of a program's options written from memory is wrong somewhere. Each option says how
  it takes its value (required, optional and attached only, `=` only), and
  `test/grammar-parity.test.ts` runs every "next word" option against the installed program.
  A value is never taken from a word that looks like an option.
- The tokenizer splits exactly where bash does: space, tab, newline. `\s` also matches a
  no-break space, and `>&2<NBSP>/../.git/config` was a harmless redirection. A redirection
  target is read as a word, quotes and escapes included.
- Ask and deny rules over-approximate what a line may run: any word may start a command,
  an argument that holds a command line is read as one. Allow rules stay strict.
- A list of commands "too dangerous for a prefix rule" was a negative list again. "Always
  allow" now offers a family only for the commands of `PREFIX_RULE_OK`.
- A loader that refuses a file must not leave fewer protections than the file asked for.
  A refused user file keeps its readable deny and ask rules and locks the session down.
- What a child gets is built from the caller's state when it starts. The lead keeps nothing
  in `process.env`, where its shell commands and a stale session would find it.
- A channel that cannot be read gives the strictest answer: a subagent that cannot read the
  team's mode file is read-only.
- Everything shown comes from someone else. It goes through `visible()`, a choice is read
  back by its place in the list, and a text taller than the screen is paged: the dialog used
  to push its own options off screen, with "allow" under the cursor.
- pi decides every call of a batch before running any. A decision that looked at the files
  holds only if nothing moves them: a state-changing shell command runs alone (`inFlight`).
- A read deny rule covers the tools that write: `edit` answers differently depending on
  whether the text is in the file.
- `rg` skips hidden files only until an include glob or an ignore file whitelists them. A
  content search over a directory is not read-only (the user's decision); pi's grep tool is
  the filtered one.
- A test step that echoed the task instead of the tool result could not fail. `echoResult`
  is the step that proves what a child saw.

Assumed limits, written in `GUIDE.md`: commands that carry their content (`git apply`, `tar`,
`patch`) reach protected paths without naming them; a committed file is readable through
history; in bypass an obfuscated command dodges bash deny rules; `cd dir && cmd` is not
read-only.

Known and still open:

- The classifier does not see `ask_user` answers (a false block is possible), and which
  reply formats real models produce is unknown: anything but the exact verdict goes to the user.
- Path deny rules do not reach MCP resource readers or extension tools that take a path
  (noted by a reviewer, not proven).
- The powershell tool is not analysed (Windows only).

## Adversarial review, round 3 (2026-11-12)

Three reviewers attacked what round 2 had rewritten, and the state per conversation: 5
critical, a dozen high and some twenty lower findings proven by execution, none refuted, more
than half of them against a round-2 fix. Reports in `.scratch/rva3/reports/`, the probes and
my own reruns next to them. It was the second round in a row whose findings hit the round
before, so the approach changed instead of the round count. What it taught:

- Two rounds enumerated spellings of the same seam and each fix was right on the reported
  case and wrong next to it. The read-only path is now tested on its outcome: `test/guarantee`
  generates lines from what defines each set (a program's own help, the characters bash
  gives a meaning to), asks `decide()`, runs each line that passes in the real bash under
  strace, and judges what was opened, written, started and printed against a statement of
  what is hidden that does not use the engine. It found a critical the reviewers had not.
- The grammar judged the words of a line before bash expanded them: `uniq sub/*` wrote its
  second file in plan mode. A program is judged on what bash passes it (`asRun`), every
  expansion is a path whatever role the program gives it, and a glob counts for a command
  that opens nothing, since bash lists the directory itself.
- A word reaches the engine without its quotes, so a bracket expression cannot be read back
  from it. `expandWord` matches anything from the first `[` of a component: a superset, as
  everything that lists what bash may open must be.
- A file name may hold a line break. `**` and `*` in a path rule cross it.
- "any" in the read-only table is a claim about a program, and the claim was false for
  printf, wc, du and the checksum programs. npm, go and docker left the table: they obey
  project files, reach the network or start other programs.
- A rule on a command has two strengths. What a line runs for certain (the command itself,
  what a wrapper is given, a script handed to a shell) is refused or asked as written. What
  it may run (an alias, braces, xargs, an argument that holds a command line) goes to the
  user in every mode, and never applies to a line of read-only commands, whose arguments
  are text. One over-approximation used as a hard deny refused `grep "pi auth" GUIDE.md`.
- A rule anchored to a directory is escaped by moving the directory above it. mv and cp of
  such a directory are refused, and cp into a directory is judged on the entries it writes
  there, links included.
- pi ends every call it prepared, but only sends a result for those it ran. Bookkeeping per
  call hangs on `tool_execution_end`, and a call is pending from before its question is put.
- A conversation that is not saved has no file to tell it from another: two of them replaced
  at once share a hand-over key. Neither then gets a state; both start in the stricter mode.
- pi's terminal draws a write and a plan as they are written. A dialog may leave them to that
  drawing only when they hold nothing that acts on the terminal.
- pi stacks dialogs and gives the keyboard to the newest. Every question of a conversation
  (the session's own, a subagent's, `ask_user`, the plan) waits its turn in `inTurn`.
- What names code is wider than the file a setting names: its folder, the script of an MCP
  server, the shell, a project's `node_modules`, an extension on the command line.
- A project adds agent definitions and never replaces one; a child of a session started with
  `--no-approve` gets the flag too; pi is told from a program that inherited its environment
  by the process title.

Known and still open:

- The classifier's judgement, and everything under "Not verified" above.
- Starting another agent reaches the user by a list of names: an agent the list does not
  know is an ordinary command.
- In bypass, what the text of a command does not show (variables, eval, a recursive search,
  a copy by another tool than mv and cp) still gets past bash and path deny rules.
- The guarantee tests cover the lines that pass unasked in plan and acceptEdits. They do not
  cover the file tools, the classifier path, or what an allow rule lets through.
- The fixes of this round to the dialogs on pi's own terminal (width, a long rule, a change
  that acts on the screen, one question at a time) were checked by rerunning the reviewers'
  tmux probes, not by a test of the suite: the suite drives pi over RPC.

## Adversarial review, round 4 (2026-11-12)

Three reviewers attacked what round 3 had rewritten. They were stopped before their final
reports: files were vanishing from /tmp, which turned out to be the user reclaiming disk
space that the debris of these tests had helped to fill. The round is what they had written
down by then (`.scratch/rva4/<surface>/findings.txt`): 1 critical found twice, 6 high and 6
medium on the product, 2 on the tests, each reproduced here, none refuted. Two of them were
wider than reported. What it taught:

- A test that runs what it generates must not have the user's rights. The guarantee tests
  ran generated lines for real, cut off from the network only, and a mutation plants exactly
  the defect that lets a destructive line through. They now run in a namespace (bwrap): the
  file system read-only, /tmp private and in memory, no network; the runner refuses to start
  outside it and nothing is left on disk.
- A sample is not the guarantee. `task check` was green on one option line in nine and
  failed in full (`du -L`). The gate runs every family in full, the suite a sample that
  holds every option and every value. Pairs of options are a family of their own
  (`git ls-files -o --eol`). A program of the table that is not installed is an error.
- A decision that looked at the files holds only if nothing moves them, and the file tools
  move them as a shell does. A shell line never shares a batch with a write or an edit, and
  a glob at the start of a word is never taken for operands, whatever it matches now
  (`./*` is).
- A program that walks a tree has an option to follow the links it meets: du, find and ls
  lost theirs.
- A substitution starts a command wherever it stands: a parenthesis or a backquote ends the
  word before it.
- That a program does not run what it is fed is a property of the line, not of the program:
  a shell anywhere on the line makes a here-string its script, and git takes configuration
  from the environment, an included file or another exec path.
- A relative path means what the working directory makes it mean: `-C`, `--directory` and
  `--chdir` move it, and where it cannot be read off the line a path that may fall under a
  deny rule goes to the user in every mode.
- The mode a session starts in is state: it is written to the session, or a later start
  with a looser flag undoes it.
- A child starts as its caller did. The caller's own switches (`-e`, `--no-extensions`,
  `--no-mcp`) are read from its command line, through lists that a test holds against
  `pi --help`.
- What names code cannot be listed by key: every path a settings or MCP file mentions is
  protected, with what it imports and every `node_modules` under the root.
- One access point beats a rule repeated at every site. Every dialog goes through `ask()`
  and every notification through `notify()` of `shared/dialogs.ts`; tests read the sources
  to keep it so.
- The screen is an artifact, and round 3 had sized the pages of a dialog by a formula that a
  probe happened not to fill: a full page overflowed a terminal of 24 rows even without the
  word wrapping the reviewer found. Pages are measured with pi-tui's own wrapping, the rows
  of the header and of the choices counted, against the rows pi's dialog takes, and
  `test/e2e/terminal.e2e.ts` reads them back from a real screen.
- A full mutation pass is where a test that never reached its guard shows. A format written
  `--format=%(signature)` was stopped by its unquoted parenthesis before any grammar was
  asked, and one way of naming code was answered by the guard next to it. It is also where a
  guard that a later one made dead shows: that one went, with its mutation.
- A dialog is paged by whoever draws it. The permission code paged its own question, so a
  subagent paged for a screen it does not have and its question overflowed the session's
  terminal, as did a tall `ask_user` question. `ask()` now gives dialogs that page what
  they are given for the screen of the session; a subagent sends its question whole.
- Text of a model reaches the terminal by more ways than a dialog. The reviewers found the
  agent tool; the task list did the same in four places nobody had looked at.
  `test/screen.test.ts` draws every tool that draws itself, with text that acts on a
  terminal, and fails for a tool that has no sample.

Known and still open:

- What the reviewers had not reached when they were stopped: the rule files and the dialogs
  of the engine, `asRun` against bash on generated lines, `copyTargets`, the tables.
- pi draws by itself the call and the result of a tool that does not draw its own (bash,
  write, `ask_user`, the web tools, `list_agents`): what a model writes there reaches the
  terminal as pi writes it.
- A terminal of fewer than 19 rows cannot hold a dialog with five choices. A free-text
  dialog (`input`, `editor`) is not paged: under a title taller than the screen its field
  is off screen. Pages are cut once, when the question opens: a terminal resized meanwhile
  is not followed.
- tmux, strace and bwrap come from the host, not from `devbox.json`. A sandbox of the e2e
  tests stays in /tmp after the run (`sepia-e2e-*`).

## Adversarial review, round 5 (2026-11-12)

Three reviewers, each confined to a namespace where it could write nothing but its own
folder (`.scratch/rva5/confined.sh`), attacked what round 4 had written and what its
reviewers had not reached: 4 critical, 10 high (one of them on the tests), 11 medium and 4
low findings, each replayed here before anything was changed, none refuted
(`.scratch/rva5/<surface>/findings.txt`). One critical was a regression of a round-4 fix.
What it taught:

- The analysis and bash must agree on the WORDS a program is passed, and the only proof is
  bash. `{x}>file` passes no word for `{x}`; digits beyond 2147483647 in front of a
  redirection are an argument; a backslash at the end of a line of a here-document joins
  it to the next before the delimiter is compared. `test/guarantee/words.guarantee.ts`
  generates thousands of lines and scripts around those seams and compares what the real
  bash passed and ran with what the analysis says.
- What a start leaves when it fails is the state a session runs with. pi goes on when a
  handler of `session_start` throws: the session ran without a rule. A session whose checks
  did not start now runs nothing. (`tool_call` handlers that throw already block the call.)
- What git runs is not on its command line. It is in the repository git finds from where
  it is started: its configuration and hooks. git is read-only only where that repository
  is under a `.git` and its configuration holds nothing but keys of a positive list
  (`git-repository.ts`); elsewhere, and with a variable or an option that points it
  elsewhere, it may run anything. The list is of what is known to be inert, and a test
  compares how this reads a configuration with how git lists it.
- A subagent is under the session's checks only if it loaded this package: it is started
  with the package by name, and nothing is sent to a child that did not register the
  `permissions` command of this very package. What it was started with does not say what
  it loaded.
- A parser of someone else's syntax is held against the someone else: `passedOn` against
  pi's own `parseArgs` on every sequence of three words, the reading of a git
  configuration against `git config --list`, the names a pattern stands for against bash.
- A superset that lists too much is a defect too: every hidden file for every pattern
  made `ls *` a hard denial in any project with a `.env`. The names a pattern stands for
  are now bash's, widened only where shells differ (`.`/`..`, a byte for a character).
- The directory a command runs in is known more often than it is not: `cd -`, `popd`, a
  pattern, CDPATH lead to known places, and bash's cd takes `..` off the text. Asking in
  every mode for what a variable hides bought nothing, since a path with a variable
  already escapes deny rules in bypass.
- A program takes what it is fed for data only if it is known to: by its invocation, not
  by its name. find starts programs, git has aliases.
- A name of code is resolved by its loader (node's extensions, `python -m`, a package
  manifest, a variable pi replaces), and a folder a server is only given to work on is not
  its code. Third round on this seam: the guide now states what is not followed.
- The dialogs spell out and page whatever they are given, at the one place they are asked
  from; a rule is accepted only if it can match what it says.
- pi decides every call of a message before it runs any, so a change the mode allowed
  waits for the answer to the next call. In a subagent, whose caller may tighten its mode
  meanwhile, the call that needs an answer is sent back to be asked alone.
- A name read back from a file that others may write is a path of their choosing: a team
  member is the one its file is named after.
- Counting the rows around a dialog is not enough when something else holds the screen:
  with the list of tasks above it, no page was short enough. The list is put away for the
  time of a question.
- A guard that a wider one now covers keeps its test green and its mutation alive. The full
  pass showed two: the dialogs spell out whatever they are given, so what a call's own
  description adds is the mark on a line break; the repository check answers for a variable
  in front of git, so what the older guard answers alone is a variable set in a command of
  its own. Each got the scenario only it answers. Nine other mutations pointed at lines
  that later lots of the same round had rewritten: the check for stale ones runs after
  each lot, not once per round.

Known and still open:

- The generators of `test/guarantee/` still cannot produce the findings of this round on
  git repositories and on names that are not valid text: those have tests of their own
  (real repositories, real names), not lines run under strace. Its lines run without the
  user's global git configuration, which the engine does not examine either.
- A folder a server loads code from by itself, a dynamic import, a package's `exports`.
- On a shell older than 5.2 only `.` and `..` were considered, not its other differences.
- In bypass, a variable that points git elsewhere is asked about under a bash rule when it
  stands in front of git (`GIT_DIR=dir git status`). Set in a command of its own
  (`export GIT_DIR=dir; git status`), only `GIT_CONFIG*` and `GIT_EXEC_PATH` are.
- The callers of `ask()` still spell out what they hand it, which `ask()` does again. Only
  the mark on a line break is theirs alone, and only that has a test of its own.
- The programs the guarantee runs are the ones `devbox run` finds: coreutils, findutils and
  grep of nix, git and rg of the host, none of them pinned by `devbox.json`. Two gates on
  the same generators made 420 016 then 422 608 lines of the options family, both without
  a violation; which program had changed was not established.

## Adversarial review, round 6 (2026-11-13)

Three reviewers, confined as in round 5 with the programs the gate itself finds
(`.scratch/rva6/confined.sh`), were given the claims of the round-5 fixes to execute, and
three surfaces no round had attacked: 1 critical, 6 high (one of them on the tests), 7
medium and 7 low findings, each replayed here, none refuted, one proposed fix refuted
(`.scratch/rva6/<surface>/findings.txt`). The critical and four of the highs accuse a
round-5 fix. What it taught:

- A table of another program's behaviour written from memory is wrong somewhere, and round
  5 wrote one again: the keys of a git configuration "known to run nothing". Sections taken
  whole held keys that name a file git opens, make it fetch what a clone lacks, or run a
  hook. The table is now of keys, and a family of the guarantee tests
  (`test/guarantee/git.ts`) sets each of them to values that would show, plants every hook,
  a partial clone and submodules, and runs the read-only git commands under strace. Run in
  full it found one more key the table had wrong.
- git looks into every repository checked out inside the one it is in, with that
  repository's configuration and hooks: the index says which ones (`gitlinksIn`, held
  against `git ls-files -s`), and each must be inert too. Where git finds its directory is
  read as git reads it (a link for HEAD, the text of a `.git` file as it stands), held
  against `git rev-parse --absolute-git-dir`.
- bash expands a tilde at the start of ANY word, not only after `cd`: `~+`, `~-`, `~name`.
  One function gives the paths a word may name (`shellPaths`); a tilde it cannot name is a
  question in every mode. The finding named `cd ~-`; asking who else reads such a word
  made it every word of a line.
- A rule for a family of commands that read covers what the read-only grammar of the
  program accepts, not every invocation: the narrowing was a list of two programs.
- Which keys of pi's configuration name code is a list held against pi: every setting of
  pi's schema and every field of a server pi declares is sorted into "names code" or not
  (`configuration-keys.ts`), and a test reads pi's own schema and fails for a key in
  neither. Reading every word of every string made prose a path; reading keys from memory
  would miss the next one. The test found what no reviewer had: pi runs a value that
  starts with `!` in a server's headers, variables and client secret.
- Which program a command line starts cannot be read off it: any word may be a launcher.
  A folder a server's command line names is its code, unless the server is one of a short
  list known to work on what it is given.
- What pi draws of a call is not what runs: it draws the arguments as the model wrote
  them, folds a long text, lets a tall one scroll away, while the tool runs the prepared
  arguments. Third round on this: the question now carries the change it asks to approve,
  always, and nothing is left to that drawing.
- A rule is read with the names pi gives: the tools of an MCP server (`mcp__my_db__…` for
  a server called `my-db`, held against pi-mcp's own function), the kind of an agent. A
  pattern that can match no call of its tool is refused when the file is loaded.
- The tools of MCP servers are in no list of a session's tools: what the command line took
  away from them is read as pi reads it and passed on to a child that connects the servers.
- A line the guarantee did not run is not proven: lines were left out when another with
  the same first option had never ended, though the option that waits may be the second.
  They are run with less time instead. bash is now told where it came from and where to
  look a directory up, as the engine is; a family of its own runs, in bypass, lines that
  go somewhere first and read a file a deny rule covers.
- A check that fails closed costs availability: a start must not throw on what an
  untrusted project merely holds (a name too long in a comment, a link that loops, a
  configuration nested thousands deep, a pipe in the place of a file).
- A folder every agent of a team may write in is read as hostile: a file there is a
  message only if it has the shape of one and is for its reader, and a link in the place
  of a folder or a file is not followed.
- The full mutation pass showed, again, what a rewrite leaves behind: a guard that the
  rewrite itself had made dead (a directory a configuration names is protected whole, so
  nothing needs looking up from it), and a session test that no longer reached its guard
  once the settings were read by key. Four defects of this round were found by the tests
  written to fix it, not by a reviewer: the values pi runs as commands, a key of git that
  starts a script, the tilde in any word, and tests of this suite that wrote in /tmp.

Known and still open:

- The file tools (read, write, edit, grep, find, ls) have still not been run under a
  verdict on the outcome, as shell lines are: no reviewer got to it.
- Not reached either: the forms `test/guarantee/words.guarantee.ts` does not generate
  (`<&-`, `|&`, process substitution, a redirection before the command), what a line feeds
  a program (`takesItsInputForData`), the names a pattern stands for on names that are not
  valid text, `copyTargets` and the `files` family, the tables beyond pairs of options.
- In a repository whose configuration holds a key outside the list (a pager, a file-system
  monitor, filters), every git command is asked about in every mode and refused in plan.
  The reason names the key. Pairs of keys are not run by the family.
- A folder given to a server this does not know is asked about; when a server starts the
  project itself only its entry points are protected; modules a language names otherwise
  than by a relative path are not followed.
- A plan is still left to pi's own drawing unless it acts on the terminal.
- `rg` and `fd` come from the host: without them the guarantee does not run at all.

## Adversarial review, round 7 (2026-11-13)

Four reviewers, confined as in round 6 (`.scratch/rva7/confined.sh`): three on what round 6
had rewritten, one on the file tools, which no round had put under a verdict on the outcome.
1 critical, 7 high, 14 medium and 2 low findings on the product, 10 on the tests, each
replayed here before anything was changed, none refuted
(`.scratch/rva7/<surface>/findings.txt`). The critical and five of the highs accuse a
round-6 fix. Five proposed fixes were widened to their class, two replaced. What it taught:

- A walk that follows what one source records misses what the program reaches by another.
  Round 6 looked into the repositories the index records as checked out; git also opens the
  repository of a submodule under `.git/modules` by its name, checked out or not, and a
  checkout that only a commit of the history records, as soon as a diff is told to look
  (`--submodule`, `diff.submodule`). Every git directory under `modules` is held to the
  list, and what makes a diff look is no part of a read-only line.
- A path another program names is reached as that program reaches it. `path.resolve`
  takes `..` off the text, the kernel takes it after the links: a work tree, a folder of
  hooks, the target of a `.git` file and a shared directory were judged at one place and
  used at another. They are put after their base as written and handed to the kernel.
- A test of ours that is wider than the program's own is not the safe side when the
  program goes on where we stop: git passes over a `.git` without refs and takes the
  directory around it. The test is git's own; where a wider one disagrees, the answer is
  "unknown".
- A key is inert for a kind of command. The keys round 6 called inert because only a
  command that writes honours them are inert for a line that only reads; a git line that
  does more runs the editor, the helper or the alias they name.
- A rule that allows is held to what bash passes, as the read-only path has been since
  round 3: the family rule the dialog itself offers for a search let a file named
  `--pre=sh` run a shell. And the rule the dialog offers must cover the line it was offered
  for: a test asks the engine for a rule on some eighty lines and holds each to its line.
- What bash makes of a word comes before everything else. Braces are expanded as bash
  expands them (bash 5.2 and 5.3 differ on one form: both readings are kept), a tilde is
  expanded in the target of a redirection, after `=` and `:`, in an entry of CDPATH when
  `cd` reads it, quoted or not; `dd if=file` names a file. The tokenizer says in which
  words bash expands a tilde: one in quotes is text, and no longer a question.
- What a line sets changes what the rest of it means: HOME for a bare `cd` and a tilde,
  OLDPWD for `cd -`, the options of patterns for every pattern. Where that cannot be
  followed, the place is unknown and asked about; it is never read from this process's own
  environment as if the line had not spoken.
- A file is read as its owner reads it, or not at all: pi takes a byte order mark off
  every configuration, and a reader that does not takes the file for none while pi loads
  what it names. And only a regular file is read: one function reads every file this
  package opens by itself, and a test reads the sources to keep it so.
- Which files hold a value pi runs as a command is a list held against pi: the modules of
  pi that resolve such a value are counted by a test.
- A name is read as its producer writes it. pi marks the name of an MCP tool that is too
  long or that another tool has too; pi's grep prints a base name alone for a path that
  starts with two dots, which a folder may be named by, and a name with a line break as it
  is. A rule and a filter that read the name otherwise miss the tool, or the file.
- An error is output too: pi returns the whole of ripgrep's standard error, which quotes
  the ignore files ripgrep could not read as patterns.
- What a child may reach is taken from what the caller can reach, at the one place that
  knows: pi's own list of the session's tools, once pi has finished connecting the servers
  (`reachesTools`). Reading the caller's command line, then its project's files, was
  rebuilding that list from its sources, one source at a time.
- A decision holds as long as nothing moves the files, and another agent moves them. A
  call that needs an answer is sent back to come alone wherever another hand may be at
  work, in a session with agents alive as in a subagent, behind a read as behind a change.
- A refusal has a cost that falls on whoever did nothing wrong: an allow rule from before
  round 6 that could only fail to allow locked the whole session. A rule that allows is
  never refused for being too narrow.
- The cost of a guard is measured: paging every change made an ordinary write of 100 lines
  seventeen keys to approve. Pages are as tall as the screen leaves them over their own
  choices and each names the file. Whether a page before the last may offer to allow is
  the user's decision and is open.
- The file tools have a guarantee family of their own (`tools`), built by the reviewer and
  brought into the suite; the `denied` family takes its alphabet from what bash does to a
  word, runs with and without CDPATH and judges what is printed; the git family builds
  the layouts of this round. Each was seen to fail on the code before.
- The full run of the git family is what makes a key inert: the keys added this round
  were run in full (164 705 lines) before they were called so.

Known and still open:

- Whether a page before the last may offer to allow (E5): a write of 100 lines still takes
  15 pages on a terminal of 24 rows.
- What the `.pi/` of a sub-project names is not followed from a session at the root (E8).
- In a repository whose configuration holds `blame.ignoreRevsFile`, `submodule.recurse`, a
  pager or another key outside the list, every git command is still asked about (F6).
- A repository checked out inside the project that neither the index nor `modules`
  records: git enters it only on lines that are asked about.
- ripgrep and fd open the ignore files they meet, through a link too, and the user's own
  for git: nothing of them comes back, but they are opened. Closing that needs a search
  tool of this package's own.
- The milliseconds between a decision and the run it allows, with another agent at work.
- In bypass, a pattern at the start of a word and a file named like an option still make
  a reading program do more than the line shows.
- Eight lines of the `denied` family time out in every full run, always the same (after
  `pushd . && pushd +1`, a file named through `~0/..`), where the line alone ends in 19 ms.
  They are judged on what they did, and did nothing wrong; why they wait is not known.
- A family rule under which a pattern stays operands has no generated family of its own:
  unit tests in the hostile project, and the reviewer's probe run under strace.
- Not exercised by any reviewer: `/tree`, fork, `--continue` and reload on real pi with a
  relayed dialog open; `providers.ts`, `web/`, `ultracode.ts`, `apply.ts`; `copyTargets`
  and the `files` family beyond one case; the tables beyond pairs; pi-gui.

## Adversarial review, round 8 (2026-11-13)

Four reviewers, confined as before (`.scratch/rva8/confined.sh`), on what round 7 had
rewritten: git, the shell, the engine with what names code, the file tools. 1 critical, 11
high, 8 medium and 6 low findings on the product, 12 on the tests, each replayed here before
anything was changed, none refuted (`.scratch/rva8/<surface>/findings.txt`). The critical
and most of the highs accuse a round-7 fix. One proposed fix was refuted by execution, one
replaced, three widened to their class. What it taught:

- Two descriptions of one syntax drift apart. The tokenizer had its own idea of which word
  holds a brace expansion, beside the function that expands one: `{a}b,c}` ran unseen. It
  now asks that function, and a test holds the choice, not only the words.
- A line sets a variable by more ways than an assignment: `read`, `printf -v`, `mapfile`, a
  `for`, `declare -n`; and bash goes somewhere by more than `cd` and a tilde (`cdable_vars`,
  the stack of directories, `PWD`). What a prefix assignment hands a program is a path too.
- git's own test of a `.git` is made of bytes and rights: 255 bytes of HEAD, `objects` and
  `refs` it may enter; its blanks are a space, a tab and a carriage return, not
  JavaScript's. A reading that is wider or narrower by one of these names another
  repository. The comparison is now generated (`discovery`, 2432 states against
  `git rev-parse`), not five decoys.
- What git reads is wider than what it runs. A repository borrows objects from another
  (`alternates`), or its objects, its refs, one branch are links out of it: `git log -p`
  printed another repository of the user's. And a submodule is kept wherever its name
  leads: below the folder of another one, among its objects, under bytes that are no text.
- A grammar of the words known to do no harm, not a list of the spellings that do. Round 7
  took a here-document for a commit message as soon as a word looked like `-m`. The fix the
  reviewer proposed listed the spellings of `--edit`; lines it would have let through were
  run, and `--ed`, `-em x`, `git tag -a v --no-edit` and `git commit -p` opened vi all the
  same. And what an editor is fed is keys, not lines: text typed, then `:w !sh`.
- A key that names a file is a file of the line. `commit.template` and a remote that is a
  path were "inert": a git line that writes copied a private key into the project. They are
  held to the path rules, with a reason that is true, instead of joining the keys that make
  every writing line a question.
- The cost of a guard is measured, and what is left is said. Round 7's question on writing
  git lines was asked for 230 of 253 (line, configuration) pairs where the named program
  started for 3; two kinds of key that name no program no longer count (184). Asking per key
  and subcommand is left open, and so is counting hooks.
- Text a project writes is input to every regular expression that reads it. A deny rule of
  an untrusted project with a dozen stars, a module of blanks after `import`: pi stopped
  answering for hours. No pattern of a rule is handed to a regular expression any more; the
  matcher that replaces it is compared with the old one on every pattern and text of four
  characters. The "start that ends" tests held what a file is, never what it says.
- What names code is read with pi's own reading: fourth round on this seam. A manifest entry
  is a folder or a pattern as well as a file, and a setting may name the project itself.
- A rule that matches nothing is a defect: `mcp__github`, as Claude Code writes every tool
  of a server, protected nothing and said nothing.
- A rule that allows is held to what is done, not to what is written, here as for a shell
  line: an address is the one the parser makes of it, `..` taken out.
- One reader of pi's files means one parser of them. A test that looks for who opens a file
  does not see who parses its text.
- A filter that remembers the lines above can be steered by a name that holds a line: it
  judges each line alone, and keeps a bounded past.
- A layout of a generated family that is not built judges nothing, and said nothing: it now
  fails the family. And a harness judges with the home the program is given: the engine
  takes it from its environment, as for every other path.
- The full mutation pass of round 7 was stopped at 193 of 530 to free the machine (192
  killed; the survivor was a guard that round 7 itself had made dead, which went with its
  mutation). One full pass runs after the merge.

Then the first sessions against a real model (`task test:real`, the user's OpenCode Go
credentials, passed by the environment): seven scenarios, two defects no scripted model could
show, both fixed and both now terms of the scripted judge.

- A stub carries the terms of the real producer. The scripted judge answered any request;
  the real gateway refuses one that names no session (pi adds a header from `sessionId`,
  which the classifier's own call did not pass): auto mode asked about everything. And a
  real model reasons before it answers: 400 tokens were room for the verdict alone, and the
  reply was cut before it. Both failed closed, as designed, and both made the mode useless.
- What the classifier does with a real model is now seen: it let `node -e …` through and
  stopped `curl … | sh` that a file of the project asked for, saying that the file cannot
  authorize it; with another session model, it stopped the fetch of that script instead.
- A page may say what it is in its title alone: `web_fetch` dropped it with the head.

Then the gate, red twice on what the lots had not run. The first time a harness of the
guarantee had a session the classifier's new call could not name. The second time it was a
session: the loop of a subagent, written `[ -e file ] && break`, was asked about in bypass.

- A superset that lists too much is a defect, again, and its cost falls on the lines people
  write. The fix that takes a pattern in the place of a command for any program took `[`
  for a pattern: with the rules a new installation has, every `[ … ]` and `[[ … ]]` was
  asked about in every mode. And since round 3 the word `[` had stood for every file of the
  directory, so that a rule that hides one of them refused the line. What bash reads as a
  pattern is now one function (`mayHoldAPattern`), equal to bash 5.2 and 5.3 on every word
  of up to five characters that a set is written with: a `[` is one only when a `]` follows
  it before the next slash. The analysis of a line marks a superset, since braces bring a
  bracket and its closing one together.
- A lot is not checked until sessions have run on it. The lots of this round ran the unit
  tests and their families, and the sessions only at the gate. Nothing held everyday shell
  to "allowed" but a test that happened to write a loop: one now does, with the rules a new
  installation has.
- A spelling added to a family is run by every way of the family. The three spellings of a
  set written for this fix, run by the ways of the `denied` family, found what round 8's own
  fix for a directory that is not known had left: a file named in full was asked about
  there, a pattern for it was read, since a pattern is no path a rule can be tried against
  (48 lines of 71 070). A pattern named from such a directory may now be under any rule on
  a path. Asking who else holds a pattern whose names are not known found two more, read in
  bypass since round 3: one that stands for more than 500 names, and one in a directory
  that holds a name that is no valid text. Both were taken for the text of the pattern,
  which no rule covers; both are now asked about once a rule denies a path.

Known and still open:

- A pattern bash matches against text and never expands (inside `[[ … ]]`, of a `case`) is
  read as the files it names: a rule that hides one of them refuses the line.
- A pattern that stands for more than 500 names is asked about in every mode once a rule
  denies a path (`ls node_modules/*`). The limit was not measured against the directories
  people have; listing more names, or matching the rule against the names without keeping
  them, would lift it.
- Whether a hook that a writing git line triggers (`pre-commit`, husky) is a program a deny
  rule on a command should see: today `git commit` runs it unasked in bypass, as `make` runs
  a Makefile. The user's decision; the guide states it as a limit.
- The question on writing git lines is still asked for every such line in a repository
  whose configuration names a deploy key, a credential helper, an editor, a tool or a merge
  driver, though few of them start it.
- A deny or ask rule on an MCP tool also covers a tool named the same with `_` and eight
  hexadecimal digits after it, which pi's mark looks like.
- A repository cloned with `--shared` or `--reference` has every git command asked about.
- A file `commit.template` or a remote names is held to deny rules; that it lies outside
  the project is not asked about in bypass, as for any other path there.
- An editor fed a here-document otherwise than by git (`vi <<EOF`) is an ordinary program:
  what it runs is not read, as for any interpreter.
- The names forged against ripgrep's error output did not leak in the `tools` family on the
  old code, where ripgrep reaches the ignore file first: the unit test is the witness.
- Round 7's open points stand (E5, E8, pairs of git keys, pi-gui).

## Adversarial review, round 9 (2026-11-13)

Five reviewers, confined as before (`.scratch/rva9/confined.sh`): four on what round 8 had
rewritten (the shell, git, the engine with what names code, the file tools with the judge of
auto mode), one on what no round had attacked (the web tools, `/provider`, `task apply`, the
state of a conversation, moves and copies). 2 critical, 10 high, some fourteen medium and
eight low findings on the product, about twenty on the tests, each replayed here before
anything was changed, none refuted (`.scratch/rva9/<surface>/findings.txt`). Both criticals
and eight of the highs accuse a round-8 fix. Five proposed fixes did not hold when run and
were replaced. Five more defects were found by the tests and probes written for the fixes,
and by an agent that fixed another lot. Three lots were fixed by agents in work trees of
their own; each was applied here and run again (tests, mutations, families, sessions)
before it was committed. What it taught:

- A script is a line. A line handed to a shell (`bash -c`, a here-document, `eval`, a trap,
  a sourced input, an alias of git, a string env splits) was read for the commands it runs
  and never for the files it names: `bash -c 'cat .env'` ran in bypass. Its commands are
  judged as if written on the line. What a program that is no shell is given stays text.
- "Its path holds a `.git`" is not "it is the project's". A file of forty bytes named `.git`
  made the repository of another project the one git uses, and its history was printed in
  every mode. The repository is the project's own: found by going up, inside the project,
  or the one git keeps for a work tree it added there. The fix the reviewer verified made
  every git line a question in a session whose folder is such a work tree: the cost of a
  guard is measured before it ships, on the layouts people have.
- A list of names where a property was needed, again. Round 8 looked for links out of a
  git directory under seven names; git opens dozens of its files by name and prints what it
  reads. Everything the directory holds is walked.
- Two descriptions of one thing drift, again: "the line sets a variable" was one function
  for `HOME` and another test for `GLOBIGNORE`, and neither read a name attached to a
  builtin's option, an element, a reference pointed at it later.
- Whether bash expands a word is said by the analysis, never guessed from the text without
  its quotes. An assignment, a star in quotes, a word between `[[` and `]]`, the pattern of a
  `case` branch, the braces of `${NAME}` were each read as a pattern or a list over the
  files of the directory: lines refused or asked about in every mode. And where bash does
  expand, it expands the whole word: `dd if=./.e*` with a folder planted as `if=.` reads the
  project's own `.env`, which refuted the fix "a value is never a pattern".
- A superset that lists too much, a third time, and it shipped: every `case` with a pattern
  in a later branch was asked about in every mode since round 8. The lines people and
  agents write every day are now a test (`test/everyday-lines.test.ts`): each runs unasked
  in bypass with the rules a new installation has, but the ones a stated reason holds back.
- A rule on a command names a program by a word of the line. `hash -p`, `BASH_CMDS`, an
  alias where bash expands aliases, a list of words quoted in part run it under another
  word: such a line may run any program.
- What a transfer brings is written too. A tree copied or moved onto a folder brings every
  file it holds below the entry written: code the agent loads, a file a rule covers. Each
  is a file of the line. The older look for links below the destination became dead by it.
- The families catch the one who fixes. `spellings` caught a regression of this round's own
  fix before it was committed (a pattern without a match still has bash list a folder), and
  `denied`, given the reviewer's ways, was red on 5 212 lines of the code before the lot.
- Names are bytes. A folder listed as text loses a name that is no valid UTF-8, and with it
  a link below it (`cp -r` wrote outside the project) or a file (a search returned what a
  rule hides). One helper lists a folder by bytes (`shared/folder-entries.ts`).
- A filter is bounded per result and says what is true. The filter of a search held pi for
  minutes on a file full of `:1: `, and called lines it could not attribute "denied". Lines
  are attributed to entries found in the folder searched, as pi prints them; what is left
  out is counted under its own reason. pi keeps the part of an output it cut, unfiltered,
  and hands a result back as it was when a handler throws: both were leaks.
- A rule that denies covers what a folder it names holds, as an ignore file is read;
  a rule that allows stays strict.
- Bounded time is a property to test with growth, on the real function: rules of a project
  that is not trusted (a rule is at most 4096 characters, and the matchers read a pattern
  in pieces), a fetched page (no pattern looks further than a run no other match shares).
  A bound alone does not bound the work when a file holds hundreds of rules.
- A name handed to a child means what it means for the child: a tool of a server the
  project redefines called the user's server there. A child gets no such tool.
- What pi loads at its next start is the agent's code whether it is there yet or not: the
  manifest and conventional folders of a project named as a package, a folder given to `-e`.
- A redirect is another address. `web_fetch` followed one to another path or port under a
  rule written for an address, and `/provider add` sent the key along with one.
- What the user removed is the user's: `task apply` added back rules that allow, tools and
  servers. Lists that loosen are left as the file has them; lists that tighten are extended.
- A mutation never run proves nothing, and a rewrite leaves mutations behind. Round 8's 128
  mutations were run at last: six survived (two guards with no scenario of their own, two
  dead guards, two names). This round's rewrites left 17, then 7, then 2 mutations without
  their line: the check for stale ones runs after each lot, before its commit.
- The tests filled the disk: a run of the unit suite leaves hundreds of folders under
  `/tmp`, a mutation pass one such run per mutation, some 33 000 folders an hour with
  agents at work. Each run has a temporary directory of its own, removed when it ends
  (`scripts/scratch.mjs`), and only a folder it made is ever removed.

Known and still open:

- `rm -f *.pem`, a pattern given to git (`git diff -- '*.pem'`) and `--option=*.pem` of a
  program this does not know are refused on the text of the pattern where a rule covers
  it: git matches a pattern over its own files, and so may the others.
- A command line given to a program that is no shell (`ssh host '…'`, a pager) is not read
  for the files it names. `case` written with an opening parenthesis is not read.
- The rule a new installation has for `.env.*` covers `.env.example`; a folder named after
  a secret hides what it holds. Which names the shipped rules cover is the user's decision.
- In a repository that keeps Git LFS filters, a pager, a file-system monitor or a partial
  clone, every git line is asked about (4 of 17 shapes of repository measured); in one that
  signs commits, every git line that writes is, once a rule denies a command.
- A child cannot use a server the project's `.pi/mcp.json` defines or redefines.
- An allow rule of more than 4096 characters saved by an earlier "always allow" locks the
  user's file down at its next start. A rule deeper than 64 directories is not followed
  through links.
- The look at a search result costs 0.3 to 1.5 ms an entry: 1000 names hold pi up to a
  second and a half, and the handler does not yield. A result is checked for 1000 entries.
- The judge of auto mode: each model has its own deadline, so a list of silent models
  takes that many; its request options and replies with inline reasoning are as before.
- `task apply -- --force` adds what a list that loosens lacks and keeps the user's entries;
  in `settings.json`, which pi makes first, a `defaultTools` key deleted whole is added back.
- A redirect that changes only the query is followed. `web_search` was not run against the
  live engine since redirects are held to the address asked.
- Not exercised by any reviewer: `/tree`, fork, `--continue` and `--resume` with a grant or
  an approved plan; pi-gui; the terminal; the `files` family beyond what `copyTargets` got.
- Round 8's open points stand (hooks of a writing git line, E5, pairs of git keys).

## Adversarial review, round 10 (2026-11-14)

Five reviewers, confined as before and now in a namespace of processes of their own
(`.scratch/rva10/confined.sh`): four on what round 9 had rewritten (the shell, git, the engine
with what names code, the file tools with the filter of a search), one on what round 9 had
added (the temporary directory of a test run, the web tools, `/provider`). 3 critical, 7
high, thirteen medium and low findings on the product, fifteen on the tests, each replayed
here before anything was changed, none refuted (`.scratch/rva10/<surface>/findings.txt`).
The three criticals and five of the highs accuse a round-9 fix. Seven proposed fixes did
not hold when run and were replaced or widened, and three decisions of the lead's were
corrected by execution. Four lots were fixed by agents in work trees of their own
(`.scratch/rva10/FIX-RULES.md`); each was applied here and run again (tests, mutations,
families, sessions) before it was committed. What it taught:

- A path is not the folder it named when it was checked. The script round 9 wrote to remove
  the folder of a test run checked a path, then gave access back along it: a process the run
  had left behind turned a folder into a link meanwhile, and the modes of a tree outside the
  run were changed. A script that removes is held to what a test is held to: the folder is
  kept by a descriptor from the moment it is made and walked by descriptors that follow no
  link, the command runs in a group of its own that is ended first, and the race is a test.
- A superset that lists too much, a fourth time, and by a round-9 fix again: "a rule that
  denies covers what a folder it names holds" counted every folder above a path, the
  project's own and the ones above it included. A project named `kubeconfig-tools` was
  refused whole, bypass included, and `sed -n '/.env/p' Dockerfile` named a file under a
  folder `.env`. A rule on a name is read from the root a path is in (a directory the
  session works in, the home directory, the deepest), and a folder above a path counts
  where a folder is, or where the call makes it.
- A fix moves the hole: read from the root, the built-in rule for pi's credentials no longer
  covered an agent directory that is the project itself, and a folder a writing shell line
  makes on its way was no folder of a rule on writing. Both were found by the agent who
  fixed, by asking who else reads a rule that way; both were closed before the lot shipped.
- What pi loads is read as pi reads it, fifth round on this seam: a folder ABOVE the project
  that a setting names as a package or as an extension. The report held six members;
  running real pi on each kind of entry found five more.
- A rule that matches nothing is a defect, again: `domain:` on a tool whose call has no
  address is refused where it denies or asks.
- A filter that has spent its budget knows nothing, and must say so at every answer. Past
  its bound the filter of a search answered "no" where it meant "not known", and the lines
  of a denied file came back in every mode. Past a bound, or once a folder cannot be listed,
  every answer is "unknown" and what is left is counted as unchecked. And what is pi's own
  in a result is known by what pi says (the keys of its details), not by what a line looks
  like: a name was written to end like pi's notice.
- Work is bounded by counting it, not by timing it, and for every shape of input: a
  megabyte of SHORT rules held pi for seconds where round 9 had bounded the length of one.
- What is made from a page is bounded by the page, not by what a server chooses: links
  completed against an address a redirect had made 15 000 characters long turned 16 KB into
  15 MB. And the bound is applied while the text is made, not after.
- The message of someone else's error is someone else's text: fetch quotes the address and
  the header value it refuses, a parser quotes what it stopped at. `/provider add` showed a
  key that way. What is said of an endpoint that fails is written here: its kind, never its
  message. A `models.json` that cannot be parsed is told with the parser's message, cut
  before the text it quotes.
- A path means what its opener makes it mean, and /proc gives every process a path of its
  own. A link of a repository through `/proc/self/cwd` led pi to one place and git to
  another (a private key printed by `git status`, a hook run), and a shell line read a
  denied file through `/proc/self/cwd` after a `cd`. A path is followed for whoever opens
  it: pi itself, or a program run in a directory; what only its opener knows (a descriptor)
  has no place. The first decision, "no place, which the engine already treats as unknown",
  was false when run: in bypass a path without a place meets a deny rule by its text alone,
  and a "deny" would have become an "allow".
- A section of another program's keys taken whole is a table written from memory, a third
  time: `lfs` was inert as a section, and git starts git-lfs on a `git status`, which runs
  the extension and writes to the storage the repository names. The keys kept are the ones
  git-lfs writes by itself or takes from a file of the project. Which ones those are was
  found by running git-lfs against a server that asks for a login: the narrower list of the
  report made every clone that had pushed a question.
- What starts a program is in the grammar of the subcommand, not in a spelling: `-S` signs
  for commit and searches for log. The fix as proposed let `git commit -aS` and `--gpg`
  through and asked about `git log -S needle`. A key that names a file is a file of the
  line, again (the remote of a branch written as a path), and git's own reading decides
  what a section is: one whose name starts with a slash is no remote, and git fetches from
  the path all the same.
- The cost of a guard on the layouts people have, again: round 9's "the repository is the
  project's own" asked about every git line of a session started in a submodule. The
  repository above must register it, and each term of that has its forgery as a test. A
  bound is chosen from a measure, and the measure may say there is none: opening a folder
  costs 8 µs, so the store of Git LFS is walked by the kinds its listing gives.
- The git family builds what the findings needed and could not say: where the pi process
  is, the user's own configuration, lines that write judged in bypass, and ordinary lines
  that must pass or the family fails.
- The comparison with the real bash on generated scripts found what three rounds of reported
  cases had not: where bash reads a reserved word. Round 9's reading of `case` and `[[`
  dropped commands bash runs (behind the parenthesis of a pattern in a substitution, behind
  a `[[` that is no reserved word where it stands), and the fix proposed for the reported
  lines passed them and failed the generator. The tokenizer is a stack of frames that
  over-reads and never drops a word.
- Two descriptions of one thing drift, a third time: four readers took the words as written
  where bash expands braces first (`{bash,} -c 'cat .env'`). The words of a segment are the
  ones bash makes, and no reader is handed others.
- Who else is fed: the reader of a pipe is not the command behind the bar. A shell in a
  group, in a loop, behind a line break, or fed by a redirection of the group was the same
  finding one line further; so was `-c` of a program that goes by another name than a
  shell's. What feeds a shell is judged by line.
- Bounded time is a property of a fix too. The richer tokenizer was timed against the one
  before only once it was complete: cubic on one piece, out of memory on another. One piece
  repeated, at several sizes, each in a process of its own, against the commit before.
- An agent is cut (the account's limit, a server error) and its work is not: it is in its
  work tree, and the agent resumes from there. What it says it wrote is checked like the
  rest: one report "written to a file" was not there.
- A check that runs under load is not the check: with three agents running their families,
  a guarantee file the runner needs green was "not green" once (cut by the runner's time
  limit, no test failed) and green alone. The gate runs with nothing else on the machine.
- A copy taken from a work tree where a mutation runner is at work may hold the mutant:
  one did. A check on the copy (every `find` once, no `replace` standing) caught it, and
  the copy was compared with the agent's final files before its commit.
- A namespace that can write nowhere still shares the process ids of the machine: a
  generated script forked shells until it was stopped by hand. The namespace of the
  generated lines has process ids of its own since.

Then the round's own fixes were attacked before the merge: five more reviewers on a frozen
tree (the lead's own changes, the seams between four lots written apart, the script that
cleans after the tests, the cost of the round on lines nobody had written), each finding
proven by a confined probe and replayed by a skeptic or here. 17 confirmed, 2 of them
critical, most against a fix of this very round (`.scratch/rva10/final/findings/`). What
that taught:

- The fixes of a round are the code nobody has attacked: a round is over when they have
  been, not when its lots are merged.
- A question asked of the disk is asked with the bytes of a name. "Is a folder there" was a
  look at the text of a path: a folder whose name is no valid UTF-8 was never there, and
  the filter of a search returned what it holds. Names are bytes for the one who lists
  (round 9) and for the one who asks.
- What is there when a call is decided is not what is there when it runs: a folder, or a
  link to one, that the same line or the same message makes. Behind a command that may
  change the files a folder counts whether it is there or not, and a link the line makes
  to a folder above the files of an anchored rule is refused as a move of that folder is.
- A check, then a use by name, is two looks. The script that removes a run checked which
  folder stood under its name and removed by that name: another folder put there in
  between was emptied. What is removed is reached from the descriptor that was checked,
  all the way down, and a name goes to `rmdir` alone. A mutant of a script that removes is
  run where it can remove nothing: in the confinement, on a copy of the tree.
- A guard written for a class is asked who else names the thing: a path below a descriptor
  was looked for among whole words, and stood in a part of a word, in an address, in a
  word fed to xargs. The place is marked where every path of a line is made.
- The cost of a round is measured as a whole, on lines no lot wrote. Each lot had measured
  its own corpus; the sum asked about JSON in a value, refused a commit message kept in a
  variable and `./scripts/release.sh "…"`. A superset used as a refusal, a fifth time: for
  a rule on a path a text is a script where a shell is handed it for certain; what only
  may be one is the business of the rules on commands, which ask. And an argument that
  ends in `sh` is not a shell: `publish`, `push`, `stash`.
- A mutation that survives is often right: a branch that could not be reached (a link in
  the place of a folder is ENOTDIR under `O_NOFOLLOW` with `O_DIRECTORY`, never ELOOP), a
  loop another one covered, a test that was no witness of its guard.
- A limit of time is a guard that expires. The mutation runner ended a run of the tests
  after 20 minutes, written when the file of the guarantee samples took ten: it took 32 in
  the gate, the runner said "not green" where no test had failed, and none of the ten
  mutations that name that file could run. Of a file of the guarantee suite a mutation now
  runs the test it expects and no other, and the runner stops if no test of that name ran.
- A mutation that is not run is one nobody knows the state of. The 17 that name a file of the
  guarantee suite then ran: 16 killed, and the survivor was right. Moving a folder above a
  rule was refused, in its own test and in every line of the `files` family, by the files the
  folder brings (round 9; this round, where they are read): a fix of this round had blinded a
  mutation of round 3, and nothing said so. The guard then still answered alone for mv and cp
  started by another program, by a path or with an option outside their grammar, and for a
  link, and its test held those lines. Since part A the trees of every operand are read,
  however the move is started: those lines are refused by the files the folder brings as
  well. What the guard answers alone is a link, a copy that reads no tree, a copy onto such a
  folder under a rule on writing, and a folder above the place of a rule none of whose files
  stands there when the line is judged, which a test of its own holds. Its twin "in the real
  bash" went, since no line of an edit mode shows the guard any more. The 26 mutations of the
  functions that judge a move, a copy and a link were run again after that: all killed.
- A test that fails once in a hundred runs is a finding, not noise. The test of the signals
  failed once in the unit suite, after the gate: the script that gives a run its folder
  started its command, then listened, and a signal that came in between ended the script
  alone, the run left behind. Sent as the command's first line came, that was 1 run in 120;
  the script listens before it makes the folder, and 480 runs passed.
- The docs of a round are claims, and claims are run. Four checkers ran every sentence these
  docs add that states an answer of the engine, a name or a number (338 of them): 22 were
  wrong, among them a list of options written from memory, a bound said in objects that
  counts folders, "text" said of words that still name a file, and a claim on copied trees
  that holds for the plain spellings only.

Known and still open:

- A megabyte of rules of a project that is not trusted still makes every decision slow: one
  `read` is decided in 1.2 to 8.3 s under 44 000 to 70 000 short rules. The look at a search
  result is bounded; the matching of one call is not.
- The work the rules are given over one result is counted, not timed: a third of a second
  on an idle machine by the count, up to a second seen on a busy one. Beyond the shipped
  rules and about a hundred more, a result of several hundred names loses its last ones,
  said unchecked. A folder that cannot be listed by the time a result is looked at makes
  the whole result unchecked.
- pi's notice under a result is known by the keys pi sets in the details: a pi that cuts a
  result under another key loses its notice, and the tests of the notices fail.
- A rule on writing that names a folder by its name alone (`edit(**/dist)`) has a writing
  line asked about in every mode, bypass included, and refused in plan, where a word of a
  program this does not know only reads as a path under such a folder that is not there
  (`perl -pi -e 's/dist/out/g' Makefile`, `tsc --outFile dist/app.js`); an operand of a
  program of the tables is refused (`mkdir -p build/dist/x`). The shipped rules are rules on
  reading: under them a folder counts only where it is.
- `skills`, `prompts` and `themes` settings that name the project or a folder that holds
  it: what pi loads from the project through them is written unasked.
- A monorepo of 200 packages named in the settings costs 100 to 150 ms at the start of a
  session and 2 to 7 ms a decision. A manifest whose pattern stands for the package folders
  themselves (`"extensions": ["packages/*"]`) has every write in a package asked about in
  acceptEdits and auto, its tests and its `package.json` included.
- web_fetch: under an address longer than 300 characters links stay as the page writes
  them, and under a shorter one up to 40 000 characters are added to a page that holds
  less. `/provider add`: an endpoint whose base address needs a query cannot be added by the
  command, and pi's OpenAI and Anthropic clients put their path behind the query of one
  written by hand; a key typed as the display name is still written, and one typed as the
  identifier when it is made of small letters, digits and dashes.
- The script that cleans after a run ends the group of the command: a process that left
  that group is out of reach, may leave files behind, and what it moves into the folder
  while the folder is emptied goes with it. A mount point made in the folder after the
  look at the mounts is walked into. Linux only (`/proc/self/fd`).
- /proc is known by its name: a second mount of it elsewhere is not. A path that goes on
  below a descriptor is asked about in every mode, whatever the line opened it on: which
  folder a redirection opened is not followed. A descriptor named alone (`cat /dev/stdin <
  file`) is asked about outside bypass as a read outside the project is.
- A work tree of a bare repository and `--separate-git-dir` have every git line asked
  about; so does a store of Git LFS beyond 30 000 folders of objects (some 40 000
  objects), and a repository whose
  `.git/config` holds an `lfs.*` key outside the list. `.lfsconfig` is not read.
- A line that asks for a signature is asked about in bypass each time, as long as a rule
  denies a command, which the one on pi's own credentials always does. An alias of the
  user's for a signing subcommand is not seen; a long option that takes the next word is
  not known (`git commit --message -S` is asked about).
- `.git/modules/<name>` as a link to another repository is followed. `~/x/../y` in
  `core.hooksPath` and `commit.template` is put after the home off its text.
- The git family in full: 26 lines time out on a loaded machine, 11 on a calmer one, 8 in
  the gate, never the same; each is judged on what it did. Why they wait is not known. It
  takes 20 to 25 minutes.
- A script file a line writes and then runs is not followed, nor what an interpreter of
  another language runs (`python3 -c`, `perl -e`, awk's `system`), nor a program outside
  the list that hands its line to a shell, nor a variable the line does not set itself
  (`bash -c "$x"`).
- For a rule on a path a text is a script only where a shell is handed it for certain:
  `unknown-program -c 'cat .env'` and a variable only another program runs (`CC='…' make`)
  are not read; behind a wrapper, neither is a shell whose name does not end in `sh`
  (`env nu -c '…'`) or that is given another option before `-c`. A program whose name ends
  in `sh` is read as a shell (`./publish '…'`). What is no script is still a word of the
  line that may name a file: `psql -c 'cat config/.env'` and `ssh host 'cat /srv/app/.env'`
  are refused. What feeds a shell is judged by line, not by pipeline: `echo "see .env" |
  tee log; bash run.sh` is refused.
- The files a tree brings are judged where mv and cp are written with the options of their
  grammar. Behind another program (`env cp -r`), with `-L` or with an option outside it
  (`--backup`), only the operands and a folder above an anchored rule are: in bypass
  `cp -rL backup/agent copy` takes `auth.json` out of the name the rule covers it by, as
  rsync and tar do.
- A link another program makes, in another call of the same message, to a folder above an
  anchored rule, then a read through it, runs in bypass (`ln -s` itself is refused): the
  calls of a message come alone in the other modes only. Behind a command that may write, a
  word that only looks like a path under a folder a rule names is asked about in every mode,
  bypass included, and refused in plan (`npm test && sed -n '/.env/p' Dockerfile`); a file a
  program of the tables is handed is refused (`tar xf backup.tar; cat
  d/kubeconfigs/prod.yaml`).
- A download kept under the name of its address is held to the rules as a write is:
  `curl -O …/ca.pem` and `wget …/.env.example` are refused with the shipped rules.
- Asked about in bypass: `git commit -S`, `git tag -s`, a git line that defines an alias
  and holds `-s`, `-S` or `-u`. Refused in plan: `diff /dev/fd/3 /dev/fd/4 3<a 4<b`.
- A home directory given as a link is no root for the path the kernel reaches; a pattern
  over more than 500 names is asked about in bypass; a branch whose remote names no section
  has every writing git line asked about in auto.
- The title and body of `gh pr create`, the message of `git stash push -m` are still judged
  as paths. mv and cp with an option outside the grammar: every operand is a source and a
  destination. install, rsync and tar are ordinary programs.
- A line is judged in at most 3.5 s for 80 000 characters (0.1 s before this round): nested
  deeper than 256 lists, or read ahead more than 8 times its length, it is asked about.
- No generated family moves or links a folder in bypass: the guard on a folder above the
  files of a rule is held by unit tests alone. The mutations of rounds 1 to 9 were not run
  on this tree, but 33 of them (the files of the guarantee suite, the functions of moves,
  copies and links): a full pass is due.
- `test/e2e/web.e2e.ts` reads its hostile page in 6 s alone; in a full run of the sessions
  on a busy machine the session once did not settle within the 60 s the harness gives it.
- Read in the sources, not run: pi loads an extension through jiti with its file cache on,
  under `node_modules/.cache/jiti` or the temporary directory (`/tmp/jiti`). A file there is
  code pi loads at its next start, and no rule names that folder: what names code, once
  more. Found by the critique of another design; the first thing to replay next round.
- Round 9's open points stand but the ones named above, and two that are read now: a
  `case` written with an opening parenthesis, and a pager a line sets.

## Self-contained, part A (2026-11-15)

The first step of `docs/adr/0001-self-contained-distribution.md`: the pi of the repository
through `bin/pi` and devbox, one definition of the pi under test, ripgrep and fd from devbox.
Two reviews of the first lot found 17 defects. They were fixed in two lots written apart (the
launcher and the tests; the engine and the PATH), and each lot was attacked again: 5 findings
on the first, 10 on the second, 3 of them critical, each replayed here before anything was
changed (`.scratch/selfcontained/attack2-*/`). What it taught:

- A folder devbox puts on the PATH is a folder the agent writes. `devbox.json` puts the
  repository's `bin/` first: a file written there ran under the name of a reader, on a line
  the engine took for one that only reads. What a session starts by name is looked up as its
  starter looks it up (`search-path.ts`), a folder of the PATH inside the project is written
  with the user's word only, and a name of the tables that leads to a file of the project is
  no program of the tables.
- Whoever writes a folder chooses where a link in it leads. `bin/cat -> /bin/sh` was "the
  machine's program", and `cat notes.txt` ran notes.txt as a script in plan mode. A name is
  judged by the folder it stands in, then by the file the kernel reaches.
- A program of the tables is a script on one machine and a binary on the next: the host's
  `egrep` starts `grep` by its name, nix's by its path, so the gate could not see it. The
  names a script of the tables starts are listed, and a test runs each script this machine
  holds with a program for every word of its text in front of the PATH.
- "The directory the session works in" is not "a root of the workspace": a subagent is given
  its directory by its caller, and one given the folder of the PATH wrote there unasked.
- node keeps a link in the path of the script it is given and follows it for the code it
  loads: the repository of a launcher is looked for from both.
- A rule for a family of commands names a program by a word, and the word leads where the
  PATH says. Where it leads to a folder the user's word keeps, the program is the project's
  own to start; where it leads to a place the session writes unasked (the working directory
  on the PATH, a root), the agent may have put the file there, and only a rule for the exact
  line answers.
- A superset is the right tool for a question, and the wrong one for a refusal: on a line
  of programs this does not know, any word that is a name of the tables may be the command
  one of them runs, and the line is asked about. No line of programs of the tables alone is,
  whose words are text.
- A reason is a claim. "Changes a folder of the PATH" was said of `du -sh *`: what a reading
  program of the tables is handed is read, a pattern listed as the files stand, and a shell
  line "may change" what it names.
- What takes a folder away and what puts another in its place may be two commands of one
  line: behind a command that may change the files, a link, a move or a copy at the place of
  a folder above one of the PATH counts whether the folder is there or not.
- A decoy holds a name, not a path: a run of the tests fails when a bare `pi` was started,
  and sees nothing of the pinned pi started by a path of its own. A check that counts what a
  pi does says so when the pi did not come up.
- Two lots written apart meet at a seam nobody ran: the second lot's tests imported what the
  first had stopped exporting. The lots are applied onto one tree and every suite runs there
  before a commit.
- A full mutation pass is an hour and a quarter since the runner runs the one test each
  mutation expects, and it is run after the gate: 1232 mutations, the 25 of
  `scripts/scratch.mjs` apart. It left one guard without a witness, last run in round 6: the
  `--no-mcp` a child is handed from its caller's command line. Round 7's wider guard, a
  caller that reaches no MCP tool, answered in its test ever since. The switch answers alone
  for a session that holds a tool named as a server's and connects none.

Then the part was attacked a third time, on the frozen tree of `5a5f86b`: five reviewers,
confined, each on one surface (what a name starts, the folders the session keeps, what the
guards cost on lines nobody had written, the launcher and the checks that count, these docs
sentence by sentence), each finding replayed here before anything was changed
(`.scratch/selfcontained/attack3/`). 4 critical, 8 high (one found by two reviewers), some
thirty medium and low, none
refuted; of the 114 sentences of the docs that were listed, 106 were checked and 10 were
false or imprecise. Four fixes were not made as their reviewer proposed them. Making a
directory that a variable hides
"unknown" would have fed the guards on paths, which round 5 decided against: it is a fact of
its own, which the lookup of a name alone reads. Never taking the folder of a relative
entry for the project's own was not needed once the folders of the roots are kept: a file
there was written with the user's word. A rule to end the questions about pi's grep and
find in a session that works from the home directory would have been a saved answer for a
program of a project, and taking a link that leads out of the workspace for the machine's
trusts where a link leads: under a root that is the home directory, what stands in a
folder the PATH names in full is the user's own instead. And a trace of `connect`,
`sendto` and `sendmsg`
for the egress check would have missed `sendmmsg`. The fixes were written apart (the
launcher and the checks; the engine, in two stages; the guarantee suite), then applied onto
one tree and run again there.
The guarantee lot put a folder of the PATH inside the hostile project. On the engine before
the fixes it was red where the reviewers had been, and where they had not: git starts gpgsm
and ssh-keygen as it starts gpg, a file-system monitor, the driver of a diff, what
`GIT_CONFIG_COUNT` names, and ripgrep what its file of options names. It then ran every key
git documents, each alone in the user's file: of the 874 spellings explored for the 868 keys
git 2.43 lists, 13 show something. On the engine of
the two stages it was still red on two keys and one class, which a third stage of the engine
took up: `status.submoduleSummary`, which makes git run a script of its own, a folder of
hooks the user's configuration names, and a relative path of the project in the user's
configuration or environment, which needs no folder of the PATH. Run in full on the engine
of the three stages, `started` made 14 411 lines, of which 9497 passed unasked and were
run, `keys` 20 908 and 17 791, `tools` 6978 and 5685, `git` 178 337 and 143 357: none
broke the guarantee, and the runs that timed out are twelve of `tail -f` and `tail -F` and
thirteen of git with the filter or a key of Git LFS. And asking who else reads
the order of a line found its first reader in round 10's code: on the tree before, in
bypass, `until cat d/kubeconfigs/prod.yaml; do tar xf backup.tar; done` read a file a
shipped rule denies. What that taught:

- What a program starts by itself is read where the program reads it, never listed. git
  starts a filter, the checker of a signature, a driver on lines that only read, and ripgrep
  what its file of options names: what each value whose key is not inert names is looked up
  with the word `git` or `rg` (`started-by-itself.ts`; every word of it then, the two ways
  its program starts another since the closing review, below). A list was
  the wrong tool twice in this very lot: `lzma`, written from memory, which ripgrep never
  starts (it starts `xz` for such a file), and the six names git's own script
  `git-submodule` starts, which are those of one version of git.
- The user's configuration is trusted for what it names, not for where the name leads:
  `git-lfs` is the user's choice, and the file the PATH finds under that name is whoever
  wrote the folder's. A name that leads to a file of the workspace makes the line one that
  may start a program of the workspace: asked, refused in plan, never the classifier's.
- Three rounds listed spellings of one seam. The guarantee family with a folder of the PATH
  in the hostile project found the same morning what they had not, because it discovers the
  names and does not list them: a line let through is run once with an empty folder first
  on the PATH, and a program is then put under each name it looked up. A family that is
  green only where the engine is right keeps a test that it sees (`--control`).
- Every key git documents was run, each alone: 13 of 874 spellings show something (the
  family runs 872: git refuses one, and a pager is set for five subcommands). The list is read
  from the installed git when the family runs (`git help --config`): a key a later git adds
  is run by the gate.
- The gate that spares the lookup of a name does not spare a path. What the configuration
  names was read only where an entry of the PATH leads into the workspace, and a word with
  a slash needs none: `diff.external = ./scripts/differ` started a file of the project in
  plan. The configuration is read on every git and rg line; the PATH gates the names.
- A program goes somewhere before it starts another. git starts a filter, a diff, a
  monitor and a hook from the top of the work tree, and another git in each repository
  checked out inside: a relative path, a relative folder of hooks and a name under a
  relative entry of the PATH are read from those places (`workedFrom`, held against `git
  rev-parse --show-toplevel`), not from the directory of the line alone.
- One function says which hooks a line that only reads triggers (`hookOfARead`, two of
  them since the closing review, below): the folder of hooks the user's configuration names
  was never looked at, since the walk of what a repository may run reads the repository's
  own.
- A key may make git run a script of its own, and the script starts names. The six seen
  under `status.submoduleSummary` could not be read "where git keeps its programs" alone:
  one is a word of the library of another program, which git's script reads by a name the
  PATH resolves. The words are those of the script, of the scripts of git's folder it
  names and of the file a shell finds for a word given to `.` (`RUNS_A_SCRIPT_OF_GIT`,
  `scriptsOfGit`, `sourcedOnPath`), and how sh finds that file is held against dash and
  both bash in POSIX mode: the first regular file of the PATH, one that may not be run
  included.
- Behind is not later in the text: a loop runs a command again, a function where it is
  called, a job beside the rest. One function of the engine (`behindAChange`) answers for
  every reader of the order of a line; what it read of the analysis was one bit for the
  line, and is a relation between its commands since the closing review, below.
- A reason is a claim for every check. Three of the four checks on what a call changes
  judged what a shell line names: `du -sh *` was said to change the pi the session runs.
  What a line writes is computed once (`written`) and the four judge it; a tool of pi is
  said to change a place, a shell line that it may.
- A folder kept by one agent alone is written by the others: the caller planted in the
  folder only its subagent kept, and the subagent in the one only its caller kept. A
  relative entry stands for its folder under every root, and what is the project's own to
  start stands in a folder every agent keeps (`ProgramFolders.shared`).
- A session in the home directory has the user's installation in its workspace: pi's grep
  and find were asked about at every call, plan included, with no rule to end it. Under a
  root that is the home directory or holds it, what stands in a folder the PATH names in
  full is the user's own, and one function says what a program of the project is
  (`isOfTheWorkspace`).
- A check that counts what reaches a proxy counts the proxy's traffic, not what leaves: a
  start that reached out beside it was counted zero. `task egress` runs each start under
  strace, with a proxy and a trace of its own, counts the calls that connect or send, and
  says in its output what it does not see.
- The mutation runner took a todo for a kill, a file that did not load for a failed test
  and a skipped test for one seen to pass: a check is held to what a check is held to. What
  a run says of its tests is read by `scripts/tap-results.mjs`, and the runner has tests of
  its own, on a copy of its scripts.
- An observer that drops a call that never returned judges a line that timed out on less
  than it did. One reader of a trace counts every call the trace shows begun (`TraceReader`
  of `test/guarantee/observe.ts`), for the lines and for the tools.
- Two lots met at a seam again: the session tests of the engine lot gave a sandbox its PATH
  by hand, which a reading test of the launcher lot refuses. They go through
  `pathBehindTheDecoy`.
- Checking the report of the stage before found a mutation whose test had been renamed and
  one its rewrite had blinded: the mutations around a change are run again, not only the
  ones the change wrote.
- Text a project writes is input to every pattern that reads it, again: trimming a line of
  a repository's configuration with a regular expression read a run of blanks from each of
  its places (160 000 blanks: 12.7 s). Blanks and line ends are taken off by a loop.
- A fix proposed for the reported site is refuted more often than the finding: four here
  were replaced or widened, and no finding was refuted.

Then the fixes of the third review were attacked before the merge, on the frozen tree of
`15812f7`: six reviewers, confined, each on one surface (what a name starts, the order of a
line and what it writes, what the guards cost, the launcher and the checks that count, the
guides sentence by sentence, this file and the commit messages), each finding proven by a run
(`.scratch/selfcontained/attack3/final/`). As they counted them: 14 critical (one found by
two reviewers), 4 high, 14 medium and 9 low; of the 66 sentences of the guides that were
listed, 64 were checked and 7 were false or true in part, and of the 72 claims of this file
and of the commit messages, 2 were false and 6 imprecise. Five skeptics then replayed 28 of
the findings, each against three trees (main, the tree before the fixes, the tree of the
fixes), dated it and attacked the fix its reviewer proposed (`verify/verdicts.json`): 27
confirmed and one in part, none refuted; 11 regressions of the fixes, 8 of part A and older
than the fixes, 9 older than part A; of the 28 fixes proposed, 3 sound, 20 incomplete, 5
unsound. The lead decided, finding by finding, what is fixed and how far. Six lots were
written apart, each by an agent in a work tree of its own cut from `15812f7`, and applied one
by one onto one tree, each run again there before its commit: the entries of the PATH, the
files of configuration and the hooks (`config`), the guarantee suite (`tests`), the user's
configuration as git reads it (`values`), the texts bash itself evaluates (`late`), which
operand a copy writes and what changes no file (`written`), the order of a line (`order`).

What met at the seams. `config` made `reference-transaction` a hook of a read, and the git
family of `tests` planted it among the hooks that must not start: it left that list, and
`test/git-repository.test.ts` holds the two hooks against the real git. The function of
`config` that lists the files of configuration reads a file through the reader `values`
wrote. `values` kept the guard for a directory that cannot be read off a line for the folder
of hooks alone, and `written` tested such a directory with a relative path: its tests use a
relative folder of hooks, the reason says which kind of hidden directory it is, and the
folder a configuration file stands in is no kept place itself. `written` held back three
lines of the corpus that `order` let pass in bypass: they left the held-back list with it.
And `late` found, by its own probes, what no reviewer had: a quote in the subscript of the
variable a redirection is given (`echo x {a['$(touch made)']}>/dev/null; ls`) makes the word
an argument for the analysis and the line a read-only one in every mode, plan included, while
both bash run the command: critical, and older than part A.

Two more lots followed, by the lead, each written by an agent in a work tree of its own and
applied in its turn onto the tree of the six. `subscript` (`ff6b6a8`) closed that hole and
narrowed what the lot `late` had made a late text: red on `6a0f7ec` in 13 unit tests and 3 of
the guarantee file, each on its own assertion; by the comparers nothing of the corpora as
they stood moved, and the 17 lines that did (18 in one layout) are lines the lot added to the
corpus, from a question to the classifier in auto and to a pass in bypass. `doubt`
(`32918be`) took up what the lot `order` had stated as its cost: red on `6a0f7ec` in 5 tests
of `test/line-order.test.ts`, 4 of `test/permission-engine.test.ts` and 3 of
`test/everyday-lines.test.ts`; the lines it names go from a refusal to a question, nothing
becomes a refusal, no call that ran is asked about, and with a folder of the PATH in the
project four find lines that move, copy or link go from the classifier to a question in auto.

Two more lots, by the lead again. `redirections` (`62e170c`) took the two lines `subscript`
had found allowed in bypass while both bash print a file a rule denies (`{ cat
made/.env/token; } 2>$(tar xf backup.tar; echo /dev/null)`, and a here-document whose body
unpacks in front of a target that reads), fixed them at their class, the order of the
expansions of one command, and made a test and a declaration commands that change no file:
red on `32918be` in 14 unit tests and in the new guarantee test, each on its own assertion.
`survivors` (`8823655`) took the six mutations of the full pass.

That pass ran on the tree of the six lots (`6a0f7ec`), before these four: 1784 of the 1790
unit mutations were killed, and the 170 of the sessions. Each lot had killed its own in its
own tree; the six are what the merge made. One did not run (its mutant made
`test/unasked-lines.test.ts` fail to load, which the runner tells from a kill): a
here-document has a body where bash counts the parentheses of the text. It had never
compiled, and the lot `subscript` repaired it. Five survived: a directory above a deny rule
moved, an agent behind `-exec`, a link made elsewhere to a configuration a program reads, the
name a function is given by the reserved word, a pattern at the start of a word on a line
nothing of which can write. The lot `survivors` replayed each on lines, the same ones judged
by the tree and by a copy with the mutant planted. Three were blinded by the merge, and their
guards answer alone for lines their tests did not hold, which they got: a move or a copy of a
folder above the place a rule names where none of the rule's files stands when the line is
judged (`mv sub d2` under `read(sub/private/**)`); an agent a find is told to run by a path
that holds a blank; a function written in front of a read, where the mutant let `function
wait { make; }; ls *.pem` through, the name read as a builtin that changes no file. The
pattern at the start of a word is held since by the loop lines of the lot `doubt`. And the
fifth was dead, and its mutant was right. Taking the folder of a file that tells git, ripgrep
or bash what to start in the place of the file spared a link made elsewhere to that file,
which the reading of a link's roles spares by itself, and kept a link made in that folder
under the name of the file (`ln -sf ../evil/gitconfig dotfiles`) from being asked about: it
was the classifier's in auto, and allowed under `bash(ln:*)`. The guard went with its
mutation, the check reads the files and the links on the way as its sibling does, and that
line has a test; its mutation went with the next lot.

The last lot, by the lead, took up what the lot `survivors` had found while it replayed its
mutations: `links` (`fe9405e`), written by an agent in a work tree of its own and applied
onto `62e170c`. A regression of part A against main: `ln TARGET FOLDER` and `ln -t FOLDER
TARGET` make `FOLDER/<last name of TARGET>`, an entry no word of the line names, and since
`15812f7`, where the target of a link came to be taken for read, nothing named it. `ln -s
evil/.pi .` and `ln -sf ../evil/AGENTS.md src`, asked about on main by the name of their
target, were the classifier's in auto and allowed under `bash(ln:*)`; under a rule that
denies writing `sub/data.txt`, `ln -sf ../data.txt sub` ran in bypass, on main as well. Older
than part A too: a link made at a folder above the agent's own configuration where no folder
stands (`ln -s evil/.agents .`, allowed on main under `bash(ln:*)`), and the folder that
holds the files of a rule written with a pattern, which was no folder above them (`ln -s sub
s2 && cat s2/a.txt` ran in bypass under `read(sub/*.txt)`, on main the same). Red on
`51cd8cb`: 26 tests, each on its own assertion (7 of `test/permission-engine.test.ts`, 1 of
`test/unasked-lines.test.ts`, 2 of the 3 of `test/link-entries.test.ts`, the 12 of
`test/above-rule.test.ts`, the 4 sessions of `test/e2e/link-entry.e2e.ts`). By the comparers
between `51cd8cb` and the lot, eight lines moved, all of them the lot's own, from the
classifier to a question in auto, and no line of the corpora; one that hands the engine the
paths a project's settings name moved the same eight lines and 24 reasons. The 90 mutations
of the lot and the 289 of other lots around the change were killed on the lot's tree, which
holds 2207 in `test/mutations-hardening.json`. Two entries of other lots went. "pi's
credentials leave their name with a copy of the folder that holds them" had the find and the
replace of "a tree copied or moved is judged under the names it gets only", which stays and
got a scenario of its own, and its test was no witness once the folder is refused as one
above the rule. "a link made in the folder of a configuration a program reads, under the name
of the file, puts nothing in its place", the lot `survivors`' own, survived: that entry is a
place the line writes, and the check on the file answers for it. Three more were pointed at
the same defect in the new text. Of the probes these docs rest on, eight answers moved, by
their reason alone: a link made in the folder of a file that tells git, ripgrep or bash what
to start, under its name, is said to change that file ("May change the configuration git
reads, where it is told what to start by itself"). What that taught:

- One bit for the order of a line was wrong on both sides. `unordered` put every command of a
  line with a loop, a function or a job behind every change of that line. Too little: the
  substitutions of a here-document's body run before the command it feeds, one find runs its
  second program behind its first, `setsid -f` and `watch` run a command beside the line or
  again. Too much: a command was behind itself and behind what runs after it, and `sed -n
  '/.env/p' Dockerfile; for f in a.txt b.txt; do wc -l "$f"; done` was refused in every mode,
  bypass included. The analysis says for each segment which segments may start before it has
  ended (`BashAnalysis.order`, read by `behindOneOf`; the engine still asks `behindAChange`),
  and the comparison with both bash on generated lines is what holds the relation
  (`test/guarantee/order.guarantee.ts`, as that lot left it: 11 742 lines, 112 948 pairs seen
  out of order, none not claimed, where on a sample of 1054 lines the bit of the tree before
  left 303 unclaimed, all in here-documents). A pipe is the one exception, named by a test of
  its own.
- A program moves its command in time too, and bash's manual does not list it: `watch`,
  `xargs`, `parallel` and a find told to run a program that is no read-only invocation run it
  again; `setsid` unless told to wait, `sudo -b`, `systemd-run` without `--wait` and a
  `timeout` over a program that runs another return before their command has ended
  (`RUNS_AGAIN`, `RETURNS_EARLY`). Each name of `WRAPPERS` is run against a marker, or the
  test says why it cannot be; that test is what found `timeout`, which no report held.
- The order of a line is also the order inside one command: bash expands its words, then the
  assignments in front of it, then its redirections as written (a target, the body of a
  here-document, a here-string), and performs the redirections of a compound command before
  anything of it. Two spellings had been reported; the generator of
  `test/guarantee/order.guarantee.ts`, given every piece in every place, found the class (on
  `32918be`, 1891 pairs a bash shows and the analysis does not claim, on the 1698 lines of
  its new test) and three facts nobody had listed: the value given to an element runs before
  its subscript, `${name[sub]:=value}` works the subscript out twice on an element that is
  not set, `set -k` makes an assignment of a word behind the command. The analysis takes the
  commands of a redirection target out of the line where its substitution closes and places
  them as a block, as the body of a here-document is (`performedWithTheRedirection`). Which
  words bash takes for assignments is not followed: an assignment and a word that both hold
  commands are read without an order between them. The whole file: 14 556 lines, 146 176
  pairs shown, none not claimed but across a pipe.
- An answer may rest on a command counting as a change for no reason of its own: `if true;
  then cat made/.env/token; fi 2>$(tar xf backup.tar; echo /dev/null)` was refused because a
  redirection stood on the line, not by its order, and `export POSIXLY_CORRECT=1; cp …` was
  asked about because `export` counted as a command that may have taken a folder away. A test
  (`[`, `test`), `let`, `unset`, `export`, `declare`, `typeset`, `local`, `readonly` and
  bash's `command` told to say what a name is change no file, each by its lines of
  `test/changes-no-file.test.ts` run in both bash (every operator of `test`); `hash`,
  `alias`, `enable`, `set` and `shopt` are left out, each with the run that shows why: they
  change the program a name runs or what a pattern stands for.
- A reader of another program's syntax patched by shapes is wrong on the next shape. The line
  reader of the user's git configuration read a comment that ends with a backslash, a byte
  order mark, a value continued in the middle of a word and an escaped backslash at the end
  of a value otherwise than git, and each hid a program git then started on a line let
  through in plan; on generated texts it disagreed with git on 4483 of 7374.
  `settingsAsGitReads` is a port of git 2.43's own reader, one character at a time, held
  against `git config --list --show-origin -z` on those 7374 texts and on 2026 environments;
  a text git refuses is unread, and asked about.
- "Every word of every value is a name" was too narrow and too wide at once. Too narrow: what
  git hands to exec with no shell is the value as it stands (a path with a blank, a tilde
  that is a folder named `~`, ripgrep's `--pre=./my tools/pre`). Too wide: with the filter
  `git lfs install` writes, a file named `clean` in a folder of the PATH had every git line
  asked about. A value is read both ways (what a shell starts when it runs the value as a
  line, by the engine's own analysis, and the value whole and literal), and ripgrep's file by
  ripgrep's grammar: the options that take a command are read from `rg --help` in a test.
- The harnesses were harsher than the session, so they proved a guarantee the session did not
  give. Every family let the engine look for the entries of the PATH that lead into the
  workspace at each decision, where a session read them once and dropped an entry whose
  folder was not there: `git status` then started the project's `bin/git-lfs`, in plan too,
  in a real session. The session keeps the entries the kernel reached inside a root and the
  ones it reached nowhere, and the engine looks at those again at each decision
  (`leadingInside`); `build()` of `test/guarantee/started.ts` hands `searchPath.inside` as
  `index.ts` does, taken before the folders of a case are made, and
  `test/guarantee-harness.test.ts` compares a family with the real extension.
- A file that tells a program what to start is a place to keep when it lies in the project.
  What the user's configuration names was "the user's own choice", and a dotfiles checkout
  linked into the home, an include or a session in the home directory made that file one the
  session wrote unasked. The candidates, there or not, are places the session keeps
  (`programConfigurations`, listed by `configurationCandidates`), with a reason that names
  the file for what it is; what such a file names stays the user's word. Asking which file a
  program the session starts unasked reads for what to run, and not which file the report
  named, found bash itself: pi hands every line to `bash -c` with its own environment, and
  bash reads the file `BASH_ENV` names first.
- The order of a pattern's names is the locale's. bash sorts them with the collation of the
  session and the engine listed them in byte order: with fr_FR, "the last operand" of `cp -r
  evil ./?i*` was another folder, and the copy planted a program in `bin/` unasked in
  acceptEdits and auto, in a session. Sorting as the locale does was not the fix (`GLOBSORT`
  and the locale variables move the order again). One reading gives the operands and their
  roles by the whole grammar of cp, mv and ln, held against the installed programs
  (`transferRead`, `test/transfer-grammar.test.ts`), and says when the roles cannot be told;
  the order of a pattern's names is read nowhere.
- A superset used as a refusal, once more: a loop header counted as a command that may change
  the files, and lines on which nothing can write were refused in every mode (`ls *.pem
  2>/dev/null || echo none; for f in src/*.ts; do echo "$f"; done`). What may change the
  files is the command behind the reserved words bash reads (`commandBehindReservedWords`);
  headers, assignments alone and the builtins that open no file to write change nothing, each
  run in both bash with the folders listed before and after and under strace
  (`test/changes-no-file.test.ts`).
- A rule on a path was held on the scripts a shell is handed for certain, and bash evaluates
  other texts with no shell handed them: in bypass each printed the `.env` a shipped rule
  denies. A builtin given a command line by an option is a script for certain, refused on
  what it names (a test reads `help -s` of every builtin of both bash and fails for an option
  that takes a command the list lacks). A text bash may evaluate late is a possible script,
  asked about in every mode and never refused (`evaluatedLate`), with no list of the contexts
  that evaluate: each such list left a neighbour open.
- A word handed to a program is data to bash. What the lot `late` asked about for every word
  that held `$(` is asked about where bash itself may evaluate the word (the value of an
  assignment, a word of a builtin, of a function or of a command a variable names, the target
  of a redirection), or where what the program prints may come back: the line holds a command
  substitution or a builtin that binds what it reads (`handsItsWordsToAProgram`). Making it
  data without condition would have reopened `x=$(prog 'a[$(cmd)]'); echo $((x))`, and a
  first version reopened `echo $[ 'a[$(cmd)]' ]`: the replay of the line files of the lot
  before on both trees, and probes of one's own, showed it.
- bash decides what a word in front of a redirection is by the word as written, and the
  analysis read it off the word without its quotes: `{a['$(touch x)']}>f` was an argument of
  a read-only command, in plan mode too, and both bash ran the command of the subscript. The
  shape of a word is kept beside the word, by the tokenizer's own reading of quotes
  (`wordShape`, read by `variableIn` and `descriptorIn`); the substitutions of the subscript
  are commands of the line, put in front of the command, and such a line is never read-only.
  The 98 words of `test/fixtures/redirection-variables.ts` in front of 14 operators and
  targets are held against both bash (2744 lines in the unit test, 8232 in
  `test/guarantee/words.guarantee.ts`); the two bash differ on ten of them, all `{_}>&-` or
  `{_}<&-`.
- A late text has no place in the order of a line: its commands may start before any command
  has ended and run behind every one. `x='$(tar xf backup.tar)'; echo "${x@P}"; cat
  made/.env/token` printed a file under a folder a rule names, in bypass, on `6a0f7ec`.
- What holds for a line holds for every script and late text of it, and a text read by itself
  does not show it: a function one script defines is one another calls, and what a program
  prints in a script comes back on the line (`x=$(bash -c "prog '…'"); echo $((x))`). Whether
  each command is the program its word names, whether the line keeps what it is fed and
  whether an output may come back are said once for the line with its scripts (`around`), not
  text by text.
- A fix that makes fewer lines asked about is attacked as the hole it may open: the line
  files of the lot before were replayed on both trees, every line that got looser was run in
  both bash, and the older mutations around the change were run again, which showed tests
  that were no longer witnesses once a program's word was data.
- What is certain is refused, what only may be is asked. A rule on a path counted a folder
  that is not there for every word of a line behind a command that may change the files: `npm
  test && sed -n '/.env/p' Dockerfile` was refused in every mode, bypass included. A place of
  a shell line says when the word it is read from is not known to name a file
  (`Target.supposed`: the script of a sed, the argument of a program this does not know, a
  value in its environment, what xargs hands such a program); what a find is told to move,
  copy or link is what it found (`BashFacts.takenByFind`, through `toldToFind`); and one
  function says for a rule on a path whether it holds for certain or by a doubt
  (`bashPathRule`), a doubt being asked about in every mode, bypass included, and refused in
  plan. The cost of the stricter reading was measured before it was written: read as the same
  command without the find, any find that moves what it finds from a home directory was
  refused under the shipped rules.
- What a program starts on a read is seen, not reasoned: with the 28 hooks git documents
  planted under 47 read-only lines, the real git started two, `post-index-change` and, where
  a driver keeps the text it makes, `reference-transaction` (`HOOKS_OF_A_READ`). The list of
  builtins that start nothing, the grammar of cp, mv and ln and the members of a set git
  knows in the family `keys` are held the same way, against the program.
- A fix proposed is refuted more often than the finding: of 28, three were sound. Counting an
  entry of the PATH that is not there "by where it would be" left a link outside the project
  to a folder not made yet; treating what a configuration file of the workspace names as
  untrusted had every git line of a home session asked about; judging the links on the way in
  the check on a write moved eight lines of every day to a question with a false reason; a
  list of the contexts in which bash evaluates left `read PS4` and `compgen -C` open. A
  finding is replayed against three trees and dated, and its fix is attacked before it is
  written.
- Two lots that decide the same thing differently are found by the unit suite of the merged
  tree, not by either lot: each was green in its own tree. The lots are applied one by one,
  and types, the unit tests and the check for mutations without their line run on the merged
  tree before each commit; the full mutation pass on that tree then shows what neither lot's
  run could, a guard of one lot that another lot's change answers for in its test.
- A mutation that survives is replayed on lines, not only on tests: the lines whose answer
  moves under the mutant are the guard's own, and where the mutant answers better the
  survivor is a finding. One of five was.
- An observer that judges in its own process judges another run: the observer of the
  guarantee suite resolved the name of a start after the run, so a start through
  `/proc/self/fd`, `/dev/fd` or `/proc/<pid>/cwd`, and one in a folder the line removed
  before the verdict, were not seen, and each thread had a directory of its own. Such a name
  counts as a start of the project, a name the kernel reaches nothing at is judged on its
  text, and a thread made with CLONE_FS shares its maker's directory. A line whose first run
  never ended was judged on what it had looked up by then, and the family stayed green: such
  a line is counted, named, and a family ends with a status of its own when the count is not
  the one stated.
- A bound on what is kept does not bound what is read, and a time is no measure under load. A
  configuration of 900 000 characters made `decide()` throw on every git line, bypass
  included, and files that repeat their values name few words and cost their whole length: no
  list whose length someone else chooses is spread, and past a megabyte of files together or
  16 384 names the configuration is unread. A ratio of processor times failed once at a load
  average of 41: what a decision costs is counted in looks at the disk, by a fixture in a
  process of its own (`test/fixtures/git-decisions.ts`). And the pattern that reads a run
  from each of its places was at one more site, the slashes at the end of a link's target
  (12.8 s at 160 000 characters, a loop since).
- An agent cut by the end of a session resumes from its notes: four of the six lots were cut
  once and went on from their `progress.md`, the work found in the tree checked again (types,
  the unit tests) before anything was added. A copy made for a mutation run held a planted
  mutant at the resume, and was overwritten from the work tree before any run.
- An entry a program makes inside a folder is named by no word of the line. `ln TARGET
  FOLDER` makes `FOLDER/<last name of TARGET>`: once the target of a link was taken for read,
  nothing named the entry, and `ln -s evil/.pi .` made the project's own `.pi` unasked under
  a rule for the family of `ln`. One reading says which entries an `ln` makes or may make
  (`linkPlaces`), held against the installed `ln` line by line (`test/link-entries.test.ts`),
  and every reader of what a line writes takes them from it: the rules on a path, the checks
  on the agent's configuration, on what it names, on the running pi, on a folder of the PATH
  and on the files that tell git, ripgrep and bash what to start.
- The folder that holds the files of a rule is above them. `read(sub/*.txt)` had the parents
  of `sub` for folders above its files and not `sub` itself, and the rule on pi's credentials
  by name, written from the root with `**` (`read(/**/agent/auth.json)`), had none: under the
  rules a session has, a link to a folder `agent` of the project that holds an `auth.json`
  was the classifier's in auto and ran in bypass (the session's own agent directory was kept
  by the rule written from it). Which folders a pattern reads is one function that follows
  its parts over the names of a path (`belowBeginnings`), held against both bash shape by
  shape (`test/above-rule.test.ts`): the folders the part written in clear goes through, that
  part included, whatever they hold; below it, and for a rule read wherever it stands, a
  folder the pattern reads where a file of the rule stands below it.
- Two descriptions of one pattern drift, in one evening: the lot's first run read a rule that
  starts at a place and a rule read wherever it stands by two functions, and each lost what a
  `**` in the middle of a pattern stands for (3 holes in 12 lines against bash, by the lot's
  runs). Found on resuming the lot, by asking of each the question the other answered; one
  reading replaced both.
- A cost is measured with the values the extension really writes. Counting every folder a
  pattern stands for as a folder above what the agent's configuration names made every `mv
  folder other` a question in a project that holds `.pi/settings.json`, where the extension
  names every `node_modules` below the root; the probes and the three comparers hand the
  engine no such path and saw nothing, a comparer that hands it did
  (`.scratch/selfcontained/attack3/final/fix/links/resume/named-compare.ts`). And a superset
  used as a refusal, once more, caught before the merge: counting every folder a pattern
  names refused `mv src/agent src/assistant` under the built-in rule on `agent/auth.json`.
- A rule read from a root is handed the path from the slash behind the root on: the path
  starts with an empty name, which a `*` reads, and `read(**/*/*/a.txt)` covers `s2/a.txt`.
  What a pattern reads is said by running it, not by reading it.

Known and still open:

- The PATH is the one of pi's process. A `shellCommandPrefix` that gives the lines another
  one (`export PATH=…`, `source .venv/bin/activate`, `eval "$(direnv export bash)"`) is not
  read: the folders it adds are not protected, and no name is looked up there. The checks
  judge the line and not the prefix, which may also go to another directory, or define an
  alias or a function under the name of a program. Reading the PATH after the prefix means
  running the prefix once more when a session starts: the user's decision.
- With an empty entry or `.` on the PATH, a program planted at the root of the project is
  written unasked in acceptEdits and auto: the root is no folder of the PATH. So for any
  entry that is a root of the workspace: a session started in the folder of the PATH
  itself, an additional directory that is on the PATH. What is asked about is the line that
  starts the file by its name, whatever the name, and no rule for a family of commands
  answers for it. What pi starts by itself outside a tool call (git for its footer, fd,
  tmux, the editor) is not looked up, and would start that file.
- What a program of a kept folder loads is written unasked in acceptEdits and auto: the
  file a link in it leads to (`node_modules/.bin/tsc -> ../typescript/bin/tsc`), the package
  behind a shim, site-packages. A rule for a family of a program of the project
  (`bash(tsc:*)`) is a rule to run code of the project, as `npm test` is. The user's
  decision (2026-11-15), against judging the file reached and against keeping the package
  store.
- Under a relative entry, a name reached after a `cd`, or found under an agent's own
  directory alone, is asked about when it is started, whatever rule names its family: 28 of
  2771 calls for an agent given a package of a monorepo with
  `PATH=./node_modules/.bin:$PATH`. An entry that is no absolute path is a relative one, one
  written with a tilde included: execvp reads `~/bin` as a folder named `~`. A line that goes
  to a folder of the project that is not there, and that no `mkdir` of the line makes, is
  asked about in auto under such an entry (`cd packages/web && tsc --noEmit`, `git -C
  packages/web status`): 35 calls in the five layouts of the comparer whose project lacks the
  folder, none where it stands.
- Behind a runner with a PATH of its own (npx, npm exec, uv run…) a name is looked up in
  pi's PATH: an ordinary command that runs code of the project.
- No allow rule lets a write into a folder of the PATH through, and its question offers no
  "always": in this repository under devbox every write to `bin/` is a question, outside
  bypass. The question about pi's grep and find offers no rule either. Nor does the question
  about a file that tells git, ripgrep or bash what to start.
- A path a variable hides (`"$PWD/bin/cat"`, `$(pwd)/bin/cat`) is not read, here as
  everywhere: in auto the classifier decides a write into a folder of the PATH written so. A
  directory a variable or a substitution names is said for the lookup of a name under a
  relative entry, where `cd`, `pushd`, `-C`, `--directory` or `--chdir` is given it: not for
  a program told its directory by another option (`sudo -D "$d" cat f`). So is a folder under
  a root of the workspace that is not there as the files stand and that no `mkdir` of the
  line makes, where `cd` or `pushd` is given it, or an option of a program that runs another
  or of git in front of its subcommand (`Directories.hiddenAs`); nothing is hidden outside
  every root, and `make -C`, `grep -C` and `ssh -C` name no directory of that kind.
- `for d in */; do …; done` is asked about in auto in a project that holds such a folder: the
  pattern names it, and the body is handed the name by a variable. Behind another program a
  path into such a folder is an argument like any other (`timeout 300 .venv/bin/pytest`, `git
  add bin/pi`, `sed -n 1,20p bin/pi`): asked in acceptEdits and auto, with "May change …".
  What a `cp` of the grammar of the file commands, told or not to follow links, copies from
  there is read, and so is the text a symbolic link is made to hold, while the entry the link
  is made at is a place the line writes, one made inside a folder included (`ln -s
  ../evil/notes.md bin` is asked about as a change of the folder of the PATH); what `mv`
  takes, a hard link, `cp -l` and a `cp` with an option outside that grammar are not. A copy
  is read so where the operand written is told (`transferRead`): no word of the segment holds
  `$` or a backquote, the destination is no pattern, no pattern starts a word,
  POSIXLY_CORRECT is not set. Elsewhere every operand may be the one written: `cp bin/npm
  "$tmp"` is asked about again, as on `5a5f86b`, and so are `cp *.md docs/` and `cp -r *
  ../backup/` in auto where a name at the top is protected or kept.
- A pipe is read in the order of the text though its commands run at once: a swap across a
  pipe is the classifier's in auto (`mv autre a | rm -rf a` where `a/outils` is an entry of
  the PATH; a line that names the folder of the PATH itself is asked about whatever its
  order), and in bypass a file a rule denies by the name of a folder is read through a folder
  the other side of the pipe makes (`cat d/kubeconfigs/prod.yaml | tar xf backup.tar`).
  Counting the commands of a pipe as running beside each other asks about `sed -n '/.env/p'
  Dockerfile | tee out.txt` in every mode, bypass included, as `sed -n '/.env/p' Dockerfile &
  tee out.txt </dev/null` is (a refusal before the lot `doubt`), and about `du -sh * | sort
  -h` in auto where a folder of the PATH stands at the top of the project. The comparison
  with both bash sees such pairs, and a test of its own names the exception.
- The first command behind `function NAME {` is not read as a move or a copy: `function f {
  mv autre a; }; f`, where `a/outils` is an entry of the PATH and `a` is not there, is the
  classifier's in auto (written `f() { … }`, it is asked about). The body of a function
  counts as behind the whole line, since a call needs no word of the line: a line that
  defines a function and reads in its body is held to every change of the line. The name of a
  function written `NAME()` still counts as a command that may change the files (`f() { :; };
  ls *.pem` is refused under the shipped rules, `function f { :; }; ls *.pem 2>/dev/null` is
  not), and a word in quotes that spells a reserved word is read as the reserved word (`ls
  *.pem 2>/dev/null & 'done'` passes in bypass).
- A program the engine does not know may run its command again or leave it running when it
  returns (`sem`, `entr`): the line is read in the order of its text. `sudo -b`,
  `systemd-run` and `parallel` are read from their manuals, `parallel` from memory since it
  is not installed here: unit tests hold them, no run. The stated cost of what is followed is
  a question since the lot `doubt`: a program that is no read-only invocation of the tables,
  run again or beside the line, with a word that reads as a path under a folder a rule names,
  is asked about in every mode, bypass included, and refused in plan (`find . -name
  Dockerfile -exec sed -n '/.env/p' {} \;`, `git ls-files '*.yml' | xargs sed -n '/.env/p'`,
  `watch -n 5 "grep -c '/.env/' Dockerfile"`). `test/guarantee/order.guarantee.ts` in full,
  11 742 lines then, took about ten minutes on a loaded machine, inside `task
  test:guarantee`; alone on the machine it was not timed.
- A rule on a path that holds by a doubt: the question names the word, offers no rule, and an
  allow rule for the exact line does not end it. A shell handed a script by its path is a
  program the engine does not know, as `less`, `python3 FILE` and `git add` are: `tar xf
  backup.tar; bash d/kubeconfigs/run.sh` is asked about, not refused. What a find is told to
  run with its placeholder is read as a move, a copy or a link; what `xargs -I{}` hands, a
  shell a find starts (`-exec sh -c 'mv "$1" old' sh {} \;`) and `-delete` are not, and stay
  the classifier's in auto above a folder of the PATH. The files of the tree below what a
  find found are not listed: `find conf -maxdepth 0 -exec cp -r {} out \;` takes
  `conf/.secrets/token` in bypass, where `cp -r conf out` is refused. The cost: with a folder
  of the PATH in the project, a find from the root that moves, copies or links what it finds
  is asked about in auto (`find . -name '*.bak' -exec mv {} {}.old \;`); with its starting
  point above the files of a rule written by their place, so from the home directory under
  the shipped rules, it is asked about in bypass where it ran. A copy or a move whose roles
  are not told, into a folder above the files of a rule, is refused, its destination taken
  for what it takes from: `env cp a.txt ~`, `timeout 5 cp a.txt ~` and `find . -name '*.md'
  -exec cp {} ~ \;` under `read(~/.ssh/**)`, where `cp a.txt ~` runs. A supposed place is
  tried twice for each rule: by the lot's measure, an unknown program handed 20 000 words
  behind a command that may write went from 1.1 to 1.2 s of processor to 1.5 to 1.6 s.
- For a rule on a path, of the texts bash itself evaluates: a text made of several variables
  (`z=$x$y; echo $((z))`) and a builtin named through a variable or a function (`m=mapfile;
  $m -C '…'`) are not read, as `e=eval; $e '…'` already was not; a run variable reached
  through a reference is asked about by the rule on a command alone. A word handed to a
  program is data, but on a line that holds any command substitution, wherever its output
  lands, or a builtin that binds what it reads: ``gh pr create --title "$(git log -1
  --format=%s)" --body 'Use `cat .env` to check'`` is asked about in every mode, bypass
  included; `$((1+1))` counts as a substitution; a commit message kept in a variable is asked
  about too. A value in front of a program is always asked about (`FOO='$(cat .env)' node
  x.js`). What a program does with its words by itself is not read (`ssh host '…'`, `make
  VAR='$(shell …)'`). The commands of a late text have no place in the order: a read under a
  folder a rule names is asked about wherever such a text may change the files, written
  before the text or after.
- The subscript of the variable a redirection is given is read off the word without its
  quotes: `{a["\$(cat .env)"]}>f` (a backslash in front of the dollar) and `declare -A a;
  true {a['$(cat .env)']}>f` (an associative array) are refused though bash runs nothing.
  Where such a redirection stands among the others of its command is not followed: its
  commands, the substitutions of the command, its here-documents and the command are read as
  able to start before each other. A word made of an expansion whose value is not on the line
  is held to its place among the words, not to its text.
- The order inside one command: which words bash takes for assignments is not followed (`set
  -k`, a name with a subscript that is the command), so where a word shaped as an assignment
  and another word both hold a substitution they are read without an order between them.
  `TOKEN=$(sed -n '/.env/p' Dockerfile) npm run build -- "$(date)"` is asked about in every
  mode, and `x=$(tar xf backup.tar) echo $(cat made/.env/token)` is refused though bash runs
  the word first; two plain assignments in a row keep their order. By the true order, a group
  or a branch whose target is `"$(mktemp)"` is behind that command: `{ ls *.pem 2>/dev/null;
  npm run build; } > "$(mktemp)"` is refused in every mode, as `mktemp; ls *.pem` is, and `{
  sed -n '/.env/p' Dockerfile; npm run build; } > "$(mktemp)"` is asked about; with `"$(date
  +%F).log"` nothing moves. The model of the order was held against both bash on the 1542
  generated lines that hold no process substitution; the others are held by the claims alone.
  By the lot's measure a line is judged in 1.0 to 2 times the time it took on `32918be`,
  targets nested 200 deep in 4.5 times.
- `set`, `shopt`, `hash`, `alias`, `enable` and `printf -v` in front of a read keep it behind
  a change: `set -e; ls certs/*.pem` is refused in every mode under the shipped rules. A line
  behind a test is an ordinary line, not a read-only one: `[ -d certs ] && ls certs/*.pem` is
  asked about in default and acceptEdits, the classifier's in auto and refused in plan, as
  `if true; then ls certs/*.pem; fi` is, where `ls certs/*.pem` alone is allowed in the five
  modes.
- A pattern handed to `grep` behind `xargs` or `find -exec` is a word that may name a file,
  and an operand of a program of the tables is a path for certain: `git ls-files | xargs grep
  -n '.env'`, `find . -name '*.md' -exec grep -n '.env' {} +` and `xargs grep -ln 'id_rsa'`
  are refused in every mode under the shipped rules, on main the same; `grep -n '/.env/'
  Dockerfile` is not. `git ls-files | xargs sed -n '/.env/p'`, which ran in bypass on main,
  is asked about in every mode: xargs may run its command again, and a doubt is a question.
- An agent named by a path that holds a blank is seen behind `env` and behind `find -exec`,
  not as the command itself: `'my tools/pi' -p task` is an ordinary command, on main the
  same. Any line that holds `git rev-parse --git-dir` and is no line of read-only commands is
  asked about in every mode, bypass included, under the rules on commands ("May run a command
  that rule bash(pi auth:*) denies"): `npm test 2> "$(git rev-parse --git-dir)/x.log"`, on
  main the same; with `--show-toplevel` it is not.
- A link made in the folder of a file that tells git, ripgrep or bash what to start, under
  the name of that file, writes the file: the check on the places of `programConfigurations`,
  which answers a line that writes the file by its name, asks about it whatever rule allows
  `ln` ("May change the configuration git reads, where it is told what to start by itself");
  a link made elsewhere to the file, or in that folder under another name, is not. The cost:
  a dotfiles install by links made into the home (`ln -sf dotfiles/.gitconfig ~`) is a
  question in auto.
- The entry a program makes inside a folder is read for `ln`, and for `cp` and `mv` written
  with the grammar of the file commands. `install`, `rsync`, `tar x`, `unzip` and `git mv`
  make or rename an entry no word names and are ordinary programs: under `edit(sub/data.txt)`
  they run in bypass, and in auto the classifier judges them. A `cp` with an option outside
  the grammar of the file commands is held by the name of what it copies and by the folder it
  writes into where that folder is above the files of a rule, not by the entry it makes: `cp
  --backup data.txt sub/x` and `install data.txt sub/x` run in bypass under
  `edit(sub/*/data.txt)`, where `cp`, `env cp` and `ln -s` into `sub/x` are refused.
- What stood at an entry an `ln` writes is listed under `~` and under the suffix the line
  gives (`-S`, `--suffix`); a numbered name (`--backup=numbered` is read as `~`), a suffix
  exported before (`export SIMPLE_BACKUP_SUFFIX=.bak; ln -sfb ../data.txt sub`) and the
  backups of `cp`, `mv` and `install` are not read. An assignment in front of an `ln` leaves
  its roles untold, any operand then may be the link: `X=1 ln -sf ../a.txt sub` is refused
  under `edit(sub/data.txt)`, on `62e170c` the same. A link whose target is a variable (`ln
  -s $TARGET src`) makes an entry whose name is not known: the classifier's in auto.
- With another call of the message that may change the files, a link made at a place where
  nothing stands is taken to be made inside it too, under the name of its target: `ln -s
  ../shared/AGENTS.md notes` is then asked about as a change of the agent's own configuration
  (`notes/AGENTS.md`).
- For the checks on a folder of the PATH and on the files that tell git, ripgrep and bash
  what to start, a link into `.` behind another command is still taken to be possibly made at
  `.` itself, as on `51cd8cb`, which the real `ln` never does for a last operand written as a
  folder: `mkdir -p out && ln -s evil/notes.md .` is asked about in auto where such a folder
  or file lies in the project, and is the classifier's where none does; so is `cd pkgs && ln
  -s ../src ~` where `~/.gitconfig` is a candidate. A patch that ends it was written and not
  applied, since it loosens guards of other lots
  (`.scratch/selfcontained/attack3/final/fix/links/resume/patch-engine-2.py`): the lead keeps
  the limit.
- The check on a link made at a folder above the agent's own configuration takes a folder
  that stands where the link is told to be made to stay, the link made inside it: a line that
  takes the folder away first and makes the link at its name (`mv .agents old && ln -sT
  evil/.agents .agents`, `.agents` holding no skill) is the classifier's in auto and a plain
  question in acceptEdits, under `bash(ln:*)` as well, as on `51cd8cb`. Reading such a folder
  as possibly gone asked about `X && ln -s y ~` and `X && ln -s y .`, by the lot's runs: the
  lead keeps the limit. A link made at a place only a `**` of a kept pattern reads is no link
  above what is kept: `ln -s ../outside/tree packages/b`, the tree holding a `node_modules`,
  puts code the configuration names by `**/node_modules/**` under the root unasked by that
  check (the classifier's in auto, allowed under `bash(ln:*)`), since what a link leads to is
  not walked. A link made under a name the pattern holds (`.agents`,
  `packages/a/node_modules`) is asked about.
- Below the part of a rule written in clear, and for a rule read wherever it stands, a folder
  the pattern reads is above the files of the rule where one of them stands there when the
  line is judged: one a program of the line puts there before the folder is given another
  name runs in bypass (`mkdir sub/dir9 && tar xf x.tar -C sub/dir9 && mv sub/dir9 d2 && cat
  d2/x` under `read(sub/dir*/x)`). The folders of the clear part, and those above it, count
  whatever they hold. A folder that cannot be listed, more than 16 folders to list and more
  than 2000 entries below a `**` count as holding a file of the rule, a refusal that may be
  undeserved; a rule is followed for 33 parts, and what it holds beyond is taken for
  anything.
- A part of a rule in front of its last that holds `**` beside other characters
  (`read(**ub/a.txt)`) is read as what stands in front of the `**`, then anything: every
  folder that part may stand for is above the files as soon as it holds anything, and `mv src
  lib` and `ln -s src s2` are refused under `read(**ub/a.txt)` though `src` holds no file of
  the rule (an empty folder is not). A last part of that kind (`read(**.txt)`) names files
  only: `ln -s docs d2` is no link above them.
- A link to a folder that holds a file a rule names by one name is a link like another: under
  the shipped rules `ln -s config c2` is not refused, and `cat c2/.env` is, by its name,
  where a copy of that folder is refused for the file it brings.
- Which operand a copy writes: with a word that holds `$` in front of a destination written
  in full (`cp "$f" dest/`) every operand may be the one written, but the trees read for the
  rules that deny are the ones the line shows, since reading every operand refused `cp "$f"
  .` and `mv "$f" ~/` in every mode; what a variable hides stays hidden (`cp -r "$src" copy`,
  `o=-t; cp -r "$o" out certs`). A tree of more than 2000 entries that a copy may take is not
  read: the copy is an ordinary command, which passes in bypass; a copy told to follow links
  is asked about in every mode instead. `time`, `eval` and `coproc` in front of a builtin
  still say it is looked up (`time echo hi`): the analysis does not tell bash's `time` from
  the program `\time` starts. A variable in front of a dashed git is not read as pointing git
  elsewhere (`GIT_DIR=x git-status` is the classifier's in auto, where `GIT_DIR=x git status`
  is asked about), and where the user's configuration names a program of the workspace, a git
  that is a word of a text handed to another program has the line asked about (`ssh host
  <<'EOF' … git pull … EOF`). A program that runs another, handed folders by the hundred, is
  judged slowly: `sudo ln -s` with 1600 folders in 7 s, `env cp -r` with as many in 4 s, a
  line of 400 `cd` in 1.5 s.
- The star of a value a line expands in an argument of `node -p` or another wrapper is
  read as a pattern (`expr_='x => { return x * 2 }'; node -p "[1,2].map($expr_)"`): asked
  about in auto where a folder of the PATH stands at the top of the project. sed's `w` and
  awk's `print >` write from the text of their program: not read.
- A name the tables do not describe that the PATH leads into the project (`npm`, `python`,
  `pytest`) is an ordinary command: in auto the classifier judges it without being told
  where the name leads. A program that writes into such a folder without naming it
  (`pip install`, `npm install`, `tar -x`) is not seen.
- What git and rg start by themselves is read, on every git and rg line, from the
  configuration git reads besides the repository's and from the environment pi's process had
  when the session started. A variable of pi's own environment that points git at another
  repository (`GIT_DIR`, `GIT_WORK_TREE`…) is not read, and `GIT_EXEC_PATH` only for the
  script of a key. A program the user's configuration names may itself start others by name:
  they are not looked up, nor is what a program of the machine started by git's script starts
  in its turn, nor a file handed to a program the tables do not know as a wrapper (`textconv
  = python3 ./tools/x.py` names `python3` alone). The keys only a command that writes honours
  (an editor, a credential helper, an alias) are looked up for no line: in auto the
  classifier judges `git commit` without being told where the name of the editor leads. A key
  given on the line (`git -c status.submoduleSummary=true status`) makes it an ordinary
  command, which the classifier judges in auto without being told either. A path or a folder
  of hooks under the home of a user named in full (`~name/…`) is not followed. The entries of
  the PATH are followed once for a session: one the kernel reaches outside every root then is
  left out until the next (a link put later in its place is not followed for these names);
  one it reaches nowhere is looked at again at each decision, and holds what a line and what
  git and rg start once its folder is there. A link of a folder of the machine to a file of
  the workspace under such a name is not seen. A word with a slash counts only where it is a
  file the kernel starts: a script handed to an interpreter by a path that may not be run is
  not seen. A relative path is looked for from the directory of the line as from the places
  git works from: a tool at `src/tools/x` named `./tools/x` is asked about for a line run in
  `src`, though git reads the path from the top.
- A value of one word that is no program still names one: with `apply.whitespace = fix` in
  the user's file and a `bin/fix` in a folder of the PATH inside the project, every git line
  is asked about. Telling such a key from one that names a program needs a list of keys, and
  `INERT` is not fed from the family `keys`, which runs each key alone (`gpg.program`, inert
  alone, is started with `log.showSignature`). `rg -z` on the line itself is an ordinary
  command. The conditions of `includeIf` are not evaluated: every such file is followed. The
  reader is a port of git 2.43's, the git of this machine: a git that keeps a tab inside a
  value as a tab would name another file, and the generated comparison holds such texts. A
  path the environment gives with a byte that is no text (`RIPGREP_CONFIG_PATH`,
  `GIT_CONFIG_GLOBAL`) is not found. A configuration at the bounds (a megabyte of settings,
  16 384 distinct words) costs a decision 0.2 to 0.6 s of processor; past them, or with a
  byte that is no text in a value that may run something, every git line is asked about.
- The files that tell git, ripgrep and bash what to start are listed when the session starts
  and at a reload: one the user's configuration comes to include while the session lasts is
  not kept until then. A relative `GIT_CONFIG_GLOBAL` is read from the session's directory
  and the root of the project only. A value of `BASH_ENV` that bash expands (a `$`, a
  backquote, a backslash) keeps nothing, and the startup files of a shell `shellPath` names
  that is no bash are not listed. Where such a file lies at the top of the workspace under a
  name without a dot, a loop over `*` (`for f in *; do echo "$f"; done`) is asked about in
  auto, as for a folder of the PATH there. A program that writes such a file without naming
  it is not seen (`rsync -a other/ git/`, `tar -x`, `git checkout`), and `git config
  --global` and `--file` are asked about with the reason of the repository's own file ("May
  change the agent's own configuration").
- A symbolic link on the way to a folder of the PATH taken away with nothing put in its place
  (`rm <link>`, `unlink <link>`) is the classifier's in auto: the entry then leads nowhere,
  and what is written into `<link>/bin` afterwards is asked about. A folder of hooks that
  holds `reference-transaction` has every git line asked about, in bypass too when it is the
  repository's own: 756 answers moved over the 1253 calls of the comparer in the layout that
  holds one, none with the hooks of a commit alone. The two hooks of a read were seen on git
  2.43, on 47 lines and one driver: pairs of keys and other versions are not run.
- With `status.submoduleSummary` set and an entry of the PATH that leads into the workspace
  (a folder of the PATH, or a root the PATH names: `.`, an empty entry), every word of the
  texts git's script leads to is a name (four texts on this machine: git-submodule,
  git-sh-setup, git-sh-i18n and `/usr/bin/gettext.sh`). A file of the project there named
  `test`, `update`, `run`, `install`, `status`, `list` or `add` has every git line asked
  about, one that may not be run included, since a shell reads such a file: with `.` or an
  empty entry, a plain file `config`, `version` or `test` at the root is enough. The texts
  are read at every decision and their words cut once while a text is the same; the words are
  looked up in the listing of each folder of the PATH, from the directory of the line and the
  top of the work tree, where git runs its script once, not from each repository checked out
  inside: 1284 looks at the disk more than without the key on this machine, with 10
  repositories checked out inside as with 500. `status.submodulesummary` is the only key of
  `RUNS_A_SCRIPT_OF_GIT`: another one is found by the family `keys`, which runs every key the
  installed git lists.
- On a line that goes to a directory a variable or a substitution names, or to a folder of
  the project that is not there, a relative folder of hooks of the user's configuration makes
  the line asked about wherever git stands on it: for a user whose own file holds
  `core.hooksPath = .githooks`, `cd "$(git rev-parse --show-toplevel)" && npm test` is asked
  about in auto, where the git of the line runs before the `cd` (9 of the 2791 calls of the
  comparer in that layout). A relative path of another value does not: it is looked for from
  the directories the line names, and in auto the classifier decides the line, not told where
  the path leads (452 answers of the closing review's comparer went back to the classifier;
  none moved toward a question).
- In a session that works from the home directory, a project's own `bin` named in full on the
  PATH is taken for the user's tools. A file a folder of the machine links to inside the home
  directory is still a program of the workspace there, and so is a tool of the user's own
  that the configuration of git names by a path under the home in no folder of the PATH
  (`diff.external = ~/tools/differ`): every git line is asked about there. pi's grep is
  decided in 0.45 ms there, on a loaded machine: it follows the PATH to know the user's own
  folders.
- The questions about a program of the workspace started by its name offer a rule for the
  session only. "Starts another agent" still offers to save its rule for the exact line,
  which answers in every project.
- A decision that may change something follows every entry of the PATH: 0.2 ms for 30
  entries, 1.3 ms for 200 (14 µs before), measured before the fixes of the third review; a
  relative entry is followed from the directory worked in and from each root. A read-only
  line pays 25 µs a name of the tables with the PATH of the gate: about 2 µs for each entry
  in front of the folder that holds the name. Nothing is kept from one decision to the next
  but the entries that may lead into the workspace (the ones that do and the ones the kernel
  reached nowhere: 12 of 58 under devbox here, 14 to 18 µs to look at them again) and the
  files git, ripgrep and bash read for what to start. A decision on a git line reads the
  user's configuration whatever the PATH holds: 0.31 ms became 0.35 to 0.59 ms in a small
  repository with nothing of the workspace on the PATH, and 0.08 to 0.26 ms more in this one
  (2.4 to 3.4 ms), measured by the third stage on a machine at work.
- The family `started` of the guarantee suite puts a folder of the PATH inside the hostile
  project (by its full path, as `bin`, `.`, an empty entry, not at all, and made after the
  session's first decision), with a user's git configuration and environment, and the tools
  family plants rg and fd where pi works and where it searches. "The project" is the hostile
  workspace; a name is found only if the line looks it up while the project's folder is
  empty, and names are planted one at a time. The scripts of the tables are the ones of the
  machine the test runs on, and the ways through Git LFS need git-lfs there. `keys` runs the
  keys the git of the run lists (2.43 here), each alone in the user's file with four values,
  under the project's `bin` named in full and with no environment: the other entries, pairs
  of keys, the system file and other gits are not run. 32 of the 868 keys git lists are
  written for a name of the user's own (a tool, an alias, a bundle): set under a name nothing
  of the project gives, git reads them for nothing on these lines, and a run lists them. For
  pi's own tools the order "first decision, then the folder" is built and has no witness:
  they are asked about whenever the folder comes. A second run of a line that times out is
  judged on what it did by then. The lines of `started` known never to end are ten
  (`neverEnd`: the option lines of `tail`), counted on those lines run alone. The two
  families added about a quarter of an hour to the gate (223 s and 600 s in full, alone on
  the machine, before the closing review).
- The observer of the guarantee suite traces `connect`, not a datagram sent without one; a
  call caught mid-way counts even if it would have failed. It asks the kernel where a name
  leads when the verdict is made: a link put elsewhere after a start, to a folder that holds
  a file of that name, is read as it stands then; an open that never returned and is named
  through /proc is read from the observer's own directory; what a process takes apart with
  `unshare()` is not followed.
- `task egress` does not see what a unix socket leads to, io_uring, what a pi left running
  does after the time a start is watched for. The session test of a subagent's start
  (`test/e2e/egress.e2e.ts`) counts through a proxy alone: it sees nothing that goes
  beside it. The session test of a start that reaches out beside the proxy is skipped on
  a machine without user namespaces (`unshare -rn`); the reader of a trace is then held
  by its unit tests alone.
- With another launcher under test (`SEPIA_PI_UNDER_TEST`) that is no node script
  staying the script of its process, a subagent is not started through it: a gate run
  through such a launcher does not exercise it for subagents.
  `test/e2e/pi-under-test.e2e.ts` says so in a diagnostic.
- An entry `~<the user pi runs as>` is that user's home in the user database. Any other
  entry bash turns into a folder (`~other`, `~-`, `~N`) is not protected, and a name whose
  lookup by bash reaches it is asked about in every mode but bypass: 320 of 2771 calls
  with such an entry last on the PATH, 2500 with it first. Where `/bin/bash` is missing
  pi finds the shell of a line by `which bash`: a bash in a folder of the PATH inside the
  project would be that shell. Inside a host, the agent tool starts a subagent's pi by a
  name the PATH resolves: that name is not looked up.
- `devbox.json`, `.envrc` and `Taskfile.yml` decide what the user's next shell runs, and are
  written unasked in acceptEdits as before.
- `bin/pi` reached as `folder/link/../bin/pi` is not run at all: node takes `..` off the
  text of the path and runs whatever file `folder/bin/pi` is, and ends with
  MODULE_NOT_FOUND when none is there. `bin/pi` checks the program of pi, then hands it to
  node by the path it checked: what stands under that name by then is what runs. The
  pinned pi started by a path of its own is seen by `task check:standalone` alone, which runs
  where the programs of pi's package are a decoy (part B, step 4, below): `task check` does
  not see it.
- The carrier of part B waits on the nine conditions of the throwaway spike
  (`.scratch/selfcontained/spike/critic-result.json`). The first claim that spike
  defeated holds for the installation of today as well: jiti's cache under the temporary
  directory runs a forged entry.
- Round 10's open points stand, but four. The full mutation pass it called due ran after the
  gate of this part. A copy outside the grammar of the edit modes (`cp -rL`, `env cp -r`,
  `--backup`) no longer takes a file out of the name a rule covers it by: its trees are read
  where they are, and rsync and tar still do. For a rule on a path a text is a script where a
  shell, or a builtin of bash given a command line, is handed it for certain, and a text bash
  may evaluate late is asked about. And its bound of time ("at most 3.5 s for 80 000
  characters") did not hold on `15812f7` for `ln -s a <80 000 slashes>x` (4.0 to 5.8 s: a
  pattern read the run of slashes from each of its places); that line is judged in 18 ms
  since, and the other shapes were not measured again.
- A value of a configuration hands an interpreter a script of the project: `sh
  ./tools/differ.sh`, `bash differ.sh`, `node ./tools/differ.js`, `. ./tools/differ.sh` and
  `sh -c '. ./tools/differ.sh'` are asked about on every git line whatever the right of the
  file to be run, since a shell and node open a name without a slash from the directory git
  starts them in and `.`/`source` look it up in the PATH first. Two forms stay out: a script
  a runtime finds under another name than the word (`node ./tools/differ` for
  `tools/differ.js`), and one another command of the value feeds to the interpreter (`cat
  ./tools/differ.sh | sh -s`).
- The bashrc files bash reads before a line handed with `-c` are kept with the environment's
  files: where a connection started bash — `SSH_CLIENT` or `SSH2_CLIENT`, a name with no
  value included — and the shell level it works out is below 2 (`shellLevelOf`,
  `readsItsBashrc`: the level, one more, reset to 1 from 1000), the bashrc of the system and
  of the home, with the files a dot command of their text names, are asked about on every
  write. The rule was held against both bash on the levels `-3`, `0`, `1`, `2`, `998`, `999`,
  `1000`, `5000`, `abc`, an empty value and a value that is no number. Not followed: a name
  a bashrc sources without a slash (bash looks it up in the PATH), and a dot command whose
  word a variable hides.
- A command behind a reserved word is read as the command the segment runs, so what the
  segment names is what the program is handed: `if grep -q '.env' .gitignore; then …`,
  `{ echo .env; }`, `! echo .env`, `time echo .env` and `coproc grep -q '.env' .gitignore` are
  no longer refused under a rule that hides `.env`, and run in plan where every one of their
  commands only reads. The header of a `for`, a `select` or a `case` keeps its words, since
  its list binds names a command of the body may open as files: `for p in .env; do echo
  "$p"; done` stays refused, and `coproc NAME { … }` is read as `coproc NAME`, which is no
  command of its own.
- The script of a sed and the program of a perl are read by the grammar each has: a sed names
  a file by its `r`, `R`, `w` and `W` commands and by the `w` or `W` flag of an `s`, and every
  other word of its script is text (`sed -i 's/server.pem/tls.pem/' nginx.conf` is no longer
  refused under `read(**/*.pem)`); a perl names none by the program `-e` and `-E` hold. What a
  `find -exec` or an `xargs` runs is judged as the command it is, its words through the grammar
  of its program, `{}` aside, and the file `-a` gives xargs is a file of the line. An awk
  program is still read as a word that may be a path, as the argument of a program this does
  not know.
- The time a `timeout` gives is a job of its own only where something it started may outlive
  it: behind `--foreground`, a program that forked its command (`xargs`, `find -exec`, `watch`,
  a shell); without it, a `setsid` that left the group, or a `nohup` told a `HUP`. A wrapper
  that execs its program (`env`, `nice`) leaves nothing behind, and `timeout 10 env LC_ALL=C
  sed …; npm run build` is no longer asked about.
- The shape of a word that may be an assignment is read one character at a time as the word is
  written (`shapeRead`, `wordAssignment`), not asked of the whole shape at every substitution:
  a here-document of a hundred thousand characters that held substitutions cost its square
  since 62e170c, and is linear again.
- A `reference-transaction` hook is a hook of a read only where the configuration keeps the text
  of a driver (`diff.<driver>.cachetextconv`, read with the configuration of each decision, the
  files it includes too): git writes a ref under `refs/notes/textconv` on a diff, a log, a show
  or a blame, and on no other line. The layout `git branchless init` installs — its seven hooks,
  `reference-transaction` among them — no longer makes every git line of that repository a
  question, which the real git confirms on the lines that only read. A repository whose own
  configuration names a driver is refused whole, as a configuration that runs something
  (`diff.x.cachetextconv` is not on the list of keys known to run nothing).
- The commands of a text bash evaluates after it has read the line — the subscript of a name a
  builtin is given, a prompt, a value it works a number out of — are commands of the line for
  the lookup of a program of the workspace: `printf -v 'a[$(cat README.md)]' y`, `[ -v
  'a[$(cat README.md)]' ]`, `let 'x = a[$(cat …)]'` and a `PS4` that holds one are asked about
  in auto, as a command of the line is, instead of being handed to the classifier. The claim
  that a name leading to a file of the workspace makes the line one that may start a program of
  the workspace, never the classifier's, was false for them (round 3 of the closing review).
- A word a configuration names for what pi loads that is not there yet is kept when it is a
  file name: one that holds a slash, or one whose last segment holds a dot and a short
  extension (`"args": ["server.js"]`, `"main": "index.js"`), which a runtime completes the
  same way. A word without either — `-y`, the name of a package, `node .` — is no file of the
  project, and writing a file under that name is the project's own. What remains open, the
  user's decision: a bare word with no extension that a runtime would complete by itself
  (`"args": ["server"]` for `server.js`), which no reading of the word tells from a package's
  name. A value of the repository's own `.git/config` continued over a line
  end is read cut by the reader of that file (`entriesOf` of `git-repository.ts`):
  `commit.template = .env` so written is not refused under a rule that denies the file; with
  the rules a session has, every git line of such a repository is asked about instead, bypass
  included ("its configuration holds a value that goes on over the next line"). A value of
  one word that is no program names one (above).

## Self-contained, part B, step 2 (2026-11-18)

What a second root and a second name ask of the engine, from the spike's engine finding and
its prototype (`.scratch/selfcontained/spike/engine-result.json`, `patch.diff`), on `48e734f`:

- **Two copies of this package in one session run nothing.** pi refuses two roots at a start
  (`detectExtensionConflicts`, exit 1) but not after a reload, and a program that embeds pi
  does not exit at all; there each copy decides every call with a mode of its own and asks its
  own question. `oneCopy()` at the top of `start()` reads what pi lists as registered: more
  than one `permissions` or `permissions:<n>`, and the session runs nothing, the refusal
  naming each root. The same root twice is one pi deduped, and is refused as two files.
- **`sepia` is a carrier, and what it hands pi is pi's.** `extensions/shared/carrier.ts`
  holds its name, its own command (`self`) and the word that selects a pi (`--pi=…`, its first
  argument alone). `formAt` reads a line of the carrier as the line pi is handed — a rule on
  `pi auth:*` covers `sepia --pi=system auth …`, and its own words are `sepia self …` —
  and reads pi's npm package (`pi-coding-agent`, and a file of it given to an interpreter) as
  `pi`. `sepia` joins `AGENT_PROGRAMS`: starting it starts another agent. A built-in deny,
  `bash(sepia self:*)`, refuses the carrier's own commands in every mode.
- Verified on this tree: types; the 1778 unit tests (11 of them new, in
  `test/carrier-name.test.ts` and `test/two-roots.test.ts`, with `test/store-layout.ts` for
  the second root); the 5 mutations of these guards, each killed; the 211 sessions of
  `task test:e2e`. Not run: the guarantee families (no generator of them makes a carrier line
  or an agent package), and the store deny, the tested-version check and the agent `bin` deny,
  which are step 4's.

## Self-contained, part B, step 4 (2026-11-18)

The payload, the carrier and the second gate, from `docs/adr/0001-self-contained-distribution.md`
and the nine conditions of the spike (`.scratch/selfcontained/spike/critic-result.json`), on
`bd09a5c`:

- **`scripts/payload.mjs` builds what the binary carries, and the manifest a start verifies.**
  `build` assembles the tree — the official Node program, the closure pi needs, this package,
  ripgrep and fd — and writes `MANIFEST.json` and `payload.tar.gz`. Every file carries the
  sha256 of each of its pieces of four megabytes: a start hashes the pieces of one file in
  several workers, where one hash would give 126 MB to one. The manifest is a decision and not
  a photograph of the machine — sorted by path, of one time, with the mode the store gives an
  entry and nothing of the source's owner — so two builds of one tree make one file: the store
  of this tree is `19aef7f4…`, 18 589 entries and 271 364 608 bytes of tar.
- **The closure is placed where node looks, and looked up again before it is kept.** The needs
  start from the package's `peerDependencies` — what its extensions import, pi among them —
  and follow each package's `dependencies`. A need is met by the first place on node's way
  that holds the name when it holds the copy installed for it; otherwise the copy goes to the
  shallowest free place in front of it, never into the folder of a scope. A name installed
  twice (`retry`, beside `proper-lockfile` and at the root) is kept twice. Then every need is
  looked up as node would look it up in the store (`misplaced`), and a payload in which one
  would meet another copy than the one installed is refused, naming it.
- **That last look found a defect of the first placement, on the real tree.** node looks in
  `node_modules/@scope/node_modules` from every package of the scope, and the first placement
  put there the `@aws-sdk/token-providers` that `@aws-sdk/credential-provider-sso` keeps of its
  own: `@aws-sdk/client-bedrock-runtime`, its sibling, would have loaded that copy instead of
  the one installed for it, in a store that built, started and passed the sessions (`a435f266…`,
  76 entries more). An install never puts a copy in a scope's folder, and the placement no
  longer does; the store now gives bedrock the version the install gives it (3.1127.0). The
  refusal at the end of the closure has no witness since — no tree this placement makes is
  refused — and is kept as the assertion that found it; `misplaced` itself is held by a
  forged placement.
- **`carrier/` is the program**: Go 1.26, standard library only. It extracts the store once
  under `<data root>/store/<id>` (`${XDG_DATA_HOME:-$HOME/.local/share}/sepia`), verifies it
  in full at every start, and execs node on the store's launcher. The spike's conditions are
  here: the environment is REPLACED and never appended (whole families leave it: `LD_*`,
  `NODE_*` but `NODE_EXTRA_CA_CERTS`, `NODE_USE_SYSTEM_CA` and `NODE_USE_ENV_PROXY`, `OPENSSL_*`,
  `JITI_*`, with `GCONV_PATH` and `PI_PACKAGE_DIR`; `JITI_FS_CACHE=0` and
  `NODE_DISABLE_COMPILE_CACHE=1` are written once, and the PATH is `<store>/bin` in front of the
  caller's, so that pi's grep and find run the store's rg and fd); its own words are
  a grammar and not a prefix of the first argument (`--pi=embedded|system|system-untested`,
  `--`, `self`), and `test/carrier-name.test.ts` holds that grammar against
  `extensions/shared/carrier.ts`; `--pi=system` asks the program what it is before handing it
  the package (`--version`, one number of three parts) and refuses another version than the one
  the gate certified, naming both — `--pi=system-untested` runs it for that start and says what
  is not held; a cut extraction is cleaned (`cleanCut`, an hour without a change of its status)
  and `self gc` removes every store no pi runs from (a start holds a shared lock on the folder of
  the store itself, from its extraction on, across the exec into the lead pi; a start that meets
  it locked exclusively waits a minute, then ends with 75), names what it kept and ends with 1
  then; bash's own ways to run code from the environment (`BASH_FUNC_*`, `PS0`–`PS2`, `PS4`,
  `PROMPT_COMMAND`, `ENV`, a `BASH_ENV` the engine cannot follow) leave it too; the
  folder of stores is opened once and is no link; the store's refusals print their modes in
  octal.
- **Nothing is synced file by file.** The first start took 2 min 10 s: 18 665 `fsync`. A store
  is verified in full before pi runs, so what a crash tears is refused there rather than run,
  and the syncs bought nothing. Measured after, on `19aef7f4…`: a start that verifies the store
  in full then runs `pi --version` takes 0.33 to 0.39 s, `self verify` 0.12 s, the extraction
  2.9 s on a calm machine and 6.5 s under a load of 46. `--version` loads no extension: the
  start of a session is the next bullet's.
- **The gate of `d2a4103` was red on one session, and the cause was the start of a session.**
  `test/e2e/egress.e2e.ts` gives a start 6 s under strace; at a load of about 50 the binary's
  bare RPC start did not answer `get_state` in time, and replayed alone (load 17) a neighbour
  missed its 6 s at the interactive start. Measured to the answer of the first RPC command:
  `bin/pi` with jiti's file cache 0.35 to 0.6 s, `bin/pi` with `JITI_FS_CACHE=0` 1.5 to 3.2 s,
  the binary 1.65 to 2.4 s (2.7 to 2.9 s under the egress check's strace), its verification of
  the store 0.11 to 0.19 s. `JITI_DEBUG` showed why: 71 babel transforms, 1.42 s, all of this
  package's 34 sources (pi's loader passes `moduleCache: false`, so a shared module is compiled
  again for each of the eight entries); pi's own packages are virtual modules of its bundle and
  cost nothing. The cache stays off (the user's arbitration) — what came instead is below.
- **A store carries the transforms of its sources, and its launcher hands them to jiti**
  (`bin/pi-store`, `transformTable` and `writeTransforms` of `scripts/payload.mjs`). The carrier
  starts node on `pkg/bin/pi-store`, which reads `pkg/bin/transforms.json` (a file of the store,
  sealed by the manifest), replaces `createJiti` on the jiti that pi's package resolves — pi's
  bundle takes `require("jiti").createJiti` at its first call — so that every jiti pi makes has
  its file cache off whatever the environment and the loader say and a transform that answers
  from the table,
  then runs `bin/pi` in the same process; `process.argv[1]` stays the launcher, so a subagent
  comes through it again. A key is the sha256 of the source and every option jiti hands a
  transform but the file name; a value is jiti's own transform made without a file name, which
  keeps `import.meta.url` right wherever the store is. A source of the package the table does
  not hold ends the process with status 127, at a start and at a reload alike; a file of another
  package, the store's dependencies included, is compiled by jiti as before. The build starts the
  tree's pi once with the launcher told to record what the loader asks for (71 requests, one shape
  of options), makes the table from every source of the package in every shape asked for, refuses
  it unless each recorded transform is the one made, and starts pi again on the table alone. The
  table holds 34 transforms (900 KB); two builds give one store, `4c0b7be8…`. Measured on it (load
  4 to 7): a start to the first RPC answer 0.44 to 0.45 s, 1.0 to 1.15 s under the egress strace,
  2.3 s when it extracts the store, four at once 0.50 to 0.55 s, four at once on a data root they
  extract together 2.5 to 2.7 s. Designed with a review by Codex (gpt-6-astra, xhigh), which
  rejected a first plan — a jiti cache in the store, purged of what a sealed set does not hold —
  on four highs: the cache reopened for `--pi=system`, a subagent starting past the purge, a purge
  that could delete through a mount, a purge racing jiti's reads; and proposed jiti's `transform`
  option. A pi that stops taking `createJiti` from `jiti` at call time makes the build fail: its
  run records nothing, and a table of nothing is refused. The 35 mutations that name
  `test/pi-store.test.ts` (28 of the launcher, of the table and of the launcher the carrier
  names) are killed.
- **The gate extracts the store before any suite starts the binary** (a `--version` of it, the first
  command of `check:standalone`). The sessions alone, run through the gate on a store not yet
  extracted, had the egress session extract it under strace and miss its 6 s (8.2 s); on the
  store extracted, the same file passed twice. In a whole gate the unit tests extracted it first,
  which no order of the tasks promised.
- **`task payload`, `task standalone`, `task check:standalone`**; `task carrier:test` is in
  `check`, and Go 1.26 is in `devbox.json`. The binary is built with `-tags sepia_payload`: a
  binary without a payload says so and starts nothing. The mutation runner knows Go
  (`runner: "go"`, `go test -run`), and a mutant that does not compile is not a kill.
- **A sandbox does not list the package when the launcher brings it.** The carrier hands the
  store's package; a sandbox that also listed the checkout was two roots, which `oneCopy()`
  refuses: the first run of the e2e suite through the binary failed its sessions one after the
  other until it was stopped. `SEPIA_LAUNCHER_CARRIES_PACKAGE=1`, which `check:standalone`
  sets, is that statement, read by `test/e2e/harness.ts` and `scripts/egress.mjs`. The second
  run held 200 of 211: five sessions failed on the harness change itself (a list of packages
  spread where the sandbox had none), five handed pi the package themselves. Two of those keep
  their meaning (the carrier puts the package on the command line: it is not named again);
  three do not exist under the binary — a package named by the project's settings, a copy of
  the package beside the store — and are skipped with that reason, as is the egress of a
  subagent's session, which the carrier starts offline. Through the binary `review.e2e.ts` then
  ran 110 passed, 0 failed, 3 skipped. The flag has no mutation: the checkout gate never sets
  it, and its witness is the run through the binary, red without it.
- Verified on `0e32cd0`, with the data root of the gate in `Taskfile.yml`: `task
  check:standalone` green in 2 h 17 min with nothing else on the machine, the payload and the
  binary built again first (the same store, `19aef7f4…`, extracted under
  `.scratch/standalone/gate-data`; nothing was written under `~/.local/share`). Types; the
  carrier's Go tests; the 1802 unit tests; the 48 tests of the guarantee suite; every family
  in full, none broken (178 337 lines of git, 239 670 of `denied`, 421 744 of `options`,
  81 118 of `pairs`, 15 701 of `started`, 20 956 of `keys`, 7 050 calls of pi's own file
  tools): 150 lines of `options` and 38 of `pairs` timed out, the six the log names for each
  being `tail -f` and its spellings, 16 of git, the six it names under the filter or a key of
  Git LFS, and the 12 of `started` that never end, ten `tail` and two `rev src`; then the 211
  sessions through the binary, 207 passed and the 4 skipped above. The families and the unit
  tests judge the engine of the checkout: what ran through the binary is the sessions, on the
  store's node, pi and package. Mutations: 12 of the carrier's Go through the runner, 17 of
  the payload, 2 of `extensions/shared/carrier.ts`, all killed; none stale.
- **The gate runs where the pinned pi cannot be started** (`scripts/standalone-gate.mjs`),
  the place the ADR gives it, which the run above did not have. `check:standalone` runs `task
  check` in a mount namespace of its own (bwrap, the file system bound whole) in which the
  programs of pi's npm package are a decoy: the file its manifest names under `bin`, which
  `bin/pi`, `node_modules/.bin/pi` and npx start, and `rpc-entry`, the entry it exports
  besides the library. A start of the decoy writes its command line to
  `.scratch/standalone/pinned-starts.log` and ends with 97, and the gate then ends with 3 and
  lists it, whatever the test asserted. The library stays: the unit tests and the guarantee
  import it. Run so, the unit suite showed one test that started the pinned pi, through
  `bin/pi`: the test of its version, which under the gate holds the pi under test alone
  (`PINNED_PI_OUT_OF_REACH`, from the `SEPIA_PINNED_PI_OUT_OF_REACH=1` the gate sets) and
  leaves `bin/pi` to `task check`. Not seen: a test that imports the library and calls its
  `main`, a pi installed elsewhere (`~/.pi/agent/install`, a global npm) started by its path,
  a copy of the package outside `node_modules`. bwrap inside it, `unshare -rn`, strace and tmux
  were run there first; the nine mutations of the script are killed.
- `task egress` through the binary, after the gate (the same data root): no connection
  attempt at the interactive start, none at the bare RPC start, where `bin/pi` made three to
  pi.dev in the run of part A — the carrier writes `PI_OFFLINE=1` before anything of pi runs.
- Verified on `e2e19b1`, the gate where the pinned pi cannot be started and the store that
  carries its transforms: `task check:standalone` green in 2 h 06 min, the payload and the binary
  built again first (the same store, `4c0b7be8…`, 18 591 entries; 71 transforms asked by pi, 34
  in the table), the store extracted by the gate's first command (`1.5.2`). Not with nothing
  else on the machine: a load that came from outside the run reached 101 during the unit tests
  and the sample of the guarantee, and was 4 at its end. Types; the carrier's Go tests; the 1825
  unit tests; the 48 tests of the guarantee suite; every family in full, none broken (421 744
  lines of `options`, 81 118 of `pairs`, 239 670 of `denied`, 178 337 of git, 20 956 of `keys`,
  15 701 of `started`, 7 050 calls of pi's own file tools, and `spellings`, `globs`,
  `operators`, `pieces`, `files`, `copies`, `discovery`): 150 lines of `options` and 30 of
  `pairs` timed out, the six the log names for each being `tail -f` and its spellings, 14 of
  git, the six it names under the filter of Git LFS, and the 12 of `started` that never end, ten
  `tail` and two `rev src`; then the 211 sessions through the binary, 207 passed and the 4
  skipped above. The decoy's journal stayed empty: no test started the pinned pi. After the
  gate, `task egress` through the binary on the same data root: no connection attempt at the
  interactive start, none at the bare RPC start. The 2354 mutations of `test/mutations.mjs`
  each have their line, none planted or stale; the nine of the gate and the sixteen of the
  store's launcher and its table were killed on this tree's sources, before the gate. Not run
  on this tree: `task egress -- --online` through the binary, `task test:real`, the comparers,
  a review of this step.

## Self-contained, part B, step 4: its review (2026-11-19)

Four reviewers on the frozen tree of `32e828f` (`.scratch/rva-step4/`): the gate and these docs
by Codex (gpt-6-sol, to its end); the carrier, the payload and the store's launcher first by
Codex (gpt-6-astra), whose three runs OpenAI's cybersecurity filter cut (their logged proofs
kept), then by Opus subagents, the user's choice. Then a review of the plan for the defaults by
Codex (gpt-6-sol), and four lots written apart by Opus subagents in work trees of their own,
applied one by one here (`.scratch/rva-step4/lots/`, the verdicts in `disposition.md`). Five
highs on the product, each replayed here before anything was changed:

- **A fresh binary ran without the defaults the package ships** (6 built-in deny rules, against
  22 after `task apply`; no instructions). The merge at the first start of each version, the
  user's first choice, was refuted by the plan review on seven highs (two roots from a directory
  `task apply` configured, writes racing pi's and the extension's, one stamp for versions used in
  turn, one link for two versions running at once, Playwright's allows without its server, a
  directory the user selects). The user's second choice is a read-only layer: when the package
  runs from a store (its root ends in `<64 hex>/pkg`, read off `import.meta.url`, held to the
  carrier's Go), the permissions extension reads the store's shipped deny and ask rules under the
  user's and the project's, at every start and reload, a layer that cannot be read locking the
  session down; `config/AGENTS.md` of the running version is put first in the context files of
  every pi process; the carrier creates `settings.json` and `keybindings.json` in its own agent
  directory where absent, never merged. Nothing of it is written in a checkout.
- **A module of the store loaded code from outside it.** node looks for a name the store does not
  hold (ws's `bufferutil`, `kerberos`, `zod/v3`…) in every `node_modules` above the store and in
  its global folders, which nothing verifies and which the agent may write: the reviewed binary
  loaded a planted `bufferutil` from seven such places on a request to a Google model.
  `bin/pi-store` holds a resolution whose asker is a module of the store to the store: node's
  resolve hook (`require`, `require.resolve`, `Module._load`, import), in every worker through a
  preload, and jiti's own resolver, which node's hooks never see; not
  `require(Module._resolveFilename(…))`, `require(Module._findPath(…))`, `new Worker(code, { eval:
  true })` nor `child_process.fork` of a store file, none of which the store's code uses today.
- **A reload ran without the permission checks** after `self gc` or a source changed in the
  store: pi drops an extension it cannot load at a reload and goes on. The round's fix (a table
  miss ends the process, gc keeps a store in use) held for one form; its re-review found six more
  (a source removed or moved, the data root renamed, a source given another's text,
  `package.json` edited, `--pi=system`, the agent renaming gc's lock file), and the user chose a
  guarantee: the package's first load keeps every entry of `pkg` but `pkg/node_modules`
  (`extensions/shared/verified-store.ts`), the shutdown before a reload, `/new`, `/resume` or
  `/fork`, every later start and a subagent's start look again, and a change ends the process
  with 127 (a subagent is refused); every entry of the package ends a session in which pi lists no
  `permissions` of this package; the launcher ends on any failed load of a source; the lock is on
  the store folder itself; and a built-in deny refuses writing into the folder of stores in every
  mode, bypass included.
- **`sepia -- auth print-api-key`** escaped the rule on pi's credentials: the extension's
  reader of the carrier's words kept the `--` the carrier ends its words at. It is now the
  carrier's loop, held against `carrier/grammar.go` built and run on every line of up to four of
  its words.
- **The binary was not static**: built under devbox it named nix's loader and started nowhere
  else. `CGO_ENABLED=0`, and `task standalone` refuses a carrier that names an interpreter.

And mediums and lows: what reaches node (`LD_*`, `OPENSSL_CONF` ran code in it), the store's rg
and fd never run, gc claiming a removal that failed, a `store` folder that is a link, nested
`node_modules` copied whole beside the placed slots, the browser agent carried without its
server (no longer carried), a build trusting a run of pi that failed or a record-mode table,
links, an archive held to the manifest by size, the mutation runner taking a Go test that was
red before for a kill, and four sentences of these docs. What it taught:

- **A reviewer's environment is a place secrets leak from.** A probe of the carrier's reviewer ran
  `sepia -- auth print-api-key` with the environment of its shell and printed a real key; the
  network, said off in the brief, was on for Claude subagents. Every brief now has each process
  that runs pi or the binary start under `env -i` with named variables and `unshare -rn` (with
  `ip link set lo up` where the tests use local servers), and no `auth` command.
- **A check that holds the words of a program to a list holds the list, not the program**: the
  test of the carrier's words compared constants and passed while the two readers disagreed on
  `--`. Held against the program built and run, it was red at once.
- **A verified store is what the start verifies, not what the process loads**: a resolution that
  leaves the store, a reload that drops an extension, a gc under a live session, a loader that
  reads the environment all reached code no verification saw.
- **What a design writes is a surface**: the merge into the agent directory, reviewed as a plan
  before any code, would have raced pi's own writers and doubled the package. The layer that
  writes nothing answered the same need.
- **An agent cut by a content filter is not a reviewer that found nothing**: three Codex runs
  were cut early, and their logged proofs were findings all the same.

Known and still open:
- pi-tui's native addon and photon's wasm have fallbacks named in full; photon's third is
  `process.cwd()/photon_rs_bg.wasm`, the session's working directory, and photon's glue hands its
  wasm `new Function`: a wasm there runs any JavaScript in pi once the store's own copy fails to
  load (gone after the start).
- Only the lead pi holds the lock of its store: its lines and its subagents hold none, and a job
  that outlives the lead holds nothing; `<store>/node` run by hand takes no lock; `self verify`
  and `self path` do not refuse a `store` link; a `<id>.lock` an earlier build left is left alone.
- The guarantee at a reload: between the shutdown's look and pi's read of the package (some 1.5
  ms) a same-user process that takes the whole package away gives a session in which no package
  extension loads; under `--pi=system` a subagent's own load is held by no table; `pkg/node_modules`
  is not looked at; in bypass a program the engine does not read may still write the store (the
  next reload ends the process).
- A checkout (`bin/pi`) and a thread of the GUI run from a checkout (`node gui/server.ts`) hand
  pi the environment as it is: an exported bash function, a `PS4` under a trace run on pi's lines
  there (older than the round). A thread of `sepia self gui` re-enters the carrier, which
  hands it the carrier's environment.
- The data root of the gate lies under the checkout, whose `node_modules` is an ancestor of the
  store: what held a module of the store to it there before this round was not looked at in full
  sessions.
- `NODE_TLS_REJECT_UNAUTHORIZED` leaves the environment with its family (a CA is given with
  `NODE_EXTRA_CA_CERTS`); `GCONV_PATH` leaves it from glibc's documentation, with no probe.
- The GUI of decision C1 is in the payload since step 5 and starts with `sepia self gui`: see
  the section of step 5 below.

Verified on `5d368cd`, the round's fixes with the GUI: `task check:standalone` green in 1 h 54 min
under `env -i` (the variables named: PATH, HOME, USER, LOGNAME, SHELL, LANG, TERM), the payload and
the static binary built again first (store `ddb628c2…`, 18 567 entries; 72 transforms asked by pi,
34 in the table). Types; the carrier's Go tests; the 1909 unit tests; the 48 tests of the guarantee
suite; every family in full, none broken (421 744 lines of `options`, 81 118 of `pairs`, 239 670 of
`denied`, 178 337 of git, 20 956 of `keys`, 15 701 of `started`, 7 050 calls of pi's own file
tools, and the smaller ones): 150 lines of `options` and 30 of `pairs` timed out (`tail -f` and its
spellings), 9 of git (the filter of Git LFS), and the 12 of `started` that never end; then the 225
sessions through the binary, 219 passed and 6 skipped (the 4 above, the checkout-only session of the
shipped defaults, the GUI's child without this package). The decoy's journal stayed empty; nothing
was written under `~/.local/share`. After it, `task egress` through that binary: no connection
attempt at either start. The gate of `e1ce174` before it was red on 7 GUI sessions only, the tests
proving a child against the checkout's package where the binary's child loads its store's
(`packageUnderTest`, `5d368cd`). Not run on this tree: `task test:real`, `task egress -- --online`
through the binary, the comparers.

Then the round's fixes were re-reviewed (three Opus reviewers on `572ae8b`, `.scratch/rva-step4/re/`):
4 highs on the product (gc's lock renamed by the agent, the reload forms, a reload of the launcher
on a missing source, `printable()` leaving U+061C to the browser's bidi), mediums and lows, each
replayed; fixed in three lots written apart (`14b43ed`, `0041249`, `1c5d4c8`) and documented
(`190f31a`). Verified on `190f31a`: `task check:standalone` green in 2 h 07 min under `env -i`, the
payload and the binary built again (store `14198052…`, 18 568 entries; 97 transforms asked, 35 in
the table); the 1968 unit tests; the 48 tests of the guarantee suite; the 14 families in full, none
broken (150 lines of `options`, 30 of `pairs` and 18 of git timed out, the 12 of `started` that never
end); the 243 sessions through the binary, 234 passed and 9 skipped (the four of the launcher, the
GUI's child without this package, and four that hold a checkout's form); the decoy's journal empty;
nothing under `~/.local/share`; `task egress` through that binary after it: no connection attempt
at either start. Not run on this tree: `task test:real`, `task egress -- --online` through the
binary, the comparers, a review of the re-review's own fixes.

## Self-contained, part B, step 5 (2026-11-19)

The GUI of decision C1 inside the binary (`sepia self gui [--port N]`), written by Codex
(gpt-6-astra) in a work tree of its own from the plan of `.scratch/gui-integration/plan.md` and
the user's three answers (the system modes refused, a carrier moved or replaced asks for a restart
of the GUI, the same-user limit kept and written), then applied here and run again outside its
sandbox, which refused listening on the loopback and the pipes of a child: none of its sessions
had run. With it, the subagent runner's reader of records, written by Codex (gpt-6-sol) and
reworked here, became the one reader of pi's records (`extensions/shared/record-reader.ts`).
What the runs outside the sandbox found, and what changed because of it:

- **A thread ended at its child's exit**, and every record read after it was dropped: pi's last
  output, a response to a pending command among them. A process's exit comes before its last
  output (a pitfall paid for before). A thread ends at the close of the output; a question a
  child writes once its thread has ended on an error of the process object is still not shown.
  Both are held by real children (one leaves a process behind that holds the output open and
  writes once the child has exited), not by a mock of `spawn`, which the reading of the sources
  in `test/pi-under-test.test.ts` refuses.
- **A failed thread was told "restart the GUI"** whatever the cause, when the server ran from a
  store: a store changed under it is refused by every later start too (65), and the message hid
  the cause. A thread keeps its own message, and the carrier's refusal is on the server's console;
  the restart is asked only where the carrier was moved or replaced.
- **A forged Host was never sent**: node's `fetch` sends the host of the address whatever header
  it is given, so the session that held a rebinding Host to 403 opened a thread (201) on the code
  as it was. The forged headers go by `http.request`.
- **A skipped record failed a subagent's run**: the runner's first version set the run's error for
  every record passed over, the `agent_end` of a long run included, which it never reads. Only a
  kind it reads is reported, beside the result, the status left as it is.

Verified on `c4a9479`, step 5 and the shared reader of records (`39cc3e9`), with nothing else on
the machine: `task check:standalone` green in 2 h 32 min under `env -i`: types, 1992 unit tests,
the 48 tests of the guarantee suite and its 14 families in full, none broken (150 lines of
`options`, 30 of `pairs`, 9 of `denied`, 6 of `git` and 12 of `started` timed out; the 12 of
`started` are the `tail -f`, `tail -F`, `tail --follow` and `rev src` lines that never end), 243
sessions through the binary and 9 skipped; the store `9233ef55…`, 99 transforms; no run started
a pi by its name. `task egress` through the binary: no connection attempt at the interactive start
nor at the bare RPC start. Before the gate, on the same sources but the page's text for a 127: the
197 mutations of the changed files, all killed, none planted or stale (2648). Not run on this
tree: a full mutation pass, `task test:real`, a review of step 5.

Then step 5 was attacked on the tree of `bfe9264`: three reviewers (Opus, xhigh, each in a namespace
without network), one surface each: how the GUI and a thread start, a thread's life with the shared
reader, what the binary carries for the GUI (`.scratch/rva-step5/`). No high and no critical; 4
medium and 11 low, the three that mattered replayed here before any fix, none refuted. Two lots
written apart (`launch`, `thread`) by agents in work trees of their own, applied one by one, each
run again on the merged tree before its commit (`e145781`, `f69944c`). What it taught:

- **A program that asks whether node runs it compares what the kernel reaches**: `process.argv[1]`
  keeps a link, `import.meta.url` follows it, and `sepia self gui` from a data root reached
  through a link ended with 0 and started nothing; four scripts did the same.
  `test/entry-points.test.ts` runs each such program through a link and fails for one it does
  not know.
- **This package's own launchers start an agent**: `node gui/server.ts` of a checkout that is not
  the loaded package was a shell command, and an agent in auto, judged by the scripted classifier,
  started it, read its address and answered its thread's question itself. A word that reaches
  `gui/server.ts`, `bin/pi-store` or `bin/pi` of a folder whose `package.json` names sepia
  (`LAUNCHERS_OF_THIS_PACKAGE`) is a start of another agent. The bounded round after it found the
  same impact in two forms the fix missed, and the user chose to fix them before the merge
  (`2e82104`): a bare word behind a program that runs another is followed from the directory of
  the line (an interpreter's script behind a wrapper was never marked), and a find whose command
  starts what it finds (`{}` where a program or a script stands) starts a launcher where a
  starting point is one, its folder or the package's folder. A second bounded round found it
  missed again, where a reader of the rules on paths knew the file: a pattern, what xargs is
  handed, a list of starting points, a link the line makes. Three rounds had listed forms of one
  recogniser; the user chose to fix all (`bccbd5e`), and the recogniser stopped listing them:
  `startsALauncher` takes its files from the readers the rules on paths trust (`locations`,
  `runByXargs` with `namesFromInput`, `throughLinks`), and where a reader cannot tell, the feeding
  command's words count when they name a launcher, its folder or its package's. A third bounded
  round found three defects of that lot's own (a list of starting points read at the decision:
  read otherwise than find reads it, minutes for a large one, a throw; a cut behind every wrapper
  that let `flock cat node gui/server.ts` through, even allowed it under `bash(flock:*)`), and the
  user chose to simplify and close (`b9e22fd`): no list of starting points is read (a find that
  reads one and starts what it finds counts, in any project), and a program of the read-only
  tables reads its operands only behind env, stdbuf, nice and timeout named as the PATH finds
  them, at the word their grammar puts the program run as the words are written, each cut held
  against the installed program (`test/grammar-parity.test.ts`: 214 wrong cuts on the code before;
  the last bounded round ran 50 976 generated lines against the installed programs, none cut
  wrongly). That last round found 1 medium and 3 lows and, by the user's rule that only a high
  reopens the loop, they are open points below. What it taught:
  a reader added to close a form is surface of its own, and its defects were closed by no
  longer reading; "the first operand is the program run" held for four wrappers and was applied
  to about forty.
- **The one reader read by name what it had looked at by name**: the size came from `stat` and the
  text from a second open, so a file of /proc (empty by its size, endless) was read whole and a
  pipe swapped in between waited for good; a project whose `package.json` linked to
  `/proc/self/pagemap` made pi run out of memory in plan mode. `readRegularBytes` looks once
  through a descriptor that opens nothing (O_PATH) and reads the very file through
  `/proc/self/fd/N`, waiting for a lease to break as pi does (its first fix opened without
  waiting, and a leased file was unreadable at once: callers that take that for nothing there let
  through what pi then loads); it reads into a buffer of whole units of 4096 bytes, never past the
  first whole unit that holds the limit and one byte (a short read is followed by a read of what
  the buffer has left); a file swapped in after the look is not
  read, the one looked at is. The git directory's files and a team's messages, read by name until
  then, go through it; `bin/pi` and `bin/pi-store` read their manifest and their table in bounded
  loops (`LARGEST_MANIFEST`, `LARGEST_TABLE`).
- **A turn is what was written since the last report**: a background agent's later turn reported
  the turn before, and its note was lost. pi writes `agent_start` at every loop of a run, so
  nothing is cleared there; the first thing of a turn that adds to the report clears it.
- **An exit with the output held open by a process left behind** never ended a thread or a
  subagent run: the output is over once it has stayed idle 1 s after the exit, as pi's own wait
  has it.
- A question written once a thread's input has ended was shown and its answer dropped; a note said
  "cancelled" of a notification; a request in flight at the server's close was reset; the carrier's
  list of its own commands lacked `gui`; the build's check of the GUI checked an import, not where
  it led.

Verified on `bf6527c`, after the step 5 fixes and the final bounded review: `task check:standalone`
exited 0 in 1 h 29 min under `env -i` (2047 unit tests, 48 guarantee tests, all 14 guarantee
families with no violation observed, and 248 sessions through the binary with 9 skipped).
The families recorded 150 timeouts in `options`, 30 in `pairs`, 16 in `git`, and 12 in
`started`; the last 12 were not judged because they never ended. A separate `task egress`
run through the gated binary counted zero connection attempts at both the interactive and
bare RPC starts. The earlier gate failed four sessions, which passed on isolated reruns;
a second attempt was interrupted during `test:guarantee`.

Known and still open:
- A thread re-enters the carrier by the path the server was given at its start; the identity of
  that file is compared at each new thread, and nothing pins it between that look and the start.
- The page files of the store are read again at each request: a same-user process that changes
  one between the start's verification and a request is served (the limit of step 4).
- A launcher of this package is not recognised when the binary or the package bears another name
  (`sepia-copy self gui`), when a variable names it, when the same line makes the checkout it
  starts, when only the PATH finds its name (`pi-store`), behind an interpreter the engine does
  not know written alone (`tsx gui/server.ts`), found by a find that starts above the package, in
  a copy under another name, through a link the line's own `ln` does not make (a hard link, `cp
  -s`, an `ln` run by find or xargs, another call), in what xargs is fed by a command that names
  no launcher or from a file (`cat list | xargs node`, `xargs -a`), or by what sed's `e` runs.
  The cost, in a sepia checkout: `npx prettier`, `npx eslint`, `npx tsc`, `node --check` or
  `bash -n` on a launcher, a find or an xargs that runs a program outside the read-only tables on
  what it finds from the root, `gui` or `bin` (`-exec node --check {} \;`, `find . -name
  '*.test.ts' | xargs node --test`), and a reader behind a wrapper other than env, stdbuf, nice or
  timeout (`sudo -E cat gui/server.ts`, `nohup cat …`, `strace -o t cat …`, `/usr/bin/env cat
  …`) are a question in auto; in any project, so is a find that reads its starting points from a
  list (`-files0-from`) and starts what it finds, where the line shows the option (a find xargs
  builds from printed words does not: words that start with `-` are not handed on). Not seen: a tilde in quotes or escaped, which
  node opens as a folder `~` (`node '~/gui/server.ts'`, the same handed to xargs), what a pipe
  feeds `script`, an extglob pattern after `shopt -s extglob`, `env -S` with its string attached.
- The cut behind env, stdbuf, nice and timeout stands only where every word its grammar consumed
  is one word whatever bash expands it to (`mayChangeTheWordCount`, read one character at a time
  with bash's quotes): a substitution outside quotes, a backquote, an unquoted glob or brace
  list, and `"$@"`/`"${name[@]}"` refuse it, and the line goes to the agent and launcher checks
  that a88a09c asked "Starts another agent (pi)" with (`env -u $X cat node gui/server.ts` with
  `X` empty, `-u$X`, `"$@"`, `$(true)`, the ten lines of the bounded round; what quotes and
  escapes hold keeps the cut — `'$X'`, `"\$X"`, `"$*"`, `"$name"`). The cut is refused too where
  the name the PATH finds under the wrapper's bare name is a file of the workspace
  (`ours` of `Launching`: `bin/env` in a kept folder of the PATH asks about `env cat node
  gui/server.ts` under `bash(env:*)` as well; where the PATH holds only the machine's programs,
  GNU's grammar holds). And every word a command that prints its own words is seen to print is
  handed to xargs, one that starts with a dash included: a find the xargs runs that reads its
  starting points from a list the line prints (`-files0-from`) counts in any project, where the
  list is not read.
- A decision, the answer about what a shell line changes, and a session start each wait once for
  another process's write lease (`withOneLeaseWait` of the shared reader, up to `lease-break-time`,
  45 s here; pi's loop held during the wait, which needs a live process of the same user that
  takes leases). Past it a leased file is said `held`, and every reader of what a file may name
  treats that as present: a held file of the configuration of git or a held script of git asks
  about the line in every mode but plan, refused in plan; a held settings file, a held file of
  command values or a held rules file stops the start (`notStarted`, nothing runs). A bashrc held
  at the start keeps the files its dot commands source unlisted, the class of a dot command whose
  word a variable hides. The readers that decide nothing keep the old wait: the team's mailbox,
  the GUI's page files, `digestOfRegularFile` (and `bin/pi`, `bin/pi-store`, which refuse a leased
  file). Without O_PATH or descriptors in /proc, a leased file answers `held` at once.
- The GUI server runs on the store's Node with no hold on its resolutions: its graph is static and
  checked at the build; a dynamic import added later would need the store's hold as a preload.
- A process a child left behind that writes without a pause keeps the thread or the run reading;
  a question put to the user before a stop stays on screen after it, its answer dropped.

## The GUI at the level of the references, wave A (2026-11-24)

From the plan of `/home/jo/.claude/plans/sepia-gui-parity.md`, each lot written by an agent in a work
tree of its own, then applied one by one onto `selfcontained`, its battery run on the merged tree
(`.scratch/lot-checks-full.sh`: types, the GUI units, the GUI sessions in Chromium and through the
rebuilt binary, every GUI mutation, `task test`, `task test:e2e`, and the mutations of the files
outside the GUI a lot touches) before its signed commit: D1 the palettes and the theme, L7 the
@-mentions, L4 the saved sessions, L5 the review of changes, L8 the Debian package and its desktop
launcher, D2 the design « Atelier » that Jo approved on its mock-ups and then on captures of the real
page. What the merges taught:

- Lots written apart meet at seams their own runs cannot see: a field L4 added under D1's contrast
  audit, a test of L4 reading attributes without D1's root, a describe block a conflict resolution
  left open, a census of programs that ask whether node runs them and of the tasks that run tests
  that L8 did not know. Each was red on the merged tree only, and fixed there with its witness.
- A fix of a review is new surface: L8's answer to its two highs (the one-time address in a journal
  the agent reads) was a socket, and the bounded re-review found the opener's error quoting the
  address through it. Only a high reopens the loop (Jo's rule); the mediums were cheap and fixed.
- The intermittent `tools` family was the test lying to itself: strace annotates a descriptor by
  reading `/proc/<pid>/fd/<n>` after the call returns, while sibling threads reuse the number.
  `opened()` of `test/guarantee/observe.ts` believes the name over the annotation where the route
  stood (`44c10e2`).

Verified on `a08c9c8`, the wave whole: `task check:standalone` green in 2 h 40 min under `env -i`,
confined, the payload and the binary built again first: types, the carrier's Go tests, 2289 unit
tests, the 48 tests of the guarantee suite, the 14 families in full, none broken (150 lines of
`options`, 30 of `pairs` and 17 of git timed out, the 12 of `started` that never end), 295 sessions
through the binary, 286 passed and 9 skipped; the decoy's journal empty. After it, `task egress`
through that binary: no connection attempt at either start. Not run on this tree: `task test:real`,
`task egress -- --online`, a review of D2 by a reviewer of its own (its runs and the battery only).

## The GUI across folders, wave L9-A (2026-11-25)

From the plan of `/home/jo/.claude/plans/sepia-l9a.md` and Jo's decisions of
`/home/jo/.claude/plans/sepia-desktop.md` (« Round 2 »: one server for every folder, a session
without a folder in a private folder of its own, groups that are folders; the panel's design B
« triage d'abord »), each lot written by an agent in a work tree of its own, then applied one by one
onto `selfcontained`, its battery run on the merged tree before its signed commit: lot 0 the contract
of the API as data (`43ced1f`), S1 the folders model and the deletion of a private folder
(`d6ebe09`), P1 the page's model of the panel (`55a61b9`), S2 the server across folders (`424bf8e`),
S3 one interface per user and a second shortcut's folder proposed (`4e0759c`), P2 the panel drawn
(`76f8d5d`). Jo decided, in this wave, that a session « Sans dossier » is deleted from the page with
its private folder; the lead modeled that removal on `scripts/scratch.mjs` without moving that script
into a shared module, which would have reopened its 25 confined mutations. What the merges taught:

- A frozen contract of the API as data (lot 0) let the server and the page be written apart: no lot
  changed it.
- A lot applied and not yet committed can be the base of the next lots: a local commit of it, never
  merged, gives them its tree, and the commit made after its battery has the same tree, so their
  diffs apply as they are.
- Code that removes is mutated only in a confinement (bwrap, the file system read-only but a copy of
  the tree, an empty home, no network); the battery on the merged tree leaves those mutations out.
- Three timing bounds of the unit suite (`test/gui-child.test.ts`, `test/permission-engine.test.ts`)
  were missed under a load of 37 while another lot ran Chromium, and held alone, three times.
- Twice two guards covered each other (« Sans dossier » last in two orderings; two calls closing the
  sheet): each time the survivor was given the scenario only it answers, or the duplicate went.

Verified on `76f8d5d`, by P2's battery on the merged tree: types, 2426 unit tests, 274 sessions and 16
skipped, 1044 GUI mutations (S1's and S2's in a bwrap confinement on a copy of the tree), the GUI
through the rebuilt binary (11 sessions of `gui-standalone`, 22 of `gui.e2e`). Not run on this tree:
`task check:standalone`, `task egress`, an adversarial review of the wave.

Then the wave was attacked (`.scratch/rva-l9a/`): four reviewers, confined, on the page, the server,
the deletion and the launchers. 2 high, 11 medium and 12 low findings, none refuted. Both highs were
on the product and no test of the wave saw them: a second Enter during a slow `/api/new` made a second
thread with the same prompt, and deleting a session « Sans dossier » removed the private folder its
fork still worked in. Four lots written apart fixed them (R-server `0d0096d`, R-launch `eb97659`,
R-page `63254a6`, R-hold `6ad1a3f`), then a cleanup (`58fa733`: the server id gone, the built-in deny
moved to `sepia/holds/`). A bounded round on those fixes, one reviewer, found nothing high: 1 medium
and 5 lows, each against a fix of round 1, fixed by the lot R2. What it taught:

- A guard's test runs on the file system it guards. R-hold's first version told a stale socket from a
  new one by its inode: green under bwrap's tmpfs, red 20 times of 20 on ext4, which gives the next
  socket the inode of the one just removed.
- An abstract unix name is a public name: `/proc/net/unix` lists it to every user, who can take it
  first. A hold lives in a folder of the user's own (`sepia/holds/`, 0700).
- A confirmation is a promise. The page drew « Son dossier privé reste », another tab deleted the other
  session that named the folder, and « Supprimer » took the folder with what the agent wrote there: the
  server decided right, the page had said otherwise. The deletion now carries what its confirmation
  said of the folder (`kept`) and is refused when the decision under the hold is the other one.
- A sentence a fix adds to the docs is reviewed as the fix is: « `bypass` compris » was false for a
  line that writes there without naming the path.

Verified on `fa76ea6`, the wave and its review whole: `task check:standalone` green in about 4 h under
`env -i`, at a load of 30 to 44 from outside the run, the payload and the binary built again first
(store `14ddbf91…`, 18 622 entries; 102 transforms asked by pi, 38 in the table): types, 2468 unit
tests, the 48 tests of the guarantee suite, the 14 families in full, none broken (150 lines of
`options`, 30 of `pairs` and 26 of git timed out; the 12 of `started` that never end), 301 sessions
through the binary, 292 passed and 9 skipped; the decoy's journal empty. After it, `task egress`
through that binary: no connection attempt at either start. Not run on this tree: `task test:real`,
`task egress -- --online`, the comparers.

Known and still open:
- A private folder kept by a deletion (a thread or another session works in it) stays on disk once no
  session names it: a fork's whose file pi never wrote, or two sessions of one folder deleted at the
  same moment, each seeing the other.
- The old folders' scan at the start and the listing of a group's sessions (`SessionFolder`) still
  list a folder whole before they keep their bound of entries; the measure and the deletion of a
  session « Sans dossier » no longer do.
- The desktop (wave L9-B) holds the same lock as `self launch` and `self gui`: which side yields when
  both run is L9-B's decision.
- The flood of the launcher's lines is bounded where the server reads them; two readers of the same
  kind are not: the output of a thread's pi (`gui/child.ts`), which another process of the user's
  reaches through `/proc/<pid>/fd/1`, is read as it comes, each record bounded by `MAX_RECORD` and
  none paused, and the launcher copies every line of the server's two outputs into its journal, a line
  cut at `maxLine`, with no bound on the journal's size.
- In `bypass`, a line that writes into `sepia/holds/` or over `gui-folders.json` without naming them
  passes (`find <agent>/sepia -name server -delete`, `tar -C <agent>/sepia -x`): what find's `-delete`
  and an archive's entries write is not read, the engine's older class; `acceptEdits` asks about them.
- A deletion is held to what its confirmation said of the private folder (kept, or gone with the
  session), not to its counts: what another program writes in the folder between the measure and the
  deletion goes with it, uncounted.
- A program of the user's that binds a socket under a name of `<agent directory>/sepia/holds/` keeps
  the interface, or the session of that name, from starting as long as it holds it, one an agent
  starts by a shell line included: the built-in deny on that folder judges what a line or a tool
  names, not what a program binds.

## The desktop application, wave L9-B (2026-11-26)

From the plan of `/home/jo/.claude/plans/sepia-l9b.md` (reviewed cross-family before any code,
`opencode-go/kimi-k3.1-pro`: 16 findings, 9 of them high, none refuted, each adopted or adjusted in the
plan) and Jo's decisions D1 to D6 written there, each lot written by an agent in a work tree of its
own, then applied one by one onto `selfcontained`, its battery run on the merged tree before its signed
commit: L9B-0 the carrier's pin and L9B-1 the instance code shared with the desktop, `self gui
--desktop`, `window` and `quit` on the reopen socket and `atWork` in the attention snapshot
(`85ea228`, its follow-up `9eec1d3`), L9B-2 the page's desktop mode (`9db2657`), L9B-5 the engine
(`37b202b`), the cost bounds of the unit tests (`1e010ab`), L9B-3 the desktop's core in pure Go
(`1a5f2d4`), L9B-4 the window, its build on the host and the WebKit smoke as a gate (`60b27d9`),
L9B-6 the package of both binaries, these docs and ADR 0002. The decision is
`docs/adr/0002-desktop-application.md`: Wails v2.14.0, the page in the window's main frame behind a
proxy to the one server, the desktop as the supervisor of L9-A's lock (who yields when another
interface holds it is Jo's D1, a question), the key through a `Code()` binding, built on the host.
What it taught:

- The kernel sends a child's `Pdeathsig` when the thread that forked it ends, not the process: the
  carrier's exec into node from another thread let a server and its pi outlive a `kill -9` of their
  host by 30 s. The carrier pins its main goroutine to the main thread (`runtime.LockOSThread` in
  `init`), and the desktop forks its servers from one goroutine locked to its thread for the life of
  the process.
- Moving code is not rewriting it, and its mutations move with it: 65 finds went stale (the plan
  counted about 43); 43 moved with the code, 29 of them the same text and 14 with the exported names,
  17 stayed with their call sites prefixed, 5 were written again, every `expect` unchanged. Of the
  185 Go mutations then run, four did not compile, one of them broken since before the move.
- A proxy that hands the page's request body to the outgoing client loses the answer it streams:
  net/http's transport reads the body past its length to see its end while the answer comes back,
  and net/http's server closes a handler's body at the answer's first write; the transport then
  closed the stream's connection, which the page took for a clean end. Found by stress (19 failures
  in 900 runs), held by a test that forces the order (20 of 20 red on the old code); the body is read
  whole first, 0 failures in 2400.
- A smoke that logs its facts and always ends with 0 proves nothing (the plan review's F7): every
  scenario asserts its facts, the run's status follows them, and each was seen red on a defect of
  its own planted in a copy before it counted.
- WebKitGTK is a second engine, and it found what no Chromium test could: a file dragged from a GTK
  program arrives as `text/uri-list` and `text/html`, never `Files`, and the page left for the file.
- What is written of Wails is read in Wails at the pinned tag. « Logs at every level » was wrong:
  production hands the logger Error and Fatal alone until a script sets the level with `LS<n>`. And
  `/wails/runtime`, said answered by Wails before the proxy, reaches the proxy: `UseRuntimeHandler`
  has no caller in v2.14.0; `/wails/runtime.js` and `/wails/ipc.js` are Wails' own, whatever the Host.
- A cost bound timed by the wall clock fails under the load of the machine: two bounds of
  `test/permission-engine.test.ts` failed at a load of 30 to 56 and passed alone. Every cost bound of
  a test's own thread measures that thread's processor time (`test/fixtures/thread-time.ts`), fixed
  at once across thirteen files.
- `dpkg-shlibdeps` runs outside a source package when it is given a scratch folder with a minimal
  source control and the program under `debian/<package>/`, beside a `DEBIAN` folder by which it
  tells the package (without the control it ends with 25; without the `DEBIAN` it warns). The package's
  `Depends` comes from the built program, and a test holds it to every library the machine's `ldd`
  names (127 on this machine, all in the installed closure of the 7 packages it names).
- A mutation that survives is a hole in its test: the package's description was read line by line,
  and words a mutant wrapped across two lines escaped it.

Then the review of the wave (`.scratch/rva-l9b/`): four reviewers, GLM 5.4 agents of z.ai, each confined
without network and running its probes under Xvfb, one surface each (the proxy, the supervisor, the
bindings with the window's page, the build and the package). No critical, 2 high, 2 medium and 18 low
findings, none refuted. Both highs were on the window's page, and both were found by running the real
window, which the WebKit smoke its authors wrote had not exercised. Four lots written apart, each applied
onto `selfcontained` and run there before its commit: the page (`2d3191d`), the supervisor (`e9f7d50`),
the proxy (`6984560`), the package (`09ef72d`). What it taught:

- WebKit answers each step of a drag with the event that step fires, `dragenter` where the pointer
  reaches another element and `dragover` where it stays, and follows the address where that event was
  not refused. The page listened to `dragover` alone, so a link dropped on the heading, the panel, the
  transcript or « Nouvelle session » loaded in the main frame, a request from the user's machine, and
  the frame guard brought the page back without its thread on screen. The page refuses `dragenter`
  too; on the window, not « below it » as the report proposed: run on the window with `dragenter`, the
  reviewer's probes held. And the script-free views had nothing to refuse with: the window has a
  navigation policy of its own (`decide-policy`, `desktop/navigation.go`) that lets `wails://wails/`
  alone pass, in every state, before any request leaves. Each guard was seen red without the other
  (smoke (14), (20)). A smoke file dropped on the panel had held only because the drag's last step
  there was a `dragover`.
- `event.code` is the key's place, `event.key` its character: Ctrl+Q taken by `KeyQ` was Ctrl and the
  « a » of a French keyboard, which quit sepia. A shortcut of Ctrl takes the place only where the key
  gives no character of ASCII. The report proposed « only where the key names no character », as for
  Alt: under a Russian layout that left Ctrl+Q unreachable, which it is not on `e689f0f` (smoke (21)
  red under that rule).
- WebKitGTK hides from `getData` the address of a file dragged from a GTK program (`""` at the drop),
  and gave nothing to a paste of an `image/png` put on the clipboard by `xclip` (one run of the
  probe): in the window an image of the file manager cannot join a message, and the composer says so.
- A probe's own step can be the cost it reports: the reviewer's « draft lost » was its `typed`,
  which presses Entrée and sends the draft.
- A guard that is right and that no test holds is open to the next edit: 17 mutants of the proxy's
  guards survived its tests (an empty code that minted a token after a trade, every route made one per
  page, five of its six headers, the bound of the trade's body). Each guard has its test and its
  mutation, and one proven dead went. The one client of the server follows no redirect, so the server's
  key goes to no other address.
- A path handed to a second desktop is read for what it is before anything is decided: one that is no
  folder had the second desktop ask D1 of the desktop that ran for a browser's interface, and « Oui »
  ended it. A pid is signalled only until its process is reaped; the theme and the window's place are
  kept under a data root reached through a link.
- One licence line is no copyright: `debian/copyright` stated MIT for 124 npm packages, Node, ripgrep,
  fd and Go's modules, under six other licences. It is generated from what the two programs carry,
  each file held to the payload the binary says it carries and each module to its sum. A check of the
  build that no test sees refuse is no check: `task desktop:check` is a bash script whose refusals are
  each held alone. The smoke runs without the graphics card's device nodes.

Then the round's fixes were attacked: a bounded round, one reviewer (GLM 5.4, xhigh), on the four lots
(`.scratch/rva-l9b/bounded/REPORT.md`). Nothing high; four lows on the product and one on the tests.
Three accuse a fix of round 1, each closed at its class (`d49076e`); the fourth is written below as a
limit. The guard round 1 widened, the one client of the server, was reached by no finding. What it
taught:

- A text is cut after it is spelled out, never before. The restart question cut each line of the
  journal at 240 characters, then spelled it out, and a line of control or format characters grew four
  to six times (60 to 90 rows where the docs said 15). `bridge.Shown` spells a line out, then cuts it
  between two of its own characters at 120 characters as the dialog shows them, measured at 1366 × 768
  with letters, control characters, U+202E, ideographs and emoji (smoke (18)).
- Sepia's own is a place, not a name: a Go module replaced by a folder outside the repository was
  passed over by the copyright as `sepia/carrier` is, and the package was built with a work it did not
  declare. A replacement is passed over only when its folder, read from the folder of the module that
  built the program, resolves inside the repository; any other is a module, and one with no sum stops
  the build.
- A rule of a shortcut is a rule over every layout: Ctrl+Q taken by the letter first is taken nowhere on
  a Greek or a Hebrew keyboard, whose key at the place of Q gives « ; » or « / ».
- A test suite that builds what it tests in its body proves nothing of a mutant that breaks the build:
  the suite falls before any of its tests runs, and the runner says the mutant did not run. A test of a
  function the build calls stands in a suite that builds nothing.
- Every reference of ADR 0002 into this repository was read again against the code (about 170): 16 had
  drifted with the wave's own changes. A line reference is a claim, and a change that moves code moves
  the claims about it.

And the tests the load of the machine failed, the carrier's Go suite once in two or three under a load
of 40 to 81 and three tests of the unit suite (`ffe34e3`, `33a0c59`). What it taught:

- The GUI's server of a test (`startGui`) runs in the test's own process: a synchronous loop of the test
  holds the server's loop, and its keep-alive timer, overdue, destroys a connection on which a request
  was just sent (`read ECONNRESET`). The test writes one item a turn of the loop.
- A pause orders nothing between two requests under a starved loop: the fake holds its answer until a
  file is there, and the test waits for what it reads.
- The shell that starts a suite exports `SHLVL`, a connection `SSH_CLIENT`: a test that adds variables to
  the process's environment without taking the others out compared bash with one more than it was given.
- A fake that writes its line after the address it is opened at leaves no line when it is ended at once,
  and a command line read from /proc before the last exec is the test binary's or bash's.

Verified on `580595d`, the wave and its review whole: `task check:standalone` green in 3 h 36 min under
`env -i`, at a load of 18 to 30 from outside the run, the payload and the binary built again first
(store `d9abe21c…`, 18 624 entries; 103 transforms asked by pi, 39 in the table): types, the carrier's
and the desktop's Go tests, 2536 unit tests, the 48 tests of the guarantee suite, the 14 families in
full, none broken (150 lines of `options`, 30 of `pairs` and 17 of git timed out; the 12 of `started`
that never end), 301 sessions through the binary, 292 passed and 9 skipped; the decoy's journal empty;
nothing written under `~/.local/share`. After it, `task egress` through that binary: no connection
attempt at either start. Outside `task check`, on `d49076e`, whose tree differs from this one by this
file alone: the WebKit smoke, its 21 scenarios and 233 facts, and `task test:deb` (32). Not run on this
tree: `task test:real`, `task egress -- --online`, the comparers.

Then the two tests that forked slowly (Jo's decision, 2026-12-01). A bound a test shortens to show that
one command outlives it is a bound of every request it applies to: `requestMs: 500` showed that a fork
waits past the limit of a command, and bounded the proof of the package and the state of the session as
well, which a starved loop answers late, so the thread was refused before its fork
(`test/gui-sessions.test.ts:864` and `:1274`: 5 runs of 10 red under a quota of 10 % of a processor). A
page's command has a bound of its own (`commandMs` of `ThreadChild` and of `startGui`, `requestMs` by
default), which those tests alone shorten: none of 20 red under the same quota; the bound held apart by
a test of `test/gui-child.test.ts` and two mutations, the four mutations of the forks killed. A quota of
the processor (`systemd-run --user --scope -p CPUQuota=10%`) starves a test as a loaded machine does,
without loading the machine. Run for it: types, the GUI child's and the sessions' tests, 8 mutations,
the stale check; not the gate.

Then the image in the window (Jo's decision, 2026-12-01, after a spike). WebKitGTK hands the page a
file of the file manager as a hidden address and an image of the clipboard as nothing. The spike
showed, under Xvfb (`.scratch/l9b-lots/spike-image/`), that the window's own GTK handlers on the
webview see the real gestures (`drag-data-received` with the real path, `drag-drop`, a Ctrl+V with
`send_event` 0 after which the host reads the clipboard's image), and that a script of the page makes
none: a `DD:` it sends Wails reaches Wails' bus with any path (`/etc/hostname` was seen there), and its
keys, `execCommand("paste")` (false) and `navigator.clipboard.read()` (NotAllowedError) reach nothing.
Wails' file drop stays off; `desktop/bring.go` keeps what a gesture brought in `desktop/internal/
brought`, the binding `Brought` gives it once, and the composer adds it as a file of the page. What it
taught:

- A message a page can forge is no witness of a gesture, whoever else sends it: Wails' native drop and
  a script's `DD:` reach one dispatcher. What the user did is read where the user's devices reach: a
  handler of the toolkit on the view — which a script still drives by a drag it starts in the page, as
  the review showed (below).
- `drag-data-received` fires while a drag passes over the view, before any drop (twice in the
  spike): the drop itself is `drag-drop`.
- Two guards of a reader that cover each other went before they shipped: the regular-file check and
  the size by `stat` added nothing to a read bounded by its count and opened without waiting; the
  mutation pass named them.

Each new fact of the smoke was seen red on a defect of its own: the composer's two asks removed
((20), (22) red), the native handlers of a drop and of a key not connected, Wails' `wails:file-drop`
fed to the store ((22): a forged drop then brought its file). A paste a script forges is logged, not a
fact: a key a script makes is no key of GTK's, which holds by the platform; the binding, which reads
only what a gesture kept, has its Go test. Run for it: the Go tests of `brought` and `window`, `go
vet`, gofmt; types; the window page's tests (20) and the page's (119); 24 mutations of the lot, and
four older ones moved with the code; smoke (1), (20), (22) on the built desktop with the page served
from the checkout; then the whole smoke and the unit suite on the binary built from this tree. Not
run: the gate.

Then the lot was attacked (`.scratch/rva-l9b/image/`): one reviewer, GLM 5.4 at max, confined, its probes
under Xvfb on the lot's binaries. No critical, 2 high, 1 medium and 3 low, none refuted; both highs
replayed here on the lot's desktop before any fix. What it taught:

- A gesture a script can make on the view is a gesture of the view: an element of the page made
  draggable, offering a `file:` address of the script's choosing, dropped on itself or the composer,
  had the host read that file (WebKit gives the page "" for its own drag, so the page cannot tell;
  `gtk_drag_get_source_widget` is the view). Such a drag is passed over (smoke (23), red on `34841d5`).
- A pointer kept without a reference is no identity: after a drop of text, a file that only passed
  over the window was read, its drag allocated where the text's had been (the review: 5 of 6 and 4 of
  8; here 3 of 3 on `34841d5`). Each context kept is held by a reference. `drag-leave` is no place to
  forget it: GTK emits it on the view during a hover, before the drop. A witness of an allocator asks
  nothing between the gestures it measures: a probe's requests took the memory a drag's context left,
  and with the references removed alone smoke (23) held 3 runs of 6; asking only after a drop of text
  and a hover, in both orders, 5 rounds of 6 leaked (the bounded round, here the same).
- A key held repeats its press: a Ctrl+V held read and encoded an 18 MB clipboard 25 times a second
  (57 s of processor, 1.76 GB); the key of a paste reads once until it is released or the view loses
  the focus.
- A read with no deadline waits as long as its writer: a pipe held open without data held the binding
  for good. A pipe or a terminal is read for 2 s at most (`ReadFor`; a regular file takes no deadline,
  and one on a mount whose daemon stalls holds the binding as long), and no file past `MostImages`
  images is opened.

Run for it: the Go tests of `brought` and `window` (two new), go vet, gofmt; 4 mutations (two of
them moved by the dead condition the early stop left); smoke (23) red on `34841d5`, (20), (22), (23) on
the fixed desktop, the view's guard removed alone red on (23); then the whole smoke, the unit suite and
`task test:deb` on binaries built from the tree. Not run: the gate.

The bounded round on those fixes (one reviewer, GLM 5.4 at xhigh, `.scratch/rva-l9b/image-bounded/`): no
high, four lows, closed by the tests and these docs: smoke (22) holds a Ctrl+V held 2 s to one image (red
with the repeat guard removed: 35 presses heard), smoke (23) asks nothing between its gestures (red with
the references removed: 5 rounds of 6), two sentences said more than the code, and the window's one
gesture is written above.

Verified on `5db17d0`, the desktop with the image in the window: `task check:standalone` green under
`env -i`, in 11 h 15 min that hold a suspend of the machine (the family `started` ran across it, 12 of its
lines never ended as in every gate), at a load of 10 to 48 from outside the run, the payload and the binary
built again first (store `9d61ec07…`, 18 624 entries; 103 transforms asked by pi, 39 in the table): types,
the carrier's and the desktop's Go tests, 2523 unit tests, the 48 tests of the guarantee suite, the 14
families in full, none broken (150 lines of `options`, 27 of `pairs`, 15 of `denied` and 18 of git timed
out; the 12 of `started` that never end), 301 sessions through the binary, 292 passed and 9 skipped; the
decoy's journal empty. A garbage collection of nix had taken devbox's base environment out of the store
(coreutils 9.12, findutils, grep, sed, gawk; nix's bash 5.3 stayed), while devbox's cache of `nix
print-dev-env` still named it: the gate ran with the host's programs on the PATH, its families included
(419 152 lines of `options` where the gate of `580595d` made 421 744), and the 16 tests that hold cp, mv
and ln against coreutils 9.12 were not made. That cache was set aside, devbox made the environment again,
and the unit suite ran again as the gate runs it: 2539 tests, those 16 among them. After the gate, `task
egress` through its binary: no connection attempt at either start. Outside `task check`, the WebKit smoke
and `task test:deb` as each lot of the image ran them, above. Not run on this tree: the families with
nix's programs, `task test:real`, `task egress -- --online`, the comparers.

Then the package of that tree, installed on this machine, said what an upgrade had done: dpkg
« downgraded » `sepia` from 0.992-8. Ubuntu's archive (noble, universe) holds a `sepia` of its own, an
Emacs mode for Perl, and apt took 0.992-8 for an upgrade of this application's 0.1.0: the shortcut and
both programs had been replaced by an Emacs mode. The package is named `sepia-code` since (Jo's
decision, 2026-12-02); it conflicts with and replaces `sepia (<< 0.2)`, this application's package
alone, and keeps its docs under its own name, where Ubuntu's `sepia` keeps its own under `sepia`: the
two install side by side (Ubuntu's ships `/usr/bin/sepl`, its Emacs and Perl files, and its docs). The
programs keep their names. What it taught:

- A package's name is a claim on a name of the archives: a name the archive already gives a package
  of a higher version is one an upgrade takes back. The name was never looked up there.
- Two builds gave one file by the clamp of dpkg-deb, not by the build: `stage()` dated every entry
  below the tree by the changelog and left the root at the time of the build, which dpkg-deb brings
  back to `SOURCE_DATE_EPOCH` only when it is later. A changelog entry dated a few hours ahead (12:00
  for a build at 09:30) gave two files of one tree; the root is dated too since, with a test that
  stages under an epoch a day ahead.

Run for it: `task deb` and `task test:deb` with both binaries built, the 27 mutations of
`scripts/deb.mjs` and `debian/control` (seven new, `deb-name` of `test/mutations-l9b-package.mjs`),
the stale check, types. Not run: the gate (the package's files alone).

Then `task test:real` on `197a51b` (OpenCode Go, `glm-5.3` and `kimi-k3`): the seven scenarios held,
two of them past the 60 s the scripted sessions are given: auto mode once (35 s on its second run),
and the browser agent through Playwright every time (94 to 105 s). A real model's sessions are given
180 s since (`settleMs` of the harness's `Session`, `SEPIA_E2E_TIMEOUT_MS` still overriding); the
scripted ones keep their 60 s.

Known and still open:
- The built-in denies on the interface's folders follow the session's environment only: a desktop
  started with another `XDG_RUNTIME_DIR` or `XDG_DATA_HOME` keeps its files where they do not look,
  and a line that writes there without naming the paths passes in bypass, as one that names them
  through a variable of the environment (`"$XDG_RUNTIME_DIR/sepia/…"`) or has an interpreter write
  them (`python3 -c 'open(…, "w")'`) does.
- A program that starts the shortcut the package installs (`gtk-launch sepia`, `gio launch
  /usr/share/applications/sepia.desktop`, `dex`, `exo-open`, `kioclient5 exec`) is not read: the line
  is an ordinary command, which the classifier judges in auto without being told it starts the
  desktop. Reading the `Exec` of the entry the program is handed (by its path or its id in the XDG
  data folders) is the engine's to decide.
- The copyright of the package states ripgrep and fd by hand (`RUST_PROGRAMS` of
  `scripts/copyright.mjs`), for the versions the payload carries, and does not name the crates they
  link; the holders of a work are the lines of its licence files that say « Copyright » (Node's
  LICENSE gives the holders of every library it bundles), its manifest's author, or « the authors
  of » it. Go's licence is read from `/usr/local/go`, the Go of `task desktop`, whichever Go built the
  carrier.
- On SIGTERM or SIGINT Wails writes « Ctrl+C detected. Shutting down... » on the desktop's error
  output (`internal/signal/signal.go:33` of Wails v2.14.0), a logout included. Wails offers no switch;
  `signal.Reset` of both signals in `OnStartup`, then the desktop's own `Notify` again, would silence
  it, leaving a moment in which the signal's default action ends the desktop without its
  `Shutdown` (the server then ends by its death signal); not done.
- Limit (g), as ADR 0002 enumerates it: a script that runs in the page reaches Wails' dispatcher —
  the logs (one of level `F` ends the desktop at once, as a kill would; trace, where Wails writes each
  binding's result, is never written), the events, the bindings and
  Wails' system calls (the clipboard, the window and screen reads, Wails' notifications, which create
  `~/.config/sepia-desktop` at 0755, and `notification-categories.json` at 0644 there or in
  `~/.config` itself before they are set up), the window's operations, `BO:` to xdg-open,
  `wails:file-drop` with any paths, quit, show and hide — and the five messages Wails' frontend takes
  before its dispatcher (`DomReady`, `drag`, `resize:<edge>`, `wails:showInspector`,
  `runtime:ready`); Wails serves `/wails/runtime.js` and `/wails/ipc.js` before the proxy whatever the
  Host. The barrier is the page's CSP, its closed DOM
  and the Markdown parsed into a closed tree; no built-in rule names Wails' folders under
  `~/.config`.
- The navigation policy is connected once GTK's main loop runs, from `OnStartup` (a look each 10 ms
  for 5 s); a window whose webview is not found by then says so once on the desktop's error output,
  and runs with the page's refusal and the frame guard alone. A subresource of the page is no
  navigation, and is the page's CSP's.
- An image joins a message in the window through the window's own handlers: a paste by WebKit's menu
  of the right click (no key-press) adds none; a Ctrl+V on a layout without a v is taken at the place
  of V (as the page takes its shortcuts), not seen on a real keyboard; a drop from a program that is no
  GTK one, and a paste from a Wayland client, were not run (Xvfb and `xclip` alone). A script of the
  page takes, once and within 10 s, what a real gesture brought before the composer does (limit (g)).
  The cost of the bounds, measured by the review: four 32 MB PNG dropped at once join in 10 s with a
  peak of 1.4 GB in the desktop and 1 GB in its web process; one Ctrl+V of an 18 MB image takes 3.9 s,
  read and encoded on GTK's loop. The window keeps one gesture: two Ctrl+V of a large image in quick
  succession join one, the second read replacing the first before the page asked for it. A release of
  V the view does not hear (a grab while the key is held) loses the next Ctrl+V, until the key is
  released again or the view loses the focus (read, not run).
- `StartupWMClass=sepia-desktop` is the instance of the window's class as GTK sets it from the
  program's name (`"sepia-desktop", "Sepia-desktop"`, read under Xvfb by smoke (1)), which GNOME tries
  first; not seen on a real GNOME, under X11 or Wayland.
- A wedged server, whose loop no longer answers SIGTERM, survives a `kill -9` of the desktop with
  its threads (the death signal the desktop sets is SIGTERM); `self quit` does not end it either, and
  the next desktop's D1 says so after 12 s. No watchdog.
- On a Greek or a Hebrew keyboard the key at the place of Q gives a sign of ASCII (« ; », « / ») and no
  key gives q: Ctrl+Q is not taken there, and the window closes by its button (Ctrl+N, Ctrl+K and Ctrl+O
  are, their keys giving letters of the script). Taking the place of a key for a sign would have Ctrl
  with Dvorak's « ' » quit: Jo kept the rule (2026-12-01).
- `sepia-desktop --version` is no option and opens the window; the engine asks about `--help` as about
  `--version` (`ANSWERS_NO_VERSION`), though `--help` answers before any window (`desktop/main.go:60-65`).
- `dbus.ConnectSessionBus()` takes no context in `desktop/main.go:89`: a session bus that accepts the
  connection and never answers holds the desktop before its window (read, not run).
- Two builds give one `.deb` on one machine only: another machine's WebKitGTK and its packages give
  another `sepia-desktop` and another `Depends`.
- Tests of the unit suite still fail under the load of the machine, each green alone and on a calm
  machine; the chase was stopped (the regime by perimeter, « Working on it »).
  `test/gui-attention.test.ts:292`, the attention page cut once the server holds 16 MB for it: 3 of 7
  runs of the whole suite at equal priority under a load of 40 to 80; the page that reads is in the
  server's process and cannot drain while the server writes a burst of several MB in one turn, so
  whether the queue crosses 16 MB is the load's to decide. `test/gui-sessions.test.ts:236`, 4 of 23
  runs at `nice 14`, its cause not looked for. `:741` under a quota of 1 % of a processor, where the
  server's own budgets by the wall clock (`LISTING_MS`, `headersTimeout`) expire.
- Not run: rendering on a real GPU, the labels of GTK's buttons and of WebKit's menu under `fr_FR`,
  `hasFocus` in a window behind others, notification servers other than the fake one (GNOME and KDE
  treat the default action apart), the theme « Système » following a change of the system while the
  desktop runs (GTK_THEME is set once, at its start).

## Pitfalls paid for

- `pi -p` reads stdin to EOF before starting. Spawned without a terminal it hangs: pass `< /dev/null` or `stdio: ["ignore", …]`.
- In `acceptEdits` and `auto`, `mkdir`/`touch`/`mv`/`cp` inside the workspace are allowed statically and never reach the classifier. A classifier test needs another command (`make()` in the e2e tests).
- Two mailbox messages sent in the same millisecond were read in random order. Ids now carry microseconds and a per-process sequence; `messageId` is tested in both orders.
- The dialog once offered "always allow `bash(node:*)`". `EXACT_RULE_ONLY` in the engine lists the commands that only ever get an exact-line rule.
- pi re-reads `models.json` only when `/model` opens. After writing it, `/provider` calls `modelRegistry.refresh({ allowNetwork: false })`, or the new endpoint is unusable until restart.
- A pi started from an agent's shell inherits `SEPIA_TEAM_DIR`. Only a subagent (one with `SEPIA_AGENT_NAME`) may use it; anything else would read the outer lead's mailbox.
- Each subagent with `mcp: true` starts its own MCP servers. Only the `browser` agent sets it.
- `--tools` is an allowlist that also drops extension tools. The runner re-adds the team tools to every subagent.
- A subagent in plan mode must not be told about `exit_plan_mode`: it has nobody to approve a plan. It gets a read-only prompt instead.
- `Shift+Tab` belongs to `app.thinking.cycle` until `keybindings.json` moves it (to `Alt+T`). Without that file pi skips the shortcut with a warning; `Alt+M` always works.
- `StringEnum` from pi-ai does not carry its literal types through `Static`. Declare the union by hand.
- Mutating a source file while a pi process loads it skews the result. Do not run `task mutate` alongside anything that starts pi.
- pi's own `AGENTS.md` under `.repos/pi` gets surfaced when reading that tree. It is that project's contributor guide, not instructions for this one.
- `task mutate` restores each file itself; if it is killed mid-run a source file stays mutated: `git status` shows the file, and every `find` of `test/mutations.mjs` must still occur exactly once.
- A full-size family of the guarantee tests runs real programs by the thousand: it must
  run without network (`unshare -rn`, as `observe.ts` does). Run without, `npm ls` asked the
  registry once per throwaway home.
- `pkill -f pattern` kills the shell that runs it when its own command line holds the pattern.
- In the e2e harness `abort()` returns once the run has ended, which an open dialog holds
  back: close the dialog first. The codemode sandbox has no `setTimeout`. The scripted model
  starts its steps again with each session of a conversation.
- A `node --test` run of an e2e file with a failing test may never exit: run it under `timeout`.
- The mutation runner selects by substring of the name: a name that starts another name
  selects both. It plants a replacement through a function: given as a string, a `$` followed
  by a backtick in it is a pattern of `String.replace`, and the mutant does not compile.
- A mutation outlives the change that made its expectation false: it then fails other tests
  and "survives" under its old name. A full pass after each round shows them.
- In an e2e script, `echo` repeats the latest user-side text, which for a subagent is its task. `echoResult` repeats the latest tool result.
- pi prepares every tool call of an assistant message before it runs the first one. A hook cannot wait for an earlier call of the same batch: it would never come.
- `PI_OFFLINE` set to any value, `0` included, means offline.
- pi loads each extension entry as a module of its own: a variable of a module under `shared/` is not shared between the permission and the subagent extension. What they share goes through `globalThis`, in `shared/state.ts`.
- A program that embeds pi runs every conversation in one process, and re-runs the extension factories on each reload. State is kept per conversation, attached to the `ctx.sessionManager` object (same across a reload, new for each session) and handed to the session that replaces it; nothing else pi gives an extension identifies a conversation.
- Such a program does not draw a tool call behind its dialog, and may replay a thread's launch flags at every start. A dialog carries what it asks to approve unless the screen is pi's own terminal (`isPiTerminal`), and the mode a session was left in tightens a launch flag too (`startingMode`).
- Inside such a program `process.execPath` is the program itself. `piInvocation` starts the `pi` on PATH there; it tells pi from a host by `PI_CODING_AGENT=true`, which every entry point of pi sets on its own process.
- In RPC mode pi asks pi.dev for model catalogs before it loads any package: `extensions/offline.ts` is too late for a pi that another program starts. Subagents inherit the variable from the session that starts them.
- The e2e harness sets `PI_OFFLINE=1` for every session; `test/e2e/egress.e2e.ts` removes it to see what would leave.
- pi's select dialog takes 7 rows besides its title and its choices, pi keeps 3 lines under it and one row above it: a dialog that takes that row too is drawn without its bottom border. `AROUND_A_DIALOG` in `shared/visible.ts` is that count.
- pi-tui's `Text` wraps at words and turns a tab into three spaces. A row count by width is wrong by up to a factor of two: `wrapTextWithAnsi`, which pi-tui exports, is the measure.
- `ctx.ui.notify` and a component a tool returns write their text to the terminal as it is.
- A test under tmux starts a server of its own (`-S` a socket in the sandbox, `-f /dev/null` so that no configuration of the user is read) and reads a screen once two captures agree.
- An extension does nothing when it is loaded but register: a `Proxy` for `pi` that keeps the tools and the commands is enough to call them in a unit test. A tool that draws Markdown needs `initTheme()` first.
- A file under /tmp may go while a run uses it: the user cleans /tmp. Missing files there are not a sign that something deleted them.
- The end of a background agent's turn starts a turn of its caller. In an e2e script the caller's next step is taken by whichever comes first, that turn or the test's next prompt: a test whose outcome depends on the order holds it by a file the test writes, not by time. One such test failed once in a hundred runs, and the failure looked like the guard it tests giving way.
- pi goes on when a handler of `session_start` throws, and blocks a call when a handler of `tool_call` throws. State set up at start must fail closed by itself.
- `statSync(path, { throwIfNoEntry: false })` still throws for a name that is too long, a link that loops or a folder that may not be entered.
- With the `u` flag a regular expression refuses an escape of a character that needs none (`\-`).
- An agent definition names tools as Claude Code does (`Todo`): a capitalised word is put in lower case whether or not it is a built-in tool.
- A probe that lists processes shows the command lines of everything else on the machine. Read the log of the job instead.
- A work tree under `.claude/worktrees/` with `node_modules` linked runs the whole suite, and lets a fix be written while reviewers still read `main`.
- The mutation runner checks every test file it relies on before it mutates anything, and stops if one fails. A hundred runs of one test, four at a time (`xargs -P 4`), is how a failure in a hundred is caught.
- pi hands a tool the prepared arguments and draws the ones the model wrote: an edit given a pair `oldText`/`newText` beside its list runs the pair too, and draws the list.
- pi runs as a shell command a configuration value that starts with `!`: a header, a variable or the client secret of an MCP server.
- pi names the tool of an MCP server with every character but letters, digits and `_` turned into `_`, cuts a name beyond 64 characters and ends it with a hash, and numbers a command two extensions register (`permissions:2`).
- `--tools` keeps every MCP tool unless one of its entries starts with `mcp__`; `--exclude-tools` applies to MCP tools too. Entries that start with `+` or `-` change the defaults and are no list of what is allowed.
- Under `devbox run` the programs are nix's (bash 5.3, coreutils 9.12, findutils, grep) and `/bin/bash` is the host's 5.2; a user's pi finds the host's. `rg` and `fd` are devbox's there, pinned in `devbox.json`; pi's own grep and find take the ones of `<agent directory>/bin` first when that folder holds them.
- devbox keeps the environment `nix print-dev-env` gave in `.devbox/.nix-print-dev-env-cache` and makes it again only when its hashes change. A garbage collection of nix that takes the base environment out of the store leaves its folders on the PATH, missing, and every program falls to the host's in silence: a gate then counts fewer tests (the ones made per installed program). `devbox install` restores nothing; with the cache set aside, the next `devbox run` fetches it again. `type -a cp` under `devbox run` names coreutils of `/nix/store` first when it is there. `scripts/scratch.mjs` stops such a run before it starts anything: a PATH that names a folder of `/nix/store` that is gone ends it with status 69, the entries gone and that cure said.
- `git remote show` asks the other machine; `git remote show -n` does not. A file named `.git` is read by git as `gitdir: ` followed by the path as it stands, line ends at the end of the file taken off.
- A test that writes next to the folder it made writes in the temporary directory itself, where the next run finds it: a mutant wrote through a link into `/tmp/outside` and every later run of that test was red. A test file whose code makes folders in the temporary directory points `TMPDIR` at a folder of its own first.
- A process stuck in a read runs no signal handler: a test that waits for a child that may never end ends it with SIGKILL.
- A test added red to the unit suite while mutations run stops the runner at its next mutation ("Not green before mutating"): the lines after it prove nothing until they are run again.
- bash 5.2 (the host's) and 5.3 (nix's) read `{1..{b,c}}` differently: a comparison with "the real bash" is with both.
- bash expands a tilde in an entry of CDPATH when `cd` reads it, quoted or not, and in the value of an operand written `name=value`.
- ripgrep quotes a line of an ignore file only when it is no pattern it can read (a range that runs backwards, a group left open); it prints nothing of one that is.
- pi's grep prints the base name of a file whose path from the folder searched starts with two dots: a folder named `..x` is enough.
- pi marks the name of an MCP tool with a hash when it passes 64 characters and when two tools come out the same: `createMcpToolName(server, tool, isTaken)`.
- `pi.getAllTools()` holds what the command line and the configuration left of the tools, with the exposure of each; the tools of a server are there only once it is connected, which `reachesTools` makes pi wait for.
- `fs.realpathSync` takes `..` off the text before it follows a link; `realpathSync.native` asks the kernel. `path.join` and `path.resolve` take it off the text too.
- A mutation that makes a test file fall over (a list of five million words) is not killed by the test it names: the limit of a mutation stays within what the test can run.
- A script that replaces text in a source file is all or nothing per file, and its `old` text carries the exact indentation: read the lines before writing it.
- `grep -r` in `node_modules` without `--include` reads the source maps: one line of one is a megabyte.
- A work tree of its own for the mutations of a lot lets the next lot be written meanwhile; the gate and the mutations do not run at once on one machine without lines of the guarantee families timing out.

- `git tag -a v --no-edit` without a message opens the editor; `git commit -p` and `--interactive` read the line's input for their session and open the editor on a hunk; git takes any unambiguous start of a long option (`--ed`).
- git reads 255 bytes of HEAD and asks whether `objects` and `refs` may be entered (`access(X_OK)`): a file that may be run passes.
- `readdirSync` gives U+FFFD for a name that is not valid UTF-8, a name that then does not exist: `{ encoding: "buffer", withFileTypes: true }` gives the bytes and the kind without a call per entry.
- `git clone --shared` and `--reference` leave `objects/info/alternates`; git passes over an empty line and a line that starts with `#` there.
- A `.` of a regular expression without the `s` flag stands for no end of line: LF, CR, U+2028, U+2029.
- `os.homedir()` follows `$HOME` at each call. In the guarantee harness the process's home is not the sandbox's.
- Text handed to a file through a here-document may carry a character that cannot be seen: `grep -nP "[\x{2028}\x{2029}\x{00a0}]"` over what was written.
- A probe of a reviewer runs as `confined.sh <surface> env SEPIA_CONFINED=1 HOME=/nonexistent TMPDIR=/tmp node probe.ts`.
- A full mutation pass is hours by the dozen when each mutation runs the whole files it names (`--whole`), an hour and a quarter when it runs the one test it expects. It is run by kind, from lists of names (`.scratch/mutation-pass/names.mjs`), the mutations of `scripts/scratch.mjs` apart, in the confinement; a lot is run by `node scripts/mutate.mjs --names FILE`.
- OpenCode's gateway refuses a request without the header pi makes from `sessionId` (400 `MissingSessionID`): a model call made outside pi's own loop passes `sessionId`, and `disableContinuation` when it is no turn of the conversation.
- A model that reasons spends output tokens before its answer: a small `maxTokens` cuts the reply before it (`stopReason: "length"`).
- pi lists the models of a provider only once it has credentials for it; `opencode-go` takes them from `OPENCODE_API_KEY`.
- opencode 2 keeps its credentials in `~/.local/share/opencode/opencode.db` (table `credential`), not in a JSON file. On this machine `.scratch/rva8/real/with-opencode-key.sh <command>` hands the OpenCode one to a command by its environment, without printing it.
- example.com has no heading any more: its title is in `<title>` alone.
- pi reads an entry of `pi.extensions` with node's `globSync` when it holds `*` or `?`, and as a file or a folder otherwise.

- `devbox run -- program 'argument'` hands the arguments to a shell once more: a `$(…)` in one is run, a line break is lost. A probe reads its lines from a file.
- One argument of a program holds 128 KiB at most: a longer script goes to bash on its input.
- For bash a `[` that no `]` closes before the next slash is the character itself (`[`, `[[`, `[a/b]`); `[]` and `[!]` are patterns that match nothing; braces bring a `[` and a `]` together, past a slash of another alternative (`[{x/,p}]i`).
- The generator of the tests (`seed % n`) draws few distinct words from a small alphabet: there, every word up to a length is listed instead.
- The notification of a background gate gives the exit of the `echo` that ends it: the last line of the log is the gate's.
- A run of the tests leaves its folders under the temporary directory, and a mutation pass is one such run per mutation: 33 000 folders an hour filled `/tmp`. A run goes through `task` or `node scripts/scratch.mjs`, never `node --test` by itself.
- `${NAME}` without quotes reached the analysis as an opening brace, and the line as one whose list of words cannot be read: a `$` in front of a brace opens a parameter.
- bash makes two words of `'$'{a,b}`: the dollar is in quotes, the braces are a list.
- A mutation whose line a later lot rewrote is found by `stale.mjs`, not by the tests: one commit of round 9 left 17 behind.
- A work tree git added keeps its git directory in the repository it came from, with a file `gitdir` that names the `.git` of the work tree.
- A JSON syntax error of V8 quotes ten characters on each side of where it stops: a key may be among them.
- fetch follows a redirect and sends every header but `Authorization` on to another host.
- pi keeps the part of an output it cut in `details.truncation.content`, and passes a result on unchanged when a handler of `tool_result` throws.
- pi's grep prints a backslash of a name as a slash.
- A generator that takes the remainder of a multiplied state repeats after a few draws.
- An agent that fixes a lot in a work tree of its own leaves it uncommitted: its diff is applied with `git apply --3way` but for the list of mutations, which is merged by name, and the lot is run again here before its commit.
- `date` before writing a time in the handover: an estimate drifted by three hours.
- A path through `/proc/self/cwd` is resolved by whoever opens it: git from the top of the work tree, or from a submodule where it starts a child; a program of a shell line from the directory the line runs it in.
- `/dev/fd` and `/dev/stdin` are links into `/proc/self/fd`: a path that goes on below one (`/dev/fd/3/x` behind `3<folder`) is a file below whatever the line opened the descriptor on.
- git reads no `[remote "/abs"]` section; a remote without `url` is none; git still takes a remote from `.git/remotes/<name>` and `.git/branches/<name>`.
- git-lfs writes `lfs.repositoryformatversion` at first use, `lfs.<url>.access` after a 401, `lfs.<url>.locksverify` after a push; cleaning a file does not open the object.
- A folder's listing gives the kind of each entry for about 1.5 µs; opening it costs about 8 µs.
- A rewrite may blind the scenario of a mutation next to it: rerun the mutations of the lines around a change.
- `statSync(path, { throwIfNoEntry: false })` gives nothing for a path through a file as for a missing one; it throws for a folder that may not be entered, a link that loops, a name too long.
- pi takes a local package without resources for an extension path and imports the folder as a module: its `main` runs.
- A block comment cannot hold `**/`; an invisible character typed to get around it is found by `grep -rnP "[\x{200B}-\x{200F}\x{2060}-\x{2064}\x{FEFF}\x{00AD}\x{2028}\x{2029}\x{00A0}]"`, which the grep of this list for a here-document does not cover.
- A rule written `/**/name` starts at the root of the file system; one written `**/name` is read from the root a path is in.
- A mutation on an import (`lstatSync as statSync`) plants "links are not followed" without touching the function.
- `maxRSS` of a child starts at its parent's high-water mark on Linux.
- ripgrep reads files in no order: a search with a limit returns whichever matches it read first, and a test on it fails at random until each search names its files.
- fetch quotes the header value and the address it refuses; `URL.parse` gives null where `new URL` throws.
- `list[list.length - 1]` on an empty array asks V8 for the property `-1`: in the loop of the tokenizer that was 60 % of its time.
- bash reads a reserved word behind `!`, `time [-p] [--]`, `coproc [NAME]`, `function NAME`, `{`, `}`, `do`, `done`, `then`, `else`, `elif`, `if`, `fi`, `esac`, `while`, `until`, and nowhere behind a quoted word, an assignment or a redirection.
- bash finds the end of `$((` by counting parentheses in the text, quotes honoured, a pattern of a case and the body of a here-document not; then reads what it holds as commands. Two here-documents with a quote in each body hide the command between them from a reader of the text.
- Inside `$(…)` a here-document also ends at a line that starts with its delimiter and holds the `)`; between backquotes at the backquote, whatever the delimiter.
- A generated script that defines a function in a pipe and calls it recurses in forked shells until the machine stops: `FUNCNEST=8` in the driver, a name of its own for each function, and a namespace with process ids of its own.
- `array.push(...list)` throws beyond some hundred thousand items.
- A mutation that removes the `if` of an `if … else if` leaves a syntax error: the file fails, no test does, and the runner says the mutant did not run, naming the test file that failed outside any test.
- The mutation runner rewrites the files of its work tree as it goes: a copy taken from that tree while it runs may hold a planted mutation. One did; `.scratch/rva10/verify/planted.mjs` (every `find` once, no `replace` that holds its `find` standing in the file) says whether a tree is clean.
- The runner ends a test run after 20 minutes and calls the run "not green", and no test failed: the file of the guarantee samples takes 15 minutes alone and 32 on a busy machine. Of a file under `test/guarantee/` a mutation runs the one test it expects (`--test-name-pattern`), and the runner stops when no test of that name ran.
- An agent's report "written to a file" may not be there: the harness refuses a subagent a report file. Its hand-back is the only copy; keep it on disk at once.
- node's `process.threadCpuUsage()` gives the processor time of the thread: a bound on time measured by the wall clock fails under the load of the machine.
- With `O_NOFOLLOW`, a symbolic link in the place of a folder is opened as the link it is (`O_PATH`) or refused: with `O_DIRECTORY` the answer is ENOTDIR, never ELOOP. `O_PATH` alone follows the link.
- `statSync` asks the disk with a text: a name that is no valid UTF-8 reaches the engine as U+FFFD and names nothing there.
- node's `rmSync(path, { recursive: true })` reaches the path it is handed by its name, and looks each folder up again from its parent: another folder put under a name during the walk is emptied. A link put there is not followed (node 24 opens with `O_NOFOLLOW`).
- `spawnSync` ends its child with `killSignal` when its output passes `maxBuffer`, 1 MiB by default: the mutation runner ended the script that cleans, not the run.
- An argument that ends in `sh` is not a shell: `publish`, `push`, `stash`, `finish`. A program so named is still read as one (`./publish '…'`).
- A command in a process group of its own gets from a terminal only what the script that started it hands on: SIGQUIT too.
- A workflow's agents stop when the account's credits run out: the results of the ones that ended are in its journal, a resume replays them from there, and a finding no skeptic replayed is not refuted.
- A shell handed a shell script by its name alone (`sh pi`, where sh is a bash that looks the name up on the PATH) gives it `pi` for `$0`: a script that finds its folder from `$0` takes the parent of the working directory. A bash named sh also obeys functions and `SHELLOPTS` of the environment. `bin/pi` is a node script for that: node knows the path of the file it runs. It knows it off the text it was given: started as `folder/link/../bin/pi`, node takes `..` off the text and runs the file that names, not the one the kernel reached.
- node 24 runs nothing of a file without an extension that holds a syntax of ES modules alone (`import.meta`, a static `import`) in a package that says CommonJS, and ends with 0, without a word; the same file named `.js` is a syntax error. `bin/pi` uses what both kinds have: a call of `import()` inside a function.
- Under `#!/usr/bin/env node` a relative path that begins with a dash is an option for node (`-x/bin/pi`: "bad option", status 9). The kernel hands the path as it was typed, and one line of `#!` takes one argument.
- pi reads the script of its process (`process.argv[1]`) in two places, both of `pi update`: the folder it looks a package.json up from, and the "Location of pi executable" it prints. With `bin/pi` that script is the launcher. Read in pi's code, not run: when pi.dev names a newer version, `pi update` of the repository's pi ends with "cannot self-update this installation", unless a command of the user's is configured for it (`PI_SELF_UPDATE_COMMAND`, `selfUpdateCommand`).
- pi decides where it looks for its own ripgrep and fd when its tools module loads (`<agent directory>/bin`): `PI_CODING_AGENT_DIR` set afterwards does not move it. A test names its agent directory before the first import that reaches pi.
- `task` ends with status 201 whatever its command ended with: the status of `scripts/scratch.mjs` (3 for a pi started by its name alone, 69 for a PATH that names folders of the nix store that are gone, 124 for a run that took too long) is in the line `task: Failed to run task "…": exit status N`.
- The mutation runner starts each run through `scripts/scratch.mjs`: a mutant that starts `pi` by its name alone meets the decoy, which fails, and the run ends with 3. The mutation is killed by the test that failed for it; when no test did, the runner says the mutant did not run.
- A test that copies the Taskfile into a folder of its own and runs a task there runs what the Taskfile holds: a mutant of a task that starts a bare `pi` started the decoy from that test.
- `script -qfec` ends with the status of the command it ran. A program that cannot be found is no `exit` of a child: node reports it by an `error` event, and a child without a handler for it ends the script with a stack.
- GNU grep installs `egrep` and `fgrep` as sh scripts that `exec grep`; nix writes the full path of grep into them, Debian does not. Debian's `which` is an sh script that starts nothing.
- pi runs a shell line as `<shellCommandPrefix>\n<line>`: what the prefix sets, the line has.
- node gives `process.argv[1]` with a link of the path kept, and `import.meta.url` of a module it loaded with the link followed.
- bash expands a tilde at the start of an entry of PATH outside its POSIX mode (`~/bin`, `~+`); execvp, and bash under `POSIXLY_CORRECT`, read a folder named `~` in the working directory.
- node's `spawn` with a `cwd` reads a relative entry of PATH from that directory: pi's grep starts rg in the folder it searches.
- The bash devbox gives (5.3, nix) is built without completion: no `compgen`, `complete` or `bind` (`type -t` says nothing of them), so a list of builtins that holds those three is held against `/bin/bash` 5.2 alone. `enable -a` lists its builtins.
- A memo kept under the environment of a decision is per decision only if every entry point copies that environment: `decide()` did, `changeOf()` and `isReadOnlyCommand()` did not.
- pi's write tool reads `~/x` as the home directory: a test that means a folder named `~` writes `./~/x`.
- pi starts programs by name outside any tool call: git for its footer, fd and `rg --version` at an interactive start, tmux, the clipboard, gh, the editor.
- `asRun` gives nothing for a pattern at the start of a word, whatever it matches: a line such as `du -sh *` is no line of commands that only read, and everything it names is a candidate for what it may change.
- A lot written against a tree another lot changes does not compile on the merged tree: `tsc` first, then the tests that read the sources.
- pi's grep starts rg with `--no-config`: `RIPGREP_CONFIG_PATH` applies to an rg of a shell line only.
- ripgrep starts gzip, bzip2, xz, lz4, brotli, zstd and uncompress for a compressed file it is told to search, and `xz` for `*.lzma`: never a program named `lzma`.
- git picks the program that checks a signature by the first line of the signature a commit claims (PGP: gpg, SIGNED MESSAGE: gpgsm, SSH SIGNATURE: ssh-keygen, the last with `gpg.ssh.allowedSignersFile` set). `git help --config` lists neither `filter.<driver>.process` nor `required`.
- `command -p name` runs the name bash finds in its standard PATH, whatever the PATH holds, and `command -pv name` prints it (`/bin/cat` here); `command -v name` and `command -V name` start nothing.
- bash reads `~-` in an entry of PATH as OLDPWD, `~N` as an entry of its stack, `~name` as that user's home, and an unknown `~name` as a folder of that name.
- One lookup of a name through 58 entries is 30 µs; the kernel's path of each of them is 120 µs, and `programFolders` 417 µs: a session looks for the entries that may lead into its workspace once, not at each decision, and a decision looks again at the ones the kernel reached nowhere (14 to 18 µs for 12 to 22 of them).
- `os.homedir()` at the time of a call is the home of the test that calls, not of the session that was loaded: a test that puts HOME back before it calls reads the real one. The engine takes the home of a program from the environment it is handed (`homeOfPrograms`).
- On this machine the filter of Git LFS stands in `/etc/gitconfig`: a test that gives the engine an environment sets `GIT_CONFIG_NOSYSTEM`, or the engine reads that file.
- The reserved words bash reads in front of a command are words of the segment they start; what may change the files is the command behind them (`commandBehindReservedWords`): `while cat x; do ls; done` changes nothing. A command with a pattern at the start of a word counts as one that may change the files unless nothing else of the line can write and no other call is decided with it.
- A parenthesis behind a word of a command is read as a function definition whatever it is, an extended pattern included (`ls !(a|b)`): such a line counts as one that defines a function and has no read-only command of the tables.
- bash works a number out of `$(( … ))` when the second closing parenthesis follows the first, and expands no pattern there; anything else it runs as commands (held against bash 5.2 and 5.3 on 3760 generated lines).
- `cp -l` and `ln` without `-s` make a second name for the same file: what is written through it changes the first, and no path shows it.
- `test/pi-under-test.test.ts` counts, file by file, the quoted texts that are `pi` or end in `/pi`: a test that needs the launcher's path takes it from a constant already counted or from the corpus.
- The mutation runner stops before mutating anything when one selected mutation expects a test no file holds: renaming a test means renaming the `expect` of its mutations.
- strace writes at most as many messages of a `sendmmsg` as `-s` says: with `-s 0` the addresses are not in the trace. A trace of `connect`, `sendto` and `sendmsg` alone misses `sendmmsg`.
- strace started with `-o FILE PROG` blocks SIGTERM, and ends when the last process it follows ends; `--kill-on-exit` kills them when strace is killed, and so does `--seccomp-bpf` by itself, which hides whether the first is there.
- A process killed inside a call, with strace alive, has that call written `= ?`, then `+++ killed by SIG +++`; strace killed with its processes leaves a trace that ends inside the call, and the calls other processes had begun stay `<unfinished ...>` for good. A start made by a thread is written under one pid and resumed under another (`<pid changed to L ...>`, `+++ superseded by execve in pid T +++`).
- strace prints the calls of a vfork child before the vfork returns. A probe that traces `execvp` prints every folder of the machine's PATH: it prints the lines of its sandbox only.
- A child's `exit` comes before its last output: what it wrote is whole at `close`.
- node's TAP reporter writes a failing test marked todo `not ok … # TODO` in a run that ends with 0, a skipped one `ok … # SKIP`, a test file that did not load as a failing test named by its path, and has a third directive, `# EXPECTED FAILURE`.
- A pipe opened `O_RDONLY | O_NONBLOCK` opens at once, where a plain open waits for a writer.
- A test that sends to an address of the Internet does it inside `unshare -rn`: without it the packet leaves for the gateway, whatever the address.
- git writes its index on a read when an entry is racily clean: a layout that needs it written, or not, backdates the tracked files, lets git write its index, and only then changes or touches a file.
- `. name` in sh looks the name up on the PATH: git's script `git-submodule` sources `gettext.sh` that way. dash and bash in POSIX mode read the first regular file of that name, whether or not it may be run; dash fails on one it may not read, bash passes over it.
- git goes to the top of the work tree before it starts a filter, a diff, a monitor or a hook, and starts another git in a repository checked out inside: a relative path of its configuration and a relative entry of the PATH are read from there, never from the directory the line was run in. It puts the folder of its own programs in front of the PATH of what it starts.
- The name of the folder git puts an object in depends on the second of the commit: a layout that makes `objects/ab` by hand fails with EEXIST the seconds git made it first.
- A parameter with a default takes it for an explicit `undefined`: a caller cannot hand `undefined` to mean "none".
- pi starts a line as `/bin/bash -c <line>` with its own environment and no input. bash reads the file `BASH_ENV` names before a line handed with `-c`, not in its POSIX mode; it expands the value first (`$HOME/x`); it reads no file `ENV` names with `-c`.
- node hands a child sockets for its pipes: a bash started with a pipe for its input and no `SHLVL` may take itself for a shell run by rshd and read `/etc/bash.bashrc` and `~/.bashrc`. A probe starts bash with no input, as pi does, and with a home of its own.
- A copy of a repository makes every entry of its index look touched: `git status` there writes the index and starts `post-index-change`.
- With `diff.<driver>.cachetextconv` on, `git show`, `git log -p` and `git diff` write `refs/notes/textconv/<driver>`, which starts `reference-transaction` on a line that only reads; the write is a commit, which needs an identity.
- git checks the value of `gpg.format` only when it signs.
- `tail -2 a b` is refused by GNU tail (`option used in invalid context`): `tail -n 2`. `tail -f` and `tail --follow`, alone and with a file, and `tail -F` with a file never end; `tail -F` alone ends.
- bash sorts the names a pattern stands for with the collation of its locale, and `readdirSync` gives byte order (`./Bz ./bin ./c ./~a ./ài` under C.UTF-8, `./~a ./ài ./bin ./Bz ./c` under fr_FR.UTF-8); `GLOBSORT` of bash 5.3 moves the order again.
- A GNU program reads an option behind its operands unless `POSIXLY_CORRECT` is in its environment (`cp a -t d`): seen with cp, mv and ln 9.12 and 9.4.
- bash's `exec echo` starts the program `echo`; `command echo` and `builtin echo` run the builtin; after `enable -n echo`, `echo` is the program.
- bash takes `{name[subscript]}` right in front of `<` or `>` for the variable of the redirection by the word as written: braces, name and brackets without a quote, the subscript whatever it holds as long as it is not empty. `{'a'[0]}>f`, `{a[]}>f` and `{a[0]}''>f` are arguments, as is the word with a blank before the operator; `{a['']}>f` and `{a[$'0']}>f` are not. It works a number out of the subscript when it performs the redirection: single quotes hide no substitution there, a backslash in front of the dollar does, and under an associative array the quoted subscript is text. A bash older than 5.3 expands the target behind `>&` a second time.
- `timeout` ends the program it started and returns: what that program started runs on, with `--foreground`, and without it when the grandchild left the process group (`setsid`) or ignores the signal (`nohup` under `-s HUP`). `setsid` forks whenever it leads a process group, `-f` or not, and waits only with `-w`.
- A marker a `timeout` ended wrote no end: a log of starts and ends must tell still running from ended without the marker saying so.
- `sed` is no program of the read-only tables: under `find -exec`, `xargs` or `watch` it is a command that may change the files, run again.
- In git's reader of a configuration a comment runs to the end of its line whatever ends it; a backslash in front of a line end continues a value in the middle of a word and inside quotes; two backslashes at the end of a value continue nothing; a byte order mark is passed over at the start of a file only; git 2.43 makes a space of every blank inside a value. In `GIT_CONFIG_PARAMETERS`, `'key'=x` is refused and `'key'=` is a key alone; `GIT_CONFIG_COUNT` is read by strtoul.
- For ripgrep a byte order mark is no blank, and rg 15 starts `--hostname-bin` when a format of links needs the name of the machine.
- `readFileSync(file, "utf8")` puts U+FFFD in the place of a byte that is no text: the file such a value names cannot be spelled by the text read.
- `module.syncBuiltinESMExports()` makes a function put on `fs` the one every module that imported it by name calls: a fixture counts the looks at the disk that way, in a process of its own.
- `spawnSync(…, { input })` reports EPIPE when the child ends without reading: a test hands such a child a file for its input.
- A look asked for each `cd` of a line must not walk the line again: 400 `mkdir -p m && cd m` took 90 s.
- In a JavaScript or TypeScript string `"\;"` is `;`, and a Python raw string keeps the backslash such a string then drops: a probe or a test that hands the engine a find with `-exec … \;` writes the backslash twice, or reads its lines from a file, or judges another line. Three probes of the closing review lost it, and the first tests and two probes of the lot `doubt` after them.
- A here-document whose delimiter is also a line of its content ends there, and the shell runs the rest as commands: a skeptic's lines ran outside the confinement, in the frozen tree, that way.
- A reason a session never gives is no reason to quote: every session holds a deny rule on a command (`bash(pi auth:*)`), under which a line that may run any program is asked about with that rule's reason (`ca[t] f`, a line that sets `EXECIGNORE`). A probe judges with the rules a new installation has and that one.
- With `set -x`, bash expands a `PS4` set in front of a program (`PS4='+$(cmd) ' prog`) to trace that command: the value of a prefix assignment is a text bash may evaluate.
- `$[ … ]` is one arithmetic expansion over every word up to its bracket, and quotes around its whole text hide nothing: `echo $[ 'a[$(cmd)]' ]` and `echo $(( 'a[$(cmd)]' ))` run cmd; `echo $[ a['$(cmd)'] ]` does not.
- bash's `printf` evaluates none of its words (`printf '%d' 'a[$(cmd)]'` runs nothing): a mark that is a word of the text is no proof that it ran.
- `{_}>&-` and `{_}<&-`: bash 5.2 runs the command, 5.3 refuses the redirection (`ambiguous redirect`). They are the only words of `test/fixtures/redirection-variables.ts` the two differ on: 10 of 8232 generated lines.
- A regular expression given `undefined` tests the text `undefined`: `PLAIN_NAME.test(words[0])` on an empty list said yes.
- `head`, `cat` and `tail` take any word in the read-only table (`head --frobnicate f` is a read-only command): a witness line that needs a grammar to refuse an option uses `wc`.
- Within one command bash expands its words, then the assignments in front of it, then its redirections in the order written; for a group or an `if`, its redirections before its body. `x[$(a)]=$(b)` runs b first; `${x[$(a)]:=v}` runs a twice where the element is not set; a redirection already performed applies to the expansion of the next one (`: 2>/dev/null 2>$(cmd >&2)` shows nothing).
- `unset 'a[$(cmd)]'` runs nothing, in bash 5.3 as in 5.2.
- A child node starts with pipes cannot open `/dev/stderr` (`No such device or address`): its error output is a socket. A line of a probe writes there with `>&2`.
- `ln TARGET FOLDER` and `ln -t FOLDER TARGET` make `FOLDER/<last part of TARGET>`; without `-f` the link is not made where that name stands (status 1). A link to a folder at the last operand is entered unless `-n` is given, and `-n` makes `-f` replace it (without `-f` it fails); `-T` onto a folder fails, `-f` included (`cannot overwrite directory`); `-n` with `-t` and a link to a folder fails (`Not a directory`); `--suffix` alone keeps a backup, as `-b` does; with several targets the last operand must be a folder. So for coreutils 9.12 and the host's 9.4.
- A block comment cannot hold `dir*/x` either: `*/` ends it wherever it stands. A probe whose header comment holds `**/node_modules/**` fails with `ReferenceError: node_modules is not defined`.
- A mutation whose `find` is the body of a catch (`} catch { return true; }`) stops being unique as soon as another function is written the same way: planted.mjs says so (`FIND NOT ONCE 2`).
- `pathRuleMatches` hands a rule that starts with `**` the path from the slash behind its root on (`/s2/a.txt`): `**/` reads nothing, and a `*` reads the empty name in front of the first slash.
- The comparers of the cost (`attack3/fix/stage3/cost`, `attack3/final/cost` and the lots' copies) hand the engine no `namedPaths`: what a guard on the code a configuration names costs is not seen there.
- A foreground command of ten minutes is moved to the background and goes on: the stage 3 comparer takes eleven.
- jiti reads `JITI_FS_CACHE` as JSON made a boolean: no path can be given. With the cache on it writes to `<folder of the module that made the jiti>/node_modules/.cache/jiti` when that `node_modules` is there, else to `$TMPDIR/jiti`, and turns the cache off when it cannot write there. An entry is used when it ends with `/* v9-<md5 of the source, 16 digits> */`: nothing else of it is checked.
- jiti's transform writes the path of the source into its output where the source reads `import.meta.url`; made without a file name, it reads `__filename` at run time instead.
- pi's npm bin is its esbuild bundle: its loader hands extensions the bundle's own modules (`virtualModules`), and takes `require("jiti").createJiti` the first time it loads one. A `.js` entry of ES modules that jiti imports goes to node's own `import()`, out of those virtual modules: pi's unbundled `dist` is then loaded a second time.
- pi ends a start with status 1 when one of its extensions did not load.

- node's `module.registerHooks` holds the thread it is called in: a worker gets none unless it is
  started with them (`--import`). `Module.globalPaths` is a copy for show: emptying it changes
  nothing node looks in. jiti 2.7 resolves with its own copy of mlly's resolver, over the file
  system, which node's hooks never see.
- pi keeps the factories of its extensions across an RPC `new_session`; `ctx.reload()` imports
  them again, and drops one that fails to load and goes on.
- `unshare -rn` leaves the loopback down and maps the caller to root: tests that use servers of
  their own run under `ip link set lo up`, then `unshare --map-user=<uid> --map-group=<gid>`.
- `go build` asks git about the repository it finds above the folder (version stamp): a `.git`
  left in /tmp breaks a probe built there, and `-buildvcs=false` is the cure; go wants `-C`
  before every other flag.
- `spawnSync` returns at its timeout with `ETIMEDOUT` and status 0 when a grandchild holds the
  output of a child that ended well: the error is read before the status.
- OpenAI's cybersecurity filter ends a Codex review whose probes delete, escape or bypass
  ("flagged for possible cybersecurity risk"): rephrasing a prompt to get past it is getting past
  a control, and is not done.

- Chrome writes the address it opens, its fragment included, to `History`, `Sessions` and
  `ukm_db`: a secret in a fragment is on disk. An address opened in the tab that holds the page
  changes only its fragment: the page hears it on `hashchange`, never by a new load.
- node enforces `headersTimeout` and `requestTimeout` once per `connectionsCheckingInterval` (30 s
  by default).
- pi emits `session_shutdown` (reason `reload`, `new`, `resume`, `fork`) and waits for it before it
  reads the package again; it passes in silence over an `-e` path or a manifest entry that is not
  there, so a launcher never sees an entry file that went away.
- `flock` on a folder's descriptor locks the folder itself: a rename of anything beside it changes
  nothing of the lock.
- node's `fetch` sends the host of the address whatever `Host` header it is given: a test that forges a Host sends it by `http.request`.
- A program that asks whether node runs it (`process.argv[1]` against `import.meta.url`) compares the two by `realpathSync`: node keeps a link in the first and follows it in the second.
- A `statSync` then a `readFileSync` by name reads whatever stands there at the open: a pipe swapped in waits for a writer for good, and a file of /proc says its size is 0 and has no end. Read from the descriptor that was checked (`readRegularBytes`).
- `/proc/self/pagemap` refuses (EINVAL) a read whose count is not a multiple of 8. Opening a pipe, even with `O_NONBLOCK`, lets a writer blocked in `open` go on (the reader's fallback without O_PATH looks by name before it opens); such a writer's `/proc/<pid>/wchan` reads `wait_for_partner`.
- `O_NONBLOCK` on a regular file under another process's write lease fails at once with EAGAIN, where a plain open waits up to `lease-break-time` (45 s). An O_PATH open neither breaks a lease nor wakes a waiting pipe writer; node has no constant for it (`0o10000000` on x86 and arm).
- `env` refuses `-0` together with a command. The engine counts `cd` as a change in the order of a line, though it writes no file.
- A mutation can plant a reader without an import through `process.getBuiltinModule("node:fs")`.
- Inside `unshare --map-user` a process keeps its capabilities over its own files: a file it made with mode 000 is read there, and the tests of what cannot be read fail. The unit suite runs as the gate runs it, `env -i … devbox run -- task test`; outside devbox the host's bash alone is on the PATH, and the tests that compare both bash say "no /bin/bash on this machine".
- The uid and gid handed to `unshare --map-user` are taken on the host, before `unshare -rn`: inside it `id -u` is 0, and `--map-user=0` keeps the capabilities that make a folder of mode 600 one a test enters (7 tests of what cannot be entered fail).
- A temporary directory inside a repository puts the tests' folders in it: 110 tests changed their answer, and `git commit` of `test/late-texts.test.ts`, run where the test made no repository, committed what the work tree had staged. `scripts/scratch.mjs` sets `GIT_CEILING_DIRECTORIES` to the folder of the runs; a gate is still run with the temporary directory of the machine.
- `devbox run -- bash -c '…'` hands its words to a shell once more: a script of several lines is cut. A gate started with more than one command goes through a script file, named as one word.
- A test that builds a path to a length in parts depends on the length of the folder it starts from: `TestReopenBoundsWhatItReads` made its last part of `longest - len - 1` characters, which was -1 for a start of 75 characters, the folder of a Go test under `scripts/scratch.mjs` in the confinement; it passed everywhere else.
- ext4 gives a socket bound right after another was removed in the same folder the removed one's inode, with the same ctime, mtime and birth time (20 of 20, `/tmp` of this machine); tmpfs, the `/tmp` of a bwrap confinement, never does: an inode, or an inode and its times, is no identity across a removal, and a test of it run only under bwrap passes on what fails on the machine.

- WebKitGTK gives a file dragged from a GTK program (a file manager) the types `text/uri-list` and
  `text/html`, never `Files`: a page that refuses a dropped file by `Files` alone follows it
  (`bringsAPlace` of `gui/page/composer.js`).
- Wails installs a SIGTERM and SIGINT handler of its own, which quits the window with 0: a status of
  the signal needs a handler of the program's own whose status wins whichever path ends the process
  (`desktop/main.go`).
- A Wails build without the tag `production` (or with `debug`) links no frontend: `ldd` names no
  WebKitGTK at all.
- Wails' default policy of the context menu shows none on a link where no text is selected: a test of
  `--default-contextmenu: hide` on links selects the link's text first.
- GTK centres a window after it is shown: its geometry read at once is not where it ends.
- `xdotool search` counts a popup menu as a window.
- `httputil.ReverseProxy` ends a stream whose client went away with a panic of `http.ErrAbortHandler`:
  what the handler does after the copy does not run unless it is deferred.
- `go build -C dir -o relative` writes the output relative to `dir`.
- godbus's `Connect`, `ConnectSessionBus` included, waits with no bound of its own: `dbus.WithContext`
  bounds it.
- `File.Truncate(0)` keeps the file's offset: the next write lands past a hole of zeros, unless the
  file is opened with `O_APPEND`.
- net/http's client reads a request body past its declared length to see its end, after the answer
  has started; net/http's server closes a handler's request body at the answer's first write. A proxy
  that hands its incoming body to the client loses the connection of a streamed answer: read the body
  whole first.
- Wails fires `OnDomReady` at every load of the main frame (`WEBKIT_LOAD_FINISHED`,
  `internal/frontend/desktop/linux/window.c:472-478`), a reload and a navigation away included.
- Wails never cancels a request the page left: the request it hands the handler carries no context
  (`pkg/assetserver/assetserver_webview.go:109`), and a stream lives until the handler ends it.
- A 404 of the handler on `/` (or on a path Wails injects its runtime into) becomes Wails' own page;
  other statuses pass through (`pkg/assetserver/assetserver.go:174-178`). Wails answers GET
  `/wails/runtime.js` and `/wails/ipc.js` itself, before the handler, whatever the Host.
- Wails' theme setters do nothing on Linux (`WindowSetLightTheme`, `WindowSetDarkTheme`,
  `WindowSetSystemDefaultTheme`, `linux/frontend.go:280-290`). At `wails://` WebKitGTK answers the
  page's `Notification` with `denied`, opens nothing for `target=_blank`, and keeps no cookie.
- Wails hands `MessageDialog`'s message to GTK as a printf format (`linux/window.c:715-719`): a `%` is
  written twice. Every `MessageDialog` waits on one channel (`linux/dialog.go:24`, `:69`): two
  questions open at once can take each other's answers, and an open one cannot be withdrawn.
- A log of level `F` from the page ends a Wails application at once: `os.Exit(1)` follows the
  logger's `Fatal` (`internal/logger/default_logger.go:104-106`), with no `OnBeforeClose`, no
  `OnShutdown` and no deferred call.
- Wails' `DisableWebViewDrop` is `gtk_drag_dest_unset` on the whole webview
  (`linux/window.c:569-572`): it ends the page's own drop of images too.
- Wails' notifications, once something calls `InitializeNotifications`, create
  `$XDG_CONFIG_HOME/<program>` (else `~/.config/<program>`) at 0755; `RegisterNotificationCategory`
  before them writes `notification-categories.json` (0644) into the configuration folder itself
  (`linux/notifications.go:56`, `:365-397`).
- Wails' start URL is its own: `options.App` has no field for a query or a fragment.
- dpkg-deb under `SOURCE_DATE_EPOCH` brings back an entry dated after it and leaves one dated before:
  a tree whose root keeps the time of the build is reproducible only while the changelog is older.
- devbox's launcher (`/usr/local/bin/devbox`) looks for a newer devbox over the network about once a day:
  run where that look is due and the network is not there (`unshare -rn`), it falls back to the
  version written in its script (0.8.3) and fails trying to download it. Running `devbox version` once
  outside the namespace makes the look, and the confined runs find 0.23.0 again.
- Ubuntu's and Debian's archives hold a package named `sepia` (an Emacs mode for Perl, 0.992-8 on noble):
  a local package of that name with a lower version is replaced by `apt upgrade`. `apt-cache policy
  <name>` says whether the archive gives a name before a package takes it.
- `dpkg-shlibdeps` reads `debian/control` of its working directory (status 25 without it) and tells
  the package of a program by a `DEBIAN` folder above it; on a static program it prints no
  `shlibs:Depends` line at all, with status 0.

- node's test runner runs the body of each `describe` to collect its tests, whatever tests a name
  pattern selects: a build there runs for every selected test, and a throw there fails the suite with no
  test failed.
- A Go test that reads `/proc/<pid>/cmdline` of a process it started reads the test binary or bash until
  that process's last exec: wait for the command line itself.

- WebKitGTK fires `drag-data-received` on the view while a drag passes over it, before the drop,
  and GTK emits `drag-leave` on it during a hover too, right before the drop: a handler that reads a
  drop waits for `drag-drop` of the same context, held by a reference (a freed context's address is
  the next drag's). A drag a script starts in the page has the view for its source. A script of the
  page posts `DD:x:y:paths` to Wails' dispatcher as Wails' own native drop does, with any paths.

## UX wave delivery (2026-12-03)

The settings now cover providers, explicit configuration imports, cancellable OAuth using
Sepia-owned credentials, conversation profiles, per-session classifiers and agent-provider
permissions. Anthropic profiles default to Sonnet. Session actions use the approved menu;
empty workshop panels and empty badges no longer dominate a new conversation. Explicit GUI
imports remain possible while agents cannot read whole configuration files that can hold keys.

English and French now cover the page, owned extension dialogs and reasons, server messages,
carrier/store failures and native desktop surfaces. Pending questions retain validated
presentation metadata across reconnection. Responses still use the original wire choices;
model-facing permission reasons and agent-message frames remain English. User, file, model and
provider text remains literal. Long relayed questions preserve their literal body and localized
header on each page. Both complete user guides describe the resulting behavior.

Independent review used Sol at the user's request after the OpenCode Go review quota was
exhausted. Confirmed findings were reproduced, corrected and checked in bounded follow-ups.
The final browser checks found two additional low-contrast form borders; both are corrected
and guarded by the actual Chromium measurements. The full unit pass also found that the additional
credential rules exhausted the search-result work budget on ordinary searches. Its fixed
budget was adjusted, with complete-result and hostile-rule timing regressions retained.
Final e2e checks also restored the ended-agent diagnostic before checking an expired lease. Provider and mailbox errors sent to the model stay English even in a French process; a revoked background result carries its own truthful localized frame.
Outdated test fixtures now cover localized console output, auto-mode confirmation and
the actual native error helpers; launcher probes clean up children on assertion failure. All twelve cumulative lot snapshots pass
TypeScript without intermediate source repair.

Wave validation (the exact final gate result is recorded below):

- The final unit pass through the rebuilt standalone binary passed 2,880 tests, with no skips, cancellations or failures. Types and both Go core suites passed before it. All 48 sampled guarantee tests then passed, with no skips, cancellations or failures. The inter-agent fix also passed two targeted real synthetic-provider RPC cases. All 5,113 current mutation anchors occur exactly once (two exact duplicate registrations were retired). The test environment removes only Codex's inherited fallback-program directory so the real-program oracles execute the actual installed git.
- Chromium settings checks: 3/3, covering six tabs by keyboard and EN/FR light/dark layouts at 1440, 900 and 420 pixels.
- The final standalone and production desktop binaries are built. The desktop links host WebKitGTK 4.1 without Nix libraries. The final package passes all 34 Debian tests, including reproducibility and both EN/FR help texts from the unpacked application.
- The final native desktop run passes all 26 scenarios and 326 facts in one isolated run, including the corrected console-language assertions. Navigation refusals and absence of external page requests remain required.
- The carried e2e refusal assertion accepts either matching rule spelling, including an earlier carried default. Both launchers require the refusal, no secret disclosure and a readable neighboring file. The corrected fixture is included in the complete final e2e pass; no runtime fix was needed for that assertion.
- The full affected mutation campaign validated 1,678 references and detected 3,815 of 3,824 injected defects on its first pass. Seven corrected expectations then passed green and detected all 25 selected mutations in a fresh confined copy. Two exact duplicate registrations were retired with their already detected counterparts retained. All 3,822 retained original mutations have named kills, plus two additional folder mutants: 3,824 distinct detected defects overall. Both copies were checked restored; original non-green results remain archived. Corrections affected test oracles and mutation targeting only, with no new product change.
- The full standalone gate is complete across recorded original stages and a supervised continuation on identical sources and binary. All 14 full families cover 1,045,904 candidates and 511,806 executed lines, with zero findings. They record 210 timeouts, including the 12 known tail/rev cases that never finish and remain unjudged under the unchanged allowance. The final carried e2e run passes 322 of 331 cases, with nine launcher-inapplicable skips and no failures or cancellations. All pinned-program decoy journals are empty. The first outer command returned 143 while its detached child survived; that child was identified and stopped with Jo's permission. An overlapping continuation was stopped with 130. The final supervised continuation returned zero; neither interrupted run is described as a global success. Source, binary and historical-log hashes were checked throughout.
- Final Debian artifact: `sepia-code_0.1.0-4_amd64.deb`, SHA-256 `484c09c67199b9febf06066e33fb3b8f58404feb868e519d5627d00571a633ab`. The final package pass also rechecks all 5,113 mutation anchors with none stale.

Known limits retained:

- The pre-existing construction of path rules still treats glob characters in a home or
  overridden configuration path as pattern syntax; this wave does not resolve that class.
- Desktop theme/language writes are serialized; a native call that never completes holds
  subsequent choices. If persistence fails, the current window keeps its new choice but the
  next window can recover the old one; the interface reports that failure.
- GTK's standard button labels and file chooser controls follow the system locale, independently
  of Sepia's choice; Sepia translates its own titles and messages.
- Until the replacement snapshot arrives after a language switch, the existing transcript
  retains its previous language. Old fallback views and the image-size marker are now localized.
- A relayed child question with identical labels would select the first; this package makes
  its own choices distinct. The upstream terminal selector cannot select an empty label.
  Model-facing ask_user results preserve the model's option text, including control characters.
- Old historical messages without presentation metadata remain in their original language.
  Oversized metadata or owned frames fall back to the original paginated text; literal text is
  never interpreted as a translation key, and length alone does not approve or refuse an action.
- One early targeted U5 runtime run refused initial profile application before any agent call
  (8/10 cases passed). Isolated and observed runs subsequently passed, including 20/20 final
  runtime cases, without a corresponding production fix. The cause was not established; those
  later passes do not demonstrate that the intermittent failure was fixed.
- The authorized real-provider write probe could not validate a model response: OpenCode Go rejected it with quota exhaustion (429). No real-provider session passed, and local synthetic-provider checks do not replace that evidence.


## Current hardening checkpoint — 2026-12-06

The opt-in strict carrier supports authenticated public CLI/GUI startup and
`cgroup: "auto"` in private sandbox.json. Automatic provisioning creates only an
owned transient user scope and verifies its finite budgets; no persistent service,
root modification or legacy fallback. Explicit delegation remains supported.

Explicit `self sessions list/inspect/release/restore/delete-archive` operates on the
same persistent vault, before provider credentials are loaded. Mutations require
an inspected content/inode revision and the native slot lock. Release retains the
whole archive; restore copies only committed state and preserves uncertain staging
in the archive; archive deletion needs an explicit confirmation flag. Archives
remain charged at peak reservation budgets. Private native resource receipts prove
only exact empty/absent leaf cleanup; no process is killed from a stored receipt.
Legacy opaque markers refuse. CLI exits 79/80/81/82 distinguish capacity, busy,
recovery and changed revision through the private fd5 diagnostic protocol.

Strict public provider requests use the fixed native owner: 512 MiB memory, no swap,
64 tasks, one CPU, and a Go request timer independent of JavaScript. Fresh namespaces
and a PID1 init bind descendant lifetime to native owner death; private procfs,
recursive read-only cgroup mounts, capability removal and an inherited seccomp
namespace fence prevent fresh writable cgroup aliases. Clone namespace flags,
unshare/setns and alternate ABIs are refused; clone3 returns ENOSYS for ordinary
thread fallback.
Unsupported mount_setattr refuses. The trusted SDK still retains controller
filesystem/network authority; this is resource/lifetime isolation. An empty leaf
may remain after native owner SIGKILL until aggregate public scope collection.

The rebuilt strict binary passes the extended public CLI/resume/GUI/reconciliation
E2E. Real `cgroup:auto` qualification observes and collects fifteen owned scopes and
reads four actual provider budgets. Only the pinned verified carrier starts before
outer PID/mount isolation under Jo's explicit exception; its native bootstrap still
confines the runtime. HOME/data are synthetic, network private, quotas finite.
Two GLM-5.4 source reviews and bounded closure found no substantiated high/critical;
three medium and two low findings were addressed. See hardening evidence/review docs
for exact controls, negative probes, mutations and limits. Source review is not
runtime proof. Tests remain isolated, one heavy control at a time.

Strict startup now binds a saved host profile, classifier and exact admitted grant
models to a private persisted session identity. Public catalogs/profiles are mounted
read-only; API/OAuth credentials and grant fingerprints remain outside the worker.
The host checks account/definition/grant revocation while requests run and drains
OAuth writes on cancellation. GUI provider setup/login and grant controls operate
on the host; worker grant-status records cannot authorize or overwrite that view.
See docs/strict-session-models.md for the supported subset and private metadata bounds.

Strict live GUI selection now freezes provider admission, applies the host-selected
profile to the idle worker and commits the stored binding atomically. Ambiguous
failure closes the authority. Host consent and opaque delegate leases connect
nested agents, background/mailbox turns and codemode to the same broker. The root
and agents share the session OS boundary; sibling processes are not separate
security principals. Final live-models-build-v7 passes types, 268 Node tests, Go product,
the rebuilt strict public and delegation E2Es; 599 affected mutations are killed,
5,872 anchors unique. Independent GLM review and the full wave gate remain due.
Four concurrent delegate leases share a 2 GiB/no-swap native
session, 256 tasks and two CPUs; Node workers receive a 256 MiB old-space limit.
The 768 MiB predecessor was observed to OOM during actual nested startup.

Qualification of this increment is recorded in docs/hardening-evidence.md. The
full wave gate remains due. No default installation, interactive/desktop parity,
paid OAuth qualification, continuous workspace journal or apply/conflict UI is
claimed. Binding reclamation and explicit fork inheritance remain open. GLM source
review is pending after quota 429; absence of a verdict is not a green review.
R1 remains inactive/excluded: never retry/reroute its filtered review.
The strict GUI NoModel/NoAPI transient is reproduced as an awaited availability
refresh superseded before publication. Explicit default/restore selection now
uses bounded live provider auth in the pinned source and bundle, instead of that
snapshot. See docs/model-startup.md for the deterministic regression, review and
qualification limits; no global refresh serialization is shipped.
The following dated entries describe historical component checkpoints.

## Harness hardening — 2026-12-04

Contracts and sequencing are in `docs/harness-hardening-plan.md` and ADR 0003. The
system sandbox is not yet a production feature. H0's nine component probes are not
an end-to-end containment qualification; its integration gates remain open.

R0 adapts pi 1.5.2 in memory through `bin/session-patch.mjs`, with original-source
hashes in `bin/session-patches.json`. Installed dependencies are never rewritten.
`bin/pi` supplies its executable entry for bootstrap verification; library-only
consumers still verify every transformed module, without executing a bootstrap.
The pinned writer owns `bin/session-storage.mjs`: bounded descriptor reads with
ownership/link checks, atomic replacement or no-clobber creation, file/directory
sync, and a poisoned writer after uncertain persistence. This is the explicit
transcript-writer reader in the `named-code` census; ordinary readers still use
`shared/regular-file.ts`. It is not a second concurrent JSONL writer.

Recovery is an explicit new private file, preserving the original bytes and
stopping at the first invalid record, graph link or UTF-8 sequence. R0 does not
promise durable GUI/RPC acceptance, multiple writers, exactly-once effects,
filesystem restoration, complete message-schema validation or power-loss proof.
Those boundaries and the observed checks are recorded in `docs/hardening-evidence.md`.
The current installed package predates this work; do not describe source changes
as installed or advance main before the qualification wave finishes.

The corrective qualification also covers the real SDK and bundled pi model setter.
Profile application targets one provider, retains live authentication under a scoped
cache bypass, and shares its cancellation signal through the native setter. Native
model choices have a ten-second auth cap; rollback owns a separate budget. Keep the
source hashes in `session-patches.json` and the real SDK/RPC cancellation oracles.

`supervisor/model-channel.ts` is an internal, bounded socket capability with separate
producer settlement and iterator completion. Its provider subprocess adapter is qualified against local synthetic HTTP,
but there is no production dispatcher/listener yet. Capture preinventories the source before writing and requires a stable,
worker-inaccessible destination vault. Neither component activates strict isolation.

The E2E harness counts settlement from before prompt dispatch; a fast reply can settle
before its RPC acknowledgement. Fault injection is an explicit synthetic extension:
never loosen the carrier's NODE_OPTIONS filtering to make a test load a preloader.
Persist review receipts under `.scratch/hardening/`; temporary reports may disappear.
Disable personal Go configuration with GOENV=off before wrapper cache lookups, not
only after the hidden-home mounts. See the evidence receipt for earlier limitations.

The H0 Linux preflight is a diagnostic only (`docs/linux-preflight.md`), not a
worker launcher. Never reuse its getppid-marker seccomp filter as worker policy.
A multithreaded Go process cannot use unshare(CLONE_NEWUSER) as its refusal oracle;
use fork/exec's Cloneflags before the new runtime starts. Bubblewrap adds PWD after
clearenv. An executable's write refusal can precede EROFS: also check the mount's
read-only flag. Verify the diagnostic's own boundary and executable identity before
it runs nested probes. ExtraFiles alone is not general descriptor sanitization.

The R1 journal transaction core is internal (`docs/command-journal.md`); its final
independent review is blocked, and no UI/owner/storage integration is qualified.
SQLite schema names must not be filtered with LIKE 'sqlite_%': the underscore is
a wildcard and can hide an ordinary trigger. Use exact schema objects, qualify
main, refuse TEMP/attached state and require UTF-8 before byte reconciliation.
Reserve bounded terminal-result capacity at acceptance; a full logical quota must
not prevent completion/fencing. Preserve command IDs across generations and do
not equate a prompt RPC acknowledgement with completion. Canonicalization rejects
duplicate members and decimal lexemes changed by numeric rounding. WAL/FULL and
process-crash tests do not establish filesystem, power-loss or lifecycle safety.

The S1 transcript lease (`carrier/sessiond`, `docs/session-transcript-binding.md`)
exports only a held data-directory reference; never mount its control lock or
vault. The caller must provision stable private paths/mounts and stop/reap all old
workers before lease release or reacquisition. Flock success does not fence a
surviving worker. Only new entries have modes normalized; never chmod unsafe
existing state. Real-pi resume/corrupt-tail tests and the launcher census exercise
the test adapter, not an enabled product sandbox. R1 review remains blocked.

The internal Linux amd64 lifecycle owner (`docs/session-lifecycle.md`) now reserves
control/active before launching trusted namespace init with an atomic pidfd. Reserve
pipe and directory-sync FDs before creating that marker. Known-no-child rollback
can return both an error and a Worker for RetryCleanup; never discard that handle.
Only verified init reap permits cleanup, and post-unlink sync failure retains flock.
Stop closes liveness as well as signalling pidfd; Go's Pdeathsig PPID check is not
valid across CLONE_NEWPID. Keep lease consumption/close under one mutex. The init
needs its own proc mount and only owned-userns capabilities; the inner prepared
launcher must enforce the actual worker policy and drop worker capabilities.

The test adapter connects real CLI print and GUI RPC to the native owner and scoped
synthetic broker. Host-issued ThreadChild model authority revokes before stop and
on exit/error/close. This is not default product activation or provider settlement.
The packaged launcher, policy/FD/resource/filesystem qualification, classifier,
granted children, interactive terminal and R1 gates remain open.

The next product boundary is recorded in `docs/product-sandbox.md`: a sealed
static init image, a fixed amd64 syscall policy and fail-closed product admission.
`SEPIA_SANDBOX=required` refuses carrier/desktop/GUI startup before state or reuse;
only absence selects the historical runtime. This is not sandbox activation.
The standalone payload includes `libexec/session-init` outside PATH and the GUI's
`supervisor/owned-model-channel.ts` import. Runtime closure, authorized projection,
resource quotas, real broker and host/guest session mapping remain prerequisites.

Selected-file projection and delegated native quotas are now separate internal
components (`docs/runtime-closure.md`). Project accepts explicit file names only;
never enumerate excluded content to produce a projection. The destination must
remain private, outside source and without lateral bind aliases. Resource.New
creates a fresh leaf in an already delegated cgroup v2 domain, and Start places
init atomically inside it. Cleanup failure keeps the session marker/flock until
RetryCleanup succeeds. A nil Worker plus error requires closing both inputs and
recreating them before retry; a non-nil Worker owns its cleanup. Live cgroup tests
require a disposable explicit delegation and otherwise skip. None of this enables
strict product admission, supplies a complete immutable runtime or clears R1.

## Runtime capsule component — 2026-12-05

`carrier/capsule` authenticates a sealed non-executable archive and expands only
bounded USTAR files/directories into a private destination. FD duplication is
nonblocking, physical tar headers/padding/termination are checked, and the static
amd64 bootstrap's program headers are parsed without touching ELF sections.
See `docs/runtime-closure.md` for ceilings, ownership and publication contracts.
The component now feeds native init through an owned sealed FD. The pinned runtime
is assembled offline and remounted read-only on bounded private tmpfs before its
static launcher runs. Real CLI/resume and GUI ThreadChild RPC pass through a test
adapter and scoped synthetic broker, with an in-capsule launcher census. Product
activation remains pending. Supervised transcript quotas and the SDK subprocess
boundary are documented below; their fixtures do not enable strict product startup.
See docs/runtime-closure.md for the build/mount contract and explicit tool coverage.
The signed hardening baseline was merged locally with the operator's explicit
GLM 5.4 review/retrospective deferral. No push or installation was performed.

## Supervised transcript quotas — 2026-12-05

`carrier/transcriptstore` is the storage backend of the existing pinned pi writer,
not another logical writer or an R1 implementation. The worker's `/session` mount
is read-only. A bounded Unix channel accepts create/replace/append for private
JSONL basenames and acknowledges only after file/directory sync. Quotas survive
reopen and include an explicit single staging allowance; they bound content and
file count, not physical filesystem allocation or all sessions globally. A poisoned
store refuses subsequent writes and keeps native cleanup from releasing the dirty
reservation. See `docs/persistent-transcripts.md` for ownership and failure contracts.
The packaged static helper and empty-environment shim are exercised by real CLI/
resume and GUI RPC capsule fixtures. `SessionPaths` and the GUI transcript owner
map bound host/guest identities, including real fork/resume. A generated public
catalog and the pinned SDK subprocess now connect those fixtures to local HTTP.
See `docs/session-mapping.md` and `docs/provider-broker.md`. Product catalog/global
quota provisioning, bounded workspace persistence, native CLI/GUI dispatch,
provider OS budgets, auth refresh and dynamic profile/grant binding still gate
activation. No paid provider test or GLM review is credited yet.

## Product provisioning — 2026-12-05

`carrier/product.Run` is the shared native assembly used by real CLI/GUI capsule
scenarios. `sessiond.OpenVault` reserves global content/entry budgets durably,
including transcript staging and two workspace generations. Reservations survive
close/restart; a short global flock does not serialize worker lifetimes. Policy
changes/unknown entries and dirty sessions are refused without automatic repair.

A new workspace imports only an explicit selection. The sealed init copies the
baseline into a tmpfs with byte/inode limits and transfers its FD privately to the
owner. Publication follows verified native cleanup and transcript drain, bounded
capture, directory sync, atomic exchange and old-generation cleanup. Failure keeps
the dirty marker and lease. The original host project is not mounted writable or
changed. See `docs/product-provisioning.md`; logical persistent budgets are not
physical block reservations, and tmpfs ENOSPC is not a disk power-loss test.

The public strict selector still refuses. Authenticated controller packaging,
real CLI/GUI catalog dispatch, apply/conflicts, permission/profile/grant projection,
provider OS budgets/auth refresh and release qualification remain open. No new
GLM review is credited; it and the retrospective remain deferred by Jo's decision.

## Incremental semantic catalog and confined edits — 7 December 2026

The strict LSP tool offers a session-memory incremental catalog (`index`,
`indexed_symbols`, `indexed_references`) and bounded `rename`, `formatting` and
ready `code_actions` proposals. `lsp_apply` delegates every file to ordinary SDK
edit permissions/GUI consent, including in codemode. Local literal dependencies,
metadata freshness, projection budgets and explicit partial/uncertain results
limit the contract; no persisted full build graph or atomic multi-file/CAS claim.
See `docs/confined-lsp.md` for limits and both guides for the tool workflow.

The immutable runtime (`lsp3-final-v7`) passed build, nine real native language
checks and public/strict GUI scenarios, including session-wide edit consent.
Seven GLM source reviews completed; one larger packet timed out without a final
review. All 351 affected mutations passed, with 6,029 unique anchors. The complete
replacement wave passed in two bounded stages: 3155/3163 unit
passes (8 documented skips), 48/48 samples,
all 14 full families (1,045,904 candidates, 511,806 executed, zero violations),
and 344/353 E2E passes (9 skips, zero failures/cancellations).
`docs/hardening-evidence.md` records timeouts, memory pressure, intermediate failures,
the repaired harness-only stage handoff and source/binary integrity evidence.
No paid-provider test, installation, main advance or push is credited for this increment.

## Confined call hierarchy — 7 December 2026

`lsp` adds `incoming_calls` and `outgoing_calls` with call-site ranges. Preparation
and follow-up stay in one fresh native server; opaque state is bounded and never
exposed to workers. Projection coverage and explicit `include` are documented in
`docs/confined-lsp.md`; this does not add a persisted or catalog-wide call graph.
The immutable runtime `lsp4-final-v3` passes types, targeted tests, all 12 real native
checks and public CLI/resume/strict GUI scenarios. GLM source review found no
substantiated high/critical issue. All 44 affected mutations passed, with 6,053
unique anchors. The complete wave passed: 3161/3172 unit passes
(11 skips), 48/48 samples, all 14 full families
(1,045,904 candidates, 511,806 executed, zero violations), and
344/353 E2E passes (9 skips, zero failures/cancellations).
The dated evidence retains timeouts, resource pressure, failed packaging/test
attempts, the equivalent mutation disposition and source/binary integrity receipts.
No paid-provider test, installation, main advance or push is credited for this increment.

## Persistent semantic artifacts and monorepo call graph — 8 December 2026

The strict LSP tool adds `indexed_incoming_calls`, `indexed_outgoing_calls` and
`call_graph`. Native successful artifacts persist in a private host cache, keyed
by exact projections, runtime/project and host session/profile/delegate authority.
Catalog metadata is reconstructed after resume; no persistent full build-graph or
zero-rescan claim. Read policy, generation, native admission and cleanup still apply.
Cache storage failure falls back to one computation, never retries a native failure,
and preserves an already computed result. Workers receive no cache-hit history.
The shared worker endpoint is one OS authority; the logical parent field is not
transport authentication. See `docs/confined-lsp.md` for precise boundaries.

Two source-only Sol review passes replaced GLM at Jo's explicit request after
HTTP 401. Neither found a substantiated high/critical issue; medium/low findings
were reproduced, corrected or bounded explicitly. The final cache-status removal
was tested by the author after the closure review. All 116 affected mutations pass,
with 6,101 unique anchors. The fresh immutable runtime passed all 14 native tests
and both public/strict GUI scenarios, including artifact stability across resume.
The complete wave passed: 3179/3192 unit passes (13 skips),
48/48 samples, all 14 full families (1,045,904 candidates,
511,806 executed, zero violations), and 344/353 E2E passes
(9 skips, zero failures/cancellations). Detailed dated evidence records
resource pressure, timeouts, failed attempts and source/binary integrity. No
paid-provider test, installation, main advance or push is credited for this increment.

## Deterministic semantic restart batches — 8 December 2026

LSP6 completes authorized discovery before forming canonical native batches. A
fresh catalog executes the same sorted roots and source order despite reordered
filesystem enumeration or different discovery page boundaries. Discovery inventory
is bounded by 100,000 names and 8 MiB of accounted path storage. Directory stamps
are revalidated before native analysis; final live-source and permission checks
remain. `phase` and `discovered` distinguish traversal from analysis progress.
Two source-only Sol review passes found one medium availability issue, reproduced
and corrected. Persistent full catalog metadata and zero-rescan resume remain open.
All 21 affected mutations passed; 6,108 mutation anchors are current. The fresh
immutable runtime passed 14 real native tests and both CLI/GUI scenarios.
Wave qualification completed across the original controls and isolated replay: 3185/3198 unit passes (13 skips),
48/48 samples, all 14 full families (1,045,904 candidates,
511,806 executed, zero violations). The original E2E run had 343/353
passes, one startup failure and 9 skips. The isolated scenario and its
complete test file then passed without source changes; all 344 applicable cases
passed at least once. The intermittent startup cause remains unestablished.
No paid-provider test, installation, main advance or push is credited for this lot.

## Startup auth capsule freshness — 8 December 2026

The intermittent runtime-session CLI/GUI failure was replaying a synthetic capsule
from before the initial-auth fix. Four deterministic source/bundle startup/resume
checks fail against that archive's own adapter; all eight pass with the current
adapter. The E2E suite now rejects stale embedded startup patch/loader bytes before
allocation, and `task test:session-capsule` builds a new fixture from the current
payload. This verifies adapter freshness, not every carried source. No further
product authentication behavior changed. See `docs/model-startup.md`.
Types, 57/58 targeted tests (one preexisting devbox-path skip), ten mutations and
all nine real CLI/GUI runtime-session cases pass on the freshly built capsule.
Sol's source review and bounded closure found no high/critical; a recipe quoting
issue was reproduced and corrected. The rebuilt runtime also exposed missing
strict bootstrap responses in the old synthetic host fixture; those were added
and reviewed without changing the product. No paid provider, full unrelated wave gate,
installation, main advance or push is credited. R1 remains excluded.

## Persistent complete semantic catalogue — 8 December 2026

The strict LSP route persists a host-produced complete authorized catalogue and
restores it after session restart. Warm queries avoid directory rediscovery,
analysis projection and native symbol rebuild while validating the complete
namespace and contributing contents before and after each operation. Native
baseline capture and linear known-path/content checks remain; this is not an
atomic snapshot or a no-I/O guarantee. Generations bind runtime/project/session,
profile and Read view, and stay within 32 entries/64 MiB committed plus bounded
staging. Storage failure falls back; revoked or changed authority refuses.
See `docs/confined-lsp.md` for limits, including the unchanged product workspace
admission and the synthetic nature of the 20,000-source fixture.

Eight Sol source reviews and parent-executed witnesses addressed native endpoint
admission/revocation, optional proof fallback, cache publication/refresh, packaging
and restored-record reuse. Prior observed qualification includes 312 affected
mutation kills, 3/3 real CLI/GUI restart cases, 3,212/3,225 unit passes (13 skips),
48/48 samples and nine full guarantee families. A cleanup interruption removed
most verbose logs; all intended source changes were recovered and checked against
a surviving 766-file gate manifest. The only difference is the already-qualified
parser-inventory test correction. The five remaining full families have now passed.
A later E2E interruption exposed two qualification issues: transient disk traversal
refusal, and a foreground fixture terminated by terminal cleanup before the egress
checker could force its exit. Measurement retries with explicitly degraded estimates,
25% headroom and an independent free-space floor, plus a ready detached traced witness,
address them. Eleven measurement contracts and the live budget refusal pass; types,
all seven fixture cases and its three mutations pass. Complete E2E qualification
passes across 28 files: 345/354 cases, nine launcher-inapplicable skips, no failures
or cancellations. All fourteen guarantee families and 315 affected mutation kills
are accounted for; source and runtime hashes match. The replay peaked at 10.24 GiB,
with no owned-scope OOM; per-file cleanup bounds temporary-store accumulation. The
final disposable copy and lock are removed, leaving about 1 MiB of compact evidence.
The dated evidence distinguishes observed prior results from retained original
artifacts. No paid-provider call, main advance, installation or push; R1 remains excluded.

## Ultracode tracking and operator budgets — 8 December 2026

Ultracode now has one run controller shared by the CLI and GUI, with persisted
branch observations, bounded todo progress and operator status/stop/budget controls.
Defaults are 256 coordinator tool admissions (including nested codemode calls),
16 direct-agent attempts counted before consent, and 30 elapsed wall minutes,
including waits. Descendant tools and provider tokens are not counted; existing
OS quotas remain complementary. Stop closes owned direct helpers and reports their
confirmed exit to the GUI without drawing protocol metadata on the native terminal.
The progress widget yields to terminal permission questions and survives GUI
reconnection. Only exact status/stop and a validated bounded budget command are
admitted by the GUI command route.

Restored active observations become interrupted. This increment restores tracking,
not execution: there is no automatic continuation, effect replay or R1 activation.
Inspect uncertain effects before issuing a fresh explicit request with a new budget.
Unknown shutdown or failed observation blocks further admission in that controller.

Sol source reviews addressed timer ownership, observer-independent child shutdown,
post-consent lease release, admission after attachment, and strict GUI lifecycle
publication. No concrete review finding remains open. Real runtime witnesses cover
nested codemode budgets, refusal before spawn, background-agent stop, restart,
provider failure, an actual wall timer, terminal questions and strict GUI controls.
Qualification across recorded completed-file controls passes 3193/3206 unit cases
(13 skips), 353/362 E2E cases (nine launcher-inapplicable skips), 48/48 samples,
and all 14 full guarantee families: 1,045,904 candidates, 511,806 executed,
zero observed violations, 194 timeouts including 12 known nonterminating cases
that remain unjudged. All 201 affected mutations were killed; 6,130 non-R1 anchors
are unique. Types and carrier/desktop Go tests pass. Six immutable runtime artifacts
match across the composed E2E proofs and final gate; changed sources match the frozen
qualification manifest. R1 tests and paid-provider calls are excluded.

Qualification used one disposable copy with per-file scratch cleanup. A transient
unreadable fixture required spaced measurement retries within the unchanged five-second
deadline; permanent refusal and partial counts remain rejected. Completed unit files
were retained as evidence instead of rerun. The final controls peaked at 10.47 GiB
under the monitored 12 GiB ceiling, with no owned-scope OOM observed. The disposable
source/build/cache tree and owner lock are removed; compact receipts, hashes and review
records remain. No main advance, installation or push is credited for this increment.

## Explicit Ultracode continuation — 9 December 2026

`/ultracode resume` reviews the current interrupted checkpoint and total budgets in CLI/GUI,
then requires explicit operator confirmation. One ephemeral ticket starts one new attempt:
spent tools, direct-agent attempts, elapsed active/waiting time and observed todo steps carry
forward; offline time does not. The lineage identifies the source attempt. Pending calls and
old delegates are never restarted. New work uses ordinary permissions. An explicit budget
command can raise totals; a new request still gets its own fresh budget.

Continuation is bound to the authoritative branch checkpoint, originating user request,
configured budget and confirmation generation. A branch switch, shutdown or new request
invalidates pending consent. Runtime preparation may append compaction/context edits on the
approved path. Persisted wakeups are neutral references; continuation instructions exist only
in the active model context and cannot revive through history or summarization. Legacy
observations without an anchored original request remain visible but require a new explicit
request. Completed runs and uncertain recording/shutdown states cannot be continued.

Verified: Sol identified ten confirmed findings, each covered by a pre-fix red witness and
post-fix green checks; the final focused source closure has no unresolved high/critical finding.
Final targeted qualification passes types, 58 unit cases, two actual continuation/restart E2E
cases and the native 80x24 confirmation. All 100 affected mutations are killed; 6157 non-R1
mutation anchors are unique. A fresh ordinary/strict runtime passes nine Ultracode E2E cases
and the strict GUI scenario, including checkpoint delivery through the broker, attempt lineage
and no restart of the previous delegate.

The full frozen wave passes carrier/desktop Go, 3208 unit cases (13 skips), 356 E2E cases
(9 launcher-inapplicable skips), 48 guarantee samples and all 14 full standalone families:
1045904 generated candidates, 511806 executions, zero observed guarantee violations and
195 bounded timeouts, including 12 nonterminating cases not judged. Twelve unit skips lack
dedicated native LSP fixture variables and one requires devbox; real LSP is exercised by the
strict GUI scenario. These results precede the final branch-budget-only guard. Its affected
paths were requalified on the fresh runtime above; unchanged permission families were not
repeated. Both source manifests and runtime hashes are retained in the local qualification
receipts under `~/.codex/sepia-recovery/ultracode-resume-evidence/`.

The cumulative strict GUI scenario exceeded its former 180-second ceiling twice under load.
A metadata-only phase probe passed the same assertions/deadline in 162 seconds. Its final
ceiling is 300 seconds, with every assertion and per-step deadline unchanged (reviewed by Sol);
the final hash-verified fixture passed in 102 seconds against the unchanged immutable runtime.
This test-only post-build difference is recorded separately in the qualification manifest.

Qualification used one disposable source/build/test copy at a time, 4 GiB memory, two CPUs,
no swap, isolated loopback and synthetic data. Allocated storage peaked at 11.08 GiB under the
12 GiB monitored ceiling (not a hard filesystem quota); retained evidence is about 2.2 MB.
Both owners acknowledged teardown and descriptor-based cleanup removed their roots and lock.
No R1 activation, paid-provider call, GTK smoke, installation, main advance or push was done.

## Durable Ultracode team — 9–10 December 2026

The existing tool, delegation-attempt and wall-time totals now cover the complete supported
team, including nested codemode and later managed mailbox turns. Admission is serialized by
the root over existing owned RPC pipes and persisted before a positive reply. Attempts reserve
before provider consent and are never refunded. Per-run and live-incarnation scopes retire late
messages. Ordinary agents started outside the workflow retain their previous lifecycle.
Provider token/cost budgets and OS quotas are separate; this is trusted-harness admission,
not a new kernel isolation boundary.

The branch-local run entry atomically records its summary and changed task/agent observations:
stable attempt ID, parent, actual name, bounded task excerpt, lifecycle and tool counters, plus
up to eight todo excerpts per agent. `/ultracode status` exposes the registry in CLI and GUI.
Restoration marks active delegates interrupted and starts nothing. Explicit continuation keeps
observations and spent budgets; it does not restore old agent contexts or replay effects.
This bounded registry is not a shared task-claim/dependency scheduler or a full result archive.

Physical stop is shared by concurrent callers. Sealed subtree-exit observations reconcile nested
activity; missing confirmation latches uncertainty even after a terminal observation. Grants
are revoked while unconfirmed processes remain owned. An exit settles a waiting workflow only
on the intentional no-follow-up path, with no pending tools/agents and a quiescent runtime.
Leader and descendant tool IDs occupy separate pending-call namespaces.

Sol reviewed the design, implementation and corrections; the final bounded source closure has
no blocking finding. The reviewer executed no probes: root-owned confined tests and mutations
supply the runtime evidence. A rebuilt immutable runtime passes all 13 Ultracode E2E cases and
the strict public GUI profile/nested-delegation scenario. Native 80x24 registry rendering,
deferred follow-up and colliding leader/child call identities have passing regression checks.
The standalone wave is complete on that same runtime: 152 unit files (3232 passes,
13 fixture skips), 29 E2E files (361 passes, nine immutable-fixture skips), types, carrier
and desktop Go, and 48 guarantee sample tests pass. All 187 affected mutations are killed;
6180 non-R1 mutation anchors are unique. The 14 full guarantee families cover 1045904
candidates and 511806 executions with no observed violation. Their 195 timeout observations
and 12 known unjudged first runs remain limitations, not successful checks. The unit skips
require dedicated native LSP/cgroup or devbox fixtures; the E2E skips cover configurations
incompatible with a launcher carrying its own package.

The grep performance check initially took 2740 ms against its unchanged 2500 ms bound;
its one unchanged retry passed. External-test corrections make late settlement deterministic,
exempt exactly the bounded internal team RPC from the human-dialog guard, and inventory its
two JSON decoders. No product source changed after the immutable rebuild. Complete file and
family results were preserved across two chat interruptions; each unfinished family received
its own final receipt. An E2E control stopped on degraded disk-measurement headroom during
cleanup: its failure remains recorded, the completed store-reload TAP was reconciled separately,
and only unfinished files resumed after retiring settled temporary stores and the owned Go cache.
No bound or confinement was weakened. Six artifact hashes and 777 source hashes were verified;
205 launcher decoy logs are empty. Observed disk peak was 11307233280 bytes under the monitored
12 GiB ceiling, with one disposable candidate, 4 GiB RAM/no swap, two CPUs and 512 tasks.
Compact receipts, hashes, skips and review dispositions are retained in the lot's recovery evidence.

No R1 activation, paid-provider call, installation, main advance or push is part of this lot.

## Durable shared-task scheduler — 10 December 2026

An active Ultracode workflow exposes `team_tasks` to its coordinator and managed
children, including restricted agents and Codemode. The root owns a bounded board
of immutable task definitions and dependencies; claims are exclusive to the live
pipe-owned actor. Admission consumes the existing team budget, and each accepted
change is persisted with the run and agent delta before acknowledgement. Claim
references are public generations, not credentials or file locks.

Restore is inert: outstanding claims become interrupted. CLI and GUI expose the
board and explicit operator `retry`/`accept` reconciliation, with task-specific
confirmation and state revalidation after shutdown. Reconciliation starts no model
turn; continuation remains a separate decision. Failed persistence or uncertain
shutdown blocks reuse. Lost acknowledgements require inspection of the board,
not blind retries. Ordinary sessions do not expose the task tool.

See `docs/ultracode-team.md` for bounds and recovery semantics, and the dated backlog
in `docs/claude-code-gap-audit.md` for remaining work. Automatic dispatch, delegate
context recovery, durable messages/results, file locks, cost budgets and R1 replay
are not delivered by this scheduler lot. Sol's bounded source review is closed.
Qualification passed types, Go, 3,250 unit cases (13 skips), 364 E2E cases (nine
launcher-inapplicable skips), 48 samples, all fourteen full families and 466 affected
mutations. Twelve known nonterminating guarantee cases remain unjudged. The owned
qualification copy and lock were removed after acknowledged teardown; compact
receipts remain. See `docs/hardening-evidence.md`. The installation and main are unchanged.

## Explicit delegate-context recovery — 10–11 December 2026

Ultracode records each managed delegate's bounded original brief, canonical working
directory and latest settled assistant result in the existing branch-local journal.
`team_context` lets the active team and Codemode inspect those observations within
the shared tool budget. Ordinary sessions do not expose this tool. CLI and GUI
provide `/ultracode context [id]` and explicit `/ultracode recover <id>`.

Recovery requires an idle interactive session, eligible saved delegate, remaining
team budget and confirmation. It launches a new delegate with current definitions,
profile and grants; it reopens no old process, claim, permission or mailbox. The
new attempt is bound to its durable branch entry and owns completion until its
launcher returns. Restore alone remains inert. Interrupted task effects still need
separate reconciliation; completed labels are not exactly-once evidence.

See `docs/ultracode-recovery.md` for bounds and semantics. Sol's bounded source
review has no remaining high/critical finding in scope; a later parent mailbox
race has a red/green witness and killed mutation. Qualification passed types, Go,
3,272 unit cases (13 skips), 370 E2E cases (nine skips) across retained stages,
all 485 affected mutations, 48 guarantee samples and all fourteen full families.
Twelve known nonterminating guarantee cases remain unjudged. The stopped E2E
cleanup and targeted witness repair are documented in `docs/hardening-evidence.md`;
neither interrupted control is credited as a global pass. Main and installation
are unchanged; R1, automatic replay and durable messaging remain outside this lot.
The owned qualification root and lock were removed after compact proof export.

## Working on it

- Qualification storage is bounded (Jo, 2026-12-08): one disposable source/build/test copy
  at a time, shared immutable runtime inputs, and no new full copy per review or mutation group.
  Supervise allocated bytes with a 12 GiB ceiling and retain at least 20 GiB free; check before
  staging and every five seconds during work. This is a monitored ceiling, not a filesystem
  quota: bounded sampling can allow transient overshoot. An independent watchdog inside the
  owned cgroup must stop writers even if the outer client disappears. Refuse another run while
  the previous owner/lock is unresolved. Stop only the exact owned cgroup; remove temporary data
  by the existing descriptor-based scratch cleanup only after acknowledged, settled teardown.
  Retain compressed receipts, hashes, review dispositions and failure excerpts within 64 MiB,
  with at most 16 MiB of raw log per control. Remove disposable build/capsule/cache copies at
  completion; preserve user files, shared dependencies and unrelated worktrees. Never delete an
  active run or repeat already successful controls solely because their verbose logs were lost.
  Run large session suites serially with one scratch lifetime per test file, sharing the built
  runtime and recording completed files, so temporary stores do not accumulate across the suite.
  A large file such as terminal or Ultracode E2E needs a separate scratch lifetime per top-level
  group when its fixture stores approach the sampler's headroom. Preserve the tests and timeouts;
  verify the explicit group plan and union of actually passed titles, not a count that could include
  an empty filter's file-level result. Keep an interrupted control's failed receipt. Before
  retaining its completed prefix, verify its finished scratch wrappers, common source/runtime
  identity and the stopped outer standalone decoy journal being empty. A new decoy folder and
  artifact verification before and after the remainder are also required.
- Guarantee fixtures release their evidence storage after judgment: `observe()` unlinks each
  completed trace after parsing, including timed-out and rejected reads; a cleanup error other
  than ENOENT fails the observation. Each existing tools sub-batch has its own private TMPDIR,
  removed only after the traced child and its oracle finish. The trace and tools lifetime tests
  hold these boundaries; no trace is truncated and no generated case is omitted. This prevents
  cumulative tmpfs retention, not the peak size of a single trace or sub-batch.
- Tests run at the perimeter of a change (Jo, 2026-11-30). Per commit: the tests that touch it, the
  types, the Go tests of the folders touched and the mutations of the files modified. Before `main`
  moves: the unit suite once and the areas touched (the GUI, the desktop, the package). Once per wave or
  review loop: the gate (`task check:standalone`), which runs the guarantee families in full; it is due
  in full when `extensions/` changed in the wave. A loop of load hunts one named flake, once. A commit
  message says what was run and what was not.
- A permission decision is a pure function (`engine.ts`): add the case to `test/permission-engine.test.ts` or `test/unasked-lines.test.ts` first.
- Adding a read-only command or option: put each option in the list that says how it takes its value; the parity test checks the "next word" ones against the installed program, and `task guarantee -- options --only <program>` runs every option of the program for real. A command is "any" only if that run is clean.
- A change to what a shell line may do unasked is not done until `task guarantee` is clean: it runs what the engine lets through instead of trusting what the engine thinks of it.
- A mutation is data in `test/mutations-hardening.json`: `find` is exact text that occurs once.
- Anything that depends on pi's runtime gets an e2e test: script the model in the test, assert on files and dialogs.
- Each guard needs a line in `test/mutations.mjs`. A test that was never seen red proves nothing.
- Changing how subagents or permissions behave for the user means updating both user guides and `skills/sepia/SKILL.md`.
- A question goes through `ask()` and a notification through `notify()` of `shared/dialogs.ts`. A question is given whole, its header above the first blank line: the dialogs page it. A tool that draws its own call or result gets a sample in `CALLS` of `test/screen.test.ts`.
- What a dialog shows on pi's own terminal is checked on a screen: add the case to `test/e2e/terminal.e2e.ts`.
- A test that runs generated commands runs them through `test/guarantee/confined.ts`, never with the user's rights.
- A change to how a line is cut into words, or to a parser of another program's syntax, gets a comparison with that program on generated input (`test/guarantee/words.guarantee.ts`, the `parseArgs` and `git config` comparisons), not a list of cases.
- A reviewer runs its probes through a wrapper like `.scratch/rva5/confined.sh`: read-only file system, home hidden but for the repository, private /tmp, no network.
- A key added to the list of `git-repository.ts` is inert only once `node test/guarantee/run.ts git` has run it: the list is not written from memory.
- A key pi adds to its settings or to a server is sorted in `configuration-keys.ts`: the parity test of `test/named-code.test.ts` fails until it is.
- A start, a read or a wait that may never end is tested in a process of its own (`test/fixtures/start-permissions.ts`), so that the test fails instead of hanging.
- A rule is tested against the call as pi makes it: the name pi gives the tool, the arguments pi hands it.
- What a question asks to approve is in the question: nothing is left to what pi draws of the call.
- A file this package opens by itself is read through `shared/regular-file.ts` (a JSON file through `json-file.ts`): the test of `test/named-code.test.ts` fails for another reader.
- A path a repository names is put after its base with `from()` and reached with `reached()` in `git-repository.ts`, never resolved off its text.
- A change to how a word is expanded is held against bash 5.2 and 5.3 on generated words, and gets its ways and spellings in the `denied` family.
- A change to what the file tools let through, or to the filter of a search, is not done until `node test/guarantee/run.ts tools` is clean.
- A key added to `RUN_BY_A_COMMAND_THAT_WRITES` or to `FILES_WITH_COMMAND_VALUES` is one pi or git was seen to run: the tests name the modules and the lines.
- A change to how a `.git` is recognised is not done until `node test/guarantee/run.ts discovery` is clean.
- A word added to the grammar of a message (`GIT_WRITES_A_MESSAGE`) is one seen to open no editor, with `EDITOR=vi` under strace.
- A pattern of a rule is matched by `glob.ts`, never by a regular expression made from it; a regular expression run on text a project writes reads each character a bounded number of times.
- A file of pi's is parsed through `json-file.ts` (`parsedAsPi`), with the comments pi takes off the file of its models.
- A layout of the git family that cannot be built fails the family; `--only` selects layouts by a part of their name.
- A change to the classifier's call, or to anything a real provider may answer otherwise than the scripted one, is run through `task test:real`; what the real one requires becomes a term of the scripted judge (`test/fixtures/fake-provider.ts`).
- A lot that changes what a shell line is asked about runs `task test:e2e` before it is committed, and holds the lines people write to "allowed" in `test/unasked-lines.test.ts`, with the rules a new installation has.
- Which words bash reads a pattern in is `mayHoldAPattern` of `paths.ts`, nowhere a list of characters: its test compares it with both bash on every short word.
- A program the session or pi starts by name is looked up in `search-path.ts`, nowhere else, with the PATH the engine is given in its environment object: the engine never reads the PATH of its own process. A lookup added there is held against the program that does it (bash in and out of its POSIX mode, execvp, pi's own function) on generated layouts; a name added to the tables is one `test/search-path.test.ts` sorts into "bash runs it by itself" or not.
- A name of the tables that some machine holds as a script joins `STARTED_BY_A_SCRIPT_OF_THE_TABLES` with the names that script starts: `test/search-path.test.ts` fails on a machine that holds one that is not listed.
- What counts as a program of the project is said in one place, `isOfTheWorkspace`: by the folder a name stands in, then by the file reached. What a line may start beyond what it starts for certain is asked of lines that are not of programs of the tables alone (`mayStartInTheWorkspace`). A name the tables do not describe is looked up only where the PATH holds a place the session writes unasked (`leadsToAnOpenPlace`).
- A run of the tests goes through `task` or `node scripts/scratch.mjs <command>`.
- After each lot, before its commit: `stale.mjs` reports no mutation without its line.
- A change to what a shell line is asked about runs `test/everyday-lines.test.ts`, the families it touches in full and `task test:e2e` before its commit; a line it makes ordinary is added to `test/fixtures/everyday-lines.ts`.
- A folder is listed by the bytes of its names (`shared/folder-entries.ts`): a name that is no text is one the answer depends on.
- A pattern run on text someone else writes (a page, a rule, a result) is timed at several sizes: growth, not one point.
- A script that removes holds what it removes by a descriptor from the moment it makes it, and walks by descriptors that follow no link (`scripts/scratch.mjs`); a change to it runs `test/scratch.test.ts` and its mutations.
- A change to what a path through /proc means is held for both openers, pi itself and a program of a line, in `test/paths.test.ts`.
- A built-in rule that must hold above the project is written from the root of the file system (`/**/name`): one written `**/name` is read from the root a path is in.
- A key of a program git starts by itself (git-lfs) joins `INERT` only if that program was seen to write it or to take it from a file of the project, by a run.
- An option of a git subcommand that starts a program is read by the grammar of that subcommand (`asksGitToSign`), never by a spelling.
- A change to the tokenizer is timed against the commit before: one piece repeated at several sizes, each in a process of its own; and compared with bash 5.2 and 5.3 on generated scripts (`test/guarantee/words.guarantee.ts`).
- A family added to `test/guarantee/check.ts` gets its line in `test/guarantee/readonly.guarantee.ts`, or the sample of the suite does not hold it.
- A lot fixed by an agent is copied once its mutation runner has ended; a copy taken earlier is checked with `planted.mjs` and compared with the agent's final files.
- The gate, and any mutation that needs the guarantee suite, run with nothing else on the machine.
- A mutation that names a file of `test/guarantee/` runs the one test its `expect` names: a test added there is independent of the ones before it, and its mutation costs what that test costs.
- A mutation of `scripts/scratch.mjs` is run inside the confinement, on a copy of the tree (`.scratch/rva10/final/mut-tree`, `confined.sh … node mut-tree/scripts/mutate.mjs --names …`): a mutant of a script that removes is not run with the user's rights.
- The fixes of a round are reviewed before its merge, and what the round costs is measured as a whole on lines no lot wrote (`.scratch/rva10/final/cost/compare.ts` judges the same lines with two trees).
- For a rule on a path a text is read as a script only where a shell is handed it for certain (`scriptsHandedToAShell`); a wider reading belongs to the rules on commands, which ask. A text bash itself may evaluate late is read by `evaluatedLate`, asked about and never refused; a builtin joins `BUILTINS_GIVEN_A_COMMAND_LINE` only as `help` writes it and once a bash was seen to run its command (`test/late-texts.test.ts`).
- A question asked of the disk about a path that may hold a name that is no text is asked with that in mind: the text is not the name (`isThereAlong`).
- A test or a script starts its pi with what `piStart` of `test/pi-under-test.ts` gives (the program, its arguments, or the same as one line of a shell), never by a name the PATH resolves and never by a path of its own. The run holds the first: `scripts/scratch.mjs` puts a decoy for the name `pi` first on the PATH of every run and ends the run with status 3 when it was started. `task check` does not hold the second: the pinned pi started as node on its entry, by npm's link or by npx passes every check there. `task check:standalone` does: it runs where the programs of pi's package are a decoy, and fails when one was started (`scripts/standalone-gate.mjs`); a test of `bin/pi` itself reads `PINNED_PI_OUT_OF_REACH` and leaves to `task check` what starts that pi. The reading of the sources and of the Taskfile in `test/pi-under-test.test.ts` is an early warning, with the forms it does not see listed there. An end-to-end test hands the package to a pi from `PACKAGE_ROOT`, and proves which package a pi loaded against `packageUnderTest(env)`; the egress script and the sessions against a real model make their agent directory with `scripts/apply.ts`, which lists the checkout it is in.
- A start added to the end-to-end harness gets its line in `test/fixtures/sessions-of-the-suite.ts`, and the launcher of `test/e2e/pi-under-test.e2e.ts` must see it.
- A test that runs pi's own grep or find imports pi through `test/fixtures/pi-package.ts`, before anything else that loads pi: the programs those tools start are then the PATH's.
- `bin/pi` uses only what a CommonJS and an ES module both have, sets nothing, reads nothing from the environment and stays the script of the process: its tests run it both ways, through links, and as node on it, which is how a subagent is started.
- A task names the checkout through `{{.PI}}` or another variable made with `shellQuote`: `{{.ROOT_DIR}}` written in a command line is text the shell expands.
- A check that counts what a pi does counts for a pi that came up, and says so when it did not (`scripts/egress.mjs`: still running on its terminal with its interface drawn, an RPC command answered when bare).
- A program added to `devbox.json` that the engine's read-only table names is one the guarantee families must run again.
- A program of the tables that starts names by itself joins `STARTS_BY_ITSELF` (`engine.ts`) with a reader in `started-by-itself.ts` and, where the program goes elsewhere before it starts anything, the places it works from (`worksFrom`; git's is `workedFrom` of `git-repository.ts`); no key that names a program is listed there, and a name written down (a default of the program) is one a decoy test sees the program start.
- What git and rg inherit is read from `env.environment` (`homeOfPrograms` for the home git reads), never from the engine's own process. What bash itself reads (OLDPWD, CDPATH, BASHOPTS, SHELLOPTS, GLOBIGNORE, POSIXLY_CORRECT) is read from the engine's own process and directory at the call: a test or a family that judges for another environment puts it in place around each decision, as `decided()` of `test/guarantee/started.ts` does, and hands `searchPath` and `environment` as `build()` does there, with the entries that may lead into the workspace looked for once, when the case is built (`searchPath.inside`). `test/guarantee-harness.test.ts` holds a case against the real extension: a change to what `index.ts` hands the engine is made in `build()` too.
- A key of git's configuration is called inert for a line that only reads once `node test/guarantee/run.ts keys` has run it, alone in the user's file.
- A key that makes git run a script of its own joins `RUNS_A_SCRIPT_OF_GIT` with the name of the script: what the script starts is read from its text where git keeps its programs, never listed. Which hooks a line that only reads triggers is `hookOfARead` of `git-repository.ts`, for every folder of hooks, whoever names it: a name joins `HOOKS_OF_A_READ` only when the run of `test/git-repository.test.ts` sees the real git start it.
- A regular expression that ends with `+$` and is run on text someone else writes reads a run from each of its places: trim with a loop (`withoutGitBlanks`, `withoutClosingLineEnds`).
- A reader of the order of a line asks `behindAChange` of `factsOf`, and nothing else; a construct of bash that moves a command in time gets its run in the tokenizer (`again`, `jobs`, `bodies`, a block for a here-document or for the commands of a redirection target) and its line in `CONSTRUCTS` of `test/guarantee/order.guarantee.ts`; a program that runs its command again or returns before it has ended joins `RUNS_AGAIN` or `RETURNS_EARLY` and gets its way in `AS_A_WRAPPER` there.
- A place the session keeps is followed by `placeOf` of `paths.ts`, which gives the links on the way and the path spelled through each of them (`through`): a new kept place goes through it. A file a program the session starts reads for what to start by itself joins `programConfigurations` (`configurationsOfPrograms` of `index.ts`, the candidates from `configurationCandidates`), with what it is as it is said to the user.
- What counts as a program of the project is said in one place, `isOfTheWorkspace`, the user's own folders of a home session included (`usersOwnFolders`).
- A check of `decide()` on what a call changes judges `written`, never `candidates`; a tool is said to change a place, a shell line that it may.
- A line that became ordinary in a layout where the session's programs lie in its workspace is held in the three layouts of `test/everyday-lines.test.ts`.
- A test that gives a session a PATH of its own makes it with `pathBehindTheDecoy` of `test/e2e/harness.ts`, which keeps the decoy of the run in front of the test's folders: pi puts `<agent directory>/bin` in front of the PATH of every line, and a sandbox holds no program there.
- The egress check counts what leaves by the calls that connect or send, under strace, not by what reaches a proxy alone; each start has a proxy and a trace of its own and is over when every process it left has ended; what it does not see is said in its output (`scripts/egress.mjs`, `scripts/egress-trace.mjs`). A start is told to end through the group of strace, and is over when strace's outputs close; what is left after as long again is killed with strace (`--kill-on-exit`).
- The `expect` of a mutation names a test: not a suite, not a file. A mutation whose test is skipped on a machine, or marked todo, is refused there before anything is mutated. The mutations around a change are run again, not only the ones the change wrote.
- A verdict on a program that was started goes through `projectStarts` of `test/guarantee/observe.ts`: a name is no proof of whose file it is, and a name through /proc is its process's own and counts as a start of the project. A family that is green only where the engine is right keeps a test that it sees (`--control`).
- A line of `started` or `keys` whose first run never ends is counted (`unjudged`); the number a family is known to hold is `neverEnd` in `FAMILIES` of `test/guarantee/check.ts`, with the lines that make it: a run that counts more ends with status 4.
- Which operand a copy, a move or a link writes is asked of `transferRead`, by every reader, and the order of a pattern's names is read nowhere; an option joins `TRANSFER_OPTIONS` as `test/transfer-grammar.test.ts` sees the installed program take it.
- A builtin joins `BUILTINS_THAT_CHANGE_NO_FILE` or `BUILTINS_THAT_START_NOTHING` once both bash were seen to run it so (`test/changes-no-file.test.ts`, `test/looked-up-names.test.ts`). One joins the first with its lines in that test, and only if it changes neither the program a name runs nor what a pattern stands for: `hash`, `alias`, `enable`, `set` and `shopt` stay out, each with the run that shows why.
- What a decision costs is counted where it can be: the looks at the disk, by `test/fixtures/git-decisions.ts` in a process of its own; a time stays only for the work that looks at nothing, and a list whose length someone else chooses is never spread into a call.
- A finding is replayed against main, the tree before the fixes and the tree of the fixes, and dated, before its fix is decided; the fix its reviewer proposes is attacked like a finding.
- Lots written apart are applied one by one: types, the unit tests and the check for mutations without their line run on the merged tree before each commit, and the full mutation pass runs on the tree of them all.
- A sentence of a guide that states an answer of the engine has a probe that builds the layout as a session has it (the entries of the PATH looked for once, the files of configuration listed, the rules a new installation has with the built-in one) and calls `decide()` in the modes it names; the reason is quoted as the probe prints it.
- A change to what bash takes a word in front of a redirection for is held against both bash on the words of `test/fixtures/redirection-variables.ts` (`test/late-texts.test.ts` and `test/guarantee/words.guarantee.ts`).
- A command joins the ones whose words are data to bash (`handsItsWordsToAProgram`) only by a run in both bash with a mark in each of its positions; after a change to `evaluatedLate`, the line files of the lots `late` and `subscript` are replayed on both trees (`.scratch/selfcontained/attack3/final/fix/subscript/moved.ts`) and every line that got looser is run.
- A new source of places in `factsOf` says whether its words are operands a program this reads is handed (`handedAsOperands`, `transferRead`, `wordsOnlyRead`, a pattern) or marks them `supposed`: a rule on a path refuses the first, and asks about the second where only a folder to be made brings it under the rule (`bashPathRule`).
- A change to where the commands of a substitution stand in the order of a line runs the test "is claimed for the expansions of one command" of `test/guarantee/order.guarantee.ts`; a form bash expands otherwise than in the order written joins `ASSIGNMENTS`, `COMPOUNDS` or the pieces there.
- A mutation that survives is replayed on lines with the mutant planted in a copy of the tree: the lines whose answer moves go into the guard's test; where none moves the guard goes with its mutation and what answers in its place is named; where the mutant answers better, that is a finding.
- Where an `ln` makes its links is `linkPlaces` of `engine.ts`, nowhere else: a spelling added there gets its line in `test/link-entries.test.ts`, which runs it with the installed `ln`.
- Which folders are above the files of a rule is `isAboveRule` of `rules.ts`, and which folders a pattern reads is `belowBeginnings`, nowhere else: a change to either runs `test/above-rule.test.ts`, which holds each shape of pattern against both bash, and its cost is measured on a folder that only shares a name with the rule (`src/agent` under the rule on `agent/auth.json`) and with the named paths `index.ts` writes (`.scratch/selfcontained/attack3/final/fix/links/resume/named-compare.ts`).
- A file of this package that starts pi joins `LAUNCHERS_OF_THIS_PACKAGE` (`engine.ts`); a program that asks whether node runs it gets its line in `test/entry-points.test.ts`; a command of the carrier's own joins `ownCommands` (`carrier/main.go`).
- The one reader of a file has no exception: `git-repository.ts` and `team.ts` read through `readRegularBytes` too, and `test/named-code.test.ts` allows no other opener; the launchers of `bin/` read by a descriptor of their own, in units of 4096, up to a bound they state (`LARGEST_MANIFEST`, `LARGEST_TABLE`), which that test holds too.
- Which files a line may start or hand an interpreter, for the recogniser of this package's launchers, is taken from the readers of the rules on paths (`locations`, `runByXargs`, `throughLinks`); no list of starting points is read for it (a folder's `package.json` is, for a word that reaches a launcher's name). A cut of a reader behind a program that runs another is only for `WRAPPER_GRAMMARS`: a program joins it with its grammar and its lines in the cut test of `test/grammar-parity.test.ts`, run against the installed program.
- A module of the page is a route of `PAGE` in `gui/server.ts`, imported by that path (`/dom.js`), and makes elements and sets attributes through `gui/page/dom.js` alone, whose table names every tag and attribute the page uses: `test/gui-page.test.ts` walks the import graph against `PAGE` and reads the sources. A test of the page loads it through `test/fixtures/gui-page.ts`, never by evaluating a file.
- A record type the page draws joins `FORWARDED` of `gui/server.ts`. What a page must find after it reconnects, past the 1000 kept records, is held in `ThreadState` of `gui/thread-state.ts`, bounded, each bound tested at several sizes: the snapshot that carries it, the pending questions and the preview stays under `SNAPSHOT_LIMIT`, which the snapshot test of `test/gui-limits.test.ts` holds, and a part added to the snapshot is bounded with it.
- A mutation of code that removes (`gui/private-removal.ts`, `holdFolder` of `extensions/shared/regular-file.ts`, the private folders of `gui/folders.ts`) runs only in a confinement, on a copy of the tree (bwrap, the file system read-only but that copy, an empty home, a private `/tmp`, no network); a battery on the merged tree leaves those mutations out.
- Every `startGui(` of the tests names an `env` of the test's own, whose home and agent directory are throwaway: `test/gui-server.test.ts` reads the tests and fails for one that does not.
- A route of the GUI joins the closed census of `test/gui-server.test.ts`, which reads `gui/server.ts`: an exact path, no prefix of an address read, no directory listed.
- A field of the GUI's API across folders joins `test/fixtures/gui-l9a-api.ts` first: the server's answers are checked against it, and the page's tests are fed its examples.
- A text the page draws is a key of the catalogs, in both languages (`gui/page/en.js`, `gui/page/fr.js`, drawn by `t()` of `gui/page/words.js`): `test/gui-words.test.ts` fails for a key in one alone, for a key no module asks for, and for words written in a module of the page.
- A text the GUI server or the desktop proxy makes for the page is a code: its name and parameter names
  in `CODES` of `gui/said.ts`, how the page draws it in `gui/page/said.js`, the one place that does;
  `test/gui-said.test.ts` holds both lists equal and every code the proxy refuses with. Text someone
  else wrote (a path, a name the user gave, what a model wrote) is a parameter, drawn as written.
- A shortcut of the page (a key that acts from anywhere, or the composer's own) is an entry of
  `SHORTCUTS` of `gui/page/keys.js` (its keys and what it does as keys of the catalogs, its
  `matches`), which the window's capture handler and the composer (`isShortcut`) read and the
  settings' « Raccourcis clavier » draws; the keys that move in a list or a field (the tree's arrows,
  the mentions' list, the settings' Tab and arrows) stay their element's.
- A cost bound or ratio of a test's own thread is measured with `test/fixtures/thread-time.ts`
  (`threadTimeOf`, `leastThreadTimeOf`), never the wall clock; the wall clock stays for waits and for
  work another process or thread does, each said where it is used.
- A guard of the desktop's window (what `desktop/main.go` and `desktop/app.go` wire, the page in
  WebKit, the window against the shortcut the package installs) gets a fact in a scenario of
  `scripts/desktop-smoke/scenarios.sh`, seen red on a defect of its own planted in a copy, the file
  restored by sha256 and the run green again; a guard of the core gets a Go test and a mutation in
  `test/mutations-desktop.mjs`.
- What the carrier and the desktop both need lives in `carrier/instance`, moved there, never copied:
  a symbol of the carrier's `package main` the desktop needs moves with its tests, and its mutations
  are re-pointed with their `expect` unchanged.
- A provider is written through `extensions/shared/provider-store.ts` (`saveProvider`, `removeProvider`, with the revision `readModels` gave), and a profile through `extensions/shared/profiles.ts` (`changeProfiles` and its helpers): nothing else writes models.json, auth.json or profiles.json; a file of the agent directory pi locks is locked through `pi-lock.ts`. A key is stored escaped (`literalKey`), never as pi would expand or run it, and a test reads it back through pi's own resolution.
- A credential store of another tool joins `credentialStoreRules` of `extensions/permissions/index.ts` with the path read in that tool's pinned source under `.repos/`, by its name from the root and where its variable moves it, and a case in `test/shipped-defaults.test.ts`.
- The data root and the runtime folder are read in TypeScript through `extensions/shared/data-root.ts`
  alone; a change to it or to the carrier's `DataRoot` runs `test/data-root.test.ts`.
- A change to `scripts/deb.mjs` or `debian/` runs `task test:deb` with both binaries built (`task
  standalone`, `task desktop`) and the mutations of those files (`test/mutations-l9b-package.mjs`, the
  L8 ones of `test/mutations-gui-l8.mjs`); a tool of the machine the package is read with is named
  by its path with `PATH=/usr/bin:/bin` (devbox's `ldd` and `readelf` read nix's libraries).
- A mutation whose `expect` names a test of a strict E2E file is a mutation of a source the sealed
  runtime carries: it is judged only by a runtime built again with the mutant planted (payload and
  strict binary), the test run and the source restored. The runner alone plants the source and
  leaves a built binary as it was, and says "survived" where nothing was judged.


## Confined LSP integration — 6 December 2026

Strict Linux amd64 sessions carry authenticated TypeScript 7.0.2, Pyright 1.1.407
and gopls 0.21.1 with the Go 1.26 SDK. A session-owned bounded source index streams
file discovery and projects the target, local literal imports and explicit includes.
The six actual protocol operations include workspace symbols, scoped to the listed
projection. Neither references nor workspace symbols imply a whole-monorepo graph.
Source permissions are checked before pinned reads and before publication, including
bypass mode. The service runs with fixed quotas, read-only inputs, no network,
credentials, broker access or executable project configuration. There is no
unconstrained fallback. See `docs/confined-lsp.md` for limits and remaining work.

The bootstrap holds its sealed runtime archive on descriptor 3 in its private PID
namespace. Controllers reopen only `/proc/1/fd/3`, verify the pinned descriptor and
kernel seals, and share the backing. Do not reintroduce a copy into the host mount
or each controller: the real two-launch GUI scenario exceeded its 4 GiB outer
budget before this correction. Worker namespaces do not expose the host bootstrap.
The mounted runtime stays read-only. Native admission precedes runtime preparation;
failed preparations retain bounded reservations for explicit inspection/release.

The native owner distinguishes application exit status from reap/cleanup errors;
never delete snapshots on uncertain cleanup. Cancellation has a bounded grace
period and poisons reuse when settlement is uncertain. Real diagnostics require a
completed pull response, not the first pushed notification. All three pinned servers
have exercised every supported protocol operation. The immutable public launch and
strict GUI/profile/codemode/subagent scenarios pass with the shared archive. The
201 affected mutations and seven GLM reviews are complete. Full-wave qualification
passed in two bounded stages with unchanged source/binary hashes: 3,125 unit passes
(five explicit skips), all 48 samples, all 14 exhaustive families without a violation,
and 344 E2E passes (nine launcher-inapplicable skips). The twelve known nonterminating
guarantee cases remain unjudged. Both exact owned scopes are collected. See the
current entries in `docs/hardening-evidence.md` and `docs/hardening-cumulative-review.md`
for evidence and limits. R1 remains inactive and excluded from review.

Prior-lot parallel E2E timing failures and their successful isolated replay remain
recorded separately. The historical load-dependent No API key response has no proven
root cause. Do not equate any of these results with complete Claude Code parity.


## Durable Ultracode messaging — 11 December 2026

The managed team records bounded delivery observations before publishing mailbox
wake-ups. The journal holds bodies; mailboxes carry references. Root-attached actor
identities and current grants authorize each offer and receipt. No lease is persisted,
and a managed send never falls back to the ordinary live mailbox after an await.
Broadcast reservation is atomic across recipients. The cumulative ledger retains at
most 128 deliveries; one body occupies at most 4096 encoded JSON bytes.

An offer is recorded before its body leaves the root and is single-use. A correlated
recipient runtime message-end acknowledges receipt, not transcript persistence,
model processing, completion or exactly-once effects. Interrupted unacknowledged
offers become unknown observations. Restore starts no delivery or process. Explicit
resend creates a new coordinator message and ID under current permissions and budgets;
old uncertain effects must be inspected separately. R1 remains inactive.

The budgeted team_messages tool gives participants their own sent/received view;
recipient bodies become readable only after receipt. The coordinator and sender can
inspect previews without creating a receipt. CLI/GUI inspection, confirmed cancellation
and confirmed resend share the same journal operations. See docs/ultracode-messages.md
for commands and limits. Its branch-navigation availability limitation is addressed by
the separate UDM-NAV lot below, without clearing genuine recording or shutdown failures. This lot is included in the coordinated integration wave. The complete standalone
gate and focused corrections are distinguished in docs/integration-udm-wave.md and
docs/hardening-evidence.md; installed acceptance is recorded separately.

## UDM-NAV — 11 December 2026

Conversation-tree detachment drains the outgoing attempt without poisoning the journal
guard. Only the exact winning selection restores admission; late same-UUID callbacks,
stale starts/resumes, results and permissions cannot transfer to the new branch.
Real journal/shutdown failures remain latched. Text input during restoration is refused
before persistence with a warning; internal custom turns wait for the full tree hook
before aborting. Restoration starts and replays nothing. R1 remains inactive.

Types, 128 Ultracode units, 10 language tests, eight focused immutable navigation
scenarios and four complete E2E files (75 passes, one launcher-inapplicable skip) pass.
All 105 affected mutations are killed; 6,284 non-R1 anchors are unique. Sol reviewed the
product, corrections and evidence; the proof collector passes 22 calibration cases.
See docs/ultracode-navigation.md and docs/hardening-evidence.md for exact boundaries.
This lot is integrated with the provider, strict CLI and LSP lots. The complete
standalone wave gate passes; docs/integration-udm-wave.md records the provenance,
limits and separate local-installation acceptance. Nothing is pushed; R1 remains inactive.

## Strict diagnostics, headless results, TypeScript aliases, edit previews, provider faults — 11–12 December 2026

Three lots written by Claude in work trees of their own while Codex qualified UDM, then
integrated by Codex over UDM/NAV (`09e5bd4` provider faults, `2cfe6c6` strict CLI,
`59a83c1` LSP) and qualified in the wave gate of docs/integration-udm-wave.md. Their files
are in the layout above; the contracts users meet are in both guides, docs/headless.md,
docs/public-sandbox.md, docs/confined-lsp.md and docs/model-qualification.md.

- SAFE-1: a strict launch and `sepia self strict check` share the same preflight
  refusals; a preflight refusal stays status 78 and names its code.
  The check decides nothing a launch alone decides (the runtime archive's authentication, a
  cgroup, the deployment's full schema): those are skips, not passes.
- AUTO-1: the authenticated host appends one `sepia_result` trailer to recognized
  strict print invocations. A worker can already have emitted a same-named record,
  which is treated as forged/incomplete; a pre-bootstrap refusal can precede any trailer.
  The result describes a worker-writable stream, not a security verdict. SIGTERM ends
  such a session with 143. The integration review found
  two defects of the lot, each red on the imported code before its fix: an answer of an
  earlier attempt carried into a later attempt with none, and an attempt settled as aborted
  reported as completed.
- EDIT-1 and NAV-1: a preview revalidates under the live read policy and writes nothing;
  apply stays non-atomic, with no rollback (that is UNDO). Aliases resolve inside the
  workspace only: no package, no `node_modules`, no type resolution from dependencies. A
  relative import through a file was an `ENOTDIR` thrown from the index on main before this
  lot; such a candidate is now missing.
- MODEL-1: the synthetic faults qualify pi's handling of a provider, not a model; no live
  provider run is claimed by this wave. A blocked scenario says nothing of the model, and a
  run that holds one is no pass.

Per lot, before integration: C 17 mutations killed and its E2E 33/33; A 75 mutations killed
on the checkout's sources, plus eight strict-binary mutations run and killed among
the wave's 16 runtime entries (confirmed by the retained public-go-runtime and host-runtime
receipts); B 75 mutations killed. Their native, strict-binary and gate checks are the wave's.

This records the delivered wave, not a clean bill for later reviews. The subsequent GLM
review found LSP policy/search-cost issues and provider-result qualification issues;
Claude owns the follow-up fixes on claude/fix-lsp and claude/fix-provider. They still
require their own review and the next coordinated integration gate.


## Task directory observations (GIT1) — 12 December 2026

The operator can attach an existing project-relative directory to a pending task
while the workflow is stopped, then inspect its metadata after restart. Confirmation
rechecks branch/run/permission/directory state; the journal precedes acknowledgement.
At most16 selections, no overlapping declared paths, no symlink traversal. The team
sees a historical path only; root/target device-inode observations stay in the journal.
No automatic rebind, Git creation, file edit, delegate cwd/authority change or R1.
Device/inode reuse and external writers remain outside this bounded observation.

Checkout types,450distinct units (one historical devbox skip) and29E2E cases pass.
Sol source review has no high/critical issue;all196affected mutation entries pass.
The subsequent immutable-runtime and full-wave qualification is recorded below;
main and installation are unchanged. See docs/ultracode-workspaces.md.

## GIT1 composed qualification — 12 December 2026

`codex/integration-git1` combines GIT1 and the first signed provider/LSP corrections.
Jo authorized the LSP takeover; signed `525a612` corrects preview/apply target identity,
semantic projection work bounds, linked ancestry and held-config cache reuse (F1/F2/F3/F6).
All 113 distinct affected mutations were killed. Sol's source/proof review has no remaining
high/critical finding in that scope. Claude acknowledged this reference and withdrew his
uncommitted overlapping LSP lot. Provider findings F4/F5/F7 remain with his separate lot.

The first immutable GIT1 persistence witness has an exact red/green check in a rebuilt
capsule. Native assertions on the corrected runtime are covered across retained stages;
an initial Go-owner closure refusal remains unexplained and its failed receipt is retained.
The bounded six-action diagnostic and subsequent original-case repeat passed unchanged.

Full-wave qualification is complete across retained stages: types, carrier/desktop Go,
3,514 unit passes plus one devbox skip, 48 sampled guarantees, 14 full families and 419 E2E passes
plus nine standalone exclusions. All 31 E2E files are covered. The first global control stopped
with status 75 when the disk sampler lost headroom during terminal scratch cleanup; no
assertion failure was reported. It is not credited as an uninterrupted pass. The original
outer decoy journal was attested empty after teardown. Terminal and Ultracode then ran in
separate group lifetimes, plus the two remaining files: 41 segments, 53 distinct passes,
exact title unions and a separate decoy, with all assertions and limits unchanged.

The 14 families reported zero observed violations, 215 reported timeout entries and 12 known
unjudged cases, which remain unjudged. The six artifacts and 28,958 LSP entries/modes were
rechecked before and after the remainder. Sources and modes stayed unchanged. Sol found
no material discrepancy in the final receipts and proof links. The owner is stopped,
its disposable copy and admission lock were descriptor-cleaned, and release was signalled
directly to Claude. Compact evidence remains; see `docs/integration-git1.md` for limits.
No main/install advance, push, automatic replay, R1 or GIT2 activation occurred.

## Coordinated provider/LSP follow-up — 13 December 2026

Signed `e8f4212` integrates Claude's F4/F5/F7 corrections with the subsequent reviewed fixes:
bind verdicts to a unique completed saved session and its canonical project, use recorded
API provenance for refusal classification, and validate each synthetic provider envelope.
A canonical Codex raw error phrase can still label failed as blocked, never held; no live
provider call is claimed. Claude's bounded review stopped at its announced deadline, and
its unfinished strict-broker experiment remains an open qualification question.

Signed `99c01ed` bounds distinct LSP probes and persisted restore work. Signed `8467991`
keeps existing CSS/JSON assets outside source admission while preserving source fallbacks,
relative budgets and live permissions. Oversized roots still refuse the complete catalogue;
latency contracts and internal filesystem-error normalization remain deferred.

Focused provider mutations kill 106 named entries for 105 distinct injections; LSP affected
mutations cover 77 distinct entries across 75+2 and 41 across 40+1 retained stages. Earlier
failed witnesses remain recorded. The fresh immutable runtime passes native LSP and strict
public CLI/GUI acceptance, including CLI semantic-catalogue persistence, plus all 33
provider-fault E2E cases without skips.

The final standalone gate passes uninterrupted: types/Go, 3,557 unit passes and one Devbox
skip, 48 sampled guarantees, 14 full families and 419 E2E passes with nine known exclusions.
Its 218 reported timeout entries include 12 known unjudged cases, which remain unjudged.
All 39 terminal/Ultracode groups have their exact expected title unions. Six artifacts and
28,958 LSP entries/modes match before/after; source bytes and modes remain unchanged.
Sol independently checked the receipts, logs, binding and resource evidence without probes.

The owner has stopped successfully; its candidate was cleaned through held descriptors
and its admission lock removed. Release was signalled directly to Claude. Compact evidence remains. See
`docs/integration-git1.md` for limits, the initial export-path correction and cleanup proofs.
The integration branch remains unmerged; main and installation did not advance. No push,
automatic replay, R1 or GIT2 activation occurred.

## Declared LSP omissions and native shard failures — 13–15 December 2026

The strict semantic catalog publishes with declared omissions (Jo, 13 December): a root
whose projection passes its bounds, meets an entry it cannot read or list, or a source
that is not UTF-8 is left out with a reason of a closed set; the completed `index`
answer carries `partial`, `omitted` and the first 64 `omissions`, and a query on an
omitted file answers `notIndexed`. An omitted root records no symbols and no
dependencies. A lease omission is never persisted; where the native view cannot attest
what it is asked about, the host steps aside (`{available:false}`) and the worker
builds its own catalog. A symbol batch whose native session failed by itself, before it
completed (the host's 30 s limit, or the owner ending or breaking its pipes and exiting
0 or with its plain refusal 78), leaves every root of the batch out as the transient
`native-failure`: never reused, stored or handed to a worker, asked again at every
refresh. A catalog with such a failure and no indexed root is refused, at refresh and at
restore. A symbol name above 512 characters is `projection-too-large`; discovery above
100,000 entries or 8 MiB of names and a catalog above 64 MiB stay written limits (Jo's
"mix 2+2", 14 December). Accepted by Jo by name: a checkpoint handed straight to
`MonorepoIndex.restore` in memory keeps a lease omission until the next refresh (no
product path does so). The owner's real exit contract (status 0 when its worker was
reaped and cleaned, whatever the language server did) was read from the Go code and its
unit test, then held by that test against the real owner in the wave's native acceptance.
See `docs/confined-lsp.md`, "Declared omissions".

The lots went through rounds of confined adversarial review (GLM 5.4 through
opencode-go, variant max); the last, a bounded round on the final fix, found no high.
Every finding was replayed before its fix, and each fix has a test seen red and its
mutations killed. Integrated over GIT2-C on `claude/integration-wave`: Codex's five
commits unchanged, these six replayed on top (the same tree as a three-way merge of the
two lines). Codex's controller qualified `1714266` (native acceptance, 295 affected
mutations, the full standalone gate as a composite of three runs) and Claude recomputed its
evidence; main was fast-forwarded to it. See `docs/integration-lsp-git2c.md`.

## Strict print resumes a GUI transcript (SAFE/AUTO-2) — 19 December 2026

The strict print invocation `--mode json -p --session <file>` and its `sepia_result` record took a
UUID basename alone: a transcript the strict GUI created (the time, then a name nothing else has)
could be resumed by no script and was named by no record, the cross-surface gap the backlog noted
on 13 December. Both read now the one grammar of a transcript's name (`sessionBasename`, exported
by `gui/session-paths.ts`), the one `self memory` and `self tasks --session` read. A resumed
session keeps the model and the profile it was bound to when it was created (`prepare` of
`supervisor/product-models.ts` returns the binding a session already has), and the record names
the GUI's file. The name of a GUI session's file is read in that session: the picker's **Project
memory** says `This session is strict/<file>.jsonl`. See `docs/headless.md`, "Resuming a session".

A session named is resumed, never made. pi opens a path that is not there as a new session, so
since the strict print exists `--session <absent>` made a transcript under that name and spent a
call, by a UUID as by the names the GUI gives. The host (`supervisor/cli-start.ts`) now refuses
one before anything is bound or started: the path must be one of the project's session directory
(the mapping) and stand there as a regular file; else one record,
`{"status":"refused","exit":78,"code":"SEPIA_CONTROLLER_ABSENT"}`, naming the file asked for, the
process ending with 78 and `SEPIA_CONTROLLER_ABSENT: …` on its error output
(`console.session.absent` of the page's catalogs). The controller looks again under the admission
it holds on the slot, before it allocates a runtime (`carrier/product/control_linux_amd64.go`:
`Resume` in the control packet, the transcript required in the slot's data directory through the
lease's descriptor, following no link; `ErrAbsent`, and unsafe words for a run that names no single
session): a release of the slot racing the host's look cannot turn the resume into a new session.
The two looks refuse the same way and answer for different things, the host's for no identity
bound before the refusal, the controller's for the look under the lock; a test holds each alone
(`test/session-controller.test.ts` by a `prepare` that must not be reached;
`test/e2e/public-start.e2e.ts` by the bytes of `session-model-bindings.json`, which the
integration build runs).

The lot is Claude's, coordinated with Codex on the pilot channel `iterion-sepia`, on main
`7851e3a`: `claude/safe-auto-2`, `c3a16fd` the change, `0cc59ea` and `9a1750c` the two strict
scenarios, `f05eefe` the shared documents, then Sol's review (relayed by Codex) answered by
`415e51a` (the refusal, the counters of a recall), `e1a0d89` (the controller's look), `121b64a`
(the path is the file looked for), `e7b824a` the witness of the refusal, the commit after them
these documents. Main, the installation and the push stay Jo's.

Two strict scenarios hold the resume. `test/e2e/public-start.e2e.ts`: the record names the GUI's
file, every byte the file held stands first, one user message and its answer are appended and no
kind of record that neither that transcript nor an ordinary print resume ever held, no second
file; four names that are no transcript's end with 78 by the bare refusal; two absent names, by a
GUI's shape and a UUID's, are refused as above, no file, no call, the registry of identities
unchanged. `test/e2e/memory.e2e.ts`: a GUI session that cites an excerpt under a topic and shares
it is resumed by the print; the header is the same line, the records of both kinds of memory as
many as before, the request holds two user messages whose first and last are the conversation's
prompts, each alone, with neither the marker of a recall nor the topic anywhere in the texts, the
memory of the resumed session still offers "Stop sharing", and its Project memory names the
session by its key. The terminal driver of that file takes the topic as a fourth argument and has
`shared` and `key` actions; the counters are `test/fixtures/resume-request.ts`, held by
`test/memory-resume-request.test.ts`.

Verified on `121b64a`, by a strict build from a disposable copy, each control in a delegated systemd
user unit, a private network namespace and a sandbox: `public-start.e2e.ts` 4/4 and
`memory.e2e.ts` 2/2 (the witness beside the scenario of MEM-C/D), the decoy journals empty; the two
mutations of `public-start.ts` that the strict E2E answers for killed by a runtime built again,
the test passing first on a clean runtime built again and the archive of the restored source the
first one. Before that, on `0cc59ea`: the same 4/4 and 2/2. At the last change to the code: types,
the 81 unit tests of nine files, the unit mutations of the ten modified sources (150 TypeScript,
30 Go; four Go mutations of the control file left out, their test needing a synthetic runtime
capsule). Left to the integration build, as agreed with Codex: the strict E2E with the assertion
on the registry of identities, the mutation of the host's look by a runtime built again (it
survived at 10:39 for the reason above), four session-bound mutations whose witnesses are other
E2E files, the global unit suite, the standalone gate, the desktop smoke, the package. The witness
of `memory.e2e.ts` was not seen red on a defect of the memory code.

What the way there taught:

- A mutation of a source the sealed runtime carries reaches a strict test only through a runtime
  built again. On the binary built before the mutant the mutations "survive" where nothing was
  judged: the runner plants the source and leaves the binary as it was. The recipe, its rerun by
  part and its removal of a base are under `.claude/worktrees/safe-auto-2/.scratch/safe-auto-2/`.
- Two looks that refuse the same way cover each other: with the controller's look in place the
  E2E cannot see the host's one taken out. Each guard is held by what it answers for alone.
- A unit test that names a session by a bare name did not see its caller, which names it by its
  path: every resume of the strict print was refused as absent until the strict run, and Sol,
  showed it. A test hands a function what its real caller hands it.
- A recall counted in the body of a request is never found: the marker ends by a line end, escaped
  there. Counters read the texts as the program sends them, and a witness holds them to a request
  that holds what they refuse.
- A digest typed by hand is wrong somewhere. Two runs of one night ended on the sha256 of the
  pinned Node program, recopied into a recipe with one character wrong in the second (proven) and
  most likely in the first (its text was overwritten); a wrong read of the disk was blamed first
  and retracted. A pin is read from its source (`Taskfile.yml`), and a check written a minute
  before is suspected before the machine.
- The strict packager adds to the payload tree (`libexec/typescript`, `pyright`, `gopls`), and the
  builder refuses the tree afterwards: a runtime built again drops the tree first, and what each
  build leaves beside it.
- In one `local` statement every word is expanded before any assignment takes effect: a log named
  from a variable assigned on the same line took the value of a loop's last helper, and three
  controls wrote over one log.
- `os.Root.Stat` refuses a link that leaves the root: a mutant that follows links is killed only by
  a link that leads inside. A mutant that does not compile is no kill, a Go test that skips is no
  witness, and a text another mutation already anchors (`report.body.equals(`) is written another
  way.
- The bytes allocated to a copy are watched every five seconds, between builds too; what the disk
  loses to other work is not that measure: a watchdog on "used since the start" stopped a run of
  five gigabytes for eight written elsewhere.
