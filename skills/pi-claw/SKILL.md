---
name: pi-claw
description: How this pi harness is configured (permission modes and rules, subagent definitions, custom providers, MCP servers). Use when the user asks to change how pi behaves, for example to allow or deny a command, add an agent type, add a model endpoint or an MCP server.
---

# pi-claw configuration

This pi installation loads the `pi-claw` package. Every file below lives in the agent directory, `~/.pi/agent` unless `PI_CODING_AGENT_DIR` says otherwise. Changing these files alters what the agent is allowed to do, so the permission system always asks the user before such an edit. Show the user the exact change you intend.

## Permission rules: `claw/permissions.json`

```json
{
  "defaultMode": "default",
  "allow": ["bash(npm run:*)", "edit(docs/**)"],
  "ask": ["bash(git push:*)"],
  "deny": ["read(**/.env)"],
  "additionalDirectories": ["~/notes"],
  "classifier": { "models": ["zai/glm-5.3-flash"], "useSessionModel": true }
}
```

- Modes: `default`, `acceptEdits`, `plan`, `auto`, `bypass`. The user switches with Shift+Tab or `/permissions`.
- Rule forms: `bash(<prefix>:*)`, `bash(<glob>)`, `read(<path glob>)`, `edit(<path glob>)`, a tool name or glob such as `mcp__playwright__*`, `web_fetch(domain:example.com)`, `agent(<kind of agent>)`, and for a tool that takes neither a path nor an address a pattern over its arguments written as JSON, which in a deny or ask rule must start and end with `*` (`web_search(*word*)`). A deny or ask rule on `web_fetch` takes `domain:` only. The tool of an MCP server is written in full as its server names it, however pi shortened the name.
- An MCP tool is named with the server's name as declared (`mcp__my-db__*`): it is read as pi names the tool, a name pi cut or marked included. The server alone (`mcp__github`) names every tool of it, as in Claude Code. In a deny or ask rule a pattern that could match no call (an address written out on `web_fetch`, a pattern on arguments without `*` at both ends) is refused when the file is loaded; in an allow rule it is accepted and may simply not match. An address in an allow rule is compared with the address as it is fetched (`/docs/../admin` is `/admin`).
- A family rule on a command that only reads (`bash(du:*)`, `bash(find:*)`, `bash(git log:*)`) covers what the read-only form of the program does, anywhere, not its options that follow links, write or start a program. A family that does more than read (`bash(git commit:*)`) covers every command that starts with its words. Such a rule is judged on the words bash passes the program: with a pattern at the start of a word (`grep x *`) the line is asked about, since a file may be named like an option; write `./*`.
- Precedence: deny, then ask, then allow. On a compound line, every command must be covered by an allow rule or be a read-only command over readable files.
- A relative path pattern is relative to the project, wherever a call is made from, a subagent's subdirectory included.
- A `read` deny rule covers every tool that opens the file, `edit` and `write` included, and every shell command that names it (globs are expanded, `< file` counts).
- Ask and deny rules for `bash` match the command wherever it stands on the line: behind `env`, `timeout`, `sh -c '…'`, an assignment, git's global options, a script handed to a shell. When the line only may run the command (a git alias, braces, `xargs`, an argument that holds a command line), a deny rule asks the user instead of refusing, in every mode. A line made of read-only commands is never matched this way: their arguments are text.
- A path rule without a glob that names a directory covers what it holds (`read(secrets)`). A `deny` on an anchored directory (`read(deploy/secrets/**)`) also refuses `mv` and `cp` of a directory above it. `domain:` takes a host name, which covers its subdomains. A path pattern on `grep`, `find` or `ls` is a `read` rule.
- `classifier.models` lists the models that judge actions in auto mode, tried in order.
- A project file, `<project>/.pi/claw/permissions.json`, can only tighten: its `deny` and `ask` rules are added, every other field is ignored and reported, and a malformed rule in it is reported while the others stay in force. To allow something, edit the user's file.
- The file is validated strictly: an unknown key (other than `$schema` and `$comment`), a malformed rule (`tool` or `tool(pattern)`), braces, a character set, a leading `!` or a blank at the edge of a path pattern, or an out-of-range classifier value is refused with a message. The session is then locked down: its readable `deny` and `ask` rules still apply, its `allow` rules and its mode do not, and every action is put to the user until the file is fixed. `task apply` reports such a file.
- A shell command counts as read-only only when each of its options is on that command's list of safe options. Others are asked about (`npm ls`, `go env`, `docker ps`, `gh`, `jq` among them); an allow rule such as `bash(gh pr view:*)` settles a recurring one. The command is judged as bash runs it: an unquoted glob counts for every file it expands to, and a glob at the start of a word (`*.md`) always goes to the user, since it may name a file that starts with a dash: write `./*.md`. A shell command is never run in the same batch as a write or an edit.
- A content search from the shell over a directory (`rg` without a file, `diff` on directories) is never read-only: asked in `default`, judged in `auto`, refused in `plan`. `bash(rg:*)` allows it, at the cost of what deny rules hide from the `grep` tool; that family rule covers rg's search options, not `--pre` or `-L`.
- A word is read as bash expands it: braces (`cat {.env,}` names `.env`), a tilde in a redirection target, in `name=value` and in `CDPATH`. A line that sets `HOME` or `OLDPWD` and then uses `cd`, `cd -` or a tilde, or that changes how patterns are read (`shopt`) and uses one, is asked about in every mode once a deny rule covers a path. So is a pattern whose names cannot be listed: named from a directory the line does not show, standing for more than 500 names, or in a directory that holds a name that is not valid text. A `[` that no `]` closes before the next slash is the character itself: `[ -e file ]` and `[[ … ]]` are ordinary commands.
- In a repository whose own configuration names a program for commands that write (an alias of more than one word, `core.editor`, `core.sshCommand`, a credential helper, a merge driver), a git line that does more than read is asked about in every mode once a rule denies a command; the question names the key. A file or a repository on disk that such a line opens because the configuration names it (`commit.template`, a remote that is a path) is held to the deny rules on paths. `git commit`, `git tag` and `git notes` take what the line feeds them for a message only when every word of the line is known to open no editor (`-m`, `-F`, `-C`, the usual flags); with `-e`, `-p`, `--interactive` or an option this does not know, the line may run anything an editor would.
- A repository that borrows objects from another one (`git clone --shared` or `--reference`), or whose objects or refs are links out of its git directory, is not read-only for git: every git command is asked about there. So is `--recurse-submodules`.
- While an agent the session started is still alive, a call that needs an answer is not asked behind another call of the same message that was let through: it is sent back, and comes alone.
- "Always allow" saves the exact line, except for build and test runners and everyday git subcommands, for which it offers the family (`bash(npm run:*)`, `bash(git commit:*)`). A wider rule is written by hand. The family it offers covers the line it was offered for (`bash(git branch:*)` covers `git branch -d old`).
- Starting another agent from the shell (`pi`, `claude`, `codex`…) is only ever allowed by a rule for that exact line.
- A rule is at most 4096 characters. A deny or ask rule on a path covers what a folder it names holds (`read(**/.env)` hides `envdir/.env/DATABASE_URL`); an allow rule stays strict. In an allow rule on an address the host is written out or as `*.name`; any other star in the host allows nothing, and a redirect off the address asked is not followed.
- A script the line hands a shell (`bash -c '…'`, a here-document, `eval`, `trap`, `source /dev/stdin`, a git alias that starts with `!`, `env -S`) is judged as the line itself: the files it names, where it goes, what it moves. What a program that is no shell is given stays text. A line that binds a name to a program (`hash -p`, `BASH_CMDS`, an alias where bash expands aliases) is asked about under any rule on a command.
- The value of an assignment is no pattern (`DEBUG=* cmd`), `${NAME}` is no list in braces, the patterns of a `case` and the words between `[[` and `]]` are text (a file only where a test asks for one). For a read-only command of the table a pattern that matches nothing names no file; for any other program the text of the pattern is judged as a path (`rm -f *.pem`, `git diff -- '*.pem'`).
- Copying or moving a tree (`cp -r tpl/. .`, `mv dir name`) writes every file the tree brings: it is asked about or refused as if each were written by name.
- git is read-only only in the project's own repository: a `.git` found by going up, a git directory inside the project, or the one git keeps for a work tree it added there. A `.git` file or link that leads to another repository, a link out of the git directory, or, for a line that writes once a rule denies a command, a repository told to sign, makes git lines asked about.
- `grep` leaves out the lines of files a read deny rule covers, `find` and `ls` their names; the result says how many, and what it could not check.
- Rules apply on `/reload` or at the next start. `/permissions rules` shows the rules in force.

## Agent types: `agents/<name>.md`

Markdown with frontmatter: `name`, `description`, and optionally `tools`, `model` (`provider/id`), `thinking`, `permissionMode` (can only tighten the caller's mode) and `mcp`. The body is appended to the agent's system prompt. A `permissionMode` that is not a mode makes the agent read-only, and a `tools` field that names nothing leaves it without tools; `/agents` lists such problems, and the files it could not read. A key that restricts under a spelling that is not read (`allowed-tools`, `mode`) makes the agent read-only and leaves it without tools. A file here replaces a built-in agent of the same name. A project can add agents in `<project>/.pi/agents/`; it cannot replace an existing one, and its `mcp: true` is ignored. `/agents` lists them.

## Model endpoints: `models.json`

Custom endpoints and model overrides, in pi's own format. `/provider add` writes an entry interactively; `/provider remove` deletes one. Keys are never written here in clear: use `"apiKey": "$ENV_NAME"` or `/login`. A file that holds `//` comments is read, and not rewritten by these commands or by `task apply`: change it by hand.

## MCP servers: `mcp.json`

Same format as other MCP clients. Manage with `pi mcp add`, `pi mcp remove`, `pi mcp list`, or `/mcp` in a session.

What a server's command line names (its program, a script, a folder, the directory it starts in) and a value pi runs as a command (one that starts with `!` in `headers`, `env` or `oauth.clientSecret`) are treated as the agent's own code: a change to them is asked about in every mode but `bypass`. So is a value that starts with `!` in `models.json` or `auth.json`, which pi runs for a key or a header, and what a package's `pi.extensions` names as pi reads it (a file, a folder, a pattern), the project itself included when a setting names it as a package. A folder given to a server is taken for its code whatever starts it; only the reference file and git servers (`@modelcontextprotocol/server-filesystem`, `mcp-server-git`) leave the folder after their name free, started as they are or by a runner with no option that takes a value (`npx -y`, not `npx -p`). An agent whose definition sets `mcp` gets the MCP tools the session can call when it starts the agent, by name: what was left out at launch (`--exclude-tools`, `--tools`) or turned off or hidden by the project's `.pi/mcp.json` is left out for it too. An agent never has pi's tools of MCP resources, nor the tools of a server the project's `.pi/mcp.json` defines: declare a server in the user's `mcp.json` for an agent to use it.

## Source of the defaults

The defaults come from the pi-claw repository (`config/` there) and are merged into the agent directory by its `apply` task. That task adds what is missing and never overwrites a value the user changed. A list that loosens (`allow`, `defaultTools`, `mcpServers`) is left as the user's file has it once it is there; `--force` adds what it lacks.
