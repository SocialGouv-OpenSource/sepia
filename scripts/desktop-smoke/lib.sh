#!/bin/bash
# The helpers of the desktop's smoke, sourced by inner.sh: facts and their verdicts, bounded waits,
# the desktop, its window and its dialogs, the server, and the smoke's own questions to it.

now() { date +%s%3N; }
log() { echo "$(now) $*" >> "$R/smoke.log"; }

# fact <name> <command…>: the fact holds when the command answers 0.
fact() {
	local name=$1; shift
	if "$@"; then echo "held $name" >> "$R/verdicts"; log "held: $name"
	else echo "FAILED $name" >> "$R/verdicts"; log "FAILED: $name"; fi
}
fail() { echo "FAILED $*" >> "$R/verdicts"; log "FAILED: $*"; }
held() { echo "held $*" >> "$R/verdicts"; log "held: $*"; }

# within <ms> <command…>: waits until the command answers 0, at most ms; 1 past it.
within() {
	local deadline=$(( $(now) + $1 )); shift
	while :; do
		"$@" && return 0
		(( $(now) >= deadline )) && return 1
		sleep 0.1
	done
}
# equal <a> <b>, more <a> <b>, has <file> <text>, lacks <file> <text>: small facts.
equal() { [ "$1" = "$2" ]; }
more() { [ "${1:-0}" -gt "${2:-0}" ] 2>/dev/null; }
has() { grep -qF -- "$2" "$1" 2>/dev/null; }
lacks() { ! grep -qF -- "$2" "$1" 2>/dev/null; }

# The agent directory of the run: the fake model, its script (script.json, an echo by default).
agent_directory() {
	cat > "$R/fake.ts" <<EOF
import fake from "$SMOKE_CHECKOUT/test/fixtures/fake-provider.ts";
export default function (pi) {
	fake(pi, "$R/script.json");
	pi.on("session_start", async (_event, ctx) => {
		await ctx.modelRegistry.refresh({ allowNetwork: false });
		const model = ctx.modelRegistry.find("fake", "main");
		if (!model || !(await pi.setModel(model))) throw new Error("fake/main is not selected in the smoke");
	});
}
EOF
	echo '{}' > "$R/agent/sepia/permissions.json"
	printf '{"extensions":["%s"],"defaultProvider":"fake","defaultModel":"main","enableInstallTelemetry":false}\n' "$R/fake.ts" > "$R/agent/settings.json"
	[ -e "$R/script.json" ] || echo '{"lead":[{"echo":"Réponse : "},{"echo":"Réponse : "},{"echo":"Réponse : "}]}' > "$R/script.json"
}

# The desktop's state file (the theme, the language, the window's place) under the shared data root.
STATE=$XDG_DATA_HOME/sepia/desktop/state.json
# The smoke pins its language (rvp F23): the window runs under LANG=C.UTF-8, whose « Système » is
# English, and its facts read the page's French; the choice kept in the state file says French. The
# window's own locale stays C.UTF-8: its native questions are answered by GTK's English mnemonics.
PINNED_LANGUAGE=fr
kept_theme() {
	# kept_theme <theme>|none: the state file a start reads, French pinned; none keeps no theme.
	mkdir -p -m 700 "$XDG_DATA_HOME/sepia/desktop"
	if [ "$1" = none ]; then printf '{"version":1,"language":"%s"}\n' "$PINNED_LANGUAGE" > "$STATE"
	else printf '{"version":1,"theme":"%s","language":"%s"}\n' "$1" "$PINNED_LANGUAGE" > "$STATE"; fi
	chmod 600 "$STATE"
}
# pin_language: the state file a scenario starts from keeps what an earlier one left, with French
# chosen (before each scenario, inner.sh).
pin_language() {
	mkdir -p -m 700 "$XDG_DATA_HOME/sepia/desktop"
	local kept='{"version":1}'
	[ -s "$STATE" ] && kept=$(cat "$STATE")
	jq -c --arg l "$PINNED_LANGUAGE" '.language = $l' <<< "$kept" > "$STATE.pin" && mv "$STATE.pin" "$STATE"
	chmod 600 "$STATE"
}
# kept_theme_only <theme>: a state file with a theme and no choice of language: the window's « Système ».
kept_theme_only() {
	mkdir -p -m 700 "$XDG_DATA_HOME/sepia/desktop"
	printf '{"version":1,"theme":"%s"}\n' "$1" > "$STATE"; chmod 600 "$STATE"
}
kept_language() {
	# kept_language <theme> <choice>: the state file a start reads, with a theme and a choice of language.
	mkdir -p -m 700 "$XDG_DATA_HOME/sepia/desktop"
	printf '{"version":1,"theme":"%s","language":"%s"}\n' "$1" "$2" > "$STATE"; chmod 600 "$STATE"
}

# start_desktop <name> <real|wrap> [arguments…]: a sepia-desktop of the session's, started from the
# run's project folder; its output in desktop-<name>.log, its pid in DESKTOP_<name>.
start_desktop() {
	local name=$1 kind=$2; shift 2
	( cd "$R/proj" && exec "$SMOKE_SESSION/bin-$kind/sepia-desktop" "$@" ) > "$R/desktop-$name.log" 2>&1 &
	printf -v "DESKTOP_$name" '%s' "$!"
	log "desktop $name ($kind) pid $! $*"
}
pid_of() { local var="DESKTOP_$1"; echo "${!var}"; }
alive() { [ -e "/proc/$1" ] && ! grep -q '^State:[[:space:]]*Z' "/proc/$1/status" 2>/dev/null; }
gone() { ! alive "$1"; }
# ends_with <name> <ms> <status>: the desktop ends within ms, with that status.
ends_with() {
	local pid got; pid=$(pid_of "$1")
	within "$2" gone "$pid" || { log "desktop $1 still runs after $2 ms"; return 1; }
	wait "$pid" 2>/dev/null
	got=$?
	log "desktop $1 ended with $got"
	[ "$got" = "$3" ]
}

# The window: the visible X windows of the class the desktop sets (ProgramName).
windows() { xdotool search --onlyvisible --classname sepia-desktop 2>/dev/null; }
window_count() { windows | grep -c .; }
has_windows() { [ "$(window_count)" -ge "$1" ]; }
main_window() { windows | head -1; }
geometry() { xdotool getwindowgeometry --shell "$1" 2>/dev/null; }
# settled <window>: the window's geometry once two looks 300 ms apart agree (GTK places a window
# after it shows it), within 5 s.
settled() {
	local w=$1 a b deadline=$(( $(now) + 5000 ))
	a=$(geometry "$w")
	while :; do
		sleep 0.3
		b=$(geometry "$w")
		[ "$a" = "$b" ] && break
		(( $(now) >= deadline )) && break
		a=$b
	done
	echo "$b"
}
# dialog_of <main>: a window of the desktop's that is transient for the main window.
dialog_of() {
	local w
	for w in $(windows); do
		[ "$w" = "$1" ] && continue
		xprop -id "$w" WM_TRANSIENT_FOR 2>/dev/null | grep -q 'window id' && { echo "$w"; return 0; }
	done
	return 1
}
has_dialog() { dialog_of "$1" > /dev/null; }
# answer <dialog> <keys>: the dialog takes the focus, then the keys (alt+y « Yes », alt+n « No »,
# Return its default).
answer() { xdotool windowfocus --sync "$1" 2>/dev/null; sleep 0.2; xdotool key "$2"; log "answered $1 with $2"; }

# shot <name>: the screen; pixel <shot> <x> <y>: srgb(r,g,b); colours <shot> <WxH+X+Y>: how many.
shot() { import -window root "$R/$1.png" 2>> "$R/smoke.log"; log "shot $1"; }
pixel() { convert "$R/$1.png" -format "%[pixel:p{$2,$3}]" info: 2>/dev/null; }
colours() { convert "$R/$1.png" -crop "$2" +repage -format '%k' info: 2>/dev/null; }
# is_ground <pixel> <light|dark>: the ground of the desktop's views in that scheme.
is_ground() {
	case "$2" in
	light) [ "$1" = "srgb(246,241,231)" ];;
	dark) [ "$1" = "srgb(28,26,23)" ];;
	esac
}
# luminous <pixel>: a light colour (the sum of its channels above half).
luminous() { local c=${1#srgb(}; c=${c%)}; local r g b; IFS=, read -r r g b <<< "$c"; [ -n "$b" ] && [ $(( r + g + b )) -gt 382 ]; }
dim() { local c=${1#srgb(}; c=${c%)}; local r g b; IFS=, read -r r g b <<< "$c"; [ -n "$b" ] && [ $(( r + g + b )) -le 382 ]; }
# srgb <"rgb(r, g, b)">: the colour as convert writes it.
srgb() { echo "s$(tr -d '" ' <<< "$1")"; }

# The interface's folder, its lock and journal, and the server it names.
instance_dir() { ls -d "$XDG_RUNTIME_DIR"/sepia/gui-* 2>/dev/null | head -1; }
server_pid() { local d; d=$(instance_dir); [ -n "$d" ] && head -1 "$d/lock" 2>/dev/null; }
journal() { local d; d=$(instance_dir); [ -n "$d" ] && cat "$d/journal" 2>/dev/null; }
server_up() { local p; p=$(server_pid); [ -n "$p" ] && alive "$p" && tr '\0' ' ' < "/proc/$p/cmdline" | grep -q 'gui/server.ts'; }
# processes <pattern>: the processes of the run's namespace whose command line holds the pattern.
processes() {
	local p
	for p in /proc/[0-9]*; do
		p=${p#/proc/}
		alive "$p" && tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null | grep -q -- "$1" && echo "$p"
	done
}
none_of() { [ -z "$(processes "$1")" ]; }
# descendants <pid>: what a process started, from its own entries of /proc.
descendants() { local p=$1 t c; for t in /proc/"$p"/task/*; do for c in $(cat "$t/children" 2>/dev/null); do echo "$c"; descendants "$c"; done; done; }
# pipes <pid>: the descriptors of a process that are pipes.
pipes() { local n=0 f; for f in /proc/"$1"/fd/*; do [[ $(readlink "$f" 2>/dev/null) == pipe:* ]] && n=$((n + 1)); done; echo "$n"; }

# The smoke's key to the server: the fake opener trades the latest address the desktop opens on
# `open` (a cancelled picker of `sepia self launch`), and keeps the key in the run's secret folder.
with_key() {
	if [ ! -s "$SMOKE_SECRET/key" ]; then
		SMOKE_PICK=cancel "$SMOKE_REAL_CARRIER" self launch >> "$R/launch.log" 2>&1
		within 10000 test -s "$SMOKE_SECRET/key" || return 1
	fi
	{ printf 'Origin: %s\n' "$(cat "$SMOKE_SECRET/origin")"; printf 'X-Sepia-Key: %s\n' "$(cat "$SMOKE_SECRET/key")"; printf 'Content-Type: application/json\n'; } > "$SMOKE_SECRET/headers"
	cat "$SMOKE_SECRET/key" >> "$SMOKE_SECRET/seen"
}
# api <route> [json]: a question to the server with the smoke's key; its answer on the output.
api() {
	curl -s --max-time 20 -H @"$SMOKE_SECRET/headers" --data "${2:-{\}}" "$(cat "$SMOKE_SECRET/origin")$1"
}
# attention: the first record of the attention stream.
attention() {
	curl -s --max-time 5 -H @"$SMOKE_SECRET/headers" --data '{}' "$(cat "$SMOKE_SECRET/origin")/api/attention" 2>/dev/null | head -1
}

# The probe (SMOKE_PLANT): commands to it, the facts it reports in smokeproxy's log.
command_probe() {
	# command_probe <json>: answers the id the probe reports the command's result under: the
	# command's line in the file of commands, which a subshell's call counts too.
	local id=1
	[ -f "$R/commands" ] && id=$(( $(wc -l < "$R/commands") + 1 ))
	echo "{\"id\":$id,${1#\{}" >> "$R/commands"
	echo "$id"
}
# result_of <id> <ms>: the fact the probe reported for a command, as JSON, within ms.
reported() { grep '"ev":"fact"' "$R/proxy.log" 2>/dev/null | grep -q "\"ev\":\"done\".*\"id\":$1[,}]"; }
result_of() {
	local id=$1 found
	within "$2" reported "$id" || return 1
	found=$(grep '"ev":"fact"' "$R/proxy.log" | jq -c --argjson id "$id" 'select(.fact.ev == "done" and .fact.id == $id) | .fact' | tail -1)
	echo "$found"
}
# probe <json> <ms>: a command, and its result.
probe() { local id; id=$(command_probe "$1"); result_of "$id" "${2:-10000}"; }
# loads: how many times the probe started (a load of the page).
loads() { grep -c '"ev":"load"' <(grep '"ev":"fact"' "$R/proxy.log" 2>/dev/null); }
# loaded <n>: the page has loaded at least n times.
loaded() { [ "$(loads)" -ge "$1" ]; }
last_load() { grep '"ev":"fact"' "$R/proxy.log" 2>/dev/null | jq -c 'select(.fact.ev == "load") | .fact' | tail -1; }

# no_secret_in_the_results: no one-time code and no key of the run in what the run keeps.
no_secret_in_the_results() {
	local file found=""
	for file in "$R"/*.log "$R"/*.json "$R/verdicts" "$R/commands" "$(instance_dir)/journal"; do
		[ -f "$file" ] || continue
		grep -qE '#[A-Za-z0-9_-]{43,}' "$file" && found="$found $file"
		if [ -s "$SMOKE_SECRET/seen" ]; then grep -qFf "$SMOKE_SECRET/seen" "$file" && found="$found $file"; fi
	done
	rm -f "$SMOKE_SECRET/seen"
	if [ -z "$found" ]; then held "no code nor key in clear in the run's files"; else fail "no code nor key in clear in the run's files:$found"; fi
}

# start_ready <name> <real|wrap> [arguments…]: a desktop started, and its server up within 60 s.
start_ready() {
	start_desktop "$@"
	within 60000 server_ready || { log "no server ready for desktop $1"; return 1; }
	# The desktop trades the code of the address it read, then draws the page.
	sleep 1
	within 20000 has_windows 1
}
# server_ready: the server of the interface has printed its first address (the journal, its code cut).
server_ready() { journal | grep -qE '^http://127\.0\.0\.1:[0-9]+/#'; }
# open_streams <route>: the requests of a route through the test proxy that are answered and not
# ended: the streams of the desktop's proxy that live.
open_streams() {
	local answered ended
	answered=$(grep -c "\"ev\":\"answer\",\"method\":\"POST\",\"route\":\"$1\",\"status\":200" "$R/proxy.log" 2>/dev/null)
	ended=$(grep '"ev":"request"' "$R/proxy.log" 2>/dev/null | grep -c "\"route\":\"$1\",\"status\":200")
	echo $(( answered - ended ))
}
# new_thread [json]: a thread made with the smoke's key, its id on the output; then prompt <id> <text>.
new_thread() { api /api/new "${1:-{\"private\":true\}}" | jq -r '.id // empty'; }
prompt() { api /api/command "$(jq -cn --arg t "$1" --arg m "$2" '{thread: $t, command: {type: "prompt", message: $m}}')"; }
# pi_up: a thread's pi runs (the store's launcher, re-entered by the server for each thread).
pi_up() { [ -n "$(processes '^pi ')" ]; }
# lock_free: the lock of the interface is held by no process.
lock_free() { local d; d=$(instance_dir); [ -n "$d" ] && flock -n "$d/lock" true; }
# click_at <x> <y> [button]: a click of the pointer, as the user makes it.
click_at() { xdotool mousemove --sync "$1" "$2" click "${3:-1}"; log "click ${3:-1} at $1,$2"; }
# probed_rect <json>: the centre of the rect a probe command answered, in the screen's pixels.
centre_of() {
	local r=$1 w=$2 X Y WIDTH HEIGHT WINDOW SCREEN
	eval "$(geometry "$w")"
	echo "$(( X + $(json "$r" .rect.x) + $(json "$r" .rect.w) / 2 )) $(( Y + $(json "$r" .rect.y) + $(json "$r" .rect.h) / 2 ))"
}
# opened: the lines of the fake opener.
opened() { grep -c . "$R/xdg-open.log" 2>/dev/null || echo 0; }
opened_more() { [ "$(opened)" -gt "$1" ]; }
