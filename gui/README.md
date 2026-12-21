# Local GUI

Start the standalone binary from any folder (the folder a new session's draft starts in, until its
first session makes it a group); one interface runs for an agent directory ("Across folders", below):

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
the things the page keeps in the browser are its theme and its language, each in a cookie of
its own (below), no secret. The static assets are public, contain no private state and are the only paths
served as files. All other API requests are POST with JSON (`Content-Type` exactly
`application/json`, at most 256 000 characters, `BODY_LIMIT`; a command that carries images at
most `COMMAND_BODY_LIMIT`, that and the 3 MiB of base64 of a message's images and 256 characters
of their other fields, on `/api/command` alone), the exact Origin and Host, and the header
key. How far a command went is said by every answer of `/api/command` and every refusal of it and of
`/api/new` (`delivery`, `Stage` of `child.ts`): `refused` before pi's input was written (a new thread
refused keeps nothing), `answered` once pi's response to it was read (its refusal included), `unknown`
written and not answered (pi late, ended, or the server stopping meanwhile). A `send` of `/api/command`
(16 to 64 base64url characters, made by the page) names a send: the thread keeps the answers of its
latest 64 (`MAX_SENDS`), and a send named again gets the first one's answer, awaited while it goes, and
is never written to pi twice; one that was refused, or that pi refused, is forgotten, and named again is
written again. POST also makes browsers supply Origin for the streaming fetch. The
server sends newline-delimited JSON, with a snapshot before live events and a heartbeat.
No CORS permission is granted. The CSP permits scripts, styles and connections only from
this origin; all content from pi uses text sinks, including dialog titles and choices.
The page is ES modules served from that origin, each a route of `PAGE` in `server.ts` and
imported by its path (`/dom.js`): `app.js` wires the controls of `index.html`, `api.js` holds
the key and makes the requests, `threads.js` the attention stream it hands the panel, the selected
thread's stream and what is done with each record, a new session's draft and the thread its first
send makes (`openDraft`, `startThread`), the bar's crumb and its working folder, `attention.js` the
mark of a live thread (read from `triage.js`) and the browser's notifications, `composer.js` the
composer (its keys, the draft and the images of each thread, the first send of a new session's draft,
the sending), `mentions.js` the paths the composer offers after an `@`, `images.js` an
image made from the user's file on a canvas,
`sessions.js` the opening of a saved session, its renaming and the fork of one, `triage.js` and
`listing.js` the panel's model (pure: no markup, no request), `panel.js` the panel drawn from it,
`folders.js` the folder control of a draft and its popover, `keys.js` the table of the page's keys
(`SHORTCUTS`) and the keys the window hears first, `settings-modal.js` the settings (below, « The
settings, the page's keys and the opening »),
`transcript.js` the messages, the preview, the statuses, the turns and their digest, the groups of
ended reads, pi's queue and the way back to the end, `cards.js` a ledger line per tool call (its
state, its peek while it runs, the calls of a script nested under it, a row per agent of an `agent`
call), `kinds.js` what each kind of tool is called and which argument and measure its line shows,
`atelier.js` the right-hand column (the background agents and the commands that run, the tasks,
the changes, the context), the bar's run line and triage, the strip and the sheet of a narrow
window, `review.js` the change a permission
question asks to approve, drawn as a diff, and the changes of the session, `settings.js` the row under the
composer (the mode, the model, the thinking level, the context and its gauge, the cost;
folded behind « … » in a narrow window) and the
choice it opens, `fold.js` the folds and the one "Détails" toggle, `theme.js` the theme the page
is drawn in and the choice of its language, `i18n.js` the language the page speaks and the texts of
`index.html`, `words.js` the words of the page (`t()`, the plural forms, the numbers, sizes, costs and
dates by `Intl`), `en.js` and `fr.js` the catalogs (below, « The language »),
`markdown.js` the tree an answer's Markdown is read into, `prose.js` the drawing of that tree,
`bounds.js` the head of a message, the tail of a running output, pi's queue as it is shown, the
rows of the agents a call started and the bounds of a message's images, `dialogs.js` the question,
`controls.js` the buttons and the copy of a text, `text.js` the spelling of text, `said.js` what the
server and the desktop's proxy say, drawn in the page's words: the server cannot know the page's
language, so every text it makes reaches the page as a code with named parameters (`gui/said.ts`,
the closed list, held to `said.js`'s table by `test/gui-said.test.ts`), a refusal as `{ error:
<code>, params }` with its status, a field of an answer as `{ code, params }` (a thread's name, the
question about the home folder, the folders' notices); « Sans dossier » comes without a label and
an untitled thread with a `null` title, which the page names; what someone else wrote (a path, a
folder's name, a title, what pi or the system said) stays a parameter as it was written, and a code
the table does not hold is drawn « Erreur inconnue (code) ». Two files of the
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
draft, with its images, and its own last text.

Sending (`composer.js`, lot u2a-send). Each draft is an object — a thread's, the new session's, or a
thread gone's — with a revision of its text that every edit of its text moves (typed, a mention written,
a text an extension or a fork puts there, Up), whatever the text then says; its images are told apart by
identity. A send is bound to its draft and to that revision, one at a time a draft (Enter while it goes
says why); several drafts may each have one under way, a new session's first send included. Each send
has a name the page makes (16 random bytes, `send` of `/api/command`). What it came to is read from how
far the server says it went (`delivery`, below), never from a status or a text: taken — the images sent
leave the draft, and its text when the text was not edited since (else the composer says the field
changed meanwhile and leaves it); refused before pi read it, or refused by pi — not sent, nothing taken
out; written with no answer, no answer from the server, or none in the page's time — maybe sent, nothing
taken out, and the same text sent again goes under the same name, which the server answers without
writing it twice. The line under the field (`#send-state`) says a first send making its thread, a send
waiting past 10 s (`SEND_TIMES.late`, with its seconds), and what the last one came to; a failure on
screen is said on the error line too. Each step has its bound in the page (`SEND_TIMES.making` 90 s for
`/api/new`, `.command` 75 s for the prompt, past the server's own 60 s), after which the page stops
waiting and says so; the bound of a prompt does not run while the attention stream, open and heard in
the last 40 s (`ATTENTION_TIMES.believed`), says the thread's question waits. A draft the user could not
otherwise find is kept apart on the strip « Envois en suspens » above the field (`#aside`, shown only
when it holds one, the page's life, in memory): a thread's draft whose send is late or did not end well
(« Ouvrir », « Retirer » takes it off the strip and leaves it in its thread), a new session's draft
whose first send goes on, did not make its thread, or was set aside (« Reprendre » makes it the new
session's draft again and sets the one it replaces aside, nothing cleared), a thread gone's (its text to
copy, its images drawn to be seen and taken out, never sent); « Retirer » once no send of it goes.
`OPEN_SENDS` (8) bounds the drafts under way or kept apart together: past it a send is refused, saying
why, and nothing is ever dropped. pi's queue is shown read only from `queue_update`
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
a file or an address dragged or dropped anywhere else on the page is refused, on `dragenter` and
`dragover` alike and at the drop (the browser would open it in place of the page, which would lose
its key; WebKit follows an address where the event of the drag's last step, either of the two, was
not refused), and a file that is no image is said and left out. Addresses alone dropped on the
composer are refused and said (`DROPPED_ADDRESS` of `composer.js`): a link, or a file given by its
address alone, which the page cannot read (WebKitGTK gives a file of the file manager so, and hides
its address from `getData`). Each is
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

The header's Session menu groups Rename, Fork, Compact and End, with the current session name.
It closes on an action, a thread change, an outside click or Escape (which returns focus to its
summary); a new draft has no session menu. It remains available on narrow screens. The workshop
starts with empty panels folded and opens panels when they have content, unless the user has
explicitly opened or folded one. Empty activity, task and change badges and an unknown context
badge are omitted; nonempty badges still open their panel.

Attention across threads (`attention.js`, `triage.js`). A page follows every thread of every folder
on one stream, `POST /api/attention` (the key and the exact Host and Origin, as every route; 8 pages at
most, `MAX_PAGES`, the bound of a thread's pages too; a heartbeat every 15 s; cut, as a thread's stream
is, once 16 MB wait for it): a stream for each thread would take the six connections a browser opens to
one server, and its requests would wait behind them. It sends a snapshot of every thread and of the
folders (`{ type: "snapshot", threads, folders }`), then each thread made or changed (`{ type:
"thread", thread }`), each thread ended (`{ type: "gone", id }`), the folders on a change of their
structure alone (`{ type: "folders", folders }`: an add, a forget, a name, a pin of a folder or of a
session, a fold, a proposal made anew, the migration, a deletion, a folder found gone or back; a page
reads its listing again on it, which shows a session's pin), and a folder's last activity at most once a second a
folder (`{ type: "folder_activity", id, lastActivity }`, `FOLDER_ACTIVITY_MS`). A thread is `{ id,
name, folder, session, title, lastActivity, input, working, done, endedAt, exited, exitSeen, code,
signal }`, from the server's own state of it and never from what a model writes: its folder an id
(`private` for « Sans dossier »), its session the handle of the file it holds (which joins the live
thread to its saved row; none once its child ended), its title the server's (the name pi gives, else
the user's first message, else the listed title, else « Nouvelle session », `MAX_TITLE` characters at
most), no path; a question waits, a run goes (from `agent_start` to `agent_settled` or the child's
end), a run ended while no page streamed the thread (and when), its process ended and how, and whether
a page showed it since. `lastActivity` moves at `message_end`, `agent_start`, `agent_settled`,
`child_exit`, a dialog asked, an answer, and a change of model, level or name, never at each record. What is sent is a change of these,
not each record of the child, and nothing of a thread whose child has not proven itself. `done` is the
server's: set when a run settles while no page streams the thread, cleared when a page opens the
thread's stream; `exitSeen` is set when the child ends while a page streams the thread, or when a page
opens its stream after. So the marks outlive a reloaded page, which loses its key and what it held,
and the page sends no request of its own that the server would have to believe. A page whose tab is
hidden while it streams the thread counts as showing it: no mark, but a notification. A row draws a
live thread's sign and, in words beside its name, the first that holds of « arrêté » (with its status
or its signal), « question en attente », « en cours », « fini, non vu », « ouvert » (`stateOf`,
`wordsOf`); the colour is a second sign. « À traiter » (`triage()`) lists the threads that need the
user — a question, then a stopped thread no page showed since, then a run ended unseen, each kind the
longest waiting first —, and counts the running ones with the labels of their folders. The browser
shows a notification when a thread the page does not show (another thread is selected, or the tab is
hidden: `document.visibilityState`) asks a question, ends a run, or its process ends during a run: its
title is `sepia · `, the thread's name when it is one the server makes (`Fil N`), « un fil »
otherwise, then ` · ` and its folder's label when that label shows as itself and holds 80 characters
at most (`NOTIFIED_LABEL`), « un dossier » otherwise; its text one of three fixed sentences, its tag
the thread's id (a later notification of the thread takes the place of the one before, whichever page
made it); a thread the page is told of for the first time, by a snapshot or a change, notifies
nothing. A click on such a notification brings the page's window forward and selects its thread,
as a click on the desktop application's does (`notificationClicked` of `threads.js`, below, « The
opening »). The page asks the browser for the permission on a click of « Activer les notifications »
alone, never as it opens, and says on that button what the browser answered; the button stands in
the Notifications tab of the settings, which the desktop application's window does not have. The title of the tab
says nothing new. `/api/threads` stays, for other clients.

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

The language (`i18n.js`, `words.js`, `en.js`, `fr.js`). Every text the page draws is a key of the
catalogs: `en.js`, English, the base, holds every key; `fr.js` is a full translation, the same keys
with the same placeholders. One module per language: a translator reads and edits one language
whole, the page's static graph loads both (a module imported at run time is refused), and each is
pure data, frozen, holding no element and reaching nothing. `t(key, params)` of `words.js` draws a
key in the page's language: a placeholder `{name}` is given its parameter, a number written by
`Intl.NumberFormat` (the page passes a name that is a number, a thread's or an exit code, as a
text); a text that depends on a count is a set of forms by plural category (`one`, `other`, as
`Intl.PluralRules` of the language selects them on `count`; a category a set lacks, French's `many`
for the millions, takes `other`). A key no catalog holds is drawn as itself and remembered
(`missed()`), which a test fails on. A size is in binary units (`size()`: bytes, KiB, MiB with one
decimal), a cost in US dollars named by `Intl` (« 0,12 $US », « $0.12 »), a time, a day of the
week and a date by `Intl.DateTimeFormat` in the browser's time zone; a duration (« 2 min 05 ») is
the page's own compact form, a key per shape. What the server and the desktop's proxy say is a
code, drawn by `said.js` from the keys `said.<code>`, which `test/gui-said.test.ts` holds to the
server's list in both languages; the server's console draws the French ones (`french` of
`gui/said.ts`, and the server's own words are French, `useLanguage("fr")` there).

The language the page speaks is decided as it loads: `theme.js`, which `index.html` loads
first and lets nothing be drawn before it ran, imports `i18n.js` first, which reads the choice —
in the desktop application's window the one the application writes on the root (`data-language`,
with, for Système, the language the application resolved from the system, `data-language-system`,
since WebKitGTK's list of languages follows LC_ALL and LANG alone), in a browser its own cookie,
`sepia-language=<system|en|fr>` (the theme's cookie stays the theme's: two cookies, so that a value
of one that is no choice leaves the other as it was) —, resolves it by the browser's languages
(`pageLanguage()` of `language.js`: an explicit choice wins, else the first tag sepia speaks, else
English), says it on the root (`lang`, through `applyLanguage()` of `dom.js`), and draws every text
of `index.html` from its table `OF_THE_HTML` (an element's text or one of its attributes, by id:
`index.html` holds no words but « sepia », the names of two keys and « … »). Every module that draws
a text imports its words from `i18n.js`, so that the language is set before any of them asks; a
module the server's node loads too (`said.js`, `bounds.js`, `text.js`, `listing.js`, `triage.js`)
imports `words.js` by a relative specifier, and a test that imports one in node first imports
`test/fixtures/in-french.ts`. The selector « Système », « English », « Français » stands in the
Language tab of the settings. A choice is live: `speak()` of `i18n.js` says the new language on the
root and hands it to `useLanguage()` of `words.js`, which computes again every text a module keeps
(each one registered with `onLanguage()`: a module's texts are `let` bindings its importers read
live), then has each module draw anew what it shows (`onLanguageChange()`, every part drawn even
when one fails, the first failure then said): the static texts of `index.html` (the ones a module
owns, `DRAWN_BY_A_MODULE`, by their module), the line of the connection (`connectionSays()` of
`controls.js` keeps what computes it), the panel from its model, the draft's folder control and
its popover, the workshop, the row under the composer and a choice open under it (opened again by
what opened it, `keepPicker()`, what is typed in its fields kept), the composer's keys and button,
the list of paths after an @, the notifications' button, the question that waits (at once, by
`dialogs.js`), and the thread on screen, which is followed anew: its snapshot draws every record in
the new language and the transcript where the reader had it; until it comes, what the transcript
drew stays in the language it was drawn in. Whenever a thread's question is drawn anew (a change of
language, any snapshot of its stream), what is typed in it, as it stands then, is written back in
its field when the same question is drawn (`drawQuestionAnew()` of `dialogs.js`), and in no other
question. A refusal the page keeps (a confirmation, a deletion refused) is kept as the server said it
(`.said` of the error `api.js` throws) and drawn when shown; a draft's label and words are computed
when read. The page is never loaded again for a language, which would lose its key in a browser;
the choice is kept for the next load, by the browser in its cookie, by the application in its
window (the binding `SetLanguage`, and the root of the page it serves next), and what does not
keep it is said, in the language chosen; a part of the page that fails to draw itself anew keeps
neither the choice from being kept nor the rest from being drawn, and is said once the choice is
kept. The window is handed a theme or a language once the one chosen before was handed, failed or
not (`inTurn()` of `desktop.js`): the application may run two calls in either order, and the last
chosen is the one it keeps; a call the application never ends (its state file on a disk that stalls)
holds the ones after it. `test/gui-live.test.ts` reads every text the page shows
after a switch, both ways, and finds no word of the language left (`test/e2e/gui-browser.e2e.ts`
does the same in Chromium). A search across folders
sends the page's word for « Sans dossier » (`privateLabel`), which the server matches the query
against.

A text the page draws goes into the catalogs, in both languages, under a key named after its module
(`panel.…`, `html.…` for `index.html`): `test/gui-words.test.ts` holds the two catalogs to the same
keys and placeholders, every key a module names to the catalogs and every key of the catalogs to a
module, and reads the modules' texts for words outside the catalogs (a letter beyond ASCII, French
marks, two words, one capitalised word, a class list of `style.css` aside). It does not see a text
made of one lowercase word, nor a text built from pieces at run time. A text that names the
application's window, `self` or `frames` writes a letter as an escape, as the guard of
`test/gui-page.test.ts` reads every string of a module.

The theme (`theme.js`). The page's colours are the tokens of `style.css`, each written once as
`light-dark(<light>, <dark>)`: ivory paper and a soft golden accent, warm charcoal and a soft amber
accent; no rule writes a colour of its own. Which of the two is drawn is the page's
`color-scheme`: the system's by default (`light dark` on `:root`), `light` or `dark` when the page's
root holds `data-theme="light"` or `"dark"`. Three buttons of the settings' Appearance tab,
« Système », « Clair » and « Sombre », set it through `applyTheme()` of `dom.js` (the root takes that attribute alone,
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

Nothing starts pi until a thread is created. Each thread runs in its own folder (an added
folder, a typed path, or a private folder: "Across folders", below), which is its child's working
directory and `SEPIA_GUI_PROJECT`. The child starts offline and without MCP, its session saved in the
server's folder of sessions for that folder (below), in the permission mode a terminal session would start in: the one the user's configuration
gives (`defaultMode`, `default` when it says nothing). No flag sets the mode, so a thread is
never looser than that configuration; the page changes it only through the mode question. A thread
starts on the configured pi model and provider, which the row under the composer changes. This
version has no file pane or terminal, and lists no file of the project
(`@` offers the paths a thread already showed). The server keeps at most 16 threads
(`MAX_THREADS`), every folder together, those still proving themselves, their session or their
folder counted, streams a thread to at most 8 pages and the attention of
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

`startGui({ launch, cwd, env, packageRoot, port })` is the embedding entry point; it answers the
server with its `folders` (`gui/folders.ts`) and `propose(path)`, the entry of a launcher's line
(below). `secondServer` starts a server beside the one an agent directory has, for the tests that
prove a session open in one live thread of two servers; nothing else sets it. `launch` is a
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
each child, never in its own, and gives each child a copy of its own with the thread's folder as
`SEPIA_GUI_PROJECT` and the agent directory, resolved once at the start from the starting folder and
made real, as `PI_CODING_AGENT_DIR`: a relative one would name another directory in each folder.
`cwd` is the starting folder. Every `startGui(` of the tests names an `env` whose home and agent
directory are the test's own (`test/gui-server.test.ts` reads the tests for it).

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
`bash` and unknown commands are refused. The slash allowlist covers this
package's permission picker, bounded Ultracode controls and exact `/memory`.
**Session → Memory** opens the selected branch's citations without submitting
a draft. Memory requires an idle thread and a verified package command. It
rejects arguments, attachments and queuing. See [task memory](../docs/task-memory.md).
Arguments to the permission picker are refused too. `/mode acceptEdits` would otherwise loosen the
mode without asking. Responses to dialogs use a separate endpoint and must match the first
pending question, its method and one of its offered choices. Duplicate/stale answers fail. The
page's control that answers nothing (« Annuler ») reads unlike every choice of the question: where a
choice is named so, it says « Annuler sans répondre », numbered further where a choice reads so too.
Timeouts cancel questions; a disconnect does not. Reconnecting gets every pending question.
Notifications, statuses, widgets, titles and editor text are relayed without an answer; the
latest status and widget of each key are also held in the thread's state.

Saved sessions (`sessions.ts`, `sessions.js`, `panel.js`). pi saves each thread's session in a
folder the server chooses for the thread's folder: `<agent directory>/sepia/gui-sessions/<first 32
hex digits of the sha256 of the folder's real path>` for an added folder or a typed path, and
`gui-sessions/private` for every session « Sans dossier »; the agent directory being the one pi
reads in the server's environment (`PI_CODING_AGENT_DIR` as pi's `normalizePath` reads it: a leading
`~` the home, a `file://` URL the path it names, a relative one from the starting folder; or
`~/.pi/agent`), resolved once and made real. The server makes `gui-sessions` at its start and a
folder of sessions at its first use (`makeSessionFolder`): the agent directory and each folder below
it that is not there, with mode 0700, so that the transcripts, pasted images included, are the
user's alone; it refuses to start, or that folder's use (500), when one of them is a link, no folder,
or another user's. Every child is given
`--session-dir` with that folder, which pi puts before `PI_CODING_AGENT_SESSION_DIR` and the
project's `sessionDir` setting, and `--session` with the file it holds: for a new thread a new file
of the folder the server names in pi's own shape (the time, then a random UUID), which pi creates,
refusing one that stands there, at the thread's first message; for a resumed one the file opened.
So the server knows from a thread's start which file it holds (`ThreadChild.file`), and a fork,
which pi writes in `--session-dir`, lands in the folder too. No `--no-session` and no
`--session-id` (which makes pi open the header of every file of the folder, a pipe included). Each
child is also told its folder's real path (`SEPIA_GUI_PROJECT`, `ENV_GUI_PROJECT` of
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
waited for. A folder's listing (`SessionFolder.list`; `POST /api/sessions`, below) takes the
files by their `lstat` time, the most recent first, files changed at the same time by their names:
of each it reads its first 32 KiB (`HEAD_BYTES`: the header, the first message of the user's, a
name) and, when the file is longer, its end for the name given last, read backwards: 1 MiB of it
(`NAME_BYTES`) while the listing has read less than 64 MiB of ends (`NAME_BUDGET`), 8 KiB
(`TAIL_BYTES`) past that. A file whose end read holds no name and does not reach its head may hold
one in between: it is counted (`unsure`). Entries are read as pi reads them (a blank or malformed
line passed over, the first parsed line the header). A file is a session of the group when its
header is of type `session`, with an id of 1 to 256 characters, and its `cwd` is the folder's real
path exactly, as pi writes it, or for « Sans dossier » a private folder by its shape
(`isPrivateFolder`: a name of the id's shape in the real `gui-private`); any other entry is counted
as ignored. It reads the files it is asked to (`reads`: 200 at most for a folder alone, `MAX_LISTED`,
or for a search 500, `MAX_SEARCHED`) and keeps those whose title holds the search whatever its case,
200 sessions at most, the group's pinned files whatever their age, and stops after 2 s
(`LISTING_MS`), yielding to the server every 16 files and every 64 entries and giving up once the
server stops; the files not read are counted (`unread`, and `more` for « Afficher N de plus »). A
group's listing is `{ folder, sessions, more, unread, ignored, unlooked, unsure }`, a session `{
handle, title, named, modified, created, folder, pinned, thread? }`: its title is the name it was
last given (`session_info`, a cleared one none) or its first message of the user's, on one line, 200
characters at most (`MAX_TITLE`), and `thread` the live thread of this server that holds it. A handle
is an HMAC-SHA256 of the folder of sessions and the file's name under a secret the server draws at
its start (`Handles`, one map for every folder), kept with the folder and the name it stands for once
a listing gave it (the last 10 000, `MAX_HANDLES`): no path and no id reach a page, the same file
name in two folders has two handles, a handle another server made, one of no file, or one of a folder
taken out of the list opens nothing (404).

`POST /api/open` (`{ handle }`) finds the file its handle names, looked at again with `lstat`, and
refuses (409) while a live thread holds it, starting ones included, so that two pages that open it at
once get one thread, while any thread of the server forks (pi writes a fork's file before it
answers), and while another program holds the file under a lease; refuses a file gone (404), past
256 MiB (`MAX_SESSION_BYTES`, 413: pi reads a session whole), one whose first parsed line is no
header (422), and one whose header names another folder than its group's (409: pi would run the
session there); the folder of an added group is looked at first (409 when it no longer stands at its
path), and a private folder that is gone is made again, empty, under the same name. A session file a thread holds is held for the other servers of the user's too
(`holdSession`): a unix socket in `<agent directory>/sepia/holds`, named `session-<sha256 of the
file's path under the agent directory>`, taken before the child starts and let go when the child ends;
another server's open of it is refused (409, `HELD_BY_ANOTHER_SERVER`). The holds are not names of
the abstract namespace, which `/proc/net/unix` lists to every user and which any user may bind first.
The folder is made 0700, opened with no link followed and checked on its descriptor (the user's, open to
nobody else), and every bind, connect and removal goes through `/proc/self/fd/N/<name>`, which also
keeps the address under the 108 bytes a unix address holds. A bind is exclusive. A name that stands
is asked only under a second socket, `<name>.clean`, that one process binds at a time: a connection
taken means a live process holds it, and it is left; one refused (ECONNREFUSED) is a socket a killed
process left, removed and bound again before `<name>.clean` is let go. No inode is compared: ext4 gives
the next socket of the folder the inode of the one just removed, with the same times
(`test/gui-holds.test.ts`, eight holds in one process and six processes asking for one stale name at
once). A `<name>.clean` that refuses connections is removed once it has stood `STALE_CLEANING_MS` (2 s)
unchanged. Node takes no lock on a file (`flock`), and a lock file
would outlive a server that was killed. A thread counts against the 16 from its making until it is accepted or
refused, and the server stops the children of the ones not yet accepted when it stops. The thread
starts with the file, and once its child is proven asks pi for its state (`get_state`, on the server's
side alone): a child that says another session id than the header's, or another file, or does not
say, is refused (502); so is one whose file is no longer the one the server looked at (another device
or inode, or a header that no longer gives the same id and the thread's folder: `stillOpened`). A refused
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
(502); the same file, nothing changed; a file outside the thread's folder of sessions, or a new file
or a file before whose header names another folder than the thread's own, stops the thread (502); a new file another server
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
(a link, a FIFO, a folder, a name that is no text and its homonym, another folder's, 2 GB with a
name just past its head), its bounds at several counts (files, entries, time, the ends read for a
name), a lease on a listed, an opened and a resumed file, the handles, the history against pi's own
`SessionManager` on generated files, its compactions, summaries and nesting, and threads whose
scripted children resume, hold, swap and fork a session, two servers on one agent directory (the
test's `secondServer`), the thread
limit and a stop during a resumed thread's check; `test/startup.test.ts` the permission extension
told a GUI folder; `test/e2e/gui.e2e.ts` resumes a session after a restart of the server, forks one
with real pi, stops one whose header was rewritten for another folder before its fork, runs nothing
in a pi told another folder, and gives the judge of auto mode a user's turn a saved session holds.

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

## The settings, the page's keys and the opening (chantier UX, lot U2A)

The settings (`settings-modal.js`, in `index.html` as `#settings-modal`, its texts drawn by
`OF_THE_HTML`). A gear stands in the panel's foot in place of the theme's buttons and the
notifications' bell, and at the bottom of the rail of a middle-sized window; it, and Ctrl+, from
anywhere on the page (the composer included), opens a modal dialog (`role=dialog`, `aria-modal`,
titled by its heading) over the page. Its tabs are a vertical list (`role=tablist`,
`aria-orientation=vertical`, each a `role=tab` with its `role=tabpanel`, the tab shown alone
`aria-selected="true"` and in the tab order): Appearance (the theme's three buttons), Language (the
selector), Notifications (the button that asks the browser and says its answer; absent from the
desktop application's window, whose notifications are the application's), Keyboard shortcuts and
About. Providers & models comes with lot U3 (its routes: below, lot U3-0b). ↑ ↓ Début Fin on a tab move between the tabs (round the
list, the window's absent tab passed over), a click shows one; the settings open again on the tab
shown last. As they open the focus goes to the tab shown; Tab and Maj+Tab go round the close button,
the tab shown and its panel's controls that take the focus (a panel with none, or whose button is
disabled, is a stop of its own), from wherever the focus is; Échap, the close button and a click on
the backdrop itself close them, and the focus goes back to the element that held it when it can
still take it — in the document, not disabled, neither it nor a parent inert or hidden; where it
cannot (the page drew it anew meanwhile, a row of the panel the attention stream redrew; a thread gone
disabled the composer that held it), or where nothing held it, to the composer when it can take it,
else to the search, so that the focus never falls on nothing. While they are
open the three columns of the page are `inert` (`set(…, "inert")`: `aside` and `main` take it in
`dom.js`'s table), so that no click, focus or reader reaches the page behind, whatever the page draws
there meanwhile (a thread opened, a question asked, a draft whose field would take the focus). A
change of language draws them anew where they stand: open, on their tab, the focus where it was.

The Keyboard shortcuts tab draws `SHORTCUTS` of `keys.js`, the one table the page's keys are read
from: each shortcut has the keys it says and what it does (two keys of the catalogs), a `matches`
of a key event, and is heard by the window first (keys.js) or by the composer's field
(`heard: "composer"`, which `composer.js` asks through `isShortcut()`); the window's own (`where:
"desktop"`, Ctrl+N and Ctrl+Q) are said in the window alone. While the settings are open, the window
hears every key first: Ctrl+Q of the window still quits (asking first when a session works), Échap
closes them and does nothing else (no run is interrupted), Tab and the arrows are theirs, and any
other shortcut of the page — Ctrl+N, Ctrl+K, Ctrl+O, Alt+N, Alt+O, Alt+Maj+↓ ↑, F2, Maj+F10, Ctrl+,
— is taken and acts on nothing; a key pressed on an element behind them (the composer's ↑ or Entrée)
is taken too. A key of their own controls (Espace on a theme) goes on to it. A key held as they close
— Échap, Entrée on « Fermer » (the button's own activation closes them), any key held while a click
on their backdrop closes them — repeats its press once the focus is back in the page: every key whose
press the window heard while they were open (by its place, `event.code`, else its value) has its
repeated presses (`event.repeat`) taken and dropped once they are closed, and its release too, until
it is released — and so once they are open again before it is released (each key is kept with the
opening it was pressed in, `settingsOpening` of `settings-modal.js`: Échap held, the gear clicked, its
repeats do not close them again); a press anew of it is the user's, and a window that loses the focus
forgets every key held (`heldFromTheSettings` of `keys.js`). Since the window hears every key first and stops the ones
it takes, that holds for every listener of the page: the composer, the panel's tree, its search, the
folder's popover. A key released while they are open goes on to their control (Espace activates a
button on its release).

About asks `/api/about` once, when its tab is first shown with the page's key: the version and the
licence of this package's `package.json` and the version of pi's own manifest
(`node_modules/@earendil-works/pi-coding-agent/package.json` under the package root), each `null`
where it cannot be read, said « inconnue » / « unknown ». Each manifest is the regular file that
stands under its name, never one a link there leads to (`readRegularBytes(…, { follow: false })`: a
`package.json` that is a link is `null`); the folders on the way are followed as node follows them to
find a package (a `node_modules` that is a link, as in a work tree of this repository, a store of
linked packages). A route of its own rather than a field of
another answer: the versions belong to no folder nor key, are read only when asked, and the key's
trade is the desktop proxy's own in the window. It joins `ROUTES`, the contract
(`ABOUT` of `test/fixtures/gui-l9a-api.ts`) and the proxy's `routes.json`. The tab also says where the
notices of the works sepia carries are (`/usr/share/doc/sepia-code/copyright`, `debian/copyright`).

The opening (`openAtStart` of `threads.js`). At its first load only — not at a reconnection of the
attention stream, nor when a page that already has its key is given another address — once the page
knows the folders and has had its first look at the threads (the attention stream's first snapshot),
and only when nothing is shown yet and the user chose nothing but notifications, the page opens: a
session the user opened meanwhile (a row of the panel, a result of the search, even one whose
`/api/open` has not answered yet) stays on screen, and so does a notification's thread the user
clicked (in the window or in the browser) when the stream lists it; else the first
session of « À traiter » whose question waits is opened, so that its question is seen (the bar's pill
says it) rather than hidden behind a draft; else a new session's draft (`openingDraft` of `panel.js`)
in the folder the rule gives (`draftOf`: the folder the interface was started for, else the one used
last, else « Sans dossier »), changeable in the draft (Ctrl+O). On a first run the panel keeps saying
what a session's folder is beside that draft, until the user opens another. The draft takes the focus
only where no element holds it: a search typed during the start keeps it, and the settings, open
during it, keep theirs and their tab. The page keeps no selection across a reload (a browser's reload
loses the key; the window's asks the application for a code again and opens anew). The quick
switcher's Entrée opens the first session found, never the draft's own row.

The order of the user's choices (`choose`, `writing`, `stands` of `threads.js`). Every choice of what
the page shows takes a number when it starts: a click (a row, the rail, a result, « Nouvelle
session »), a key (Alt+Maj+↓ ↑, F2, Ctrl+N), a notification clicked, a draft's first send, which makes
a thread; and writing in the composer — text typed, an image pasted, dropped or brought by the window
that the composer takes — is a choice too, of what it shows (a file it refuses, no image taken, is
none): the images of a gesture are a writing once one of them joins the draft; while they are read,
choices made before that gesture cannot take the screen. A notification whose thread is listed
meanwhile waits, and is selected if no image joined (`provisionalWriting`). Later explicit choices are
free to change the screen, and completion of an older image gesture cannot supersede them. Native
image gestures take their order before waiting for the desktop bridge. A choice is applied (`select`, `openDraft`, every caller goes
through them) only while no later one was made, so that a choice that completes late or one the page
keeps never overrides a later choice of the user's. A saved session whose `/api/open` answers after
another choice is opened as a thread of its own, listed in the panel, not shown (F2 on it renames
nothing then). The thread a draft's first send makes (`/api/new`) is shown with the draft — what the
user wrote in it while it was made included, which stays once the prompt is sent — unless a later
choice was made meanwhile (a session opened, a notification clicked): it is then listed, not shown,
the prompt is sent to it all the same, and what the draft held besides the text and the images sent
is found in that thread's composer. If attention already listed the new thread and the user wrote
another draft there before `/api/new` answered, both drafts keep their identities. The draft already
in the thread keeps its slot; the original draft stays on the strip. « Ouvrir » of either alternate
draft swaps that exact draft into the thread's composer, keeping the displaced one on the strip.
Each send settles on its own draft, including its retry name, text revision and image identities;
when the thread disappears, all its drafts become copy-only. « Retirer » of an alternate draft
discards that draft alone. A draft's first send is bound to the draft it started from: that
draft becomes the thread's, and only from it are the text and the images sent taken once pi took them;
a new session's draft opened while it is being made is another draft, empty, which the send never
touches, whatever it holds, and the one being sent is kept apart on the strip. Where `/api/new` fails,
no prompt was sent: the draft stays the new session's when nothing took its place, else it stays on the
strip (« Reprendre »), never over another draft. The page's own choices as it opens (the waiting session, the draft) are applied only
while the user chose nothing but notifications.

A notification clicked whose thread the attention stream does not list yet (`notificationClicked`)
is kept with its number, the latest click replacing an earlier one, until a snapshot or a `thread`
record lists its thread, which is then selected unless a later choice was made — before the page's
first look or after it alike, and over what the page opened by itself in the meantime (the waiting
session or the draft of the opening, which take no number): the page opens as above meanwhile, rather
than on nothing, since a thread the server no longer lists may never be listed. A choice of the
user's made after the click (a session selected, a draft opened, a writing in the composer — in the
opening's draft or waiting session too) drops it, and so does a `gone` record of its thread.

A thread on screen that the attention stream says is gone — its `gone` record, or a snapshot that no
longer lists a thread the page was told of (a `gone` record lost while the stream was cut; a thread
the page made and the stream has not listed yet is not taken for gone) — is no longer followed: its
stream is stopped, the line under the bar says « Ce fil a été terminé ailleurs : il n’est plus
suivi. » (`threads.goneElsewhere`), and the page shows what it shows with nothing selected (its own
title, an empty transcript, no control of a thread), rather than a draft: nothing takes the composer
or the focus from under the user, and the line stays to say why. What the composer held there — its
text, its images — stays in it (`leftBehind` of `composer.js`), whose field then takes input so that
the text can be selected and copied (Ctrl+A, Ctrl+C) and an image removed; nothing sends it (Entrée
says why, Échap interrupts nothing), and the page never carries it into another draft or thread: a
new session's draft opened from there is empty, and selecting another thread keeps it on the strip, not in that thread. The line
says « Ce fil a été terminé ailleurs : ce que vous y aviez écrit reste dans le champ, à copier ; il
n’est envoyé nulle part, et reste dans « Envois en suspens » si vous quittez cet écran. »
(`threads.goneKept`); a send to that thread under way still settles there — taken, its text leaves the
field when it was not edited since — and the line is said again as it does. Leaving that screen keeps the
draft on the strip; the draft of a thread gone off screen (its `gone` record, a snapshot that no longer
lists it) or ended here with « Terminer » is kept there too when it holds anything. Where a send to that
thread had not been answered yet, or came back with no answer, the text may have reached it, and the
line says so rather than « not sent »: « Ce fil a été
terminé ailleurs pendant qu’un message partait vers lui, qui ne l’a peut-être pas atteint : ce qui
est dans le champ y reste, à copier ; il n’est envoyé nulle part. » (`threads.goneSending`).

## Providers: management and the settings wizard (chantier UX, lots U3-0b/U3-1)

The server manages the agent directory's providers on routes which need no thread (a first
provider is set up before any session), take the page's key, read their body by its exact fields
(`BODY_LIMIT`) and say every refusal as a code (`gui/said.ts`). They are in `ROUTES`, the census of
`test/gui-server.test.ts`, the contract (`PROVIDERS`, `CREDENTIAL_HELD`, `DISCOVERED`,
`PROVIDER_SAVED`, `PROVIDER_REMOVED` of `test/fixtures/gui-l9a-api.ts`) and the proxy's
`routes.json`. The settings' Providers & models tab uses these routes through `providers-panel.js`.

- `/api/providers` `{}`: what models.json defines (each provider's name, its address by its place,
  its protocol, where its key comes from — `env` with the variable's name, `stored`, `none`, or
  `other` for a literal key or a command, never shown — whether auth.json holds a key for it, and
  each model with what the file states of it: its context, reasoning, images and cost, `null` where
  the file states nothing, a cost unknown and never zero), pi's own providers (the ids of
  `DEFAULT_CLASSIFIERS`, held to pi's catalog by its test) with whether auth.json holds a credential
  for each (`null` where auth.json cannot be read; a key in the environment is not looked at), the
  revision of models.json, and `defaults`, the capabilities said where the user states none
  (pi's context of 128 000 tokens, no reasoning, no images).
- `/api/providers/credential` `{ key }`: the only route that takes a key. It answers an opaque handle
  (`Credentials` of `gui/providers.ts`); the key stays in the server's memory alone, for
  `CREDENTIAL_MS` (10 min) and `CREDENTIAL_USES` (8) uses, `MOST_CREDENTIALS` (4) at once, and is
  forgotten once a save took it (whatever the writer answered), once its time or uses are spent, and
  when the server stops. A body of another route that holds a key is no body of its (400).
- `/api/providers/discover` `{ baseUrl, api, handle?, keyInClear? }`: the models the endpoint lists
  (`discoverModels` of `extensions/shared/discovery.ts`, the one discovery, `/provider add`'s too),
  each with what the endpoint says of its context, reasoning and images (OpenAI's `data[].id`,
  OpenRouter's and vLLM's fields, Gemini's `models[]`), `null` where it says nothing; at most
  `MOST_MODELS` ids of `LONGEST_MODEL_ID` characters, the others counted (`hidden`, `tooLong`), and
  an id that holds 12 characters of the key in a row withheld and counted (`withheld`): an endpoint
  may echo what it is sent. 4 MiB and 15 s at most. A failure is a code with the endpoint by its
  place (`discovery.status`, `.redirect` — where it leads only when that holds no part of the key —,
  `.notJson`, `.unreachable` with the code of its cause, `.slow`, `.tooLarge`), never a word of the
  answer.
- `/api/providers/save` `{ id, revision, definition?, handle?, keyInClear? }`: through `saveProvider`,
  against the revision the page read (`providers.conflict`, 409, when models.json changed since). A
  definition states each model's context, reasoning and images (the page fills them from discovery or
  from `defaults`); a handle alone stores a key for a provider pi knows or models.json defines. The
  answer says the new revision, whether a provider was replaced, the writer's warnings (a
  subscription token sent elsewhere than Anthropic), and the threads (below).
- `/api/providers/remove` `{ id, revision, credential? }`: through `removeProvider`, its stored key
  with it where `credential` says so. With `credential: true`, a builtin account can be removed
  without adding a definition to models.json; its revision is still checked under the model lock.

The form offers known providers, or a custom OpenAI Chat/Responses, Anthropic Messages or Google
Gemini endpoint (including LiteLLM). It discovers models on request, or accepts their identifiers,
context, reasoning and image capabilities explicitly. Unknown prices remain unknown. Editing
capabilities preserves an existing model's prices only when its id, endpoint and protocol remain
the same. An existing literal/command key is never read back into a field: the form asks the user
to choose its replacement authentication. A pasted key lives in the password field until submitted,
then only in the credential route's bounded handle. The field is cleared after submission and when
settings close; changing provider clears it too. Discovery/save confirmation for public HTTP is an
explicit second action. Refreshing after a revision conflict keeps the non-secret form values.

The list offers edit and removal. Save, removal and sign-in show any threads which could not
refresh, so they can be restarted. The form exports `onProviderSaved` with only `{ provider, model? }`
for the profile editor; `provider-import` and `provider-profiles` are separate mounting slots.

### Sepia's own account connection

User-approved GUI sign-in uses pi 1.5.2's public `Models.login(provider, "oauth", interaction, options)`
with a fresh in-memory credential store and no environment/file credential lookup. It never drives
`/login` through RPC, spawns a terminal, or reads another tool's OAuth store. The provider performs
its own browser/device flow; the page shows a safe HTTP(S) link, a device code when supplied, and
the current choice or manual response field. The pinned prompt kinds and method ids are translated
to fixed `login.*` codes; upstream messages, option labels, errors and progress text are discarded.

- `/api/providers/catalog` `{}` returns builtin metadata, capabilities and known prices without
  discovery or credential resolution.
- `/api/providers/login/start` `{ provider, revision }` starts a builtin flow only if the revision
  still matches and the provider has no custom destination override.
- `/api/providers/login/state` `{ id }` returns status, expiry, safe event/prompt, thread refresh
  results and a fixed warning if refresh itself failed. It never returns a credential or response.
- `/api/providers/login/answer` `{ id, prompt, value }` answers only the current numbered prompt;
  choices must be offered ids and text is bounded to 8192 characters. Only this dedicated route
  receives the temporary authorization response.
- `/api/providers/login/cancel` `{ id }` aborts a pending flow, including its provider callback.

All routes require the page key and exact request fields. `ProviderLogins` retains at most four
flows for ten minutes, permits one pending flow per provider, cancels on expiry/server close, and
the page cancels when settings close—even when the start response arrives late. A callback that wins
over a manual prompt aborts only that prompt. A credential returned after cancellation is not saved.
After persistence, cancelling does not falsely claim the saved account was removed.

Only `saveOAuthCredential`, in the existing provider writer, persists a returned OAuth credential.
It locks models.json, checks revision and absence of an override again, then updates auth.json under
pi's lock, with the cancellation check immediately before replacement. The UUID in
`<agent>/sepia/login-device.json` is a non-secret installation identity required by ChatGPT login;
it is unique to Sepia and is not borrowed from another tool. OAuth tokens obtained here belong to
Sepia and may be refreshed by pi. A pasted Anthropic `claude setup-token` stays a literal `api_key`,
never a copied OAuth refresh state: pi 1.5.2's Anthropic transport recognizes `sk-ant-oat` and uses
the token appropriately.

`test/gui-provider-login.test.ts`, `test/gui-provider-login-server.test.ts` and
`test/gui-provider-panel.test.ts` exercise the real writer, server routes and page modules with
synthetic providers only, including cancellation, stale prompts/revisions, count/size/time bounds,
HTTP confirmation, secret canaries, refresh failures and closing during an in-flight start. No real
account login is used in development checks. `test/mutations-u3-1.mjs` pairs their guards with defects.

The destination (`extensions/shared/destination.ts`), one policy for discovery and for the address a
save writes. The machine and the LAN are allowed on purpose (a local LiteLLM, an Ollama): 127/8,
::1, 10/8, 172.16/12, 192.168/16, 100.64/10, fc00::/7. Refused: link-local (169.254/16, where the
clouds keep 169.254.169.254, and fe80::/10), the metadata addresses outside it (fd00:ec2::254,
100.100.100.200), 0/8 and `::`, multicast, 240/4 and broadcast, 192.0.0/24, fec0::/10; an IPv6
address that carries an IPv4 one (mapped, compatible, NAT64, 6to4, Teredo) is judged by it; IPv4 in
decimal, octal or hexadecimal is read as the URL parser reads it. A name is resolved once, every
address judged (one refused among them refuses it), and the request sent to the first (`pinnedRequest`:
the connection's lookup answers that address, the name kept for Host and for TLS's server name): a
name that changes its answer afterwards (DNS rebinding) is not resolved again. No redirect is
followed. A key in clear (http) to an address beyond the machine and the LAN is refused with
`destination.keyInClear` (428) until the body says `keyInClear: true`, which the page sends once the
user confirmed; the same holds for a save whose definition takes a key, or a key alone for a provider
whose address models.json holds. pi itself reaches a saved address later by its own resolution: the
pinning holds for the server's requests, not for pi's.

Secrets end to end. A key is in no answer, no refusal, no record of a stream, no line of the server's
console and no file but auth.json; `test/gui-providers.test.ts` posts a canary key to an endpoint
that echoes it in an error's body, in headers (a redirect's `Location` among them) and in model ids,
and looks for any 12 of its characters in a row in every answer, both streams, the console and every
file of the agent directory but auth.json; `test/e2e/gui.e2e.ts` does the same with a real pi, its
session file included.

The threads learn the change. After a save or a removal the server sends every live thread's pi this
package's refresh command (`REFRESH_COMMAND`, `sepia-models`, registered by `extensions/providers.ts`)
as a prompt of its own (`refreshModels` of `child.ts`, `REFRESH_MS` 10 s), never through
`/api/command`, which refuses the internal refresh command. pi runs an extension command
as soon as the prompt comes, during a run too, and answers it `handled` once the command returned; it
writes a failure as an `extension_error` record before that answer. The command is sent only to a
child whose proof listed it from this package's `extensions/providers.ts` (`refreshCommandOf`): pi
would hand an unknown slash to the model. The answer's `threads` says how many read their models again
and each that did not, with why (`models.refreshFailed`, `.refreshLate`, `.refreshNoCommand`,
`.refreshEnded`): the page offers it a restart (U3-1). A thread that did read them has its state asked again. A thread whose child is still being proven
when the change lands is not told: one that read models.json before it holds the old list until it
is restarted.

## Across folders (wave L9-A)

One server serves every folder the user added, and the page draws them in one panel (design B,
« triage d'abord »). The plan is `/home/jo/.claude/plans/sepia-l9a.md`.

**The contract.** The shape of every answer and stream record of the wave is data in
`test/fixtures/gui-l9a-api.ts`, held by `test/gui-l9a-api.test.ts`: the server's tests check its
answers with `check()` against those shapes, and the page's tests are fed the examples. A field the
contract does not have is refused, and a change that needs one changes the fixture first. The routes
stay POST with a JSON body on the raw path, with no id or path in an address:
`/api/folders` (the folders, « Sans dossier », the home folder, the starting folder while it is no
group yet, the proposals, the old folders found once, a notice), `/api/folders/check` (one typed path,
made real and checked; `confirm` when it is the home folder), `/api/folders/change` (exactly one of
`name`, `pinned`, `order`, `folded`), `/api/folders/forget`, `/api/folders/proposal`,
`/api/folders/migration` (`{ add: [id…] }`, `{ all: true }` or `{ ignore: true }`), `/api/sessions`
(`{ query?, folder?, limit? }`: the groups read, the groups past the budget, what a search searched),
`/api/sessions/pin`, `/api/sessions/measure` and `/api/sessions/delete` (a session « Sans dossier »
only), and `/api/new` (`{ folder }`, `{ private: true }` or `{ path, confirmed? }`; `{}` is refused).
`/api/new`, `/api/folders/proposal` and `/api/folders/migration` answer 428 with the home folder's
question until they are sent `confirmed`. `/api/events`' snapshot gains the
thread's `folder` (`{ id, label, path, private }`), its `session` handle and its `title`.
`ROUTES` of `server.ts` is the closed list of exact paths: an address that is none of them is answered
404 before its body is read. `test/gui-server.test.ts` holds every word `route` of the source to a
form it knows (`route === "…"` of a member of `ROUTES`, the one `startsWith("/api/")`, the gate, the
page's map),
every member to its branch, and the methods of `folders` the server calls to a list, none of which
hands the page what a directory holds: the server's source lists nothing (`readdir`, `opendir`,
`folderEntries` are absent from it), and the measure and the deletion, which read the private folder
and `gui-sessions/private`, give back counts and `kept` alone.

**One server per agent directory** (`holdServer` of `sessions.ts`). The server holds the socket
`server` of `<agent directory>/sepia/holds`, as each session holds its own (`holdSession`, above): a
folder of the user's alone, which another user cannot enter to take the name first, and which every
path to the agent directory reaches. A folder of holds open to others, a link in its place or a file
in the place of a name refuses the start. The agent directory is taken by its real path: a link to it names the same server
(`test/gui-lifecycle.test.ts`). A second server throws « Une interface sepia tourne déjà pour ce
dossier d’agent (…) : une seule par dossier d’agent. Ajoutez-y ce dossier depuis sa page (« Dossier » →
tapez …), ou quittez-la d’abord. », which `server.ts` ends with 1. The carrier takes a lock of its
own before (`carrier/gui.go`, below).

**The folders** (`gui/folders.ts`, the only reader and writer of `<agent directory>/sepia/
gui-folders.json`; no HTTP: an error is a `GuiError` with its status and its code, and a notice or
a question a said text of `gui/said.ts`). Schema
version 1: `{ version, folders: [{ id, path, name, pinned, order, folded, added, lastActivity, lastUsed
}], private: { pinned, order, folded, lastActivity, lastUsed }, pinnedSessions: [{ folder, file }],
migrated }`. Read once, at the start, through `readRegularBytes` (no link followed, `FOLDERS_BYTES` =
3 MiB, under `withNoLeaseWait`); every field checked and bounded (`MAX_FOLDERS` 256, `MAX_PATH` 4096
bytes, `MAX_FOLDER_NAME` 80 characters, `MAX_PINNED_SESSIONS` 64), an entry with a wrong field dropped
and counted, an unknown field not kept. A file that is no JSON, or not of this schema, is set aside
under `gui-folders.json.illisible-<time>`; one that cannot be read (a link, a pipe, too large, held,
unreadable) is left and never written while the server runs; one of a newer version is read and
never written; each is said on the console and in the answer's `notice`, one text per cause (a write
that failed is one cause, said once, and no longer said once a write succeeds). Nothing is written before
the first change: the starting folder is kept in memory (`start`), the draft's default, until its
first session makes it a group. A write is atomic (a draft `gui-folders.json.<pid>.<uuid>.tmp` made
`wx`, 0600, written whole and synced, then renamed), synchronous, a change at once and the times of
activity and use within `COALESCE_MS` (5 s), what waits written at the server's close. Ids are the
server's (`f_`, `p_`, `m_` and 22 characters of base64url). A path is kept real and looked at again
with no call that blocks (`stillThere`, `LOOK_MS` 2 s, `exists` null when the look did not end):
at `/api/folders`, when a page subscribes, and before a new session there (409 when it is gone, or
leads elsewhere by a link). `check()` takes a typed path of `MAX_PATH` bytes at most, no control
character, absolute (`~` and `~/` are the server's `HOME`; `~user` is refused), made real by the
kernel, a folder that is readable and enterable, refused (`refusal`, the one judge of the check, the
file read, the old folders and `addReal`) when it is one of sepia's own (the agent directory and the
data root, as written and as real, what they hold, and every folder that holds one of them but the
home folder, which is asked about) or too wide (`/`, `/bin`, `/boot`, `/dev`, `/etc`, `/lib*`,
`/proc`, `/run`, `/sbin`, `/sys`, `/usr`, `/usr/bin`, `/usr/sbin`, `/usr/lib*`, `/var`, and every
folder that holds the home folder), and answers the real path, its label, the id of the folder it
already is, and the question for the home folder; it lists nothing. `addReal()` adds a folder by the
real path a check gave (a typed path's, a proposal's, an old folder's), never resolved again: judged
again, and 409 `gone` unless `stillThere` says it still stands at that path; once, whatever adds it
at the same time. `add()` is `check()` then `addReal()`. `usable()` answers 404 for a folder taken out
of the list during its look. `forget()` refuses (409) while a thread,
pending or accepted, works in the folder, deletes nothing, unpins its sessions, and the server forgets
the handles of its sessions. Proposals (`propose()`: the launcher's lines) are checked as a typed path,
kept in memory, `MAX_PROPOSALS` (8) at most, the oldest going, one already added or the starting
folder never proposed. The old per-project folders (`gui-sessions/<digest>`) are scanned once while
`migrated` is not set: `MAX_MIGRATION` (256) entries, each folder's newest session among its first
`MIGRATION_ENTRIES` (1000), kept when its header names a folder whose digest is the folder's name,
that stands, that may serve a session and is not added; offered, never added, since a header is a
file an agent may have written; `migrated` is written after « Tout ajouter » or « Ignorer » alone.

**« Sans dossier ».** A private folder is `<data root>/gui-private/<22 base64url>`, the data root
being `${XDG_DATA_HOME:-$HOME/.local/share}/sepia` as `carrier/environment.go` reads it (a relative
`XDG_DATA_HOME` is refused), for a checkout as for the binary: outside the agent directory, whose
every write is a protected path. It is made by the server alone, at `/api/new { private: true }`:
`gui-private` by `makeSessionFolder`'s walk (each folder the user's, 0700, no link), then `mkdirSync`
0700 without `recursive`; the page never sends an id or a path. Whether a session's `cwd` is one is a
matter of shape alone (`isPrivateFolder`: its parent the real `gui-private`, its name of the id's
shape), which decides the listing, the open and the checks; `/api/open` makes a folder that is gone
again, under the same name; a thread refused before its child is accepted gives back its folder by
`rmdir`, never recursive. The sessions of every private folder are in `gui-sessions/private`.

**The deletion** (`gui/private-removal.ts`). `/api/sessions/measure` and `/api/sessions/delete` take a
handle of « Sans dossier » alone (400 « Seule une session sans dossier se supprime ici. »: its file in
`gui-sessions/private`, its header naming a private folder by its shape). The deletion is refused
while a thread of this server holds the session or any thread forks (409 `DELETE_WHILE_OPEN`), and
takes the session's `holdSession` first and keeps it to its end (409 `HELD_BY_ANOTHER_SERVER` when
another server holds it); the header is read under that hold. It is sent `{ handle, kept }`, `kept`
what the page's confirmation said of the private folder: when the decision under the hold is the
other one (another session that named the folder went, a thread that worked there ended), nothing
is removed (409 `ERRORS.deletionChanged`, `drawn` of `deletePrivate`), and the page measures again
and draws the confirmation anew. A file the server deletes is in `deleting` to the end: an open, a
measure or a deletion of it meanwhile is 409 `BEING_DELETED`. The private folder is kept (`kept`, in the measure and the deletion, the
session file alone unlinked) while a thread whose child has not ended, pending or accepted, works in
it, or while another file of `gui-sessions/private` names it in its header (a fork works in the
folder of the session it forked from), one whose header cannot be read included
(`headerFolderOf`), and past `MAX_SHARING_LOOK` (10 000) entries of that folder: the folder goes
with the last session that names it. A folder kept with no session left stays on disk: a fork's
that pi never wrote, or two sessions of one folder deleted at the same moment, each seeing the other. Otherwise it removes the private folder, then the session file, then its pin,
whose write failing is a notice (cause `write`), not a failure: what went is answered 200. On the
model of `scripts/scratch.mjs`, which stays apart: the real `gui-private` is held by a descriptor that
opens nothing (`holdFolder` of `extensions/shared/regular-file.ts`: `O_PATH | O_NOFOLLOW |
O_DIRECTORY`, so a link in its place is refused), checked to be the user's, and the private folder is
held from it the same way; every folder below is entered only as the folder it is, from the
descriptor of its parent, through `/proc/self/fd/N/<name>`, names as bytes; a link or a file is
unlinked as the entry it is, never followed; a folder is opened to its owner (0700) before it is
listed; a mount point listed below the private folder (`/proc/self/mountinfo`) or a folder of another
device met on the way, more than 64 levels (`MAX_DEPTH`), more than `MAX_REMOVED` (1 000 000)
entries looked at, the server's stop, an entry that cannot be opened or removed, or another folder
put in the place of the private folder, stops it, and the 409 says what is left (`RemovalStopped`);
the session file is unlinked from the descriptor of `gui-sessions/private`, a regular file only. A
deletion that stops in the folder leaves the session listed. `measurePrivate` counts the same tree,
`MAX_MEASURED` (10 000) entries at most (`bounded` past it). Neither blocks the server: each folder
is read through `opendir`, a few entries at a time (the deletion `BATCH`, 1024, then the folder read
again), never listed whole, and the server runs between every `ENTRIES_PER_YIELD` (256) entries,
every descriptor held meanwhile.

**The sessions of every folder** (`listAcross`, `SessionFolder` of `sessions.ts`). `/api/sessions`
without `folder` reads the groups in the panel's order (pinned by `order`, then by last activity,
« Sans dossier » last) under one shared budget (`budget()`): `PER_FOLDER` (5) sessions of each group
and its pinned ones, a folded group its pinned ones alone, `MAX_TOTAL_READ` (400) heads,
`MAX_TOTAL_ENTRIES` (50 000) entries, each folder still `MAX_ENTRIES` (10 000), `LISTING_MS` for every
folder together and `NAME_BUDGET` shared; a group not begun once the budget is spent is `skipped`. A
search reads the titles of `MAX_SEARCHED` (500) files a group and `MAX_TOTAL_SEARCHED` (2000) in all,
and a group whose label holds the search lists its first `PER_FOLDER` sessions; `searched` says the
query, the titles searched, those not searched, and that folder names were searched. With `folder`
and `limit` (1 to `MAX_LISTED`) one group is read alone, with its own bounds (« Afficher N de plus »).
Each group's four counts of what was not read stay (`unread`, `ignored`, `unlooked`, `unsure`).

**The threads.** A thread has its folder (`{ key, path, private, sessions }`): its child's working
directory, `SEPIA_GUI_PROJECT` and `--session-dir`, and the agent directory as `PI_CODING_AGENT_DIR`.
`heldSession`, `followFork` and `/api/open` hold the thread's own folder, never any folder the server
knows. A typed path's thread works there before the folder is added: the folder is added once the
thread is accepted, and a refused thread adds nothing. `/api/new` and `/api/open` count a thread from
the moment its folder is being chosen (`choosing`), so that a look at the disk does not let a
seventeenth through. `holder()` walks every thread of every folder: a file is open in one live
thread of the server.

**The launchers** (`gui/launch.ts`, `carrier/gui.go`, `carrier/launch.go`). `launchOptions` takes the
lone internal word `--launched`, with which the launcher starts the server; the server then reads its
standard input (`readLauncherLines`): lines `dossier\t<absolute path>\n` of `MAX_LAUNCHER_LINE` (4110)
bytes at most, strict UTF-8, each a `propose()` made in order, one per turn of the event loop, anything
else said by a fixed text (« ligne du lanceur ignorée », « dossier proposé par le lanceur refusé »,
« lignes du lanceur laissées : trop de dossiers en attente »), never the line. While a proposal is made
the input is not read, so a writer waits on the pipe; of a piece already read, `MAX_WAITING_LINES` (8)
lines wait and the rest are dropped. Each notice is said at once, then at most once per
`LAUNCHER_NOTICE_MS` (10 s) with a count (« … (N de plus) »); the reader's stop drops what waits,
starts no proposal, and says the counts left. `sepia self gui` takes a flock on
`<XDG_RUNTIME_DIR>/sepia/gui-<sha256 of the agent directory's real path>/lock` (`<data
root>/run/gui-…` without `XDG_RUNTIME_DIR`) before it touches the store, keeps it across its exec into
the server, and is its one writer (`pid\nagent\n` at offset 0); a second start in the same folder of
locks ends with 1. One started under another `XDG_RUNTIME_DIR` (or data root) for the same agent
directory takes a lock of its own, verifies and holds the store, and starts the server, which then ends
with 1 on the server's own hold. The agent directory is read as the server reads it (`agentAsWritten`
of `carrier/instance`, held against `agentDirectoryOf` run by node in `carrier/instance/agent_test.go`). The lock, the journal and
`last-project` are refused, and left as they are, when they are not a regular file of the user's alone
under one name (a hard link, a mode open to others). `self quit` signals only what a held lock names:
a lock nobody holds is said « déjà terminé ». `self launch` takes the same lock first and hands it to the `self gui --launched` it
starts as descriptor 3 (`SEPIA_GUI_LOCK_FD=3`, checked by device and inode, dropped before the exec),
with a pipe on its input; a second shortcut writes `open\t<folder>\n` (or `open\n`, its picker
cancelled) to the instance's reopen socket, which takes the user's own connection alone
(`SO_PEERCRED`), reads 4110 bytes at most within 1 s, answers « demande inconnue » or « dossier
refusé » for anything but its grammar and an absolute path made real of the shape the server takes
(UTF-8, no control character), and writes the real path as a line to the server's input; the folder
is said nowhere else. The comments at the head of
`carrier/gui.go` and `carrier/launch.go` say the rest.

**Tests.** `test/gui-folders.test.ts` (the file of folders at its bounds, forged files, a typed path,
the folders added, proposed and found, the private folders, the deletion — a link planted inside to a
folder outside, a folder swapped for a link during the walk, a mount made during it through
`test/fixtures/remove-private.ts` under `unshare -rm` —, the server's id); `test/gui-sessions.test.ts`
(threads across folders: four threads in four folders and their argv, working directory and agent
directory; the routes of the folders; a launcher's line; a listing of every folder at its bounds);
`test/gui-attention.test.ts` (the entry's exact keys, no path, `exitSeen`, `folders` reaching a second
page, a snapshot of `MAX_FOLDERS` folders of `MAX_PATH` bytes under a page's cut, a stream bounded over
100 messages, a look at the folders that does not end); `test/gui-lifecycle.test.ts` (one server per agent directory); `test/gui-limits.test.ts`
(a snapshot with a 4095-byte path and a 200-character title); `test/gui-panel-model.test.ts` (the
model of `listing.js` and `triage.js` on the contract's examples); `test/gui-panel.test.ts` (the panel
drawn: triage, groups, menus, the tree's tab stop, keys, the draft, the popover, the deletion, the
proposals, the search); `test/gui-launch.test.ts` (`--launched` and the launcher's lines);
`test/shipped-defaults.test.ts` (no line or tool of the agent's writes `gui-folders.json`, its drafts
or into `sepia/holds/`, in the five modes, from a checkout and from a store); `test/e2e/gui.e2e.ts` (two
folders and « Sans dossier » writing unasked in acceptEdits, a session of a folder resumed there after
a restart, a fork that stays in its folder); `test/e2e/gui-browser.e2e.ts` (the panel in Chromium at
1440, 900 and 420 in both schemes, a draft's first send, a typed path refused then taken, a proposal,
rename, pin and fold agreed by two pages, the keys); `test/e2e/gui-standalone.e2e.ts` (a second `self
gui` refused before the store, the starting folder offered, a second shortcut's folder proposed and
`self quit`). The mutations are `test/mutations-gui-l9a-server.mjs`, `-page.mjs`, `-panel.mjs` and
`-launch.mjs`, imported by `test/mutations-gui.mjs`, and the deny ones in `test/mutations.mjs`. A
mutation of code that removes (`private-removal.ts`, `holdFolder`, the private folders of
`folders.ts`) is run only in a confinement — bwrap, the file system read-only but a copy of the tree,
an empty home, a private `/tmp`, no network, a process namespace of its own —, on that copy; a battery
on the merged tree leaves those mutations out.

## The desktop (wave L9-B)

`sepia-desktop` shows this page in a window of its own (Wails v2, the page in the main frame at
`wails://wails/`, behind a proxy of the desktop's). The plan is `/home/jo/.claude/plans/sepia-l9b.md`
and the decision `docs/adr/0002-desktop-application.md`; this section says what the server, the carrier
and the page share with it.

**The shared instance code** (`carrier/instance`, imported by the carrier and the desktop, moved out
of the carrier's `package main`, never copied). It holds the data root and the agent directory
(`DataRoot`, `OwnAgentDirectory`, `RealAgent`), the folder of the user's interface and its lock
(`GuiFolder`, `TakeLock`, `OpenPrivate`, `GuiLockVariable` and `GuiLockDescriptor`: the lock is handed to
`self gui` as descriptor 3 with `SEPIA_GUI_LOCK_FD=3`), the reading of the server's output
(`ServerOutput`: the journal with every code cut by `Redacted`, the latest one-time address in memory
alone, `CurrentAddress.Clear` once its server ended), the socket of reopening (`ListenForReopens`,
`ServeReopens`, `AnswerReopen`, `AskedFolder`, `LauncherLines`) and `OpenAddress`. The desktop is a
supervisor as `self launch` is: it takes the lock, hands it to the server it starts, answers the
socket, and keeps the lock while it starts a server and once one ended.

**The socket of reopening** (`<instance folder>/reopen`, 0600, bound before the server starts). It
answers the user's own processes alone (`SO_PEERCRED`), reads 4110 bytes at most within 1 s, and
answers a fixed text, never the folder nor the address. A request is one of:

| Request | The browser launcher (`self launch`) | The desktop |
|---|---|---|
| `open\n`, `open\t<abs>\n` | the folder to the server's input, then the latest address opened in the browser, `ok` | the same (`instance.OpenLatest`): a browser page on the desktop's server |
| `window\n`, `window\t<abs>\n` | « pas de fenêtre » (`instance.NoWindow`), before the folder is looked at | the folder to the server's input, the window raised, `ok` |
| `quit\n` | « demande inconnue »: its lock is never held without a live server | in any state: stops its server if it has one, lets go of the lock, answers `ok`, then ends with 0 |

A second desktop asks a bare `window` first: its answer alone says who holds the lock (`ok`, a
desktop; anything else, D1), since what is answered of a folder (« dossier refusé », a folder not
handed on) says nothing of who answers; the folders of its command line that are folders follow, one
request each.

A supervisor is an `instance.Supervisor` (`Lines`, and a handler per word: `Open`, `Window`,
`Quit`); a word without its handler is refused before its folder is looked at. A folder is checked by
`AskedFolder` (absolute, made real, UTF-8, no control character, 4096 bytes at most) and handed to the
server as a line `dossier\t<real path>\n`, a proposal the page's click alone adds. `sepia self quit`
sends `quit` where a lock is held and names no live server of the user's — no pid yet, a pid that ended,
one that is no interface or another user's: the desktop between two servers —; a live server is still
ended by SIGTERM, and the desktop sees its 143 and ends.

**`sepia self gui --desktop`.** The internal word the desktop starts the server with: as
`--launched`, a free port and the launcher's lines read on the standard input; and no starting folder
(`launchOptions` answers `start: false`, `startGui({ start: false })`, `Folders.open` without `start`),
so the draft takes the folder used last, else « Sans dossier ». The working directory then decides the
agent directory alone, when `PI_CODING_AGENT_DIR` is relative. The carrier takes the word alone after
`gui` (`guiDesktop`), and refuses it beside `--port`, beside `--launched` or twice; so does
`launchOptions` beside `--launched` or twice. A second `self gui` while the desktop holds the lock is
refused with 1, and says the interface may be in the browser, a terminal or the desktop application.

**`atWork`.** The snapshot of `/api/attention` carries `atWork`, a non-negative integer the server
counts from its own state (`atWorkOf` of `server.ts`): the threads being opened (`pending`), and each
live thread that runs, compacts, has agents that may be at work in the background, has a question
waiting, or has a prompt pi has not answered (`ThreadChild.promptUnanswered`). The desktop reads it
before its window closes and asks when it is above 0, or when it cannot be read; the page ignores it.
It is in the contract (`ATTENTION_RECORD` of `test/fixtures/gui-l9a-api.ts`).

**The bindings** the page calls in the window, on `window.go.main.Desktop`. Each is reached from
`gui/page/desktop.js` alone, its arguments checked by the page first and by the desktop in Go:

| Binding | What it does | Bounds |
|---|---|---|
| `Code()` | a fresh one-time code of the desktop's proxy, traded at `/api/key` for the page's token; `""` while no server is ready | one outstanding at a time |
| `PickFolder()` | the system's folder dialog; the path is then checked as a typed path (`/api/folders/check`) | one at a time; `""` when cancelled |
| `Notify(tag, title, body)` | a notification of the desktop's own (`sepia-<id>` tags, a second notice of a thread replacing the first) | tag ≤ 80, title ≤ 120, body ≤ 300 characters; spelled out, markup escaped |
| `OpenExternal(url)` | a link opened in the browser | http(s), a host, no user name, printable, ≤ 2048 characters |
| `SetTheme(t)` | the theme kept in the desktop's state file, written into the next document as `data-theme` | `system`, `light` or `dark` |
| `OpenInBrowser()` | the latest one-time address opened in the browser | returns nothing to the page |
| `Brought(kind)` | the images a real drop (`drop`) or Ctrl+V (`paste`) of the user brought to the window, which WebKitGTK does not hand the page: seen by the window's own GTK handlers (`desktop/bring.go`), kept 10 s, given once (`desktop/internal/brought`), added by the composer as files of the page | `drop` or `paste`; 4 images at most, each an image by its first bytes, 50 MiB at most |

The page is in desktop mode when `location.protocol` is `wails:` and the seven bindings are there;
`wails:` without them is said, never taken for a browser. Quit goes through `window.runtime.Quit()`.

**The proxy** (`desktop/internal/proxy`) is the window's only handler (`Assets: nil`): it answers the
page at `wails://wails/` (Host `wails`, `Origin` absent or `wails://wails`; anything else is refused
with 403, and on `/` with the script-free view « Cette adresse n’est pas celle de sepia. »), and
forwards to the server the routes of
`desktop/internal/proxy/routes.json` alone: the files of `PAGE` but the document, by GET, and the API
routes, by POST with the page's token. `test/desktop-routes.test.ts` holds that file to `PAGE` and
`ROUTES` of `server.ts`, with two exceptions it names: `/api/key`, which the proxy answers itself for a
token of the page's own (the server's key never reaches the page), and `/api/threads`, which the page
never asks for; and it holds `mostBody`, the bytes of a body the proxy reads whole before it forwards
it, to three times `COMMAND_BODY_LIMIT` (the server counts that bound in UTF-16 units). A route added
to `PAGE` or `ROUTES` that the page reaches joins `routes.json`. The document `/` is the server's,
read whole within 1 MiB with `<html data-theme-anchor` given the kept theme as `data-theme` once (the
anchor `index.html` must keep, first on its root whatever its `lang`), or one of the proxy's views
(« sepia démarre… » before the server is ready, the ended view, a 502 view for a document of another
shape). A page's second `/api/events` or
`/api/attention` ends the one before: Wails never cancels a request the page left. Every request of the
desktop to the server (the proxy's, the trade of its code, D2's snapshot) goes through one client,
`desktop/internal/loopback`, which takes no proxy of the environment and follows no redirect, since
net/http would carry the key or the code to the address a redirect names. No route of the server
redirects: the proxy answers a 3xx with a 502 of its own, never its `Location`. An answer without the
server's `Content-Security-Policy`, which its handler sets first on every answer, is node's own parser's
(431, 400, 408, with no header but `Connection: close`) or no server's: the proxy answers it with a
refusal of its own, its headers and `{error, params}` (a code of `gui/said.ts`, `proxy.refused` with
the server's status), the status kept when it is an error and 502 otherwise;
on `/` it is the 502 view.

**Tests.** `carrier/instance/reopen_test.go` (the grammar on a supervisor of the test's own: `window`,
`quit`, a word without its handler, an answer that leaves before its handler goes on, `open` after
`Clear`); `carrier/launch_test.go` (`window` and `quit` refused by the browser launcher, the socket there
before the server, `self quit` sending `quit` where no server lives and not where one does, and keeping
its answers where `quit` is refused); `carrier/gui_test.go` (`--desktop` alone, the server's argv, the
widened refusal of a second `self gui`); `test/gui-launch.test.ts` (`--desktop`, and a server started
with it taking no starting folder and reading its lines); `test/gui-folders.test.ts` (`Folders.open`
without a start); `test/gui-attention.test.ts` (each term of `atWork`); `test/gui-l9a-api.test.ts` (the
snapshot refused without `atWork`).

## The page in the desktop application (wave L9-B, lot L9B-2)

The page is the main frame of `sepia-desktop` (`wails://wails/`), served there by the desktop's
proxy. The plan is `/home/jo/.claude/plans/sepia-l9b.md` (§4.5, §7); the bindings' contract on the
application's side is under « The desktop (wave L9-B) ».

**One module.** `gui/page/desktop.js`, a route of `PAGE`, is the only module that names `window`,
`window.go`, `window.runtime` or `window.webkit` (`test/gui-page.test.ts` reads every other module
for the window under any of its names and for `go`, `runtime`, `webkit` or `wails`). It decides the
mode once, at load: `IN_THE_WINDOW` is `location.protocol === "wails:"`; `DESKTOP` is that and every
binding of `window.go.main.Desktop` (`Code`, `PickFolder`, `Notify`, `OpenExternal`, `SetTheme`,
`OpenInBrowser`) and of `window.runtime` the page uses (`EventsOn`, `Quit`) being a function. A page
served over http is never in desktop mode, whatever `window.go` holds. A page of the window without
them says « La fenêtre n’a pas ses liaisons : réinstallez sepia. », asks nothing and stays inert.
Every other module asks `desktop.js`: `code()`, `pickFolder()`, `notifyApp(tag, title, body)`,
`openExternal(url)`, `setTheme(theme)`, `quit()`, `onNotificationClicked(handler)`, `onScreen()`.

**What a binding is handed and gives back** is checked in the page first (the application checks it
again): a text is a string within its bound whose every character shows as itself (`showsAsItself`
of `text.js`). `Code()` gives `""` (not ready) or 1 to 512 characters of base64url; `PickFolder()`
gives `""` (cancelled) or an absolute path of 4096 characters at most; `Notify` takes a tag of 80, a
title of 120 and a body of 300 characters at most; `OpenExternal` takes an http or https address of
2048 characters at most, written as `URL.parse` writes it back (as `link()` writes every href), with
no user nor password; `SetTheme` takes one of `THEMES`. An owned refusal follows the
application's current language and is shown on the error line; operating-system causes retain
their original text (see the [native language contract](../docs/desktop-language.md)).

**The hooks.**
- The key (`app.js`, `api.js`): in the window the page asks `Code()` at each load and trades it at
  `/api/key`; no fragment, no history entry, no `hashchange`. It says « Connexion à l’interface
  locale… » meanwhile, and `NO_KEY` there is « La fenêtre n’a pas reçu sa clé : fermez sepia et
  rouvrez-le. ».
- The theme (`theme.js`, `rootTheme()` of `dom.js`): the theme is the root's `data-theme` as the
  application served it, Système for any other value; no cookie is read or written, nothing is read
  again on a change of visibility. A choice is drawn, then handed to `SetTheme`; a failure is said
  « Le thème s’applique à cette fenêtre, mais l’application ne le garde pas pour la prochaine : … ».
- Notifications (`attention.js`): `Notify("sepia-<id>", "sepia · <Fil N> · <label>", <fixed text>)`,
  the tag `sepia` for an id the server would not make; the browser's `Notification` is never touched.
  The button says « Notifications par l’application », disabled. A thread on screen is one selected
  whose window has the focus too (`onScreen()` of `desktop.js`, `windowFocused()` of `dom.js`): the
  page's visibility alone counts a window behind others as visible. The event `sepia:fil`, with a thread's id, selects
  that thread when the server lists it (`threads.js`).
- Links: a capture-phase listener of `click` and `auxclick` on the window prevents what a click in a
  link would do and hands its href to `OpenExternal` (the main and the middle button; another button
  opens nothing). `style.css` gives `a[href]` `--default-contextmenu: hide`, the property Wails reads
  to hide the engine's « Open Link » items; a browser ignores it.
- « Choisir un dossier… » (`folders.js`) calls `PickFolder()`; `""` changes nothing, a path is written
  in the field as it is and checked by `/api/folders/check` as a typed path (the home folder asks its
  question first). Its note says « la fenêtre du système ».
- Keys (`keys.js`): Ctrl+N is a new session and Ctrl+Q `window.runtime.Quit()` in the window alone,
  Alt+N kept. `desktop.js` writes Ctrl+N in `#new-key` and the rail's title, and `FIRST_RUN_KEYS` of
  `panel.js` says it. Ctrl (or ⌘) with a letter, Ctrl+K and Ctrl+O as these two, is the character
  `event.key` gives, and the key's place (`event.code`) only where `event.key` gives no character of
  ASCII (`commandLetter`): Ctrl with the « a » a French keyboard puts at the place of Q selects and
  quits nothing, Ctrl with Dvorak's « t » at the place of K is no search, and a Cyrillic layout keeps
  every shortcut at its place (smoke (21)). A Greek or Hebrew layout gives a sign of ASCII at the place
  of Q (« ; », « / ») and no key gives q: Ctrl+Q quits nothing there, and the window closes by its
  button; a rule that took the place for a sign would have Ctrl with Dvorak's « ' » quit. Alt with a letter takes the place only where the key
  names no character (`altLetter`), since what Alt writes may be the user's text. Ctrl+, opens the
  settings in the window as in a browser (its place, `Comma`, as Ctrl's letters); while they are open
  Ctrl+N, Ctrl+K and Ctrl+O act on nothing and Ctrl+Q still quits (smoke (25)).
- A drop (`app.js`, `composer.js`): the window's navigation policy refuses whatever the page did not
  (desktop/navigation.go); the page still refuses a drop outside its composer itself, so that none
  reaches it (smoke (14), (20)).
- An image dropped from the file manager, or pasted with Ctrl+V from the clipboard (`composer.js`,
  `fromTheWindow`): WebKitGTK hands the page a hidden address, or nothing; in desktop mode the composer
  asks the window with `Brought("drop")` or `Brought("paste")` (`desktop.js`, `brought`, which holds the
  answer's shape and makes each image a `File`) and adds what comes as files of the page, through
  `imageOf` as any other. A paste that holds no image is left to WebKit, its text pasted; a drop that
  brought nothing is said once the window answers (`DROPPED_ADDRESS.unread`; a file whose read is held
  back counts as ignored after 2 s). A browser's page asks nothing (smoke (20), (22), (23)).

**Tests.** `test/gui-desktop.test.ts`, on the page fixture (`test/fixtures/gui-page.ts`: the scheme of
the address, `desktopWindow()` — a double of the bindings and of the runtime that records each call
and answers as the test says —, the window's focus, the root's `data-theme`, the window's listeners as
lists, `click()`); the mutations are `test/mutations-gui-l9b-page.mjs` and, for the review's fixes
(drops, the keys of a layout, the logger at trace, the window's navigation),
`test/mutations-gui-l9b-bindings.mjs`, imported by
`test/mutations-gui.mjs`. The Chromium end-to-end tests are the witness that the browser's page is
unchanged.

## Explicit provider import

The Providers panel can scan local tool configurations on a click and import a reviewed candidate.
The source matrix, supported shapes, bounds and secret handling are documented in [IMPORT.md](IMPORT.md).
No source file is modified; OAuth uses Sepia’s own login and encrypted ZCode keys are entered again.
## Conversation tabs and session messages

The desktop WebView and the browser use the same conversation tabs. The existing attention stream drives the tab list. Only the selected tab follows its transcript. Closing a tab hides it locally and keeps the worker running.

`POST /api/session-links` with `{thread}` lists eligible live conversations for the operator. To change one pair, include `peer`, the displayed `revision`, boolean `linked` and `confirm: true`. The GUI server owns the pairs in memory. Only the operator can create or remove a pair. A profile transition, provider refresh, fork or worker exit invalidates consent and any outstanding confirmations.

The ordinary GUI lead can call `session_message` with no arguments to list linked addresses, or with `to` and `message`. The host assigns the source, checks both live endpoints, reserves one of 12 sends in the pair, verifies the recipient’s current extension command, then checks the exact pair again before dispatch. The receiver accepts up to 4,096 UTF-8 bytes as untrusted custom text and requests a follow-up turn. Acceptance does not prove that the model answered. Failed or uncertain deliveries after reservation count against the limit and are never retried automatically. Strict workers and managed Ultracode teams do not participate.

## Session profiles (U3-3)

The Providers settings panel creates, edits, deletes and selects a default profile. A profile holds
its provider and optional model, thinking level and action classifier. Editors submit the exact
snapshot they opened: another page's changes cause a conflict rather than an overwrite. Deletion
and changes of the default have the same check. A session's current settings can be copied into an
editor explicitly; saving never changes another session.

Each draft sends its own optional `profileId` and `override` to `/api/new`. Omitting the ID uses the
saved default. An explicit `null` skips the saved profile. Overrides accept only `model` and
`classifier` as `provider/model` references and `thinking` as a supported level. The local picker
reads the saved profiles, custom models and built-in catalog for stored accounts. It also accepts
typed references. Choosing a new profile clears any draft overrides.

The server captures the choice before waiting on a folder. A new local worker skips reading the
default profile and receives the captured settings through the verified `sepia-profile` command.
An unavailable model refuses creation without sending the draft. The strict host prepares its
own policy from the same selection. Both paths reject creation options on `/api/open`.
A running session owns its snapshot and overrides, stored as `sepia-session-profile` custom entries.
Reload and resume restore them; a fork keeps the current choice even when its branch predates it.
Deleting the saved profile leaves these session copies intact.

Profile, model, thinking and classifier changes apply while idle. During a run, compaction or a
Sepia dialog, the latest requested choice remains pending and is saved with the session. It applies
once the activity settles. A failed transition restores the previous model and thinking when
possible; the status reports the actual effective state and a rollback failure prevents sending.
A persistence failure also prevents sending until a choice can be saved. HTTP responses and stream
updates carry increasing revisions, so a delayed answer cannot redraw an older effective choice.

The action classifier takes the session override, then the profile's classifier, then the provider's
default (Sonnet for Anthropic). Only when none is named does it use the global classifier list and
its configured session-model fallback. A named judge never falls back to another provider or to the
conversation model: when unavailable, the pending action is asked of the user. Entering auto mode,
and the first run in an auto session, names the actual candidates before confirmation. A changed
judge is confirmed before the next new run. These controls do not rewrite credentials or models.json.


## Agent provider permissions (U5)

The selected session's Providers panel lists safe descriptions of agent permissions. The private
store holds the physical project, session scope, immutable profile snapshot and a digest of the
resolved provider/account/endpoint/headers. No digest or credential enters an API or status.
`POST /api/grants/list` takes `{thread}`; `POST /api/grants/change` takes
`{thread,id,active,revision}`. Both return `{revision,grants}`; stale changes return 409.
Management uses the proven `sepia-grants` command from this package's subagent extension.
The protected `sepia-grants` status has a 128-KiB bound, enough for all 64 entries at their
maximum escaped sizes; transient status churn cannot evict it or the session profile.

All starts (single, batch, definition, descendant, codemode) resolve before asking and hand a
canonical provider/id to the child, whose actual model is checked before its first prompt.
Raw models outside the lead's resolved authority cannot avoid consent by omitting `profile`.
A profile with an explicit model refuses contradictory raw or definition overrides; a canonical
alias of that model is allowed. A provider-only profile grants the models of that provider on
its resolved account and endpoint. Its public `model` is the reserved sentinel `*`; exact-model
entries always contain canonical provider/id, so a real model ID cannot collide with it.
Unprofiled consent outside the lead authority covers only the exact resolved model. Each launch
lease is pinned to one model even when its profile approval covers the provider's models.
Sender preflight captures exact `{name,grantLease}` recipients. Publication checks all captured
identities and their reachable state before writing any mailbox, without re-enumerating a
broadcast. Late arrivals receive nothing; a removed, stopped or replaced recipient refuses the
whole send. The reserved lead must retain its `lead` definition and have no grant lease.
Receiver/new-turn checks independently enforce private launch leases.
Revoked agents may finish the current turn but cannot begin another; regranting creates a new
generation. Profile edits revoke persisted permissions before changing the profile, so undoing
an edit cannot revive them. Session snapshots remain unchanged. An opaque OAuth rotation asks
again conservatively. Mode inheritance and tightening remain in force.

## Composing Sepia from a conversation

The caller in a GUI thread gets the model-only `compose_ui` tool from
`extensions/shared/studio-tool.ts`. It remains available when the optional
`ask_user` tool is disabled. A terminal, an agent on a team and a task workspace
do not get the GUI editor. The GUI also exposes **Settings → Compose the interface**
for editing the same data without a model.

- `inspect` describes the active design or this thread’s most recent preview. The
  model sees the supported fields, layout, widget ids, slots and block structure.
  Widget titles, free-form text, form input, history and named versions are
  excluded. The GUI’s prompts are inserted in the visible draft for review.
- `propose` submits changes over a reserved, bounded RPC request. The GUI host
  intercepts it before human dialogs. The reply acknowledges a proposal only.
  `StudioSession` retains one in memory for that thread, including across page
  reconnections. Ordinary message text, replayed tool results, widgets and
  status records cannot install a design.
- A proposal can include two to four named alternatives. The host checks
  every branch against one common baseline before publishing the group.
  The first is the default, with the others held under the same sequence.
  A follow-up can select a branch by number through `fromVariant`.
  Placement overrides and input trials stay separate in this window and
  are discarded on replacement. Refinement stages only the chosen design.
- The authenticated page can review the design, change a location, preview
  the result, compare and apply it. `POST /api/studio` also handles manual
  saves, history, presets and input changes. Design writes check the revision,
  applying a proposal checks its thread and sequence too, and individual inputs
  compare their prior value. A changed design invalidates old approvals.
- When an operator asks the assistant to refine an unsaved design, the page
  attaches that review to the draft. The user can detach it. At send time,
  after a new thread exists and before the prompt, `stage` checks the revision,
  prior proposal sequence and design, then replaces this thread’s preview.
  A conflict preserves the draft without sending any command. The message wire
  format is unchanged. The worker still receives only the outline through
  `inspect`. Applying a design rechecks the proposal after taking the file lock.
- The gallery’s `collect` and `uncollect` actions check a separate edition under
  the same lock. Keeping a template leaves pending design previews and notes
  intact. Each template bundles one widget and the transitive closure of its
  linked views, embedded widgets and published input sources. Only the
  authenticated GUI sees this collection. Inserting a copy or pasting widgets
  remaps internal references when identifiers overlap and
  leaves the destination layout intact. Source can also read a user-selected
  JSON file locally (up to 256 KiB including whitespace). A validated design
  fills the editor only. A late read cannot overwrite a subsequent edit.
- `gui/studio.ts` serializes updates to `sepia/studio.json` in the host agent
  directory. A missing file starts with the factory interface. The server
  refuses malformed, oversized, newer or linked files. Personal inputs are
  part of the local workspace history and are omitted from named designs and
  exported JSON. The file is local plain text. Do not enter credentials.

A widget with `scope: "thread"` keeps its control values and code approval in
the current window only. Its inputs follow the composer draft on first send.
The page associates them with an opaque object per draft and discards access
when a control is removed, changes meaning or changes its declared grants.
The host refuses persistent value writes for those controls. Changing modes
does not transfer values. Previous shared inputs may remain in undo history.

Execution preferences have a separate review. `inspect_settings` describes
numeric fields and whether a profile was selected. `propose_settings` accepts
a partial patch of bounded integers, `null` to reset a field, or `profile:
"choose"` for local selection. Each thread keeps its own sequence and baseline.
The GUI reopens this review through `/api/harness` and saves the values edited
by the user through `/api/harness/save`. A changed baseline or sequence
invalidates a stale review. A theme or widget has no path to save preferences.

The common parser in `extensions/shared/studio-design.ts` checks the full tree.
At most 24 widgets, 192 blocks, six levels and 48 KiB of design data are allowed.
The renderer uses the page’s closed element builder. It only has local state,
a fixed set of live session facts and operator actions. Text stays text, including
markup. A button can prepare a draft, navigate a view, or open a settings
tab. The `settings` action accepts `appearance`, `language`, `studio`,
`harness` and `shortcuts`. It cannot run commands,
submit messages, approve dialogs or access the network. The only dynamic CSS
values are typed measurements, derived colours, panel order and bounded bar
widths. The recovery strip and operator questions stay outside the widget tree.

The `layout`, its `regions` and each widget or block’s `colors` can set
`accent`, `paper`, `darkAccent` and `darkPaper`. The two dark overrides follow
the selected scheme. The renderer derives legible foregrounds from the
six-digit colours. Children inherit each colour independently, starting
with the native region. Patching one colour preserves the other three.
A null patch resets a colour. Optional block `look` fields select predefined
classes for typography, emphasis, spacing, alignment and card style.

The eleven slots include a conversation tab (`view`) and a global dashboard
(`page`) with a sidebar entry. An insert button returns to the conversation and
leaves the combined draft for review. Each widget may include up to twelve
ordered `computed` fields such as
`{"key":"hours","op":"multiply","args":["{{local.sessions}}",2]}`. Arguments
refer to declared inputs, fixed session facts or earlier results. An unavailable
number or division by zero displays a dash. No expression text is evaluated.
When undoing a layout change, the latest input wins if the id, field key, type
and constraints still match. Removed fields come back with their saved values.

A `slider` declares integer `min` and `max` within ±99,999. A `step` button
respects this range. A block can declare a single `when` comparison against
a local key or live binding such as `{"key":"{{words}}","atLeast":100}`.
Comparisons are `equals`, `differs`, `atLeast` or `below`. Missing values
never trigger the condition. Live bindings expose counts for draft words,
characters and attachments. They exclude the text and the images.
The editor’s data picker lists names and references without displaying stored
values. Formula arguments can refer to inputs and earlier calculations only.
A control action lists targets of the correct type in the same widget.

A `composer.rows` layout moves the real message form, native controls and
eligible widgets into up to eight rows. Inputs from widgets stay outside the
form. The switch back to the standard editor and the interrupt button remain
available independently. Floating panels use a percentage of the free space in
the conversation. Their handles support pointer capture, directional keys and
docking. Saving or docking reuses the normal revision check and undo history.

For a requested idea, `suggest_ui` returns a short plan or a reference to
a bundled example in the tool result. The transcript rechecks it, keeps
one per turn and waits until the final text answer before drawing it.
The user chooses a slot and edits a separate brief, or previews an example.
Dismissals are local to the draft identity, up to 64 per thread. No model
request or plugin installation is triggered by rendering a card.

The arrangement board edits independent personal widgets in a local
history of up to 32 changes. Pointer drops, keyboard reordering and
location buttons produce a validated design. Pairing uses the same
two-outlet group as the widget editor. Plugin rows, outlets already in
use and composer-reserved widgets stay outside this operation. Only
previewing and explicitly applying a change can update the saved design.

The guided Creator stores unfinished requests by opaque draft identity in
this window. It prepares editable instructions from local choices. Reusing an
open slot includes its plugin and port ids. Composer variants select the first
matching condition and park unused controls until needed. Reparenting waits
for IME composition to finish. Preview controls, keyboard moves and resizes
all use the ordinary design path.

An `outlet` hosts up to twelve widgets with an optional first-match policy.
Internal children share an owner. External contributions target the declared
port of another plugin, keep their own authorizations and return to their
original slot if the host becomes unavailable. Placement resolution builds
a temporary render tree, checks graph depth and rejects cycles or multiple
parents. Stored manifests stay independent. A `split` retains both subtrees
as its separator moves. Data links require the same owner and scope at both
ends, an explicitly published field and a local alias. The runtime exposes
only the declared fields to an approved component.

Widget switches and preferences are local. `switch_widget` modifies the
override for a single installed widget. `configure` checks the design revision
and the previous value for each exposed preference before committing the
whole form. For a conversational `manage_plugin` configuration request the
server records the initial values privately, resolves 1-based choice indices
and sends only the proposed settings for GUI review. It checks them again
on approval. A changed baseline cancels the entire request. The tool gets
a status, id, version and count on success.
`catalog_add` and `catalog_forget` use a separate catalog edition.
The local catalog holds at most 24 versions and 192 KiB of compact manifests.
`plugin_versions` returns ids and versions from this catalog and recent
history. `propose_version` previews a single package at a known version.
An installation decision rechecks its source at commit time. A local status
report shows placement and component results. The model receives only the
approved aggregate report on a separate `verify` decision.

The GUI and `plugin_examples` use the same bilingual examples. They come
from `extensions/shared/studio-examples.ts`. Lookup always returns the
bundled example, even when an installed plugin has the same id. A
`propose_example` request checks the exact public id, version and language
and uses the standard candidate validation before offering the preview.

The [GUI customization comparison](../docs/studio-parity.md) maps the five
operator workflows to examples and their checks.

Plugins use [sepia.plugin/1](../docs/studio-plugins.md). `check_plugin` checks
a candidate without changing the pending proposal. `test_plugin` offers one
synthetic trial inside the thread. Approval runs the existing GUI worker. A
bounded result returns the status, error category and position only. The
request expires in 90 seconds and can be declined or interrupted. The attention
stream marks that thread as waiting for input. Only its own snapshot and live
stream carry the request, allowing the user to reconnect before expiry. During
the wait the process still handles ordinary events. `propose_plugin` then
offers that same manifest for review. For a requested install, `manage_plugin`
uses a separate GUI decision, bound to the exact pending package, proposal
sequence and active revision. Activation, pause, removal and runtime checks
each require their own operator decision. A synthetic test may exercise
one to four stateful, declared gestures with output checks or sample a
set of independent gestures. A live check can share the counts of mounted
widgets, widgets participating in layout, ready components and failures,
the activation status and whether a plugin composer is in use, if supplied.
A widget in the layout may be below the scroll position. The user sees the
report before sharing and must measure again if it changed.
A package owns its widgets, navigation
links and optional composer. The page renders only approved packages. The
authenticated GUI operation `grant` records approval separately from portable
designs, library entries and undo history. Updates revoke access. One
default composer plugin can be active alongside conditional composers or
plugins whose widgets alone are enabled. The local `composerModes` table
uses reverse grant order for conditional priority. A plugin manifest cannot
set that order. The first matching plugin with a usable layout wins, then
the default plugin or the personal layout. A new default pauses the old
default owner. Reserved controls in an inactive layout are detached until
needed again. Moving a floating widget preserves the approval. A trial runs in the existing worker
with synthetic inputs and returns a bounded diagnosis. Actual code activation
is separate from plugin approval. The page maps a `native` action to a closed
set of picker and navigation gestures, with explicit component declarations
and a visible action button.

An `insert` button takes `position` (`append`, `prepend`, `caret` or `wrap`).
Wrapping requires a `suffix`. Only the host editor writes the draft.
An optional `shortcut` on a declarative insert button registers a local
`//name` completion. The menu shows matching names, labels and widget titles.
Disabled widgets and blocks under a false condition contribute nothing.
A pick rechecks the draft, cursor and conditions, then inserts at that token.
The search string stays in the composer. The original button keeps its
normal position when clicked. A component cannot register completions.

For custom logic, `component_help` describes the [component API](../docs/studio-components.md).
The user can inspect code and declared inputs before enabling each component.
The preview has independent, temporary approvals. Installing a new component,
changing its program or changing its input permissions requires activation.
The page passes explicit inputs to a dedicated worker with no network access.
The worker uses a fresh QuickJS VM per render. WebKit under `wails://`
requires a single worker module. The host combines six fixed files and
removes their five known imports, with no widget code in this response.
Only the worker entry has permission to instantiate WebAssembly. The page checks the returned JSON
against a restricted block grammar before rendering it. A deliberate event
can update local component state. Neither that state nor the code is part of
the model’s `inspect` reply. Attaching source for editing is a separate user action.

The optional `selection` input is available only on a transform click.
The worker receives just the selected range plus the other declared inputs.
For that call the page accepts only replacement text, discards memory edits
and checks that the current draft and selection still match before showing
a comparison. The operator can apply the change and undo it until the next edit.

A `drawing` block has an accessibility label, height in 32–240, and 1–36
shapes, with up to six drawings per design. The raster drawing area has a fixed
logical width of 400. Each mark has `shape` (`rect`, `circle`, `line`,
`polygon` or `arc`), `ink` (#rrggbb), `points` (bounded coordinates or single
bindings) and optional stroke `weight` for lines and arcs. An unavailable
coordinate skips that mark. Only the local canvas receives drawing operations.

Use `edit` to rearrange blocks without reconstructing the text or defaults.
At the target path, `"wrap":{"kind":"row"}` groups an existing block, so
`insert` at that same path adds a sibling. A single-child group accepts
`"unwrap":true`. In any container, `"moveChild":{"from":0,"to":2}` moves the
first child to the third position, including its tab label if present.
The complete result is validated before replacing a pending proposal.

For example, the following is a complete design for **Source**. It is also a
valid `changes` object for `propose`. For a later change, use
`{"edit":[{"id":"plan","path":[1],"set":{"label":"Outline"}}]}` to update
the second block while retaining both fields and the rest of the interface.

```json
{
  "layout": { "sessions": "right", "chatWidth": 940, "accent": "#4951ae" },
  "widgets": [
    {
      "id": "plan",
      "slot": "composer",
      "title": "Plan a change",
      "body": {
        "kind": "row",
        "children": [
          { "kind": "field", "key": "topic", "label": "Topic" },
          { "kind": "button", "action": "insert", "label": "Plan", "text": "Propose a plan for {{local.topic}}" }
        ]
      }
    }
  ]
}
```
