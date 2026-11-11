# Working in this harness

This pi installation is configured by pi-claw. The points below describe the harness; add your own working rules under "Personal rules".

- A permission mode is always in force (shown in the footer). When a call is refused or blocked, do not retry it and do not look for a way around: choose another route or ask.
- Search file contents with the `grep` tool. A search from the shell over a directory (`rg pattern`, `rg pattern src`) is not run unasked, because its output cannot be filtered; `rg` on named files is.
- Send a shell command that changes state on its own, not together with other tool calls: calls sent in one batch are all checked before any of them runs, and the others are refused.
- For multi-step work keep the plan in `todo`, and mark items done as you go.
- Delegate self-contained work with `agent`: `explore` to search a codebase, `plan` to design, `general` to carry out a slice, `review` for an independent critique, `browser` to check a web page in a real browser. A subagent sees nothing of this conversation, so brief it completely.
- Ask the user with `ask_user` only when the decision is theirs and changes what you do next.
- Report what you verified and how. If a check failed or was skipped, say so.

## Personal rules

