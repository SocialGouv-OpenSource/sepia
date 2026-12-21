# sepia — user guide

[Français](GUIDE.fr.md)

sepia configures [pi](https://pi.dev) with a Claude Code style workflow: permission modes with
an automatic classifier, subagents, messaging between agents, “ultracode” orchestration,
provider switching during a session, and a connected Playwright browser.

Everything lives in this repository. `task apply` merges the configuration into `~/.pi/agent`
without overwriting values you changed or restoring entries you removed that expand what an
agent can do: an `allow` rule, a tool or an MCP server.

## Getting started

pi comes with the repository: `package.json` pins its version, `task setup` installs it in
`node_modules`, and `bin/pi` starts it.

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

`devbox shell` installs the repository's tools (node, task, ripgrep and fd; `devbox install`
does the same without opening a shell) and puts the repository's `bin/` first on `PATH`.
`task doctor` shows pi's version, the Playwright server's state and connected subscriptions.
Then start `pi` in a project folder.

The ripgrep and fd programs started by pi's `grep` and `find` tools come from devbox when
using the repository, or from the standalone binary's bundle, unless your agent directory
contains its own copies. pi first uses `~/.pi/agent/bin/rg` and `~/.pi/agent/bin/fd` if present;
it downloads them there when none is available on `PATH`. Only then does it use `PATH`.

Which pi runs when you type `pi`:

| Where | What `pi` starts |
|---|---|
| In a repository devbox shell (`devbox shell`, `devbox run`) | `bin/pi`: the repository's pinned and tested pi, using devbox's node |
| Anywhere else | The pi found on your `PATH`, if installed, such as a managed pi installation at `~/.local/bin/pi`, at the version selected by `pi update`. Without an installed pi, the command is unavailable outside devbox. |

Both read the same agent directory (`~/.pi/agent`) and load sepia from this repository:
`task apply` applies to both. An installation elsewhere on your machine therefore remains
usable outside devbox; its version may differ from the one tested by the repository.

`pi update` follows the same rule. In a devbox shell, the repository's pi handles it.
According to pi's source, read without running the update, it asks `pi.dev` for the latest
version and, if a newer one exists, explains that it cannot update itself. Change the pinned
version through `task pin`. Outside devbox, the installed pi updates itself.

To make the repository's pi available everywhere, put a symbolic link to `bin/pi` in a folder
on your `PATH`:

```bash
ln -s /path/to/repository/bin/pi ~/bin/pi
```

Use a symbolic link: `bin/pi` finds pi relative to its actual location. A copy or hard link
(`ln` without `-s`) would look above the folder where you placed it. It also needs `node`
22.19 or later on `PATH`. Until `task setup` has run, `bin/pi` stops and asks you to run it.

## Connecting subscriptions

In pi, use `/login`, then choose the provider. From a terminal: `pi auth login <provider>`.
The GUI's **Providers & models** settings also offer a Sepia-owned login for supported
providers, with cancellation; it does not transplant another tool's OAuth credentials.

| Subscription | pi provider | Connection |
|---|---|---|
| Codex (ChatGPT Plus/Pro) | `openai-codex` | Browser |
| OpenCode Go | `opencode-go` | API key |
| Kimi For Coding | `kimi-coding` | Browser or key |
| Z.AI Coding Plan | `zai` | API key |
| Claude Pro/Max | `anthropic` | Browser |

For Claude, pi warns that subscription access through a third-party harness is billed per
token as extra usage rather than against the subscription limits. This is the choice made
for this setup, with that warning understood.

pi stores credentials in `~/.pi/agent/auth.json`. sepia prevents agents from reading this
file. Explicit GUI imports show their source and destination; keys stay on the server.

## Switching model or provider during a session

| Action | Effect |
|---|---|
| `/provider` | Choose a provider, then one of its models |
| `/provider zai` | Choose among that provider's models |
| `/provider zai/glm-5.3` | Switch directly |
| `/model` | Fuzzy search across all models |
| `Ctrl+P` | Next model in the short list; edit that list with `/scoped-models` |
| `Ctrl+S` in `/model` | Save as the default model |
| `Alt+T` | Next thinking level |

The session keeps its history across a switch.

### Custom endpoint

The terminal command `/provider add` asks for an identifier, base URL, protocol (Chat
Completions, Responses, Anthropic Messages or Gemini), and key source. It then asks the
endpoint for its models and lets you remove those you do not want. The result is written
to `~/.pi/agent/models.json`.

This terminal wizard never asks you to type a key or writes one. It records an environment
variable name (`"apiKey": "$MY_VARIABLE"`) or leaves the key to `/login`. A variable name
contains uppercase letters, digits and `_`. Other input is rejected without being written
or repeated, so a key accidentally pasted there reaches neither `models.json` nor the screen.
To discover models, `/provider add` contacts only the address you entered. It does not
follow redirects, which could carry the key elsewhere; it shows the target host and path
and lets you enter the models manually.

A base URL contains only a host and path. Credentials (`user:key@host`), query parameters
(`?key=…`) and fragments (`#`) are rejected without repeating or writing the URL. If discovery
fails, the message names the endpoint and the kind of failure (HTTP status, network code or
a response that is not JSON), never the error text that might quote the key or response.
A key containing a line break is reported by its variable name; a trailing line break is
removed before sending without a message. An endpoint whose base address requires a query
parameter therefore cannot be added through this command. Writing it into `models.json`
manually is not sufficient either: pi's OpenAI and Anthropic clients append their path after
the parameter.

`/provider remove` removes an endpoint; `/provider list` shows what is available.
`models.json` is read as pi reads it, including a byte-order mark, `//` comments and a comma
before a closing brace. If it contains comments, `/provider add` and `/provider remove`
explain that they will not rewrite it and erase those comments; edit the file manually.

Only the provider added, replaced or removed changes in the file. Other entries, their
order and indentation, and the rest of the file remain byte-for-byte unchanged. Writing
uses pi's file lock, a sibling `models.json.lock` directory, and atomically replaces the
file. A `models.json` symbolic link stays a link; its target is replaced with mode 0600.
If the file changed while you were answering the questions, whether manually or through
another session, nothing is written. The command explains this; run it again.

When sepia stores a key through the GUI, it writes it to `auth.json` through pi's locking
protocol, with mode 0600 on creation, as a literal key. pi expands `$VAR` and `${VAR}` in a
stored key and executes a key beginning with `!`; sepia escapes it by doubling `$` and
writing an initial `!` as `$!`, so pi reads back exactly what you entered. A key containing
`sk-ant-oat`, a Claude subscription token, aimed at an address other than Anthropic's raises
a warning: pi sends it there while identifying itself as Claude Code. If writing the key
fails after writing its definition, the definition is restored; a key is never left without
its provider.

## Providers and imports in settings

Open the gear or press Ctrl+, and choose **Providers & models**. Add a built-in provider or
a custom OpenAI-compatible, Anthropic-compatible or Google endpoint. Custom endpoints support
manual model ids as well as discovery. Review each model's context window, reasoning and image
capabilities before saving. Unknown prices are shown as unknown.

A typed key goes to the dedicated credential route once; the field is cleared after use.
Sepia stores it in its own agent directory, not in another tool's configuration. Discovery
does not follow redirects. Before a key is sent over plain HTTP beyond local destinations,
the interface names the destination and asks for confirmation. A change to the key or form
invalidates that confirmation. A competing configuration edit requires you to refresh.

For supported subscriptions, **Sign in with this provider** starts Sepia's own login. Follow
the link, code or question it presents. You can cancel; if the request fails, the interface
continues checking whether the server cancelled or completed the operation. Closing settings
clears typed credentials and cancels a pending login where possible. An account already saved
is not removed by closing the panel or cancelling a later refresh.

After saving or signing in, a separate **Create profile** proposal retains the selected
provider and model. Open it, name the profile and review its action classifier, then save it.
Saving the provider alone does not create a profile or alter a conversation. An existing
profile editor keeps its unsaved text when a provider finishes saving.

**Scan configurations** scans supported local configurations only when you request it. Review
each source, destination and model before importing. No source file is modified and no key
or private header value appears in the preview.

| Source | What the import can use |
| --- | --- |
| OpenCode v1 and v2 | Known JSON/JSONC provider and model definitions, literal API keys and recognized active database credentials. |
| Codex | Known TOML provider definitions, responses endpoints, static headers and API keys. Subscriptions use a new Sepia login. |
| Kimi Code | Recognized current and legacy provider/model configuration and literal keys; managed subscriptions use Sepia's login. |
| Claude Code | Endpoint, model, key and static header values in the settings `env` block. Its credentials file is never read. |
| ZCode | Recognized provider definitions and model ids. Enter the key again, including for encrypted credentials. |

Unknown formats, executable authentication helpers, keyring-only credentials, environment/file
references and unsupported routing need manual setup. The scan lists sources separately;
it does not reproduce another tool's complete configuration precedence. A custom endpoint
needs a model id. The detailed compatibility matrix is in [the import reference](gui/IMPORT.md).

A preview expires after ten minutes and is replaced by the next scan. If the destination or
that provider's credential changed since preview, scan again before importing. Closing the
panel clears typed keys and pending confirmations; a save already submitted can still finish.
Live conversations refresh their model registry after a save, or the interface names the ones
that need a restart.

Agents cannot read the entire supported configuration files that may contain plaintext keys,
including their nonsecret settings. Sepia's `models.json` is also protected because its headers
can contain credentials. Explicit import through this settings panel remains available.

## Conversation tabs and linked sessions

On desktop and in the browser, the top row shows active conversations. Use **+** to open a draft, choose a provider and model, and send the first message. Each tab keeps its unsent text. Use the left and right arrows to move focus and Enter or Space to open the focused tab.

**×** hides the selected tab. Delete hides the focused tab. The agent and its links stay active. Reopen the thread from the sidebar. Use **Session → End** to stop it.

To let two lead agents collaborate in the same GUI in ordinary mode, start two sessions and follow these steps.

1. Open **Session → Linked sessions** in the first conversation and choose the second.
2. Check both folders and models, then select **Allow two-way messages**. **↔** marks tabs that can exchange messages.
3. Use the address shown in the menu. For example, ask “Use session_message to send your findings to the only linked agent and ask it to reply with any objections.” Addresses change when reopening or forking a conversation.

The other agent receives the text sent and the sending session’s address. It can respond even when its tab is hidden. Messages can send information to another provider and start paid turns. Linking does not automatically share either history or permissions. Each link allows 12 messages total in both directions, up to 4,096 UTF-8 bytes per message.

Choose **Disconnect** in **Linked sessions** to stop further messages. Approve a new link to reset the allowance. Previously sent messages stay in the conversations. Changing profile settings, refreshing providers, forking or ending a session removes affected links. Links expire when the server stops. Strict mode and Ultracode-managed teams remain isolated. Agents within a single team still use `send_message`.

## Profiles and the action classifier

In **Settings → Providers & models**, create a named profile with a provider and optional model, thinking level and action classifier. You can set a default for new chats.

On a new draft, use **Profile** first. Choose **No profile** to skip the saved default. Choosing a profile resets the other draft settings. You can then change the model, thinking level and classifier before sending the first message. Filter the local list or enter `provider/model` directly. Each draft keeps its own choices, even when set aside.

To work in parallel, send a message using a “Writing” profile, then open **New session** and choose a “Review” profile on a different provider. The first chat keeps running. In ordinary mode both chats can work in the same folder and see the same files. Provider accounts and the model catalog remain shared.

In two terminals, run `pi --profile "Writing"` and `pi --profile "Review"` using the exact names of your saved profiles. Resuming a session keeps its own selection. If its model is unavailable, Sepia blocks input until a valid model is applied.

Each chat keeps its own profile snapshot and its model, thinking and classifier overrides. These survive reload, resume and forks, including a fork before the profile was selected. Editing or deleting a saved profile leaves existing chats unchanged. Use Save session as profile to reuse the current settings. Concurrent profile edits are checked: a stale editor keeps your text and asks you to reload instead of overwriting another edit.

Changes apply while idle. During a run or an open question, the latest choice waits; the interface shows the effective settings and the pending choice separately. If a change fails, Sepia restores the previous settings. If it cannot restore or save them, it reports the actual state and blocks new messages until a valid choice succeeds.

A profile change checks only the chosen provider. Authentication during application has a ten-second budget; restoring the previous model has a separate ten-second budget. Native model choices also refuse an authentication check that has not answered within ten seconds. An unrelated provider being unavailable does not block an explicit choice.

The classifier uses the chat override, then the profile classifier, then the provider default (Sonnet for Anthropic). A named judge never falls back to another provider or to the conversation model: if it is unavailable, Sepia asks you about the action. The GUI names the judge before its first auto-mode run; explicitly selecting auto mode asks for confirmation too. Without a named judge, the configured classifier list and its session-model fallback apply.

## Compose the interface with AI

In the app or browser, ask in a normal conversation. For example, “Move sessions
to the right, enlarge the text and add a Topic field above my message with buttons
for drafting a plan and a review.” **Create** in the message composer offers
eleven locations. For direct access, use **+ Page** in the session sidebar, **Add**
in the workshop or **Create a view with AI** in the session menu. **+ View**
appears beside the tabs once a view exists. These shortcuts append to the
current draft and keep any images. Review the text and send it when ready.

For a little help, open **Create → Guided creation**. Try **Focus timer**
in a **Floating window**. Choose one preview, three variants or a reusable
plugin. Choose **Plugin with installation request** to ask for
installation and a rendering check as well. **Review the full request**
shows the instructions. **Add to draft** lets you edit them before sending.

For an idea, ask “Suggest a widget to compare my sessions”. If a card
appears below the reply, choose where to put it and click **Customize
this idea**. You can also dismiss the suggestion or open a suggested
example in Studio.

To refine an existing item, choose **Create → Pick an element** and click a
widget block or a native area such as the composer. This click prepares
a request for the AI and skips the usual action. The list also includes
inactive views and collapsed groups. The draft identifies the area or the
block’s type and position. Its displayed contents stay private. Choose
**Close** to exit the picker.

With an independent personal widget, open **Create → Arrange widgets**.
Drag the widget to a location or click it and then the destination.
You can also group two widgets as tabs, try a different order with the
up and down arrows, or undo a move. Drag a tab into another group to
move it there. **Ungroup** restores the original locations. Check the
**Preview** before you choose **Apply**.

For custom behaviour choose **Create → JavaScript widget** and a location,
for example **Above composer**. Describe the result in your own words, such as
“Estimate reading time at two speeds and let me switch between them on click.”
**Create → Selection tool** prepares a request for a local transformation
such as sorting lines. The shortcut leaves the selection in place without
copying it. Review the whole draft before sending, including existing text.

1. The agent uses `compose_ui` to propose a design in that conversation. Pick where
   each widget should appear in the card below the reply.
2. Choose **Preview** to try the actual interface. **Details** lists the changes
   and button actions. **Show original** lets you compare. Inputs in preview
   widgets are temporary.
3. Continue in the same conversation, for example “Keep the buttons and add a tab
   showing progress on my tasks.” **Dismiss** drops the pending proposal.
4. **Apply** saves the design for all folders of this agent directory. **Undo**
   restores the previous version. **Redo** brings back the design you just
   undid. If another window applies a design, review the changes again.

### Arrange the message composer

Try “Move the model picker above the editor, keep Send on the right and add a
button to draft a review.” Choose **Create → Build with AI** or open **Ctrl+, →
Compose the interface → Composer**. Start with **Compact toolbar** or **Writing
mode**. Drag a control onto another in the diagram or use the arrow keys
to move it. Add or remove items by row. Widgets above the editor and in
the action area are eligible. With a plugin installed,
use **Layout to edit** to choose **My personal composer** or the plugin’s
composer. Enable the plugin again to use its new layout. **Edit composer**
above the draft opens the current layout directly. Choose **Standard
composer** to switch back temporarily.

**Guided form** replaces the editor with questions. Filling them out prepares
a message for review. You decide when to send. **Use standard editor** restores
the draft and images. **Use custom composer** returns to the form. You can
still interrupt the run even if you leave that control out of every row.

To adapt the controls to the situation, choose **New condition**, then
**Add layout**. Try a shorter toolbar for narrow screens, an attachment
picker when a file is present or a prominent Stop button during a reply.
The first matching condition wins. Changes wait until the current input
method composition ends.

### Float and dock widgets

Use **Create → Adjust sizes** to drag the column dividers or move them with
the arrow keys. Adjust the reading width, composer height and code size,
then review the result before applying it.

Under **Widgets → Group two widgets**, pick two personal widgets, a layout
and a destination. Try resizable panes or tabs. Choose **Link widgets** in
the widget editor to read a field published by another widget in the same
group. For example, reuse a note title in a button that drafts a message.
To tick a dashboard checkbox from the composer, link it to the composer
widget, turn on **Let this widget’s buttons change…** and choose the field
as the button’s target. Try it in preview without changing your inputs.

Choose **Create → Floating window** or **↗** on a docked widget. Drag its title
to move it and its lower right corner to resize it. You can also use the arrow
keys, **Shift** to move faster and **Escape** to restore the initial placement.
**Keep** saves the position and size. Drop the title onto any of the four
targets or choose a destination under **Dock**. A preview keeps these changes
temporary.

### Create, test and share a plugin

1. Choose **Create → Create a plugin with AI** and describe the widgets, data and
   gestures you want. The model can validate the manifest and ask for a test
   in the conversation. Review the code and choose **Test and reply to AI** or
   **Decline test**. The request expires after 90 seconds. AI can use a failure
   category and location to repair the code. To start without a model, open
   **Create → Manage plugins → Examples** and try **Focus time**.
2. Under **Preview → Review and test**, inspect access and source. **Test in
   isolation** checks the first render and samples up to four gestures per
   component with synthetic data. If a test fails, **Attach source and
   diagnostic** prepares a repair request. Review the manifest and your entire
   draft before sending it.
3. **Allow in preview** grants the listed access for this trial. JavaScript
   still waits for **Try code**. A model button opens the picker. You choose
   the model. A standalone widget asks before each native gesture.
4. **Install paused** saves the plugin. Open **Manage plugins → My plugins**
   and choose **Allow and enable**. Start individual JavaScript components with
   **Enable** on their widgets. A new default composer pauses the previous
   default plugin. To keep both active, choose a condition like **Empty draft**
   or **Widgets only**. Use **Give … priority** to decide between matching
   conditions.
5. Open **Versions, sharing and removal**, then share with **Copy plugin**
   or **Save JSON file** if your browser offers it.
   **Build from my widgets** creates a manifest from existing widgets. It
   includes code, text and initial values. Local input, memory and approvals
   stay on your machine. Under **Import or update**, pick a file or paste the
   manifest. Updates keep the same id, increase the version and require fresh
   approval. Search **My plugins** by plugin or widget name. **Prepare next
   version** loads the manifest and increments the version. The preview
   shows newly requested access. Use **Pause** or **Review removal** to
   retire a plugin.

AI can request installation in the conversation. Check the name, version and
requested access. **Install, allow and reply** enables the plugin. JavaScript
components still need approval. You can decline each operation. In **My
plugins**, use **Check live status** to see widget placement and rendering
failures. A request to verify the result lets you share the counts separately.
If the plugin provides a composer, this report also shows whether you’re
using it in this window.

In **Examples**, try **Adapt with AI**. The request names the original
example shipped with Sepia. Describe what to keep and what to change.
Any local copy you customized stays private.

To combine two plugins, enable **Session goal** and enter a goal. Enable
**Focus time** to bring it into the timer through a named slot. Pause
**Focus time** under **My plugins** to move the goal back to the workshop.
Under **Widgets and settings** you can pause individual widgets. Local
preferences stay separate from the exported manifest. Under **Preferences**,
choose **Adjust with AI** and try “Hide the word count below the timer”.
Check the proposed values before applying them to all threads. Your previous
values stay on this device.

In **Examples**, try the **Writing desk**. Enable it and choose **Edit brief**
to see the topic, audience and format on the left and the request and review
list on the right. **Prepare outline** and **Prepare draft** use those three
fields. Personal notes stay in the thread. On a small screen, try `//plan`
and `//draft` in the composer.

Under **Versions, sharing and removal**, choose **Keep this version**. In the
**Local catalog** you can find a saved or recent version, compare its access
and restore it paused while keeping other plugins intact. You can also share
the catalog as a JSON file.

The [plugin format guide](docs/studio-plugins.md) includes an importable
example and the supported actions.

### Variants and gallery

Ask “Show me three composer options, one compact, one for writing and one
for code.” **Create → Compare variants** prepares this request. Choose a
**Variant** in the reply or during preview. Each option retains its placements
and trial inputs in this window. **Refine with AI** continues from your
selection. **Apply** keeps only the selected design and drops trial inputs.

You can also build a design with **Ctrl+, → Compose the interface**. Start in the
**Gallery** with **Writing**, **Project tracking**, **Reading** or
**Public speaking** to preview a
palette, a layout and new widgets alongside your existing ones. Choose
**Refine with AI** to continue from this preview.

In **Public speaking**, open **Rehearsal** and choose **Try code**. Draft a
speech in the composer. The time estimate uses only the word count. Move the
sliders to change the pace or target duration. **Draft · Adapt for speaking**
adds an instruction above your draft for you to review before sending.

You can also create a card
under **Widgets**, add blocks, rearrange them, and
choose a location. A **Central view** becomes a tab alongside the conversation.
A **Global page** also appears in the session sidebar.
**Layout** controls colours, columns, the workshop, typography and the composer.
**Designs** keeps named versions. In **Source**, select a JSON file or paste
a design. Choose **Preview** to try it before applying it.
**Original interface** opens a preview before any reset. Up to twelve design
changes can be undone.

Under **Layout → Colours by area**, choose the entire interface, the message
composer, conversation and views, session sidebar, workshop or header and tabs.
Widgets inherit their area’s colours. **Use global colours** clears overrides
only in the selected area. Try “Give just my composer a dark green background
and mint buttons. Keep the conversation light.”

For a single widget, use **Widget colours** in the **…** menu
of one widget. Set the paper and accent, with optional dark mode overrides.
Clear a field to inherit its colour. Sepia adjusts text contrast. You can ask
“Give my notepad lavender paper by day and a midnight blue background in dark
mode. Keep the other colours.”

Choose **Block appearance** in the editor to change the background, corners,
font, text size, spacing, alignment and width of one item or group. Add an icon
or mark a button as primary. Try “In my dashboard, centre the title and enlarge
the token count. Leave the other blocks as they are.” **Reset to inherited
appearance** clears this section’s choices and keeps the content.

To reuse a widget, open its **…** menu and choose **Save to gallery**.
Under **Gallery → My widgets**, **Add a copy** inserts it into the current
design along with its linked views. The gallery holds twelve personal templates.
**Copy widget** prepares JSON you can paste in **Source**. **Add widgets only**
keeps your layout. Copies include initial values and omit personal entries.

Use **Group in → Row** and **Add block** to put a new button beside an
existing field. Or ask “Group this field and a Plan button on the same line.”
**Ungroup** removes a group that has just one child.

You can combine both workflows. Move a proposed widget and choose **Refine
with AI**, or open it in **Widgets** and choose **Edit with AI**. Sepia attaches
the design to your draft. On a nested block, **Edit block
with AI** identifies its position so you can target one of two similar
buttons. Choose **Detach** to remove the design before sending.
When you send the message, the host prepares this design in the thread and the
agent can inspect its structure. Neither its JSON nor private input values are
added to your message. If another window changed the proposal, your draft waits.

Try **My day**. Check two of the three tasks and the progress bar shows 67%.
Use **Local calculations** to combine fields, session facts and earlier results.
Blocks can appear conditionally. For example, ask “Add a session counter, a +2
button and a message when I reach four.” The page computes the results locally.
When you undo a layout change, compatible fields retain their latest values.

Use **Writing goal** to choose a word count with a slider. Progress updates
as you type. Ask “Show a reminder above my message at 200 words.” To set it
yourself, add a condition on a block with `{{words}}`, **Is at least** and 200.

In **Message formatting**, select a word and click **Bold** to wrap it in
double asterisks. A button can also insert text at the cursor or add a paragraph
at the beginning or end. In **Writing horizon**, the sun’s position follows the
word count. Ask the agent to change the scene, or edit the shapes and coordinates
in **Illustration**. The drawing receives only counts from the draft.

To write with the keyboard, add **Writing shortcuts** from the gallery.
Type `//` in the message followed by a few letters, such as `//rev` for
**Review**. Use the arrows to choose, Tab or Enter to replace the token at
the cursor, and Escape to close the list. Review the draft before sending it.
Ask “Add a //plan shortcut to prepare a three-part outline” or fill in
**Shortcut after //** on a **Prepare draft** button. Single-slash commands
stay unchanged.

Combine grids, tabs, tables, charts and input controls. In text, `{{model}}` shows
the current model and `{{local.topic}}` shows this widget’s `topic` field.
To add a reference without typing it, select the text to replace, open
**Choose data** and click **Insert**. Choose a session fact, a local input
or a calculation. In a calculation, place the caret in the argument to replace.
Writing buttons prepare a draft for you to send. A button can also open the
settings for appearance, language, agent execution, interface design or keyboard
shortcuts. Widgets cannot approve permissions, run commands or load external code.
By default, the host’s `sepia/studio.json` holds personal
input separately from named designs and data returned by `compose_ui`. Sending a
draft shares its visible text with your model, including values inserted by
buttons. Keep secrets out of widgets.

For separate notes and a checklist in each conversation, try **Conversation
notebook**. You can also ask “Keep the inputs in this widget separate for each
conversation” or choose **Remember inputs → Per conversation in this window**.
**This conversation · temporary** marks inputs and code activations held in
memory. They follow a new draft on first send and disappear on reload.
Switching modes does not transfer values. Other widgets keep their settings.

### Managing shortcuts

In **Widgets**, search by title or id and filter by location, visibility or
JavaScript. Move widgets up and down within the same location and choose
an icon in the editor. **Pinned by default** sets the initial shortcut
for pages and views.

Open **All pages** from the sidebar or **Views and pages** next to the chat
to reach unpinned entries. The pin button changes shortcuts for this window
and design only. An unpinned entry stays open until you switch tabs. In chat
try “Pin my tracker with a clock icon and keep Statistics in the menu.”

### Widgets with custom logic

Ask in chat, “Above my draft, show how long it would take to read aloud at
160 words per minute. Add two buttons to adjust the speed in steps of 20 and
remember my choice.” You can also start with **Gallery → Reading time** or
**Topic wheel**.

1. Expand **JS source** to review the code and its requested inputs. Choose
   **Preview** and **Try code**. The test uses temporary values. Switching to
   the original design stops the test.
2. After **Apply**, choose **Enable** on the component. Activation and widget
   choices are saved across sessions. **Pause** keeps your choices. To clear
   them, expand **JS source** and click **Clear component memory**.
3. Use **…** to edit the code or its inputs. Changing either requires a new
   activation, including when a granted field changes type or label.
   **Include code in draft** prepares a request for the AI with
   the full source visible. Review it before sending. Ordinary AI inspection
   gives the structure and names of inputs.

If a component fails, **Include code for a fix** prepares a draft with the
source and a short diagnostic, including a line or block location when available.
Review the code before sending. The diagnostic omits field values, component
memory and the exception text.

Components run synchronous JavaScript in isolated QuickJS. They can draw
Sepia blocks and offer text for you to insert on a click. They have no
access to the page, network, files or messages. Private memory is limited
to 4 KiB. Only a button, slider, checkbox, counter or choice event can update
it. In **Reading time**, try the speed slider or turn on **Silent reading**.
Copies and exports include the source. Activation and memory stay behind.

In **Widgets**, add a **JavaScript component** to try this example. With
`words` as its only input, replace its source with the following code.

```js
if (event === "mark") state.start = data.words ?? 0;
const written = Math.max(0, (data.words ?? 0) - (state.start ?? 0));
return h("row", null,
  h("stat", { label: "New words" }, written),
  h("button", { event: "mark" }, "Start over")
);
```

Try **Gallery → Lists from selection**. Select a few lines in the draft and
click **Selection · Checklist**. Only this click provides the selected text
to the component. Compare both versions and choose **Replace selection** or
**Keep original**. You can undo the replacement before the next edit. The
component cannot save the selection in its memory.

See the [component authoring guide](docs/studio-components.md) for inputs,
events and supported blocks.

## Agent settings

Ask in chat, for example “Limit my commands to thirty seconds and launch at
most two subagents per batch.” **Create → Agent settings** can start the request.
**Review** shows current and proposed values. Edit the fields if needed, then
choose **Save settings**. You can also ask for a refinement or dismiss the
suggestion. Choose a subagent profile in the local list. The agent gets neither
its name nor its id. Applying a visual design never accepts execution settings.

Open **Ctrl+, → Agent settings** in the application or browser. In a pi terminal,
use **`/harness`**, choose a section and edit a value. **Save** commits the draft.
Closing the settings discards unsaved edits. **Reset** or an empty numeric field
restores the suggested default. **Reload** discards your draft and reads the
latest settings, for example after a change in another window.

- **Tool calls** limits concurrent external calls in one batch. Pi prepares the
  whole batch before execution. Excess calls are refused and the agent can retry
  them in the next step. Zero keeps pi’s behavior.
- **Shell** limits the `bash` tool’s duration in milliseconds and the bytes kept
  from the end of its combined output. Shorter timeouts requested by the model
  still apply. Zero keeps the native behavior for that field.
- **Subagents** controls depth (zero disables delegation), active agents per
  parent and parallel launches per batch. A fallback profile applies when
  neither the call nor the definition specifies a model or profile. You can
  disable overrides in calls. Existing approvals and strict limits still apply.
- **Web** controls searches per run, default result count, default page length
  and request timeout. Zero results disables `web_search` and zero characters
  disables `web_fetch`. Zero searches per run removes the count limit. Existing
  site permissions still apply.
- **Built-in tools** switches `todo`, `ask_user` and LSP tools on or off.
  Permission prompts are independent of `ask_user`.
- **Conversation** sets whether to expand details and what Enter does during a
  run. Alt+Enter uses the other delivery mode. Changes apply immediately in the
  saving window and on startup in other windows.

Projects using the same agent directory share `sepia/harness.json`. Each
process reads limits at startup. Running sessions retain their limits. In
strict mode use the graphical settings to edit them. The strict terminal shows
its read-only snapshot. An unreadable or incompatible file is preserved and
sessions use defaults.

## Permission modes

The current mode appears in the footer. `Shift+Tab` (or `Alt+M`) switches to the next one;
`/permissions` offers all of them; `pi --permission-mode auto` starts directly in a mode.

| Mode | Behavior |
|---|---|
| `default` | reads are unrestricted; any edit or command that changes something requires your approval |
| `acceptEdits` | edits within the project pass; other commands require approval |
| `plan` | read-only; the agent presents a plan, and you choose the mode for what follows |
| `auto` | routine actions pass; a classifier model judges the rest and blocks risky actions |
| `bypass` | no more questions; only `deny` rules remain |

The default mode is `default`. To start in `auto`, set `"defaultMode": "auto"` in
`~/.pi/agent/sepia/permissions.json` (with the standalone binary:
`<data root>/agent/sepia/permissions.json`).

A resumed session (`pi --continue`, `/resume`) never starts in a more permissive mode than
the one you left it in, even with `--permission-mode`, and even when resumed from a
conversation running in a more permissive mode: switch to the desired mode once inside.
A session's mode is written to its file as soon as it starts, whether it came from a flag,
the default setting or the conversation that created it.

When a question appears, you can allow once, allow for the session, save the rule, refuse,
or refuse with an explanation (passed to the agent). Questions arrive one at a time:
a subagent's question waits until you have answered your session's question, and vice versa,
so a keystroke never answers a question other than the one you were reading.

Not every question offers all five choices. For a line that starts, or may start, a project
program by name (“Starts a program of the workspace by its name”, “May start…”), the question
does not offer to save a rule: a saved rule would apply in all your projects, where the same
line starts a different file. It offers once, or “Always allow bash(…) — this session”; for
a line containing `*` or `?`, which cannot be expressed as a rule, it offers once only.
An `allow` rule you write yourself for the exact line is still honored outside `plan`.
A write to a `PATH` directory and the question for pi's `grep` and `find` tools offer no rule:
allow once, or refuse (see “Programs the session starts by name” below).

A question too tall to fit on screen is shown across several pages: “Next” until the last
page, the only one offering approval; refusal remains possible on every page. The session
drawing the dialog splits it for its own screen: a subagent's question arrives whole and
is paginated like yours, as is an agent question (`ask_user`) or a confirmation, whose pages
offer “Next” or “Cancel”. A line too long for one page is split, and every piece except the
last ends with “↴”: the line continues on the next page without a line break at that point.
The scrolling web interface receives each question whole up to 200,000 characters, and in
pages of at most 200,000 characters beyond that (see “The web interface”).
In pi's terminal, pages are measured as pi draws them: word wrapping, wide characters, and
the rows taken by the reason and choices are counted so choices remain on screen below
what they approve. A page is as tall as the screen allows, above its choices: a taller
terminal means fewer pages (a 100-line write takes 4 pages in a 50-line terminal, 15 in a
24-line terminal). Every page of a write or edit repeats the affected file in its header,
including the page offering approval. A header longer than five rows (a path containing
line breaks) is paginated with the rest, beneath a short title. A terminal needs at least
19 lines to show a five-choice dialog in full: below that, enlarge the window before
answering. The task list above the editor is removed while a question is shown, leaving
the screen to the dialog, then returns. A free-text input field is not paginated.
Nothing is approved without being displayed in full in the question itself: a write appears
with all its content, an edit with every replacement, across several pages if needed.
In pi's terminal you therefore see the change twice, first drawn by pi above, then repeated
in the question: pi's rendering is not authoritative (it folds a long write, scrolls what
exceeds the screen, and renders a call from arguments that are not always those executed).
Characters that do not display as themselves (controls, formatting characters, invisible
characters, emoji variation selectors, flag tags, line separators) are spelled out
(`\x1b[2K`, `\u061c`), and “Always allow” is not offered for a line containing them, rather
than sending them to the terminal. This applies to characters in a command, in a write's
content and in a plan, which the question then renders itself instead of relying on pi's
display (a plan without such characters is still drawn by pi). The same applies to what
sepia displays outside dialogs: notifications, the task list, and an agent's call and result.
A rule too long for a choice is displayed with the command, and the choices refer to
“the proposed rule”.

### Auto mode

These pass without a classifier call: reads, edits within the project, recognized read-only
commands (`git status`, `ls`, `rg`…) and `mkdir`, `touch`, `mv`, `cp` within the project.
Everything else is judged by a model that sees your messages and the pending action, but
neither tool output nor the agent's prose: a malicious file or web page cannot speak to it.

- Blocked: the agent receives the reason and must change its approach.
- Three consecutive blocks, or twenty within the session: the question returns to you.
- Classifier unavailable, a response that is not a clear verdict, or a timeout: the question
  returns to you. Never approval by default.
- Action too long to show the judge in full: the question returns to you. A verdict on
  truncated text says nothing about the part cut off.
- Starting another agent from the shell (`pi`, `claude`, `codex`, `opencode`…) always comes
  back to you: it would work outside this session's controls. A family `allow` rule
  (`bash(codex exec:*)`) is not enough: only a rule for the exact line lets it through.
  The desktop application `sepia-desktop` counts as a pi (it starts the interface, which
  starts one pi per thread), by name, by path (`/usr/bin/sepia-desktop ~/projet`) or behind
  another program (`env sepia-desktop`), as do `sepia-desktop --help` and `--version`:
  `--version` is not one of its options and opens the window, and the rule makes no exception
  for `--help`, which answers without opening anything. A program that launches the shortcut
  installed by the package (`gtk-launch sepia`, `gio launch /usr/share/applications/sepia.desktop`,
  `dex`, `exo-open`, `kioclient5 exec`) is not parsed: the line is an ordinary command,
  requiring approval in `default` and `acceptEdits`, refused in `plan`, but judged by the
  classifier in `auto` without knowing that it starts the application. Asking bash what a
  name is (`command -v pi`, `command -V pi`) starts nothing: it is an ordinary command,
  except behind another program (`env command -v pi`), where every word counts.
  Sepia's own launchers also count, wherever their directory is, provided its `package.json`
  is named `sepia`: `node gui/server.ts` (the interface, which starts one pi per thread and
  answers its questions for whoever holds its address), `bin/pi-store`, `bin/pi`, named
  in full, by a pattern (`node gu*/server.ts`), through a link, including a link created by
  the same line (`ln -s gui/server.ts dev.ts && node dev.ts`), or behind a program that
  starts another, including a bare name (`cd gui && nohup node server.ts`,
  `cd gui && npx tsx server.ts`); what `find` finds and starts when a starting point is a
  launcher, its directory or the package directory (`find gui -name server.ts -exec node {} \;`);
  and every `find` that reads its starting points from a list (`-files0-from`) and starts
  what it finds, whatever the list contains and in any project, when the line shows the
  option—written before `find` (`find -files0-from liste -exec node {} \;`) or printed by
  the command feeding it (`echo -files0-from liste | xargs find -exec node {} \;`): the
  list is not read. Also counted are what `xargs` receives: words supplied by a command
  that prints its own words or by a here-string (`echo gui/server.ts | xargs node`,
  `cd gui && xargs node <<< server.ts`), and, when the line does not show them, what the
  command feeding it names if that is a launcher, its directory or the package directory
  (`find gui -name server.ts | xargs node`). A program in the read-only tables reads what
  it is given and does not execute it when `env`, `stdbuf`, `nice` or `timeout`, named as
  the PATH finds them, start it at the position where their grammar places the program,
  with words read as written (after their options, `env` assignments, the `timeout`
  duration): `cd gui && timeout 10 grep -n port server.ts`, `cd bin && env -i cat pi-store`.
  If a word consumed by their grammar can expand into several bash words (`env -u $X cat …`
  with an empty or whitespace-containing `X`, `"$@"`, an unquoted glob), this split is
  refused: every word counts again, and the launcher requires approval. Behind any other
  program that starts another (`flock`, `taskset`, `watch`, `chroot`, `nohup`, `strace`,
  `sudo`…), behind `env -S`, an option their grammar does not know or an abbreviated option,
  or a project file named like them (`./env`), every word may be the program started and
  therefore counts.
- An action naming the agent's configuration always comes back to you, in every mode except
  `bypass`: `.pi/`, `.git/`, pi's directory, instruction files (`AGENTS.md`,
  `AGENTS.override.md`, `CLAUDE.md`), and everything that configuration names to load or
  execute (both your configuration and the project's). In `settings.json`, these are the
  keys from which pi loads or starts something (an extension, package, skills, the shell,
  the command prepended to every command, the editor); in `mcp.json`, each server's command
  line (program, arguments, variables, working directory) and values pi executes when they
  begin with `!` (a header, a variable, a client secret); in `models.json` and `auth.json`,
  every value beginning with `!`, which pi executes to obtain a key or header
  (`"apiKey": "!outils/cle.sh"`), including when `!` is written as an escape or the value
  follows a comment. Other keys name nothing: a server description or provider name does
  not turn a project directory into “the agent's configuration”. What is named is protected:
  a file together with its directory and modules it imports through relative paths; a
  directory together with its contents and what its `index` or `package.json` starts.
  The same applies to extensions pi discovers itself (`.pi/extensions/`) and what they
  import, an extension passed through `--extension`, every `node_modules` in a project
  configuring pi, and git commands that rewrite repository configuration (`git config`,
  `git remote`, `git submodule`). A name is read as its loader reads it:
  `node outils/serveur` names `outils/serveur.js`, `python3 -m a.b` names `a/b.py`, and
  `${VARIABLE}` is substituted as pi substitutes it. A named file that does not exist yet
  is likewise protected when the word is a filename—a slash or a short extension
  (`"args": ["serveur.js"]`, `"main": "index.js"`); a flag (`-y`) and a package name are not.
  A `pi.extensions` entry in a package's `package.json` is read as pi reads it: a directory
  covers every extension it contains and any added later; a pattern (`../src/plugins/*.ts`)
  covers what it names now and would name later. When a setting names the project itself
  as a package or extension (`"packages": [".."]`, a project developing a pi package and
  loading itself), what pi loads there is protected: what its `package.json` names, its
  `index`, its `extensions/` directory. A directory containing the project, named as a
  package or extension (an entire installed monorepo of pi packages, a directory of extension
  projects), is read as pi reads it: what its `package.json` names inside the project
  (path or pattern, present or absent), what its `index` imports, the extensions in its
  `extensions/` directory and their imports, and, when read as an extensions directory,
  every script and directory it contains, including the project's own `pi.extensions`
  entry or `index`. In such a monorepo, the files pi loads from the package where you work,
  the directory of each entry and its imports require approval in `acceptEdits` and `auto`;
  the package's tests, documentation, scripts and `package.json` follow the mode. If its
  manifest names the package directories themselves through a pattern
  (`"extensions": ["packages/*"]`), each package is taken as a whole: every write there
  requires approval, including tests and `package.json`. The `skills`, `prompts` and `themes`
  settings naming the project are not followed this way: what pi loads through them can
  be written without a question. The question then says “Changes what the agent's
  configuration names” for a pi tool that writes, and “May change what the agent's
  configuration names” for a shell line, which names the location without saying whether
  it writes there; likewise “Changes” or “May change the agent's own configuration” for the
  configuration itself. What a read-only command (those in the tables: `cat`, `head`,
  `grep`, `du`, `git diff`…) merely reads there does not count: in a project containing
  `AGENTS.md`, `du -sh *` is judged as in a project without it (in `auto`, by the classifier).
  A line reading through another program (`sed -n 1p AGENTS.md`, `awk 1 AGENTS.md`,
  `jq . .pi/settings.json`) still requires approval, with “May change the agent's own
  configuration”. Things to know:
  - a directory named by a server's command line is treated as its code, regardless of
    the program starting it (`go run ./cmd/serveur`, `env … node ./serveur`,
    `npx tsx ./serveur`). Only servers known to work on what they are given (the reference
    filesystem and git servers, `@modelcontextprotocol/server-filesystem`, `mcp-server-git`)
    leave the directory after their name unrestricted, launched directly or through
    `npx -y`, `uvx`… with no other option: with `npx -p paquet node ./serveur` or
    `uvx --from paquet python ./serveur`, the command line after that is what starts,
    and the directory is protected. With another server, edits in that directory come
    back to you;
  - when a server launches the project itself (`node .`, `go run .`), only its entry points
    and what they import through relative paths are protected: protecting the rest of the
    project would require asking you about everything;
  - what a server's command line names with a bare word, and which does not exist when the
    session starts, is not protected: with `"args": ["server.js"]` in `.pi/mcp.json`,
    writing `server.js` requires no question in `acceptEdits` or `auto` (written as a path,
    `dist/server.js`, it is protected whether present or absent). The same applies to the
    `main` of a `package.json` that has not been built yet (`build/main.js`) when a server
    launches the project itself (`node .`). A known limitation, still open;
  - what a program loads by itself is not followed: a dynamic import, plugins read from
    a directory, and modules a language names other than through relative paths (Go or
    Python packages in the rest of the project). If your server loads code from a project
    directory, add an `ask` rule on that directory (`edit(greffons/**)`);
  - in a repository with several projects, a subproject's `.pi/` directory is protected
    like every `.pi/`, but what its configuration names is protected only in a session
    started from that subproject: from the root, pi does not read that configuration,
    and neither does sepia. If you sometimes start pi at the root and sometimes in
    `paquets/api`, add an `ask` rule on the code that `paquets/api/.pi/` starts.
  - `ln` creates its link in the directory given last or through `-t`, under the target's
    name, and in the command's working directory when it has just one operand: this entry,
    which no word in the line names, is a location the line writes. `ln -s autre/.pi .`
    and `ln -sf ../modèle/AGENTS.md src` (which creates `src/AGENTS.md`) require approval
    with “May change the agent's own configuration (…)”, even under an `allow` rule on
    `ln` (`bash(ln:*)`). A link created under the name of a directory above that
    configuration or what it names, where no directory exists (`ln -s ailleurs .agents`,
    `ln -s autre/.agents .`), likewise requires approval: what would later be written
    under the other name would be read under this one (“May put another folder in the
    place of one above the agent's own configuration (…)”, or “… above what the agent's
    configuration names (…)”). Two limitations, where the line goes to the classifier
    in `auto`: such a directory already exists and the line removes it, then replaces it
    with a link under its name (`mv .agents ancien && ln -sT ailleurs/.agents .agents`,
    when `.agents` contains no skill); or a link is created at a location named only by
    a pattern's `**` (`ln -s ../ailleurs/arbre paquets/b`, when that tree contains a
    `node_modules` and the project configures pi), because a link's destination is not
    traversed.
- Programs the session starts by name also come back to you, in every mode except
  `bypass`. Pi looks for `rg` and `fd` for its `grep` and `find` tools in its `bin/`
  directory (`~/.pi/agent/bin`), then in its own process's `PATH`, and bash searches
  that same `PATH` for each command in a line. A directory in that `PATH` lying inside
  the project therefore contains programs started without any path showing it: a
  repository's `bin/` placed first by its `devbox.json` (as in this repository),
  `.devbox/virtenv/…`, the `bin/` of a Python virtual environment activated before
  starting pi, a `node_modules/.bin`. The `PATH` is read when the session starts.
  - Writing to such a directory requires approval: a write, edit, redirection, `mkdir`,
    `touch`, `cp`, `mv`, `chmod`, a link. The reason says “Changes a folder of the PATH”
    for a pi tool that writes, and “May change a folder of the PATH” for a shell line,
    which names the location without saying whether it writes there. No `allow` rule
    lets this write through, and the question offers no “always”: allow once, or refuse.
  - The directory counts by the path written in `PATH`, the path the kernel reaches,
    and the path obtained through the name of every symbolic link traversed to reach it
    (`…/default-2-link/bin` for an entry `…/default/bin` whose `default` links to
    `default-2-link`), whenever that path lies under a project root (the directory where
    pi started, or a directory in `additionalDirectories`). An entry `~/…` counts both
    as the directory bash makes of it under your home and as a directory literally named
    that; so does `~nom/…` when `nom` is the user starting pi (their directory in the
    user database, regardless of `$HOME`). A relative entry (anything that is not an
    absolute path: `bin`, `./node_modules/.bin`, `~+/bin`) counts as the directory of
    that name under every project root and under the session's or subagent's working
    directory: a subagent given `src` (`cwd`) cannot write `../bin` without your
    approval, nor can one given the `PATH` directory itself.
  - Any other entry bash turns into a directory (`~autre/…`, `~-`, `~1`) names a directory
    sepia cannot identify: it is not protected, and a line whose name bash searches for
    as far as that entry requires approval in every mode except `bypass` and is refused
    in `plan`, whatever the program (“May start a program of a folder of the PATH this
    cannot name (cat is looked up in ~autre/bin, an entry bash reads as the home of another
    user, the directory it came from or one of its stack)”). A name found in an earlier
    entry is unaffected, as is a name another program looks up (`env cat`, `xargs cat`),
    which reads the entry as a directory literally named that.
  - Moving that directory or a directory above it, putting a link in its place, or moving
    or copying a link or a tree containing one there likewise requires approval: the
    same names would start different files. The reason is “May change a folder of the
    PATH” when the line names the directory or its contents, and “May put another folder
    in the place of one the session starts programs from” when it names none of them
    (a directory not yet created, a link above it). This also applies to every symbolic
    link the kernel traverses to reach an entry's directory, whenever the link lies
    within the project (`.devbox/nix/profile/default -> default-2-link -> …`): changing
    its target, moving it or overwriting it requires approval, however the line names it.
    Writes beneath such a link through its name are judged at its destination, and the
    entry's directory also counts under that name: writing `…/default-2-link/bin/npm`,
    or removing the link, creating a directory in its place and writing there
    (`rm lien && mkdir -p lien/bin && cp x lien/bin/npm`), requires approval like a write
    to the `PATH` directory. Removing the link without replacing it (`rm lien`,
    `unlink lien`) does not require approval for this reason: the entry then leads
    nowhere, and the line goes to the classifier in `auto`.
  - After a command that may have removed the directory (`rm -rf outils && ln -s autre outils`),
    the link, move or copy that restores it also requires approval. “After” is not read
    solely in textual order: a command counts as following everything that can start
    before it finishes (a loop restarts its commands, a background task runs alongside
    what follows; details appear under “Rules” below). With the entry `a/outils` in
    `PATH` and an existing directory `a/outils`, `mv autre a` alone puts `autre` inside
    `a` and follows the mode; `rm -rf a; mv autre a`,
    `until mv autre a; do rm -rf a; done` and `mv autre a & rm -rf a` require approval
    (“May put another folder in the place of one the session starts programs from”),
    whereas `mv autre a; rm -rf a` does not for this reason. What `find` executes
    (`-exec`, `-execdir`, `-ok`) is read as a move, copy or link when that is what it is,
    with the `find` starting point substituted for `{}`: with the entry `later/bin`,
    `find later -maxdepth 0 -exec mv {} old \;` requires approval like `mv later old`.
    The cost: with a `PATH` directory inside the project, a `find` started from the root
    that moves, copies or links what it finds (`find . -name '*.bak' -exec mv {} {}.old \;`,
    `find . -name '*.md' -exec cp {} docs/ \;`) requires your approval in `auto` instead
    of going to the classifier; `find . -name '*.bak' -exec rm {} \;` does not.
    These are not parsed this way and go to the classifier in `auto`:
    `echo later | xargs -I{} mv {} old`,
    `find later -maxdepth 0 -exec sh -c 'mv "$1" old' sh {} \;`,
    `find later -maxdepth 0 -delete`. Two other limitations, where the line goes to the
    classifier in `auto`: a pipeline is read in textual order although its commands
    run concurrently (`mv autre a | rm -rf a`), and the first command after
    `function nom {` is not read as a move or copy (`function f { mv autre a; }; f`
    when `a` does not yet exist; written `f() { mv autre a; }; f`, the line requires
    approval). A line naming the `PATH` directory itself requires approval anyway
    (`ln -sT autre outils | rmdir outils` with the entry `outils`).
  - A project root is not treated as a `PATH` directory, even when `PATH` names it:
    an empty entry or `.` while pi works at the root, a session started in the `PATH`
    directory itself, a directory in `additionalDirectories` that is on `PATH`.
    The entire project is there: writing there does not require approval for this reason;
    lines that start a name resolving there do. Any name, not just those sepia knows
    (`jq` resolving to `./jq`): the line requires approval in `default`, `acceptEdits`
    and `auto`, is refused in `plan`, and a family `allow` rule (`bash(jq:*)`) is not
    enough, since the agent could have placed the file there itself.
  - Under a relative entry, a name sepia does not know (`tsc`, `npm`) is an ordinary
    command only if it resolves in a directory protected by the session and all its
    subagents: the directory that entry names under a root. A name the entry finds
    elsewhere requires approval when started, regardless of a rule naming its family:
    after a `cd` (with `./node_modules/.bin` in `PATH`,
    `cd packages/web && tsc --noEmit` yields “Starts a program of the workspace by its
    name (tsc is …/packages/web/./node_modules/.bin/tsc)”), or under a subagent's working
    directory alone, which the parent session can write like the rest of the project.
  - A name sepia treats as a machine program (read-only commands, `cat`, `ls`, `git`,
    `grep`, `rg`…, and `mkdir`, `touch`, `cp`, `mv`) that `PATH` resolves to a project
    file is not that program. The line requires approval in every mode except `bypass`
    (“Starts a program of the workspace by its name (cat is …/bin/cat)”) and is refused
    in `plan`, where the refusal explains why (“Read-only mode: starts a program of the
    workspace by its name (cat is …/bin/cat)”). In `auto` it returns to you instead of
    going to the classifier, which cannot see where the name leads. A family `allow`
    rule (`bash(cat:*)`) is not enough: only a rule for the exact line lets it through,
    and the question offers one only for the session.
    The name is searched for as bash searches for it (the first entry containing an
    executable file with that name), including behind `env`, `command`, `nice`, `xargs`,
    `time`, a shell or `find -exec`, and from every directory the line visits when `PATH`
    has a relative entry. If the line goes to a directory named by a variable or
    substitution (`cd "$dir" && cat f`, `for d in …; do cd $d; …`,
    `env -C "$d" cat f`) and `PATH` has a relative entry, it requires approval, including
    in `auto`, and is refused in `plan`, whatever program it starts by name:
    “May start a program of the workspace by its name (cat is looked up from the directory
    a command runs in, and the line goes to one a variable or a substitution names)”.
    The same applies to a project directory that does not exist when checked and which
    no `mkdir` in the line creates (`cd nulle-part && cat f`, `git clone … && cd x && make`,
    the string a launcher substitutes in `xargs -I{} env -C {} cat f`): “… and the line
    goes to one that is no folder as the files stand”. For an option (`-C`, `--directory`,
    `--chdir`), this applies only behind a program that starts another (`env -C`,
    `xargs … -C`) and for `git` before its subcommand (`git -C packages/web status`);
    it does not apply to `make -C build`, `grep -C 3`, `ssh -C hôte`, a directory outside
    the project (`cd /app` in `docker exec … sh -c '…'`), or a directory the line creates
    (`mkdir -p out && cd out`). The cost: under a relative entry,
    `cd packages/web && tsc --noEmit` requires approval in `auto` until `packages/web`
    exists. An entry written with a tilde counts as relative here: a program other than
    bash reads `~/bin` as a directory named `~`. Without a relative entry, nothing
    changes for these lines.
    Anything in a project directory belongs to the project, including a link: a
    `bin/cat` link to `/bin/sh` is not `cat`, since whoever writes the directory chooses
    the link's destination. Only a directory the project contains solely through a link
    (a package manager's profile, `.devbox/nix/profile/default/bin`) retains the machine's
    programs. One exception: when the session works from your home directory or a
    directory containing it, anything in a directory named in full by `PATH` under
    that root (`~/.cargo/bin`, `~/.local/bin`) is your installation, not a project
    program: `rg` and `fd` run there without a question, both in command lines and for
    pi's `grep` and `find`, including in `plan`. Writes there still require approval.
    Limitation: a project's `bin/` that you placed in `PATH` as a full path is then
    treated as your tools.
    `egrep` and `fgrep`, which on many machines are scripts starting `grep` by name,
    are looked up along with it. Bash builtins (`echo`, `pwd`, `test`, `cd`…) are not
    looked up: bash does not consult `PATH` for them. Neither are their arguments
    (under a relative entry, `cd "$dir" && echo cat` goes to the classifier in `auto`,
    just as without that entry), nor a builtin behind `command` or `builtin`
    (`command echo x`). `exec echo x`, however, starts the `echo` program: that name
    is looked up, as is a name behind `time`, `eval` or `coproc`, and a builtin disabled
    by the line (`enable -n echo; echo x`: “Starts a program of the workspace by its
    name (echo is …/bin/echo)”).
  - Where sepia cannot determine which words name what a line starts, every word that
    is one of these names counts (“May start a program of the workspace by its name”):
    this is the case behind an unknown program (`chronic cat f`). The line returns
    to you in `auto`, and a family rule is not enough. A pattern in place of a command
    (`ca[t] f`) can name any program: the line requires approval in every mode,
    including `bypass`, and is refused in `plan`, with the reason from the built-in
    rule on pi credentials (“May run a command that rule bash(pi auth:*) denies”).
    A line consisting only of read-only commands or file commands is unaffected:
    their arguments are text to them (`grep cat notes.txt`). For this check,
    `command -v nom` and `command -V nom` start nothing: the names supplied do not
    count. `command -p nom` starts `nom` from the machine's standard directories,
    regardless of `PATH`: that word is not looked up, but what the program starts
    by itself is (`command -p git diff`), as for a git-specific program named with
    a hyphen (`git-diff`). A command held in a variable for another program
    (`export FZF_DEFAULT_COMMAND='rg --files'`) is reported as “May start”, not “Starts”.
  - What git and rg start by themselves is looked up along with them. Git starts
    programs without any word in the line showing it: the filter your configuration
    names (`git-lfs` even for `git status`), the signature-verification program
    (`gpg`, `gpgsm`, `ssh-keygen`), a `textconv` driver, an external diff. These names
    are not a list maintained from memory: sepia reads the configuration git reads
    outside the repository (system configuration, yours, files they include regardless
    of condition, `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n`,
    `GIT_CONFIG_PARAMETERS`) as git reads it, character by character: a value continued
    across lines in the middle of a word, a comment ending with a backslash, a byte-order
    mark at the start of a file. For each value, except those of keys that start nothing
    on a read-only line, it records what it names through both ways git starts a program.
    First, what a shell given that value starts: the command word of each part of the
    line and what a known launcher receives (`env`, `sh -c`…), never an argument
    (`clean` and `smudge` in `git-lfs clean -- %f` are not names); a value sepia cannot
    parse as a command line retains every word. Then the entire value, unchanged, for
    what git starts without a shell (`gpg.program = /chemin/mes outils/gpg`; a `~`
    there is a character in the name, not your home directory). An included file's path
    (`include.path`) is followed: it is not a program name. Environment variables
    naming a program (`GIT_EXTERNAL_DIFF`, `PAGER`, `EDITOR`…) are read the same way.
    For rg, when `RIPGREP_CONFIG_PATH` is set, its options file is read as rg reads it,
    one argument per line: only the complete value of an option taking a command
    (`--pre`, `--hostname-bin`), after its `=` or on the next line, is a program;
    programs rg starts for compressed files count only when a line in that file requests
    them (`--search-zip`, `-z`). A pattern (`--glob=!.git/*`), a type or an exclusion
    file is not a program. The environment used is pi's process environment when the
    session starts. This configuration and these variables are read for every git or
    rg line. A word that is a path names its file without `PATH` when the system can
    execute that file. When the value passes it to an interpreter—a shell, `node`,
    `bun`, `deno`, or bash's `.`/`source`—the file is a script to read: being readable
    is enough, even without execute permission, as pi's write tool leaves it
    (`sh ./tools/differ.sh`, `bash differ.sh`, `node ./tools/differ.js`,
    `. ./tools/differ.sh`, `sh -c '. ./tools/differ.sh'` require approval like
    `./tools/differ.sh`). A name reaches the project only through `PATH`: it is looked
    up only if a `PATH` entry leads there; a shell or `node` script is opened from the
    directory where git starts it, while a `.`/`source` script is searched for in
    `PATH`, then in that directory. A relative path, and a name under a relative
    `PATH` entry, are looked up where git starts the program: at the worktree root,
    at the root of each repository checked out inside it (a submodule), and in the
    command line's directory. When one of these words thus leads to a project file,
    every git (or rg) line requires approval in every mode except `bypass` and is
    refused in `plan`: “May start a program of the workspace by its name (git-lfs,
    which filter.lfs.clean of …/.gitconfig names for git, is …/bin/git-lfs)”, or, with
    no `PATH` directory in the project, “(./scripts/differ, which diff.external of
    …/.gitconfig names for git, is …/./scripts/differ)”. The question offers a session
    rule, never a saved one. Two forms remain outside this parsing: a script the
    interpreter finds under a different name from the word (`node ./tools/differ`
    for `tools/differ.js`, since node adds `.js`), and a script another command in
    the value passes through standard input (`cat ./tools/differ.sh | sh -s`).
    When sepia cannot read this configuration as git does, every git line requires
    approval the same way, and the reason explains it: a file git refuses
    (“…/.gitconfig, a configuration git reads, is one git refuses at line 3”), a
    file larger than one megabyte (“… cannot be read: larger than 1048576 bytes”),
    files together exceeding that size (“the files of the configuration of git hold
    more than the 1048576 characters that are read”), more than 16,384 distinct words
    (“the configuration and the environment of git name more programs than the 16384
    that are looked up”), or a value that could start something and contains a
    non-text byte (“… holds a byte that is no text: the file it names cannot be
    looked up”).
    What this configuration names is treated as your choice: its files are therefore
    protected wherever they are. At session startup (and on `/reload`), sepia records
    every file git looks for outside the repository (system configuration,
    `~/.gitconfig`, `~/.config/git/config`, or paths named by `GIT_CONFIG_GLOBAL`,
    `GIT_CONFIG_SYSTEM`, `XDG_CONFIG_HOME`), every file included by one of them
    (regardless of condition), and the file named by `RIPGREP_CONFIG_PATH`, whether
    present or absent, both by the given name and by the file the kernel reaches.
    When a connection started bash and that shell's level is below 2 (`ssh hôte pi`,
    meaning `SSH_CLIENT` or `SSH2_CLIENT` is in the environment), it likewise records
    the file named by `BASH_ENV`, the system bashrc files (`/etc/bashrc`,
    `/etc/bash.bashrc`) and the home directory's bashrc, along with files those read
    through `.`/`source` (a name without a slash is not followed: bash searches for
    it in `PATH`). Changing them requires approval in every mode except `bypass`
    and is refused in `plan`, with no “always”: “Changes the configuration git reads,
    where it is told what to start by itself (…)” for a pi tool that writes,
    “May change the options ripgrep reads, where it is told what to start by itself (…)”
    for a shell line naming rg's file. The same applies to moving or copying a tree
    containing such a file; putting a link in place of a directory above it that does
    not yet exist; or changing the target of a link traversed to reach it: the link
    replaces the directory or link (“May put something else in the place of the
    configuration git reads, or of a folder or a link on the way to it”).
    Creating a link with its name in its directory (`ln -sf ../ailleurs/gitconfig dotfiles`,
    `ln -sf -t dotfiles ailleurs/gitconfig` when the file is `dotfiles/gitconfig`)
    writes that file: `ln` creates its link in the directory given, under its target's
    name, and the line requires approval like one changing it by name (“May change
    the configuration git reads, where it is told what to start by itself
    (…/dotfiles/gitconfig)”). An `allow` rule on `ln` (`bash(ln:*)`) does not let such
    a line through; a link elsewhere pointing to the file, or in its directory under
    another name, is unaffected. This matters whenever these files lie in the
    project: a checkout of your dotfiles linked from `~/.gitconfig` (GNU stow), a
    project file your configuration includes, a session started from your home.
    It also applies outside the project: in `auto`, writing `~/.gitconfig` requires
    your approval instead of going to the classifier. Things to know: a file your
    configuration starts including during the session is protected only in the next
    session or after `/reload`; a relative path (`GIT_CONFIG_GLOBAL=conf/gitconfig`)
    is read from the session's directory and the project root; when one of these
    files lies at the project root under a name without a dot, a loop over `*`
    (`for f in *; do echo "$f"; done`) requires approval in `auto` instead of going
    to the classifier, as with a `PATH` directory at the root; installing your
    dotfiles through links made in your home (`ln -sf dotfiles/.gitconfig ~`)
    requires approval in `auto`, like the same link written with its explicit name;
    a program writing such a file without naming it (`rsync -a autre/ git/`,
    `tar -x`, `git checkout`) is not detected; `git config --global …` requires
    approval with the reason for the repository's file (“May change the agent's
    own configuration (…/.git/config)”).
    The same applies to the file bash reads before each line when pi's environment
    names it (`BASH_ENV`): pi starts every line through `bash -c` with its own
    environment, and bash executes that file before every session command, including
    read-only commands. Changing it requires approval in every mode except `bypass`
    (“Changes the file bash reads before each line it runs, where it is told what
    to start by itself (…)”), whether it exists or not, wherever it is. Things to
    know: if `BASH_ENV` contains `$`, a backtick or a backslash, bash expands it
    before reading it as a filename; sepia does not follow that expansion and
    therefore protects no file in that case. Startup files for another shell
    supplied through `shellPath` are not recorded.
    Likewise for a hooks directory named by that configuration (`core.hooksPath`
    in your file, the system's, an included file or the environment): it is read
    like the repository's own hooks directory. A read-only line can trigger two
    hooks: `post-index-change` (git refreshes its index) and `reference-transaction`
    (with a `textconv` driver whose cache is enabled, `diff.<pilote>.cachetextconv`,
    a `git diff`, `git log -p` or `git show` writes a ref). They are looked for at
    the worktree root and every repository checked out inside it, from which git
    reads a relative directory, whatever the configuration of such a driver says.
    If either is a project file, every git line requires approval and is refused
    in `plan`: “May start a program of the workspace by its name (post-index-change,
    the hook git starts in .githooks, which core.hookspath of …/.gitconfig names for
    git, is …/.githooks/post-index-change)”. Your own hooks directory outside the
    project is not inspected, nor is a project directory containing only commit
    hooks (`pre-commit`, `commit-msg`, `pre-push`). The cost: a hooks directory
    containing `reference-transaction` makes every git line require approval;
    when it is the repository's own (`.git/hooks`), this applies in every mode,
    including `bypass` (“git may start other programs in this repository: it has
    a reference-transaction hook”).
    A key can make git start one of its own scripts: with `status.submoduleSummary`,
    `git status` starts `git-submodule`, a shell script that in turn starts `sed`,
    `basename`, `uname`, `gettext`, `envsubst` by name. Sepia reads that script
    where git keeps its programs (`git --exec-path`), the scripts in that directory
    it names, and the file a shell finds in `PATH` for a word passed to `.`
    (`gettext.sh`), and looks up every word in them as a name, where git starts its
    script: the command line's directory and worktree root, not every repository
    checked out inside it. When the key is set and a `PATH` entry leads into the
    project (a `PATH` directory, or a root named by `PATH`: `.`, an empty entry),
    a project file under one of those words makes every git line require approval.
    The cost: every word in those scripts counts. A project program named `test`,
    `update`, `run`, `install`, `status`, `list` or `add` counts (not `setup`,
    `dev`, `build` or `lint`), and a non-executable file with that name counts too,
    since a shell reads such a file as a script: with `.` or an empty entry in
    `PATH`, a plain file named `config`, `version` or `test` at the project root
    is enough.
    On a line going to a directory named by a variable or substitution
    (`cd "$d" && git diff`, `git -C "$d" diff`), or a project directory that does
    not exist (`cd packages/a && git diff`), a relative hooks directory in your
    configuration can name any directory: the line requires approval (“… is read
    from the directory git works from, and the line goes to one a variable or a
    substitution names”, or “… one that is no folder as the files stand”). The
    cost, for someone with a relative `core.hooksPath` in their configuration:
    `cd "$(git rev-parse --show-toplevel)" && npm test` requires approval in `auto`
    instead of going to the classifier. A relative path in another value
    (`diff.external = ./tools/differ`) is looked up from the directories named by
    the line and those where git works from them, not from the directory hidden
    by the variable: in `auto`, the classifier judges such a line without knowing
    where that path leads. An address, a format, or the path of a file git reads
    that the system cannot execute (`lfs.url`, `format.pretty`, `core.excludesFile`;
    `--glob=!.git/*` for rg) does not make any line require approval. And in a
    session working from your home, your own tool named by a path in your
    configuration (`diff.external = ~/tools/difft`), outside directories named
    in full by `PATH`, is a project file: every git line there requires approval.
    Things to know: `PATH` entries are followed once per session. Entries the
    kernel then reaches outside the project are excluded until the next session:
    a link later replacing such an entry is not followed for these names. Entries
    reaching nowhere (a directory not yet created, such as a virtual environment's
    `bin/` placed in `PATH` before it exists, or a link whose target does not yet
    exist) are checked again at every decision: as soon as the directory exists
    inside the project, its programs count, including what git and rg start by
    themselves. A link from a machine directory to a project file under one of
    those names is not detected; keys honored only by git lines that write
    (`core.editor`, `credential.helper`, aliases) are not read; a program named
    by your configuration may start others by name, which are not looked up,
    nor is what a machine program started by git's script starts in turn, nor
    a file passed to a program sepia does not recognize as a launcher
    (`textconv = python3 ./tools/x.py`); a single-word value that is not a
    program (`apply.whitespace = fix`) remains a name: a file `fix` in a `PATH`
    directory inside the project makes every git line require approval; `rg -z`
    written on the command line itself is an ordinary command; a path or hooks
    directory under another user's home (`~nom/…`) is not followed; a key given
    on the command line (`git -c status.submoduleSummary=true status`) makes it
    an ordinary command, judged by the classifier in `auto` without knowing
    where those names lead; a variable in pi's environment directing git to
    another repository (`GIT_DIR`, `GIT_WORK_TREE`…) is not read, and
    `GIT_EXEC_PATH` is read only for that script. Pi's `grep` tool starts rg
    with `--no-config`: the `RIPGREP_CONFIG_PATH` file does not affect it.
  - Pi's `grep` and `find` require approval in every mode except `bypass`,
    including `plan`, when an `rg` or `fd` pi starts is a project file (“pi's
    grep tool starts …/bin/rg, a program inside the workspace”): pi first starts
    the name with `--version` from its working directory to check whether it
    exists, then, for `grep`, in the directory being searched, where a relative
    `PATH` entry is read again. This question offers no rule, and no `allow`
    rule lets it through. Anything in pi's own `bin/` directory belongs to pi,
    wherever its directory is: writing there always requires approval, and a
    program there is not treated as a project program.
  - What bash merely reads in such a directory is not a write and does not
    alter how the mode applies: `source .venv/bin/activate`,
    `PATH=./node_modules/.bin:$PATH tsc`, `[ -x .venv/bin/python ]`,
    `[[ -x .venv/bin/python ]]`, or starting a program by path
    (`.venv/bin/pytest`). Likewise for what a read-only command merely reads:
    `du -sh *`, `wc -l bin/*`, `cat bin/outil | autre`. Likewise for the target
    of a symbolic link the line creates (`ln -s node_modules/.bin outils`)
    and what `cp` copies from there, with or without `-L` (`cp bin/pi dist/pi`,
    `cp -r bin dist/`): the source is read. This holds when the written operand
    can be read from the line: no word contains `$` or a backtick, the
    destination (last operand, or value of `-t`) is not a pattern, and no word
    begins with a pattern. Otherwise any operand might be the written one,
    and the line requires approval: `cp bin/pi "$tmp"`, `cp -r src ./?i*`
    (bash sorts a pattern's names in locale order, which sepia does not read),
    `cp * sauvegarde/`. What `mv` moves, a hard link (`ln` without `-s`,
    `cp -l`) and a `cp` with an option sepia does not parse still require
    approval. An arithmetic asterisk (`n=$(( $(ls | wc -l) * 2 ))`) is not
    a pattern; one in a value the line expands into an argument of `node -p`
    or another launcher is still read as a pattern, and such a line returns
    to you in `auto` when a `PATH` directory lies at the project root.
    A pattern there covers the names it matches when checked; after a command
    that may have created a file (`make && du -sh *`), the line requires
    approval. A line defining a function or binding a name to another program
    (`hash -p`, `BASH_CMDS`) has no read-only command: what it names in such
    a directory requires approval. `ln` creates its link in the directory
    given last or through `-t`, or in the command's working directory when
    it has one operand, under its target's name: in a `PATH` directory, it
    requires approval.
    Given to an unknown program, or behind another program
    (`timeout 300 .venv/bin/pytest`, `env VAR=1 .venv/bin/python`,
    `git add bin/outil`, `node bin/outil.js`), a path is an argument like any
    other: the line requires approval with “May change a folder of the PATH”,
    in `acceptEdits` as in `auto`, where it returns to you instead of going
    to the classifier. So does a `for d in */` loop whose pattern names the
    directory and whose body receives that name through a variable.
    Programs from a virtual environment or `node_modules/.bin` started by
    name (`pytest`, `pip`, `tsc`) resolve inside the project by construction
    and are not names sepia knows: they are ordinary commands, requiring
    approval in `default` and `acceptEdits`, and judged by the classifier
    in `auto`, as without this check.
  - A line that sets its own `PATH` (`PATH=outils:$PATH cat f`, `export PATH=…`) does not
    change pi's: it requires approval like any command sepia cannot read, and in `auto`
    the classifier judges it, because it shows what it does. A line that sets `EXECIGNORE`
    (an assignment, `export`, `declare`, `read`, `printf -v`), which makes bash skip files
    in the `PATH`, does not show this: it requires approval in every mode, including
    `bypass`, with “May run a command that rule bash(pi auth:*) denies”. The built-in rule
    protecting pi's credentials concerns a command, and such a line can run any program
    under any name; the reason specific to `EXECIGNORE` (“… the line sets EXECIGNORE,
    which makes bash pass over files of the PATH”) would only appear without any `deny`
    rule on a command, which is never the case in a session. Outside `bypass`, a line
    setting `HOME` requires approval when a `PATH` entry is `~` or `~/…` (“… (the line
    sets HOME, which the entry ~/bin of the PATH is read from)”).
  - The pi running the session and whatever starts it are protected wherever they are,
    inside or outside the project (“Changes the pi this session runs, or what starts it”
    for a pi tool that writes, “May change the pi this session runs, or what starts it”
    for a shell line): the script pi started with, through both the supplied path and the
    path the kernel reaches, the package containing pi's code, and the repository's `bin/`
    directory containing that package under `node_modules` with its `bin/pi` launcher;
    also the package at the path where that launcher looks for it (the `node_modules` of
    the directory containing its `bin/`), whether or not a package exists there, and the
    symbolic links traversed to reach each location. In a worktree whose `node_modules`
    links to another checkout, replacing that link, or putting a package in its place
    after removing the link, requires approval. The `bin/` of the sepia package loaded by
    the session is protected along with the rest of the package. In this repository
    started through `bin/pi`, giving the launcher to a program sepia does not know
    (`git add bin/pi`, `sed -n 1,20p bin/pi`, `node bin/pi --version`) therefore requires
    approval in `acceptEdits` and `auto`; reading it with a read-only command (`cat bin/pi`,
    `du -sh *`) or copying it elsewhere (`cp bin/pi dist/pi`) does not count: these lines
    are judged as they would be in a project without a launcher.
  - In `bypass`, none of this requires approval. Also be aware that anything pi starts
    itself outside a tool call goes through no checks (`git` for the footer, `fd` and
    `rg --version` at startup, `tmux`, the clipboard); a program already present under
    one of these names in a `PATH` directory inside the project starts with pi, just as
    it would in your own shell. A program writing to such a directory without naming it
    (`pip install`, `npm install`, `git checkout`, `tar -x`) is not detected, like any write
    that a command does not name. A name sepia does not know (`npm`, `python`, `make`,
    `curl`, `rm`) that the `PATH` resolves in one of these protected directories remains
    an ordinary command: in `auto`, the classifier judges it without knowing where the
    name leads.
  - Whatever a program in a protected directory loads is not protected along with it:
    the target of a link in that directory (`node_modules/.bin/tsc -> ../typescript/bin/tsc`),
    the package behind a launcher, and a virtual environment's `site-packages` can be
    written without approval in `acceptEdits` and `auto`. A family rule for a project
    program (`bash(tsc:*)`) is therefore a rule allowing project code to execute, like
    a rule for `npm test`.
  - Behind a launcher with its own `PATH` (`npx`, `npm exec`, `uv run`…), a name is looked
    up in pi's `PATH`, not the launcher's: the line is an ordinary command executing
    project code. `sed` with `w` and `awk` with `print >` write from their program text,
    which is not read.
  - The `PATH` read is that of the pi process. If your `shellCommandPrefix` setting gives
    lines a different one (`export PATH=…`, `source .venv/bin/activate`,
    `eval "$(direnv export bash)"`), sepia does not read it: the directories it adds are
    not protected, and names are not looked up in them. More generally, sepia judges the
    line, not this prefix: a prefix changing directory, or defining an alias or function
    under a program's name, changes what a line does without the checks noticing.
    Activate the environment before starting pi instead.
  - With an empty or `.` entry in the `PATH`, every executable file in the working
    directory is a program. At the project root, as at any root named by the `PATH`
    (pi started in the `PATH` directory itself, an `additionalDirectories` directory on
    the `PATH`), creating one does not require approval in `acceptEdits` or `auto`: the
    line starting it by name does. Whatever pi starts itself outside a tool call (`git`,
    `fd`, `tmux`, the editor) is not checked and would use that file. Remove this entry
    from your `PATH`, and do not start pi from a directory on your `PATH`.
  - A path hidden by a variable (`"$PWD/bin/cat"`, `$(pwd)/bin/cat`) is not read, here or
    elsewhere: the line requires approval like any command in `default` and `acceptEdits`,
    and is judged by the classifier in `auto`.
  - This check follows every `PATH` entry for each decision that could change something:
    about 0.2 ms for 30 entries, 1.3 ms for 200. A relative entry is followed from the
    working directory and from each project root.
- A shell command changing state must be sent alone, and no shell command runs in the
  same batch as a file write or edit. All calls in a batch are checked before any runs:
  a command judged on the files as they were is no longer valid if another call changes
  them. Extra calls are refused, and the agent sends them again on the next turn. Likewise,
  while another agent works on the same files (an agent started by the session that is
  still running; for a subagent, the session and other agents), a call requiring your
  answer is not presented after a call in the same message that has already passed
  without approval: it is returned to the agent, which sends it again alone. Otherwise,
  the call that already passed would wait for your answer and execute on files the other
  agent might have moved in the meantime.

The classifier tries the models in `classifier.models` in order and takes the first with
credentials; otherwise, it uses the session's model.

### Rules

`~/.pi/agent/sepia/permissions.json`:

```json
{
  "defaultMode": "default",
  "allow": ["bash(npm run:*)", "edit(docs/**)"],
  "ask": ["bash(git push:*)"],
  "deny": ["read(**/.env)"]
}
```

| Form | Scope |
|---|---|
| `bash(git status:*)` | a simple command beginning with `git status` |
| `bash(npm run *)` | a glob on a simple command |
| `read(~/notes/**)` | reading: `read`, `grep`, `find`, `ls` |
| `edit(src/**)` | writing: `edit`, `write` |
| `mcp__playwright__*` | tools by name (never allows `bash` or a file tool: those have their own rules) |
| `web_fetch(domain:pi.dev)` | domain of a tool taking a URL |
| `agent(explore)` | the type of agent a call starts (also Claude Code's `Task(explore)`) |
| `web_search(*mot*)` | a pattern on the call's arguments, written as JSON |

`deny` takes precedence over `ask`, which takes precedence over `allow`. Built-in tool
names can be written as you prefer (`read`, `Read`, `glob`, `WebFetch` identify the tool);
a command pattern that whitespace would render ineffective (`bash(rm :*)`) is reported
when loaded, as is an invalid path pattern.

- On a compound line (`a && b`, `a | b`), each command must be covered by an `allow` rule
  or be a read-only command; a line hiding what it executes (`$(…)`, redirection to a file)
  is never covered.
- A relative path pattern (`edit(docs/**)`) is relative to the project, wherever the call
  comes from, including a subagent started in a subdirectory.
- A read `deny` rule hides the file from anything that opens it: `read`, `grep`, but also
  `edit` and `write`, and any shell command naming it (`cat .env`, `cat .en?`, `cat < .env`,
  `git show HEAD:.env`).
- Bash `ask` and `deny` rules recognize the command wherever it appears on the line:
  behind `env`, `timeout`, `sh -c '…'`, an assignment, global git options, git's `git-push`
  program, or a script passed to a shell (`bash <<< '…'`, `bash <<EOF`).
- When the line definitely executes the command, the rule applies as written. When it
  might only execute it (the words appear behind something that could launch them: a git
  alias, braces, `xargs`, an argument containing a command line), a `deny` rule does not
  refuse it: it asks you, in every mode, including `bypass`. A line consisting solely of
  read-only commands is never affected: `grep "git push" notes.md` runs nothing.
- A `deny` rule written from a specific directory (`read(deploy/secrets/**)`,
  `read(notes/*.key)`) also forbids moving, copying, or linking (`ln -s`) a directory
  above its files: the directories traversed by the literal part of the rule, including
  the last (`deploy` and `deploy/secrets`; `notes` for `read(notes/*.key)`), whether or not
  a matching file already exists there; and, further down, a directory matched by the
  pattern (`sub/dir1` for `read(sub/dir*/x)`, any directory under `config` for
  `read(config/**/secrets/*.yaml)`) as soon as it contains a matching file. The content
  would move outside the rule or be read under another name: under `read(sub/*.txt)`,
  `ln -s sub s2 && cat s2/a.txt` is refused. A rule written from `**` that names a directory
  (`read(**/secrets/*.yaml)`) similarly applies to every directory of that name containing
  one of its files, and the built-in rule on pi credentials to every `agent` directory
  containing an `auth.json` (`ln -s ~/.pi/agent a2` is refused; `mv src/agent src/assistant`
  is not when `src/agent` contains none). A rule naming only a file (`read(**/.env)`) has
  no such directory: `ln -s config c2` is not refused; `cat c2/.env` is, by its name.
  For a write rule, copying over such a directory is refused too. Be aware that below
  the literal part, a directory counts when a matching file exists there at check time,
  not when a program on the line puts one there before renaming the directory
  (`mkdir sub/dir9 && tar xf x.tar -C sub/dir9 && mv sub/dir9 d2 && cat d2/x` passes in
  `bypass` under `read(sub/dir*/x)`); a directory that cannot be listed, a pattern requiring
  more than 16 directories to be listed or more than 2000 entries to be traversed under
  a `**`, count as if they contained a matching file: moving or linking it is then refused.

Common secrets are in `deny` by default: `.env`, private keys, kubeconfig, `~/.ssh`,
`~/.aws`, `~/.kube`, `~/.gnupg`, and common credential stores (`~/.git-credentials`,
`~/.netrc`, `~/.npmrc`, `~/.pypirc`, `~/.config/gh`, `~/.config/gcloud`,
`~/.docker/config.json`, `~/.azure`). Add your own: the list cannot guess the names of
your own secret files. Pi's credentials (`auth.json`, `pi auth …`) are hard-coded as
forbidden to the agent, whatever the configuration.

Other coding tools' credentials are also forbidden to read in every mode, including
`bypass`: `~/.claude/.credentials.json` (Claude Code), `~/.codex/auth.json` (Codex),
`~/.local/share/opencode/auth.json` and `opencode*.db*` (OpenCode, its database and
`-wal`/`-shm` files), `~/.kimi-code/credentials/` (Kimi Code), `~/.kimi/config.toml` (the
older Kimi CLI), and `~/.zcode/v2/credentials.json` (ZCode). Each is refused by name
wherever it is, and at the location set by the tool's variable, read from pi's environment
at session startup: `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `XDG_DATA_HOME` and `OPENCODE_DB`,
`KIMI_CODE_HOME`, `KIMI_SHARE_DIR`, `ZCODE_DATA_BASE_DIR`, and `ZCODE_CREDENTIALS_FILE`.
A value that is not an absolute path is not followed, nor is a variable exported only in
a shell whose environment the session does not inherit (a desktop started outside that
shell does not see it). The supported settings files that may hold plaintext keys are also denied as whole files: Claude's settings.json/settings.local.json, Codex's config.toml and profiles, OpenCode JSON/JSONC, Kimi configurations and ZCode's provider_config.json. XDG_CONFIG_HOME, OPENCODE_CONFIG, OPENCODE_CONFIG_DIR and ZCODE_PERSONAL_PROVIDER_CONFIG_FILE are honored; the two OpenCode paths may be relative to the session directory or project. Sepia's models.json is read-denied because its headers may contain credentials. Nonsecret settings in these files therefore also become unreadable to agents. Explicit GUI import and normal pi operation remain available.

The profiles file, `<dossier d'agent>/sepia/profiles.json` (the provider, model, thinking
level, and classifier used by each new session of a profile), its drafts, and its lock
cannot be written by any agent line or tool, in any mode: built-in rules refuse this,
for this agent directory by its path, and for any other by its name
(`/**/sepia/profiles.json`), like `gui-folders.json`. The login identity file `login-device.json` and its drafts have the same write protection. Agent-provider grants and launch leases are private: agents can neither read nor write them, in any permission mode.

In `ask` by default, and therefore brought to you even in auto mode: `git push`, `sudo`,
and any command starting an agent with broader permissions (`--permission-mode`,
`--dangerously-skip-permissions`).

“Always allow” saves the exact line. It only offers a family rule for build and test
launchers (`npm run`, `npm test`, `make`, `task`, `pytest`, `cargo build`, `go test`…) and
common git subcommands (`git add`, `git commit`, `git checkout`…). The proposed rule covers
the line it was proposed for: one of these families applies to any command beginning
with its words (`bash(git branch:*)` covers `git branch -d ancienne`). A broader rule
(`bash(sed:*)`) must be written by hand, with an understanding of what it allows: `sed`,
`awk`, `tar`, and `find` can execute programs.

A project can add `deny` and `ask` rules in `.pi/sepia/permissions.json`. It cannot allow
anything or change the mode or classifier: a repository cannot grant itself rights.
Every other field in this file is ignored and reported at startup. If one of its rules
is malformed, it is reported and the others still apply.

A few details on writing rules:

- a directory named without a glob covers its contents: `read(secrets)` is equivalent to
  `read(secrets/**)` for a `deny` or `ask` rule;
- `domain:` expects a hostname, which covers its subdomains (`domain:exemple.fr`, not
  `domain:*.exemple.fr`, which is rejected); an accented name is compared in punycode form;
- in `deny` and `ask`, `domain:` is accepted only for a tool taking an address:
  `web_fetch`, a tool from an MCP server or another extension, or a tool-name pattern.
  On `bash`, file tools, `web_search`, `todo`, `ask_user`, `agent`, `send_message`,
  `list_agents`, `stop_agent`, and `exit_plan_mode`, the rule is rejected when loaded:
  it would match no call. In `allow`, it is accepted; at worst, it does not match, and
  the call requires your approval;
- a path pattern on `grep`, `find`, or `ls` (`Grep(**/.env)`) is a rule for reading those
  files, like `read(**/.env)`;
- an MCP server's tool is written with the server name as you declared it:
  `mcp__my-db__*` does identify the tools pi names `mcp__my_db__…` (it replaces everything
  other than a letter or digit with `_`). When pi cannot use that name as written
  (over 64 characters, or when two tools would have the same name), it truncates it and
  appends a marker. Write the full tool name as its server names it: the rule finds it
  under the marked name. A `deny` or `ask` rule's pattern also applies to a marked name,
  up to where pi truncated it; an `allow` rule's pattern applies only to the name as pi
  writes it. The server alone, as Claude Code writes it (`mcp__github`), identifies all
  its tools: it means `mcp__github__*`;
- on `web_fetch`, a `deny` or `ask` rule accepts only `domain:`: a full address
  (`web_fetch(https://site/*)`) is rejected, because the same site can be written in many
  ways (case, port, trailing dot), and the rule would protect nothing. In `allow`, it is
  accepted and compared with the address that will actually be requested, as written by
  the URL parser: `https://site/docs/../admin` becomes `https://site/admin`, which
  `web_fetch(https://site/docs/*)` does not allow. At worst, the rule does not match, and
  the call requires your approval;
- on a tool taking neither a path nor an address (`web_search`, `todo`…), the pattern
  is compared with the arguments written as JSON: in `deny` and `ask`, it must begin
  and end with `*` (`web_search(*mot*)`), or it is rejected.

A rules or configuration file saved with a byte order mark (BOM, as some Windows editors
do) is read as pi reads it: the mark is ignored.

The rules file is validated strictly: an unknown key, a malformed rule, a path pattern
that cannot match anything (braces, a character class, `!`, leading or trailing space),
or a nonsensical bound is rejected with a message, rather than loaded as a rule that
protects nothing. Until the file is corrected, the session is locked: its readable `deny`
and `ask` rules still apply, its `allow` rules and mode are ignored, and every action
requires your approval. `task apply` reports such a file.

A rule is at most 4096 characters long; beyond that, it is rejected when loaded (in a
project file, it is reported and the others still apply; in yours, the lock described
above applies). A `deny` or `ask` rule on a path is read like an ignore file: it covers
what it names and everything inside a directory it names (`read(**/.env)` also hides
`envdir/.env/DATABASE_URL`); an `allow` rule remains strict. On a tool taking neither a
path, command, nor address (an MCP tool, `web_search`, `todo`), a `deny` or `ask` pattern
is compared with the arguments written as JSON and must begin and end with `*`
(`mcp__db__query(*DROP*)`), or the rule is rejected. In `allow`, an address is read part
by part: the host is written in full or with `*.` before a name (`https://*.github.io/*`);
any other star in the host allows nothing.

A `deny` or `ask` rule beginning with `**` identifies its files by name alone: it is
read from the root containing the path (the project, an `additionalDirectories`
directory, your home directory for anything inside it but outside the project, whichever
of these three is deepest; elsewhere, the disk root). The project name and the directories
above it are not matched against it: a project stored in `kubeconfig-tools/` or under
`clients.pem/` can be worked on like any other, while a `deploy/kubeconfigs/` directory
inside it remains hidden. To target a name everywhere, including above the project,
write the rule from the disk root: `read(/**/*kubeconfig*)`. A rule beginning with a
location (`read(~/.ssh/**)`, `read(deploy/secrets/**)`, an absolute path) is unchanged.

For such a rule, a directory above a path counts only if it exists (a link to a directory
counts, as does a directory that cannot be examined): `sed -n '/.env/p' Dockerfile` is not
refused because `/.env/p` looks like a path under an `.env` directory. The `write` and
`edit` tools remain bound by the rule before the directory exists (`write envdir/.env/URL`
is refused). For a shell line, it depends on the rule. Under a read rule (`read(…)`, those
of a fresh installation), it is judged on existing directories, and anything subsequently
written in a directory it created is covered. Under a write rule (`edit(…)`, `write(…)`),
a line that can write is bound like the `write` tool, whether the directory exists or not
(`mkdir -p gen/secret/sub` is refused under `edit(**/secret)`). And behind a command that
can write on the same line, or another call in the same message, a directory counts
whether it exists or not, since it or a link to it could have been created in the
meantime: `ln -s deploy d && cat d/kubeconfigs/prod.yaml` is refused.

This refusal applies to a word that definitely names a file: what a program sepia can
read receives as a file (`cat`, `head`, `grep motif fichier`, `mkdir`, `touch`, `cp`, `mv`,
`ln`), a redirection target, or what bash opens itself (`source`, `test -f`, `cd`, a
pattern, a word between `[[` and `]]`): `tar xf backup.tar; cat d/kubeconfigs/prod.yaml`
is refused. A `sed` script and a `perl` program (`-e`, `-E`) are read: `sed` names a file
through its `r`, `R`, `w`, and `W` commands and the `w` or `W` flag of an `s`
(`sed '1r .env' README.md`, `sed 's/a/b/w .env' README.md`, `perl -pi -e '…' .env` are
refused), and nothing else in its script is a path: `sed -i 's/server.pem/tls.pem/' nginx.conf`
is not refused under `read(**/*.pem)`, nor is `perl -pi -e 's/secret/public/g' Makefile`
under `edit(**/secret)`. The command launched by `xargs` or `find -exec` is judged as a
line, and its `sed` script is text there too. A word with no indication that it names a
file (an `awk` program, an argument to a program sepia does not know, a value passed in
its environment, or what `xargs` passes to it) is refused only if the directory exists
(`awk 'envdir/.env/URL' Makefile` when `envdir/.env/` exists). If it does not exist but the
line, or another call in the same message, could create it, the rule rests only on a
possibility: the line requires your approval in every mode, including `bypass`, and is
refused in `plan`. This applies to `npm test && awk '/.env/p' Dockerfile`,
`npm test && KUBECONFIG=d/kubeconfigs/prod.yaml kubectl get pods`, or
`tsc --outFile gen/secret/app.js` under `edit(**/secret)`. The question names the word
(“May reach a file that rule read(**/.env) denies: /.env/p reads as a path under a folder
that is not there, which a command of the line may make”) and returns every time: it
does not offer a rule, and an `allow` rule for the exact line does not suppress it.
Limitation: a script passed to a shell by path is an argument to a program sepia does
not read, so `tar xf backup.tar; bash d/kubeconfigs/run.sh` requires approval rather than
being refused (`tar xf backup.tar; bash -c 'cat d/kubeconfigs/prod.yaml'` is refused).
Another limitation, in the other direction: behind `xargs` or `find -exec`, the pattern
given to `grep` counts as a file received by `grep`. Under the default rules,
`git ls-files | xargs grep -n '.env'`, `find . -name '*.md' -exec grep -n '.env' {} +`, and
`xargs grep -ln 'id_rsa'` are refused in every mode, while `grep -n '.env' Dockerfile` is not.

“Behind” is not read solely in text order: a command counts as behind anything that
could start before it finishes. This includes what is written before it; in a loop
(`for`, `while`, `until`, `select`), all commands in the loop, including itself; in a
function body, the entire line; for a background task (`&`, `coproc`, `<(…)`, `>(…)`),
what is written after the task. Within a command, bash first expands its words, then
the assignments preceding it, then its redirections in written order (the target, the
body of a here-document, a here-string), then starts the command; for a compound command
(`{ … }`, `( … )`, `if`, `while`, `for`, `case`, `[[ … ]]`), its redirections run before
anything it contains. `{ cat made/.env/token; } 2>$(tar xf backup.tar; echo /dev/null)`
is therefore refused like `tar xf backup.tar; cat made/.env/token`, while
`{ tar xf backup.tar; } 2>$(cat made/.env/token)` and
`echo $(cat made/.env/token) >$(tar xf backup.tar; echo /dev/null)` are not: the read
happens first there. A program that reruns the command passed to it (`watch`, `xargs`,
`parallel`, `find -exec`) counts as a loop; a program returning before its command
finishes (`setsid` without `-w`, `sudo -b`, `systemd-run` without `--wait` or `--scope`,
`timeout` before a program that starts another—only with `--foreground` in that case,
or without it when that program leaves the group (`setsid`) or ignores the signal
(`nohup` and a `HUP`)) counts as a background task.
`until cat d/kubeconfigs/prod.yaml; do tar xf backup.tar; done` is refused, as are
`cat d/kubeconfigs/prod.yaml & tar xf backup.tar` and
`setsid cat d/kubeconfigs/prod.yaml; tar xf backup.tar`;
`cat d/kubeconfigs/prod.yaml; tar xf backup.tar` is not, nor is
`sed -n '/.env/p' Dockerfile; for f in *.txt; do wc -l "$f"; done`.

The following cannot write: a loop or `case` header, `do`, `done`, `then`, `else`, `fi`,
`esac`, an assignment alone, and the built-ins `:`, `true`, `false`, `break`, `continue`,
`wait`, `shift`, `return`, `read` (without `-u`), a test (`[ … ]`, `test`), `let`, `unset`,
`export`, `declare`, `typeset`, `local`, `readonly`, and `command -v`, except when
accompanied by a file redirection (`: > sortie.txt`); `while`, `until`, and `if` depend
on the command following them. `ls *.pem 2>/dev/null || echo aucun; for f in src/*.ts; do echo "$f"; done`
is therefore not refused, nor is `[ -d certs ] && ls certs/*.pem`, which is an ordinary
command like `if true; then ls certs/*.pem; fi` (requires approval in `default` and
`acceptEdits`, judged by the classifier in `auto`, refused in `plan`). `set`, `shopt`,
`hash`, `alias`, and `enable` are not among them: they change what a pattern matches or
the program a name starts, and `set -e; ls certs/*.pem` is refused. The name of a function
written `f() { … }` still counts as a command that can write: `f() { :; }; ls *.pem` is
refused, but `function f { :; }; ls *.pem 2>/dev/null` is not.

The limits of this ordering. A pipeline is read in text order although its commands
run simultaneously: in `bypass`, a file that a rule forbids by a directory name is read
through a directory created by the other side of the pipe (`cat d/kubeconfigs/prod.yaml | tar xf backup.tar`
passes); counting a pipeline as a loop would make `sed -n '/.env/p' Dockerfile | tee out.txt`
require approval in every mode, including `bypass`, as
`sed -n '/.env/p' Dockerfile & tee out.txt </dev/null` does. An unknown program that
reruns its command or leaves it running when returning (`sem`, `entr`) is not followed:
the line's commands are read in text order. And the cost of what is followed: behind
`find -exec`, `xargs`, or `watch`, a program not listed as read-only in the tables (`sed`)
is a command that can write and runs again; one of its words reading as a path under a
directory named by a rule (`'/.env/p'`) therefore triggers the question described above,
in every mode, including `bypass` (`find . -name Dockerfile -exec sed -n '/.env/p' {} \;`,
`git ls-files '*.yml' | xargs sed -n '/.env/p'`). A group or branch whose target is
`"$(mktemp)"` is read behind that `mktemp`, which bash runs before it:
`{ ls *.pem 2>/dev/null; npm run build; } > "$(mktemp)"` is refused, like `mktemp; ls *.pem`,
whereas with `> "$(date +%F).log"` or `> out.log` it is not. And where an assignment
preceding a command and another of its words each contain a substitution, both are read
without an order between them: `TOKEN=$(sed -n '/.env/p' Dockerfile) npm run build -- "$(date)"`
requires your approval in every mode, unlike the same line without `-- "$(date)"`.

A directory whose name is not valid text always counts. An `ask` rule on a path also
applies to files named by a shell line (`cp charge.js greffons/x.js` under `edit(greffons/**)`).

Git is read-only only in the project's repository: a `.git` found by walking up, a git
directory inside the project, or the one git recognizes for a worktree it added there.
A file or link named `.git` leading to another project's repository, or a link leaving
the `.git` directory (a bisect, an ongoing rebase, an objects directory…), makes every
git command require approval. In a repository signing its commits (`commit.gpgsign`,
`tag.gpgsign`), a git line that writes requires approval whenever a rule forbids a
command: it runs a signing program that is not on the line.

A git command requesting a signature in its own words (`-S`, `--gpg-sign`, `git tag -s`
or `-u`, `git push --signed`, `--verify-signatures`, `-c commit.gpgsign=true`) runs the
signing program with your key: it requires approval in every mode, including `bypass`,
and is refused in `plan`, whether the command is named directly, through an alias defined
on the line, through `git-commit`, or in a line run by git (`rebase --exec`). The same
applies to any git command that writes when `branch.<nom>.mergeoptions` contains anything
other than `--ff`, `--no-ff`, `--ff-only`, `--commit`, `--no-commit`, `--squash`,
`--no-squash`, `--log`, `--no-log`, `--stat`, `--no-stat`, `--summary`, `--no-summary`,
`-n`, and `--no-edit`: `--edit` opens the editor, and an attached value (`--log=5`) is not
read. A branch's remote written as a path (`branch.<nom>.remote`, `pushremote`) is a
file of the command: a deny rule on that path refuses `git fetch`, `git pull`, and
`git push`. A remote kept in `.git/remotes/` or `.git/branches/` makes any git command
that writes require approval.

With Git LFS installed on your machine, git runs git-lfs even for `git status`, and
git-lfs reads the repository's `lfs.*` keys. Those git-lfs writes itself or accepts
from a project file without naming another machine are considered inert:
`lfs.repositoryformatversion`, `lfs.<url>.access`, `lfs.<url>.locksverify`,
`lfs.locksverify`, `lfs.fetchinclude`, `lfs.fetchexclude`, `lfs.allowincompletepush`, and
`lfs.skipdownloaderrors`. Any other `lfs.*` key in `.git/config` (`lfs.url`, `lfs.storage`,
an extension, a transfer agent) makes every git command require approval, and be refused
in `plan`. The `git-lfs` name your configuration gives the filter (what `git lfs install`
writes there) is looked up in the session's `PATH`: if it leads to a project file,
every git command requires approval and is refused in `plan` (see “What git and rg start
by themselves” above).

A repository link passing through `/proc` (`/proc/self/cwd`, `/dev/fd`, `/dev/stdin`)
leads each process somewhere different: such a repository makes every git command require
approval. In a shell line, `/proc/self/cwd/…` is read from the directory where the command
runs, and as a relative path when that directory is unknown. A path continuing below a
descriptor (`cat /dev/fd/3/secrets/jeton 3<deploy`), wherever named on the line
(`dd if=/dev/fd/3/…`, what `xargs` receives), does not identify a known location: whenever
a `deny` rule concerns a path, the line requires your approval in every mode, including
`bypass` (in `plan`, a line doing more than reading is refused), as does a `cd` into a
descriptor. A descriptor named alone (`/dev/fd/3`, `/dev/stdin`) is what the line opened:
`deny` rules judge it where the line opens it, and outside `bypass`, its name triggers
the question for a read outside the project.

A session started in the directory of a submodule checked out by git reads git there
without approval. These still require approval: a bare repository's working tree, a
repository created with `--separate-git-dir`, and a repository whose Git LFS store contains
more than 30,000 object directories (around 40,000 objects).

What pi will load on its next startup is agent code, whether or not it already exists:
for a project naming itself as a package or extension, its `package.json`, its `index`,
and its `extensions/`, `skills/`, `prompts/`, and `themes/` directories; an extension
directory's `package.json`; and what the manifest of a directory passed to `-e` names.
Writing there requires approval in every mode except `bypass`.

`/permissions rules` lists the rules in effect, each under its origin: shipped with
sepia (the standalone binary), your file, the project, built-in, or for this session.

A shell command is considered “read-only” only if every one of its options appears in
that command's list of safe options; at the first unknown option, it requires your
approval (it is refused in `plan`, which asks no questions). This is deliberately narrow:
`jq`, `ps`, `gh`, `grep -r`, `npm ls`, `go env`, `docker ps`, and `git config`, for example,
do not pass automatically (`npm` and `go` obey project files, potentially contacting a
registry or downloading a tool). Add an `allow` rule for those you use often.

What is judged is the command as bash starts it. An unquoted glob (`*.txt`) counts for
every file it matches: each is checked against the rules and the project, including for
a command opening nothing (`echo ~/.ssh/*` lists a directory). A glob at the start of a
word (`*.md`, `?x`) always requires your approval: it may match, now or when the command
runs, a file whose name starts with a dash, which the program would read as an option.
Write `./*.md` or `src/*.md`: those remain unrestricted. This also applies under an
`allow` family rule on a program that reads (`bash(grep:*)`, `bash(rg:*)`, `bash(ls:*)`…):
it is judged on the words bash passes to the program, not on the written pattern.
`grep -n mot *` therefore requires approval despite the rule, as does `uniq sub/*` if
the pattern matches two files (the second would be written); `grep -n mot ./*` remains
unrestricted. Likewise, anything following links while traversing a directory (`du -L`,
`find -L`, `ls -LR`) requires your approval: a project link can lead elsewhere.

`git` is a special case: what it starts cannot be read from the line but from the
repository it finds from its starting directory (a file monitor, a diff driver, a
signing program, a hook). `git status`, `git log`, `git diff`, and the others are
therefore read-only only if that repository is indeed under a `.git` directory, where
all writes require your approval, and if its local configuration contains only keys
known to start nothing, read no file of their choosing, and contact no other machine,
with no `post-index-change` or `reference-transaction` hook. The same applies to every
repository checked out inside it (a submodule) and every submodule repository kept under
`.git/modules`, checked out or not, wherever its name leads (including under another
submodule's repository): git looks there with that repository's configuration and hooks.
A repository must not read anything belonging to another either: if it borrows objects
from another repository (`objects/info/alternates`, left by `git clone --shared` and
`--reference`), or if its objects, refs, a branch, or index are a link leaving its git
directory, `git log -p` would show that other repository's history. Paths named by a
repository (a `.git` file, `commondir`, `core.worktree`, `core.hooksPath`) are followed
as git follows them, including links, and read as git reads them: whitespace retained
by git is part of the name, `~` is your home directory, `~autre` another account's,
which sepia does not look up. A `.git` directory that git itself would reject (without
`refs`, with a `HEAD` naming nothing or whose branch name starts beyond what git reads,
with an `objects` or `refs` that cannot be entered) is not considered the repository:
git would look for another around it. An option or key that makes git look in submodules
(`--submodule`, `diff.submodule`, `--recurse-submodules`) is not read-only. Otherwise,
every git command requires your approval, in every mode, including `bypass`, and is
refused in `plan`; the displayed reason names the obstacle (“its configuration holds
core.fsmonitor”). This applies to a repository whose local configuration holds filters
(git-lfs installed with `--local`), `core.fsmonitor`, a pager, a file to read
(`core.excludesFile`, `blame.ignoreRevsFile`), or a key sepia does not know; a partial
clone (`git clone --filter=…`), which fetches what it lacks as soon as it is read; a
clone borrowing objects (`--shared`, `--reference`); a split index; and any git directory
written outside `.git`. Keys used only to write or open a tool (`credential.helper`,
`core.editor`, `core.sshCommand`, `diff.tool`, `merge.tool`, an alias, a merge driver)
do not affect a command that reads. They count for the others: in a repository with
one in its local configuration, a git command doing more than reading (`git commit`,
`git fetch`, `git x` for an alias) requires your approval in every mode, including
`bypass`, whenever a `deny` rule concerns a command, because the program named there
could be that command; the question names the key. A single-word alias (`co = checkout`,
which is just another subcommand) and a submodule update method built into git (`rebase`,
`merge`) do not count. The question is asked for every git command that writes, not just
those that would start the program: this is broad, and known. Other keys name a file
or repository on disk opened by such a command: `commit.template`, a remote repository
that is a path (`remote.<nom>.url`, `pushurl`, a submodule's URL, the base of a
`url.<base>.insteadOf`). That file or repository then counts among those the command
touches: a read `deny` rule covering it refuses the command. An open limitation: written
over two lines (a backslash at the end of a line), such a value is not read, and the
rule does not refuse the command; every git command then requires approval, in every
mode (“… its configuration holds a value that goes on over the next line”). Likewise,
`git commit`, `git tag`, and `git notes` treat what the line passes as input as a message
only if every word on the line is known to open no editor: the supplied message (`-m`,
`-F`, `-C`; `--no-edit` for `git commit`) and common options (`-a`, `-q`, `-s`, `--amend`,
`--allow-empty`, `--author`…). With any other word (`-e` or `--edit`, even abbreviated,
`-p`, `--interactive`, `git tag --no-edit` without a message), an editor may open, and an
editor executes what the keystrokes sent to it compose: the line then requires your
approval whenever a `deny` or `ask` rule concerns a command. Your global configuration
is not bound by this list of keys: it is read on every git line for the names it
contains, and a name leading to a project file makes the line require approval (see
“What git and rg start by themselves” above). `git remote show origin` queries the other
machine: it requires your approval; `git remote show -n origin` does not. Likewise, a
variable or option sending git to read elsewhere (`GIT_DIR=…`, `HOME=…`, `--git-dir`,
`-C` to another repository) requires your approval in every mode, including `bypass`,
because an alias defined there could start a command forbidden by a `deny` rule. The
cost: a line containing `git rev-parse --git-dir` and not made up solely of read-only
commands similarly requires your approval (`npm test 2> "$(git rev-parse --git-dir)/x.log"`;
with `--show-toplevel`, it does not).

This list is not maintained from memory: `task guarantee` actually runs, under `strace`
and without network access, every line the engine allows without approval (every option
of every program, thousands of ways to write the same path, globs, operators) in a
booby-trapped project, and checks what it actually opened, wrote, and executed. For git,
it sets each key considered harmless to values that would be visible if git used them,
plants every hook, a submodule, and a partial clone, then reruns the listed git commands.
It also compares, across 2,432 states of a `.git` directory, the repository sepia finds
with the one git itself reports.

A content search run from the shell on a directory (`rg motif`, `rg motif src`, `diff`
between two directories) is never read-only: its output cannot be filtered, and `rg -g '*'`
or an `.ignore` file is enough to make it read hidden files. It requires your approval
in `default`, goes through the classifier in `auto`, and is refused in `plan`. Pi's
`grep` tool removes lines from forbidden files from its results: the agent is encouraged
to use it. A search of a single file is not filtered: its lines are its own, and a
forbidden file is not opened. The filter reads names as pi prints them: the name alone
for a file under a directory whose name starts with two dots (`..services/…`: a line
`token.txt:1: …` is then removed whenever a forbidden file of that name exists there),
or a name split by a newline. When ripgrep fails, pi returns everything it wrote to
standard error: sepia retains only what names a search path or the call's pattern,
because ripgrep quotes lines from `.gitignore`, `.ignore`, and `.rgignore` files it
could not read as patterns, including when one is a link to another file. An accepted
limitation: ripgrep and fd open those files (and your `~/.config/git/ignore`) to determine
what to skip; none of their contents comes back, but a link named `.ignore` makes them
read it. `rg` on named files remains unrestricted. If you prefer speed, `bash(rg:*)` in
`allow` lets `rg` run freely everywhere, including pipes: `deny` rules no longer apply
to what it prints. This family rule (the one “Always allow” offers for a search) covers
`rg`'s search options, not those that execute a program or follow links (`--pre`, `-L`):
those always require your approval. The same applies to any family rule on a program
that reads (`bash(du:*)`, `bash(ls:*)`, `bash(grep:*)`, `bash(find:*)`, `bash(git log:*)`):
it frees what the program reads, including outside the project, but not its options
that follow links, write, or start something else (`du -L`, `find -delete`, `find -exec`).
A family doing more than reading (`bash(git commit:*)`, `bash(make:*)`) covers every
command beginning with those words.

Limitations to know. These checks decide what requires your approval; they do not
confine a process:

- a command carrying its own content (`git apply`, `tar x`, `patch`, `git checkout`) can
  write into `.pi/` or `.git/` without naming them: it is presented to you as an ordinary
  shell command, not as a configuration change;
- a forbidden file that has been committed remains readable through history (`git log -p`,
  `git grep`);
- in `bypass`, a command disguised by what the text does not show (variables, `eval`,
  command substitution) escapes bash `deny` rules, which read the command text; likewise,
  a recursive search (`grep -r motif ~`) or copying with a tool other than `mv` and `cp`
  (`rsync`, `tar`) reaches forbidden files without naming them; text assembled from
  multiple variables (`z=$x$y; echo $((z))`), or a built-in named by a variable or received
  by a function (`m=mapfile; $m -C '…'`), is not read either;
- starting another agent always requires your approval when its program or package is
  recognized (`pi`, `claude`, `codex`, `npx @anthropic-ai/claude-code`…): this is a list of
  names; an agent absent from it is treated as an ordinary command, as is an agent named
  as the line's command by a path containing whitespace (`'my tools/pi' -p tâche`; behind
  `env` or `find -exec`, it is recognized). A sepia launcher is not recognized when the
  binary or package has another name (`sepia-copy self gui`), when a variable names it,
  when the same line checks out what it starts, when only the PATH finds its name
  (`pi-store`), behind an unknown interpreter written alone (`tsx gui/server.ts`), in
  what a `find` started from a directory above the package finds, in a copy under another
  name (`cp gui/server.ts x.ts && node x.ts`), through a link not created by the line
  itself with `ln` (a hard link, `cp -s`, an `ln` started by `find` or `xargs`, another
  call), or in what `xargs` receives from a command naming nothing of the kind
  (`cat liste | xargs node`) or from a file (`xargs -a`). Conversely, in a sepia checkout,
  `npx prettier`, `npx eslint`, or `npx tsc` on one of these files (including
  `cd gui && npx prettier --check server.ts`), `node --check gui/server.ts`,
  `bash -n bin/pi-store`, a `find` starting from the root, `gui`, or `bin` and running
  a program outside the read-only tables on what it finds (`-exec node --check {} \;`,
  `-exec bash -n {}`, `-exec node --test {} +`, `find . -name '*.test.ts' | xargs node --test`),
  and a program from the read-only tables behind a program other than `env`, `stdbuf`,
  `nice`, or `timeout` (`sudo -E cat gui/server.ts`, `flock verrou cat …`, `nohup cat …`,
  `strace -o t cat …`, `/usr/bin/env cat …`) are presented to you in `auto`; in any
  project, a `find -files0-from` that runs what it finds is too. These remain invisible:
  a quoted or escaped tilde that node opens as a directory named `~`
  (`node '~/gui/server.ts'`, or the same passed to `xargs`), what a pipe passes to
  `script` (`echo 'node gui/server.ts' | script -q /dev/null`), an extglob pattern after
  `shopt -s extglob`, `env -S` attached to its string (`env -S'node gui/server.ts' cat`),
  a word that may expand to nothing before the program being read
  (`env -u $X cat node gui/server.ts` with an empty `X`), a project `env` found by the PATH
  under that bare name (`bin/env` in a PATH directory you retain), and a `find` constructed
  by `xargs` from printed words (`echo -files0-from liste | xargs find -exec node {} \;`).
  Reading a file held under lease by another process costs a single wait (`lease-break-time`,
  45 s here) per decision, per “what does this line change” answer, and per session
  startup; beyond that, the leased file is treated as present but unreadable: what it
  names requires approval (is refused in plan mode), and a startup encountering it stops,
  asking you to correct it and reload. The rest (team mailbox, interface pages, store
  fingerprint) waits as before;
- `cd dossier && commande` is not recognized as read-only; its relative paths are,
  however, read from `dossier` for `deny` rules, as with `env -C`, `git -C`, or `make -C`,
  and from any directory given to a program that starts another
  (`unshare -w dossier commande`). `cd` is followed as bash follows it (`lien/..` returns
  to the directory containing the link) and as the kernel would; `cd -`, `popd`, a `cd`
  to a pattern (`cd sr*`), and `CDPATH` lead to known directories, and a tilde at the
  start of a word is read as bash reads it (`~+` the current directory, `~-` the previous
  one, `~toi` your home directory, `~0` the current directory), including in a redirection
  target (`cat < ~/…`), in the value of an operand written as `nom=valeur` (`dd if=~/…`),
  and in a `CDPATH` set on the line. Braces count for each word bash expands them into
  (`cat {.env,}` names `.env`, `cd {dossier,}` goes there, `{pi,} auth` runs `pi auth`).
  A quoted tilde, or one anywhere other than the start of a word, is just text
  (`grep '~>' fichier`). An opening bracket with no closing bracket before the next slash
  is just itself, as in bash: `[ -e fichier ]` and `[[ … ]]` are ordinary commands.
  What bash compares with text without expanding is just text: between `[[` and `]]`,
  only what a file test receives (`-f`, `-r`, `-nt`…) is a file of the line, and `case`
  branch patterns are neither commands nor files. An assignment's value is not a glob
  (`DEBUG=* npm run dev`), and `${VAR}` is not a brace list. For a read command in the
  table, a glob matching nothing names no file (`ls *.pem` in a project without `.pem`,
  including inside a loop: `for f in a b; do ls *.pem 2>/dev/null; done`), unless a prior
  command on the line could have created one; the directory bash traverses to search is
  still read. For other programs, the glob's text is judged as a path, because they may
  match it themselves: `rm -f *.pem`, `git diff -- '*.pem'`, and an unknown program's
  `--exclude=*.pem` are refused where a rule covers that text.
  A script passed to a shell is read like the line itself, however it reaches it:
  `bash -c '…'`, a here-document or here-string, `eval`, `trap`, `source /dev/stdin`,
  the string of `env -S`; the command line a bash built-in receives through an option
  (`mapfile -C '…'`, `readarray -C`, `compgen -C`, `complete -C`, `bind -x`, `fc -e`,
  `history -s`), whether its value is a separate word, attached to the option, or behind
  grouped letters (`mapfile -tC'…'`); what an `echo` or `printf` on the line sends to it
  through a pipe (`echo 'cat .env' | bash`, whether the shell is directly behind the pipe,
  in a group, a loop, or after a newline) or process substitution (`bash <(echo …)`,
  `{ bash; } < <(echo …)`); what command substitution places among its words
  (`bash -c "$(echo …)"`, `eval "$(…)"`); the value of a variable or git setting that a
  program can execute (`GIT_SSH_COMMAND='…'`, `EDITOR='…'`, `git -c core.sshCommand='…'`,
  an alias starting with `!`) whenever it contains a command line; the line `tmux`,
  `screen`, `rsync -e`, `watch`, `su -c`, or `flock -c` passes to a shell; recipes given
  to `make -f -`; the value of a variable the line itself executes (`cmd='…'; $cmd`,
  `eval "$x"`). A program whose name ends in `sh` (`rbash`, `busybox sh`), or named by a
  link sepia cannot follow (`/proc/self/exe`), is considered a shell; a project script
  named with an extension (`./scripts/release.sh "…"`) is not, its arguments are its own,
  and further along the line a word ending in `sh` is a shell only if it receives a line
  through `-c` or reads its input (`timeout 5 rbash -c '…'`, not `npx vsce publish -m "…"`).
  Words sent by `echo` or `printf` to `xargs` or `parallel` are files of the line
  (`echo .env | xargs cat`). Commands in a substitution are read whether quoted or not
  (`echo "$(cat .env)"`), in a here-document with an unquoted delimiter, or between
  backticks. The files a script names, where it goes, and what it moves belong to the line.
  Text bash may evaluate after reading the line is not a definite script: a word left
  unchanged (single-quoted, behind a backslash, in `$'…'`) containing `$(…)` or backticks.
  Such text counts only where bash itself may evaluate it: the value of an assignment,
  written alone or before a program (`FOO='…' node x.js`), a word of a command bash
  executes itself (`test`, `[[`, `let`, `declare`; a function on the line; a command named
  by a variable), an array value, a redirection target, a here-document retained by bash
  (read by `read` or `mapfile`, or captured into a variable by substitution). Bash
  evaluates it if it becomes a prompt (`PS4`, `${x@P}`) or a number (an index, `$((x))`,
  `$[…]`, `test -v`), and sepia does not determine which word on the line causes that.
  When commands in such text name a file covered by a `deny` rule, the line is presented
  to you in every mode, including `bypass`, and refused in `plan` (“May reach a file that
  rule read(**/.env) denies: a text of the line holds a command that bash runs once it
  evaluates that text”); it is never automatically refused. The same applies to the
  line an executed variable receives other than through a written assignment
  (`read -r cmd <<< '…'; $cmd`, `printf -v PROMPT_COMMAND …`, `x=$(cat <<'EOF' … EOF); $x`,
  `eval "$(cat <<'EOF' … EOF)"`), and to a read under a directory named by a rule when
  such text can create the directory, whether written before or after it
  (`x='$(tar xf backup.tar)'; echo "${x@P}"; cat made/.env/token`).
  A word given to a program (`git commit -m '…'`, `gh pr create --body '…'`, `node -e '…'`,
  `grep '…' fichier`) and text that `echo` or `printf` writes to a file are data: the
  line is not presented to you because of them. It still is if what the program prints
  can return to bash: the line contains a substitution (`$(…)`, backticks, an arithmetic
  expression `$((…))`) or a built-in that stores what it reads in a variable (`read`,
  `mapfile`). This is the remaining cost:
  ``gh pr create --title "$(git log -1 --format=%s)" --body 'Use `cat .env` to check'``
  requires approval, as does a commit message held in a variable
  (`msg=$(…); git commit -m "$msg"`). What a program itself does with its words
  (`ssh hôte '…'`, `make VAR='$(shell …)'`) is not read.
  `{nom[indice]}` attached before `<` or `>` is the variable to which bash assigns a
  descriptor, whatever quoting the index uses: bash computes the index and executes
  the substitutions it contains. Their commands are read like those of the line
  (`echo x {a['$(cat .env)']}>/dev/null` is refused), and such a line is never a simple
  read-only line. Written with whitespace before the operator (`{a['…']} >/dev/null`),
  the word is just an argument.
  These remain text: a commit, tag, or note message (`git commit -m "retire config/.env"`);
  an address (`curl https://exemple.org/.env`), except `file://`, which names the file,
  and except if a directory named like its scheme (`https:`) exists or is named on the
  line. These are not read as commands, but remain words of the line, each of which can
  name a file: what is passed to a program that is not a shell, including behind `-c`
  (a search pattern, `psql -c '…'`, `python3 -c "…"`); the value of a variable that no
  known program executes and that the line does not start
  (`msg="corrige .env"; git commit -m "$msg"`, JSON, a pattern); the line of `ssh hôte '…'`,
  which runs elsewhere; array values (`fichiers=(src/*.ts)`). Such a word is refused when,
  read as a path, it falls under a rule: `psql -c 'cat config/.env'`,
  `ssh hôte 'cat /srv/app/.env'`, `msg="corrige config/.env"`. When the program saves a
  download under the name from its address (`curl -O`, `wget` without `-O`), that name is
  a file written by the line (`curl -O https://exemple.org/.env` is refused), and a file
  passed through a marker (`curl -d @.env`, `-F champ=@.env`) is a file of the line. An
  arithmetic expression consisting of names, numbers, and operators (`$((2*3))`,
  `((i++))`, `for ((i = 0; i < n; i++))`) runs nothing.
  A line binding a name to a program (`hash -p`, `BASH_CMDS`, an `alias` where bash expands
  aliases) can start any program: a rule on a command makes it require your approval.
  Copying or moving a tree (`cp -r modèle/. .`, `mv dossier nom`) writes every file it
  brings: if it brings agent code or a file covered by a rule, the line requires approval
  or is refused as if each were written by name, and read where it is
  (`cp -r sauvegarde/agent copie` is refused if it contains a file covered by a rule under
  its name there). This applies to `mv` and `cp` written with options sepia knows.
  `mv -t dossier source`, `cp -t`, `--target-directory`: the named directory is the
  destination. With an option accepted by `cp` and `mv` but not allowed by an editing
  mode (`--backup`, `-L`), behind another program (`env cp -r`, `nice mv`), or when a
  written operand cannot be read from the line (a word containing `$`, a destination
  pattern), the files the tree brings are not judged where the copy would write them,
  but each file in the trees it could take is read where it is:
  `cp -rL sauvegarde/agent copie`, `env cp -r sauvegarde/agent copie`,
  `cp -r --backup sauvegarde/agent copie`, and `cp -r sauvegarde/agent "$d"` are refused
  if the tree contains a file covered by a rule by name. A tree with more than 2000
  entries is not read: the line is then an ordinary command (requires approval in
  `default` and `acceptEdits`, judged by the classifier in `auto`), and passes in `bypass`.
  With `cp -L`, `-H`, or `--dereference`, links in the copied tree are followed, and each
  target is a file of the line: such a tree with more than 2000 entries triggers a
  question in every mode, including `bypass`, and a refusal in `plan`. A source hidden
  by a variable (`cp -r "$src" copie`) is not read, and `rsync` and `tar` remain ordinary
  programs: in `bypass`, they move a file out of the name under which a rule covers it.
  What `find` executes (`-exec`, `-execdir`, `-ok`) is read as a move, copy, or link when
  that is what it is, with the starting point of `find` in place of `{}`. What it finds
  may have nothing to do with the rule: when this starting point is above files of a rule
  written by location (`read(later/secrets/**)`),
  `find later -maxdepth 0 -exec mv {} old \;` requires approval in every mode, including
  `bypass`, and is refused in `plan` (“… find is told to move, copy or link what reads
  as …/later with its starting point in the place of {}, a folder above the files of the
  rule”), whereas `mv later old` is refused. Under the default rules (`read(~/.ssh/**)`),
  this applies to any such `find` started from your home directory
  (`find . -name '*.bak' -exec mv {} {}.old \;`; `find . -name '*.bak' -exec rm {} \;`
  is not affected). Files in the tree below what `find` found are not listed: in `bypass`,
  `find conf -maxdepth 0 -exec cp -r {} out \;` copies `conf/.secrets/`, whereas
  `cp -r conf out` is refused. Another limitation, in the other direction: a copy or move
  whose roles cannot be read, to a directory above a rule's files, is refused because
  its destination is taken for what it carries away. Under `read(~/.ssh/**)`,
  `env cp a.txt ~`, `timeout 5 cp a.txt ~`, and `find . -name '*.md' -exec cp {} ~ \;` are
  refused in every mode, while `cp a.txt ~` is not. A relative `ln -s` target is read
  from the link's directory, and a link to a directory above a rule's files (`ln -s ~ h`,
  `ln -s deploy d` under `read(deploy/secrets/**)`, `ln -s sub s2` under `read(sub/*.txt)`)
  is refused like moving that directory: its files would be read under another name.
  `ln` creates its link in the directory given last or with `-t`, under its target's name
  (`ln -s ../modèle/AGENTS.md src` creates `src/AGENTS.md`), and in the command's working
  directory when it has only one operand: this entry, which no word on the line names,
  counts among what the line writes, for path rules and for agent configuration
  protection alike; under `edit(sub/data.txt)`, `ln -sf ../data.txt sub` is refused in
  every mode. With `-T`, the entry is the last operand itself; with `-n`, a link to a
  directory placed there is replaced instead of followed; with `-b` or `-S suffixe`,
  what was there is kept alongside under its name followed by `~` or the supplied suffix,
  and that name also counts. These are not read: a numbered backup name
  (`--backup=numbered` is treated as `~`), a suffix supplied by the environment
  (`export SIMPLE_BACKUP_SUFFIX=.bak` earlier on the line), and backups made by `cp`,
  `mv`, and `install`. A target supplied through a variable (`ln -s $CIBLE src`) leaves
  the entry's name unknown: the line is an ordinary command judged by the classifier
  in `auto`. `install`, `rsync`, `tar`, `unzip`, and `git mv` remain ordinary programs:
  under a rule forbidding writes to the entry they create, they pass in `bypass`, like
  `cp --backup` copying into a directory (`cp --backup data.txt sub/x` under
  `edit(sub/*/data.txt)`, whereas `cp data.txt sub/x` is refused).
  A word whose destination sepia cannot determine triggers a question whenever a `deny`
  rule concerns a path, in every mode: a tilde it cannot identify (`~autre/…`, `~2/…`),
  braces that are partly quoted or produce more than 512 words, a tilde or a `cd` with
  no directory on a line changing `HOME`, a `cd -` or `~-` on a line changing `OLDPWD`,
  or a glob on a line changing how bash reads globs (`shopt`, `BASHOPTS`). When the
  directory truly cannot be established (more than sixteen directories on a line, a
  `CDPATH` held in a variable), a relative path triggers a question whenever it could
  fall under a `deny` rule, in every mode; so does a relative glob, since the names it
  matches there are unknown. Likewise, a glob whose names sepia cannot list, because
  it matches more than 500 or the directory contains a name that is not valid text:
  the line requires your approval in every mode whenever a `deny` rule concerns a path
  (`cat node_modules/*` in a large project). A `cd` to a variable (`cd "$DOSSIER"`) is not
  followed: like any path written with a variable, it escapes `deny` rules in `bypass`;
- these are not followed: a script file the line writes then starts
  (`echo 'cat .env' > s.sh; bash s.sh`); what another language's interpreter executes
  (`python3 -c "…os.system(…)"`, `perl -e`, `awk 'BEGIN{system(…)}'`); a program outside
  the list passing its line to a shell (`outil -c 'cat .env'`); a variable the line does
  not set (`bash -c "$x"`) or that only another program executes (`CC='…' make`); behind
  another program, a shell whose name does not end in `sh` (`env nu -c '…'`) or that
  receives another option before `-c`. The cost of what is followed: whenever a pipe
  precedes a shell on a line, what earlier `echo` and `printf` calls print is read as
  its script (`echo "voir .env" | tee journal; bash run.sh` is refused);
  `rsync -e "ssh -i ~/.ssh/clé"` is refused like `ssh -i ~/.ssh/clé`; a download saved
  under a name covered by a rule is refused (`curl -O …/ca.pem`, `wget …/.env.example`,
  with the default rules). A line with an unclosed `[[`, nested more than 256 levels
  deep, or whose `((` requires reading too far, requires your approval in every mode
  whenever a `deny` rule exists;
- a repository hook triggered by a git command that writes (`pre-commit`, `commit-msg`,
  `pre-push`, husky's hooks) is project code, like a `Makefile`: `git commit` runs it
  without any question beyond that for the command itself, and in `bypass`, a `deny`
  rule on a command cannot see what it executes;
- git can obtain its configuration from somewhere other than the line (`GIT_CONFIG…`
  variables, `-c include.path=…`, `--config-env`): what it starts then is unknown, and
  the line requires your approval whenever a `deny` or `ask` rule concerns a command;
- outside the project, the agent reads only its own resources and the output files
  pi wrote for this session without approval, not the rest of the temporary directory,
  except what an `allow` rule frees (`bash(cat:*)` lets `cat ../ailleurs/fichier` run freely).

For unattended work on untrusted code, run pi in a container.

## Subagents

The agent delegates with the `agent` tool. Each subagent has its own context window and
follows the session's permission mode; its questions appear for you, prefixed with its name.

| Type | Role |
|---|---|
| `explore` | read-only code research |
| `plan` | implementation plan, read-only |
| `general` | performs a slice of work, all tools |
| `review` | adversarial review, no edits |
| `browser` | drives the Playwright browser to check a page or workflow (repository only: the standalone binary does not include it) |

`/agents` lists the types and running agents. To define one, or replace a supplied type,
create `~/.pi/agent/agents/<nom>.md`:

```markdown
---
name: review
description: Revue par un modèle d'une autre famille
tools: read, grep, find, ls, bash
model: openai-codex/gpt-6-sol
---
Consignes ajoutées au prompt système de l'agent.
```

`model` runs an agent on a different provider from the session: this is how subscriptions
can be combined. `permissionMode` can only tighten the session's mode, never loosen it;
any value that is not a mode makes the agent read-only, and a `tools` field naming
nothing leaves it without tools. `/agents` reports these definitions, unknown tool names,
and unreadable files (which no longer prevent pi from starting).

A subagent stays within the session's boundaries: its working directory is inside the
project; it has no tool the session lacks (an agent connecting to MCP servers itself
keeps only the tools the session can call at that moment, named individually: anything
you excluded at startup with `--exclude-tools` or `--tools`, a server disabled or hidden
by the project's `.pi/mcp.json`, or a tool hidden by it is not restored to the subagent,
whether it works in the project or a subdirectory; if the session can reach no MCP tool,
the agent connects to no server); it applies the project's rules; and if you tighten
the mode along the way, it follows immediately, even when running in the background:
from its next call, without an already authorized change remaining queued behind a
question (the call requiring your approval is then returned to the agent, which asks
again with that call alone). If it can no longer read the session's mode, it becomes
read-only, and you are notified. “For the session” permissions are passed on only for
the current session, not after `/new`.

Anything a subagent displays to you carries its name in brackets, added by your session
rather than by the subagent, with control characters spelled out: it cannot impersonate
a dialog from your session. This applies to its questions, results, activity, and
messages alike. Its write request shows the content to be written. Pi itself decides
whether to trust a subagent's directory, as for your session: code appearing in `.pi/`
along the way is not loaded without your decision, and a subagent of a session started
with `--no-approve` does not load project files either. It also starts with what your
session received on its command line: extensions passed through `-e` (including sepia,
if that is how you load it) and everything you excluded (`--no-extensions`, `--no-skills`,
`--no-context-files`, `--no-mcp`…).

A subagent never has pi's tools for listing and reading MCP resources, nor tools from
a server defined by the project's `.pi/mcp.json`: it does not read that file, and the
same name would identify your global server, or none, for the subagent. For a subagent
to use a server, declare it in your `mcp.json`.

A project can supply its own agent definitions (`.pi/agents/`), but only add them: a
repository definition replaces neither a supplied agent nor one of yours, and its
`mcp: true` is ignored. A definition restricting the agent under a misspelled key
(`allowed-tools`, `mode`…) makes it run read-only and without tools; `/agents` says
which one. A `/reload` stops running background agents and reports that it did so.

### Discussion between agents

An agent started in the background stays alive after its turn. `send_message` writes
to it; it can write to the `lead` (your session) or another agent, and every result
returns as a message. `list_agents` shows who is there; `stop_agent` stops one.

A message or agent record is limited to 1 MiB of UTF-8 JSON, including its envelope.
If a group message exceeds the limit for even one recipient, nobody receives it.
An oversized message already in a mailbox is archived without being delivered.

## Letting agents use other profiles

An `agent` request can name a saved `profile`, or use a `model` directly. The first use of a profile asks permission for this session or this project. A direct model on another provider/account asks too, including a model in an agent definition, a batch or a codemode call. For a profile with a fixed model, the question names that model, and a conflicting `model` argument is refused. A canonical alias for the same model is allowed. For a profile that specifies only a provider, the question and settings list explicitly cover the models of that provider. A direct model approval covers that exact resolved model. All three apply to the currently configured account and endpoint.

Permission covers later turns and messages while it remains valid. Descendants need permission for their own profile. The Providers & models settings panel lists the permissions of the open session. Untick one to block new starts, turns and messages; an agent already running may finish its current turn. Enabling it again permits fresh starts and does not revive an already revoked agent. A broadcast uses the recipients present when its permission check starts; agents that join later do not receive it. If a recipient fails its permission check, the entire send is refused before publication. Immediately before publication, every selected recipient must still be present, reachable and have the same launch identity. A later revocation can leave a message in a mailbox, but the recipient checks its permission again before handling it. Check the team and retry if needed.

A profile approval is tied to its saved snapshot. Editing, renaming or deleting that profile revokes its agent approvals; undoing the edit does not restore them. Session profile snapshots still remain intact. A different configured account, endpoint or authentication header requires approval again. When a provider exposes no stable account identity, OAuth token rotation also conservatively asks again. No key or account fingerprint is shown to the model or interface.

The permission mode still applies. A child can only inherit or tighten its parent's mode, including changes made while it runs; provider approval never grants file or command permissions.

## Session memory

Use `/memory` in the terminal or **Session → Memory** in the GUI while a
saved conversation is idle. Choose **Add** and a short topic name such as
`release.date`. A decision or requirement cites one of your messages.
Evidence cites a successful tool result. Select the whole text, a unique
phrase or a range. Review the literal excerpt and its source before saving.

Open a topic to inspect, edit or delete it. Editing replaces the citation
under the same name. The preview shows both versions. Deleting removes it
from the current branch and keeps the original message and earlier history.
Cancel to leave the branch unchanged.

To share a local topic with another saved session of the same project,
open it and confirm **Share with project**. Anyone who can open those
sessions may read the excerpt. In the other session, open **Project memory
→ Browse sessions**. Choose the source and topic, compare the excerpts and
confirm. For an older session, enter the key shown in its **Project memory**
menu. The source offers its last saved branch. Strict sessions share only
within the same isolated project.

A link keeps the local version. If either version changes, review the
publication again or remove the link to use the local version. **Stop
sharing** invalidates existing links. Sharing alone sends nothing to a
model. Each session can publish eight topics and link up to four.

For a one-turn recall, start a message with `@memory` and a space, for
example `@memory When can we ship?`. The interactive terminal and GUI
rank current topics by words in your question. Choose a budget of 1, 2
or 4 KiB and up to five excerpts. **Preview selection** finishes early.
You can remove the last choice or change the limit if the selection is
too large. Check the model, sources and excerpts before you confirm.
Cancelling before confirmation stops the question. Once you confirm,
the question can remain in the history even if the request is interrupted.

The limit counts the added text, including its citations and framing.
It cannot predict tokens or price. Sepia attaches the excerpts as
untrusted data to the first model request of this turn. Leave out
sensitive or suspicious quotes. The reply may repeat information in the
history. Later turns add nothing automatically. Use `@memory` again after
reopening or compacting the conversation. Recall accepts text questions
without commands or images. Strict `self memory` only manages excerpts.

Opening the extension in a system Pi without Sepia’s writer is read-only.
In a strict terminal use `SEPIA_SANDBOX=required sepia-strict self memory --session FILE` with the
saved file's basename. Enter the code shown with the preview to confirm.
See [task memory](docs/task-memory.md) for limits and recovery.

## Ultracode

Write `ultracode` in a request, or run `/ultracode <demande>`. The agent receives an
orchestration method: explore in parallel, plan, build in slices, obtain adversarial
reviews, verify every finding, and prove it with tests. `/ultracode` alone enables it
for the entire session.

It uses `codemode`: the agent writes a script that starts subagents in parallel and
chains the steps, and only the script's output returns to its context.

The same observation appears in CLI and GUI: run identity, status, up to 24 todo steps,
team tool calls (including descendant and nested codemode calls), delegation attempts at every supported depth,
unsettled work and tool errors. `/ultracode status` refreshes it; `/ultracode stop`
stops the coordinator and requests shutdown of its owned direct agents. Use these commands
in the GUI composer too. Completed requests close their remaining idle helpers.

Between runs, `/ultracode budget tools=256 agents=16 minutes=30` sets the next budget.
Limits are 1–4096 tools, 0–64 team delegation attempts and 1–240 minutes.
Time spent waiting for consent, running background work or saving a session
counts against the time limit. A delegate waits for the coordinator to save its
request within that time limit. If a write seems slow, check `/ultracode status`
before deciding whether to stop. If a reply is lost, inspect the task and its files
before trying again.

A delegation attempt uses a slot before provider consent. A failure or cancellation
still counts. The strict runtime enforces its own OS quotas and tracks provider
spending separately.

Budgets and observations are saved in the current session branch. On restart or branch
change, a previously active observation is marked interrupted. Nothing is replayed.
Completed steps remain visible, but their labels are observations, not proof of effects.
Inspect unfinished tools and files before explicitly submitting a new request. Such a
request starts a fresh budget; this increment has no automatic workflow continuation or R1 replay.

When selecting another conversation branch, Ultracode drains the previous attempt's
owned agents before admitting ordinary tools on the selected branch. A late observation
from the branch left behind does not become a journal failure or write into the target.
A real journal-write failure or an unconfirmed child shutdown still blocks new tools;
changing branches does not clear it. Old agent results, messages and permission grants
are not replayed or transferred by navigation. A text request submitted while the
branch is still changing is refused with a warning and is not recorded as a user
message. Submit it again explicitly once navigation has finished.

`/ultracode status` also shows the durable delegation registry: stable attempt identity,
parent, actual agent name, bounded task brief, lifecycle status and tool totals. Up to eight
observed todo steps per agent are retained, with 160-character excerpts; the coordinator
keeps up to 24. This is a bounded observation summary, not a complete task history or a
shared task-claim scheduler. Keep detailed evidence in the conversation. Ordinary agents
started outside an Ultracode workflow retain their ordinary lifecycle and do not join its budget.

Use `/ultracode resume` in an idle interactive CLI or GUI session to review the latest
interrupted workflow and explicitly confirm continuation. The review shows the checkpoint
and total limits. A new attempt keeps the recorded steps and earlier tool/agent/time usage;
time spent stopped is excluded. Adjust `/ultracode budget` explicitly if the remaining
budget is exhausted. An unrelated new request still starts a fresh budget.

Continuation starts a new model turn to inspect current state and plan remaining work.
No stored call is replayed and no old agent is restarted; new calls use normal permissions.
Changed branches/checkpoints invalidate confirmation. Only a checkpoint anchored to its
persisted original request is eligible; older unanchored observations require a new explicit
request. A failed tracking/unknown shutdown state and more than 64 attempts are refused.
R1 stays disabled. Completed labels remain observations, not proof of exactly-once effects.

## Exploration

- `grep`, `find`, and `ls` are enabled alongside `read` and `bash`. `grep` removes lines
  from files covered by a read `deny` rule from its results; `find` and `ls` remove their
  names, and the result says how many. A line that no existing file explains is removed
  too and reported separately. Checking a result is bounded: 1,000 files or names, and
  a fixed amount of work on read `deny` rules, independent of machine load (enough
  to check 1,000 names under the default rules and around a hundred additional rules
  beginning with `**`; fewer names under a very large or costly rules file). Once a
  bound is reached, or as soon as a directory in the result can no longer be listed,
  nothing more is returned: the remainder is removed and reported as unchecked,
  including a line resembling one from an unrestricted file. A line ending no name
  (part of a name written over multiple lines) returns only with the line ending that
  name. Pi's note about its own limit remains.
- `web_search` and `web_fetch` search and read the web. They leave the machine, so they
  follow the mode: a question in `default` (a `web_fetch(domain:pi.dev)` rule or
  `web_search` in `allow` removes it), the classifier in `auto`. A redirect is followed
  only if it stays on the requested address: same host, same port, same path except
  for a trailing slash, and from http to https, never the reverse. Any other redirect
  is not followed: the tool returns the target address, and the new call is judged on
  that address. A rule written as an address therefore covers only addresses it names,
  not those they redirect to.
  A page's text is bounded whatever its address: links are completed with the page's
  address as long as this adds no more characters than the page contains, or 40,000 if
  it contains fewer (and no more than `maxChars`), and never if that address exceeds
  300 characters; the others remain as written by the page, and the `Source:` line
  gives the address they are relative to.
- Playwright is connected by default with the repository (the standalone binary does
  not include its server). Its tools are loaded on demand through `tool_search`.
  Observation tools (snapshot, screenshot, console, network) are allowed; navigation,
  clicking, and typing follow the mode. Among subagents, only `browser` starts the browser.
- `/explore <question>` divides a question among several `explore` agents.
- `/review` starts an adversarial review of the current diff.

## Other commands

| Command | Effect |
|---|---|
| `/todos` | the agent's task list (also displayed above the editor) |
| `/mcp` | manage MCP servers |
| `/skill:sepia` | gives the agent a map of this configuration so it can modify it with you |

## In a graphical interface: pi-gui

Sepia works in [pi-gui](https://github.com/minghinmatthewlam/pi-gui), verified by running
it (development version, scripted model): permission questions appear and can be
answered, each thread has its own mode and permissions, retained after a reload and
restart, and subagents start.

Pi-gui is not installed on the system: it is built from its source in `.repos/pi-gui`.
To start it:

```bash
cd .repos/pi-gui/apps/desktop && PI_OFFLINE=1 corepack pnpm exec electron . --no-sandbox --disable-component-update
```

What changes compared with the terminal:

- the `Shift+Tab` and `Alt+M` shortcuts are not forwarded: change mode with `/mode` or
  `/permissions`; the current mode appears as text above the input area;
- a question includes what it asks you to approve: the content of a write, the text
  of a plan, over several pages if needed, because pi-gui does not draw the call behind
  the dialog;
- closing a dialog without choosing (the `Cancel` button, Escape, opening another
  thread) does not execute the action; the agent is told that the question was closed,
  not that you refused;
- a question from a thread you are not viewing appears only when you open that thread;
- subagents are `pi` processes: `pi` and `node` must be on the application's PATH;
  they do not appear as threads;
- pi-gui's own tools (child threads, scheduled tasks) require your approval in `default`,
  like any tool that can make changes;
- pi-gui remembers the `--permission-mode` flag per project and replays it on each
  startup: sepia does not let that flag loosen the mode you left the thread in;
- pi-gui checks its own version on `api.github.com` at startup, with no setting to
  prevent it; `--disable-component-update` disables Chromium component updates.

## What leaves the machine

Sepia makes sure pi contacts nobody on its own. To check:

```bash
task egress
```

starts the repository's pi twice (in a terminal, then bare in RPC mode), each startup
under `strace` and behind its own local proxy that lets nothing out, and lists every
connection attempt: requests reaching the proxy, and any call connecting or sending
to an IPv4 or IPv6 address alongside the proxy, including a local address (the machine's
resolver often listens on one). An attempt is counted against the startup that made
it, which is not over until every process it left behind has finished. There are none
at interactive startup. `task egress -- --online` shows what pi would do without sepia:
version checking and model catalogs on `pi.dev`. Tracing starts at launch. Pi has 15 s
to become ready with the repository launcher, 30 s with the standalone binary
(`SEPIA_EGRESS_READY_SECONDS`). Once pi is ready, the check observes it for the full
duration (`SEPIA_EGRESS_SECONDS`, 15 s by default). That same value sets the cleanup
deadline after the stop request, independently of the startup deadline. If either
startup does not become ready, or the traced process (`script` for the terminal, the
launcher in RPC) stops during observation, the command fails without providing a count
(exit code 3 from `scripts/egress.mjs`, which `task` returns as 201 while printing
“exit status 3”). Without a working `strace`, it also fails without counting (script
exit code 2, 201 through `task`).

Its output states what it cannot see: where a Unix socket leads (those contacted by a
startup are named), a connection made through `io_uring`, what another program on the
machine does for pi without having been started by it, what a pi left running would do
after the observation period, and what a killed process would have done afterward.

| What is disabled | How |
|---|---|
| version checking, model catalogs, installation ping to `pi.dev` | `PI_OFFLINE` set when sepia loads; `enableInstallTelemetry` and `enableAnalytics` set to `false` |
| a round trip to the npm registry every session (Playwright server) | the server starts from this repository (pinned version), no longer through `npx` |
| npm update notification and audit | the repository's `.npmrc` |

What sepia cannot disable:

- requests to your chosen model provider: they carry the conversation content, hence
  the project path, a `User-Agent` of `pi/<version>`, and, for Codex and OpenCode, the
  session identifier; refreshing login tokens contacts the provider's authentication
  service;
- a pi started in RPC mode by another program (a graphical interface) requests its
  catalogs from `pi.dev` before loading sepia: set `PI_OFFLINE=1` in that program's
  environment;
- devbox sends telemetry: `export DO_NOT_TRACK=1` in your shell profile disables it;
- the browser Playwright opens is your Chrome, with its own traffic.

These leave only on your command: `/share`, `/bug`, `/login`, `web_fetch`, and `web_search`,
and `task update:models`, the only place where pi fetches the model catalogs of connected
providers (`task pin`, which changes the repository's pi version, goes through npm).
Pi also resends the last request to your provider on its own to keep its cache warm
(`cacheWarming`): nothing goes to a third party, but set `"cacheWarming": "off"` in
`~/.pi/agent/settings.json` if you do not want that.

To let pi behave as it would without sepia for one session: `SEPIA_ONLINE=1 pi`.

## The standalone binary

### The launcher's language

The standalone launcher's own messages, `self` command explanations, project-folder picker title
and interface supervision messages follow the process language. Choose it before starting:

```bash
SEPIA_LANGUAGE=en sepia self launch
SEPIA_LANGUAGE=fr sepia self gui
SEPIA_LANGUAGE=system sepia self quit
```

`en` and `fr` take precedence over the system locale. `system`, or an unset value, uses the locale
selection shared with the interface; an unsupported environment value falls back to English.
The English fallback also applies when the system has no supported language. This choice changes
Sepia's text, not the native picker's own buttons and controls, which follow the desktop locale.

A launcher's language is independent of the browser page's saved choice. Changing the page's
language does not change an already running launcher or server process. The desktop application
passes its resolved choice to future server starts; processes already running keep their environment.
Store and manifest verification, archive extraction, lock waits and refusals, cleanup, default
settings warnings, and system-pi version checks also use the selected language. Their nested
diagnostics keep their paths, sizes, modes, hashes and error causes. Messages supplied by the
operating system, Go libraries or external programs, and existing server log lines, retain
their source's wording inside Sepia's translated explanations.

Commands, option names, paths, exit statuses and the supervisor protocol are unchanged. `self path`
still prints the store path on standard output, with its translated extraction state on standard
error. `self version` retains version identifiers; surrounding descriptive text follows the choice.
Use `SEPIA_LANGUAGE=en` where a script relies on English diagnostic text. Reopening another instance
translates known refusal labels for display without changing the protocol words exchanged between
processes. One-time address codes remain removed from supervision output and logs.


The repository can produce a binary carrying everything: official Node, pi, sepia,
ripgrep, and fd, in a store verified on every startup. It requires nothing installed,
neither devbox nor npm.

```bash
task standalone
.scratch/standalone/sepia
```

`task payload` builds what the binary carries: the tree (~300 MB, under
`.scratch/payload/tree`), then its manifest and compressed archive (~75 MB, in
`carrier/payload/`); `task standalone` compiles the archive into the binary (~80 MB).
The first startup extracts the store under `${XDG_DATA_HOME:-~/.local/share}/sepia/store/<id>`
(2 to 3 seconds); subsequent startups verify it in full before starting pi, which
responds in about half a second on an idle machine, and refuse to start if it has
changed—`sepia self gc` removes it, and the next startup extracts it again.

The binary has its own agent directory (`<data root>/agent`): nothing in `~/.pi/agent`
is read or modified, so you need to log in again there. `PI_CODING_AGENT_DIR` still
selects another one, as with pi.

The binary does not write sepia's settings into this directory, as `task apply` does:
it reads them from its store at every startup. The supplied `deny` and `ask` rules
(`config/permissions.json`) apply beneath your own file
(`<data root>/agent/sepia/permissions.json`) and the project's, whatever the agent
directory; like built-in rules, they cannot be removed, and an `allow` rule does not
override them. Supplied `allow` rules are not adopted. If the supplied file cannot be
read, the session locks down, naming the file and `sepia self verify`. Sepia's
instructions (`config/AGENTS.md`) are given to every pi process of the running version,
including subagents, except with `--no-context-files` (`-nc`); your own working rules
go in `<data root>/agent/AGENTS.md`. `settings.json` and `keybindings.json` are created
in the binary's agent directory if absent, never merged, and never in a directory
selected by `PI_CODING_AGENT_DIR`. The binary includes neither the `browser` agent nor
the Playwright MCP server.

The environment the binary gives pi loses entire families of variables: `LD_*`,
`NODE_*` (except `NODE_EXTRA_CA_CERTS`, `NODE_USE_SYSTEM_CA`, and `NODE_USE_ENV_PROXY`),
`OPENSSL_*`, `JITI_*`, along with `GCONV_PATH` and `PI_PACKAGE_DIR`, and anything through
which bash executes code from the environment (`BASH_FUNC_*`, `PS0` to `PS2`, `PS4`,
`PROMPT_COMMAND`, `ENV`, and a `BASH_ENV` containing `$`, a backtick, or a backslash).
The agent's shell lines lose them too: a variable they need must be set in pi's shell
prefix (`shellCommandPrefix`). The PATH starts with the store's programs directory:
pi's `grep` and `find` tools run the binary's ripgrep and fd, unless
`<data root>/agent/bin` contains one.

| Word | Effect |
|---|---|
| *(nothing)*, `--pi=embedded` | the payload's pi |
| `--pi=system` | the first `pi` on the PATH, once checked: the program is queried, and a version other than the one the binary was certified against is refused, naming both |
| `--pi=system-untested` | the same, whatever its version, stating what is not guaranteed |
| `--` | the end of the binary's words: everything afterward goes to pi |
| `self verify \| path \| version \| gc` | verify the store, say where it is, what the binary carries, or remove stores no pi is using (`gc` names those it keeps and then exits with 1) |
| `self gui [--port N]` | the local interface, one per agent directory (therefore per user, as long as `PI_CODING_AGENT_DIR` does not name another), on the given port or a free one; its starting directory is the one proposed for a new session (see “The web interface”) |
| `self launch` | the browser launcher, the shortcut's “Open in browser” action: it asks the desktop for a directory, then starts the interface or passes that directory to the running one, whose page proposes it if usable, and opens its page in the browser (see “The Debian package”) |
| `self quit` | the “Quit sepia” action: it stops the user's interface, whether started by the browser launcher, the desktop application, or a terminal, and nothing else |

`SEPIA_ONLINE=1` restores pi's network access (useful for `pi auth login`): without it,
the binary starts offline, like the rest of sepia.

A data directory that is a link is followed (if you moved `~/.local/share`); a `store`
directory that is a link is refused, and an unusable data directory is reported as
such (status 78). A store module loads nothing outside the store: a name it does not
carry is refused as absent, even if a `node_modules` above the store or a global node
directory contains it. A store changed during a session (a source removed, moved, or
modified, a modified `package.json`, an added file, the store or its data directory
moved or removed) stops the process before pi rereads the package: on reload, `/new`,
`/resume`, and `/fork` (status 127, naming the first missing, modified, or added file),
with the payload's pi and with `--pi=system`, for the session and every subagent; a
subagent is not started on a changed store; a session where pi has not loaded the
package's checks stops in the same way. Dependencies (`pkg/node_modules`) are not
examined. The agent cannot write to the stores directory in any mode, including
unchecked mode (built-in rule); it can read them. A startup locks its store directory:
`self gc` keeps a store with a running pi; a startup finding the store locked by
another waits one minute, then stops (status 75; `lslocks` names the holder).

What is not covered: a process belonging to the same user can modify the store between
verification and loading. The session examines the store before starting a subagent,
but not between that examination and the subagent loading it, nor between the
end-of-session examination and pi rereading the package (the binary's next startup
refuses it); and nothing has been tried outside Linux x86-64 with glibc. The binary
is declared verified only after `task check:standalone`, which runs all repository
suites with the binary as the pi under test, where the repository's pinned pi cannot
start: sessions go through the binary, while unit tests and guarantee tests judge
the repository's engine. The pinned pi's programs are replaced with a decoy, and a
test starting it through its own path instead of the binary fails the gate; a test
importing its library to call its `main`, and a pi installed elsewhere, are not seen.
It passed in full on November 19, 2026, in about 2 hours.

### The Debian package

```bash
task deb                     # construit le paquet depuis les deux binaires
sudo apt install ./.scratch/deb/sepia-code_<version>_<arch>.deb
```

The package is named `sepia-code`: in Ubuntu and Debian archives, `sepia` is already
the name of an Emacs extension for Perl, with a higher version, which an update would
install in place of this application's old `sepia` package (up to 0.1.0-3).
`sepia-code` replaces that package and only that one (`sepia (<< 0.2)`): the Emacs
extension can remain installed alongside it. The programs keep their names, `sepia`
and `sepia-desktop`. If the old package was held against updates (`apt-mark hold sepia`),
unhold it first (`sudo apt-mark unhold sepia`) so `sepia-code` can remove it during
installation. To update `sepia-code`, let active tasks finish and quit Sepia. Open the
new `.deb` with your software installer, confirm the upgrade and relaunch Sepia.

`task deb` first builds the standalone binary (`task standalone`) and desktop application
(`task desktop`, on the host itself, outside devbox, against its WebKitGTK 4.1: it needs
the development packages, `libwebkit2gtk-4.1-dev` and `libgtk-3-dev`, a C compiler, and Go
in `/usr/local/go`), then assembles the package tree and builds it with
`dpkg-deb --root-owner-group`, without root privileges. Two builds of the same tree
on the same machine produce the same .deb file (the version and time come from
`debian/changelog`, and the entire tree uses that timestamp); another machine, with
different libraries, produces a different one. `task test:deb` holds the package to
everything below, and `desktop-file-validate` checks the shortcut.

What the package installs:

- `/usr/bin/sepia` — the standalone binary;
- `/usr/bin/sepia-desktop` — the desktop application (see “The desktop application”),
  which starts the `sepia` installed alongside it;
- `/usr/share/applications/sepia.desktop` — the “sepia” shortcut, opening the desktop
  application with two actions: “Quit sepia” (`sepia self quit`) and “Open in browser”
  (`sepia self launch`);
- `/usr/share/icons/hicolor/scalable/apps/sepia.svg`, and PNG sizes 16, 32, and 48 when
  a renderer (rsvg-convert or inkscape) is installed — the icon;
- `/usr/share/doc/sepia-code/` — copyright and release notes. The copyright names,
  with its holders and license, every work embedded in the two programs: official
  Node, ripgrep, fd, every npm module in the store, and the Go and every Go module
  linked into the programs.

The standalone binary is static and requires nothing; the desktop application links
to the system's WebKitGTK 4.1 and GTK 3: the package depends on their library packages
as named by `dpkg-shlibdeps` on the build machine (`libwebkit2gtk-4.1-0`, `libgtk-3-0t64`,
`libjavascriptcoregtk-4.1-0`, `libsoup-3.0-0`, `libglib2.0-0t64`, `libgdk-pixbuf-2.0-0`,
and `libc6` on the machine where it was built), and `apt` installs them with it. It
recommends `zenity | kdialog` (the directory picker), `xdg-utils` (opening the browser),
and `librsvg2-common` (the module reading the window's SVG icon: without it, the window
has no icon); without a picker, the browser launcher says so and reuses the last
opened directory, and with nothing to reuse, it stops with an explanation instead
of taking the home directory without asking.

The rest of this section describes the browser launcher, `sepia self launch`, started
by the “Open in browser” action; what the desktop application does when it owns the
interface is in “The desktop application”. The launcher asks the desktop for a
directory (zenity, then kdialog), prefilled with the last one opened, which it keeps
in `<data root>/last-project` (the data root can be a symbolic link, followed: its
target must be a directory private to you). One interface per agent directory: under
`$XDG_RUNTIME_DIR/sepia/gui-<empreinte du dossier d'agent>/` (without `XDG_RUNTIME_DIR`,
under `<data root>/run/`), a lock (flock) indicates a live server, and the log (0600)
keeps what the server says, with each address's code removed (`http://127.0.0.1:<port>/#…`):
that code is the key used to answer interface dialogs, and an agent can read the log.
The first launcher starts the interface in the chosen directory, which becomes the
directory proposed for a new session. The current address lives only in the memory
of the launcher supervising the server: a second launcher asks it, with the directory
you just chose, and the supervising launcher reopens the address in the browser,
without revealing it to anyone, and passes the directory to the server. A directory
whose path is not UTF-8 or contains a control character is not passed on, and the page
is not reopened: the second launcher says “a sepia interface is already running, and
its address was not reopened: directory refused”. The server checks a passed directory
like a typed path: if usable, the page proposes it (“A program on your account (the
shortcut, or another) proposes the directory …”, see “Proposed directories”) and adds
it only when you click—a directory already added, or the starting directory, is not
proposed; if unusable, the server log says “directory proposed by the launcher refused”,
without naming it. The second launcher says “sepia is already running; the chosen
directory is passed to the interface, whose page proposes it if usable, and I am
opening the latest single-use address.” The directory is written neither in the
response to the second launcher, nor in the log, nor in its output: the supervising
launcher says only “directory passed to the interface”. The server reads directories
one at a time and reads nothing more while one is being handled: anything writing
to its input waits; from an already read chunk, at most eight lines wait, and the
others are discarded (“launcher lines discarded: too many directories pending”).
Each of these messages is emitted once, then at most once every ten seconds with
the number of lines it counts (“… (N more)”). Canceling a picker while an interface
is running reopens its page without proposing anything; without an interface, it
starts nothing (“canceled.”). If the supervising launcher was killed, the second
says so, and you must quit the interface and restart it; if the interface was started
in a terminal (`sepia self gui`), no launcher keeps its address, and the second says
so through the desktop: “a sepia interface is already running, started in a terminal:
add <directory> from its page (‘Directory’ → type the path).” `self launch` never
writes the full address: started by the desktop, what it writes goes to the session
log. It writes only the address's shape, with the code removed, and forwards nothing
said by xdg-open, which quotes the address. If the browser cannot open it, it says so
through the desktop (a zenity window, otherwise a notification, otherwise standard
error), with xdg-open's status: quit sepia and run `sepia self gui` in a terminal,
which displays the address there. The launcher waits for the server and forwards
what it receives (Ctrl+C in a terminal, session termination); it passes its lock to
the server, which holds it while alive, even if the launcher is killed. “Quit sepia”
stops your user's interface, whether started by the browser launcher, desktop
application, or a terminal, and those an earlier version started per directory
(SIGTERM, which closes threads then the server); it touches nothing the locks do
not identify as such: a lock naming something else is reported and left alone, and
an unheld lock (a killed server, or a failed startup) is reported as “already stopped”
without signaling anything. The lock, log, and `last-project` are written only if
they are ordinary files private to you, under a single name: a symbolic link, a file
open to others or having a second name (a hard link, which would make another file
be written) is refused, reported, and left unchanged—`last-project` is then not
remembered, and for the lock or log, nothing is started.

Known limitations: the full address appears on xdg-open's command line and that of a
browser it starts; another user on the machine can read it in `/proc` where it is
not mounted with `hidepid`, and can reach the interface's local port. `self quit`
reads the pid from the lock then signals it by number: a pid reused by another
process between these steps would be signaled without inspection.

Where files live: the binary's store and agent directory under `<data root>`, desktop
application state under `<data root>/desktop/`; the interface's lock, log, and reopen
socket (`reopen`) under `$XDG_RUNTIME_DIR/sepia/gui-<empreinte du dossier d'agent>/`—a
directory `$XDG_RUNTIME_DIR` cleans up at session end. A directory or log accessible
to anyone other than its owner is refused: nothing starts, and the reason gives
the `chmod` that makes it private.

An agent cannot start either the browser launcher or the “Quit sepia” action:
`bash(sepia self:*)` is refused in every mode, and a line starting sepia or
sepia-desktop counts as starting another agent. The shortcut and its actions are
started by the desktop, outside any agent session.

An agent also cannot write to directories owned by the interface and desktop
application: `$XDG_RUNTIME_DIR/sepia/` (the lock, log, and reopen socket, when
`XDG_RUNTIME_DIR` is an absolute path), `<data root>/run/` (the same without
`XDG_RUNTIME_DIR`), and `<data root>/desktop/` (desktop application state). Built-in
rules refuse this for any line or tool naming them, in every mode, including
`bypass`; the agent can read them. They are built from the session's environment
(`XDG_RUNTIME_DIR`, `XDG_DATA_HOME`, `HOME`), read as the binary reads it, each
directory as the kernel reaches it: a project's `sepia/run` or `sepia-desktop`
directory remains part of the project. Where that environment names no data root
(an `XDG_DATA_HOME` or `HOME` that is not an absolute path, or no `HOME`), the session
says so at startup, and `run/` and `desktop/` are not protected; an interface started
with an environment different from the session's keeps its files in locations these
rules do not name. As with `holds/`, a line writing there without naming these paths
passes in `bypass` (`find <data root>/sepia -name lock -delete`, `tar -C <data root>/sepia -x`),
as does one naming them through an environment variable
(`echo x > "$XDG_RUNTIME_DIR/sepia/…"`, `"$HOME/.local/share/sepia/…"`) or making an
interpreter write them (`python3 -c 'open(…, "w")'`); `acceptEdits` requires approval.

## The web interface (first version)

```bash
node gui/server.ts
```

starts a local web interface with the repository (`--port N` to choose the port):
open the full address it displays. It carries a single-use code, which the page
exchanges once for a key kept only in memory: browser history retains only a spent
code. A reloaded page has lost its key: open it again, in the same tab or another,
at the next address the server displays. Commands, proposed rules, and tool calls
appear in text order; a record too long for a thread is skipped (the thread continues),
and a command unanswered after 60 s fails without stopping the thread. The server
listens only on `127.0.0.1`. Each thread has its own pi process, starting offline and
without MCP, in the mode given by your `defaultMode`, like a terminal session, in its
session's directory (see “One interface for all directories” below); its session is
saved to disk in a server directory (see “Saved sessions”).
The “Mode” button beneath the input area opens the mode question: the page never
changes the mode any other way.
The page shows response text while it is being written and restores this preview
on reconnection. The preview retains up to 32 KiB of UTF-8 text and 128 blocks; if
truncated or incomplete, the page says so. Some providers send initial text that pi
does not forward in fragments: it appears at the end of the block. Only the final
response enters the history.
Pending questions return when the page reconnects. Closing the tab leaves threads
active; “End thread” stops its thread, and stopping the server ends them all; their
sessions remain saved and can be reopened afterward. Anything written by the model,
a tool, or an extension appears as text, with invisible and control characters
spelled out, as in terminal dialogs; a thread's standard error goes to the server's
terminal, prefixed with “[Thread N]”. This version has neither a file panel nor a
terminal.

A response's text is read as Markdown: headings, lists, quotations, code blocks,
tables, emphasis, code, and links. HTML remains text, as does an image (`![…](…)`):
the page loads nothing written by a response. A link is a link only for a complete
`http` or `https` address, without a username or password, every character of which
displays as itself; it opens in another tab, and its host is written beside it.
Any other address remains the written text. User text, tool results, notifications,
reasoning, and questions remain plain text, without Markdown or links. A code block
keeps its tabs: “Copy” copies the code as displayed, “Copy response” the response's
text; copying is refused, with a reason, when the text contains a character the
page spells out (other than a tab or newline), since what would be pasted would
not be what you read.

The page has three columns. On the left, the sessions panel for all directories
(see “The sessions panel” below) and, at its foot, the settings gear (see “Settings”
below); in the center, the thread, beneath a bar whose title gives the directory
and session (“sepia › Title”) and a line showing where it works (“Working in ~/…”,
or “a private directory”); on the right, the “workshop”: background activity (agents
started in the background, with their latest activity, and “Running commands”,
including a command silent for a long time, such as `tail -f`, showing since when
and what it last wrote), the agent's tasks, session changes, and context (its
gauge, tokens, cost, compactions). At the top of the thread, a bar states the
execution's progress (“Running · 14 min · 2 commands running…”); “Question” leads
to the pending question, “Next error” and “Next waiting” to the next failed or
waiting call, “Details” expands or collapses everything at once, “Workshop” (or
“Collapse”, at the top of the workshop) reduces the right column to an icon strip
or reopens it. The “Session” menu groups Rename, Restart from a message, Compact and End. The panel is 304 px wide; from 720 to
1199 px, it becomes a 64 px strip: “New session”, search, one sign per “Needs
attention” session (with its directory's initial), and “All”, which opens the
full panel as a 320 px sheet; below 720 px, only one column remains: “Sessions”
opens a full-width sheet with the panel followed by the workshop, and the
workshop's nonempty counts appear in a row of badges beneath the bar. Empty workshop panels start collapsed.

Each tool call is a collapsed row: an icon, its kind in the page's language (“Command”, “Read”,
“Write”, “Edit”, “Search”, “Web page”, “Agents”, “Script”…), its main argument (the
command, path, address), its measurement (duration, lines, “+6 −2”), and its state,
in words and with a sign, never by color alone. Expanded, it shows the arguments
as the model wrote them, the tail of its ongoing output, and its result. The
states: “Planned”; “Awaiting decision” as soon as pi launches the call, which it
does before the permission question (the row then says the change to approve is
in the question beneath the thread); “Running” at its first output; “Waiting”
when a running call has written nothing for a minute, showing since when and
its last line outside the collapsed content; “Done”; “Error”; “Refused” for a
call the permissions extension did not let run, whose result is the refusal's
reason; “Interrupted” when the thread's process stops first; “Canceled” for a
script's call ended by the script before it finished. A script (codemode) shows
its calls nested beneath it in start order, and says when pi did not retain the
entire list. Several consecutive completed reads (reading, searching, listing
a directory) collapse into one row, “3 reads completed”, which expands into
each one; a running, waiting, or failed call never enters it. Each conversation
turn is a group with a summary header (“Turn finished · 9 activities · 2 commands
· … · 2 min 05”): the current turn and last finished turn are open, earlier ones
collapsed. Ongoing output shows its last 64 KiB and says how many bytes precede
them; a reconnecting page restores it for the four most recently updated running
calls. The model's reasoning is collapsed too. When you have scrolled up the
thread, “Back to the end” says how many lines have arrived since. A message
displays its first 100,000 characters and says it was cut; on reconnection, a
long conversation displays in chunks, with the pending question first.

A question appears beneath the thread, above the input area: its header identifies
the call it concerns and how many questions are pending (“Question 1 of 2 · the
next waits behind”), its choices are numbered for reference, and only a click
answers it: no key, not even a number. A question of at most 200,000 characters
arrives whole, without “Next”: the page scrolls, and choices appear beneath
everything they approve. A longer one (writing a file of several megabytes,
for example) arrives in pages of at most 200,000 characters, each beneath the
question's header and page number, with “Next”; only the last offers approval,
refusal remains possible on every page, and no question is refused because of
its length. The server marks each thread's pi for this purpose (`SEPIA_GUI_HOST=1`,
in the thread's environment only, never its own); a pi started by an agent from
a thread's shell inherits the marker, which changes only how its own questions
are split, never a decision. Pi's terminal keeps its pages, marked or not. For
an edit or write, the thread's pi permissions extension publishes the change
it asks to approve alongside its question (a subagent's question, relayed by
the thread, remains its text): replacements as pi will execute them (including
a pair supplied alongside the list), or the content written, with the question's
exact title; a model cannot write to this channel. The page draws this change
as a line diff (common lines at the start and end, then removed lines, “-”, and
added lines, “+”; a write as entirely added lines) only for the question whose
title matches the change: every other question remains its text, including a
model question (`ask_user`) imitating a change. Characters are spelled out as
in the question's text, except a tab, displayed as four columns of indentation.
A change exceeding 4000 lines, or too long to publish (128,000 characters), is
shown as the question's text, which contains it in full, page after page when
there is more than one.

The workshop's “Changes” panel lists what pi changed: for each edit, the diff
pi itself calculated from the arguments it executed, under the file named by
the patch in its result, never the arguments written by the model; for a write,
about which pi says no more, the file and line count given by the call's
arguments, as the panel indicates (“File according to the call's arguments”),
as for an edit whose result does not name its file. Files are grouped, most
recently changed first, with each one's latest changes first; a refused or
failed call does not appear. The page keeps the last 200 changes (older ones
are counted), cuts a diff at 100,000 characters and says so, and draws at most
20,000 lines and 1,000,000 characters of diffs; a diff beyond that is reported
without being drawn. A pi record too long for the page that might contain a
change is counted there; after a reconnection retaining only recent messages,
the panel says older messages' changes are not listed. There are no line
comments or edits to the proposed content.

In the input area, Enter sends and Shift+Enter inserts a newline; ↑ in an empty
area recalls the last message the thread received. During execution, Enter
(or “Steer”, the name “Send” takes) sends a message pi gives the model after
the current turn; Alt+Enter (or “Queue”) sends one it gives at the end of the
execution; if execution finishes in the meantime, pi starts one with this
message, so it is not lost. Escape interrupts execution, except when a question
is pending: interrupting would cancel the question, and no input-area key
answers it; “Interrupt” does. An opening question does not take focus. Messages
waiting in pi appear in a collapsed, read-only row, “Queue · N”, above the
input area: the page does not remove them, since the same queue also carries
what the package's agents send (a background agent's result, team messages).
“Interrupt” stops execution without removing them: they go with the next execution.

An `@` at the start of a word in the input area opens the list of paths the
thread has already shown: those named by its tool calls (their `path` and
`file_path` arguments, as the model wrote them) and those you already mentioned
in messages. The page asks the server for nothing and reads nothing from the
project: a path is proposed because the thread showed it, not because it still
exists, and tool results (output of `ls`, `find`, or `grep`) are not read.
The list filters as you type, ignoring case, twelve at a time: first a path
exactly matching what you typed, if seen, then the most recently seen. ↑ and ↓
select; Enter or Tab (or a click) writes the chosen path. The displayed list
changes only when you type: Enter writes the highlighted path, never another
that arrived meanwhile (a path shown by the thread during that time appears
at the next character you type). When the highlighted path already matches
what you typed (ignoring case), Enter writes nothing: it closes the list and
sends the message as is; the same applies when the list offers nothing or the
cursor has left the word. Tab inserts a completion and is returned to the
browser only when there is none. When Enter writes a path, the message is not
sent (Alt+Enter does send it); Escape closes the list without interrupting
anything, wherever the cursor is. The path is written as text, `@chemin`, or
`@"chemin"` if it contains whitespace (of any kind) or Chinese, Japanese, or
Korean punctuation, as pi's editor writes it: pi reads no file as a result;
the model receives that text. A name with a character that does not display
as itself (invisible, control, unassigned, or incomplete), too long (over 4096
characters), starting with a quote, or containing a quote when written in
quotes, is never proposed: the list says how many it excludes. The page keeps
the displayed thread's 500 most recently seen paths; when you return, it
recovers them from messages the server still keeps for that thread.

Beneath the input area, a line gives the thread's state: its mode (as displayed
by the permissions extension; a click opens its question), its model and
thinking level, the share of the context window occupied by the conversation
(“Context: unknown” when pi supplies no measurement, as just after compaction),
and the cost counted by pi, when the provider supplies it; tokens are in the
workshop's “Context” panel. Below 720 px wide, this line and the session buttons
collapse behind “…” so the input area and “Interrupt” stay on screen, even
with an open question. Clicking the model lists those for which pi has
credentials; clicking the level lists those the model accepts: the choice
is sent as pi listed it, and the line updates when pi responds. Pi does not
report a model change on its own: the server requests its state when a thread
opens, at the end of every execution and compaction, and after every choice;
anything pi did not answer is written to the server terminal. The page
receives only a model's provider, identifier, name, and whether it reasons:
never its address or headers, which may contain a key. “Compact…” opens a
panel explaining what compaction does (pi summarizes the conversation to free
context, and the model sees only that summary instead of old messages) and
that it interrupts current execution, with optional summary instructions
(at most 2000 characters): it is refused during execution or while a question
is pending, with a reason, and the page waits up to ten minutes for it to
finish. A slash at the start of the instructions runs no command: that text
goes to the summary.

The agent's task list (the `todo` tool) appears in the workshop's “Tasks” panel,
with a progress indicator, rather than among the other extension states; it
stays there while a question is pending, since the question is elsewhere,
beneath the thread. An `agent` call card has one row per agent started: its
name, type, execution state, and, while working, its latest activity or error;
at most sixteen, with the others counted. An agent left in the background
says so: its report arrives later as a separate message (“Background agent
report”), and a team message under “Agent message”. The page stops no agent.

An image can be pasted or dropped onto the input area, at most four per message;
a file or link dropped elsewhere on the page is refused (the browser would
open it in place of the page, which would lose its key). A link dropped onto
the input area is refused, and the page says so (“A dropped link is not added
to the message: paste its address.”). The page reads the image in the browser,
draws it at at most 2000 pixels on its longest side, and encodes it as PNG,
or JPEG (on a white background) when the PNG exceeds its share of a message;
if needed, it shrinks it further, and refuses it if still too large. The
preview is that very drawing: the page loads no image. A message is not sent
without text or while an image is being prepared. The server checks every
image (PNG or JPEG, its first bytes, 3 MiB of base64 per message) before
passing it to pi, and neither retains nor sends back to the page any image's
data: in the conversation, an image is described by size (“Image of N KiB,
not displayed”).

Beside each live session's name (one held by a thread), the panel states
in words what it needs from you: “question pending”, “running”, “finished,
unseen” (execution finished while no page displayed this thread; opening the
thread clears the marker, even after reloading a page, because the server
keeps it), “stopped”, with its process's code or signal, or “open” for an idle
thread. Color is only a secondary sign. These states come from what the
server knows about the thread (a pending question, ongoing execution, its
process ending), never from model text; the page follows them for all threads
in all directories over a single server connection, whatever their number,
and at most eight pages can follow them at once.
In settings, the “Notifications” tab has an “Enable notifications” button,
which asks the browser whether the page may notify: only when you click,
never when the page opens, and the button then states its response. Once
permitted, the browser displays a notification when a thread the page does
not display (another thread is selected, or the tab is hidden) asks a
question, finishes execution, or has its process stop during either: its
title is “sepia · Thread N ·” followed by the directory name, or “a directory”
when the name exceeds 80 characters or contains a character that does not
display as itself; its text is a fixed sentence (“A question awaits your
answer.”, “Execution has finished.”, “The thread's process has stopped.”).
It repeats nothing written by the model, and nothing is notified for the
thread displayed in a visible tab. A hidden tab displaying a thread counts
as displaying it: execution finishing leaves no “finished, unseen” marker,
but the notification reports it. The tab title does not change.

In settings, the “Appearance” tab has three buttons choosing the theme:
“System” follows the system's light or dark setting (the default choice);
“Light” and “Dark” stick to theirs regardless of that setting. The browser
keeps this choice for a year in a `sepia-theme` cookie for 127.0.0.1, shared
across all its ports: the page then opens in this theme, on reload and on
the interface's next startup, even on another port (without `--port`, the
system chooses one at every startup). A tab returning to view adopts the
theme chosen meanwhile in another. The language choice is kept in a separate cookie with the same scope. These preferences are not secrets (the page key stays in memory): the
server does not read this cookie, and any page served on 127.0.0.1 can read
or write it; any value other than the three is read as “System”. A browser
refusing the page's cookies leaves it on “System”; a theme chosen then
applies to the open page, and the page says it is not saved. Both palettes,
ivory paper and soft gold in light mode, warm charcoal and soft amber in
dark mode, maintain text contrast of at least 4.5:1 on every background,
including hovered or pressed buttons and the displayed thread, and 3:1
for input borders (WCAG accessibility level AA). A response being written
is distinguished by a dotted border, without being faded.

### Settings

The gear at the foot of the panel (at the bottom of the icon column in a medium-sized
window), or Ctrl+, anywhere on the page, opens settings over the page. Their tabs
form a column: “Appearance” (the theme, above), “Language” (“System”, “English”,
“Français”: the page immediately speaks the chosen language, without reloading, and
the choice is saved like the theme), “Notifications” (in a browser only: in the
application window, the application notifies), “Providers & models” (providers, imports, profiles and agent permissions), “Agent settings” (limits, tools and conversation), “Keyboard shortcuts” (every shortcut
the page handles, and what it does), and “About” (sepia and pi versions, the MIT
license, and where to read notices for works sepia embeds:
`/usr/share/doc/sepia-code/copyright` once the package is installed). The ↑ ↓ arrows, Home, and End
switch tabs; Tab cycles through their buttons without leaving settings; Escape,
“Close”, or clicking outside closes them, and focus returns where it was. While
open, the page behind them receives neither clicks nor focus, and none of its
keys acts there; anything arriving meanwhile (a session asking a question, a
session opened at startup) appears there without closing settings.

### The language of questions and messages

The language setting also changes Sepia's own words in an open question, including its choices,
and the frames around agent messages. The choice still answers the same original question.
File contents, commands, names, model answers and text supplied by a provider remain as written.
The permission engine keeps its original English reasons for tools and models; their presentation
to you uses the page's language.

Reconnecting the page keeps the presentation of pending questions. Older messages without this
information remain in their original language. A very long question is split into pages without
changing its literal content. If its translated presentation exceeds the allowed size, the
original paged question remains available; its length alone never refuses the requested action.

### One interface for all directories

One interface serves all your directories: each thread works in its session's
directory, with its own pi process, started there and aware of the directory
the server started it for. One interface runs per agent directory, therefore
one per user as long as `PI_CODING_AGENT_DIR` names no other directory: while
alive, the server holds a `server` socket in `<dossier d'agent>/sepia/holds/`,
a directory private to you (0700) where another user can create nothing; one
left by a killed server is reclaimed at the next startup. A second server for
the same agent directory, whatever path names it, does not start (status 1):
“A sepia interface is already running for this agent directory (…): one per
agent directory. Add this directory from its page (‘Directory’ → type
<directory>), or quit it first.” With the binary, a second `sepia self gui`
started with the same `XDG_RUNTIME_DIR` is refused even earlier, before
touching the store (see “With the standalone binary”). The interface holds
at most sixteen threads across all directories: “End a thread before
creating another (limit: 16).”

The server's starting directory is the one proposed for a new session; it
becomes a panel group only with its first session. An unusable starting
directory (`/`, a system directory, a sepia directory) is reported, and the
page proposes another directory.

### The sessions panel

The panel on the left lists live sessions held by a thread (a sign and a
word indicate their state, see above) together with saved sessions (no sign
or word, the time or date of their last modification), from all directories.
From top to bottom:

- “Needs attention”: anything awaiting your answer, across all directories—
  questions first, then stopped threads you have not seen, then unseen
  finished executions; within each kind, the longest waiting first; each
  row names its directory. A row leaves when its cause leaves: the question
  answered, the thread displayed, the thread ended. Running activity is
  only counted there, with directory names (“2 running — sepia, iterion ·
  view”, which applies the “Running” filter); a failed tool call never
  enters it (“Next error”, in the thread bar, finds it).
- “Pinned”: pinned sessions, which then appear only there; their group
  says so (“+ 1 pinned above”). At most 64 sessions can be pinned (“Too
  many pinned sessions (at most 64).”).
- “Directories”: one group per directory—pinned directories first, then
  others, most recently active first, and “No directory” always last. A
  group shows its live sessions, then its five most recent saved sessions,
  then “Show N more”; its path appears beneath its name when the name is
  not the directory's own, or when two directories have the same name.
  Its “+” opens a new session in that directory; its “…” offers “Rename…”,
  “Pin” or “Unpin”, “Collapse” or “Expand”, and “Remove from list”. A
  name is at most 80 characters, without control characters; an empty
  name restores the directory's own. A collapsed group says what still
  matters there (“1 question”, “1 stopped”, “1 finished, unseen”, “1
  running”). An empty group says “No session in this directory.” with
  “New session here”. “Remove from list” deletes nothing: the directory's
  sessions remain on disk, and adding it again finds them; this is refused
  while a session from that directory is open in a thread (“A session from
  this directory is open: end it before removing the directory.”). “No
  directory” cannot be renamed or removed, but can be pinned and collapsed.
  A directory no longer at its path, or whose path now leads elsewhere
  through a link, says so, and a new session there is refused: remove it
  from the list and add it again.
- A session's “…” offers “Open”, “Pin” or “Unpin”, “Rename…”, and, for
  a saved session from “No directory”, “Delete…” (see “No directory” below).

A directory's name, pinning, and collapsed state, and pinned sessions,
are kept by the server: another page, or the reloaded page, sees them
unchanged.

“Chronological”, beside “By directory”, lists all sessions under the day
of their last modification—“Today”, “Yesterday”, “This week”, “Earlier”—
each with its directory's name.

“Filter” shows four badges, each with its count: “Question pending”,
“Running”, “Finished, unseen”, “Stopped”. Multiple badges combine: a
session remains if it matches any one. The filter keeps only live
sessions and does not apply to “Needs attention”; a line says what it
hides: “Filter: Running · 3 directories with no session matching this
filter · Clear”.

The “Search everywhere…” field (Ctrl+K, at most 200 characters) searches,
ignoring case, session titles across all directories—at most 500 files
per directory and 2,000 overall, most recent first—and directory names:
a directory whose name contains the search shows its first five sessions.
Results remain grouped by directory, the matching passage underlined,
and the header says what was searched: “4 sessions in 3 directories,
in titles and directory names · 2,000 searched, 340 not searched”. Enter
opens the first result for the typed text, waiting for the server's
response first if it has not arrived; if the text changes meanwhile,
Enter opens nothing. ↓ moves down into the list.

A session title is its assigned name, otherwise its first message, at
most 200 characters. The overview reads at most five sessions per
directory (and its pinned sessions), 400 file beginnings overall,
50,000 session-directory entries, and two seconds: a group it did not
read says so (“This directory was not read this time: the server read
what its time allowed. The list refreshes itself: when a thread ends,
a directory changes, or a search runs.”), and “Show N more” reads a
single directory, up to 200 sessions. The list refreshes itself (see
“Saved sessions”).

### A new session and its directory

When the page opens (the first time it receives its key, not on
reconnection), once directories and threads are known, it opens on a
new-session draft, in the directory for which the interface was started,
otherwise the last directory used, otherwise “No directory”; Ctrl+O
changes it. A choice already made takes precedence: a session opened
in the panel or through search during startup, or, in the application
window, a clicked notification. If a “Needs attention” session is
awaiting your answer to a question, the page opens it instead of a
draft so the question is visible. The startup draft does not take
focus from a search typed meanwhile, or from open settings. On the
very first startup, beside this draft the panel explains what a
session's directory is.

“New session” (Alt+N) opens a draft in the displayed session's directory,
or the one whose “+” you pressed, even when the page does not know it
yet (the “Unknown directory” group: the line beneath the title then
says “Will work in a directory the page does not know yet: the server
checks it when sending.”); with no displayed session, in the server's
starting directory while it is not yet a group, otherwise the last
directory used, otherwise “No directory”. The row “New session — draft,
not sent yet” moves to the top of its group, the bar title says
“<directory> › New session”, and the line below says “Will work in ~/…”
or “Will work in a private directory, created when sending”. Nothing
is created on the server before the first send: the server creates
the thread in the chosen directory, then sends the message and images.
While the thread is being created, the line beneath the input area
says “The session is being created: the message will be sent as soon
as it exists.”, and another send from the same draft is refused with
that same text: Enter or “Send” again creates no second thread. In a
thread too, a message is sent only once until pi accepts it (“A send
is in progress in this thread: wait until it has gone.”). A new
session opened meanwhile is another draft, which can send immediately.

Once pi accepts the message, its text leaves the input area—unless
you edited it meanwhile: the line then says “Message sent. The field
changed during sending: its text was left unchanged.”—and the sent
images leave it. A refused send (“Not sent: …”) leaves everything
in place. So does an unanswered send (“May have been sent: …”):
check the conversation; resending the same text does not write it
twice, because the server recognizes the send. After 10 s, the line
says how long the send has waited; the page stops waiting after 90 s
to create the thread and 75 s for the message (time does not run
while a thread question awaits your answer).

Anything you could not otherwise recover appears above the input
area in “Pending sends”: a thread message whose send is slow or did
not complete (“Open”); a new-session draft still sending, unable to
create its thread, or set aside (“Resume” reopens it and sets aside
the draft it replaces: nothing is erased); anything you wrote in a
thread ended elsewhere or through “End” (available to copy, its images
visible, never sent). “Copy” copies the text; “Remove”, once sending
has finished, removes it from the list (a thread message remains in
its thread). At most eight pending sends: beyond that, a send is
refused with an explanation, and nothing is ever removed on your
behalf. The list lives with the page: reloading loses it, like drafts.

The “Directory: …” button at the start of the row beneath the input
area opens directory selection (Ctrl+O, or Alt+O if the browser keeps
Ctrl+O): a “Filter, or type a path: ~/…” field, “Recent” (added
directories, last used first, the selected one checked), “Choose a
directory…”, which focuses the field (a page cannot open the system's
directory picker), and “No directory — a private directory, created
for this session”. It reminds you: “A session stays in the directory
where it starts: pi always resumes it there.” Text beginning with
neither `/` nor `~` filters known directories by name or path, and
Enter selects the first. A path beginning with `/` or `~` is checked
by the server on Enter: an absolute path, or `~` and `~/…` for your
home directory (`~nom` is refused), at most 4,096 bytes, without
control characters, naming an existing directory you can read and
traverse. The server resolves it (following links) and keeps that
real path; the page receives only it and its name, and the server
never lists directory contents. Refused with a reason:

- “Invalid path: provide an absolute path, starting with / or ~.”;
- “Path too long (at most 4,096 bytes).”;
- “This path does not exist.”, “This path is not a directory.”,
  “You cannot read this directory.”;
- “This is an internal sepia directory: it cannot be used as a session
  directory.”: the agent directory and sepia's data directory
  (`${XDG_DATA_HOME:-~/.local/share}/sepia`, holding its stores, private
  directories, and, for the binary, the agent directory), their contents,
  and any directory containing either (`~/.local`, `~/.local/share`,
  `~/.pi`…), except your home directory, which requires confirmation;
- “This directory is too broad for a session: choose a project directory.”:
  `/`, `/bin`, `/boot`, `/dev`, `/etc`, `/lib…`, `/proc`, `/run`, `/sbin`,
  `/sys`, `/usr`, `/usr/bin`, `/usr/sbin`, `/usr/lib…`, `/var`, and any
  directory containing your home directory (`/home`…).

Your home directory is used only after confirmation: the page asks
a question showing its full path, “Open a session in your entire
home directory (/home/…)?”, with “Yes, start here” and “No”. It also
asks when the home directory arrives another way: for a proposal
or legacy directory, in its banner or card, with “Yes, add” and “No”;
for the server's starting directory, on the draft's first send, in
the directory selector, which opens on the question—“Yes, start here”,
then send again. A typed path whose directory the server already knows
becomes that directory, with the name the server gives it. A typed
path becomes a panel group when its first session's thread is accepted,
only once even if two pages add it together. The added directory is
the one checked, by its real path: if a link has replaced it meanwhile,
it is not added (“This directory is no longer there, or its path now
leads elsewhere (a link): …”), whether it came from a typed path,
a proposal, or a legacy directory.

Once the thread is created, the button disappears: a session stays
in its starting directory, pi always resumes it there, and restarting
from a message stays there too. There is no way to move a session.

On the first launch (no added directory, no proposal, no session),
the panel says “No session yet.”, explains a session's directory,
what “No directory” does, what “Needs attention” gathers, and the
keys; the “Directory” button then has a colored border so you see
it before the first send.

### “No directory”

A “No directory” session works in a private directory the server creates for it on
its first send, under `${XDG_DATA_HOME:-~/.local/share}/sepia/gui-private/<identifiant>/`:
mode 0700, a randomly chosen name, never supplied by the page, whether the interface
runs from the binary or the repository. Its sessions are saved under
`<dossier d'agent>/sepia/gui-sessions/private/`. The agent works there as in any
directory, with the same tools, mode, and rules: it is the session's workspace
(in `acceptEdits`, it writes there without asking). A thread refused before
starting releases its still-empty private directory; reopening a session whose
private directory has disappeared recreates it, empty, under the same name;
restarting from a message stays in the same private directory: the previous
session and the one branching from it then work in a single directory.

“Delete…”, in the “…” of a saved “No directory” session (never one from an added
directory, which the interface does not delete), first asks the server what
deletion removes, then asks: “Delete this session and its private directory?
Files the agent wrote there (N files, size) will go with it. This cannot be
undone.”, with “Delete” and “Keep”, focus on “Keep”. The confirmation disappears
as soon as the saved-session row is no longer displayed (session opened in a
thread, filtered out, collapsed): choosing “Delete…” again recounts. When the
private directory stays because a thread or another session works there, the
confirmation says so: “Delete this session? Its private directory stays: a
thread or another session works there. This cannot be undone.” Once the
session is deleted, the panel says what was removed: “Session deleted, with
its private directory (N files, size).”, or “Session deleted. Its private
directory stays: a thread or another session works there.”; Escape outside
the input area, or another deletion request, clears this line. Counting stops
at 10,000 entries and 64 directory levels, then says “at least”. Deletion is
refused while a thread holds the session, or a thread is restarting from a
message (“This session is open in a thread: end it before deleting it.”),
and while another interface holds it. If what the confirmation described is
no longer true at deletion time (another session naming the private directory
was deleted meanwhile from another tab, or the thread working there ended),
nothing is deleted: the confirmation says so (“What this deletion removes
has changed since confirmation (its private directory stays, or goes with
it): nothing was deleted.”), recounts, and redraws. While a session is being
deleted, opening, counting, or deleting it again answers “This session is
being deleted.”

The private directory goes with the last session working there: while a
thread works inside it, or another saved session names it (one restarting
from a message works in the preceding session's directory), only the session
is deleted, and the directory and its contents stay. A session whose
beginning cannot be read counts as one naming it, as do more than 10,000
“No directory” sessions: the directory stays.

The server first removes the private directory, then the session file and
its pin; if pinning cannot be written, deletion still happens, and the
panel says so until the next successful write. A link inside the directory
is removed as a link, never followed; a mount point inside it, a directory
replaced by a link during deletion, an entry that can be neither opened
nor removed, more than 64 directory levels, more than 1,000,000 entries,
or the interface stopping halts deletion, which says what remains
(“Deletion stopped (…): …”): the session then stays listed and can be
deleted again; a directory deeper than 64 levels cannot be deleted from
the interface (it stops at the same place every time). The server keeps
responding during measurement and deletion: it reads each directory a
few entries at a time, never in full. Nothing outside the private
directory and session file is touched.

### Proposed directories, legacy directories

The shortcut's “Open in browser” action, while the interface runs,
passes it the chosen directory (see “The Debian package”), as does
a `sepia-desktop` started with directories (see “The desktop application”):
the page proposes it in a banner above the panel, “A program on your
account (the shortcut, or another) proposes the directory ~/… —”,
with “Add” and “Ignore”, and adds it only when you click. The click
is necessary: what owns the interface (the browser launcher or desktop
application) knows which user connects, not which program, so it
cannot distinguish your directory picker from another program on your
account, including an agent; a directory entering the list by itself
could come from that agent. The server checks a proposed directory
like a typed path, proposes neither one already added nor its starting
directory, keeps at most eight proposals (the oldest is dropped beyond
that), and only in memory: they do not survive its shutdown.

Earlier interface versions kept each project directory's sessions under
`<dossier d'agent>/sepia/gui-sessions/<empreinte du dossier>`, where they
remain. Until you answer, each startup looks for them once (at most
256 entries): a directory whose most recent session names a directory
that still exists, is not already added, and is usable is proposed
in a card, “Sessions from legacy directories were found”, each with
its session count and “Add”, then “Add all” and “Ignore”. Nothing is
added without your click: a session header is a file an agent could
have written. The card returns at the next startup until “Add all”
or “Ignore”; an ignored directory keeps its sessions on disk, and
adding it later by typing its path finds them.

### Panel keys

The panel handles its keys before the rest of the page, and a key
it takes goes no further:

| Key | Effect |
|---|---|
| Ctrl+, | settings |
| Alt+N | a new session (the browser keeps Ctrl+N for its windows) |
| Ctrl+K | search all directories; Enter opens the first result |
| Alt+Shift+↓, Alt+Shift+↑ | the next or previous “Needs attention” session, wrapping around |
| F2 | rename the directory or session focused in the panel |
| Shift+F10, Menu key | the “…” of the directory or session focused in the panel |
| Ctrl+O, Alt+O | select a draft's directory |
| Escape | closes directory selection; outside the input area, closes a panel menu, rename, or confirmation; in search, clears it or, if already empty, returns focus to the input area; it then interrupts nothing |
| ↑ ↓ Home End | in the panel or “Needs attention”, move between rows; → and ← expand and collapse a directory, ← on a session moves up to its directory, Enter opens |

Ctrl+, opens settings anywhere on the page, including the input area.
While open, no page key acts behind them: Ctrl+K, Ctrl+O, Alt+N,
Alt+Shift+↓, F2… do nothing; Escape closes them without interrupting
anything, and in the application window Ctrl+Q still quits.

In the input area, Escape interrupts execution as before when neither
directory selection nor a question is open.

Alt+N and Alt+O are handled when the key produces the letter n or o,
or no character: a character Alt (Option on a Mac) produces with
these keys, such as “~” or “œ”, remains text. On a layout that does
not produce these letters (Cyrillic, for example), Alt+N and Alt+O
are not handled: the “New session” button and Ctrl+O remain.

Ctrl+K and Ctrl+O are handled by the letter produced by the key,
or by the key's position when it produces no ASCII character (a
Cyrillic or Greek layout): a key producing another letter or ASCII
sign remains that letter or sign wherever it is (on a Dvorak keyboard,
the key in K's position produces “t”, and Ctrl with it is not Ctrl+K).

### What the interface keeps, and where

- `<dossier d'agent>/sepia/gui-folders.json` (0600): added directories,
  their names, pinning, collapsed state, last-activity and last-use
  times, pinned sessions (by filename), and whether the legacy-directory
  card has been answered. It is written only on the first change,
  atomically (a draft written in full, then renamed), with activity
  times at most five seconds later. A file that is not JSON, or not
  in this format, is set aside as `gui-folders.json.illisible-<heure>`
  and the list starts from scratch; a file that cannot be read
  (a link, pipe, over 3 MiB, held by another program) is left unchanged,
  and nothing is written to it while the interface runs; a file from
  a newer sepia version is read, never written. Each time, the page
  says so at the top of the panel.
- `<dossier d'agent>/sepia/holds/` (0700): sockets held by this agent
  directory's interface (`server`) and each thread (`session-…`) while
  alive. A directory open to others, a link in its place, or a file
  in place of a socket prevents startup or opening: remove it, and
  the interface recreates it.
- `<dossier d'agent>/sepia/gui-sessions/`: each directory's sessions,
  and “No directory” sessions under `private/`;
  `${XDG_DATA_HOME:-~/.local/share}/sepia/gui-private/`: private directories.
- In memory only: the starting directory until it becomes a group,
  and proposals.

No agent shell line or tool naming `gui-folders.json`, its drafts
(`gui-folders.json.*`), or what `holds/` contains can write it, in
any mode, including `bypass`: built-in rules refuse this for the
session's agent directory by path, and for any other agent directory
by name (`/**/sepia/gui-folders.json`, `/**/sepia/holds/**`). An agent
can read them. Only the page, through your clicks, changes the
directory list. These rules judge what a line names: in `bypass`,
a program writing there without naming these paths passes
(`find <dossier d'agent>/sepia -name server -delete`, `tar -C <dossier d'agent>/sepia -xf …`),
and a program the agent starts that creates its own socket in
`holds/` is not detected in any mode: it prevents the interface
or a session from starting while it holds it, like any program
running as you.

### Saved sessions

Pi saves each thread's session in a directory the server chooses
for the session's directory:
`<dossier d'agent>/sepia/gui-sessions/<empreinte du chemin réel du dossier>`,
or `gui-sessions/private` for “No directory” (the agent directory
is `~/.pi/agent`, or the one named by `PI_CODING_AGENT_DIR`, read
as pi reads it: a leading `~`, a `file://` address; the server
takes it once at startup by its real path and gives it unchanged
to every thread, whatever its directory). The server creates a
sessions directory on first use, every missing directory on the
path beneath the agent directory in mode 0700: only you can read
the transcripts. It refuses to start, or use this directory, if
any is a link, a file, or belongs to another user. It passes it
to every thread (`--session-dir`, with its session file): the
project's `sessionDir` setting and `PI_CODING_AGENT_SESSION_DIR`
variable change nothing, and the server reads no other directory.
Transcripts are complete there, including pasted images: pi saves
them as received.

In the panel, a directory's saved sessions appear most recently
modified first, each under its assigned name or, failing that,
its first message, with its last-modification time or date.
Beneath a group, the panel says how many files it did not read
(older, or beyond a read's time limit), how many it excluded
(a link, pipe, directory, non-text name, file that is not a
session, or another directory's session), and how many directory
entries it did not examine: it examines at most 10,000, in the
directory's order, recent or not. For a title, the server reads
each file's beginning (32 KiB) and, for a name assigned later,
its end: 1 MiB per file while the list has read less than 64 MiB
of file tails, 8 KiB thereafter. A name assigned between the
two is not seen: the panel says how many long sessions may have
an outdated title. The server never waits for a file held by
another program (such a file is excluded). The list refreshes
on every search, when a thread ends, when the directory list
changes, on page reconnection, and after a session is opened,
renamed, restarted from a message, pinned, or deleted, or a
proposal or legacy-directory card is answered.

A click opens the session in its own thread, in the session's
directory, or selects the thread holding it: a session opens
in only one live thread at a time, including two pages opening
it together (“This session is already open in a thread of this
interface: a session opens in only one thread at a time.”),
and another program too (“Another program holds this session
(another sepia interface for this agent directory): a session
opens in only one thread at a time.”): the thread holds the
file until its pi process ends, through a socket in
`<dossier d'agent>/sepia/holds/`, private to you; one left by a
killed server is reclaimed by the next. The page identifies
the session by an identifier the server supplied, never a path.
The server refuses a session saved for a directory other than
its group's (pi would run it in that directory), a session
whose directory is no longer at its path, a file that is not
a session, a session over 256 MiB (pi reads it in full), a
file currently held by another program (try again), and any
opening while a thread is restarting from a message. It then
checks that pi holds the requested session and that the file
is still the one it examined (the same file, whose header
gives the same session and directory: pi rereads it by name),
and otherwise stops the thread. Each thread's pi process
also knows the directory the server started it for: a session
running in another directory because its file header changed
between the server's check and pi's read, or when restarting
from it, executes nothing, and the thread says so.

The resumed thread displays the end of its history, read by
the server from the file as pi reads it: the last 200 messages
of the branch pi resumes, within the file's last 8 MiB, stating
how many older messages it does not display. The branch's
last compaction is marked where pi places it, with its summary:
above that point, the model no longer sees the messages, only
that summary. A summary from a conversation branch left behind
is also shown, because the model reads it. A message too deeply
nested to transmit is reported in its place.

A resumed session is the model's conversation as pi reconstructs
it from the file, and that is what the auto-mode judge reads,
like the rest of the conversation: the last compaction's summary
and retained messages, messages following it, summaries of branches
left behind, and messages an extension adds without displaying
them (the page, like pi's terminal, does not show them); a message
whose content an extension replaced is read as replaced by the
model, while the page reads it as originally written. A “user” turn
written in this file carries the same weight as a typed turn:
open only sessions whose origin you know.

Beneath the input area, the status line gives the thread's
session name. In the “Session” menu, “Rename…” assigns one (pi writes it into the
file). “Restart from a message…” lists messages you sent in
this session, most recent first: pi restarts from the one
you choose in the same thread, with a new session taking
the conversation up to that message, whose text returns
to the input area; the previous session remains saved, and
the page redraws the thread, followed by what the new session
said on startup. This is refused during execution or compaction
(including the compaction pi performs before execution), while
a question is pending, and while agents the thread started
in the background may still be working (pi would stop them):
ask it to stop them (`stop_agent`), or list agents (`list_agents`),
which says which have finished, then try again. A failed
`stop_agent` (refused, cut short, interrupted, or naming an
already stopped agent) stops nothing in the server's view:
an agent the package stops itself (idle for twenty minutes)
counts until `list_agents` says it is stopped. Whatever pi
answers, the server then asks which file it holds: a restart
pi performed without saying so is followed, and one whose
new session would run in another directory stops the thread.
The page does not revert files the model changed, archives
no session, and deletes only “No directory” sessions (see above).

### With the standalone binary

```bash
sepia self gui              # ou : sepia self gui --port 8080
```

run from any directory (the one a new session will propose),
starts the same interface from the binary's store, one per
agent directory. The binary verifies the store, holds it
(`self gc` does not remove it while the server runs), then
executes the store's Node on the interface server. Each
thread goes through the binary again, by its absolute path:
it verifies and holds the store in turn, and receives the
environment the binary gives pi (the bash and Node variables
it excludes reach no thread), minus `SEPIA_*` variables: a
thread always starts offline, including with `SEPIA_ONLINE`.
Threads share the binary's agent directory, replaced by
`PI_CODING_AGENT_DIR` as for a terminal session. `--pi=system`
and `--pi=system-untested` are refused with status 2, as are
a port outside 0 to 65535 or any other option; without
`--port`, the system chooses a free port. A repository or
data root reached through a symbolic link is acceptable.

- An interface already running for this agent directory:
  a second `sepia self gui` started with the same
  `XDG_RUNTIME_DIR` exits with status 1 before touching the
  store and says “sepia: an interface is already running
  for agent directory <agent directory> (pid N), in the
  browser, a terminal, or the desktop application—one per
  agent directory. Add this directory from its page:
  ‘Directory’, then type <directory>. Or quit it: Ctrl+C
  in its terminal, ‘Quit sepia’, or close the desktop
  application window.” The lock is under
  `$XDG_RUNTIME_DIR/sepia/gui-<empreinte du dossier d'agent>/`
  (without `XDG_RUNTIME_DIR`, under `<data root>/run/`);
  it is acquired before the store and held by the server
  while alive, and `sepia self quit` also stops an interface
  started this way in a terminal. Started with another
  `XDG_RUNTIME_DIR` (or none), the second acquires its own
  lock, verifies and holds the store, then its server
  stops with status 1 on the server guard (“A sepia
  interface is already running for this agent directory…”,
  see “One interface for all directories”).
- A store changed before startup: `sepia self gui` exits
  with status 65 and says the local interface cannot
  start. A new thread finding a changed store (a modified,
  removed, or added file) does not start: the page says
  pi stopped before loading permissions, and the server
  terminal gives the binary's reason. `sepia self gc`
  removes this store once the interface stops, and the
  next startup extracts it again.
- In an open thread, a changed store is noticed at the
  first subagent: the `agent` tool answers that the agent
  is not started because the store is no longer what
  this process verified, and the thread continues. The
  page forwards neither a reload nor a new session;
  a thread pi nevertheless terminates with status 127
  loses its questions and does not restart; the page
  says so, and the server terminal explains why.
- Moving or replacing the binary while the interface
  runs: open threads continue; a new thread is refused,
  and the page says to restart the interface with
  `sepia self gui`.
- Ctrl+C (SIGINT) or SIGTERM stops threads then the
  server, which exits with status 130 or 143; a starting
  thread or ongoing command receives “The server is stopping.”
- A thread whose pi ended while a process it left
  behind still holds its output ends when that output
  stays silent for one second; a question written after
  a thread stops is shown to nobody.
- Changing the repository changes nothing in an already
  extracted store: rebuild the binary.

The interface is a consent channel: an authenticated page
answers permission questions, and nothing proves a person
read them; a compromised page could answer them. A program
running as your user can take the code or key, or replace
files: the lock prevents `self gc` from removing the store
while the interface runs, not from modifying it. Outside
the binary (`node gui/server.ts`), a thread receives the
server's environment, with SEPIA_LANGUAGE set to the page's language when creating or reopening the thread. This process keeps that language until a new child starts; changing the page language updates the page's own texts immediately.

## The desktop application

`sepia-desktop` opens the same page as the web interface, in its own window instead of a browser
tab. It is the same interface: one per agent directory, serving all your folders (see “One
interface for every folder”). The application supervises it, as the browser launcher
(`sepia self launch`) supervises an interface opened in the browser: it starts the server with the
`sepia` binary installed beside it, keeps its key and gives a key to the page. No single-use
address passes through the window: at each load, the page asks the application for its code, and
nothing enters a browser's history. WebKitGTK 4.1 must be installed on the machine; the Debian
package depends on it (see “The Debian package”).

### The window's language

In Settings, “System”, “English” and “Français” choose the language of the page and Sepia's own
texts. Changes apply without reopening the window: the four local views, subsequent questions,
the “Choose a folder” title and the “Open” action of subsequent notifications follow this choice.
The choice is saved in `<data root>/desktop/state.json`, independently of the browser's choice.
“System” uses the system language read at startup; reopen the application to pick up a system
language change made while it is running.

Native Yes, No and OK buttons and the folder chooser's controls remain GTK's, in the system
language. A French Sepia window on an English desktop may therefore ask a French question with
**Yes** and **No** buttons. Sepia decides from Wails' fixed response IDs, never from a translated
button label. This limitation of Wails v2.14.0's Linux backend was checked in its source; changing
Sepia's texts does not change GTK's locale.

Subsequent server starts and restarts receive the resolved language in `SEPIA_LANGUAGE`; processes
already running keep their environment. For help and launcher messages, `SEPIA_LANGUAGE=en`, `fr`
or `system` can set the choice before startup. An unknown environment value falls back to English;
the interface's settings reject an unknown choice. Operating-system errors and the server's log
lines keep their source's language.

### Starting it

Use the “sepia” shortcut installed by the package, or run this in a terminal:

```bash
sepia-desktop                    # the window
sepia-desktop ~/project ../other # the window, with these folders proposed
```

Each named folder is proposed in the page, in the banner “A program of your account (the shortcut,
or another one) proposes the folder … —”, with “Add” and “Ignore”. At most eight folders may
be supplied; a relative path is read from the directory in which you run the command. A folder
is added only when you click, just like a folder passed by the browser launcher (see “Proposed
folders, previous folders”): the server checks it like a typed path, and the home directory always
requires confirmation. A word beginning with `-` is not a folder and is not read as one. With more
than eight folders, the application refuses to open (“sepia-desktop: No more than 8 folders may
be supplied at once”, status 1). A path that is not a directory, or whose name is not UTF-8 or
contains a control character, is not forwarded; the application reports it on standard error:
“sepia-desktop: <path> is not a folder and has not been proposed”. `sepia-desktop --help` (or `-h`)
prints usage and opens nothing; `--version` is not an option: the window opens.

The window shows “Sepia is starting…” while the server starts, then the page shows “Connecting to
the local interface…” while exchanging its code for its key. On the first run, the window is
1280 × 800 px; afterwards it restores the size and position where you left it, maximized if it was
maximized. The server does not start in a project folder: a new session proposes the last-used
folder, or “No folder” if there is none. It runs in your home directory; that directory matters
only when reading a relative `PI_CODING_AGENT_DIR`.

### When an interface is already running

**Another sepia-desktop window.** A second `sepia-desktop`, or a second click on the shortcut,
does not open a second window: it brings the first one forward, showing and restoring it if
minimized, passes it the folders to propose, and exits with status 0. A path that is not a folder
is not passed on, and the second process reports this on standard error (“sepia-desktop: <path>
is not a folder and has not been proposed”). If the first window cannot forward a folder to its
server, this is also reported (“sepia-desktop: <path> was not forwarded to the existing Sepia
instance: …”). None of these cases asks the question below or stops the first window.

**An interface in the browser or a terminal**, started by `sepia self launch`, the shortcut's
“Open in browser” action, or `sepia self gui`: the window opens on “Sepia is starting…” and checks
again. A desktop application that started at the same time may now answer: it receives the
folders, and this window closes without asking. Otherwise it asks: “Sepia is already open in your
browser (or a terminal). Close it and open Sepia here? Its running sessions will stop; their
transcripts are kept.” The buttons are GTK's, in the system language (“Yes” and “No” in English).

- **No:** the launcher supervising the browser's interface reopens its latest single-use address
  in the browser, with the folders to propose, and the application closes. An interface started
  in a terminal has no supervising launcher: nothing is brought forward, and a folder must be
  added from its page.
- **Yes:** the application first checks again. If the interface has stopped meanwhile, it takes
  its place without stopping anything; if another desktop application has opened meanwhile, it
  passes its folders to that application and closes. Otherwise it runs `sepia self quit`, like
  the “Quit Sepia” action, waits up to 12 seconds for the interface to end, then starts its own.
  The old interface's threads stop; their sessions remain saved and can be reopened from the
  panel. A browser tab stays open on a stopped server: close it. Output from `self quit` goes to
  the application's standard error, with codes removed.
- If the interface has not ended within 12 seconds: “The open interface did not stop within
  12 s. Sepia cannot open here.” The application closes with status 1. See “Known limitations”:
  a blocked server no longer responds to the signal sent by `self quit`.

**While the window is running:**

- `sepia self gui` in a terminal is refused with status 1 before touching the store, with the
  message described under “With the standalone binary” (“… in the browser, a terminal or the
  desktop application — one per agent directory. … or close the desktop application's window.”).
- `sepia self launch`, the shortcut's “Open in browser” action, does not start a second interface.
  It asks for a folder as usual; the application proposes it to the page, then opens the same
  server's latest single-use address in the browser. Cancelling the folder picker only opens
  the page. The browser page and window then share the same threads. If the server is starting
  or has stopped, the application waits 10 seconds for its address, then the launcher reports
  that a Sepia interface is already running but its address was not reopened because its launcher
  has no address to reopen yet. The window's page has no button for opening it in the browser:
  use the shortcut's action.
- `sepia self quit`, or “Quit Sepia”, closes the application without asking: the server receives
  SIGTERM, closes its threads, and the window closes with it. If no server is running at that
  moment—it is starting, or has stopped and the window is asking whether to restart it—
  `self quit` asks the application to quit, including any open question. It reports that
  `<directory>` has ended and its supervisor has exited. The directory is the agent directory,
  or the lock's path while no server has written it yet.

### Closing the window

The window's close button and Ctrl+Q close the application and its interface. If a session is
working or waiting for your answer, the application first asks: “N session(s) are working or
waiting for your answer. Quitting will stop them. Quit?” A thread counts as working while it is
opening, running a turn or compacting; while agents started in the background may still work;
while a question is waiting; or after a message has been sent but before pi has replied. If the
application cannot read this status within 2 seconds, it asks anyway: “Session status could not
be read. Quitting will stop any running sessions. Quit?” No keeps the window open. With no
session working, or while the interface is starting or has stopped, the window closes without
a question. A second close request while the question is open does nothing.

Closing stops the server: it receives SIGTERM, closes its threads and exits. If it has not ended
within 10 seconds, its process group is killed. Sessions remain saved, and a browser page opened
on the same server loses its connection. The application saves the window's size and position
for next time. SIGTERM or SIGINT sent to the application itself closes it in the same way,
without a question, with status 143 or 130.

### When the interface stops

If the server stops by itself, the window shows “The interface stopped. The window will ask
whether to restart it.” and asks:

> The interface stopped (status N).
>
> Last lines of its log, with access codes removed:
> …
>
> Restart it?

The reason in parentheses is “status N”, “stopped by a signal”, “before reporting its address,
status N”, or the reason startup failed—for example, “The interface gave no address within 2m0s
and was stopped”. The log lines are its last five, taken from its last 64 KiB, with each address's
code removed and invisible characters spelled out. Each line is then cut to 120 displayed
characters, with “…” at the end of a cut line: a line of invisible characters takes no more room
than a line of letters. As in every application question, a sequence longer than 80 characters
without spaces, such as a long path, wraps every 80 characters so the question and its buttons
fit on screen. Yes restarts the interface (“Sepia is starting…”, then the page); No closes the
application. A folder proposed during this time waits for the next server to read it.

A server that exits with status 143 or 130 (`sepia self quit`, the end of the desktop session,
SIGTERM or SIGINT sent to the server) closes the application without asking. A server that receives
SIGTERM before giving its first address is an exception: the window then asks whether to restart it.

Two other views replace the page when it cannot be served: “The interface page could not be read.
Close Sepia and reopen it.” when the server does not provide the whole page or its expected shape;
and “This address does not belong to Sepia.” for a request from another origin. These views have
no scripts and follow the chosen theme and language.

### What differs from the browser

- **The key.** The page reads no code from its address: it asks the application. If the application
  gives none, the page says “The window did not receive its key: close sepia and open it again.”
  A window page missing the application's bindings says “The window does not have its bindings:
  reinstall sepia.” and does nothing else.
- **Keyboard shortcuts.** Ctrl+N also opens a new session; Alt+N remains available, and the page
  shows Ctrl+N beside “New session”. Ctrl+Q closes the application, with the question described
  under “Closing the window”. Both work without Shift or Alt, using the letter the key produces,
  and using its physical position only when it produces no ASCII character, like Ctrl+K and Ctrl+O.
  On AZERTY, Ctrl with the key labelled A stays in the input and closes nothing; Ctrl with the key
  labelled Q closes the window. On a Russian keyboard, Ctrl with the key in Q's position closes it.
  On Greek or Hebrew keyboards, the key in Q's position produces an ASCII sign (“;” or “/”), and
  no key produces q: Ctrl+Q closes nothing there. Use the window's button instead. Ctrl+N, Ctrl+K
  and Ctrl+O remain available, as their keys produce Greek or Hebrew letters.
- **Notifications** come from the application, not the browser: Settings has no “Notifications”
  tab and asks for no permission. Titles and messages are the same as in the browser (“sepia ·
  Thread N · <folder>”, “A question waits for your answer.”…), under Sepia's name and icon.
  A thread is notified when it is not the displayed thread or when the window lacks focus:
  a window behind others does not count as viewed. A thread's notification replaces its previous
  notification. Clicking it—its “Open” action—brings the window forward, even if minimized, and
  selects the thread while the interface still knows it. With no session bus, there are no
  notifications: the page reports “This session has no notification server”.
- **Links** in a response open in the browser through xdg-open, on a normal or middle click,
  never in the window. They follow the same rules as in the browser: a complete HTTP or HTTPS
  address with no user name. A link's context menu does not offer to open it in the window.
- **“Choose a folder…”** in a draft's folder selection opens the system folder dialog, titled
  “Choose a folder”, one at a time; the hint identifies it as the system's window. The selected
  path is written into the field as is, and the server checks it like a typed path: the home
  directory requires confirmation, and an unusable directory is reported. Cancelling changes
  nothing. A path that cannot be displayed as is is refused: “The selected folder cannot be
  written as is. Enter its path instead.”
- **The theme** is saved by the application in `<data root>/desktop/state.json`, not in the
  browser's cookie: the window and browser each have their own. The window opens in the saved
  theme, including the starting and stopped views. If the application cannot save it, the page
  reports that the theme applies to this window but cannot be saved for next time, followed by
  the reason. “System” follows the light or dark preference given by the system at application
  startup; reopen the application to pick up a change made while it is running.
- **Dropping items.** Dropping a file or link on the window never navigates away from its page.
  Neither the page nor the “Sepia is starting…”, “The interface stopped…” and “The interface page
  could not be read…” views follow its address; no request is made for it. The page itself refuses
  drops outside its input area. The window goes nowhere except its own page, and an address it
  refuses this way is written to standard error (“sepia-desktop: the window will not leave its
  page for http://example.org”, with only the scheme and host). An image dragged from the file
  manager onto the input is added to the message, as in the browser. The window observes the
  drop itself and reads the file: at most 50 MiB, an image recognized by its first bytes, four
  per message. The page receives only a hidden address. A link dropped there is refused, as in
  the browser.
- **Pasting an image.** Ctrl+V in the input, with an image on the clipboard—a screenshot, for
  example—adds it to the message. The window reads the clipboard on your Ctrl+V; the page receives
  nothing itself. This happens once per press, even if you hold the key down. Pasting through the
  right-click menu adds no image, and two quick Ctrl+V presses for a large image add only one.
  What a drop or paste brings is kept for 10 seconds, for the page alone and for one use.
- **Unchanged:** copying and pasting text. The window cannot be made smaller than 720 × 480 px,
  the width below which the page switches to one column.

### What the application keeps, and where

- `<data root>/desktop/state.json`, mode 0600 in a 0700 directory: the theme, language and window
  position, written on each theme or language choice and when the application closes. The data
  root may be a symbolic link—for example, after moving it to another disk—followed as for the
  store: its target must be a directory belonging to you alone. The file is read only if it is
  a regular file belonging to you alone, at most 64 KiB, version 1. A field with an unexpected
  shape is ignored and reported once on standard error (“sepia-desktop: the saved theme is
  invalid and has been ignored”). The file is written atomically: a temporary file is fully
  written, then renamed.
- The interface's lock, log and reopening socket, under
  `$XDG_RUNTIME_DIR/sepia/gui-<agent-directory-fingerprint>/`, or `<data root>/run/` when
  `XDG_RUNTIME_DIR` is absent, as for the browser launcher. The application holds the lock for
  its lifetime, even between two servers, and empties the log on each server start. The log
  removes the code from every address.
- Only in memory: the server's key and its latest single-use address.

### What an agent cannot do

Running `sepia-desktop` from a session counts as starting pi (see “Auto mode”, “Starting another
agent”): confirmation is always required, and a family rule is not enough. The binary's own
commands (`sepia self gui`, `self launch`, `self quit`) are refused to an agent in every mode.
An agent also cannot write to the interface's directory or `<data root>/desktop/`: built-in
rules refuse it, including in `bypass` mode (see “The Debian package”).

### Known limitations

- **A script in the page could reach the application.** The page is the window's main frame,
  and Wails' runtime answers every script running there. The barrier is the page's: its content
  security policy, its closed page—no HTML from a response becomes HTML in it—and Markdown parsed
  as a tree. A script that crossed that barrier could:
  - write to the application's log at any level after changing its selected level, except
    “trace”, which the application never writes; Wails would log each function's result there,
    including a key code. A “fatal” message closes the application immediately, as if killed:
    no closing question, no saved window state, and the server stops with it;
  - emit and listen to Wails events, including the event for a clicked notification;
  - send Wails the messages it handles before anything else: “loaded”, which makes the
    application check again that its page is in the right place and changes nothing; the start
    of a window move or resize without a pressed button; and the inspector, which is absent
    from the application, so nothing opens;
  - call the application's eight functions: a key code, the folder dialog, a notification,
    opening an HTTP(S) address, the theme, opening in the browser, images from a drop or paste,
    and the language. The application checks every argument again. This could take an image
    from a real drop or real Ctrl+V before the input does, once and within 10 seconds. It cannot
    fabricate one: a drag started by the page is ignored by the window, and a fabricated key
    event is not a keyboard key;
  - read and write the clipboard, read the window's position, size and state, the screens,
    and Wails' environment;
  - send notifications of any text through Wails and make it write in your configuration
    directory (`$XDG_CONFIG_HOME`, otherwise `~/.config`): a `sepia-desktop` directory created
    with mode 0755, and `notification-categories.json`, mode 0644, inside it or directly in
    the configuration directory until Wails' notifications have been prepared;
  - move, resize, hide, show, maximize, enter fullscreen or reload the window, and change its title;
  - ask the system to open an address of any scheme Wails allows through to xdg-open—not
    `javascript:`, `data:`, `file:` or `ftp:`;
  - announce a file drop with arbitrary paths; the application does not listen to that event;
  - quit the application, with the closing question.

  Such a script could already stop every session through the interface itself without any of
  these capabilities. The closing question protects your action, not the page from a hostile script.
- **Rules follow the session's environment.** Directories protected by built-in rules are read
  from the session's environment (`XDG_RUNTIME_DIR`, `XDG_DATA_HOME`, `HOME`). An application
  started with another environment keeps its files elsewhere, at locations these rules do not
  name. No rule names the configuration directories Wails writes, described above.
- **A blocked server.** A server whose event loop no longer responds ignores SIGTERM. Closing
  the window still kills it after 10 seconds, but a killed application (`kill -9`) only sends
  it SIGTERM. It survives with its threads, and `sepia self quit` does not stop it either: this
  produces the 12-second message at the next startup. Kill it yourself then; its PID is the
  lock's first line. Nothing supervises it.
- **Taking over is not atomic.** `sepia self quit` ends every interface belonging to your user,
  including those of other agent directories. Two simultaneous Yes answers in two applications
  each launch `self quit`: the application that takes the lock keeps it, and the other passes
  its folders to it and closes. But a `self quit` launched after the first server starts also
  stops that server.
- **Status 143.** `self quit`, session logout and any other SIGTERM received by the server look
  alike: the window closes without asking, and only the log says who requested it. SIGTERM or
  SIGINT received by the application itself, including logout, makes Wails write
  “Ctrl+C detected. Shutting down...” on standard error, which the session log keeps.
- **The reopening socket answers any program running as your user.** It can propose a folder,
  which only your click adds, or make the application quit, which it could also do with a signal.
- **An open question cannot be withdrawn.** If the application exits while one of its questions
  is open—through `self quit` or logout—it closes without waiting for your answer, including
  the question.
- **“Open in browser”** passes the full address to xdg-open, as the launcher does. It appears
  on its command line; see “The Debian package”, limitations.
- **The application's environment.** It reads `LD_*`, `GTK_*` and `WEBKIT_*` from its launcher.
  It disables WebKit's DMA-BUF renderer (`WEBKIT_DISABLE_DMABUF_RENDERER=1`) to avoid black
  windows on some graphics cards, and selects GTK's dark theme (`GTK_THEME=Adwaita:dark`) when
  the system prefers dark, each unless you already set it. These two variables are not passed
  to the server. Rendering has only been observed on a virtual screen, without a graphics card.
- **The shortcut and window.** The desktop associates the window with the shortcut by its class,
  `sepia-desktop`. This has been observed on a virtual screen, not on a real GNOME desktop.

## Maintenance

```bash
task update:models
```

refreshes the model catalogs for providers you are signed in to, using the repository's pi.
With no connected provider, pi contacts nobody and still replies “Model catalogs refreshed”:
sign in first (`/login`).

```bash
task pin -- 1.6.0
```

changes the pi version pinned by the repository (`-- latest` selects the latest release):
`package.json`, its lockfile and `node_modules` follow. The repository's pi no longer updates
itself. After a version change, `task check` tells you whether sepia still holds. Neither
command reapplies the configuration; that is `task apply`. A pi installed on your machine
updates through `pi update` run outside a devbox shell: inside one, `pi` is the repository's pi.

```bash
task check
```

runs the repository's complete check: types, unit tests and real pi sessions driven by a
scripted model.

```bash
task test:real
```

runs seven sessions against a real model: a requested write, `plan` mode, `auto` mode with
its classifier, a subagent, `web_fetch`, model switching and navigation by the `browser`
agent. It requires a provider's credentials in the environment (`OPENCODE_API_KEY` for
`opencode-go`); set `REAL_MODEL=provider/model` to choose another model. It consumes some
quota and is not part of `task check`.

Live runs distinguish `held`, `failed` and `blocked` (authentication or quota). A blocked
scenario is never a pass: the run exits 0 only when all scenarios hold, 1 for a failure,
3 when only provider blocks prevent success, and 2 for an unknown scenario. `REAL_RECEIPT`
selects a JSON receipt file; it contains reason codes, not raw provider errors.
`node test/real/sessions.ts --plan` lists the scenarios and credential variable names
without starting a model or reading their values. Synthetic provider-fault tests cover
three API families and remain separate from live model qualification; see
[model qualification](docs/model-qualification.md).

`task apply` reads files in `~/.pi/agent` as pi reads them. A `models.json` containing comments
is not rewritten: missing entries are listed for you to add manually.

Once your file contains a list that expands what an agent may do (`allow`, `defaultTools`,
`mcpServers`), that list is yours. Entries present in the defaults but absent from your list
are reported (`= kept allow: the defaults also hold: …`) and not added. `task apply -- --force`
adds them without changing your own entries. Restrictive lists (`ask`, `deny`) are always
completed. A file that `task apply` cannot read, parse or write is reported with a
`✖ not applied` line explaining why without quoting its contents. Other files are applied,
and the command exits with status 1.

Tests create their temporary directories in a directory made for each run under
`/tmp/sepia-scratch/`, removed at the end (`scripts/scratch.mjs`). `task test`,
`task test:e2e`, `task guarantee` and `task mutate` therefore do not fill `/tmp`.

pi loads the repository from its location: an extension change takes effect at the next
`/reload`.

## Recovering a damaged transcript (Linux)

Builds carrying the session durability patch use atomic publication for new or rewritten transcripts and synchronize appended records. A failed write or sync stops that writer from appending again until the session is reopened. Reopening rejects malformed JSON, unsupported formats and invalid current-format parent links. A file appearing in history is only a listing, not a successful recovery. The explicit `--pi=system` escape uses an external runtime and does not carry this storage guarantee.

If a transcript cannot reopen, preserve it and export its intact prefix into a **new** file in a private directory:

```sh
store="$(sepia self path)"
"$store/node" "$store/pkg/bin/session-recover.mjs" /path/damaged.jsonl /path/recovered.jsonl
```

The destination must not exist. Recovery leaves the source unchanged, assigns a new session ID and reports the first omitted line. Review the result before resuming: records after the damaged line are not recovered, and model/tool activity may have occurred after the last saved record. An interrupted no-clobber publication can leave a temporary hard link; recovery can export that owned file without removing either original link. This operation restores conversation data, not workspace files or external actions. It requires a build that includes `session-recover.mjs`; it does not change an already installed older build.

These writes assume one logical writer on a local Linux filesystem that honors flushes. They do not make a GUI event or RPC answer a durable execution acknowledgement, guarantee storage hardware, or provide a system sandbox. Durable command recovery and universal session ownership are separate work.

## System sandbox status

The opt-in strict Linux amd64 build can run the public print CLI and GUI with an
authenticated controller and OS isolation. Ordinary builds refuse
`SEPIA_SANDBOX=required`; they never fall back silently. See
[deployment and limits](docs/public-sandbox.md).

In the strict GUI, configure providers and login through Settings, then choose the
profile and draft settings. For strict CLI sessions, use
`SEPIA_SANDBOX=required sepia-strict --mode json -p --profile "Review" -- "Review this text"`.
Omitting `--profile` selects the default. Use `--session` alone to resume.
Parallel strict sessions require separate projects. Each project's private workspace
admits one active session. The GUI can change profiles between idle turns. Reopening
keeps the last committed choice. Active provider work or a pending access question refuses the change.

Credentials stay outside the worker. Subagents, nested delegation, background
messages and codemode batches use host-issued access leases. New profile/account
access is approved in the GUI; print CLI requires existing authority or a previous
project approval. Revoking a grant cancels affected provider calls. Re-enabling it
permits new leases, and never revives an old one.

A script continues a strict session with `--mode json -p --session <file>.jsonl -- '<prompt>'`:
the file a run's `sepia_result` record named, or a session the strict GUI created for the same
project, by the name of its file. That name is read in the session itself: its memory picker's
**Project memory** says `This session is strict/<file>.jsonl`. The run keeps that session's model
and profile, adds one turn to what the file held and names the same file in its own record. The
project's session must be idle: a GUI or another run holding it refuses the request with
`SEPIA_CONTROLLER_BUSY`. A name that is no transcript of the project is refused with
`SEPIA_CONTROLLER_ABSENT`, and nothing is started: a session is never made by resuming one. See
[the headless result](docs/headless.md).

The strict session admits four concurrent delegated leases. Its agents share its
OS sandbox and resource budget; they do not have separate OS isolation from one
another. Supported OAuth refresh has synthetic coverage; personal subscriptions
and all provider protocols are not yet qualified. See
[session authority and limits](docs/strict-session-models.md).

Before a strict launch, run `SEPIA_SANDBOX=required sepia-strict self strict check`.
It returns a bounded JSON report plus localized explanations, without starting a
worker, reading credentials or provisioning a scope. Exit 0 means these preliminary
checks passed; 78 means refusal. Automatic cgroup provisioning is explicitly not
probed, and the full configuration schema is checked during startup.

Strict `--mode json -p` sessions append a versioned `sepia_result` after pi's events.
Read the process exit status: 0 completed, 1 model error, 2 approval unavailable,
3 incomplete output, 130/143 interrupted. Refusals before host startup have no result
record. This summarizes the stream; it is not a security verdict. See the
[headless contract](docs/headless.md) and [diagnostic codes](docs/public-sandbox.md).

## Confined code navigation

In a strict Linux amd64 session, `lsp` provides definitions, references, hover,
document/workspace symbols and diagnostics for TypeScript/JavaScript, Python and
Go. Codemode and explorer agents can call it too. Paths are project-relative;
line and character offsets start at zero and use UTF-16. Read refusals still
apply in bypass mode. Paths deeper than 24 folders, longer than 512 bytes, or whose
names hold a control character, a backslash or a non-ASCII space are not projected
or indexed; use read/grep/find for those files.

Use `action: "files"` with optional directory `path` and literal `query` to discover
source paths in pages; continue with `cursor` alone until `complete`. Navigation
loads the selected file and local literal imports, plus optional `include` paths.
Its projection is capped at 256 files and 1 MiB regardless of unrelated repository
size. References and workspace symbols cover that projection only. Executable project
configuration, plugins and external dependencies are excluded; diagnostics describe
that partial source project, not necessarily your normal build. See
[scope, cursor limits and remaining work](docs/confined-lsp.md).

TypeScript/JavaScript also follows authorized `paths`/`baseUrl` aliases from the
nearest tsconfig/jsconfig, with relative `extends` up to four levels. Configuration
changes invalidate the projection and persisted catalog. Package-based extends and
executable configuration stay excluded. At most 64 patterns, eight targets each and
4,096 candidates are examined. A matching pattern with missing targets does not fall
back to baseUrl. See the documented JSONC and resolution limits.

Build the session semantic catalog with `action: "index"`; repeat with its `cursor`
until complete. Refresh after source changes; unchanged projections reuse cached
symbols. `indexed_symbols` searches the catalog; `indexed_references` confirms
reverse callers using real servers. Later pages require `offset` and `generation`.
Coverage follows local literal imports and supported TypeScript aliases, not arbitrary package/build configuration.
The index is session memory, with a 100,000-file/64 MiB serialized metadata ceiling.
A root whose projection passes its bounds (`projection-too-large`, `work-budget`), meets
a file or folder it cannot read or list (`unreadable`), or a source that is not UTF-8
(`invalid-content`), is left out and the rest is
published: the completed `index` answer has `partial`, `omitted` and the first 64
`omissions` by path with their reason, and a query on an omitted file answers
`notIndexed` with the reason. An omission is tried again once what it read changes.
A native language session that fails by itself (its server died, never started, or
did not finish within 30 s) leaves every root of its batch out as `native-failure`:
such an omission is never saved, and every `index` tries it again. A catalog in which
no root is indexed and a native session failed so is refused. A symbol name longer than
512 characters leaves its root out as `projection-too-large`. Two limits still refuse
the whole catalog: more than 100,000 files and folders (or 8 MiB of names) to
discover, and more than 64 MiB of catalog metadata. In a strict session a lease never
refuses the catalog: the host steps aside and the worker builds its own catalog from
its copy of the workspace. See `docs/confined-lsp.md`, "Declared omissions".

`index` reconstructs the live authorized catalog after restart using persistent
native semantic artifacts. `reused` counts roots reused from session memory;
disk-cache hit history is not exposed to workers. Source bytes, project identity and the
immutable runtime identify each artifact. Host-authenticated sessions/profiles and
delegate leases have separate cache namespaces; resuming the same session and
profile reuses its artifacts. Cache storage failures fall back to native LSP
without repeating a completed query. The host keeps at most 8,192 artifacts
and 64 MiB globally (plus one 512 KiB staging file); oldest artifacts are evicted.
Corrupt bounded entries are recomputed. Source files are still authorized and
read again after restart; saved metadata never grants access.

Index discovery completes before native analysis: `phase` shows `discovering`,
`indexing`, then `ready`; `discovered` counts names and `files` processed roots.
Canonical batches let a fresh catalog reuse persistent native answers when discovery
order changes. Files are still discovered and authorized again after resume.

`indexed_incoming_calls` and `indexed_outgoing_calls` take
`path`/`line`/`character`; incoming pages discover reverse callers from the full
catalog without manual `include`. Follow `next` with `offset` and `generation`.
`call_graph` walks the catalog's callable declaration candidates, resolving at
most one symbol per page. Its `items` contain outgoing adjacency and call-site
ranges; an empty page may still have `next`. Deduplicate repeated edges across
pages. All pages require a complete, unchanged index and current read permission.
Coverage follows local literal dependencies and supported TypeScript aliases;
external packages are excluded and oversized individual projections still refuse.

`incoming_calls` and `outgoing_calls` take a path and zero-based UTF-16 position.
They return the selected functions, callers/callees and exact call-site ranges.
Use `include` for caller files outside the target's local dependency projection;
these operations do not search the entire catalog. Missing server capability is
an explicit refusal; a supported query with no calls returns an empty list.
Server continuation data stays inside one confined invocation and is discarded.

`rename` (path, position, `newName`), `formatting` and `code_actions` prepare
proposals without writing. Finish any rename cursor, then pass the returned
`proposal` to `lsp_apply` within two minutes. Each file uses ordinary edit
permissions and GUI consent, including in codemode. Applications can be partial;
inspect completed/uncertain/remaining paths and refresh the index. This is not an
atomic multi-file transaction. Mixed line endings are refused; uniform LF/CRLF
and existing BOMs are preserved. No server command or resource operation runs.

Before applying, call `lsp` with `action: "preview"` and the proposal handle.
It reports each file as fresh, stale, missing or unauthorized, with a bounded unified
diff for fresh files (64 KiB total). Preview never writes, consumes or extends the
handle. Apply reports stale, denied, edit-error or interrupted files explicitly;
inspect partial results before another action. No automatic rollback is performed.

Changing a strict profile retires implicit delegates tied to the previous choice.
Independently granted delegates survive only while their parent chain stays valid.
A pending prompt prevents a profile change; a failed profile initialization blocks
new input. Provider-wide consent explicitly covers that account's models.

### Shared tasks in Ultracode

Use `team_tasks` to create a shared board before delegating work. Each task can depend
on up to eight earlier tasks. Give delegates their task IDs: each claims its task
before work and completes it with its claim reference and a short verified result.
Only one actor owns a claim. Dependencies must be completed before claiming; file
permissions and coordination of shared edits still apply. Codemode supports the same
tool. The board holds at most 128 tasks and lists up to four at a time; subsequent
pages need `offset`, the returned `revision` and `runId`.

Inspect `/ultracode tasks` in CLI or GUI. If work was interrupted, first stop the
workflow and check its actual effects. `/ultracode tasks retry t1` makes that task
available again; `/ultracode tasks accept t1` records your acceptance as completed.
Both require confirmation and start no work. `/ultracode resume` is a separate
explicit action. Restarting Sepia never restarts old tasks or agents; unfinished
claims remain interrupted. These claims are planning assignments, not file locks
or a guarantee that effects happen exactly once. Task definitions and dependencies
are immutable in this first version. R1 remains disabled.

### Launch a task in its own confined workspace

In a configured strict session, **Session → Task workspaces** opens the attempt
registry. Enter one ready task ID or two separated by a comma and confirm. From the project directory,
`sepia-strict self tasks --session <session>.jsonl launch t1` runs the same action;
replace `launch t1` with `list` to inspect the registry. The workflow must be idle
and resumable, its dependencies completed and its team budget available. Interrupt
the foreground CLI launch with Ctrl-C. GUI stop waits for native cleanup evidence;
a missing receipt or uncertain cleanup remains visible as unconfirmed.

Use `launch t1,t2` to run two independent tasks together. Both must already be
ready. Two agents count against one team budget. Each agent can use `read`,
`edit` and `write` inside its private projection of the configured files.
The CLI returns the attempts in selection order in `records` and exits successfully
only if both results are confirmed. If both proposals touch the same path,
compare both proposals. For a whole file, choose a version. The confirmation
names the other task. Sepia rechecks both previews before handing the
selection to the native controller. During a whole-file write, the controller
rechecks the selected proposal.
Changes outside that proposal after handoff do not cancel the write.

Each agent inherits the parent's current
interdictions and confirmation rules, capped at `default` (or `plan` when stricter).
A missing parent policy refuses every call. GUI writes require explicit approval;
headless CLI questions are cancelled. Shell, search, LSP and nested delegation are
not available in these isolated task workers yet. Ordinary agents retain their
existing tools. The task has a separate provider endpoint and bounded OS resources.

After forking a GUI session, close that thread and reopen the saved fork before
using task workspaces. The task picker puts active attempts first, then the newest
ones. Execution and session publication are shown separately, including in archives.
Use the task commands for cleanup; generic session maintenance cannot change task slots.

Inspect an attempt before archiving its files. Archive and deletion each require a
fresh native revision and confirmation; deletion leaves a non-replayable history
record. A result becomes completed only after native shutdown and durable workflow
publication. Uncertain attempts remain visible after restart and never resume by
themselves. Sepia creates no Git worktree or merge commit.

For a completed, published task, choose **Review changes**. Check the files,
choose Apply or Undo and confirm the original project and paths. Keep editors
and directories stable during the operation. Only the operator can write to
the original project. The lead session retains its private copy. Refresh after
each action, including a partial result. Deleting the archive ends undo.

To take only part of a file, choose **Review blocks**. For two tasks
launched together, **Compare with t2** names the other task and shows
which task contributed each block. If the proposals conflict, review
them individually. Select blocks across pages, choose **Review application
plan** and check every page before confirming. The plan covers one
file and preserves independent local edits. Sepia refuses a conflicting
or outdated plan. Refresh before trying again.

To undo a selection, reopen the same review from the same task. Choose
the installed blocks to remove and check **Review undo plan**. Keep
both task archives for a combined change. Each file can have at most
128 applied blocks. Block review accepts UTF-8 files of up to 1 MiB and
65,536 lines per version. The Git index stays unchanged.

From the project directory, `sepia-strict self tasks --session <session>.jsonl
review <task-slot>` prints the diff, revision and file IDs. Use `apply` or
`undo` followed by the slot, current review revision and
`--confirm=<file-id>,<file-id>` with the selected IDs separated by commas.

To plan blocks 0 and 4, add `--blocks=<file-id>:0,4` to the review
command. Use `--merged-blocks=<file-id>:0,4` for a pair. Only the
last plan page supplies the revision for confirmation. See
[block selection and undo](docs/task-workspaces.md#git2-e3--applying-and-undoing-selected-blocks)
for the full CLI sequence, limits and recovery. R1 remains off.

### Restore selected files in the strict workspace

Open **Workspace checkpoint** in the project folder menu. Enable it and
confirm before starting a session. After ending the session, return to that
menu to compare the private files with their state at startup. Check the
paths, mode changes and any directories to create. Select 1–24 files,
choose **Restore selection…**, then **Confirm restoration**.

The checkpoint belongs to the project. Every session shares it. Ending
another session replaces it, so review before restarting. Changes to the
original project, isolated task files and conversation history are outside
this operation.

From the configured project directory, the equivalent commands are

```sh
sepia-strict self checkpoints enable --confirm
# Run and end a strict session, then inspect the JSON preview.
sepia-strict self checkpoints review
sepia-strict self checkpoints restore REVISION --confirm=FILE_ID,FILE_ID
```

Substitute the latest `revision` and the selected `changes[].id` values.
After a conflict, review and select again. To discard the previous image
and stop capturing, run `sepia-strict self checkpoints disable PAIR --confirm`
using the latest `pair` or the word `empty` if it is blank.
See [checkpoint limits and recovery](docs/workspace-checkpoints.md).

### Attach an existing task directory

After stopping the workflow, use `/ultracode workspace attach t1 tasks/one`
to record an existing project directory for a pending task. Confirm the displayed
selection. `/ultracode workspace` lists saved paths; `/ultracode workspace inspect t1`
checks the current read permission and directory metadata, including after restart.
These commands work in CLI and GUI. The team sees the historical relative path.

This observation creates no Git worktree, changes no agent directory or permission,
and provides no file lock or writer isolation. Up to 16 nonoverlapping selections
are retained per workflow. Replaced directories or roots require reconciliation;
Sepia does not silently rebind them. See [the contract](docs/ultracode-workspaces.md).

### Inspect and recover a delegate

Use `/ultracode context` to list saved delegate IDs, then `/ultracode context <id>`
to inspect the original brief and last settled-turn result. Active Ultracode agents
can read these bounded observations with `team_context`, including from Codemode.

After stopping an interrupted workflow and checking its effects, use
`/ultracode recover <id>` for a failed, stopped or interrupted delegate. Confirm the
context and remaining budget: Sepia creates a new agent with current permissions and
records its link to the old one. Earlier usage remains charged. Nothing restarts on
session restore; uncertain effects are never automatically replayed. A truncated
brief or recording/shutdown failure prevents recovery. Shared tasks still need their
separate retry/accept decision. See [the complete contract](docs/ultracode-recovery.md).


### Durable team messages

In Ultracode, `send_message` records a bounded message before delivery. Use
`team_messages` (also through Codemode) to inspect your sent/received messages or
cancel a still-pending delivery; the coordinator can inspect the whole journal.
A receipt means the recipient runtime accepted the message, not that work finished.
Up to 128 deliveries with 4096 encoded JSON bytes per body survive explicit workflow
continuation; full storage refuses sends rather than evicting old receipts.

CLI and GUI expose `/ultracode messages`, `messages show <id>`, and, for an idle
session, `messages cancel <id>`. After explicitly continuing a workflow or recovering
a delegate, `messages resend <id> <current-agent-name>` confirms a new send with current
permissions and budgets. Inspect uncertain effects first. Nothing is resent on restart.
See [the message contract](docs/ultracode-messages.md) for precise receipt boundaries.
