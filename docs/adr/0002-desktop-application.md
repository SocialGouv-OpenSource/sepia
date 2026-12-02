<!--
Checked against the code of `60b27d9` (L9B-0 to L9B-5 merged) with lot L9B-6 (`scripts/deb.mjs`,
`debian/`, `test/package/deb.test.ts`) on top, and against `.repos/wails` at `v2.14.0` (paths under
`v2/`). Lines of sepia are of that tree. « Smoke (n) » is scenario (n) of
`scripts/desktop-smoke/scenarios.sh` (`task desktop:smoke`).
-->

# ADR 0002: The desktop application: Wails v2, the page in the main frame, the desktop as the supervisor of the one interface

Status: accepted (2026-11-26, Jo's decisions D1 to D6), implemented by wave L9-B (lots L9B-0 to
L9B-6); the wave's adversarial review and gate (L9B-7) not yet run.

## Context

ADR 0001 put a web GUI inside the standalone binary: `sepia self gui` serves a page on the loopback,
and `sepia self launch` opens it in the user's browser. Wave L9-A (`sepia-desktop.md:3-46`, Jo's
decisions of 2026-11-25) made it one server for every folder of an agent directory, with one lock per
agent directory: `self gui` takes a flock on
`<XDG_RUNTIME_DIR>/sepia/gui-<sha256 of the agent directory's real path>/lock` (or
`<data root>/run/gui-…`) before it touches the store, and keeps it across the exec into node
(`carrier/gui.go:3-21`, `:135-183`, `:247-252`; the folder, `carrier/instance/agent.go:144-150`); a
second start ends with 1 (`carrier/gui.go:172`). `self launch` takes that lock, hands it to the
server as descriptor 3 with `SEPIA_GUI_LOCK_FD=3` (`carrier/launch.go:436-437`), and answers a
reopen socket in the lock's folder, bound before the server starts (`carrier/launch.go:424-429`;
`carrier/instance/reopen.go:24-46`, `:169-205`), through which a second click hands the running
instance a folder. The page lives at one origin for every folder.

Asked for (`sepia-desktop.md:33-38`): a real desktop application. The page in a window, a native
folder dialog for « Choisir un dossier… », notifications, links opened outside, the theme kept, one
instance, the confirmation of a folder that arrives otherwise than by the native dialog, and one
`.deb` carrying both binaries (`sepia-desktop.md:48-50`).

What shapes the options:

- The carrier is Go, standard library only, built static (`CGO_ENABLED=0`, `Taskfile.yml:205`), and
  `task standalone` refuses a carrier that names a program interpreter (`Taskfile.yml:206`,
  `scripts/elf.mjs`). A window needs cgo and a system web engine: it cannot be that binary.
- The server's page is held to a CSP of `script-src 'self'` with `frame-ancestors 'none'`
  (`gui/security.ts:5`), exact Host and Origin (`gui/security.ts:20-30`), and a one-time code in the
  address's fragment traded once at `POST /api/key` for a key, a fresh address printed after each
  trade (`gui/server.ts:553-558`, `:876`).
- Chrome writes the address it opens, its fragment included, to `History`, `Sessions` and `ukm_db`
  (CLAUDE.md, « Pitfalls paid for »): a one-time code that reaches a browser's command line is on
  disk.
- pi-gui, the Electron GUI read for ADR 0001, ships as an AppImage of about 283 MB once unpacked
  (ADR 0001, Context).
- A reference implementation exists on this machine, designated by Jo: iterion's desktop
  (`cmd/iterion-desktop/`), Wails v2.14.0, build tags `desktop,webkit2_41`, an AssetServer with
  `Assets: nil` and a reverse-proxy `Handler` (`sepia-desktop.md:48-54`). Its own ADR is
  `docs/adr/002-desktop-assetserver-proxy.md` there; it was read through the plan only.
- The host has WebKitGTK 4.1 2.52.6, GTK 3.24.41 and Go 1.26.0 at `/usr/local/go`
  (`sepia-desktop.md:125-128`). A binary linked against nix's GTK and WebKit pulls nix's Mesa and
  draws a black window on a non-NixOS host (iterion's `docs/desktop-build.md:130-155`, through
  `sepia-desktop.md:125-128`).

## Options

**A. What draws the window**

- A1. **Wails v2, as iterion does.** Go with cgo against the system's WebKitGTK 4.1; an AssetServer
  whose `Handler` can be a proxy to the one server; Go bindings callable from the page; native
  folder and message dialogs. Costs: a second, dynamically linked binary; Wails' runtime is injected
  into the document and reachable by any script of the page's origin (limit (g) below); its `wails`
  scheme is registered with no security declaration (`internal/frontend/desktop/linux/window.c:566`),
  and no `permission-request` handler nor cookie manager is set, so the page's `Notification`,
  `target=_blank` links and theme cookie fail there (`sepia-desktop.md:118-121`; spike (d)–(f)).
- A2. **Chromium `--app` on the browser path.** No new binary: `self launch` opens the address in an
  application window. Rejected by Jo on 2026-11-24 as no real application, with the address in a
  command line and a history (`sepia-handover.md:584-587`; the pitfall above).
- A3. **Tauri.** Rejected the same day for its Rust toolchain, a third language beside Go and
  TypeScript (`sepia-handover.md:584-587`). Which web engine it uses on Linux was not weighed here.
- A4. **Electron.** Its own Chromium inside the application, as pi-gui (about 283 MB unpacked, ADR
  0001). The plans record no evaluation of it beyond Jo's choice of A1 (`sepia-desktop.md:48`).
- A5. **A GTK+WebKit host of our own.** The same engine and the same cgo as A1, without Wails'
  runtime in the page, so without limit (g); the scheme handler, the bindings, the dialogs and the
  single instance would be written and audited here. Listed by the plan (`sepia-l9b.md:953`); not
  built, not measured.

**B. What the window shows** (within A1)

- B1. **A shell of tabs, one iframe per project at an origin of its own** (`wails://p-<id>/pane`),
  each project its own server, the page bridged to the shell by `postMessage`
  (`sepia-desktop.md:130-243`). The spike showed WebKit keeps those origins apart (spike (h),
  `sepia-desktop.md:364-367`). Superseded by round 2's one server for every folder
  (`sepia-desktop.md:7-10`).
- B2. **The page itself in the main frame at `wails://wails/`, behind a proxy to the one server.**
  One origin, no shell, no bridge; the page calls the bindings itself.

**C. One instance**

- C1. Wails' `SingleInstanceLock`: a session D-Bus name whose method takes arguments and a working
  directory from any peer of the bus, returns without a lock when there is no bus, and is set up
  only once `Run` has launched `OnStartup` (`internal/frontend/desktop/linux/single_instance.go:22-77`,
  `frontend.go:292-308`; spike (k) confirmed any bus peer hands a folder, `sepia-desktop.md:380-382`).
- C2. Two locks: a per-user desktop lock beside L9-A's per-agent-directory lock (design 1 of the L9-B
  plan). It hands a second click to the wrong window when two agent directories are in use
  (`sepia-l9b.md:27`).
- C3. **L9-A's lock alone**: the desktop is the twin of `self launch`, takes the same lock, hands it
  to its child as descriptor 3, and answers the same reopen socket (`sepia-l9b.md:24-26`).

**D. How the page gets its key**

- D1. The one-time code in the start URL. Wails' start URL is its own: `pkg/options` has no field for
  one, so a query or a fragment needs a navigation (`sepia-l9b.md:44`), and a one-shot hand-off at
  `OnDomReady` leaves a reloaded page without a key (lot 2's `sync.Once`, `sepia-l9b.md:260`).
- D2. **A `Code()` binding the page calls**, giving a code for a page token of the proxy: never in a
  URL, independent of when `OnDomReady` fires, testable without WebKit (`sepia-l9b.md:29-31`).

**E. Where the shipped binary is built**

- E1. Under devbox against nix's WebKit: a black window on a non-NixOS host (Context).
- E2. In a pinned container: reproducible across machines. Weighed and not chosen
  (`sepia-desktop.md:350-352`).
- E3. **On the host, outside devbox, against the system's WebKitGTK** (F1): reproducible on the same
  machine only.

## Decision

- **A1, B2, C3, D2, E3**: Wails v2.14.0, the page in the main frame behind a proxy to the one server,
  the desktop as the supervisor of L9-A's one interface, the key through `Code()`, built on the host.
  One `.deb` carries `sepia` and `sepia-desktop` (`sepia-desktop.md:48-50`).
- **`sepia-desktop` is a second Go module** (`desktop/go.mod`: module `sepia/desktop`, Wails v2.14.0
  and godbus v5.1.0, `sepia/carrier` replaced by `../carrier`), so the carrier's module keeps no
  dependency. Its core (`desktop/internal/`: `proxy`, `children`, `supervisor`, `bridge`, `state`,
  `notify`) imports no Wails and needs no cgo; `task desktop:test` runs it with `CGO_ENABLED=0
  GOPROXY=off go test -C desktop ./...` inside `task check` (`Taskfile.yml:64`, `:149-152`), and the
  mutation runner runs a Go mutation in the module its file is in, the same way
  (`scripts/mutate.mjs:20-22`, `:76`, `:84`). The Wails glue is a thin `main` built with the tag
  `desktop` (`desktop/main.go`, `desktop/app.go`), and what the window decides without Wails (its
  environment, the system's dark preference, its place, the eight bindings over the core's validators)
  is `desktop/internal/window`, tested without cgo.
- **The shared instance code (Jo, D3).** What both binaries need of L9-A is moved, not rewritten,
  from the carrier's `package main` into `carrier/instance`, which the desktop imports: the data root
  and agent directory (`environment.go`, `agent.go`), the lock folder and `TakeLock`, the private
  files (`files.go`), the server's output and its redaction (`output.go`), the reopen socket and its
  grammar, the opener (`reopen.go`) (`sepia-l9b.md:709-730`; done in L9B-1, `85ea228`).
- **The desktop supervises the one server** (`sepia-l9b.md:326-340`). Before any window
  (`desktop/main.go:118-130`, `Begin` before `wails.Run`; a desktop that finds another holding the
  lock hands it its folders and ends with 0, smoke (6)) it computes
  the lock folder with the carrier's own code (`desktop/internal/supervisor/supervisor.go:103-120`),
  takes the lock (`:131-144`), opens the journal, makes one input pipe for every server it will
  start, binds the reopen socket, and writes the folders of its command line on that pipe
  (`:149-179`). It then starts `<the sepia beside it> self gui --desktop` in its base folder
  (`desktop/internal/children/children.go:157-167`): the lock as descriptor 3 and
  `SEPIA_GUI_LOCK_FD=3` written last, so it is the value the server reads; in a process group of its
  own; with `Pdeathsig = SIGTERM`; forked from one goroutine locked to its thread for the life of the
  process, since the kernel sends that signal when the forking thread ends (`:57-70`). The server
  stays the lock's single writer (`carrier/gui.go:210-218`). `--desktop` means port 0, the
  launcher's lines read, and no starting folder (`carrier/gui.go:40-43`, `:62-65`, `:74-75`,
  `:116-118`; `gui/launch.ts:10-11`). A lock handed otherwise than as the lock file of the folder
  `self gui` computes fails closed: `handedLock` refuses it and `self gui` ends with 2
  (`carrier/gui.go:158-161`, `:188-206`).
- **The server's address and key stay in the desktop's memory.** The desktop reads the server's first
  one-time address from its output, trades the code at `/api/key` with the server's exact Host and
  Origin, and keeps the key in memory (`children.go:252-272`, `:275-301`); both outputs go to the
  journal through the carrier's reader, every code cut (`carrier/instance/output.go:28-50`,
  `:107-118`). The journal is opened `O_RDWR|O_APPEND|O_CREATE` as a private file
  (`supervisor.go:150`) and emptied at each start (`children.go:176-180`): `Truncate(0)` keeps the
  file offset, and only `O_APPEND` makes the next server write from its start. Its tail, shown in the
  restart question, is read through that descriptor alone, 64 KiB at most, its last 5 lines, each
  spelled out first, then cut between two of its own characters at 120 characters as the dialog shows
  them (`children.go:348-399`, `bridge.Shown`): a line of control or format characters, spelled out,
  takes no more of the dialog than a line of letters. Every text of a native question breaks a run of
  more than 80 characters without a space into lines of 80 (`bridge.DialogText`, `MostRun`): GTK's
  message dialog wraps at spaces alone and grows to its longest run, so that 5 lines of 512 characters
  made it 3588 px wide on a screen of 1440, and 5 folded ones 919 px tall on a screen of 900; the
  question with its tail fits a screen of 1366 × 768 for a script drawn at most two cells a character
  (smoke (18), with lines of letters, of control characters and of ideographs; measured at 1366 × 768:
  letters 732 × 444, control characters 732 × 444, U+202E 770 × 444, ideographs and hangul 652 × 560,
  emoji 648 × 604). Once the server has ended and before
  it is reaped (`waitid` with `WNOWAIT`), one SIGKILL goes to its group whatever its status, and no
  signal is sent to its pid or its group after that: `Stop` sends nothing to a server that ended,
  whose pid the kernel may have given another process; the latest address is then cleared
  (`children.go:221-247`, `:306-348`).
- **One instance is the lock.** Wails' own `SingleInstanceLock` is left nil and the bindings answer
  the main frame's origin alone (`BindingsAllowedOrigins` empty, `desktop/main.go:182-185`; both are
  Wails' defaults, set explicitly, and no test sees them).
- **The carrier's pin (Jo, (j)).** The carrier's main goroutine is locked to the main thread
  (`func init() { runtime.LockOSThread() }`, `carrier/main.go:28-33`; `carrier/pdeath_test.go`): an
  exec from another thread made that thread the leader with a `pdeath_signal` of 0, and in the spike
  the server and its pi outlived a `kill -9` of the host by 30 s; from the main thread the child was
  gone in 2 ms (`sepia-desktop.md:372-375`). It changes nothing for a caller that set no such signal.
  `TestAServerEndsWithItsDesktop` (`children_test.go:381`) holds it with the fake carrier.
- **The reopen grammar gains `window` and `quit`** (`sepia-l9b.md:420-430`): `open`, `window` and
  `quit` alone, or `open` and `window` followed by a tab and a folder, within 4110 bytes and a second,
  from a process of the same uid (`carrier/instance/reopen.go:104-142`, `:169-205`). The browser
  launcher has no handler for the two new words, and answers `window` « pas de fenêtre » and `quit`
  « demande inconnue » (`carrier/instance/instance.go:72-74`, `reopen.go:179-183`). The desktop
  answers `open` as the browser launcher does (`OpenLatest`, `reopen.go:208-228`), `window` by
  raising its window once the folder is on the server's input, and `quit` by letting everything go,
  answering « ok », then exiting (`supervisor.go:167`, `:324-332`, `:377-384`). `self quit` sends
  `quit` on the socket only where the lock is held and names no live sepia server, which happens
  while the desktop is between two servers; it then prints « terminé : <dossier> (son superviseur a
  quitté) » (`carrier/launch.go:669-712`, `:773-798`).
- **The proxy** (`desktop/internal/proxy/proxy.go`; `sepia-l9b.md:444-494`). The AssetServer has
  `Assets: nil` and the proxy as its `Handler` (`desktop/main.go:179`). Host must be `wails`;
  `Origin` absent or exactly `wails://wails` (`:355-366`). A path other than `/` that ends in `/` or
  `/index.html`, the paths into which Wails injects its runtime, is refused (`:367-372`). The routes
  are a closed list in `routes.json` (32 page files, `/desktop.js` among them, by GET; 17 API routes
  by POST with the page's token, `:393-409`), held by `test/desktop-routes.test.ts` to the server's
  `PAGE` and `ROUTES` with two exceptions: `/api/key`, answered by the proxy and never forwarded,
  and `/api/threads`, which the page never asks for (`test/desktop-routes.test.ts:17-18`). The route
  is the cleaned path, so `/api/key` is answered under every spelling (`:373-376`). A forwarded
  request is rebuilt: the cleaned route on the server's origin, the query dropped, `Content-Type` and
  `Accept` alone of the page's headers, the server's own Origin and, on the API, its key set
  (`:551-554`, `:606-619`). The client (`desktop/internal/loopback/loopback.go`), which the trade of
  the server's code and D2's snapshot use too, takes no proxy of the environment and follows no
  redirect: net/http keeps the key and the Origin on a redirect to any address, and sends the body
  again (the code of a trade) on a 307 or 308. None of the
  server's routes redirects, so a 3xx is answered to the page as a 502 « Le serveur de l'interface a
  répondu par une redirection. », never with its `Location`, and on `/` as the 502 view
  (`proxy.go:629-634`). An answer without the server's `Content-Security-Policy`, which its handler
  sets before anything else, is made by node's own parser before any handler (431 for headers past
  its bound, 400, 408, with no header but `Connection: close`) or by a process that is not the
  server: the proxy answers a refusal of its own, its six headers and « Le serveur de l'interface a
  refusé la requête (statut N). », with that status when it is an error and 502 otherwise, and on `/`
  the 502 view (`:476-482`, `:451-454`, `:635-644`).
  - **The page's body is read whole before the server is asked**, within `mostBody` of `routes.json`
    (10 205 952 bytes, three times `COMMAND_BODY_LIMIT` since the server counts that limit in UTF-16
    units, `test/desktop-routes.test.ts:40`): past it 413 « Requête trop volumineuse. », a read error
    400 « Requête illisible. » (`proxy.go:563-579`). A transport handed the page's body still reads it
    for its end while the answer streams, and closes the connection the answer comes on when the host
    has closed that body meanwhile (net/http's server does at the answer's first write): a stress test
    lost the current page's stream 19 times in 900 runs that way, and none in 2400 once the body was
    read whole (the core lot's flake report). Held by
    `TestAStreamOutlivesTheHostTakingThePagesBodyAway` (`proxy_test.go:566`), and by
    `TestTenReopeningsGiveNo429` (`:479`), which asks again for exactly one stream of each kind. Wails'
    Linux host closes the body only once the handler has returned
    (`pkg/assetserver/assetserver_webview.go:107-109`).
  - **States.** Before the server is ready (starting) and once it has ended (ended), `/` is a
    script-free view of the desktop's own (« sepia démarre… », `views/starting.html:12`; « L’interface
    s’est arrêtée. La fenêtre vous demande s’il faut la relancer. », `views/ended.html:12`), under
    `default-src 'none'; style-src 'self'; frame-ancestors 'none'` (`proxy.go:102`, `:340-359`). Once
    ready it is the server's document, read whole within 1 MiB and 30 s, with its root's own
    attribute `data-theme-anchor` (first on `<html`, whatever the document's `lang`) standing exactly
    once and replaced by `data-theme` and `data-language` (the choice of language kept, `system`
    where none is), the server's own headers kept (`:430-480`); a
    document of another shape is a 502 view (« La page de l’interface n’a pas la forme attendue :
    fermez sepia et rouvrez-le. », `views/broken.html:12`). `/` is never a 404, since Wails puts its
    own page in the place of a 404 there (`pkg/assetserver/assetserver.go:174-175`). The server's
    origin and key are installed at each entry into ready, and dropped with the page's token and its
    streams at ended (`proxy.go:199-230`).
  - **One page at a time, one stream of each kind per page.** `Code()` gives a code only while ready,
    one outstanding at a time (`:275-286`); a page that trades it gets a token of the proxy's own, never
    the server's key, and the page before loses its token and its streams (`:501-547`); a code already
    used answers « Ce code a déjà servi : rechargez la fenêtre. » (`:534`). A second `/api/events` or
    `/api/attention` of the page ends the one before (`:588-593`): Wails never cancels a request the
    page left (`assetserver_webview.go:109`, a request with no context), the server takes at most
    `MAX_PAGES` (8) streams of a kind (`gui/server.ts:198`), and the spike saw a 429 at the eighth
    reopening without it (`sepia-desktop.md:370-371`).
  - **The navigation policy.** Every navigation WebKit is about to start in the webview, in the main
    frame or another, and every new window, is asked of `MayNavigate` before any request leaves
    (`desktop/navigation.go`, `desktop/internal/window/window.go`): `wails://wails/` alone passes, and
    anything else is ignored and said on the desktop's error output by its scheme and host alone (« la
    fenêtre ne quitte pas sa page pour http://… »). Wails v2 has no hook for it: the webview is found
    among GTK's toplevel windows once the main loop runs (a look each 10 ms for 5 s, started at
    `OnStartup`), and its `decide-policy` is connected there; a window with no webview found is said
    once. It holds in every state of the proxy, the script-free views included: smoke (14) drops a file
    and a link on the starting view and the 502 view, a link on the ended view (its restart question
    open) and both on the ready page, and the address is never asked; seen red on the binary of
    `e689f0f`, where the three views loaded it.
    At each `DomReady`, behind it, the host brings the frame back to `wails://wails/` if it stands
    elsewhere (`desktop/main.go`; `FrameGuard`: another protocol, host or path is replaced by
    `wails://wails/`, where the proxy draws its state). `DomReady` is Wails' `WEBKIT_LOAD_FINISHED`
    (`linux/window.c:472-478`): a document that keeps a subresource pending stays until its load has
    finished, which is why the policy refuses the navigation before it starts.
  - **The page's own refusal.** The ready page refuses a drop outside its composer, `Files` or
    `text/uri-list` (`bringsAPlace`, `gui/page/composer.js`), on `dragenter` and `dragover` alike, and
    the drop: WebKit answers each step of a drag with the event that step fires, `dragenter` where the
    pointer reaches another element and `dragover` where it stays, and follows the address where that
    event was not refused (with `dragover` alone, a link dropped on the heading, the panel, the
    transcript or « Nouvelle session » loaded in the main frame on `e689f0f`). Smoke (14) and (20) hold
    that no navigation of such a drop reaches the policy, each guard seen red without the other. The
    composer takes a file (`Files`), and refuses a link alone with a word. WebKitGTK gives the page a
    file of the file manager by its address alone, which it hides (`getData("text/uri-list")` answered
    "", in the log of a run of smoke (20)), and an image pasted from the clipboard as nothing at all:
    the window's own GTK handlers on the webview see the real gestures (`desktop/bring.go`, on the
    webview `navigation.go` finds: `drag-data-received` with the drag's addresses, `drag-drop` for the
    drop itself, `key-press-event` for a Ctrl+V a device pressed, after which the host reads the
    clipboard's image), and keep what they brought in the desktop's memory for 10 s
    (`desktop/internal/brought`: read through one descriptor opened without waiting, 50 MiB at most,
    an image by its first bytes, 4 at most; a pipe or a terminal read for 2 s at most), which the
    composer asks for with the binding `Brought` and adds as a file of the page (smoke (20), (22); Jo's
    decision of 2026-12-01, after a spike). A drag whose source is the view itself (an element a script
    of the page made draggable, offering any address) is passed over, and the context of a drag the
    handlers keep is held by a reference, so that a later drag allocated at its address is never taken
    for it (smoke (23); the review of the lot).
    Wails' own file drop stays off: its message `DD:` is one a script of the page forges with any
    paths, and its native drop reaches the same dispatcher (limit (g), `D`).
- **The bindings** (`sepia-l9b.md:496-509`, Jo's D4, D5): `Code`, `PickFolder`, `Notify`,
  `OpenExternal`, `SetTheme`, `OpenInBrowser`, `Brought` since the image lot, and `SetLanguage` since
  U1 (`gui/page/desktop.js:15`; `desktop/app.go`, the struct Wails binds having these eight methods and
  no other, each handing its arguments to `desktop/internal/window/bindings.go`; smoke (1) reads the
  eight on the page). Each
  argument is checked by the page before the call (`gui/page/desktop.js:19`, `:56-98`) and again in Go
  as hostile, to the same bounds: tag 80, title 120, body 300, URL 2048, path 4096, code 512
  characters (`desktop/internal/bridge/bridge.go:20-27`). `OpenExternal` takes http or https with a
  host, no user name, nothing that does not show as itself (`:32-55`); a notification takes the tag
  `sepia` or `sepia-<thread>`, its title and body spelled out, the body's markup escaped (`:70-91`);
  the folder dialog's answer is an absolute path that shows as itself, or nothing (`:168-178`), one
  dialog at a time (`bridge/picker.go:17-25`). No binding lists a folder, reads a path or reaches the
  server. A folder from the native dialog is a typed path the server checks; a folder from anywhere
  else (the command line, a second instance, `self launch`) reaches the server's input as a launcher
  line, a proposal the user adds with a click (`supervisor.go:169-190`, `reopen.go:184-194`;
  `sepia-l9b.md:581-593`).
- **The notifier** (`desktop/internal/notify/notify.go`) is the desktop's own, on godbus: the page's
  notifications go to `org.freedesktop.Notifications` as « sepia » with its icon and a
  `desktop-entry` hint, `sepia`, the name of the entry the package installs (smoke (4)), a later
  one of a tag replacing the one before by `replaces_id`, and a click is taken only for the default
  action of an id it sent, said by the current owner of the server's name (`:63-105`). Wails' own
  notifications are never set up: they send no replaced id and no icon, and write a folder under
  `~/.config` (`notify.go:1-5`). Wails calls `InitializeNotifications` on no
  path of its own; only `runtime.InitializeNotifications` (`pkg/runtime/notifications.go:28-31`),
  which nothing of `desktop/` calls, and the page-side system call (limit (g)) do.
- **The theme (Jo, D4)**, and since U1 the choice of language (`system`, `en` or `fr`: the closed list
  of `carrier/instance/language.go`, absent or `""` being `system`), are kept in
  `<data root>/desktop/state.json` with the window's place
  (`desktop/internal/state/state.go:35-57`), read through a descriptor that follows no link, judged by
  that descriptor (a regular file of mode 0600 in a folder of mode 0700), within 64 KiB, a field out
  of shape dropped and said once (`:68-132`); written whole to a draft made anew (`O_EXCL`), synced,
  then renamed (`:160-212`). The data root itself may be a symbolic link, followed as the carrier
  follows it for its stores, what it leads to judged a private folder (`instance.DataRootFolder`, which
  the launcher's `last-project` goes through too). A choice of language is set by the binding
  `SetLanguage`, which the bridge holds to the closed list (`bridge/bridge.go:144-153`), then the
  proxy and the file keep (`window/bindings.go:99-110`); the page reloads itself, and the next
  document the proxy serves carries it. Smoke (24) measures what WebKitGTK gives the page as
  `navigator.languages`: one tag, the locale of the process (`LC_ALL`, else `LANG`) written as BCP 47
  (`fr-FR`, `fr-CA`, `en-US`; `C` under `C.UTF-8`); `LANGUAGE` and `LC_MESSAGES` are not read, and a
  locale the machine does not have (`fr_XX.UTF-8`) gives `en-US`. « Système » in the window may so
  differ from what `carrier/instance/language.go` reads of the same environment, which reads
  `LANGUAGE` and `LC_MESSAGES` and goes by the locale's name; so in the window the desktop says what
  « Système » means: `LanguageOf("system", …)` of the environment it started in, computed once
  (`proxy.SystemLanguage`, English said and taken if it ever failed), is written as
  `data-language-system` beside `data-language`, and the page reads it there in place of
  `navigator.languages`. The proxy writes the theme and the choice into the document
  (`proxy.go:239-259`, `:331-338`). The browser's cookie is unchanged.
- **Who yields (Jo, D1).** A desktop started while another interface holds the lock first asks the
  holder a bare `window`, whose answer alone says who holds it: « ok » is a desktop, which raises its
  window, is then handed the folders of the command line, and this one opens none
  (`supervisor.go:131-144`, `:387-427`). A path that is not a folder is said on the error output and
  sent nowhere, and what the desktop answers of a folder it did not take is said there too: neither
  is read as « no desktop » (`proposals`, `:177-190`). Otherwise the window opens, looks at the lock
  once more (a desktop that took the lock and had not bound its socket at the first look answers by
  then), and asks « sepia est déjà ouvert dans votre navigateur (ou dans un terminal). Le fermer et
  ouvrir sepia ici ? Ses sessions en cours seront arrêtées ; leurs transcriptions restent. »
  (`desktop/internal/supervisor/decisions.go:29`). « Non » sends `open` where a launcher answers,
  bringing its page forward, and quits. « Oui » looks at the
  lock again (a freed lock is taken, a desktop that now answers `window` is handed the folders), runs
  the carrier's own `self quit` with its output on the desktop's error output, redacted and spelled
  out, then polls the lock for 12 s from the start of `self quit`; a pid in the lock that changes
  meanwhile is another start, read again; a lock still held is said, « L’interface déjà ouverte ne
  s’est pas arrêtée en 12 s : sepia ne peut pas s’ouvrir ici. », and the desktop exits with 1
  (`decisions.go:31-98`, `:125-148`; `sepia-l9b.md:555-579`).
- **Restart.** A server that ends otherwise than with 143 or 130 is asked about once the page shows
  the ended view: « L’interface s’est arrêtée (…). », the journal's tail under « Dernières lignes de
  son journal, sans ses codes : », then « La relancer ? »; « Non » quits (`supervisor.go:195-254`).
  Every native question goes through one `ask()`, a mutex held over the whole dialog and its premise
  read again before and after, so that a quit decided meanwhile drops the answer
  (`supervisor.go:310-330`). Every text a dialog shows is spelled out, its runs of more than 80
  characters without a space folded, then every `%` written twice, since GTK reads the message as a
  format (`bridge.go:181-214`;
  `internal/frontend/desktop/linux/window.c:715-719`). A quit decided while a question is open ends
  the process (`supervisor.go:386-393`, `os.Exit`) with the question still open: smoke (18) sees a
  desktop asked to quit under its restart question end with 0.
- **Closing the window (Jo, D2)** asks only while a server is ready and its attention snapshot counts
  sessions at work or waiting for an answer (`atWork`, computed by the server, `gui/server.ts:292`,
  `:813`): « N session(s) travaillent ou attendent votre réponse : quitter les arrête. Quitter ? »,
  and asks anyway when the snapshot cannot be read within 2 s (« L’état des sessions n’a pas pu être
  lu : quitter arrête celles qui tournent. Quitter ? ») (`decisions.go:169-170`, `:176-210`). The
  snapshot is read straight from the server with the key, one deadline over the dial, the headers and
  the first line, that line alone within 16 MiB, the answer closed in every outcome (`:216-250`). One
  close decision at a time; once the desktop quits, the window goes at once (`:180-187`;
  `sepia-l9b.md:375-387`).
- **The browser beside the window (Jo, D5).** The binding `OpenInBrowser` opens the latest address the
  server printed, a code no page used yet, in the user's browser, and nothing while no server is ready
  (`supervisor.go:350-356`); no control of the page calls it. The desktop entry the package installs
  starts `/usr/bin/sepia-desktop`, with two actions: « Quitter sepia » (`sepia self quit`) and « Ouvrir
  dans le navigateur » (`sepia self launch`, which hands the desktop that holds the lock a folder to
  propose and has it open its latest address; smoke (8)) (`debian/sepia.desktop`).
- **The logger.** Wails' `options.Logger` is the desktop's (`desktop/internal/bridge/logger.go`,
  `desktop/main.go:188`): every line, a page's own logs included, written to the desktop's error
  output as « sepia-desktop: <level>: <message> », spelled out (a line end too) and cut at 512
  characters (`logger.go:15`, `:28-35`). Its `Fatal` writes its line and returns; Wails then exits
  (limit (g)): smoke (19), a page's script logging at level `F`, sees the desktop end at once with 1,
  its line written out, and no server nor pi of the run left within 1 s.
- **Signals and its own words.** SIGTERM and SIGINT let everything go, as a quit does, and end the
  desktop with 128 and the signal's number whichever handler runs first: Wails installs one of its own,
  which would quit with 0 (`desktop/main.go:132-143`, `:216-218`; smoke (18), 143). `--help` and `-h`
  print the usage in French and end with 0 before anything is read or started (`desktop/main.go:44-50`,
  `:60-65`); any other word that starts with `-` is no folder and is passed over
  (`desktop/internal/bridge/bridge.go:243-245`), and the window opens. The desktop finds `sepia` in the
  folder of its own real path (`desktop/main.go:244-255`), which is why the package puts both in
  `/usr/bin`.
- **The build (F1).** `task desktop` runs on the host outside devbox, with `/usr/local/go`, the
  system's pkg-config, the tags `desktop,webkit2_41,production` and `-trimpath -buildvcs=false`;
  `task desktop:check` refuses a binary linked against `/nix/store`, one that links no
  `libwebkit2gtk-4.1` or links `libwebkit2gtk-4.0`, one whose tags are not exactly those three or
  name `debug` or `devtools`, one built without cgo, and one built without `-trimpath` or with a
  version-control stamp, on which two builds of one tree giving one file rests (`Taskfile.yml:154-165`,
  `:167-170`, `scripts/desktop-check.sh`; each refusal held alone in `test/desktop-check.test.ts`).
  Without `webkit2_41` cgo asks for WebKitGTK 4.0, whose development files this host lacks, and the
  build fails; a build without `production`, or with `debug`, links no frontend at all (no WebKitGTK in
  `ldd`); `debug` or `devtools` would turn the inspector on (`sepia-desktop.md:122-124`). Two builds,
  and two with cold Go caches, give one file (the build of the window's lot: sha256 `4c8abaf9…`,
  14 669 000 bytes, the lot's report, a third build here the same; the binary of each later tree is
  another, as its sources are). `task setup` downloads the desktop's modules (`Taskfile.yml:47`) so
  that `desktop:test` runs without network.
- **The engine** (L9B-5, `37b202b`). `sepia-desktop` is an agent program that starts pi
  (`AGENT_PROGRAMS`, `extensions/permissions/engine.ts:298-325`), and asking it for `--help` or
  `--version` counts as starting it (`ANSWERS_NO_VERSION`, `:300`, `:1759-1763`): `--version` is no
  option of it and opens the window; `--help` answers before any window, which the rule does not
  tell apart. A built-in deny refuses writing `<XDG_RUNTIME_DIR>/sepia/**`, `<data root>/run/**`
  and `<data root>/desktop/**`, each written from the session's environment through the path the
  kernel reaches, never by name
  (`interfaceRules`, `extensions/permissions/index.ts:241-258`, `:880-882`; the data root and runtime
  folder read as the carrier reads them, `extensions/shared/data-root.ts:17-33`, held against the
  carrier's own function by `test/data-root.test.ts`).

## Consequences

- **A second, dynamically linked binary**, built on the host and reproducible on that machine only:
  a WebKit upgrade on the host changes it, and the `.deb` follows the host (`sepia-l9b.md:1016`).
  The package stages `/usr/bin/sepia-desktop` beside `/usr/bin/sepia`, both 0755, and says two builds
  of one tree give one `.deb` on one machine (`scripts/deb.mjs:2-13`, `:206-210`). Its `Depends` is
  computed by `dpkg-shlibdeps` on the staged program, run in a scratch folder of the build's own that
  holds a minimal source control and the program under `debian/sepia/` beside a `DEBIAN` folder, with
  the machine's tools alone on the PATH (`dependsOf`, `scripts/deb.mjs:116-143`): on this machine
  `libc6`, `libgdk-pixbuf-2.0-0`, `libglib2.0-0t64`, `libgtk-3-0t64`, `libjavascriptcoregtk-4.1-0`,
  `libsoup-3.0-0` and `libwebkit2gtk-4.1-0`. `test/package/deb.test.ts` holds it to every library the
  machine's `ldd` names for the unpacked program: what the program needs by name is of a package
  `Depends` names, and each of the 127 libraries is of a package in the installed closure of those.
  The description no longer says « sans rien installer d'autre » (`debian/control`). The package is
  named `sepia-code` (`debian/control:1`): Ubuntu's and Debian's archives hold a `sepia`, an Emacs mode
  for Perl at 0.992, which an upgrade installed over this application's `sepia` on this machine. It conflicts
  with and replaces `sepia (<< 0.2)`, this application's package alone, and keeps its docs under
  `/usr/share/doc/sepia-code` (`scripts/deb.mjs:36-43`), where Ubuntu's `sepia` keeps its own under
  its name: the two install side by side. A gate without
  network needs Wails' modules in the Go module cache (`task setup`), and the notifier's tests need
  `dbus-daemon` on the host (`desktop/internal/notify/notify_test.go:56-58`).
- **WebKitGTK is a second engine to audit.** Browser mode stays held by the Chromium end-to-end tests;
  the window by a WebKit smoke under Xvfb in a confinement (`env -i`, `unshare`, `dbus-run-session`,
  `xvfb-run` at 1440×900, a fake notification server and a fake `xdg-open`), whose 23 scenarios each
  assert their facts and end the run non-zero when one is false, each seen red on a defect of its own
  planted in a copy (`scripts/desktop-smoke/`, `task desktop:smoke`, `Taskfile.yml:172-179`). It
  found a defect no Chromium test could: WebKitGTK gives a file dragged from a GTK program the types
  `text/uri-list` and `text/html`, never `Files`, and the page left for the file. The review of the
  wave found the next one: a drop is answered by the event of its last step, `dragenter` as well as
  `dragover`, and a link dropped outside the composer took the main frame. In
  WebKitGTK at `wails://`: `document.cookie` stays empty, `Notification` answers `denied`,
  `target=_blank` does nothing, the clipboard works from a click (spike (c)–(f),
  `sepia-desktop.md:361-370`); Wails' theme setters are no-ops
  (`internal/frontend/desktop/linux/frontend.go:280-290`).
- **One origin for every folder** (round 2, `sepia-desktop.md:7-10`): a flaw of the page reaches every
  project, in the window as in the browser.
- **The desktop keeps the lock with no live server** while a server starts and once one has ended,
  which the browser launcher never does; `self quit` reaches it there through `quit` on the socket
  (`carrier/launch.go:703-711`; `sepia-l9b.md:416-418`).
- **`self quit` ends every interface of the user**, other agent directories included
  (`carrier/launch.go:606-662`). D1's take-over is not atomic: two « Oui » in the same instant both
  run `self quit`; the desktop that takes the lock keeps it, and the other sees the pid change, hands
  it its folders and quits (`decisions.go:56-73`, `:80-98`, `TestTwoDesktopsInD1HandOffToTheOneThatTookTheLock`,
  `supervisor_test.go:925`); a `self quit` that starts once the first desktop's server is up ends that
  server too, since it ends every interface (read, not run); `self quit` signals by pid number
  (`sepia-l9b.md:989-994`).
- **Limit (g), widened to the main frame (Jo, D6).** A script of the page posts to Wails through
  `processBindingMessage`, and Wails accepts the message by the ORIGIN of the frame that sends it, not
  by the frame (`internal/frontend/desktop/linux/frontend.go:194`, `:258-273`, `:584-592`;
  `internal/frontend/originvalidator/originValidator.go:15-23`, `:46-57`); the runtime is in the
  page's document (`pkg/assetserver/assetserver.go:140-180`, `:200-205`), and Wails answers
  `GET /wails/runtime.js` and `/wails/ipc.js` itself, before the proxy and whatever the Host
  (`assetserver.go:126-136`); `/wails/runtime` would be Wails' only with a runtime handler (`:129`),
  and nothing calls `UseRuntimeHandler` (`:95`) in v2.14.0: it reaches the proxy, which has no such
  route (read, not run). Any script that runs in the page reaches, by the prefixes of Wails'
  dispatcher (`internal/frontend/dispatcher/dispatcher.go:53-79`):
  - `L`: the logs. In production Wails hands the logger only Error and Fatal
    (`pkg/options/options.go:153-154`, `internal/app/app_production.go:46`), and `LS<n>` sets the
    level from the page (`dispatcher/log.go:39-44`), after which every level reaches the desktop's
    logger, which writes every level but trace: Wails writes there the result of each binding call
    (`dispatcher/calls.go:62`, `:84`, `securecalls.go:50`), a one-time code of `Code()` and a folder
    of `PickFolder()` among them (`desktop/internal/bridge/logger.go`). A log at level `F` ends the
    application at once: `os.Exit(1)` once the logger's `Fatal` returns (`runtime/desktop/log.js:91-93`,
    `dispatcher/log.go:37-38`, `internal/logger/custom_logger.go:92-94`,
    `internal/logger/default_logger.go:104-106`), with no `OnBeforeClose` (only `Frontend.Quit` runs
    it, `linux/frontend.go:420-429`), no `OnShutdown` and no Go defer. Its outcome is a kill's:
    `Pdeathsig` ends the server and its threads, D2 is not asked, and the state file is not written.
    The desktop's logger writes the line first, and the desktop ends with 1 (smoke (19));
  - `E`: events (`EX<name>` removes the listeners the Go side registered for an event,
    `dispatcher/events.go:28-30`, `runtime/events.go:63-65`: the desktop registers none; the page's
    own listener of `sepia:fil` is the page's, which a script in it may change as anything of it);
  - `C` and `c`: the bindings, and the system calls named `:wails:…` (`dispatcher/calls.go:28-29`,
    `dispatcher/systemcalls.go:14`, `:28`): the window and screen reads (`WindowGet*`,
    `ScreenGetAll`, `Environment`, `:31-48`), the clipboard read and write (`:49-62`), and Wails'
    notifications (`:64-158`). The desktop never sets those up (Decision, the notifier), so they run
    only when a script asks: `InitializeNotifications` names the application by the base name of its
    executable, connects a session bus of its own and, loading the categories, creates
    `sepia-desktop` at 0755 in the user's configuration folder (`os.UserConfigDir`:
    `$XDG_CONFIG_HOME`, else `~/.config`; `linux/notifications.go:48-76`, `:365-377`, `:404-408`);
    after it, notifications of any text and their removals reach the notification server; and
    `RegisterNotificationCategory` writes `notification-categories.json` at 0644, into
    `~/.config/sepia-desktop`, or into `~/.config` itself while `InitializeNotifications` has not run
    and the application's name is still empty (`:56`, `:264-275`, `:380-397`; read, not run). No
    built-in rule covers those paths: what writes them is the desktop, at the page's request;
  - `W`: window operations;
  - `B`: `BO:`, opening an address of any scheme Wails' blocklist and its character checks let
    through, with `xdg-open` (`dispatcher/browser.go:14-17`, `linux/browser.go:12-22`,
    `utils/urlValidator.go:25-27`, `:45-55`);
  - `D`: `wails:file-drop` emitted with any paths (`dispatcher/draganddrop.go:9-32`); nothing of
    `desktop/` listens for it, and no listener may be added: what a drop brings is taken from the
    window's own GTK handlers alone, which a script reaches only by a drag it starts in the page, and
    those handlers pass over a drag whose source is the view (smoke (22): a forged `DD:` naming a file
    brings nothing; (23): a page's own drag of a file's address brings nothing);
  - the binding `Brought`: a script of the page takes, once and within 10 s, what a real drop or a
    real Ctrl+V of the user brought to the window, before the composer would; it cannot make one: a key
    it makes is no key of GTK's, and a drag it starts is passed over;
  - `Q`, `S` and `H`: quit (through `OnBeforeClose`, so D2), show, hide;
  - and, before the dispatcher, the five messages Wails' frontend takes itself
    (`linux/frontend.go:465-526`): `DomReady`, which runs the desktop's `OnDomReady` (the frame guard,
    a no-op at `wails://wails/`; the window's place is set at the first one alone), `drag` and
    `resize:<edge>`, a move or a resize of the window begun with no button pressed,
    `wails:showInspector`, which opens nothing in the production build, and `runtime:ready`.

  The barrier is the page's CSP (`script-src 'self'`, no inline script, no eval), the closed DOM of
  `gui/page/dom.js` and the Markdown parsed into a closed tree. The page's own code calls only
  `EventsOn` and `Quit` of the runtime (`gui/page/desktop.js:17`, `:101-110`), never `BO:`, the
  clipboard read nor a log at level `F`, and only `gui/page/desktop.js` names `window.go`,
  `window.runtime` or `window.webkit` (`test/gui-page.test.ts:128-140` reads the sources). A script
  past that barrier could already end every session through `/api/end` or an `abort` on
  `/api/command` (`gui/server.ts:86-87`, `:849`; `gui/protocol.ts:20`): D2 guards the user's
  gesture, not hostile script.
- **The desktop process reads `LD_*`, `GTK_*` and `WEBKIT_*`** from whoever starts it, within the
  same-user scope. It hands the server the environment it started with, before the window sets its
  own variables (`children.go:85-87`; `WEBKIT_DISABLE_DMABUF_RENDERER=1` and, where the desktop portal
  says the system prefers dark, `GTK_THEME=Adwaita:dark`, each only where the user set nothing, as
  iterion does: `Prepare`, `desktop/internal/window/window.go:37-55`; smoke (1) sees neither in the
  server's environment and the first in WebKit's web process), and the carrier rebuilds the
  environment before node, dropping the families that load code (`LD_`, `NODE_`, `OPENSSL_`, `JITI_`;
  `carrier/environment.go:83`, `:128-147`; `sepia-l9b.md:397-404`).
- **The deny rules follow the session's environment only.** A session started with another
  `XDG_RUNTIME_DIR` or `XDG_DATA_HOME` than the interface's does not cover the interface's folders; a
  relative `XDG_RUNTIME_DIR` gives no rule on it; where the data root cannot be read the session says
  « Permissions : <la raison> Ses dossiers run/ et desktop/ ne sont donc pas protégés dans cette
  session. » and writes no rule on `run/` and `desktop/` (`extensions/permissions/index.ts:831-832`).
  In bypass, a line that writes there without naming the paths passes (`find … -delete`,
  `tar -C … -x`, by a probe of L9B-5), and `acceptEdits` asks about it. No rule names the folders
  Wails' notifications write under the user's configuration folder (limit (g)).
- **Inherited limits** (`sepia-l9b.md:1020-1024`): the address in `xdg-open`'s argv when the browser
  is opened beside the window (`carrier/instance/reopen.go:255-277`); the loopback reachable by other
  local users, the key required; the reopen socket answering any process of the same uid (a
  proposal, or `quit` of the desktop, which such a process can already do by a signal); a same-uid
  process reading the desktop's output pipe through `/proc/<pid>/fd`.
- **A wedged server** ignores SIGTERM. On a quit the desktop kills its group after 10 s
  (`children.go:319-333`, `supervisor.go:75`); after a `kill -9` of the desktop it survives with its
  threads, and `self quit` cannot end it either; the next desktop's D1 then says it after 12 s. No
  watchdog (`sepia-l9b.md:996-999`).
- **Exit 143 is ambiguous**: `self quit`, a logout and any other SIGTERM look alike to the desktop,
  which quits without asking on 143 or 130, before the server printed its first address as after
  it, a `self quit` in that window included (`endedByTheUser`, `supervisor.go:220-223`, `:230-233`,
  `:256-260`; `sepia-l9b.md:1005`).
- **The shortcut and the window** are tied by `StartupWMClass=sepia-desktop`, the instance of the
  window's class as GTK sets it from the program's name (`desktop/main.go:207`, `ProgramName`;
  `g_set_prgname`, `linux/frontend.go:241-244`); smoke (1) reads `"sepia-desktop", "Sepia-desktop"` and
  holds the instance to the entry's `StartupWMClass` (red with another value). GNOME tries the instance
  first; not seen on a real GNOME, under X11 or Wayland.
- **`dbus.ConnectSessionBus()` takes no context** (`desktop/main.go:89`): a session bus that accepts
  the connection and never answers holds the desktop before its window (read, not run).
- Not covered: macOS, Windows, AppImage, auto-update, a keychain, a tray (Wails v2 has none on Linux),
  a server that outlives the window (`sepia-l9b.md:1028-1035`).

The spike's findings (`sepia-desktop.md:354-385`, `.claude/worktrees/desktop-spike/.scratch/spike/
REPORT.md`), on a minimal Wails host built on this host's WebKit with no `/nix/store` in `ldd` and no
WebKit variable under Xvfb:

- holds: (a) streams pass chunk by chunk, 0–3 ms each; (b) the page's CSS, 0 of 1152 texts under AA
  per scheme; (c) the clipboard with a click; (g) a document at a path that does not end in `/`
  gets no runtime (`assetserver.go:248-255`); (h) origins kept apart; (i) the context menu offers
  Paste and no inspector;
- does not hold, fallback proven: (d) the theme cookie, so the desktop keeps the theme; (e)
  `Notification`, so the desktop sends D-Bus notifications (the spike through Wails', the desktop
  through its own notifier); (f) `target=_blank`, so links go through `OpenExternal`; (a′) an
  abandoned stream lives up to 15 s, so one stream per page;
- decided by Jo: (j) the carrier's pin; (g′) the runtime reachable from the page, limit (g);
- confirmed: (k) any session-bus peer hands Wails' single instance a folder, so C1 is not used.

Seen in WebKit by the smoke, under Xvfb: the L9-A page in the window in both schemes, its trade, its
streams and a thread of the scripted model (1), (2); ten reloads with one trade each and no 429, the
desktop's pipes back to their number (3); a notification, its click raising the window from its icon
and selecting the thread, a click said by another process of the bus refused, D2 asked and answered
(4); links by both buttons (5); a second desktop handing its folder to the first, one naming a
missing path and one a file among them (6); folders of the command line and of `self launch` as
proposals (7), (8); `self quit` (9), (18); the restart question with the widest tail inside the
screen, a data root that is a symbolic link (18); a `kill -9` of the desktop leaving no server nor
pi within 1 s (10); D1 both ways (11); the theme kept and drawn at the first frame (12); an inline
script and a `javascript:` address refused under the page's policy (13); a file and a link dropped
on the views and the page, never followed, the navigation policy refusing the views' and the page
refusing its own (14); no menu of WebKit on a link (15); a prompt of about 3 MiB through the scheme
handler (16); the system's folder dialog (17); a fatal log (19); a link dropped on a thread with a
draft, which keeps both, and a file of the file manager dropped on the composer, said (20); Ctrl and
the key labelled A of a French keyboard, which quits nothing, and Ctrl+Q under AZERTY and a Russian
layout (21).

Not verified:

- `blocking="render"` after Wails' classic scripts, and `hasFocus` in a window behind others
  (`sepia-l9b.md:975-983`): no scenario asserts either;
- rendering on a real GPU: the spike and the smoke ran under Xvfb with software EGL, and
  `WEBKIT_DISABLE_DMABUF_RENDERER` is iterion's answer to black windows on NVIDIA, hybrid or VM
  setups (`sepia-l9b.md:985`);
- that « Système » follows a change of the system while the desktop runs: `GTK_THEME` is set once,
  at its start (`window.go:41-55`; `sepia-l9b.md:402`);
- a stream WebKit stops reading while its page stays keeps one goroutine and one descriptor
  (inferred, `sepia-l9b.md:1007-1010`; smoke (3) counts the pipes after reloads, not this);
- Wails' notifications and categories as a page script drives them (limit (g)): read, not run;
- notification servers other than the smoke's fake: GNOME and KDE treat the default action
  differently (`sepia-l9b.md:1018`);
- the labels of GTK's buttons and of WebKit's menu under `fr_FR` (`sepia-desktop.md:383-385`): the
  smoke runs under `C.UTF-8`;
- the installed package: `apt` resolving its `Depends`, the shortcut in a real menu.

## Order of work

0. The carrier's pin, its test seen red without it (L9B-0, `85ea228`).
1. `carrier/instance`, `self gui --desktop`, `window` and `quit` on the socket, the socket bound
   before the server, `atWork` (L9B-1, `85ea228`, `9eec1d3`).
2. The page's desktop mode, `gui/page/desktop.js` (L9B-2, `9db2657`), beside
3. the desktop's core without Wails: proxy, children, supervisor, bridge, state file, notifier
   (L9B-3, `1a5f2d4`).
4. The window, its build on the host and the WebKit smoke as a gate (L9B-4, `60b27d9`).
5. The engine: `sepia-desktop` an agent program, the three deny rules (L9B-5, `37b202b`).
6. The package of both binaries, the docs and this ADR checked against the merged code (L9B-6).
7. A cross-family adversarial review of the wave, `task check:standalone`, the host's
   `desktop`, `desktop:check`, `desktop:smoke` and `test:deb`, a full mutation pass (L9B-7).
