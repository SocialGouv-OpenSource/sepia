# Local GUI

Start the standalone binary from the project directory:

```sh
sepia self gui [--port N]
```

This command requires embedded pi. `--pi=system self gui` and
`--pi=system-untested self gui` fail with status 2. Only decimal ports from 0 to 65535
are accepted; omission and zero ask the OS to select one. A bare `gui` and
`-- self gui` remain pi arguments. For checkout development, use Node 24:

```sh
node /absolute/path/to/sepia/gui/server.ts [--port N]
```

The default port is chosen by the OS. Open the printed `http://127.0.0.1:PORT/#CODE`
address. Its fragment is a one-time code, never part of an HTTP request. The browser writes
the address it opens, fragment included, to its history and its session files, so the code
opens one page only: the page takes it out of the tab's URL (`history.replaceState`), then
trades it once at `POST /api/key` (exact Origin and Host, no key) for the server's key, which
it keeps in memory and sends in `X-Sepia-Key`. A spent code is refused (403). Each time a
code is spent, the server prints a new one-time address on its console: a reloaded page has
lost its key and says so, and is opened again at that address, in the same tab (the page
takes a code from a fragment change too) or another. The server sets no cookie and reads none;
the one thing the page keeps in the browser is its theme, in a cookie of its own (below), no
secret. The static assets are public, contain no private state and are the only paths
served as files. All other API requests are POST with JSON (`Content-Type` exactly
`application/json`, at most 256 000 characters, `BODY_LIMIT`; a command that carries images at
most `COMMAND_BODY_LIMIT`, that and the 3 MiB of base64 of a message's images and 256 characters
of their other fields, on `/api/command` alone), the exact Origin and Host, and the header
key. POST also makes browsers supply Origin for the streaming fetch. The
server sends newline-delimited JSON, with a snapshot before live events and a heartbeat.
No CORS permission is granted. The CSP permits scripts, styles and connections only from
this origin; all content from pi uses text sinks, including dialog titles and choices.
The page is ES modules served from that origin, each a route of `PAGE` in `server.ts` and
imported by its path (`/dom.js`): `app.js` wires the controls of `index.html`, `api.js` holds
the key and makes the requests, `threads.js` the thread list from the attention stream, the selected
thread's stream and what is done with each record, `attention.js` the mark of each thread in the list
and the browser's notifications, `composer.js` the composer (its keys, the draft and the images of
each thread, the sending), `mentions.js` the paths the composer offers after an `@`, `images.js` an
image made from the user's file on a canvas,
`sessions.js` the saved sessions of the project, their renaming and the fork of one,
`transcript.js` the messages, the preview, the statuses, the turns and their digest, the groups of
ended reads, pi's queue and the way back to the end, `cards.js` a ledger line per tool call (its
state, its peek while it runs, the calls of a script nested under it, a row per agent of an `agent`
call), `kinds.js` what each kind of tool is called and which argument and measure its line shows,
`atelier.js` the right-hand column (the background agents and the commands that run, the tasks,
the changes, the context), the bar's run line and triage, the strip and the sheet of a narrow
window, `review.js` the change a permission
question asks to approve, drawn as a diff, and the changes of the session, `settings.js` the row under the
composer (the mode, the model, the thinking level, the context and its gauge, the cost, Compact;
folded behind « … » in a narrow window) and the
choice it opens, `fold.js` the folds and the one "Détails" toggle, `theme.js` the theme the page
is drawn in,
`markdown.js` the tree an answer's Markdown is read into, `prose.js` the drawing of that tree,
`bounds.js` the head of a message, the tail of a running output, pi's queue as it is shown, the
rows of the agents a call started and the bounds of a message's images, `dialogs.js` the question,
`controls.js` the buttons and the copy of a text, `text.js` the spelling of text. Two files of the
package are served beside them at the URL their specifier resolves to, types stripped:
`extensions/shared/visible.ts`, which `text.js` imports, and `extensions/shared/change.ts`, which
`review.js` imports. `dom.js` is
the one builder: it makes an element only of a tag of its table and sets only the attributes
its table gives that tag, each value spelled out; no other module makes an element, sets an
attribute or reaches the document, and no module parses HTML. An `href` is set by `link()` of
`dom.js` alone: the address parsed with no base (`URL.parse`), every character showing as
itself, `http:` or `https:`, no user name or password; the href is the parsed address,
`rel="noopener noreferrer"` and `target="_blank"`, and the host stands beside the link as text.
Any other address stays the text it was written as. An icon is an `svg` holding one `path`, made in the SVG namespace by
`icon()` of `dom.js` alone: its `d` comes from the frozen `ICONS` table of the page, and `set()`
refuses `d`, so no text a model or a tool writes becomes a drawing.

`markdown.js` holds no DOM: `parse(text)` gives paragraphs, ATX headings, lists, block quotes,
fenced and indented code (the language as text), GFM tables, emphasis, strong emphasis, code
spans, links and text, nothing else. Its structure is cut on the space, the tab and the line
feed alone; HTML and images (`![…](…)`) are text. Quotes and lists nest 8 deep at most
(`MAX_DEPTH`), past which what is left is text; spans nest seven deep at most by their making (a
run of `*` or `_` closes on the next run of its own character and length, and a link holds no
link); a table has 64
columns at most (more, and its lines are a paragraph) and 1000 rows (the lines after are read
anew). Its work is linear in the text at each level, a closing mark found by bisection:
`test/gui-markdown.test.ts` holds it on hostile shapes by the processor time at two sizes. Only an
answer's text blocks are Markdown: what the user wrote, a tool's arguments and result, a
reasoning, a notice and every question stay text, with no link. Code is drawn with `editable()`
(tabs stay); Copy, for a block of code or a whole answer, copies the text as drawn, and refuses,
saying why, a text in which the page spells out anything but a tab or a line feed (`actsOnScreen`
of `extensions/shared/visible.ts`). The class `literal` draws a command, a path, an address, a
name and code in the order of their text, as a question is.

A tool call is a card (`cards.js`) from the assistant message's `toolCall` block and pi's
`tool_execution_*` records: planned; awaiting a decision at `tool_execution_start`, which pi emits
before the package's permission check, with the arguments as the model wrote them, said so;
running at `tool_execution_update`, which carries the whole output so far (the card keeps the
last one, drawn once for the updates that come together, its last 64 KiB of UTF-8 shown with the
bytes before them counted); ended, or ended with an error, the result the tool's result message
holds, a refused call's reason included; interrupted when the child ends first. The thread state
holds the same tail for the four running calls updated last (`MAX_TAILS`), cleared at the call's
`tool_execution_end`, `agent_settled` and the child's end, so that a page that joins later shows
it; nothing new is kept among the records. A reasoning and the cards are folded, and one
"Détails" button opens or closes them all; it is remembered for the time the page is open. A
message draws its first 100 000 characters and says it was cut. A snapshot is drawn 50 records
at a time, the page yielding between two slices: its question and its controls first, then its
records, the running calls of its state, the preview, and the records that came meanwhile; a
snapshot drawn anew, another thread selected or the thread ended stops the one being drawn, and
one that cannot be drawn says why on the error line, the records after it drawn as they come.
Every character that does not show as itself is spelled out, by `printable()` of
`extensions/shared/visible.ts`, the definition the terminal's dialogs use: Unicode's controls,
format characters, default-ignorable code points and line and paragraph separators (an
emoji's variation selector and a flag's tags included). A question, the rules it offers and
what the page marks `literal` (a tool's name and arguments, code, the host of a link) are drawn
in the order of their text (`unicode-bidi: bidi-override`), so that right-to-left letters cannot
reorder a command or mirror its `>`; prose keeps the bidi algorithm.

Driving a run (`composer.js`). Enter sends and Shift+Enter starts a new line; Ctrl, Cmd and the
Enter that ends an input method's composition send nothing. Out of a run a message is a plain
`prompt`. During one (from `agent_start`, or a snapshot whose state says a run goes, to
`agent_settled` or the child's end) Enter, and the Send button, send a `prompt` with
`streamingBehavior: "steer"`, delivered once the current turn is over, and Alt+Enter one with
`"followUp"`, delivered once the run would end: pi queues it, or starts a run with it, as the run
stands when it comes, so that a message sent as a run ends is not lost. Escape sends `abort`,
unless a question waits: interrupting cancels every pending question, and no key of the composer
answers one (the page says so, and the Interrupt button still interrupts). No question takes the
focus. Up on an empty composer gives back the last text the thread took; each thread keeps its own
draft, with its images, and its own last text. pi's queue is shown read only from `queue_update`
(the thread state holds the last one, so a page that joins draws it): its texts for after the turn
and for the end of the run, 16 of each kind (`QUEUE_TEXTS`) cut at 2048 characters
(`QUEUE_TEXT`), the others counted. It is never changed from the page: pi's queue also holds what
the package's own agents send, and `clear_queue` would drop it; Interrupt leaves it, and pi
delivers it in the next run, as the page says. The queue goes with the child.

Paths after an `@` (`mentions.js`). An `@` typed at the start of the composer's text, or after a
space, a tab or a line feed, opens under the field a list of the paths the selected thread has
already shown: the `path` and `file_path` arguments of its tool calls, as the model wrote them in its
messages and as pi starts them (`tool_execution_start`; pi's read, write, edit, grep, find and ls
name their file or folder by `path`), and the mentions of the user's earlier messages (`@name`, read
up to the next space, tab or line feed, or `@"name"`, up to the closing quote on its line), read as
the composer reads the mention at its caret. Nothing is asked of
the server, nothing of the project is read and no program is started: a path is offered because
the thread showed it, not because it is there now. A tool's result is not read for paths: its lines
mix names, which may hold a line feed, with pi's notices and the package's. The page keeps the 500
names seen last (`MAX_PATHS`) of the thread it draws, each cut at 4097 characters, and forgets them
when another thread is selected; a snapshot drawn anew adds the names of its records, so a thread
selected again offers the names of the records the server still keeps for it. The list holds the
names that contain what is typed after the `@`, whatever the case of its letters, 12 at a time
(`MAX_SHOWN`), the others counted: first the name that is what is typed, then one that is it
whatever the case, then the others, the one seen last first, so that Enter on a mention typed whole
sends it as typed rather than write a longer name seen since. A name is offered only when every character of it
shows as itself (`showsAsItself`, and neither a lone surrogate nor an unassigned code point nor a
character of private use, which the browser draws as U+FFFD, a box or a font's icon), it holds 4096 characters at most (`MAX_PATH`), and one
mention reads back as it: a name with a blank of any kind or a punctuation mark of CJK text is
written in quotes, as pi's own editor writes it (pi-tui's `autocompleteSeparatorRegex`), so one that
also holds a quote, or that starts with one, is not. The others are counted (« N nom(s) vu(s) non
proposé(s) »), never written. Up and Down choose, Enter or Tab writes the one chosen, a click too. A
key acts on the list as it is drawn, never on one made again at the key: a record that comes while
the list is open does not change it, and the name a key writes is the one drawn as chosen; a name
the thread shows meanwhile is offered at the next input, the one chosen staying chosen. While the
list is on screen, Escape closes it and interrupts nothing. Enter writes the name chosen while the
caret is in the word the list completes and that name is a completion of what is typed; otherwise —
the name typed whole, whatever its letters, nothing offered (the list then says « Échap : fermer ·
Entrée : envoyer »), or the caret gone from the word — it closes the list and sends the message as
typed. Tab writes a completion, and is the browser's when there is none. Alt+Enter still sends. The
list closes when the thread's process ends, and
nothing is written in a composer that takes no input. What is written is text, `@name` or
`@"name"`, in place of the word the caret is in (for a mention in quotes, up to its closing quote
when one follows on its line and no blank stands between the caret and it, and to the caret alone
otherwise), a space after it: pi reads no file for it, and the model gets the text. The list opens on what the user types alone; a text the page puts in the composer (the
last message Up gives back, an extension's text) follows a list already open, or closes it. A path
offered is drawn in the order of its text.

Images (`images.js`) are pasted or dropped on the composer, 4 at most to a message (`MAX_IMAGES`);
a file dragged or dropped anywhere else on the page is refused (the browser would open it in place
of the page, which would lose its key), and a file that is no image is said and left out. Each is
decoded by the browser (`createImageBitmap`, 50 MiB of file at most), drawn on a canvas at 2000
pixels on its longer side at most (pi's own bound, past which it would resize it again), and
encoded as PNG, or as JPEG at 0.9 then 0.75 on white when PNG takes more than an image's share of
the message (`IMAGES_BASE64 / MAX_IMAGES`, 786 432 characters of base64); then its sides shrink
by 0.7 until it fits, ten sizes at most, past which it is refused. The canvas is the thumbnail:
the page's policy still loads no image (`img-src 'none'`), and `canvas` takes `width` and
`height` alone in `dom.js`'s table. A message does not leave while an image is being made, nor
an image without a text. The server rebuilds the images of a `prompt` field by field
(`protocol.ts`): one to four, each `{ type: "image", data, mimeType }` and nothing else, PNG or
JPEG alone, base64 as `btoa` writes it, the first bytes of the file those of its type, 3 MiB of
base64 together at most (`IMAGES_BASE64`): with a text of 128 000 characters written six for one,
pi's echo of the message stays under the 4 Mi characters a thread reads, so it is never passed
over. Every record read from pi loses the data of its images before anything holds it
(`images.ts`, at the reader of `child.ts`): the user's message pi writes back, a tool's result,
the answer to a command; each becomes `{ type: "image", omitted: true, bytes }`, which the page
says ("Image de N Kio, non affichée") and never draws. A record past what a thread reads (a `read`
of a large image) is passed over as before.

State always on screen (`settings.js`). A row under the composer says the thread's permission mode,
read from the package's own status (`sepia-mode`): a click opens the package's question
(`/permissions`), and no command of the page sets the mode. It says the model (`provider/id`) and
the thinking level, the context gauge (the share of the model's window the conversation takes, as
`get_session_stats.contextUsage` gives it, with its tokens; "inconnu" when pi gives no measure,
as after a compaction or for a model without a window), and the tokens and the cost pi counted when
the provider gives them (none is said when it counts nothing). pi says no change of its model over
RPC: the server asks it again for its state and the stats of its session (`get_state`,
`get_session_stats`) when a page opens a thread's stream, when a run settles (`agent_settled`), when
a compaction ends (`compaction_end`), and after the answer to a `set_model` or a
`set_thinking_level`; one asking at a time, and one more after for what was asked meanwhile. It
holds the answers in the thread's state (each part kept until pi answers it again), sends them
whole in a snapshot, and to the thread's pages as its own `session_state`. What pi does not answer
of it is said on the server's console under the thread's name, unless the thread ends. A click on
the model lists `get_available_models` and sends the one chosen as `set_model` with its provider
and its id as pi listed them (pi refuses one it does not hold); a click on the level lists
`get_available_thinking_levels` and sends `set_thinking_level`. The choice opens under the row, the
current one marked, and closes when another thread is selected. Compact (`compact`) opens a panel
that says what a compaction does and that it interrupts the run, with optional instructions for the
summary (2000 characters at most, `MAX_INSTRUCTIONS`): the thread refuses it during a run (from
`agent_start` to `agent_settled`, as the thread's state follows it) and while a question waits,
saying why (pi aborts a run before it compacts), and waits for its answer up to 10 minutes
(`LONGER_LIMITS` of `child.ts`) where any other command has 60 s. The row says a compaction under
way, done, interrupted or failed, from `compaction_start` and `compaction_end` and the thread's
state. A model and each model offered are drawn in the order of their text.

Attention across threads (`attention.js`). A page follows every thread on one stream,
`POST /api/attention` (the key and the exact Host and Origin, as every route; 8 pages at most,
`MAX_PAGES`, the bound of a thread's pages too; a heartbeat every 15 s; cut, as a thread's stream is,
once 16 MB wait for it): a stream for each thread would take the six connections a browser opens to
one server, and its requests would wait behind them. It sends a snapshot of every thread
(`{ type: "snapshot", threads }`), then each thread made or changed (`{ type: "thread", thread }`) and
each thread ended (`{ type: "gone", id }`). A thread is `{ id, name, input, working, done, exited,
code, signal }`, from the server's own state of it and never from what a model writes: a question
waits, a run goes (from `agent_start` to `agent_settled` or the child's end), a run ended while no page
streamed the thread, its process ended and how. What is sent is a change of these, not each record of
the child, and nothing of a thread whose child has not proven itself. `done` is the server's: set when
a run settles while no page streams the thread, cleared when a page opens the thread's stream, which is
all a page has to do with it. So the mark outlives a reloaded page, which loses its key and what it
held, and the page sends no request of its own that the server would have to believe. A page whose tab
is hidden while it streams the thread counts as showing it: no mark, but a notification. The list
draws each thread's name and, in words beside it, the first that holds of « arrêté » (with its status
or its signal), « question en attente », « en cours », « fini, non vu »; the colour is a second sign.
The browser shows a notification when a thread the page does not show (another thread is selected, or
the tab is hidden: `document.visibilityState`) asks a question, ends a run, or its process ends during
a run: its title is `sepia · ` and the thread's name when it is one the server makes (`Fil N`), « un
fil » otherwise, its text one of three fixed sentences, its tag the thread's id (a later notification
of the thread takes the place of the one before, whichever page made it); a thread the page is told
of for the first time, by a snapshot or a change, notifies nothing. The page asks the browser for the
permission on a click of « Activer les notifications » alone, never as it opens, and says on that
button what the browser answered. The title of the tab says nothing new. The page draws its list from
this stream alone; `/api/threads` stays, for other clients.

Reviewing changes (`review.js`). The GUI's server marks the pi of each thread (`SEPIA_GUI_HOST=1`,
set in the environment of each child alone, never in the server's own): over RPC, such a pi sends
each of its questions whole up to 200 000 characters (`GUI_PAGE` and `screenOf` of
`extensions/shared/dialogs.ts`), where any other RPC program gets pages of 14 rows; the page
scrolls, and the choices come under all of the question. A longer question goes in pages of
`GUI_PAGE` characters at most (`scrolledPages` of `extensions/shared/visible.ts`), each under the
question's header and its place, a line cut marked `↴`, the choices under the last page only and a
refusal on each: a character takes six bytes of JSON at most, so a page's record stays under
1.2 MB, under what the GUI keeps of the questions that wait (`MAX_PENDING_BYTES`, 4 MB) and under a
record it reads, and no question is refused for its length. A subagent's question goes whole to its
caller, as before, and pi's terminal keeps its pages. A pi an
agent starts from a thread's shell inherits the mark: it changes only the paging of that pi's own
RPC questions, and no decision (the mark is read in `screenOf` alone, which a test holds). Before
its question about an edit or a write, the permission extension publishes, over RPC alone and from
no subagent (whose question its caller relays as text), a widget of its own key (`sepia-change`, `extensions/shared/change.ts`; a model reaches a widget only under
the key of the task list): one line of JSON with the tool, the path, the replacements of the edit
as pi prepared them (a pair given beside the list included) or the content of the write, the exact
title of the question pi is about to be handed, and the parts of that title before and after the
change (the reason and the call; a rule offered in full). The line is ASCII alone: every character
from U+007F on is written `\uXXXX`, so that a program that draws the widget as text draws nothing
that acts on a screen. It takes the widget away once the
question is answered, refused or closed. A change whose line passes 128 000 characters
(`MAX_CHANGE`) is not published: the question holds it whole as its text. The thread's state holds
the change apart from the other widgets, whole or not at all, read back field by field (`changeIn`),
and lets it go when it is taken away or the child ends; a snapshot carries it. The page draws a
diff of the lines of the change only for the question whose title equals the change's own: the
reason and the call, each replacement as the lines both texts begin and end with, the lines taken
out (`-`) then the lines put in (`+`), a write as its lines all put in, then the rule offered. Any
other question is drawn as its text, as before, one a model writes in the shape of a change
included. A change of more than 4000 rows (`MAX_DIFF_ROWS`) is drawn as the question's text, which
holds it whole, with a note. Each row is spelled out as the question's text is (`printable()`, a tab
as `\x09`), in the order of its text (a row is a block of its own, which `.literal *` of the style
reaches; the property is not inherited), its sign in front and its colour a second sign. The view
« Modifications de la session », folded above the conversation, lists the changes of the thread from
what pi says it did: the diff pi computed for each edit on the arguments it prepared
(`details.diff` of the result message), under the file the patch of the same result names (the
text its `--- ` and `+++ ` headers both give, `details.patch`, read within its first 16 384
characters, `PATCH_HEADERS`), never the model's arguments; a write,
for which pi says nothing more, is said by its call's file and lines, marked « Fichier selon les
arguments de l’appel », as is an edit whose result names no file. A call that failed or was refused
is no change. They are grouped by file, the file changed last first, each file's changes the newest
first; a result whose file the page cannot tell (its call no longer held: the files of the last
1000 calls, `MAX_CALL_FILES`) is under « Fichier inconnu ». The page holds the last 200 changes
(`MAX_CHANGES`), counting the others, draws each diff's first 100 000 characters with its tabs
(`editable()`) and says when it cut one, and 20 000 rows and 1 000 000 characters of diffs at most
together (`MAX_VIEW_ROWS`, `MAX_VIEW_CHARS`), a diff past them said and not drawn. The block of a
diff is made once and moved when the view is drawn anew. A record of pi's too long for the page
(`record_skipped` of a `message_end`) is counted in the view as one that may hold a change, and a
snapshot that kept the recent records alone is said there. The view stays open or closed as the
user left it when a change comes, and is drawn anew with the transcript. Not reachable from the page: line comments,
word-level emphasis, editing the proposed content, a diff of a write against the file it replaces.

The package's task list (the widget `sepia-todo` of `extensions/todo.ts`) is drawn in a panel of its
own pinned above the composer, its height bounded by the page's style (12em, then it scrolls), and
not among the other statuses and widgets; it is put away while a question of the thread waits, as
the extension puts it away on a terminal, and comes back, as it then stands, once the question is
answered. The card of an `agent` call has a row for each agent it started, under its fold: its
name, its kind, the state of its run and, while it runs, what it did last, and its error, from the
details of the call's updates and then of its result (`agentRowsOf` of `bounds.js`: 16 agents at
most, `MAX_AGENT_ROWS`, the others counted, each text cut at 128 or 512 characters); the thread's
state holds them, as the tail of an output, for the four calls updated last. An agent left in the
background says that its report comes later: it comes as the package's message
(`sepia-agent-result`), drawn under its own label, as a message of the team (`sepia-team-message`)
is. The page stops no agent.

The theme (`theme.js`). The page's colours are the tokens of `style.css`, each written once as
`light-dark(<light>, <dark>)`: ivory paper and a soft golden accent, warm charcoal and a soft amber
accent; no rule writes a colour of its own. Which of the two is drawn is the page's
`color-scheme`: the system's by default (`light dark` on `:root`), `light` or `dark` when the page's
root holds `data-theme="light"` or `"dark"`. Three buttons of the side bar, « Système », « Clair »
and « Sombre », set it through `applyTheme()` of `dom.js` (the root takes that attribute alone,
one of `THEMES`, and `make()` builds no root), press the one chosen (`aria-pressed`), and keep it
through `keepTheme()`: one cookie, `sepia-theme=<system|light|dark>; Path=/; Max-Age=31536000;
SameSite=Strict`. A cookie of 127.0.0.1 is the same for every port, so that the choice outlives
a server whose port the system picked; it is no secret and the server never reads it, but any
page of 127.0.0.1 may write it, so that `keptTheme()` reads a theme only when every cookie of
that name holds the same one of the three, and Système otherwise, leaving them there until a
click chooses. Only `dom.js` reaches `document.cookie`, and the page keeps nothing else in the
browser (the key stays in memory). A tab reads the theme kept again each time it comes on screen
or leaves it, so that it takes one chosen meanwhile in another tab. `index.html` loads `theme.js`
first with `blocking="render"`, so that the browser draws nothing before it has run and the page
opens in the theme kept (a browser that does not know the attribute may draw a first frame in
the system's scheme). A browser that throws on the page's cookies leaves it in Système, said on
the error line; one that keeps none opens it in Système as one that kept none; a theme chosen in
either applies to the page, is said not kept, and holds on that tab. The text tokens keep WCAG's
AA contrast (4.5:1) on every ground, in both schemes: `--fg`, `--fg-dim`, `--accent` and
`--danger` on `--bg`, `--bg-card`, `--bg-raise`, `--bg-side` and `--accent-quiet` (a button
pressed, current or hovered), `--on-accent` on `--accent`; `--edge`, the border of a field, keeps
3:1 on the four grounds a field stands on (WCAG's bound for what identifies a control). No text
is drawn at an opacity but a disabled control's: the answer pi is writing is marked by a dashed
border. `test/gui-page.test.ts` computes the ratios from the tokens and holds the rules to them
(which tokens a text and a ground are drawn in, the field's border, the opacities), and
`gui-browser.e2e.ts` measures, as Chromium computes them, every text a thread draws against the
ground it stands on, faded by the opacity around it, each enabled button under the mouse, the
placeholder and the border of each field, and the answer while it streams, in Clair and in
Sombre; it also sees the first frame of a reload drawn in the theme kept, and the theme kept
across two servers on two ports.

Nothing starts pi until a thread is created. Each thread runs in the server's starting
working directory. The child starts offline and without MCP, its session saved in the server's
folder (below), in the permission mode a terminal session would start in: the one the user's configuration
gives (`defaultMode`, `default` when it says nothing). No flag sets the mode, so a thread is
never looser than that configuration; the page changes it only through the mode question. A thread
starts on the configured pi model and provider, which the row under the composer changes. This
version has no file pane or terminal, and lists no file of the project
(`@` offers the paths a thread already showed). The server keeps at most 16 threads,
those still proving themselves or their session counted, streams a thread to at most 8 pages and the attention of
the threads to at most 8 pages, and cuts a page
that does not read once 16 MB wait for it (the page reconnects to a snapshot). It sends the
page a closed list of pi's records: `message_end`, `tool_execution_start`, `_update` and
`_end`, `extension_ui_request`, `queue_update`, `agent_start`, `agent_settled`,
`compaction_start` and `_end`, `auto_retry_start` and `_end`, beside its own (`snapshot`,
`dialogs`, `assistant_preview` made of `message_start` and `message_update`, `session_state`,
`session_history`, `child_exit`, `record_skipped`, `heartbeat`); `agent_end`, `turn_end`, `entry_appended` and any other type stay
on the server. It retains the most recent 1000 conversation/UI records, bounded to 8 MB of
JSON per thread, and holds a state of each thread beside them: the latest status and widget of
each key (16 keys of each kind, a status cut at 4096 characters, a widget at 256 lines and
16 384 characters, a cut marked `…`), whether a run goes and whether pi compacts, the tool calls
running (64 at most), pi's queue as the page shows it, the change published beside the question
that waits (128 000 characters at most), what pi last said of its session (its model
by provider, id, name and whether it reasons, its thinking level, the context, tokens and cost),
and how the child ended, with the end of the output of the four running calls updated last
(64 KiB of UTF-8 each) and the rows of the agents of those that are `agent` calls. Statuses and widgets are no retained record: past 1000 records they
are still there. A snapshot carries the state, the pending questions and the preview whole, and
the retained records, most recent first, that fit beside them under 12 MB of JSON: under the
cut, so that a page does not reconnect for good. Pending questions are separate from that
history, and hold 4 MB of JSON together at most: a question that would pass it is refused, as
one too long to read is, and the page is told. A record of pi longer than 4 Mi characters (UTF-16 code units, `MAX_RECORD`; pi's
`agent_end` carries every message of a run) is passed over and said on the server's console;
the thread goes on. The command whose response it was fails, a question nobody can read is
refused, and a message or a notification the page would have shown is replaced there by a
notice. A command pi has not answered after 60 s fails and the thread goes on (pi answers a
prompt once its preflight is over, which may compact the conversation first), a compaction after
10 minutes; before its proof, a child that does not answer is stopped. Headers must arrive within 10 s and a whole
request within 30 s. Restarting the server ends the
threads; their sessions stay saved, and open again (below). Closing a browser tab leaves them running; ending a thread or stopping the server
closes stdin, escalates to SIGTERM and SIGKILL if needed, and waits for the child's output to
close, or, once the child has exited, for its output to stay idle 1 s, each chunk restarting the
wait (a process the child left behind may hold it open). A question written once the thread's input
has ended is neither shown nor answerable. A thread start or a command in flight when the server
stops is answered 503.

`startGui({ launch, cwd, env, packageRoot, port })` is the embedding entry point. `launch` is a
function given once by the host; it receives the RPC arguments and returns an absolute
`program` and its `args`. It is never supplied by the browser. The default is the current
Node on the checkout's `bin/pi`, with this package passed explicitly. The carrier execs
its verified store's Node on the carried `gui/server.ts`, with the absolute resolved carrier
path as `--launcher` and its own package as `--package-root`. These internal arguments form
a required pair, and the root must identify the package containing the server. A server
started directly from a store without them refuses to fall back to checkout execution.
`env` is host configuration, never
HTTP input; absent it, the server inherits its environment and removes inherited `SEPIA_*`
team state. Either way it forces `PI_OFFLINE=1` and sets `SEPIA_GUI_HOST=1` in the environment of
each child, never in its own.

The carrier preserves the working directory and standard streams and uses its normal
environment filter for the server and each thread, including Bash's executable variables,
disabled caches, the store's tools first on PATH, and agent-directory selection. The default
agent directory is the shared data root's `agent`; `PI_CODING_AGENT_DIR` overrides it.
Each thread starts the captured carrier with explicit embedded selection, which independently
locks and verifies the store before execing `pkg/bin/pi-store` with exactly that package.
The idle server retains its own directory lock across exec. Those locks prevent collection,
including when a child outlives the server; they do not prevent modification. Full verification
at every new thread is intentional. SIGINT and SIGTERM wait for cleanup and return 130 and
143; repeated signals during cleanup do not bypass it. A thread ending with 127 stays ended,
loses its pending questions and refuses subsequent commands; the server stays available.
Its numeric exit status and signal are retained; diagnostic stderr stays on the console.

Checkout edits do not update an extracted store. Rebuilding produces a new payload and store.
Moving or replacing the captured carrier requires restarting the GUI before creating new
threads; established threads continue. A missing or changed package also refuses a new
thread and asks for a restart. No executable pinning is attempted.

A child receives only `get_commands` until `loadedPermissions` from the subagent runner
accepts its registered command paths. Failure or timeout stops and reaps it; it never
appears in the thread list. The same proof selects the package's numbered permissions
command when pi renames duplicate command names.

The forwarded list is `prompt` (its `message`, and its `streamingBehavior` and `images` when it
has them), `abort`, `get_messages`, `get_commands`, `get_state`, `get_available_models`,
`set_model` (its `provider` and `modelId`, each a text of 1 to 256 characters, `MAX_MODEL_NAME`),
`get_available_thinking_levels`, `set_thinking_level` (its `level`, one of pi's seven:
`THINKING_LEVELS`), `get_session_stats`, `compact` (its `customInstructions` when it has them, a
text that says something, 2000 characters at most), `set_session_name` (its `name`, a text that
says something, 256 characters at most, `MAX_SESSION_NAME`, no command read in it),
`get_fork_messages` and `fork` (its `entryId`, a text of 1 to 256 characters, `MAX_ENTRY_ID`); `steer`, `follow_up`, `clear_queue`,
`cycle_model`, `cycle_thinking_level` and the others are not among them. The comments in
`protocol.ts` tie each to pi's `RpcCommand` types. The instructions of a compaction are text for the
summary, which pi appends to the prompt that asks the model for it (`Additional focus: …`,
`compaction.ts`): no command is read in them, they are no `message`, and the slash check does not
apply to them. pi's answer to a command of the model, of the thinking level, of the session or of a
compaction reaches a page as `answerOf` of `protocol.ts` gives it, field by field: a model by its
provider, id, name and whether it reasons, never its address or its headers, which may carry a key
(1000 models at most, `MAX_MODELS`, the others counted); pi's state without its session file; the
stats of the session as tokens, cost and context usage alone; a compaction as the tokens before and
after it, not its summary; the messages a fork may start from as their entry ids and texts, the last
200 (`MAX_FORK_MESSAGES`) each cut at 512 characters (`FORK_PREVIEW`), the others counted; a fork as
its text, 128 000 characters at most (`MAX_FORK_TEXT`), and whether it was cancelled. pi's state
gives its session's name (256 characters at most), never its file nor its id. Extra fields, RPC
`bash`, unknown commands and all slash commands except this package's exact `/permissions`
picker are refused, in every command that carries a message, one sent during a run or with
images included (pi runs an extension's command during a run too).
Arguments to that picker are refused too: `/mode acceptEdits` would otherwise loosen the
mode without asking. Responses to dialogs use a separate endpoint and must match the first
pending question, its method and one of its offered choices. Duplicate/stale answers fail.
Timeouts cancel questions; a disconnect does not. Reconnecting gets every pending question.
Notifications, statuses, widgets, titles and editor text are relayed without an answer; the
latest status and widget of each key are also held in the thread's state.

Saved sessions (`sessions.ts`, `sessions.js`). pi saves each thread's session in a folder the
server chooses: `<agent directory>/sepia/gui-sessions/<first 32 hex digits of the sha256 of the
project's real path>`, the agent directory being the one pi reads in the child's environment
(`PI_CODING_AGENT_DIR` as pi's `normalizePath` reads it: a leading `~` the home, a `file://` URL the
path it names; or `~/.pi/agent`). The server makes that folder at its start (`makeSessionFolder`):
the agent directory and each folder below it that is not there, with mode 0700, so that the
transcripts, pasted images included, are the user's alone; it refuses to start when one of them is a
link, no folder, or another user's. Every child is given
`--session-dir` with that folder, which pi puts before `PI_CODING_AGENT_SESSION_DIR` and the
project's `sessionDir` setting, and `--session` with the file it holds: for a new thread a new file
of the folder the server names in pi's own shape (the time, then a random UUID), which pi creates,
refusing one that stands there, at the thread's first message; for a resumed one the file opened.
So the server knows from a thread's start which file it holds (`ThreadChild.file`), and a fork,
which pi writes in `--session-dir`, lands in the folder too. No `--no-session` and no
`--session-id` (which makes pi open the header of every file of the folder, a pipe included). Each
child is also told the project's real path (`SEPIA_GUI_PROJECT`, `ENV_GUI_PROJECT` of
`extensions/shared/env.ts`): the permission extension takes it out of the environment as it loads
(the commands and agents of the thread do not inherit it), and a session that works in another folder
than that one does not start its checks, so nothing runs in it and the thread is told why. pi runs a
session in the folder its file's header names, which it reads when it resumes the file and again
when it forks it: whatever rewrites that header between the server's look and pi's read, the
session runs nothing.

The server reads that folder alone, never with pi's library: the folder looked at with `lstat` (a
link or a file in its place refuses the listing, 500), the entries listed by the bytes of their names
(`shared/folder-entries.ts`), regular files only (`lstat`, no link followed), names that are text
and end in `.jsonl`, the first 10 000 entries the folder gives looked at (`MAX_ENTRIES`), in no
order of time, the others counted as not looked at (`unlooked`), each read through the one reader
(`readRegularBytes` of `shared/regular-file.ts`, links not followed, its tail with `tail`) inside
`withNoLeaseWait`, so that a file another process holds under a lease is said held at once, never
waited for. `POST /api/sessions` (`{ query? }`, 200 characters at most, `MAX_QUERY`) lists the
files by their `lstat` time, the most recent first, files changed at the same time by their names:
of each it reads its first 32 KiB (`HEAD_BYTES`: the header, the first message of the user's, a
name) and, when the file is longer, its end for the name given last, read backwards: 1 MiB of it
(`NAME_BYTES`) while the listing has read less than 64 MiB of ends (`NAME_BUDGET`), 8 KiB
(`TAIL_BYTES`) past that. A file whose end read holds no name and does not reach its head may hold
one in between: it is counted (`unsure`). Entries are read as pi reads them (a blank or malformed
line passed over, the first parsed line the header). A file is a session of the project when its
header is of type `session`, with an id of 1 to 256 characters, and its `cwd` is the project's real
path exactly, as pi writes it; any other entry is counted as ignored. It reads 200 files
(`MAX_LISTED`), or for a search 500 (`MAX_SEARCHED`) and keeps those whose title holds the search
whatever its case, 200 sessions at most, and stops after 2 s (`LISTING_MS`), yielding to the server
every 16 files and giving up once the server stops; the files not read are counted (`unread`). A
listing is `{ sessions, unread, ignored, unlooked, unsure }`, a session `{ handle, title, named,
modified, created, thread? }`: its title is the name it was last given (`session_info`, a cleared
one none) or its first message of the user's, on one line, 200 characters at most (`MAX_TITLE`), and
`thread` the live thread of this server that holds it. A handle is an HMAC-SHA256 of the file's name
under a secret the server draws at its start, kept with the name it stands for once a listing gave
it (the last 10 000, `MAX_HANDLES`): no path and no id reach a page, and a handle another server
made, or one of no file, opens nothing (404).

`POST /api/open` (`{ handle }`) finds the file its handle names, looked at again with `lstat`, and
refuses (409) while a live thread holds it, starting ones included, so that two pages that open it at
once get one thread, while any thread of the server forks (pi writes a fork's file before it
answers), and while another program holds the file under a lease; refuses a file gone (404), past
256 MiB (`MAX_SESSION_BYTES`, 413: pi reads a session whole), one whose first parsed line is no
header (422), and one whose header names another folder than the project's (409: pi would run the
session there). A session file a thread holds is held for the other servers of the user's too
(`holdSession`): a socket of Linux's abstract namespace named after the file, taken before the child
starts and let go when the child ends, which the kernel lets go with the server's process however it
ends; another server's open of it is refused (409, `HELD_BY_ANOTHER_SERVER`). Node takes no lock on a
file, and a lock file of its own would outlive a server that was killed. A server in another network
namespace does not see it. A thread counts against the 16 from its making until it is accepted or
refused, and the server stops the children of the ones not yet accepted when it stops. The thread
starts with the file, and once its child is proven asks pi for its state (`get_state`, on the server's
side alone): a child that says another session id than the header's, or another file, or does not
say, is refused (502); so is one whose file is no longer the one the server looked at (another device
or inode, or a header that no longer gives the same id and the project: `stillOpened`). A refused
thread's child is stopped, whatever refused it. The thread starts with the history the server reads
from the file's last 8 MiB (`HISTORY_BYTES`), never `get_messages`, which answers in one record and
is the model's context after a compaction: the branch pi resumes, read as pi reads it
(`_buildIndex`, `buildSessionPath`: every line JSON makes something of but a falsy one, the header
passed over, each entry by its id whatever its type or its id's, the last entry the leaf, none when
its id is null, each parent followed while it is given), with a file that loops cut where it loops;
of it the messages (`user`, `assistant`, `toolResult`, never the system prompt pi keeps with them),
the custom messages pi displays, and the summaries of abandoned branches, which the model reads
(`history_summary`, kind `branch`); the last compaction of the branch drawn where pi draws its line,
in front of the first entry it keeps, or of what was read when that entry was not, with its summary
(`history_summary`, kind `compaction`, 16 384 characters at most, `MAX_SUMMARY`, the rest counted),
which stays first when older messages are left out; the last 200 of them (`MAX_HISTORY`), their
images said by their size, as pi's own `message_end` records after a `session_history` record of the
server's (`{ shown, hidden, earlier }`: the messages read and not shown, and whether the branch goes
on before what was read, a loop of a forged file included); an entry nested past 256 levels
(`MAX_NESTING`), which JSON.stringify could not write, is a `history_nested` record in its place.
They are kept and sent as pi's records are. What the page does not show of what the model reads: the
custom messages an extension adds without displaying them, and what an extension's context edit
replaced a message's content with.

`set_session_name` names the session (the server then asks pi for its state, which gives the name to
the row under the composer). A fork (`get_fork_messages`, then `fork` with one of their entry ids)
makes pi replace the session in the same child by a new file of `--session-dir` that holds the
conversation up to that message, and gives back its text, which the page puts in the composer. The
thread refuses it during a run, while a question waits, during a compaction (`FORK_DURING_A_RUN`,
`FORK_DURING_A_QUESTION`, `FORK_DURING_A_COMPACTION`), and while an agent it left in the background
may be at work, naming them (pi stops the session's agents); it then asks pi's state and refuses once
more when pi says it streams or compacts (a prompt's preflight compacts before its run starts), and a
second fork of the thread while one goes. The thread's state holds the agents an `agent` call's
updates or result say run in the background, or a `list_agents` result says run or wait (64 at
most, `MAX_BACKGROUND`, then that more may be), until a `stop_agent` call that names one ends
without an error, a `list_agents` result says it stopped or failed, the fork or the child's end; a
`stop_agent` call that ends in an error stops nothing seen, so an agent the package stops by itself
(idle for 20 minutes) counts until `list_agents` says so. A fork has 3 minutes (`LONGER_LIMITS`):
pi ends the session, then starts the new one. Whatever pi answered, error and late answer included,
the server then asks pi which file it holds (`followFork`): a child that does not say is stopped
(502); the same file, nothing changed; a file outside the folder, or a new file or a file before
whose header names another folder than the project, stops the thread (502); a new file another server
holds too. Otherwise the thread holds it from now on, for the other servers too, the file before is let
go and stays saved and listed, the thread's records become the new file's history followed by what
the new session said as it started (the records kept since the fork was sent, 64 at most), its
running calls, its preview, its queue and its agents go, and each of its pages is sent a snapshot, no
record of that history before it. Not reachable from the page: rewinding files, archiving a session.

The GUI is a consent channel: authenticated clients can submit prompts and answer permission
questions, including mode selection. Possession of access does not establish that a human
reads or approves the displayed question. A compromised authenticated page can automate or
falsify consent. Host/Origin checks, authentication, framing restrictions and the absence of
CORS permission keep unrelated websites out. A native local process can forge HTTP headers,
so loopback and Origin are not authentication; it still needs the code or key.

The host and its installed extensions remain trusted code, as with subagents. A process with
sufficient same-user access can steal the bootstrap code or authenticated state, inspect the
server or replace files. The handshake is evidence of the registered package, not a sandbox
against that process. The manifest covers the page and shared formatter, but verification
precedes loading: the existing same-user verification-to-load race remains, including assets
reread on HTTP requests. The directory lock prevents collection, not modification.
The printed address is private until a page has opened at it; the server's console holds
the address that opens the next page.

Tests run through `scripts/scratch.mjs`, with the worktree's devbox tools first on PATH:

```sh
node scripts/scratch.mjs node --test 'test/gui-*.test.ts'
node scripts/scratch.mjs node --test test/e2e/gui.e2e.ts test/e2e/gui-browser.e2e.ts
task check:standalone
task typecheck
task test
```

`test/gui-sessions.test.ts` holds the folder of sessions and its modes, its listing on forged files
(a link, a FIFO, a folder, a name that is no text and its homonym, another project's, 2 GB with a
name just past its head), its bounds at several counts (files, entries, time, the ends read for a
name), a lease on a listed, an opened and a resumed file, the handles, the history against pi's own
`SessionManager` on generated files, its compactions, summaries and nesting, and threads whose
scripted children resume, hold, swap and fork a session, two servers on one project, the thread
limit and a stop during a resumed thread's check; `test/startup.test.ts` the permission extension
told a GUI project; `test/e2e/gui.e2e.ts` resumes a session after a restart of the server, forks one
with real pi, stops one whose header was rewritten for another folder before its fork, runs nothing
in a pi told another project, and gives the judge of auto mode a user's turn a saved session holds.

`test/gui-page.test.ts` loads the page's modules in node as a browser loads them
(`test/fixtures/gui-page.ts`: `/x.js` is `gui/page/x.js`, each page a graph of modules of its own,
on a DOM double that throws on every HTML sink and records every element made and attribute
set), walks their import graph against `PAGE`, and reads their sources for what only `dom.js`
may do. The browser's cookies are a double there too (`cookieJar()`), a jar a test seeds and
reads and two pages may share, or a browser that refuses or ignores them.

The e2e suite uses the existing sandbox harness and scripted provider, an explicit child
environment and a temporary home. `gui-browser.e2e.ts` drives the host's headless Chromium
over the DevTools protocol (`SEPIA_BROWSER`, or the first of `google-chrome`,
`google-chrome-stable`, `chromium`, `chromium-browser` on the PATH; none is a failure), with a
profile, a home and a temporary folder of its own and no keyring. Its HTTP tests require loopback listeners and child pipes
permitted by the execution environment; a denied syscall is a failure, never a skipped test. Through a launcher that carries the package (the standalone binary), the children use the
run's data root (`XDG_DATA_HOME`), the proof is held against the package that launcher loads
(`packageUnderTest` of `test/pi-under-test.ts`), and the session of a child without this package
is skipped: such a launcher brings the package to every child it starts.

`gui-standalone.e2e.ts` starts `piStart(["self", "gui", ...])` itself, so it exercises the
carried server as well as the children. It is skipped only for a checkout launcher and is
mandatory in the standalone gate. Its disposable stores cover GC, tampering and carrier
replacement. Its reload test explicitly controls a real GUI child from the host through a
test-owned command; production HTTP still refuses reload. The older `gui.e2e.ts` sessions
import the checkout server even when their children use the binary.

## Across folders (wave L9-A): the contract

One server serves every folder the user added, and the page draws them in one panel (design B,
« triage d'abord »). The shape of every answer and stream record of that wave is data in
`test/fixtures/gui-l9a-api.ts`, held by `test/gui-l9a-api.test.ts`: the server's tests check
its answers with `check()` against those shapes, and the page's tests are fed the examples. A
field the contract does not have is refused, and a lot that needs one changes the fixture first.
The routes stay POST with a JSON body on the raw path, with no id or path in an address:
`/api/folders` (the folders, « Sans dossier », the home folder, the starting folder while it is
no group yet, the proposals, the old folders found once, a notice), `/api/folders/check` (one
typed path, made real and checked; `confirm` when it is the home folder),
`/api/folders/change`, `/api/folders/forget`, `/api/folders/proposal`, `/api/folders/migration`,
`/api/sessions` (the groups read, the groups past the budget, what a search searched),
`/api/sessions/pin`, `/api/sessions/measure` and `/api/sessions/delete` (a session « Sans
dossier » only), and `/api/new` (`{ folder }`, `{ private: true }` or `{ path, confirmed? }`).
The attention stream carries every folder's threads, with no path in an entry; it sends
`folders` on a change of structure alone, and `folder_activity` at most once a second a folder.
No route lists a directory. The plan is `/home/jo/.claude/plans/sepia-l9a.md`.
