#!/bin/bash
# The check of a built sepia-desktop (`task desktop:check`): what the shipped binary must be, read
# from what the host's loader and Go say of it. Bash and the host's programs alone: it runs where
# `task desktop` builds, outside devbox.
#
#   - its libraries, as the host's loader resolves them: WebKitGTK 4.1 and not 4.0, nothing of
#     /nix/store (nix's WebKit draws a black window on a host that is not NixOS);
#   - its build, as `go version -m` prints it: exactly the tags given (no debug, no devtools: no
#     inspector in the window), cgo on, `-trimpath` and no version-control stamp, the two that make
#     two builds of one tree on one machine give one file.
#
# Usage: desktop-check.sh BINARY TAGS
#        desktop-check.sh judge LIBRARIES BUILT TAGS   (what ldd and `go version -m` said, as files)
# Ends with 1 and says each refusal on its error output, with 0 when the binary is the one to ship.
set -u

# Says why the build is refused, one line a refusal, from the texts of ldd and `go version -m`.
judge() {
	local libraries=$1 built=$2 tags=$3
	local settings given
	if grep -q /nix/store <<< "$libraries"; then echo "sepia-desktop links a library of /nix/store: it would draw a black window here"; fi
	grep -q 'libwebkit2gtk-4\.1\.so' <<< "$libraries" || echo "sepia-desktop does not link WebKitGTK 4.1"
	if grep -q 'libwebkit2gtk-4\.0\.so' <<< "$libraries"; then echo "sepia-desktop links WebKitGTK 4.0"; fi
	settings="$(grep -E '^[[:space:]]*build[[:space:]]' <<< "$built")"
	given="$(sed -n 's/^[[:space:]]*build[[:space:]]*-tags=//p' <<< "$settings")"
	[ "$given" = "$tags" ] || echo "sepia-desktop is built with the tags «$given», where exactly $tags are"
	if grep -qE 'debug|devtools' <<< "$settings"; then echo "sepia-desktop is built with an inspector"; fi
	grep -qE '^[[:space:]]*build[[:space:]]+CGO_ENABLED=1$' <<< "$settings" || echo "sepia-desktop is built without cgo: it has no window"
	grep -qE '^[[:space:]]*build[[:space:]]+-trimpath=true$' <<< "$settings" || echo "sepia-desktop is built without -trimpath: it carries the paths of the machine that built it, and two builds of one tree differ"
	if grep -qE '^[[:space:]]*build[[:space:]]+vcs' <<< "$settings"; then echo "sepia-desktop carries a version-control stamp: it is built without -buildvcs=false, and two builds of one tree differ"; fi
}

if [ "${1:-}" = judge ] && [ $# -eq 4 ]; then
	refusals="$(judge "$(cat "$2")" "$(cat "$3")" "$4")"
elif [ $# -eq 2 ] && [ "$1" != judge ]; then
	# The host's loader and Go answer: devbox's ldd would resolve every library in /nix/store.
	libraries="$(env -i PATH=/usr/bin:/bin /usr/bin/ldd "$1")" || { echo "ldd cannot read $1" >&2; exit 1; }
	built="$(env -i PATH=/usr/local/go/bin:/usr/bin:/bin /usr/local/go/bin/go version -m "$1")" || { echo "go version -m cannot read $1" >&2; exit 1; }
	refusals="$(judge "$libraries" "$built" "$2")"
else
	echo "usage: desktop-check.sh BINARY TAGS, or desktop-check.sh judge LIBRARIES BUILT TAGS" >&2
	exit 2
fi
if [ -n "$refusals" ]; then
	echo "$refusals" >&2
	exit 1
fi
[ "${1:-}" = judge ] || echo "sepia-desktop: WebKitGTK 4.1, no /nix/store, tags $2, -trimpath, sha256 $(sha256sum "$1" | cut -c1-64)"
