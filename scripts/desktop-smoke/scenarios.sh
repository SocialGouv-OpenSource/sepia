#!/bin/bash
# The scenarios of the desktop's smoke (plan sepia-l9b §10, L9B-4), sourced by inner.sh: s<n> is
# scenario (n). Each checks its facts with `fact`; a fact that is only a picture is a screenshot
# beside a fact that is checked.

# The policy of the page as the server sends it (gui/security.ts).
page_csp() { sed -n 's/^export const CSP = "\(.*\)";$/\1/p' "$SMOKE_CHECKOUT/gui/security.ts"; }
# The page is ready once it opened on a new session's draft (openAtStart of gui/page/threads.js): the
# line of its connection says the draft's, in French and in English.
READY_LINE="Nouvelle session : rien n’est créé avant le premier envoi."
READY_LINE_EN="New session: nothing is made before the first send."
EIGHT='["Brought","Code","Notify","OpenExternal","OpenInBrowser","PickFolder","SetLanguage","SetTheme"]'

# quit_by_keys <name>: Ctrl+Q in the window, which asks nothing while no session works (D2).
quit_by_keys() {
	local w; w=$(main_window)
	xdotool windowfocus --sync "$w" 2>/dev/null; sleep 0.3
	xdotool key ctrl+q
	log "ctrl+q in $w"
}

# json <json> <jq filter>: the filter's answer, compact.
json() { jq -c "$2" <<< "$1" 2>/dev/null; }

# webkit_has <pair>: a web process of WebKit the desktop started carries the pair in its environment.
webkit_has() {
	local p
	for p in $(processes WebKitWebProcess); do tr '\0' '\n' < "/proc/$p/environ" 2>/dev/null | grep -qx -- "$1" && return 0; done
	return 1
}
# ready_page <ms>: the probe of the page reports the server ready.
ready_page() { within "$1" ready_now; }
ready_now() { ready_in "$READY_LINE"; }
# ready_in <line>: the probe of the page reports that ready line.
equal_file_language() { [ "$(jq -r .language "$STATE" 2>/dev/null)" = "$1" ]; }
ready_in() { local r; r=$(probe '{"do":"report"}' 3000) && [ "$(json "$r" .connection)" = "$(jq -cn --arg l "$1" '$l')" ]; }

s1() {
	# (1) The cold start: the window at once on the starting view, then the page of the interface,
	# in both schemes, with Wails' runtime injected under the page's own policy.
	local theme w r
	for theme in light dark; do
		kept_theme "$theme"
		rm -f "$R/release" "$R/proxy.log" "$R/commands"
		SMOKE_HOLD=1 SMOKE_PLANT=1 start_desktop "$theme" wrap
		fact "($theme) the window opens while the server is held" within 20000 has_windows 1
		w=$(main_window)
		sleep 1.5
		eval "$(settled "$w")"
		shot "starting-$theme"
		fact "($theme) the starting view is drawn on the ground of its scheme" is_ground "$(pixel "starting-$theme" $((X + 12)) $((Y + 12)))" "$theme"
		fact "($theme) the starting view draws its text" more "$(colours "starting-$theme" "360x100+$((X + WIDTH / 2 - 180))+$((Y + HEIGHT / 2 - 50))")" 2
		fact "($theme) no server runs while its start is held" none_of gui/server.ts
		if [ "$theme" = light ]; then
			local held; held=$(cat "$R/held.pid" 2>/dev/null)
			fact "the server is handed SEPIA_GUI_LOCK_FD once, as 3" equal "$(tr '\0' '\n' < "/proc/$held/environ" | grep -c '^SEPIA_GUI_LOCK_FD=3$') $(tr '\0' '\n' < "/proc/$held/environ" | grep -c '^SEPIA_GUI_LOCK_FD=')" "1 1"
			fact "the server's descriptor 3 is the interface's lock" equal "$(readlink "/proc/$held/fd/3")" "$(instance_dir)/lock"
			fact "the server is not handed the window's WebKit and GTK variables" bash -c '! tr "\0" "\n" < "/proc/$1/environ" | grep -qE "^(WEBKIT_DISABLE_DMABUF_RENDERER|GTK_THEME)="' _ "$held"
			fact "the window's WebKit runs with its DMA-BUF renderer off" webkit_has WEBKIT_DISABLE_DMABUF_RENDERER=1
			fact "the window's class is the program's name" has <(xprop -id "$w" WM_CLASS) '"sepia-desktop"'
			# GNOME ties a window to the shortcut that started it by the instance of its class.
			local class startup
			class=$(xprop -id "$w" WM_CLASS); startup=$(sed -n 's/^StartupWMClass=//p' "$SMOKE_CHECKOUT/debian/sepia.desktop")
			log "WM_CLASS: $class; StartupWMClass: $startup"
			fact "the window's class is the StartupWMClass of the shortcut the package installs" equal "$(sed -n 's/^WM_CLASS(STRING) = "\([^"]*\)", "[^"]*"$/\1/p' <<< "$class")" "${startup:-<no StartupWMClass>}"
			fact "the window carries the icon" has <(xprop -id "$w" _NET_WM_ICON) "Icon"
			fact "the window is no narrower than 720 pixels" has <(xprop -id "$w" WM_NORMAL_HINTS) "minimum size: 720 by"
			fact "the window is titled sepia" has <(xprop -id "$w" WM_NAME) '"sepia"'
		fi
		touch "$R/release"
		fact "($theme) the page loads in the window" within 40000 loaded 1
		r=$(last_load)
		log "load: $r"
		fact "($theme) the page stands at wails://wails/" equal "$(json "$r" .href)" '"wails://wails/"'
		fact "($theme) the document carries the theme kept" equal "$(json "$r" .theme)" "\"$theme\""
		fact "($theme) the page has the eight bindings, and no other" equal "$(json "$r" .bindings)" "$EIGHT"
		fact "($theme) Wails' runtime is in the page" equal "$(json "$r" .runtime)" '"object"'
		fact "($theme) the inline script planted in the document did not run" equal "$(json "$r" .inline)" false
		fact "($theme) the page trades its code and says the server ready" ready_page 30000
		r=$(probe '{"do":"csp"}')
		fact "($theme) the document keeps the server's policy" equal "$(json "$r" .csp)" "$(jq -cn --arg c "$(page_csp)" '$c')"
		fact "($theme) the page's attention stream reaches the server" has "$R/proxy.log" '"ev":"answer","method":"POST","route":"/api/attention","status":200'
		r=$(probe '{"do":"report"}')
		if [ "$theme" = light ]; then fact "(light) the page is drawn light" luminous "$(srgb "$(json "$r" .bg)")"
		else fact "(dark) the page is drawn dark" dim "$(srgb "$(json "$r" .bg)")"; fi
		sleep 1
		shot "page-$theme"
		quit_by_keys
		fact "($theme) Ctrl+Q with no session at work quits at once, with 0" ends_with "$theme" 20000 0
		fact "($theme) the server ends with the window" within 5000 none_of gui/server.ts
		mv "$R/proxy.log" "$R/proxy-$theme.log"; mv "$R/commands" "$R/commands-$theme"
	done
	fact "no folder of the desktop's is made under the configuration folder (Wails' notifications are never set up)" test ! -e "$XDG_CONFIG_HOME/sepia-desktop"
	fact "the desktop says nothing in clear of the inline script" lacks "$R/desktop-light.log" "inline-ran"
}

# ready_wrapped <name> [arguments…]: a desktop whose server goes through the test proxy, its page
# ready in the window.
ready_wrapped() {
	local name=$1; shift
	SMOKE_PLANT=1 start_desktop "$name" wrap "$@"
	within 60000 loaded 1 && ready_page 30000
}
# typed <text>: keys typed in the window, as the user types them, then Entrée.
typed() {
	local w; w=$(main_window)
	xdotool windowfocus --sync "$w" 2>/dev/null; sleep 0.2
	xdotool type --delay 40 "$1"; sleep 0.2
	xdotool key Return
	log "typed $1"
}
messages_hold() { local r; r=$(probe '{"do":"text","sel":"#messages"}' 3000) && grep -qF -- "$1" <<< "$(json "$r" .text)"; }

s2() {
	# (2) A thread of the scripted model, in the window: the page makes it from what is typed, and
	# what the model answers reaches the page through the streams.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	new_session
	fact "the composer takes the focus" within 20000 composer_ready
	typed "Bonjour de la fumée"
	fact "the page makes a thread on the server" within 20000 has "$R/proxy.log" '"ev":"answer","method":"POST","route":"/api/new","status":201'
	fact "the page sends the prompt" within 20000 has "$R/proxy.log" '"ev":"answer","method":"POST","route":"/api/command","status":200'
	fact "the thread's pi runs" within 30000 pi_up
	fact "the page holds the thread's events stream" within 20000 has "$R/proxy.log" '"ev":"answer","method":"POST","route":"/api/events","status":200'
	fact "what the model answers is drawn in the window" within 30000 messages_hold "Réponse : Bonjour de la fumée"
	shot thread
}

s3() {
	# (3) Ten reloads in 15 s with the streams moving: one trade each and no 429; 5 s after the last,
	# the desktop's pipes are back to their number, and one stream of each kind lives.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local desktop before after i r
	desktop=$(pid_of one)
	new_session
	within 20000 composer_ready || fail "the composer takes the focus"
	typed "Une session pour les flux"
	within 30000 messages_hold "Réponse : Une session pour les flux" || fail "the thread answers before the reloads"
	sleep 5
	before=$(pipes "$desktop")
	local streams_before=$(( $(open_streams /api/attention) + $(open_streams /api/events) )) streams_after
	ss -tnp > "$R/sockets-before.txt" 2>&1; ls -la /proc/"$desktop"/fd > "$R/fd-before.txt" 2>&1
	log "pipes before: $before; streams: attention $(open_streams /api/attention), events $(open_streams /api/events)"
	local t0 ready=0; t0=$(now)
	for i in 1 2 3 4 5 6 7 8 9 10; do
		command_probe '{"do":"reload"}' > /dev/null
		within 5000 loaded $((i + 1)) && within 4000 ready_now && ready=$((ready + 1))
	done
	fact "ten reloads take at most 15 s" test $(( $(now) - t0 )) -le 15000
	fact "each of the ten pages traded its code and says the server ready" equal "$ready" 10
	sleep 5
	after=$(pipes "$desktop")
	streams_after=$(( $(open_streams /api/attention) + $(open_streams /api/events) ))
	log "pipes after: $after; streams: attention $(open_streams /api/attention), events $(open_streams /api/events)"
	ss -tnp > "$R/sockets-after.txt" 2>&1; ls -la /proc/"$desktop"/fd > "$R/fd-after.txt" 2>&1
	fact "no stream is answered 429" lacks "$R/proxy.log" '"status":429'
	# Each live stream of the page holds one pipe of Wails' answer, both its ends in the desktop.
	fact "the reloads leave no pipe in the desktop (its pipes, less two for each live stream, as before)" equal "$(( after - 2 * streams_after ))" "$(( before - 2 * streams_before ))"
	fact "one attention stream lives, the current page's" equal "$(open_streams /api/attention)" 1
	fact "at most one events stream lives" test "$(open_streams /api/events)" -le 1
	r=$(probe '{"do":"report"}')
	fact "the last page shows no error" equal "$(json "$r" .error)" '""'
}

s4() {
	# (4) A notification of a thread the window does not show reaches the notification server; its
	# click brings the window forward and selects the thread. A click said by another process of the
	# bus is not taken.
	echo '{"lead":[{"tool":"bash","args":{"command":"touch fait-par-le-fil.txt"}}]}' > "$R/script.json"
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	fact "the smoke has a key of the server" with_key
	local thread id r w opened
	# What the window shows at its opening (its new session's draft): a thread made beside it is not
	# shown until its notification is clicked.
	opened=$(json "$(probe '{"do":"report"}')" .heading)
	fact "the window opens on a new session's draft" grep -q "Nouvelle session" <<< "$opened"
	thread=$(new_thread)
	fact "a thread is made beside the window" test -n "$thread"
	prompt "$thread" "Fais-le." > /dev/null
	fact "the notification reaches the notification server" within 30000 has "$R/notify.log" '"method":"Notify"'
	r=$(grep '"method":"Notify"' "$R/notify.log" | tail -1)
	log "notified: $r"
	fact "the notification is the application's (app, icon, desktop entry)" equal "$(jq -c '[.args.app,.args.icon,.args.entry]' <<< "$r")" '["sepia","sepia","sepia"]'
	fact "it says the question that waits" equal "$(jq -r .args.body <<< "$r")" "Une question attend votre réponse."
	fact "its title names the thread as the server does" grep -qE '^sepia · Fil [0-9]+ · ' <<< "$(jq -r .args.summary <<< "$r")"
	fact "it has its default action" equal "$(jq -c .args.actions <<< "$r")" '["default","Ouvrir"]'
	id=$(jq -r .args.id <<< "$r")
	r=$(probe '{"do":"report"}')
	fact "the window shows no thread before the click" equal "$(json "$r" .heading)" "$opened"
	gdbus emit --session --object-path /org/freedesktop/Notifications --signal org.freedesktop.Notifications.ActionInvoked "uint32 $id" "'default'" > "$R/forged.log" 2>&1 || fail "the forged click is said on the bus"
	sleep 2
	r=$(probe '{"do":"report"}')
	fact "a click said by another process of the bus is not taken" equal "$(json "$r" .heading)" "$opened"
	metacity --display="$DISPLAY" --replace > "$R/metacity.log" 2>&1 &
	sleep 2
	w=$(main_window)
	xdotool windowminimize --sync "$w" 2>/dev/null
	fact "the window is minimised before the click" within 5000 is_iconic "$w"
	gdbus call --session --dest org.freedesktop.Notifications --object-path /org/freedesktop/Notifications --method org.sepia.Smoke.Click "$id" > /dev/null
	fact "the click brings the window back" within 5000 is_viewable "$w"
	fact "the click selects the thread" within 10000 heading_is_not "$(jq -r . <<< "$opened")"
	shot selected
	# D2: a question waits in a session, so closing the window asks first.
	quit_by_keys
	fact "Ctrl+Q while a session waits for an answer asks first (D2)" within 10000 has_dialog "$w"
	shot d2-question
	answer "$(dialog_of "$w")" alt+n
	sleep 1
	fact "« Non » keeps the window" alive "$(pid_of one)"
	quit_by_keys
	within 10000 has_dialog "$w" || fail "Ctrl+Q asks again"
	answer "$(dialog_of "$w")" alt+y
	fact "« Oui » quits, with 0" ends_with one 20000 0
	fact "the session's pi ends with the window" within 5000 none_of '^pi '
}
is_iconic() { xprop -id "$1" WM_STATE 2>/dev/null | grep -q 'Iconic'; }
is_viewable() { xwininfo -id "$1" 2>/dev/null | grep -q 'IsViewable' && ! is_iconic "$1"; }
heading_is_not() { local r; r=$(probe '{"do":"report"}' 3000) && [ "$(json "$r" .heading)" != "\"$1\"" ] && [ "$(json "$r" .heading)" != null ]; }

s5() {
	# (5) A link clicked in the window is opened by the system's opener, by the main button and by
	# the middle one, and the page stays where it is.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local r w x y loads_before
	w=$(main_window)
	r=$(probe '{"do":"link"}')
	read -r x y <<< "$(centre_of "$r" "$w")"
	loads_before=$(loads)
	click_at "$x" "$y" 1
	fact "the main button's click reaches the opener" within 5000 has "$R/xdg-open.log" "https://example.com/smoke?lien=1"
	click_at "$x" "$y" 2
	fact "the middle button's click reaches the opener" within 5000 equal_count "$R/xdg-open.log" "https://example.com/smoke?lien=1" 2
	sleep 1
	r=$(probe '{"do":"report"}')
	fact "the page stays at wails://wails/" equal "$(json "$r" .href)" '"wails://wails/"'
	fact "the page is not loaded again" equal "$(loads)" "$loads_before"
}
equal_count() { [ "$(grep -cF -- "$2" "$1" 2>/dev/null)" = "$3" ]; }

s6() {
	# (6) A second sepia-desktop hands its start and its folder to the first, opens no window and
	# ends with 0; so does one that names a path that is no folder, which it says, and asks nothing of
	# the first.
	mkdir -p "$R/second"
	start_ready one real || { fail "the first desktop is ready"; return; }
	local server; server=$(server_pid)
	start_desktop two real "$R/second"
	fact "the second desktop ends with 0" ends_with two 15000 0
	start_desktop missing real "$R/pas-là"
	fact "a second desktop that names a missing path ends with 0" ends_with missing 15000 0
	fact "it says the path is not proposed" has "$R/desktop-missing.log" "n'est pas un dossier : il n'est pas proposé"
	start_desktop file real "$SMOKE_SESSION/bin-real/sepia-desktop"
	fact "a second desktop that names a file ends with 0" ends_with file 15000 0
	sleep 2
	fact "one window stands" equal "$(window_count)" 1
	fact "the first window asks nothing" no_dialog "$(main_window)"
	fact "the first desktop runs on" alive "$(pid_of one)"
	fact "its server is the same" equal "$(server_pid)" "$server"
	fact "the smoke has a key of the server" with_key
	fact "the second desktop's folder is proposed by the first" within 10000 proposed "$R/second"
}

s7() {
	# (7) A folder named on the command line is a proposal of the window: a card, nothing added.
	mkdir -p "$R/propose"
	ready_wrapped one "$R/propose" || { fail "the page is ready in the window"; return; }
	fact "the smoke has a key of the server" with_key
	local folders r
	fact "the folder is proposed" within 10000 proposed "$R/propose"
	folders=$(api /api/folders)
	fact "the folder is not added" equal "$(jq -r --arg p "$R/propose" '[.folders[].path] | index($p) == null' <<< "$folders")" true
	r=$(probe '{"do":"text","sel":"#proposals"}')
	fact "the page draws the proposal's card" equal "$(json "$r" .hidden)" false
	fact "the card names the folder" grep -qF propose <<< "$(json "$r" .text)"
	shot card
}

s8() {
	# (8) `sepia self launch` with a folder picked hands it to the desktop as a proposal; under D5a
	# the opener is given the full one-time address and trades it once.
	mkdir -p "$R/lance"
	start_ready one real || { fail "the desktop is ready"; return; }
	SMOKE_PICK=$R/lance "$SMOKE_REAL_CARRIER" self launch > "$R/launch.log" 2>&1
	fact "self launch ends with 0" equal "$?" 0
	fact "the opener trades the address it is given once, answered 200" within 10000 has "$R/xdg-open.log" "trade=200"
	fact "the smoke has a key of the server" with_key
	fact "the folder is proposed" within 10000 proposed "$R/lance"
}

s9() {
	# (9) `sepia self quit` ends the server; the desktop quits without asking, with 0.
	start_ready one real || { fail "the desktop is ready"; return; }
	local main; main=$(main_window)
	"$SMOKE_REAL_CARRIER" self quit > "$R/quit.log" 2>&1
	fact "self quit ends with 0" equal "$?" 0
	fact "the desktop ends with 0" ends_with one 20000 0
	fact "no server is left" within 3000 none_of gui/server.ts
	fact "the lock is free" lock_free
}

s10() {
	# (10) The desktop killed while a thread's pi runs: within 1 s nothing of its tree is left, no
	# server and no pi.
	echo '{"lead":[{"tool":"bash","args":{"command":"touch tenu-par-le-fil.txt"}}]}' > "$R/script.json"
	start_ready one real || { fail "the desktop is ready"; return; }
	fact "the smoke has a key of the server" with_key
	local thread tree p left=""
	thread=$(new_thread)
	prompt "$thread" "Tiens-toi prêt." > /dev/null
	fact "the thread's pi runs" within 30000 pi_up
	tree=$(descendants "$(pid_of one)")
	log "tree: $(echo $tree)"
	for p in $tree; do log "  $p $(tr '\0' ' ' < /proc/$p/cmdline 2>/dev/null | cut -c1-140)"; done
	kill -9 "$(pid_of one)"
	sleep 1
	for p in $tree; do alive "$p" && left="$left $p"; done
	fact "nothing of the desktop's tree is alive 1 s after its kill" test -z "$left"
	fact "no server is alive" none_of gui/server.ts
	fact "no pi is alive" none_of '^pi '
	[ -z "$left" ] || for p in $left; do log "left: $p $(tr '\0' ' ' < /proc/$p/cmdline 2>/dev/null | cut -c1-140)"; done
}

s11() {
	# (11) A browser's interface holds the lock: the window asks (D1). « Non » brings the browser's
	# page and quits; « Oui » ends that interface and opens the window's own.
	mkdir -p "$R/projet"
	SMOKE_PICK=$R/projet "$SMOKE_REAL_CARRIER" self launch > "$R/launcher.log" 2>&1 &
	local launcher=$! main dialog before browser
	fact "the browser's interface starts" within 60000 server_up
	fact "the browser is opened on it" within 10000 has "$R/xdg-open.log" "trade=200"
	browser=$(server_pid)
	start_desktop non real
	fact "the window opens" within 20000 has_windows 1
	main=$(main_window)
	fact "the window asks whether to end the browser's interface (D1)" within 15000 has_dialog "$main"
	shot d1-question
	before=$(opened)
	answer "$(dialog_of "$main")" alt+n
	fact "« Non » ends the desktop with 0" ends_with non 15000 0
	fact "« Non » brings the browser's page forward" within 10000 opened_more "$before"
	fact "the browser's interface runs on" alive "$browser"
	start_desktop oui real
	fact "a second window opens" within 20000 has_windows 1
	main=$(main_window)
	fact "it asks again (D1)" within 15000 has_dialog "$main"
	answer "$(dialog_of "$main")" alt+y
	fact "« Oui » ends the browser's interface" within 20000 gone "$browser"
	fact "the browser's launcher ends" within 15000 gone "$launcher"
	fact "the window's own server starts" within 60000 server_up
	fact "the desktop runs on, with its window" bash -c "kill -0 $(pid_of oui) && xdotool search --onlyvisible --classname sepia-desktop > /dev/null"
	fact "its server is not the browser's" test "$(server_pid)" != "$browser"
	shot d1-yes
}

s12() {
	# (12) The theme chosen in the page is kept across a restart and drawn at the first frame.
	kept_theme none
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local r w X Y WIDTH HEIGHT WINDOW SCREEN
	# « Sombre » is in the settings, which the gear of the panel's foot opens on their Appearance tab.
	r=$(probe '{"do":"click","sel":"#gear"}')
	fact "the gear of the panel's foot is clicked" equal "$(json "$r" .clicked)" true
	fact "the gear opens the settings" within 5000 settings_open
	probe '{"do":"click","sel":"#tab-appearance"}' > /dev/null
	fact "« Sombre » is drawn in the settings" more "$(json "$(probe '{"do":"rect","sel":"#theme-dark"}')" .rect.w)" 0
	r=$(probe '{"do":"click","sel":"#theme-dark"}')
	fact "the page's « Sombre » is clicked" equal "$(json "$r" .clicked)" true
	fact "the state file keeps the theme" within 5000 state_theme_is dark
	fact "the state file is the user's alone (0600 in 0700)" equal "$(stat -c %a "$STATE") $(stat -c %a "$(dirname "$STATE")")" "600 700"
	quit_by_keys
	fact "the desktop quits" ends_with one 20000 0
	fact "the state file keeps the window's place" equal "$(jq -r '.window.width > 0 and .window.height > 0' "$STATE")" true
	mv "$R/proxy.log" "$R/proxy-first.log"; mv "$R/commands" "$R/commands-first"
	rm -f "$R/release"
	SMOKE_HOLD=1 SMOKE_PLANT=1 start_desktop two wrap
	fact "the window opens again" within 20000 has_windows 1
	w=$(main_window)
	sleep 1
	eval "$(settled "$w")"
	shot first-frame
	fact "the first frame is drawn on the dark ground" is_ground "$(pixel first-frame $((X + 12)) $((Y + 12)))" dark
	fact "the first frame draws its text" more "$(colours first-frame "360x100+$((X + WIDTH / 2 - 180))+$((Y + HEIGHT / 2 - 50))")" 2
	touch "$R/release"
	fact "the page loads" within 40000 loaded 1
	fact "the page is given the theme kept" equal "$(json "$(last_load)" .theme)" '"dark"'
}
# new_session: Ctrl+N in the window, a new session of the desktop's keys.
new_session() { local w; w=$(main_window); xdotool windowfocus --sync "$w" 2>/dev/null; sleep 0.2; xdotool key ctrl+n; log "ctrl+n"; }
composer_ready() { local r; r=$(probe '{"do":"focus","sel":"#message"}' 3000) && [ "$(json "$r" .active)" = '"message"' ] && [ "$(json "$r" .disabled)" = false ]; }
proposed() { local f; f=$(api /api/folders); log "folders: $(jq -c '{proposals, folders: [.folders[].path], notice}' <<< "$f" 2>/dev/null || head -c 300 <<< "$f")"; [ "$(jq -r --arg p "$1" '[.proposals[].path] | index($p) != null' <<< "$f")" = true ]; }
state_theme_is() { [ "$(jq -r .theme "$STATE" 2>/dev/null)" = "$1" ]; }
# settings_open: the settings of the page are open over it.
settings_open() { local r; r=$(probe '{"do":"text","sel":"#settings-modal"}' 3000) && [ "$(json "$r" .hidden)" = false ]; }
# a_draft: a new session's draft is on screen, its folder's control shown.
a_draft() { local r; r=$(probe '{"do":"text","sel":"#folder-control"}' 3000) && [ "$(json "$r" .hidden)" = false ]; }

s13() {
	# (13) Under the page's policy, an inline script and a `javascript:` address do not run.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local r
	r=$(last_load)
	fact "the inline script planted in the document did not run" equal "$(json "$r" .inline)" false
	fact "the desktop's output holds no line of the inline script" lacks "$R/desktop-one.log" "inline-ran"
	r=$(probe '{"do":"jsurl"}')
	log "jsurl: $r"
	fact "a javascript: address does not run" equal "$(json "$r" .ran)" false
	fact "the policy refused it" grep -q 'script-src' <<< "$(json "$r" .violations)"
	r=$(probe '{"do":"report"}')
	fact "the page stays at wails://wails/" equal "$(json "$r" .href)" '"wails://wails/"'
}

# drag_onto <x> <y>: a file dragged from the smoke's source window and dropped at x,y.
DROPPED="$R/depose.txt"
drag_onto() {
	echo "Contenu déposé par la fumée." > "$DROPPED"
	drag_uri "file://$DROPPED" "$1" "$2"
}
# drag_uri <address> <x> <y>: an address dragged from the smoke's source window (text/uri-list, as a
# file manager gives a file and a browser a link) and dropped at x,y.
drag_uri() {
	"$SMOKE_TOOLS/dragsource" "$1" 0 380 > "$R/dragsource.log" 2>&1 &
	local source=$! X Y WIDTH HEIGHT WINDOW SCREEN placed
	placed=$(source_placed) || { end_source "$source"; return 1; }
	eval "$placed"
	# A first drag of the source, onto the screen's empty ground, where no window takes it: the
	# first drag of a session is not always offered to the window it ends on.
	if [ ! -e "$R/warmed" ]; then drag_from "$X" "$Y" 1430 890; touch "$R/warmed"; fi
	drag_from "$X" "$Y" "$2" "$3"
	log "dragged $1 onto $2,$3"
	sleep 2
	end_source "$source"
}
# drag_from <x> <y> <to-x> <to-y>: the pointer pressed on the source at x,y, moved in steps, let go.
drag_from() {
	xdotool mousemove --sync $(($1 + 30)) $(($2 + 30)); sleep 0.3
	xdotool mousedown 1; sleep 0.3
	local step
	for step in 1 2 3 4 5 6 7 8; do
		xdotool mousemove --sync $(( $1 + 30 + ($3 - $1 - 30) * step / 8 )) $(( $2 + 30 + ($4 - $2 - 30) * step / 8 )); sleep 0.15
	done
	sleep 0.5
	xdotool mouseup 1
	sleep 0.5
}
source_up() { xdotool search --onlyvisible --name '^source$' > /dev/null 2>&1; }
source_gone() { ! source_up; }
# source_placed: the geometry of the drag source's window, once it is up and placed, as `geometry`
# gives it; nothing and a failure when no window of it is found.
source_placed() {
	local s placed
	within 5000 source_up && s=$(xdotool search --onlyvisible --name '^source$' | head -1) && [ -n "$s" ] && placed=$(settled "$s") && [ -n "$placed" ] \
		|| { log "no drag source"; return 1; }
	echo "$placed"
}
# end_source <pid>: the drag source ended and its window gone from the screen, so that the next
# gesture finds its own source and not this one.
end_source() {
	kill "$1" 2>/dev/null; wait "$1" 2>/dev/null
	within 5000 source_gone || log "a drag source's window stays on screen"
}
# view_drawn <shot> <window> <scheme>: the desktop's view of a state is drawn in the window.
view_drawn() {
	local X Y WIDTH HEIGHT WINDOW SCREEN
	eval "$(geometry "$2")"
	is_ground "$(pixel "$1" $((X + 12)) $((Y + 12)))" "$3" && more "$(colours "$1" "360x100+$((X + WIDTH / 2 - 180))+$((Y + HEIGHT / 2 - 50))")" 2
}
# A page of another origin, on a server of the scenario's own on the loopback: the address a link
# dropped on the window names. Its script asks /ran, so that the server's log says whether it ran.
ELSEWHERE=http://127.0.0.1:8765/ailleurs.html
elsewhere_up() {
	mkdir -p "$R/elsewhere"
	printf '%s\n' '<!doctype html><html><head><meta charset="utf-8"><title>ailleurs</title></head><body><h1>Une page d’ailleurs</h1><script>fetch("/ran")</script></body></html>' > "$R/elsewhere/ailleurs.html"
	( cd "$R/elsewhere" && exec python3 -m http.server 8765 --bind 127.0.0.1 ) > "$R/elsewhere.log" 2>&1 &
	within 5000 curl -s -o /dev/null http://127.0.0.1:8765/ || log "the server of the page of another origin did not start: $(tail -2 "$R/elsewhere.log")"
}
# never_asked: the window never asked for the page of another origin, nor ran its script.
never_asked() { ! grep -qE 'GET /(ailleurs\.html|ran)' "$R/elsewhere.log"; }
# refused_navigations: how many navigations the window's policy refused (desktop/navigation.go).
# Console diagnostics use the process locale (C.UTF-8), independently of the page's French choice.
refused_navigations() { grep -c 'the window will not leave its page for' "$R/desktop-one.log" 2>/dev/null; }
# refused_more <n>: the window's policy has refused more than n navigations, one of them to the page
# of another origin.
refused_more() { more "$(refused_navigations)" "$1" && has "$R/desktop-one.log" "the window will not leave its page for http://127.0.0.1:8765"; }

s14() {
	# (14) A file or a link dropped on the window. The starting view, the 502 view and the ended
	# view, which have no script, stay: the window's navigation policy refuses the address before
	# any request leaves (desktop/navigation.go). The ready page stays too, and refuses the drop
	# itself, so that no navigation reaches the policy (gui/page/app.js).
	kept_theme light
	local w r x y loads_before refused X Y WIDTH HEIGHT WINDOW SCREEN
	elsewhere_up
	rm -f "$R/release"
	SMOKE_HOLD=1 SMOKE_PLANT=1 start_desktop one wrap
	fact "the window opens on the starting view" within 20000 has_windows 1
	w=$(main_window)
	sleep 1
	eval "$(settled "$w")"
	drag_onto $((X + 300)) $((Y + 300)) || fail "the file is dragged onto the starting view"
	sleep 1
	shot dropped-starting
	fact "the starting view is drawn again after the drop" view_drawn dropped-starting "$w" light
	refused=$(refused_navigations)
	drag_uri "$ELSEWHERE" $((X + 300)) $((Y + 300)) || fail "the link is dragged onto the starting view"
	sleep 1
	shot link-starting
	fact "the starting view stays after a link is dropped on it" view_drawn link-starting "$w" light
	fact "the window's policy refuses the link dropped on the starting view" within 5000 refused_more "$refused"
	touch "$R/broken" "$R/release"
	fact "the server starts" within 60000 server_up
	sleep 3
	shot broken-view
	fact "a document without its anchor is the 502 view" view_drawn broken-view "$w" light
	drag_onto $((X + 300)) $((Y + 300)) || fail "the file is dragged onto the 502 view"
	sleep 1
	shot dropped-broken
	fact "the 502 view is drawn again after the drop" view_drawn dropped-broken "$w" light
	refused=$(refused_navigations)
	drag_uri "$ELSEWHERE" $((X + 300)) $((Y + 300)) || fail "the link is dragged onto the 502 view"
	sleep 1
	shot link-broken
	fact "the 502 view stays after a link is dropped on it" view_drawn link-broken "$w" light
	fact "the window's policy refuses the link dropped on the 502 view" within 5000 refused_more "$refused"
	rm -f "$R/broken"
	# The 502 view has no script to load the page again: the server is started again, through the
	# ended view and its question.
	kill -9 "$(server_pid)"
	fact "the desktop asks to start the interface again" within 15000 has_dialog "$w"
	drag_uri "$ELSEWHERE" $((X + 150)) $((Y + 150)) || fail "the link is dragged onto the ended view"
	answer "$(dialog_of "$w")" alt+y
	fact "the page loads once the interface is started again" within 60000 loaded 1
	fact "the page is ready" ready_page 30000
	loads_before=$(loads)
	refused=$(refused_navigations)
	drag_onto $((X + 150)) $((Y + 400)) || fail "the file is dragged onto the ready page"
	sleep 1
	r=$(probe '{"do":"rect","sel":"#heading"}')
	read -r x y <<< "$(centre_of "$r" "$w")"
	drag_uri "$ELSEWHERE" "$x" "$y" || fail "the link is dragged onto the ready page's heading"
	sleep 1
	r=$(probe '{"do":"drags"}')
	log "drags: $r"
	r=$(probe '{"do":"report"}')
	fact "the ready page stays at wails://wails/ after the drops" equal "$(json "$r" .href)" '"wails://wails/"'
	fact "the ready page is not left for the file nor the link" equal "$(loads)" "$loads_before"
	fact "the ready page refuses the file and the link itself: no navigation reaches the window's policy" equal "$(refused_navigations)" "$refused"
	fact "the window never asks for the address of a link dropped on it, in any state" never_asked
	shot dropped-ready
}

s15() {
	# (15) No menu of WebKit on a link (« Open Link »); the composer keeps its menu of edition.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local r w x y before
	w=$(main_window)
	new_session
	within 20000 composer_ready || fail "the composer takes the focus"
	xdotool type --delay 30 "texte du champ"
	r=$(probe '{"do":"rect","sel":"#message"}')
	read -r x y <<< "$(centre_of "$r" "$w")"
	before=$(window_count)
	click_at "$x" "$y" 3
	fact "a right click in the composer opens a menu (the smoke sees one)" within 3000 has_windows $((before + 1))
	shot menu-composer
	xdotool key Escape; sleep 0.5
	within 3000 has_only "$before"
	r=$(probe '{"do":"link"}')
	read -r x y <<< "$(centre_of "$r" "$w")"
	# Wails shows WebKit's menu, « Open Link » among its items, where text is selected: the link's
	# own text is.
	r=$(probe '{"do":"select","sel":"#smoke-link"}')
	fact "the link's text is selected" grep -q 'Lien de la fumée' <<< "$(json "$r" .selected)"
	click_at "$x" "$y" 3
	sleep 1.5
	shot menu-link
	fact "a right click on a link whose text is selected opens no menu" equal "$(window_count)" "$before"
	xdotool key Escape
}
has_only() { [ "$(window_count)" -eq "$1" ]; }

s16() {
	# (16) A prompt of about 3 MiB with an image passes Wails' handler of the scheme and reaches the
	# server whole.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local r size=3145000
	r=$(probe "{\"do\":\"big\",\"size\":$size}" 60000)
	log "big: $r"
	fact "the page's own trade and thread answer 200 and 201" equal "$(json "$r" '[.traded,.made]')" '[200,201]'
	fact "the prompt with its image is answered 200" equal "$(json "$r" .sent)" 200
	fact "the server is handed the whole body" big_reached "$size"
}
big_reached() { grep '"ev":"request"' "$R/proxy.log" | jq -e --argjson n "$1" 'select(.route == "/api/command" and .status == 200 and .in > $n)' > /dev/null; }

s17() {
	# (17) The system's folder dialog, driven by the keys (Ctrl+L, a path, Entrée): the page is
	# given the folder typed; Échap gives nothing.
	mkdir -p "$R/choisi"
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local id main dialog r
	main=$(main_window)
	id=$(command_probe '{"do":"pick"}')
	fact "the folder dialog opens" within 10000 has_dialog "$main"
	dialog=$(dialog_of "$main")
	shot chooser
	xdotool windowfocus --sync "$dialog" 2>/dev/null; sleep 0.4
	xdotool key ctrl+l; sleep 0.3
	xdotool type --delay 20 "$R/choisi/"; sleep 0.4
	xdotool key Return; sleep 0.8
	has_dialog "$main" && { xdotool key Return; sleep 0.8; }
	r=$(result_of "$id" 15000)
	log "picked: $r"
	fact "the page is given the folder typed" equal "$(json "$r" .picked)" "\"$R/choisi\""
	id=$(command_probe '{"do":"pick"}')
	within 10000 has_dialog "$main"
	answer "$(dialog_of "$main")" Escape
	r=$(result_of "$id" 15000)
	fact "a dialog closed by Échap gives nothing" equal "$(json "$r" .picked)" '""'
}

# no_dialog <main>: no dialog stands over the main window.
no_dialog() { ! has_dialog "$1"; }
# fits <x> <y> <width> <height> <screen width> <screen height>: a window lies inside the screen.
fits() { [ "$1" -ge 0 ] && [ "$2" -ge 0 ] && [ $(( $1 + $3 )) -le "$5" ] && [ $(( $2 + $4 )) -le "$6" ]; }

s18() {
	# (18) A server that ends before its address, the last lines of its journal wider than the
	# screen: the restart question fits the screen, and « Non » ends the desktop with 0; the same
	# for lines of control characters, four characters each once spelled out, and of an ideograph
	# and an emoji, drawn two cells each (the tail is bounded by what the dialog draws). Then
	# `self quit` where the desktop holds the lock with no live server: after the server was killed
	# (the restart question open) and while its start is held (no pid yet). The desktop ends with
	# 0, and a later desktop takes the lock. A desktop whose data root is a link writes its state
	# behind it.
	local main dialog X Y WIDTH HEIGHT WINDOW SCREEN kind
	SMOKE_WIDE=1 start_desktop wide wrap
	fact "a desktop whose server ends at once opens its window" within 20000 has_windows 1
	main=$(main_window)
	fact "it asks to start the interface again" within 15000 has_dialog "$main"
	dialog=$(dialog_of "$main")
	eval "$(settled "$dialog")"
	log "the restart question with wide lines: X=$X Y=$Y WIDTH=$WIDTH HEIGHT=$HEIGHT"
	shot restart-question-wide
	fact "the restart question with wide lines fits the screen of 1440x900" fits "$X" "$Y" "$WIDTH" "$HEIGHT" 1440 900
	fact "it fits a screen of 1366x768" fits 0 0 "$WIDTH" "$HEIGHT" 1366 768
	answer "$dialog" alt+n
	fact "« Non » ends the desktop with 0" ends_with wide 15000 0
	for kind in control wide; do
		SMOKE_WIDE=$kind start_desktop "j$kind" wrap
		fact "a desktop whose server ends at once after lines of $kind characters opens its window" within 20000 has_windows 1
		main=$(main_window)
		fact "it asks to start the interface again" within 15000 has_dialog "$main"
		dialog=$(dialog_of "$main")
		eval "$(settled "$dialog")"
		log "the restart question with lines of $kind characters: X=$X Y=$Y WIDTH=$WIDTH HEIGHT=$HEIGHT"
		shot "restart-question-$kind"
		fact "the restart question with lines of $kind characters fits the screen of 1366x768" fits 0 0 "$WIDTH" "$HEIGHT" 1366 768
		answer "$dialog" alt+n
		fact "« Non » ends the desktop with 0" ends_with "j$kind" 15000 0
	done
	start_ready ended real || { fail "the desktop is ready"; return; }
	main=$(main_window)
	kill -9 "$(server_pid)"
	fact "the desktop asks to start the interface again" within 15000 has_dialog "$main"
	shot restart-question
	"$SMOKE_REAL_CARRIER" self quit > "$R/quit-ended.log" 2>&1
	log "self quit (ended): $? $(cat "$R/quit-ended.log")"
	fact "the desktop in ended ends with 0, its question open" ends_with ended 15000 0
	fact "the lock is free" lock_free
	start_ready later real
	fact "a later desktop takes the lock and starts its server" within 60000 server_up
	kept_theme none
	kill -TERM "$(pid_of later)"
	fact "a desktop sent SIGTERM lets everything go and ends with 143" ends_with later 20000 143
	# kept_theme none left a file without a theme: the window writes its whole state, the theme with it.
	fact "it wrote its state on its way out" equal "$(jq -r 'has("theme")' "$STATE" 2>/dev/null)" true
	fact "its server ends with it" within 5000 none_of gui/server.ts
	mkdir -p "$R/moved"
	ln -s "$XDG_DATA_HOME/sepia" "$R/moved/sepia"
	rm -f "$STATE"
	XDG_DATA_HOME=$R/moved start_ready linked real || fail "a desktop whose data root is a link is ready"
	kill -TERM "$(pid_of linked)"
	fact "a desktop whose data root is a link ends with 143" ends_with linked 20000 143
	fact "it writes its state behind the link" test -s "$STATE"
	fact "it says nothing of its state" lacks "$R/desktop-linked.log" "n'est pas écrit"
	fact "its server ends with it too" within 5000 none_of gui/server.ts
	rm -f "$R/release"
	SMOKE_HOLD=forever start_desktop starting wrap
	fact "a desktop whose start is held opens its window" within 20000 has_windows 1
	fact "the start of its server is held" within 5000 test -s "$R/held.pid"
	fact "no server runs while its start is held" none_of gui/server.ts
	"$SMOKE_REAL_CARRIER" self quit > "$R/quit-starting.log" 2>&1
	log "self quit (starting): $? $(cat "$R/quit-starting.log")"
	fact "the desktop in starting ends with 0" ends_with starting 15000 0
	fact "the lock is free again" lock_free
	start_ready last real
	fact "a later desktop takes the lock again" within 60000 server_up
}

s19() {
	# (19) A page's script logs at level F: the desktop ends at once with 1, its line written out,
	# and within 1 s no server nor pi of the run is left; the window asks nothing (limit (g)).
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	fact "the smoke has a key of the server" with_key
	local thread
	thread=$(new_thread)
	prompt "$thread" "Reste là." > /dev/null
	fact "the thread's pi runs" within 30000 pi_up
	probe '{"do":"logerror","text":"ligne\u0007sonnée"}' > /dev/null
	command_probe '{"do":"fatal"}' > /dev/null
	fact "the desktop ends with 1" ends_with one 15000 1
	sleep 1
	fact "no server is left 1 s after" none_of gui/server.ts
	fact "no pi is left 1 s after" none_of '^pi '
	fact "the fatal line is written by the desktop's logger" has "$R/desktop-one.log" "sepia-desktop: fatal: x"
	fact "a page's log line is spelled out" has "$R/desktop-one.log" 'ligne\x07sonnée'
}

s20() {
	# (20) What a link dropped on the ready page would cost: a thread on screen, a draft typed in its
	# composer. The page is not loaded again, the thread and the draft stay, the address is never
	# asked, and the page refuses the drop itself.
	elsewhere_up
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local w r x y heading loads_before refused
	w=$(main_window)
	new_session
	within 20000 composer_ready || fail "the composer takes the focus"
	typed "Une session où un lien tombe"
	fact "the thread answers" within 30000 messages_hold "Réponse : Une session où un lien tombe"
	within 20000 composer_ready || fail "the composer takes the focus again"
	xdotool type --delay 40 "Un brouillon à garder"
	r=$(probe '{"do":"value","sel":"#message"}')
	fact "the composer holds the draft" equal "$(json "$r" .value)" '"Un brouillon à garder"'
	heading=$(json "$(probe '{"do":"text","sel":"#heading"}')" .text)
	log "heading: $heading"
	loads_before=$(loads)
	refused=$(refused_navigations)
	r=$(probe '{"do":"rect","sel":"#heading"}')
	read -r x y <<< "$(centre_of "$r" "$w")"
	shot before-link
	drag_uri "$ELSEWHERE" "$x" "$y" || fail "the link is dragged onto the heading"
	sleep 2
	shot after-link
	fact "the page is not loaded again" equal "$(loads)" "$loads_before"
	fact "the address is never asked" never_asked
	r=$(probe '{"do":"value","sel":"#message"}')
	fact "the draft stays in the composer" equal "$(json "$r" .value)" '"Un brouillon à garder"'
	fact "the thread stays on screen" equal "$(json "$(probe '{"do":"text","sel":"#heading"}')" .text)" "$heading"
	fact "the page refuses the link itself: no navigation reaches the window's policy" equal "$(refused_navigations)" "$refused"
	# An image of the file manager dropped on the composer: WebKitGTK gives the page its address alone,
	# hidden; the window's own handler saw the drop, and the image joins the message.
	convert -size 12x12 xc:red "$R/rouge.png"
	r=$(probe '{"do":"rect","sel":"#message"}')
	read -r x y <<< "$(centre_of "$r" "$w")"
	drag_uri "file://$R/rouge.png" "$x" "$y" || fail "the image file is dragged onto the composer"
	sleep 1
	r=$(probe '{"do":"text","sel":"#error"}')
	log "error after the image's drop: $r; drags: $(probe '{"do":"drags"}')"
	fact "the image of the file manager joins the message" within 5000 images_are 1
	fact "the composer says nothing of the drop" equal "$(json "$(probe '{"do":"text","sel":"#error"}')" .text)" '""'
	fact "the draft stays after the image's drop" equal "$(json "$(probe '{"do":"value","sel":"#message"}')" .value)" '"Un brouillon à garder"'
}
# images_are <n>: the composer's draft holds n images.
images_are() { [ "$(json "$(probe '{"do":"count","sel":"#images .image"}' 3000)" .count)" = "$1" ]; }

# pressed <combo>: the combo pressed in the window as the user presses it, under the display's layout.
pressed() {
	local w; w=$(main_window)
	xdotool windowfocus --sync "$w" 2>/dev/null; sleep 0.3
	xdotool key --clearmodifiers "$1"
	log "pressed $1 under $(setxkbmap -query 2>/dev/null | sed -n 's/^layout: *//p')"
}

s21() {
	# (21) The keys of the window under the display's layout. A French keyboard (AZERTY): Ctrl with
	# the key labelled A, at the place of QWERTY's Q, selects in the composer and quits nothing;
	# Ctrl with the key labelled Q quits. A Russian keyboard (ЙЦУКЕН), whose keys give no character
	# of ASCII: Ctrl with the key at the place of Q quits.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local r
	new_session
	within 20000 composer_ready || fail "the composer takes the focus"
	fact "the display's keyboard is French (AZERTY)" setxkbmap -layout fr
	xdotool type --delay 40 "azerty"
	r=$(probe '{"do":"value","sel":"#message"}')
	fact "(AZERTY) the keys labelled A Z E R T Y type azerty" equal "$(json "$r" .value)" '"azerty"'
	pressed ctrl+a
	sleep 2
	fact "(AZERTY) Ctrl and the key labelled A quit nothing" alive "$(pid_of one)"
	r=$(probe '{"do":"value","sel":"#message"}' 5000)
	fact "(AZERTY) the draft stays after Ctrl and the key labelled A" equal "$(json "$r" .value)" '"azerty"'
	pressed ctrl+q
	fact "(AZERTY) Ctrl and the key labelled Q quit the application" ends_with one 20000 0
	setxkbmap -layout us
	mv "$R/proxy.log" "$R/proxy-first.log"; mv "$R/commands" "$R/commands-first"
	ready_wrapped two || { fail "the page is ready in the window again"; return; }
	fact "the display's keyboard is Russian (ЙЦУКЕН)" setxkbmap -layout ru
	pressed ctrl+Cyrillic_shorti
	fact "(ЙЦУКЕН) Ctrl and the key at the place of Q quit the application" ends_with two 20000 0
	setxkbmap -layout us
}

s22() {
	# (22) An image of the clipboard pasted with Ctrl+V on the composer joins the message: WebKitGTK
	# hands the page nothing of it, the window's own handler of the key read the clipboard. What a
	# script of the page forges brings nothing: a drop through Wails' own message, keys made as events.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local w r
	w=$(main_window)
	new_session
	within 20000 composer_ready || fail "the composer takes the focus"
	convert -size 12x12 xc:blue "$R/bleu.png"
	echo "Un texte à ne pas lire" > "$R/texte.txt"
	r=$(probe '{"do":"forgedrop","path":"'"$R/bleu.png"'"}' 6000); log "forgedrop: $r"
	fact "a drop a script of the page forges through Wails brings the window nothing" equal "$(json "$r" .brought)" 0
	# A key a script makes is no key of GTK's: what holds here is the platform's, and the binding,
	# which reads only what a gesture kept, has its Go test.
	r=$(probe '{"do":"forgepaste"}' 6000); log "forgepaste (brought $(json "$r" .brought)): $r"
	fact "nothing forged joins the message" images_are 0
	xclip -selection clipboard -t image/png -i "$R/bleu.png" &
	sleep 0.5
	probe '{"do":"focus","sel":"#message"}' > /dev/null
	pressed ctrl+v
	fact "the image of the clipboard joins the message" within 5000 images_are 1
	log "error after the paste: $(probe '{"do":"text","sel":"#error"}')"
	# Held 2 s, the key repeats its press: the window reads the clipboard once, one image joins.
	probe '{"do":"keys"}' > /dev/null
	probe '{"do":"focus","sel":"#message"}' > /dev/null
	xdotool windowfocus --sync "$w" 2>/dev/null; sleep 0.3
	xdotool keydown ctrl; xdotool keydown v; sleep 2; xdotool keyup v; xdotool keyup ctrl
	sleep 3
	r=$(probe '{"do":"keys"}'); log "a Ctrl+V held 2 s: $r, images $(probe '{"do":"count","sel":"#images .image"}')"
	fact "the page heard the held press repeated" more "$(json "$r" .down)" 5
	fact "a Ctrl+V held 2 s joins one image" images_are 2
}

# drag_over_and_out <address> <x> <y>: an address dragged from the smoke's source over x,y, then let go
# on the screen's ground outside the window (the user changes their mind).
drag_over_and_out() {
	"$SMOKE_TOOLS/dragsource" "$1" 0 380 > "$R/dragsource.log" 2>&1 &
	local source=$! step X Y WIDTH HEIGHT WINDOW SCREEN placed
	placed=$(source_placed) || { end_source "$source"; return 1; }
	eval "$placed"
	xdotool mousemove --sync $((X + 30)) $((Y + 30)); sleep 0.3
	xdotool mousedown 1; sleep 0.4
	for step in 1 2 3 4 5 6 7 8; do xdotool mousemove --sync $(( X + 30 + ($2 - X - 30) * step / 8 )) $(( Y + 30 + ($3 - Y - 30) * step / 8 )); sleep 0.12; done
	sleep 0.6
	for step in 1 2 3 4 5 6 7 8; do xdotool mousemove --sync $(( $2 + (1435 - $2) * step / 8 )) $(( $3 + (895 - $3) * step / 8 )); sleep 0.12; done
	sleep 0.4
	xdotool mouseup 1
	sleep 0.6
	log "dragged $1 over $2,$3 and let go outside"
	end_source "$source"
}

s23() {
	# (23) What reaches the window's handlers of a drop and is no drop of the user's brings nothing: a
	# drag that starts in the page (an element a script made draggable, offering a file's address of
	# its choosing, which accepts its own drop), and a file that only passes over the window after a
	# drop of text (a drag the window kept, never dropped).
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local w r x y cx cy step i came=0
	w=$(main_window)
	new_session
	within 20000 composer_ready || fail "the composer takes the focus"
	convert -size 24x24 xc:green "$R/vert.png"
	r=$(probe '{"do":"pagedrag","uri":"file://'"$R/vert.png"'"}'); log "pagedrag: $r"
	read -r x y <<< "$(centre_of "$r" "$w")"
	xdotool mousemove --sync "$x" "$y"; sleep 0.3
	xdotool mousedown 1; sleep 0.3
	for step in 1 2 3 4 5 6 7 8 9 10; do xdotool mousemove --sync $((x + 3 * step)) $((y + step)); sleep 0.2; done
	sleep 0.8
	xdotool mouseup 1
	sleep 1.5
	r=$(probe '{"do":"pagedropped"}' 6000); log "pagedropped: $r"
	fact "the page's own drag was dropped on its element" equal "$(json "$r" '.dropped == null')" false
	fact "a drag that starts in the page brings the window nothing" equal "$(json "$r" .dropped.brought)" 0
	r=$(probe '{"do":"rect","sel":"#message"}'); read -r cx cy <<< "$(centre_of "$r" "$w")"
	# A drop of text, then at once a file that only passes over, and the other order: no probe goes
	# between the two gestures (its requests would take the memory a drag's context left, and a later
	# context would not stand where a kept one stands). Only then what the window kept is asked for.
	for i in 1 2 3; do
		drag_uri "text:du texte déposé par la fumée" "$cx" "$cy" > /dev/null
		drag_over_and_out "file://$R/vert.png" "$cx" "$cy" > /dev/null
		r=$(probe '{"do":"take","kind":"drop"}' 6000); log "($i) a text drop, then a file's hover: $r"
		[ "$(json "$r" .brought)" != 0 ] && came=$((came + 1))
	done
	for i in 1 2 3; do
		drag_over_and_out "file://$R/vert.png" "$cx" "$cy" > /dev/null
		drag_uri "text:encore du texte" "$cx" "$cy" > /dev/null
		r=$(probe '{"do":"take","kind":"drop"}' 6000); log "($i) a file's hover, then a text drop: $r"
		[ "$(json "$r" .brought)" != 0 ] && came=$((came + 1))
	done
	fact "a file that only passed over the window brings nothing, 6 rounds of 6, in both orders" equal "$came" 0
	fact "nothing joins the message" images_are 0
}

# first_spoken <load>: the first tag of the page's navigator.languages whose primary subtag, case
# aside, is en or fr (as languageOf of gui/page/language.js reads the list), "none" where none is.
first_spoken() { jq -r '[(.navigatorLanguages // [])[] | strings | (split("-")[0] | ascii_downcase) | select(. == "en" or . == "fr")][0] // "none"' <<< "$1" 2>/dev/null; }

s24() {
	# (24) The language: what WebKitGTK gives the page as navigator.languages under the locale the
	# desktop starts in (the page resolves « Système » from it), and the choice the desktop keeps,
	# written on the document's root and set by the eighth binding.
	local each r n=0
	kept_theme_only light
	# Each case is the variables of the locale the desktop starts with (LANG=C.UTF-8 is the smoke's own).
	for each in "LANG=C.UTF-8" "LANG=C.UTF-8 LANGUAGE=fr" "LANG=fr_FR.UTF-8" "LANG=fr_FR.UTF-8 LANGUAGE=en" "LANG=en_US.UTF-8" "LANG=en_US.UTF-8 LANGUAGE=fr" "LANG=fr_CA.UTF-8" "LANG=C.UTF-8 LC_ALL=fr_FR.UTF-8" "LANG=en_US.UTF-8 LC_MESSAGES=fr_FR.UTF-8" "LANG=fr_XX.UTF-8"; do
		n=$((n + 1))
		rm -f "$R/proxy.log" "$R/commands"
		eval "$each SMOKE_PLANT=1 start_desktop l$n wrap"
		if ! within 40000 loaded 1; then fail "($each) the page loads in the window"; else
			r=$(last_load)
			echo "$each: navigator.language=$(json "$r" .navigatorLanguage) navigator.languages=$(json "$r" .navigatorLanguages) first spoken=$(first_spoken "$r") desktop's system=$(json "$r" .languageSystem)" >> "$R/languages.txt"
			log "languages under $each: $r"
			case "$each" in
			"LANG=fr_FR.UTF-8") fact "under fr_FR.UTF-8 the window gives the page a French first language" equal "$(first_spoken "$r")" fr;;
			"LANG=C.UTF-8") fact "under C.UTF-8 the window gives the page an English first language, or none" bash -c '[ "$1" = en ] || [ "$1" = none ]' _ "$(first_spoken "$r")";;
			"LANG=fr_FR.UTF-8 LANGUAGE=en") fact "under fr_FR.UTF-8 with LANGUAGE=en the document carries the desktop's English, where WebKit says French" equal "$(json "$r" .languageSystem) $(first_spoken "$r")" '"en" fr';;
			esac
			fact "($each) the document carries the choice of the system where none is kept" equal "$(json "$r" .language)" '"system"'
		fi
		quit_by_keys
		within 20000 gone "$(pid_of "l$n")" || fail "($each) the window quits"
		mv "$R/proxy.log" "$R/proxy-l$n.log" 2>/dev/null
	done
	kept_language light fr
	rm -f "$R/proxy.log" "$R/commands"
	SMOKE_PLANT=1 start_desktop kept wrap
	fact "the page loads with a language kept" within 40000 loaded 1
	r=$(last_load)
	fact "the document carries the choice kept, fr" equal "$(json "$r" .language)" '"fr"'
	r=$(probe '{"do":"bindings","calls":[["SetLanguage",["de"]]]}')
	log "SetLanguage de: $r"
	fact "the binding refuses a choice outside the closed list" equal "$(json "$r" .results.SetLanguage.failed | grep -c refusée)" 1
	fact "a refused choice leaves the file as it was" equal "$(jq -r .language "$STATE")" fr
	r=$(probe '{"do":"bindings","calls":[["SetLanguage",["en"]]]}')
	fact "the binding keeps a choice of the closed list" equal "$(json "$r" .results.SetLanguage.ok)" null
	fact "the choice set is written to the state file" equal "$(jq -r .language "$STATE")" en
	command_probe '{"do":"reload"}' > /dev/null
	fact "the page loads again" within 30000 loaded 2
	r=$(last_load)
	fact "the next document carries the choice set, en" equal "$(json "$r" .language)" '"en"'
	quit_by_keys
	fact "Ctrl+Q quits with 0" ends_with kept 20000 0
	# The choice set in the window is kept across a restart: the next window's page speaks it from
	# its first load; then the page's own selector chooses French again, which the page redraws.
	rm -f "$R/proxy.log" "$R/commands"
	SMOKE_PLANT=1 start_desktop again wrap
	fact "the page loads in the window started again" within 40000 loaded 1
	r=$(last_load)
	log "the first load after the restart: $r"
	fact "after a restart the page's root speaks the choice kept, en, from its first load" equal "$(json "$r" .lang) $(json "$r" .language)" '"en" "en"'
	fact "after a restart the page draws its English ready line" within 30000 ready_in "$READY_LINE_EN"
	# The switch is live: the page draws French at once, keeps its key and does not load again.
	# The selector is in the settings' Language tab.
	probe '{"do":"click","sel":"#gear"}' > /dev/null
	fact "the gear opens the settings" within 5000 settings_open
	probe '{"do":"click","sel":"#tab-language"}' > /dev/null
	fact "« Français » is drawn in the settings" more "$(json "$(probe '{"do":"rect","sel":"#language-fr"}')" .rect.w)" 0
	r=$(probe '{"do":"click","sel":"#language-fr"}')
	fact "the selector's « Français » is clicked" equal "$(json "$r" .clicked)" true
	fact "the settings stay open once the language is chosen" settings_open
	fact "their Language tab speaks French" equal "$(json "$(probe '{"do":"text","sel":"#tab-language"}')" .text)" '"Langue"'
	probe '{"do":"click","sel":"#settings-close"}' > /dev/null
	fact "the page chosen French draws its French ready line" within 30000 ready_in "$READY_LINE"
	fact "its root says French" equal "$(json "$(probe '{"do":"report"}')" .lang)" '"fr"'
	sleep 2
	fact "the switch does not load the page again" equal "$(loads)" 1
	fact "the state file keeps the choice the selector made" within 10000 equal_file_language fr
	quit_by_keys
	fact "the window started again quits with 0" ends_with again 20000 0
}

s26() {
	# Native messages follow the live application choice; GTK keeps system-English button IDs.
	echo '{"lead":[{"tool":"bash","args":{"command":"touch native-language-test.txt"}}]}' > "$R/script.json"
	ready_wrapped one || { fail "the bilingual native page is ready"; return; }
	fact "the native-language scenario has a server key" with_key
	local thread w language label r id dialog
	thread=$(new_thread); prompt "$thread" "Fais-le." > /dev/null
	fact "a question waits in the session" within 30000 has "$R/notify.log" '"method":"Notify"'
	w=$(main_window)
	for language in fr en; do
		r=$(probe "{\"do\":\"bindings\",\"calls\":[[\"SetLanguage\",[\"$language\"]],[\"Notify\",[\"sepia\",\"Sepia\",\"Language check\"]]]}")
		fact "the native choice $language is kept" equal "$(json "$r" .results.SetLanguage.ok)" null
		label=Open; [ "$language" = fr ] && label=Ouvrir
		r=$(grep '"method":"Notify"' "$R/notify.log" | tail -1)
		fact "the notification action speaks $language with the same ID" equal "$(jq -c .args.actions <<< "$r")" "[\"default\",\"$label\"]"
		id=$(command_probe '{"do":"pick"}')
		fact "the $language folder dialog opens" within 10000 has_dialog "$w"
		dialog=$(dialog_of "$w"); label='Choose a folder'; [ "$language" = fr ] && label='Choisir un dossier'
		fact "the native folder title follows $language" equal "$(xdotool getwindowname "$dialog")" "$label"
		answer "$dialog" Escape
		r=$(result_of "$id" 15000)
		fact "cancelling the $language folder dialog returns no folder" equal "$(json "$r" .picked)" '""'
		quit_by_keys
		fact "the $language native close question appears" within 10000 has_dialog "$w"
		shot "native-language-$language"
		answer "$(dialog_of "$w")" alt+n
		fact "GTK No keeps the window with application language $language" alive "$(pid_of one)"
	done
	quit_by_keys; fact "the final native question appears" within 10000 has_dialog "$w"
	answer "$(dialog_of "$w")" alt+y
	fact "GTK Yes closes the window with application language en" ends_with one 20000 0
}

s25() {
	# (25) The settings in the window: Ctrl+, opens them, the focus on their first tab. While they are
	# open, the page's Ctrl+N and Ctrl+K act on nothing behind them (a thread on screen: no draft
	# opens), nor its Ctrl+O (a draft on screen: no choice of its folder opens); Entrée held on their
	# close button closes them and its repeats send nothing of the draft behind them; Ctrl+Q, the
	# window's, still quits.
	ready_wrapped one || { fail "the page is ready in the window"; return; }
	local r w
	new_session
	fact "the composer takes the focus" within 20000 composer_ready
	typed "Bonjour de la fumée"
	fact "a thread is on screen, its answer drawn" within 30000 messages_hold "Réponse : Bonjour de la fumée"
	w=$(main_window); xdotool windowfocus --sync "$w" 2>/dev/null; sleep 0.3
	xdotool key ctrl+comma; log "ctrl+comma"
	fact "Ctrl+, opens the settings in the window" within 5000 settings_open
	fact "the settings take the focus on their first tab" equal "$(json "$(probe '{"do":"report"}')" .active)" '"tab-appearance"'
	fact "only the panel of their first tab is drawn" equal "$(json "$(probe '{"do":"rect","sel":"#panel-appearance"}')" .rect.w | awk '$1 > 0 {print "drawn"}') $(json "$(probe '{"do":"rect","sel":"#panel-language"}')" .rect.w)" "drawn 0"
	xdotool key ctrl+n; xdotool key ctrl+k; log "ctrl+n ctrl+k under the settings"
	sleep 1
	r=$(probe '{"do":"report"}')
	fact "an open modal takes Ctrl+N and Ctrl+K: the settings stay open" settings_open
	fact "an open modal takes Ctrl+N: no draft opens behind it" equal "$(json "$(probe '{"do":"text","sel":"#folder-control"}')" .hidden)" true
	fact "an open modal takes Ctrl+K: the focus stays on its tab" equal "$(json "$r" .active)" '"tab-appearance"'
	shot settings
	xdotool key Escape; log "escape"
	fact "Échap closes the settings" within 5000 settings_closed
	xdotool key ctrl+n
	fact "Ctrl+N, the settings closed, opens a draft" within 10000 a_draft
	xdotool key ctrl+comma
	fact "Ctrl+, opens the settings over the draft" within 5000 settings_open
	xdotool key ctrl+o; log "ctrl+o under the settings"
	sleep 1
	fact "an open modal takes Ctrl+O: no choice of the draft's folder opens" equal "$(json "$(probe '{"do":"text","sel":"#folder-popover"}')" .hidden)" true
	# A key held as they close: the display repeats a held key (a letter held in the composer), then
	# Entrée held on « Fermer » closes them and its repeats, the focus back in the composer, send
	# nothing. Red with `if (repeatedFromTheSettings(event)) return;` taken out of gui/page/keys.js.
	xdotool key Escape; log "escape"
	fact "Échap closes the settings over the draft" within 5000 settings_closed
	fact "the draft's composer takes the focus" within 5000 composer_ready
	xdotool keydown x; sleep 1.5; xdotool keyup x; log "x held 1.5 s"
	local held
	held=$(json "$(probe '{"do":"value","sel":"#message"}')" .value)
	fact "the display repeats a held key: the composer holds more than one x" more "$(( ${#held} - 2 ))" 1
	xdotool key ctrl+comma
	fact "Ctrl+, opens the settings over the draft again" within 5000 settings_open
	xdotool key shift+Tab; log "shift+tab"
	fact "Maj+Tab from their tab reaches « Fermer »" equal "$(json "$(probe '{"do":"report"}')" .active)" '"settings-close"'
	xdotool keydown Return; sleep 1.5; xdotool keyup Return; log "return held 1.5 s on the close button"
	fact "Entrée held on « Fermer » closes the settings" within 5000 settings_closed
	sleep 1
	fact "its repeats send nothing: the composer keeps the draft's text" equal "$(json "$(probe '{"do":"value","sel":"#message"}')" .value)" "$held"
	fact "its repeats send nothing: the draft is still on screen" a_draft
	xdotool key ctrl+comma
	fact "Ctrl+, opens the settings once more" within 5000 settings_open
	xdotool key ctrl+q; log "ctrl+q under the settings"
	fact "an open modal does not take Ctrl+Q: the window quits with 0" ends_with one 20000 0
}
# settings_closed: the settings of the page are closed.
settings_closed() { local r; r=$(probe '{"do":"text","sel":"#settings-modal"}' 3000) && [ "$(json "$r" .hidden)" = true ]; }
