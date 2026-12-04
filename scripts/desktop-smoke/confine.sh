#!/bin/bash
# The desktop's smoke, each scenario in a confinement of its own: no network but the loopback, a
# process namespace of its own (nothing a scenario starts outlives it, and it sees no process of
# the machine), a private session bus, a virtual screen of 1440x900, nothing of the user's
# environment, every XDG folder and the home under the scratch folder. Never on the user's display.
#
#   confine.sh <scratch> <sepia-desktop> <sepia> <tools> [scenario…]
#
# <tools> holds fakenotify and smokeproxy (built with the tag smoke) and dragsource (dragsource.c). Without a scenario, every
# one runs. Each run is a folder of its own under <scratch>/sessions/<time>/; the store the
# carrier extracts is kept in <scratch>/data from one session to the next. SMOKE_FROM_CHECKOUT, a list
# of the page's routes (`/composer.js,…`), has the test proxy serve them from this checkout: a change
# of the page seen in the window before a store carries it. SMOKE_DEFECT plants a defect of the
# page's own guards through the test proxy (smokeproxy's `defects`), to see a scenario red. Exits 0 when every
# scenario held each of its facts, 1 when one did not, 2 when the smoke could not run.
set -u
here=$(cd "$(dirname "$0")" && pwd)
[ $# -ge 4 ] || { echo "confine.sh <scratch> <sepia-desktop> <sepia> <tools> [scenario…]" >&2; exit 2; }
S=$1; desktop=$2; carrier=$3; tools=$4; shift 4
ALL=(1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26)
scenarios=("$@"); [ ${#scenarios[@]} -gt 0 ] || scenarios=("${ALL[@]}")
for program in "$desktop" "$carrier" "$tools/fakenotify" "$tools/smokeproxy" "$tools/dragsource"; do
	[ -x "$program" ] || { echo "the smoke needs $program" >&2; exit 2; }
done
for program in unshare ip ss dbus-run-session xvfb-run xauth xdotool xprop xwininfo import convert curl jq gdbus flock metacity python3 setxkbmap; do
	command -v "$program" > /dev/null || { echo "the smoke needs $program on the host" >&2; exit 2; }
done
checkout=$(cd "$here/../.." && pwd)
session=$S/sessions/$(date +%Y%m%d-%H%M%S)
mkdir -p "$session" "$S/data" || exit 2
chmod 700 "$S/data"
S=$(cd "$S" && pwd); session=$(cd "$session" && pwd)

# The desktop beside the carrier it starts: the real one, or the smoke's wrapper of it.
for kind in real wrap; do
	mkdir -p "$session/bin-$kind"
	cp "$desktop" "$session/bin-$kind/sepia-desktop" || exit 2
done
ln -s "$(readlink -f "$carrier")" "$session/bin-real/sepia"
cp "$here/sepia" "$session/bin-wrap/sepia"
mkdir -p "$session/tools"
cp "$tools/fakenotify" "$tools/smokeproxy" "$tools/dragsource" "$here/probe.js" "$session/tools/"
ln -s "$(readlink -f "$carrier")" "$session/tools/sepia"

uid=$(id -u); gid=$(id -g)
# The virtual screen draws in software: mesa's EGL vendor alone, where the machine has it, so that
# neither Xvfb nor WebKit loads a vendor that needs the device nodes of a graphics card.
mesa=/usr/share/glvnd/egl_vendor.d/50_mesa.json
[ -r "$mesa" ] || mesa=
confined() {
	# $1 the log, then the command, run with the namespaces of a scenario.
	local out=$1; shift
	env -i PATH=/usr/bin:/bin LANG=C.UTF-8 USER="$USER" LOGNAME="$LOGNAME" SHELL=/bin/bash HOME="$session/home" ${mesa:+__EGL_VENDOR_LIBRARY_FILENAMES="$mesa"} ${SMOKE_FROM_CHECKOUT:+SMOKE_FROM_CHECKOUT="$SMOKE_FROM_CHECKOUT"} ${SMOKE_DEFECT:+SMOKE_DEFECT="$SMOKE_DEFECT"} \
		unshare -rnmpf --mount-proc bash -c 'ip link set lo up && unshare --map-user="$0" --map-group="$1" "${@:2}"; exit $?' "$uid" "$gid" "$@" > "$out" 2>&1
}

# The store is extracted once, before any scenario times a start.
confined "$session/extract.log" env XDG_DATA_HOME="$S/data" HOME="$session/home" "$session/tools/sepia" --version
extracted=$?
[ $extracted -eq 0 ] || { echo "the carrier does not start: $(tail -3 "$session/extract.log")" >&2; exit 2; }

status=0
for scenario in "${scenarios[@]}"; do
	R=$session/runs/$scenario
	mkdir -p "$R"
	confined "$R/confined.log" dbus-run-session --config-file="$here/session-bus.conf" -- xvfb-run -a -s "-screen 0 1440x900x24" "$here/inner.sh" "$S" "$session" "$scenario" "$checkout"
	code=$?
	held=$(grep -c '^held ' "$R/verdicts" 2>/dev/null)
	failed=$(grep -c '^FAILED ' "$R/verdicts" 2>/dev/null)
	if [ "$code" -eq 0 ] && [ "${failed:-0}" -eq 0 ] && [ "${held:-0}" -gt 0 ]; then
		echo "($scenario) held: ${held} facts"
	else
		status=1
		echo "($scenario) FAILED (status $code, ${held:-0} held, ${failed:-0} failed):"
		grep '^FAILED ' "$R/verdicts" 2>/dev/null | sed 's/^/    /'
	fi
done
echo "runs: $session/runs"
exit $status
