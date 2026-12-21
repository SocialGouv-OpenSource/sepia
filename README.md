<img src="website/assets/sepia.webp" width="250" align="right" alt="Sepia">

# Sepia

**[Download Sepia for Linux · .deb · x86-64](https://github.com/SocialGouv-OpenSource/sepia/releases/download/v0.1.0-preview.2/sepia-code_0.1.0-6_amd64.deb)** · [Installation](#install-the-desktop-app) · [Français](https://socialgouv-opensource.github.io/sepia/) · [English](https://socialgouv-opensource.github.io/sepia/en.html)

**Ready to go. 100% hackable.**

Sepia is an open-source agent harness built on [pi](https://pi.dev). Pick your models
and run agents side by side in the Linux desktop app or your browser. You can even
ask your agents to redesign the interface. Try a writing workspace, add a project
dashboard or build your own tools with pi extensions.

**v0.1.0** · pi 1.5.2 · Linux · MIT

<br clear="right">

[![Three conversation tabs in Sepia. Dark theme and Keyboard navigation are linked. The Workshop shows two agents and a CSS edit awaits approval.](website/assets/interface-en.webp)](https://socialgouv-opensource.github.io/sepia/en.html#interface)

*Demo session with fictional data.*

## Quick start

### Install the desktop app

The [Linux preview](https://github.com/SocialGouv-OpenSource/sepia/releases/tag/v0.1.0-preview.2)
includes conversation tabs and linked sessions. On x86-64 Debian or Ubuntu, open
the downloaded .deb with your software installer, select **Install**, then launch
**sepia** from the applications menu.

**Already using Sepia?** Let active tasks finish and quit Sepia. Open the new .deb
with the same installer, confirm the upgrade of `sepia-code` and reopen Sepia.
You can also use the APT command below for both installation and upgrades.

Try **Compose the interface → Gallery → Writing** without an account. To start
working with a model, follow these steps.

1. Open **Settings → Profiles**. Under **Providers & models**, choose **Add a provider** and connect your account.
2. Select **New session → Folder → No folder**. Below the draft, open **Model** and pick your model.
3. Paste a few notes, ask for a short invitation and click **Send**. Use **Copy the answer** to take the result into your email app.

[Desktop walkthrough](https://socialgouv-opensource.github.io/sepia/guides.html#desktop) · [Examples to try](https://socialgouv-opensource.github.io/sepia/examples.html) · [Follow two agents](https://socialgouv-opensource.github.io/sepia/guides.html#team) · [Design your workspace](https://socialgouv-opensource.github.io/sepia/guides.html#studio)

<details>
<summary>Install or upgrade the preview with APT</summary>

Run these commands from the download folder.

```bash
sudo apt install ./sepia-code_0.1.0-6_amd64.deb
sepia-desktop
```

</details>

<details>
<summary>Build the desktop package from source on Debian or Ubuntu</summary>

Install [Devbox](https://www.jetify.com/devbox) and [Go 1.26](https://go.dev/doc/install)
on the host. The desktop build looks for Go at `/usr/local/go/bin/go`.

```bash
sudo apt install git curl xz-utils build-essential dpkg-dev pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev
git clone https://github.com/SocialGouv-OpenSource/sepia.git
cd sepia
devbox shell
```

In the Devbox shell, install the project dependencies and build the Debian package.

```bash
task setup
task deb
```

To try the window before installing the package, run `.scratch/standalone/sepia-desktop`.
To install it, use the file printed by `task deb`. Adjust the filename if the version changes.

```bash
sudo apt install ./.scratch/deb/sepia-code_0.1.0-6_amd64.deb
sepia-desktop
```

</details>

### Let two conversations work together

Keep an invitation open in one tab and click **+** to start a reviewer in another.
Send a message in each. Switch tabs as you write and each draft stays where you left it.

[![Invitation and Review tabs with two-way messaging enabled](website/assets/tabs-bar-en.webp)](https://socialgouv-opensource.github.io/sepia/guides.html#tabs)

In **Session → Linked sessions**, select the reviewer. Check both models and
folders before choosing **Allow two-way messages**. The **↔** marks both tabs.
Ask the writer to send just the invitation for review and bring back the reply.
The agents can exchange text without automatically sharing history or permissions.

Messages can reach another provider and incur charges. Hiding a tab with **×**
keeps its agent and links active. To stop the exchange, choose **Disconnect**
in **Linked sessions**.

[Try the invitation walkthrough](https://socialgouv-opensource.github.io/sepia/guides.html#linked) · [Cross-check a translation](https://socialgouv-opensource.github.io/sepia/examples.html#exchange)

### Open the web interface

[Browser walkthrough](https://socialgouv-opensource.github.io/sepia/guides.html#browser)

<details>
<summary>Run the web interface from source</summary>

On Linux with Git, Node.js 24 and npm, run

```bash
git clone https://github.com/SocialGouv-OpenSource/sepia.git
cd sepia
npm ci --include=dev --ignore-scripts --no-fund --no-audit
node gui/server.ts
```

Open the full one-time address in your browser and keep it private. Keep the server running.
Explore **Compose the interface → Gallery → Project tracking** without a provider, or open
**Settings → Profiles → Providers & models** to connect your account. Stop the server with Ctrl+C.

</details>

### Set up pi and the command line

<details>
<summary>Install pi with Devbox and configure the terminal</summary>

On Linux, open [Devbox](https://www.jetify.com/devbox) in the cloned repository.
`task setup` installs the version of pi pinned in `package.json`. The `bin/pi` launcher
starts that version.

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

Then start `pi` in a project and use `/login` to connect your model provider.

Which pi `pi` is:

| Where | What `pi` starts |
|---|---|
| in a devbox shell of this repository (`devbox shell`, `devbox run`) | `bin/pi`: the pi this repository pins, the one its tests run with, on devbox's node (`devbox.json` puts `bin/` first on the `PATH`) |
| anywhere else | whichever pi the `PATH` holds, if one is installed on the machine: for instance pi's own managed install (`~/.local/bin/pi`), at the version `pi update` gave it. Without one, there is no `pi` outside devbox |

Both read the same agent directory and load sepia from this checkout, so a pi installed on
the machine stays valid outside devbox; it may only be at another version than the one tested
here. `pi update` follows the same table: in a devbox shell it is the pi of the repository,
which asks pi.dev for the latest version and does not update itself (read in pi's code, not
run; its version is moved by `task pin`); outside, it updates the pi installed on the machine.

To have the pinned pi everywhere, put a symbolic link to `bin/pi` in a folder of the `PATH`
(`ln -s /path/to/sepia/bin/pi ~/bin/pi`). It has to be a symbolic link: `bin/pi` looks for
pi beside the place it really lies in, so a copy or a hard link would look above the folder
it was put in. It needs `node` 22.19 or later on the `PATH`. Until `task setup` has run,
`bin/pi` stops and says to run it.

`task` alone lists every command. `task dev` starts the pi of the repository with an agent
directory of its own under `.scratch/`, to try a change without touching `~/.pi`.
`task pin -- <version>` moves the repository to another version of pi, and
`task update:models` refreshes the model catalogs of the providers that have credentials
(with none, pi contacts nobody and still answers that the catalogs were refreshed).

</details>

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
| Browser | the `browser` agent drives Playwright over MCP in the source installation of the CLI | `config/mcp.json`, `agents/browser.md` |
| No egress | pi makes no connection of its own at an interactive start, and `task egress` counts what leaves: each start under `strace`, behind a proxy that lets nothing out | `extensions/offline.ts`, `scripts/egress.mjs` |
| Standalone binary | `sepia`, one static binary that carries the official Node, pi, this package, ripgrep and fd in a store it verifies at every start; `sepia self gui` serves the web interface on the loopback, one for every folder of an agent directory, and `sepia self launch` opens it in the browser | `carrier/`, `scripts/payload.mjs`, `gui/`, `docs/adr/0001-self-contained-distribution.md` |
| Desktop application | `sepia-desktop`, the same interface in a window of its own (Wails v2 on the system's WebKitGTK 4.1) and the supervisor of the one interface: the system's folder dialog, notifications, links opened outside, the theme kept | `desktop/`, `docs/adr/0002-desktop-application.md` |
| Debian package | both binaries, the shortcut that opens the window with its actions « Quitter sepia » and « Ouvrir dans le navigateur », the icon; `Depends` computed from the libraries `sepia-desktop` links | `debian/`, `scripts/deb.mjs` |

It also runs inside [pi-gui](https://github.com/minghinmatthewlam/pi-gui): the permission
dialog, a mode per thread, subagents.

## The standalone binary and the desktop application

Two binaries are built from this repository, and one Debian package carries both:

| Command | What it builds | Where it runs |
|---|---|---|
| `task standalone` | `sepia` under `.scratch/standalone/`: the carrier, static (`CGO_ENABLED=0`), with what `task payload` puts in it | devbox |
| `task desktop` | `sepia-desktop` beside it, linked against the system's WebKitGTK 4.1 and GTK 3 with the tags `desktop,webkit2_41,production`, then checked by `task desktop:check` (the tags exactly, cgo, `-trimpath` and no version-control stamp, WebKitGTK 4.1 and not 4.0, nothing of `/nix/store`) | the host's tools alone (`env -i`): `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, gcc, Go at `/usr/local/go`; the Go modules come from the module cache `task setup` fills, never the network |
| `task deb` | the package of both under `.scratch/deb/`, after the two above; `Depends` from `dpkg-shlibdeps` on `sepia-desktop` | devbox, with the host's `dpkg-deb` and `dpkg-shlibdeps` |

`sepia-desktop` finds `sepia` in its own folder, which is why the package installs both in
`/usr/bin`. The app links to the host's WebKitGTK, so builds may differ across machines.
See the [installation steps](#install-the-desktop-app) and the [desktop user guide](GUIDE.md#the-desktop-application).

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
opt-in. Rules live in `~/.pi/agent/sepia/permissions.json`; a project may add deny and ask
rules of its own and can never allow anything.

A new installation denies the agent the usual homes of secrets (`.env`, private keys,
`~/.ssh`, cloud credentials, and pi's own `auth.json`).

**What this is, and is not.** These checks decide what needs your approval. They do not
confine the agent: this is not a sandbox, and a command you approve, or one that runs in
`bypass`, runs with your rights. What can be stated about a shell line that runs unasked is
stated as a property and tested as one (see below); what cannot be is written down as a
limit. Read "Limitations to know" in [GUIDE.md](GUIDE.md) before relying on a deny rule in
`bypass`.

## How it is tested

```bash
task check
```

runs the type checks, Go and Node tests, guarantee tests and end-to-end sessions.
For a quick iteration on one file, use e.g. `node scripts/scratch.mjs node --test test/gui-launch.test.ts`.
This keeps the same temporary directory isolation and launcher checks as the suite.

`task check` runs every guarantee family in full. It checks the minimum counts for
five whole families and for the exact samples of `options`, `pairs`, `copies`,
`spellings` and `pieces` during that run. Other samples, confinement probes, control
cases and comparisons against Bash still run separately. Running `task test:guarantee`
on its own continues to exercise all samples.

| Layer | What it proves | Command |
|---|---|---|
| Unit tests | the pure logic: the decision engine, the analysis of a shell line, the rules, the mailbox, the merge | `task test` |
| Guarantee tests | the outcome, not the engine's opinion of it: lines generated from what defines each family (a program's own help, the characters bash gives a meaning to, repositories built against git) are run in the real bash under `strace`, in a hostile project, and judged on what was opened, written, started and printed | `task test:guarantee` (a sample), `task guarantee` (every line) |
| End-to-end sessions | real `pi` processes driven by a scripted model, in throwaway agent directories; some read pi's own screen under tmux | `task test:e2e` |
| Mutation check | each guard has a defect planted in its place, and a test of its own must fail on it | `task mutate` |
| Real model | seven sessions against a provider (not part of `check`; needs credentials in the environment and spends a little quota) | `task test:real` |
| Egress | which hosts pi contacts on its own at startup: none at an interactive start; pi.dev, three times, at a bare RPC start, which pi decides before any package loads | `task egress` |
| Desktop core | the proxy in front of the server, the server it starts, the supervisor of the interface's lock, the bindings' validators, the state file, the notifier: Go without cgo or Wails, part of `check` | `task desktop:test` |
| Desktop window | the built `sepia-desktop` in WebKit under Xvfb, 26 scenarios each in a confinement of its own (no network but the loopback, a private session bus, fakes of the notification server, the opener and the folder picker), each fact asserted and the run red when one fails | `task desktop:smoke` |
| Package | the `.deb` built twice and compared, its tree and fields, its `Depends` held to every library `ldd` names for `sepia-desktop`, the shortcut, both binaries answering from where it is unpacked | `task test:deb` |
| Standalone gate | every suite with the binary as the pi under test, where the repository's pinned pi cannot start | `task check:standalone` |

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

The desktop's core tests need `dbus-daemon` on the host. `task desktop:smoke` runs the built
binaries (`task standalone`, `task desktop`) and needs on the host xvfb-run with xauth,
dbus-run-session, unshare (util-linux) and user namespaces, ip and ss (iproute2), xdotool, xprop,
xwininfo, ImageMagick, curl, jq, gdbus, flock, metacity, python3, setxkbmap, gcc with GTK 3's development files and Go at
`/usr/local/go`; it never touches the user's display or session. Its virtual screen draws in
software: where the machine has mesa's EGL vendor (`/usr/share/glvnd/egl_vendor.d/50_mesa.json`) the
smoke names it alone (`__EGL_VENDOR_LIBRARY_FILENAMES`); without it, a machine whose GL vendor needs
the device nodes of a graphics card (nvidia's) runs the smoke only where those nodes are, and in a
confinement without them Xvfb fails at its start and every scenario is red.
`task test:deb` needs both binaries built, the payload they were built from (`task payload`: its tree,
its manifest and the Node distribution it took its program from), Go at `/usr/local/go` and the Go
module cache, `dpkg-shlibdeps` and `dpkg-architecture` (dpkg-dev) and `desktop-file-validate`.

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
| `extensions/shared/` | dialogs, modes, state shared between the extensions, the one reader of a file; the one writer of a provider (`provider-store.ts`: models.json and auth.json under pi's lock, `pi-lock.ts`), the profiles' file (`profiles.ts`) and the default classifier of each provider (`classifier-defaults.ts`) |
| `agents/`, `prompts/`, `skills/` | the built-in agent definitions, `/explore` and `/review`, the skill that lets the agent change this configuration with you |
| `config/` | the defaults `task apply` merges into the agent directory; `AGENTS.md` is pi's instructions |
| `scripts/` | the merge, the mutation runner, the egress check, the temporary directory of a test run, the payload and the package, the desktop's smoke |
| `carrier/` | the standalone binary (Go, standard library); `carrier/instance/` what it shares with the desktop application |
| `gui/` | the web interface: its server and its page |
| `desktop/` | the desktop application (Go, Wails v2): the window, and its core tested without a window |
| `debian/` | the Debian package's control, shortcut, icon, copyright and changelog |
| `docs/adr/` | the decision records |
| `test/` | unit tests, `guarantee/`, `e2e/`, `real/`, fixtures and the list of mutations |

## Documentation

| File | For | Language |
|---|---|---|
| [website/README.md](website/README.md) | building, previewing and publishing the documentation | English |
| [GUIDE.md](GUIDE.md) | using it: providers, modes and rules, subagents, what leaves the machine, maintenance, known limits | English |
| [GUIDE.fr.md](GUIDE.fr.md) | the same user guide | French |
| [CLAUDE.md](CLAUDE.md) | working on it: current state, locked decisions, what each review round taught, pitfalls, working rules | English |
| [skills/sepia/SKILL.md](skills/sepia/SKILL.md) | the agent itself: the map of this configuration | English |
| `Taskfile.yml` | every command, once | |

## License

[MIT](LICENSE). The bundled website fonts include their own licenses in [website/assets](website/assets).
