# Explicit isolated session bindings

`gui/SessionPaths` binds one trusted leased transcript directory to `/session`
and one host workspace to `/project`. Only bounded simple JSONL basenames map.
The immutable binding rejects normalization, traversal, nested paths and foreign
prefixes. That grammar of a transcript's name is exported as `sessionBasename`
and is the one every reader of this package admits: the files the GUI creates, a
name handed back to a strict command (`--session` of the print, `self memory` and
`self tasks`) and the name the print's result record gives back. It converts
spelling; it grants nothing. Its argument converter accepts exactly the owner's four-element
session tuple, never arbitrary CLI flags, resume aliases or prompt text.
It converts spelling; it grants no filesystem authority. Native leases, private
stable directories and read-only worker mounts remain mandatory.

A trusted launcher may return this binding as `Launch.sessions`. `ThreadChild`
then translates `get_state.sessionFile` before the GUI compares ownership; a
foreign worker claim is refused. With no binding, the existing runtime behavior
is unchanged. The GUI command allowlist still does not expose arbitrary
`new_session` or `switch_session` paths to a page.

`SessionFolder` may receive the same binding for that exact directory. It only
accepts `/project` headers for the bound workspace and returns the host cwd when
opening a transcript. Fork validation still checks the admitted directory,
header id and inode. No generic `/project` exception applies to legacy sessions.
The owner must install bindings from its private catalog, never from an HTTP
field or a transcript's claim. This is not yet a production folder/catalog
provisioner or a sandbox dispatcher.

The immutable capsule tests execute real CLI arguments after conversion, and
real GUI creation, fork, persistence and resume through these two owners. The
first fork test incorrectly assumed an empty fork was already persisted; it now
sends a new turn before inspecting the durable fork. A same-length foreign
prefix exposed a missing negative witness during mutations and is now covered.
The interrupted legacy live-hold mutation revealed a fixture cleanup leak;
owned fixture processes and unexpected leases are now released even on failure.

Qualification: 234 affected unit passes and one expected skip, ten final mapping/
hold tests, types and three real capsule scenarios. 146 distinct affected
mutations were killed across the preserved interrupted run and its completed
15-mutation continuation; 5483 aggregate anchors were checked. No browser,
full release gate, new standalone build, real provider call or product activation
is claimed by this increment. GLM 5.4 review remains deferred by operator decision.
