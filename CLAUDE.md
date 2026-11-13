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
| `test/guarantee/git.ts` | repositories built to make a read-only git command do something else: every key called inert, every hook, a partial clone, submodules |
| `test/guarantee/words.guarantee.ts` | the analysis against the real bash, on generated lines: the words a program is passed around a redirection, where a here-document ends |
| `test/guarantee/` | lines the engine lets run unasked, run in the real bash under strace in a hostile project, inside a namespace that can write nowhere (`task test:guarantee` a sample, `task guarantee` every line) |
| `test/e2e/` | real `pi` processes driven by `test/fixtures/fake-provider.ts`; `terminal.e2e.ts` reads pi's own screen under tmux |
| `.repos/pi` | pi's source at the installed tag, for reference only (gitignored) |

## State (2026-11-13)

- pi 1.5.2, managed install: `~/.pi/agent/install`, launcher `~/.local/bin/pi`.
- `task apply` has been run on `~/.pi/agent`. The package is loaded from this checkout.
- No provider is logged in yet. That is the user's step (`/login`).

Verified here: `task check` green (types, 843 unit tests, the 17 tests of the guarantee
suite, which hold a sample of each family and two comparisons with the real bash, its 9
families in full, among them git in repositories built against it and files a deny rule
covers read in bypass, 139 real pi sessions of which 11 on a terminal under tmux);
the 445 mutations of `test/mutations.mjs` killed (444 of 446 in one full pass; of the 2
left, one stood for a guard that a wider one had made dead and went with it, one for a
session test that no longer reached its guard and is killed since the test was corrected);
pi-claw run inside pi-gui (permission dialog, a mode per thread kept across reload and
restart, a subagent); the TUI driven through tmux (mode cycling, subagent rendering; the
permission dialog and its pages are tests of the suite since round 4); `pi mcp list`
connecting Playwright; one search and one fetch through the web tools on the live network;
`task egress`: no connection attempt at an interactive start, where pi alone makes six
(pi.dev, the npm registry).

Not verified, because no credentials were available:
- the classifier prompt against a real model: only the plumbing is proven, with a scripted judge;
- the logins and the model ids of the five subscriptions;
- a real browser action through Playwright (the server connects and lists its tools);
- typed classifier models (`classify()`) against a real server: a test reaches that path since round 6, with a registry that answers in its place;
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
