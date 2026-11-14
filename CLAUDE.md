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
| `test/screen.test.ts`, `test/startup.test.ts` | every extension loaded with a pi that records: what a tool draws, a notification, the task list, fed text that acts on a terminal; a start of the permission checks that fails |
| `test/git-repository.test.ts` | real repositories made with git: which one git finds from a directory, and whether its configuration makes git run anything else |
| `extensions/permissions/configuration-keys.ts`, `test/named-code.test.ts` | which keys of pi's configuration name code, held against pi's own schema; what a configuration names, with the real extension loaded by a pi that records (`test/loaded-permissions.ts`) |
| `test/guarantee/git.ts` | repositories built to make a read-only git command do something else: every key called inert, every hook, a partial clone, submodules checked out or not, paths through a link, a planted repository behind a `.git` git passes over |
| `test/guarantee/discovery.ts` | the repository the engine finds from a directory against the one `git rev-parse` gives, on 2432 generated states of a folder named `.git` |
| `test/guarantee/tools/` | pi's own file tools under the real extension: generated calls of read, write, edit, grep, find and ls, judged in the five modes, those let through run by pi's code under strace |
| `test/grep-tool.test.ts`, `test/calls-together.test.ts` | pi's own grep, then the extension's look at its result; the calls of one message, decided together |
| `extensions/shared/regular-file.ts`, `extensions/permissions/json-file.ts` | the one reader of a file this package opens by itself, and of a JSON file as pi reads it |
| `test/guarantee/words.guarantee.ts` | the analysis against the real bash, on generated lines: the words a program is passed around a redirection, where a here-document ends |
| `test/guarantee/` | lines the engine lets run unasked, run in the real bash under strace in a hostile project, inside a namespace that can write nowhere (`task test:guarantee` a sample, `task guarantee` every line) |
| `test/real/sessions.ts` | seven sessions against a real model (`task test:real`, with a provider's credentials in the environment): not part of the gate |
| `test/e2e/` | real `pi` processes driven by `test/fixtures/fake-provider.ts`; `terminal.e2e.ts` reads pi's own screen under tmux |
| `test/everyday-lines.test.ts`, `test/fixtures/everyday-lines.ts` | the lines people and agents write every day, held to "allowed" in bypass with the rules a new installation has, but the ones a stated reason holds back |
| `extensions/shared/folder-entries.ts` | the one listing of a folder by the bytes of its names |
| `test/web.test.ts`, `test/e2e/web.e2e.ts` | a page read in a time that grows as it does, a redirect held to the address asked; real pi against servers of the machine |
| `scripts/scratch.mjs` | a temporary directory for each run of the tests, removed when it ends; every test task and the mutation runner go through it |
| `.repos/pi` | pi's source at the installed tag, for reference only (gitignored) |

## State (2026-11-14)

- pi 1.5.2, managed install: `~/.pi/agent/install`, launcher `~/.local/bin/pi`.
- `task apply` has been run on `~/.pi/agent`. The package is loaded from this checkout.
- No provider is logged in yet. That is the user's step (`/login`).

Verified here: `task check` green (types, 1113 unit tests, the 19 tests of the guarantee
suite, which hold a sample of each family and the comparisons with the real bash, its 11
families in full, among them git in repositories built against it, the repository found
against the one git finds on 2432 generated states, files a deny rule covers read in bypass
and pi's own file tools on generated calls, 169 real pi sessions of which 12 on a terminal
under tmux); the mutations of `test/mutations.mjs` (830): every one of round 8's and of
round 9's was run and killed on this tree, lot by lot, none is without its line; the
others were last run in round 7's partial pass and round 6's full one;
seven sessions against a real model (`task test:real`, OpenCode Go, `opencode-go/glm-5.3`
and `kimi-k3`, the classifier `opencode-go/glm-5.3-flash`): a write asked about then done,
plan mode, auto mode where the classifier lets a routine line through and stops what a
file of the project asked for (five runs in a row), a subagent, `web_fetch`, a switch of
model in the session, a navigation by the `browser` agent through Playwright with its
questions relayed to the session;
pi-claw run inside pi-gui (permission dialog, a mode per thread kept across reload and
restart, a subagent); the TUI driven through tmux (mode cycling, subagent rendering; the
permission dialog and its pages are tests of the suite since round 4); `pi mcp list`
connecting Playwright; one search and one fetch through the web tools on the live network;
`task egress`: no connection attempt at an interactive start, where pi alone makes six
(pi.dev, the npm registry).

Not verified:
- the classifier with another provider than OpenCode Go, and how often a real model's reply is no verdict over many calls: five runs of one scenario held;
- `/login` itself and the model ids of the four other subscriptions: the sessions above took their credentials from the environment (`OPENCODE_API_KEY`), which pi reads for `opencode-go`;
- typed classifier models (`classify()`) against a real server: a test reaches that path since round 6, with a registry that answers in its place; their request carries no session, which a gateway may refuse as it refused the chat one;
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
  tests stays in /tmp after the run (`pi-claw-e2e-*`).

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
- Under `devbox run` the programs are nix's (bash 5.3, coreutils 9.12, findutils, grep) and `/bin/bash` is the host's 5.2; a user's pi finds the host's. `rg` is whichever one the PATH holds.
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
- A probe of a reviewer runs as `confined.sh <surface> env PI_CLAW_CONFINED=1 HOME=/nonexistent TMPDIR=/tmp node probe.ts`.
- A full mutation pass is hours by the dozen: a lot is run by `node scripts/mutate.mjs --names FILE`.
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

## Working on it

- A permission decision is a pure function (`engine.ts`): add the case to `test/permission-engine.test.ts` or `test/unasked-lines.test.ts` first.
- Adding a read-only command or option: put each option in the list that says how it takes its value; the parity test checks the "next word" ones against the installed program, and `task guarantee -- options --only <program>` runs every option of the program for real. A command is "any" only if that run is clean.
- A change to what a shell line may do unasked is not done until `task guarantee` is clean: it runs what the engine lets through instead of trusting what the engine thinks of it.
- A mutation is data in `test/mutations-hardening.json`: `find` is exact text that occurs once.
- Anything that depends on pi's runtime gets an e2e test: script the model in the test, assert on files and dialogs.
- Each guard needs a line in `test/mutations.mjs`. A test that was never seen red proves nothing.
- Changing how subagents or permissions behave for the user means updating `GUIDE.md` and `skills/pi-claw/SKILL.md`.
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
- A run of the tests goes through `task` or `node scripts/scratch.mjs <command>`.
- After each lot, before its commit: `stale.mjs` reports no mutation without its line.
- A change to what a shell line is asked about runs `test/everyday-lines.test.ts`, the families it touches in full and `task test:e2e` before its commit; a line it makes ordinary is added to `test/fixtures/everyday-lines.ts`.
- A folder is listed by the bytes of its names (`shared/folder-entries.ts`): a name that is no text is one the answer depends on.
- A pattern run on text someone else writes (a page, a rule, a result) is timed at several sizes: growth, not one point.
