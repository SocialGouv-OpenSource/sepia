# pi-claw

A [pi](https://pi.dev) package, and its installer, that make the pi coding agent behave like
Claude Code: permission modes with an automatic classifier, subagents, agent-to-agent
messaging, "ultracode" orchestration, a switch of provider inside a session, web tools, a
Playwright browser over MCP, and a pi that contacts nobody on its own.

Everything lives in this repository and is loaded from this checkout. The extensions run
inside pi, next to its credentials, so none of them comes from a third-party package.

> **Status.** A personal project, version 0.1.0, developed and reviewed on Linux against
> pi 1.5.2. It is not published to a registry. The user guide, [GUIDE.md](GUIDE.md), is in
> French, as are the dialogs; the code and everything a model reads are in English.

## What it adds to pi

| Feature | What it does | Where |
|---|---|---|
| Permission modes | `default`, `acceptEdits`, `plan`, `auto`, `bypass`; allow, ask and deny rules on tools, paths, shell commands and sites; a question that carries what it asks to approve | `extensions/permissions/` |
| Auto mode | the routine passes, a classifier model judges the rest and stops what is risky | `extensions/permissions/classifier.ts` |
| Subagents | `agent`, `send_message`, `list_agents`, `stop_agent`: children started as `pi --mode rpc`, each with a context of its own, under the session's permission mode, their questions shown to the user | `extensions/subagents/`, `agents/` |
| Ultracode | `/ultracode`: a method of orchestration for the session (explore in parallel, plan, build in slices, review adversarially, prove by tests) | `extensions/ultracode.ts` |
| Providers | `/provider` switches model or provider and keeps the history; `/provider add` declares a custom endpoint without ever writing a key | `extensions/providers.ts` |
| Exploration | pi's `grep`, `find` and `ls`, filtered by the deny rules; `web_fetch` and `web_search` under rules on sites; `/explore`, `/review` | `extensions/web/`, `prompts/` |
| Task list, questions | `todo`, `ask_user` | `extensions/todo.ts`, `extensions/ask-user.ts` |
| Browser | the `browser` agent drives Playwright over MCP | `config/mcp.json`, `agents/browser.md` |
| No egress | pi makes no connection of its own at an interactive start, and `task egress` counts what leaves: each start under `strace`, behind a proxy that lets nothing out | `extensions/offline.ts`, `scripts/egress.mjs` |

It also runs inside [pi-gui](https://github.com/minghinmatthewlam/pi-gui): the permission
dialog, a mode per thread, subagents.

## Quick start

Requirements: Linux and [devbox](https://www.jetify.com/devbox). pi comes with the repository:
`package.json` pins its version, `task setup` installs it under `node_modules`, and `bin/pi`
starts it.

```bash
devbox shell
```

```bash
task setup
```

```bash
task apply
```

```bash
task doctor
```

`task apply` merges the defaults of `config/` into the pi agent directory (`~/.pi/agent`). It
adds what is missing and never overwrites a value you changed, nor adds back what you removed
from a list that widens what the agent may do (an allow rule, a tool, an MCP server).
`task apply:dry` shows what it would change. `task doctor` prints the version of pi, the
packages it loads, the MCP servers and which providers have credentials.

Then start `pi` in a project and log in with `/login`. Logging in is your step: this
repository never handles a credential.

Which pi `pi` is:

| Where | What `pi` starts |
|---|---|
| in a devbox shell of this repository (`devbox shell`, `devbox run`) | `bin/pi`: the pi this repository pins, the one its tests run with, on devbox's node (`devbox.json` puts `bin/` first on the `PATH`) |
| anywhere else | whichever pi the `PATH` holds, if one is installed on the machine: for instance pi's own managed install (`~/.local/bin/pi`), at the version `pi update` gave it. Without one, there is no `pi` outside devbox |

Both read the same agent directory and load pi-claw from this checkout, so a pi installed on
the machine stays valid outside devbox; it may only be at another version than the one tested
here. `pi update` follows the same table: in a devbox shell it is the pi of the repository,
which asks pi.dev for the latest version and does not update itself (read in pi's code, not
run; its version is moved by `task pin`); outside, it updates the pi installed on the machine.

To have the pinned pi everywhere, put a symbolic link to `bin/pi` in a folder of the `PATH`
(`ln -s /path/to/pi-claw/bin/pi ~/bin/pi`). It has to be a symbolic link: `bin/pi` looks for
pi beside the place it really lies in, so a copy or a hard link would look above the folder
it was put in. It needs `node` 22.19 or later on the `PATH`. Until `task setup` has run,
`bin/pi` stops and says to run it.

`task` alone lists every command. `task dev` starts the pi of the repository with an agent
directory of its own under `.scratch/`, to try a change without touching `~/.pi`.
`task pin -- <version>` moves the repository to another version of pi, and
`task update:models` refreshes the model catalogs of the providers that have credentials
(with none, pi contacts nobody and still answers that the catalogs were refreshed).

## Permission modes

| Mode | Behaviour |
|---|---|
| `default` | reads are free; every edit and every command that changes something is asked about |
| `acceptEdits` | edits inside the project pass; other commands are asked about |
| `plan` | read-only; the agent presents a plan, you choose the mode of what follows |
| `auto` | the routine passes; a classifier model judges the rest |
| `bypass` | no question any more; only the deny rules remain |

`Shift+Tab` or `Alt+M` cycles through them, `/permissions` lists them, and
`pi --permission-mode <mode>` starts in one. The default is `default`; auto mode is an
opt-in. Rules live in `~/.pi/agent/claw/permissions.json`; a project may add deny and ask
rules of its own and can never allow anything.

A new installation denies the agent the usual homes of secrets (`.env`, private keys,
`~/.ssh`, cloud credentials, and pi's own `auth.json`).

**What this is, and is not.** These checks decide what needs your approval. They do not
confine the agent: this is not a sandbox, and a command you approve, or one that runs in
`bypass`, runs with your rights. What can be stated about a shell line that runs unasked is
stated as a property and tested as one (see below); what cannot be is written down as a
limit. Read "Limites à connaître" in [GUIDE.md](GUIDE.md) before relying on a deny rule in
`bypass`.

## How it is tested

```bash
task check
```

runs what a CI would: types, the unit tests, the guarantee tests, and end-to-end sessions.

| Layer | What it proves | Command |
|---|---|---|
| Unit tests | the pure logic: the decision engine, the analysis of a shell line, the rules, the mailbox, the merge | `task test` |
| Guarantee tests | the outcome, not the engine's opinion of it: lines generated from what defines each family (a program's own help, the characters bash gives a meaning to, repositories built against git) are run in the real bash under `strace`, in a hostile project, and judged on what was opened, written, started and printed | `task test:guarantee` (a sample), `task guarantee` (every line) |
| End-to-end sessions | real `pi` processes driven by a scripted model, in throwaway agent directories; some read pi's own screen under tmux | `task test:e2e` |
| Mutation check | each guard has a defect planted in its place, and a test of its own must fail on it | `task mutate` |
| Real model | seven sessions against a provider (not part of `check`; needs credentials in the environment and spends a little quota) | `task test:real` |
| Egress | which hosts pi contacts on its own at startup: none at an interactive start; pi.dev, three times, at a bare RPC start, which pi decides before any package loads | `task egress` |

The guarantee tests run generated commands, so they run inside a namespace that can write
nowhere but scratch space and has no network (`bwrap`); the runner refuses to start outside
it. `rg` and `fd` are devbox's own, pinned in `devbox.json`; `bwrap`, `strace`, `tmux` and
`git` come from the host. `task egress` needs `strace` (one that knows `--kill-on-exit`; 6.8
here) and `script`: without `strace` `scripts/egress.mjs` ends with a sentence and status 2
(`task egress` then ends with 201 and says `exit status 2`), never with a count
by the proxy alone. pi's own grep and find take a ripgrep and an fd from
`<agent directory>/bin` before the `PATH`'s, where pi downloads them when the `PATH` holds
none: the tests name an agent directory of their own before pi loads, so that they run
devbox's; a session of yours runs devbox's as long as your agent directory holds neither.

Every run of the tests also finds a decoy for the name `pi` first on its `PATH`, which
writes its start down and fails: the tests start the pi that `test/pi-under-test.ts` gives,
and a run in which `pi` was started by its name alone ends with status 3.

Every run of the tests gets a temporary directory of its own, removed when it ends
(`scripts/scratch.mjs`). Run the tests through `task`, never `node --test` by itself.

## How it was reviewed

The permission code has been through ten rounds of adversarial review: reviewers confined
to a namespace, told to break a stated guarantee and to prove each finding by execution;
each finding replayed before anything is changed, fixed at the level of its class, and held
by a test seen to fail and by a mutation. What each round found, what it taught and what it
left open is in [CLAUDE.md](CLAUDE.md), together with the decisions that are locked and the
pitfalls already paid for.

## Layout

| Path | Role |
|---|---|
| `extensions/permissions/` | modes, rules, the analysis of a shell line, the decision engine, the classifier |
| `extensions/subagents/` | the agent tools, the RPC runner, the team mailbox |
| `extensions/*.ts`, `extensions/web/` | `todo`, `ask_user`, `/ultracode`, `/provider`, the web tools, the offline switch |
| `extensions/shared/` | dialogs, modes, state shared between the extensions, the one reader of a file |
| `agents/`, `prompts/`, `skills/` | the built-in agent definitions, `/explore` and `/review`, the skill that lets the agent change this configuration with you |
| `config/` | the defaults `task apply` merges into the agent directory; `AGENTS.md` is pi's instructions |
| `scripts/` | the merge, the mutation runner, the egress check, the temporary directory of a test run |
| `test/` | unit tests, `guarantee/`, `e2e/`, `real/`, fixtures and the list of mutations |

## Documentation

| File | For | Language |
|---|---|---|
| [GUIDE.md](GUIDE.md) | using it: providers, modes and rules, subagents, what leaves the machine, maintenance, known limits | French |
| [CLAUDE.md](CLAUDE.md) | working on it: current state, locked decisions, what each review round taught, pitfalls, working rules | English |
| [skills/pi-claw/SKILL.md](skills/pi-claw/SKILL.md) | the agent itself: the map of this configuration | English |
| `Taskfile.yml` | every command, once | |

## License

MIT, as declared in `package.json`.
