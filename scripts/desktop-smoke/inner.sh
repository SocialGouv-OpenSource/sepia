#!/bin/bash
# One scenario of the desktop's smoke, inside the confinement of confine.sh (its own process
# namespace, no network but the loopback, a private session bus, a virtual screen).
#
#   inner.sh <scratch> <session> <scenario> <checkout>
#
# The run's folder is <session>/runs/<scenario>: its home, every XDG folder but the data root (the
# store, shared, under <scratch>/data), its agent directory, a fake opener and a fake folder picker
# first on the PATH, a fake notification server on the bus. Each fact the scenario checks is a line
# of <run>/verdicts, `held …` or `FAILED …`; the run exits 1 when one failed.
set -u
S=$1; session=$2; scenario=$3; checkout=$4
here=$(cd "$(dirname "$0")" && pwd)
R=$session/runs/$scenario
export SMOKE_RUN=$R SMOKE_SESSION=$session SMOKE_CHECKOUT=$checkout
export HOME=$R/home XDG_DATA_HOME=$S/data XDG_CONFIG_HOME=$R/config XDG_CACHE_HOME=$R/cache XDG_STATE_HOME=$R/state
export XDG_RUNTIME_DIR=$R/run TMPDIR=$R/tmp PI_CODING_AGENT_DIR=$R/agent
export SMOKE_SECRET=$R/secret SMOKE_TOOLS=$session/tools SMOKE_PROBE=$session/tools/probe.js SMOKE_REAL_CARRIER=$session/tools/sepia
mkdir -p "$HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_STATE_HOME" "$TMPDIR" "$R/fakebin" "$R/proj" "$R/agent/sepia"
mkdir -p -m 700 "$XDG_RUNTIME_DIR" "$SMOKE_SECRET"
cp "$here/xdg-open" "$here/zenity" "$R/fakebin/"
export PATH=$R/fakebin:/usr/bin:/bin
unset GTK_THEME WEBKIT_DISABLE_DMABUF_RENDERER

# shellcheck source=lib.sh
source "$here/lib.sh"
# shellcheck source=scenarios.sh
source "$here/scenarios.sh"

agent_directory
log "scenario $scenario DISPLAY=$DISPLAY bus=${DBUS_SESSION_BUS_ADDRESS:+set}"
"$SMOKE_TOOLS/fakenotify" "$R/notify.log" > "$R/fakenotify.out" 2>&1 &
NOTIFIER=$!
within 5000 grep -q '"ready"' "$R/notify.log" || fail "the fake notification server took the bus's name"

status=1
cleanup() {
	# What the scenario started ends with the process namespace; the secrets of the run go now.
	rm -f "$SMOKE_SECRET/key" "$SMOKE_SECRET/origin" "$SMOKE_SECRET/headers" "$SMOKE_SECRET/trade.json"
	no_secret_in_the_results
	failed=$(grep -c '^FAILED ' "$R/verdicts" 2>/dev/null)
	held=$(grep -c '^held ' "$R/verdicts" 2>/dev/null)
	[ "${failed:-0}" -eq 0 ] && [ "${held:-0}" -gt 0 ] && [ "$status" -eq 0 ] || status=1
	log "scenario $scenario ends: ${held:-0} held, ${failed:-0} failed, status $status"
	exit "$status"
}
trap cleanup EXIT
if declare -F "s$scenario" > /dev/null; then
	pin_language
	"s$scenario"
	status=0
else
	fail "scenario $scenario exists"
fi
