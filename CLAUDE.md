# pi-claw

A pi package and its installer: makes [pi](https://pi.dev) behave like Claude Code. Permission
modes with an auto classifier, subagents over RPC, agent-to-agent messaging, ultracode
orchestration, provider switching, Playwright over MCP.

Commands live in `Taskfile.yml`; run `task` to list them. `devbox install && task` is enough to
get going. The user guide is `GUIDE.md` (French).

## Layout

| Path | Role |
|---|---|
| `extensions/permissions/` | modes, rules, bash analysis, decision engine, classifier |
| `extensions/subagents/` | `agent`, `send_message`, `list_agents`, `stop_agent`; RPC runner; team mailbox |
| `extensions/*.ts`, `extensions/web/` | `todo`, `ask_user`, `/ultracode`, `/provider`, `web_fetch`, `web_search` |
| `extensions/offline.ts`, `scripts/egress.mjs` | keeps pi from reaching out on its own at startup, and the check that shows it |
| `agents/` | built-in agent definitions |
| `config/` | defaults merged into the agent directory by `task apply` |
| `scripts/apply.ts` | the merge; `scripts/mutate.mjs` the mutation check |
| `test/*.test.ts` | unit tests of pure logic |
| `test/e2e/` | real `pi` processes driven by `test/fixtures/fake-provider.ts` |
| `.repos/pi` | pi's source at the installed tag, for reference only (gitignored) |

## State (2026-11-11)

- pi 1.5.2, managed install: `~/.pi/agent/install`, launcher `~/.local/bin/pi`.
- `task apply` has been run on `~/.pi/agent`. The package is loaded from this checkout.
- No provider is logged in yet. That is the user's step (`/login`).

Verified here: `task check` green (types, 566 unit tests, 96 real pi sessions); the 147
mutations of `test/mutations.mjs` killed (140 in one full pass, the 7 that came with the
pi-gui fixes each on its own); pi-claw run inside pi-gui (permission dialog, a mode per
thread kept across reload and restart, a subagent); the TUI driven through tmux (mode cycling, permission dialog and
its pages, subagent rendering); `pi mcp list` connecting Playwright; one search and one fetch
through the web tools on the live network; `task egress`: no connection attempt at an
interactive start, where pi alone makes six (pi.dev, the npm registry).

Not verified, because no credentials were available:
- the classifier prompt against a real model: only the plumbing is proven, with a scripted judge;
- the logins and the model ids of the five subscriptions;
- a real browser action through Playwright (the server connects and lists its tools);
- typed classifier models (`classify()`), which no test reaches;
- the options of `tree` in the read-only table: the parity test skips a program that is not installed;
- pi-claw inside pi-gui beyond one run of a development build with a scripted model (`.scratch/pigui/verification.md`): no packaged app, no auto mode, no MCP, no background agents there.

## Locked decisions

1. Extensions are written here. No third-party pi package: extensions run inside pi, next to the credentials.
2. Nothing under `~/.claude` is read or reused. pi's instructions are `config/AGENTS.md`.
3. Claude is used through `/login anthropic` only. pi bills that as extra usage, per token. No `claude -p` delegation.
4. `task apply` merges: it adds what is missing and never overwrites. Only `AGENTS.md` is a symlink.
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
  to the caller's project, which the child receives as `PI_CLAW_PROJECT_ROOT`.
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
- The batch rule, the paged dialog, the locking loader and the relay were written in this
  round and have not been attacked. The next round judges them.

## Pitfalls paid for

- `pi -p` reads stdin to EOF before starting. Spawned without a terminal it hangs: pass `< /dev/null` or `stdio: ["ignore", …]`.
- In `acceptEdits` and `auto`, `mkdir`/`touch`/`mv`/`cp` inside the workspace are allowed statically and never reach the classifier. A classifier test needs another command (`make()` in the e2e tests).
- Two mailbox messages sent in the same millisecond were read in random order. Ids now carry microseconds and a per-process sequence; `messageId` is tested in both orders.
- The dialog once offered "always allow `bash(node:*)`". `EXACT_RULE_ONLY` in the engine lists the commands that only ever get an exact-line rule.
- pi re-reads `models.json` only when `/model` opens. After writing it, `/provider` calls `modelRegistry.refresh({ allowNetwork: false })`, or the new endpoint is unusable until restart.
- A pi started from an agent's shell inherits `PI_CLAW_TEAM_DIR`. Only a subagent (one with `PI_CLAW_AGENT_NAME`) may use it; anything else would read the outer lead's mailbox.
- Each subagent with `mcp: true` starts its own MCP servers. Only the `browser` agent sets it.
- `--tools` is an allowlist that also drops extension tools. The runner re-adds the team tools to every subagent.
- A subagent in plan mode must not be told about `exit_plan_mode`: it has nobody to approve a plan. It gets a read-only prompt instead.
- `Shift+Tab` belongs to `app.thinking.cycle` until `keybindings.json` moves it (to `Alt+T`). Without that file pi skips the shortcut with a warning; `Alt+M` always works.
- `StringEnum` from pi-ai does not carry its literal types through `Static`. Declare the union by hand.
- Mutating a source file while a pi process loads it skews the result. Do not run `task mutate` alongside anything that starts pi.
- pi's own `AGENTS.md` under `.repos/pi` gets surfaced when reading that tree. It is that project's contributor guide, not instructions for this one.
- This directory is not a git repository. `task mutate` restores each file itself; if it is killed mid-run a source file stays mutated, with no copy to compare. Afterwards, every `find` of `test/mutations.mjs` must still occur exactly once.
- In an e2e script, `echo` repeats the latest user-side text, which for a subagent is its task. `echoResult` repeats the latest tool result.
- pi prepares every tool call of an assistant message before it runs the first one. A hook cannot wait for an earlier call of the same batch: it would never come.
- `PI_OFFLINE` set to any value, `0` included, means offline.
- pi loads each extension entry as a module of its own: a variable of a module under `shared/` is not shared between the permission and the subagent extension. What they share goes through `globalThis`, in `shared/state.ts`.
- A program that embeds pi runs every conversation in one process, and re-runs the extension factories on each reload. State is kept per conversation, attached to the `ctx.sessionManager` object (same across a reload, new for each session) and handed to the session that replaces it; nothing else pi gives an extension identifies a conversation.
- Such a program does not draw a tool call behind its dialog, and may replay a thread's launch flags at every start. A dialog carries what it asks to approve unless the screen is pi's own terminal (`isPiTerminal`), and the mode a session was left in tightens a launch flag too (`startingMode`).
- Inside such a program `process.execPath` is the program itself. `piInvocation` starts the `pi` on PATH there; it tells pi from a host by `PI_CODING_AGENT=true`, which every entry point of pi sets on its own process.
- In RPC mode pi asks pi.dev for model catalogs before it loads any package: `extensions/offline.ts` is too late for a pi that another program starts. Subagents inherit the variable from the session that starts them.
- The e2e harness sets `PI_OFFLINE=1` for every session; `test/e2e/egress.e2e.ts` removes it to see what would leave.

## Working on it

- A permission decision is a pure function (`engine.ts`): add the case to `test/permission-engine.test.ts` first.
- Adding a read-only command or option: put each option in the list that says how it takes its value; the parity test checks the "next word" ones against the installed program.
- A mutation is data in `test/mutations-hardening.json`: `find` is exact text that occurs once.
- Anything that depends on pi's runtime gets an e2e test: script the model in the test, assert on files and dialogs.
- Each guard needs a line in `test/mutations.mjs`. A test that was never seen red proves nothing.
- Changing how subagents or permissions behave for the user means updating `GUIDE.md` and `skills/pi-claw/SKILL.md`.
