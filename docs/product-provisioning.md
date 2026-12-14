# Global reservations and persistent isolated workspaces

`carrier/product.Run` composes the native owner for a trusted host controller.
Prepared host APIs now connect real CLI and GUI RPC startup and the GUI catalog
to this implementation. The dedicated strict carrier build now bootstraps this authority from embedded
artifacts and private deployment settings; see `public-sandbox.md`. Ordinary
carrier/desktop/direct-server startup still refuses `required`.
No historical session directory is silently migrated.

## Global admission

`sessiond.OpenVault` opens an existing absolute, private 0700 vault owned by the
current uid. Its ancestors must stay stable and inaccessible to workers. The
persisted, bounded `policy.json` pins the same policy across every opener.
Changing it, encountering unknown entries, unsafe ownership/modes/links or a
partial initialization requires explicit reconciliation. No implicit repair or
quota expansion occurs.

A short global flock covers validation and provisioning. `Acquire` reserves a
controller-chosen identity by creating and syncing a private slot before opening
its independent transcript lease. Active sessions do not retain the global lock.
Empty, failed and dirty slots all consume capacity, even after restart. Closing a
session or the catalog never deletes a reservation. The per-session lifecycle
marker and flock still fence reuse until verified cleanup. There is deliberately
no garbage collection, automatic dirty-session takeover or command replay here.

For each reserved slot the admission policy charges:

- transcript committed bytes plus its largest replacement staging file;
- two complete workspace generations;
- 16 KiB for bounded control metadata;
- transcript file count, twice the workspace entry count, plus 16 control entries.

These are aggregate **content and entry budgets**, not filesystem block quotas or
preallocated disk space. Filesystem metadata, block rounding and external host
writers can still cause ENOSPC. Persistent storage errors refuse acknowledgement;
uncertain publication poisons the reservation. Kernel tmpfs byte/inode ceilings
separately enforce the running workspace, with memory charged to its cgroup.

## Workspace authority and publication

A new workspace imports only the trusted controller's explicit finite selection
from its held source directory. The private binding pins source device/inode,
selection and limits in at most 8 KiB. Resume uses the stored generation, including
edits, executable bits and deletions; it does not re-import changed host files.
The original project is never mounted writable or changed by publication.
[Task file review](task-workspaces.md) keeps the task seed in its reserved
second generation and adds bounded, operator-only, confirmed host operations.
Ordinary session workspaces have no such operation.

The sealed namespace init mounts a bounded tmpfs on the runtime's prepared
`/project` directory. This avoids hiding any host input path before bubblewrap
resolves its descriptor mounts. It copies the private baseline, sends a held
mount FD to the owner through a dedicated SOCK_SEQPACKET pair, and replaces the
assigned workspace FD before launching the worker. The transfer channel, seed
and control directories are not delegated. Bubblewrap exposes only the resulting
workspace, read-only transcripts/runtime/configuration and scoped broker socket.

After init is reaped and the native cgroup has been cleaned, the owner drains
transcript persistence and captures that held mount into a bounded private
`pending` generation. It syncs files/directories, atomically exchanges `current`
and `pending` with renameat2, syncs the containing directory, removes only the old
private snapshot and syncs again. Only then may the active marker and lease be
released. An uncertain capture, exchange or sync retains the marker; retry does
not republish or acknowledge uncertain state. An abrupt owner death still needs
explicit reconciliation and may lose edits since the last completed snapshot.
This is not a continuous filesystem journal or a power-loss qualification.

## Controller and remaining activation gates

The shared native controller takes only host-held immutable runtime/init,
provisioning policy, explicit source selection, bounded public configuration,
private broker endpoint and cgroup delegation. It fixes the worker policy and
empty environment, obtains storage limits from the reservation, and owns cleanup
through workspace publication. The host supplies the trusted artifact receipt,
public configuration, broker and delegated cgroup; arbitrary CLI or HTTP input
cannot become such an authority. Tests use synthetic settings and credentials.

Before automatic public activation, finish concurrent project-session and fork workspace policy, permission/profile/grant projection,
credential refresh, supported interactive/platform
qualification and the full release gate. The provider tests use the pinned SDK
against synthetic local HTTP. No personal account call or independent GLM review
is credited. GLM 5.4 review is now requested immediately by the operator; completed verdicts
and failed transport attempts are distinguished in the evidence log. R1 stays inactive.


## Prepared host startup and the GUI catalog

`SessionController.prepare(program, authorities)` binds an explicit trusted host
catalog to native vault slots. It snapshots all project, policy, selected-file and
public-configuration values before its first await, provisions each slot through
the packaged `libexec/session-controller`, and accepts only the exact returned
binding. Preparing storage does not qualify the runtime or enable strict product
admission. The host supplies the helper from its authenticated installation and
owns the cgroup delegation and per-run broker factory; HTTP fields and environment
values cannot create a controller or select its executable.

`startControllerCLI` runs bounded print/JSON sessions; `startGui({controller})`
starts real RPC workers with the same native owner and catalog. The GUI adds the
prepared projects at startup, lists CLI transcripts before creating a GUI thread,
and reopens them after a server restart. Session paths are translated only through
`SessionPaths`; the worker sees `/session`, `/project` and `/opt/sepia/pkg`. Host GUI
holds are keyed by the mapped absolute transcript, and the native slot lease remains
the cross-process authority. A slot serves one live worker at a time; it is not a
pool of concurrent sessions for the same project.

The native helper takes no arguments or ambient environment. FD 3 carries at most
2 MiB of control JSON, including public settings; FD 4 independently carries the
host's lifetime. FD 5 is a separate, close-on-exec diagnostic pipe carrying only a
fixed failure code. None of these host channels reaches the worker. The Node owner
accepts a diagnostic only after EOF, within 64 bytes, with exact framing and native
exit 78; worker stderr is never admission authority. Incomplete packets have a
five-second deadline. Owner loss, the execution deadline or termination cancels
the real worker; an interrupted native run cannot report successful completion.
Normal shutdown awaits native cleanup and workspace publication before releasing the
slot. The GUI allows thirty seconds for this native shutdown before its final
owned-child kill. A forced kill is not proof of clean publication: existing dirty
slot recovery rules continue to apply. Broker leases are revoked on abort or child
exit. Native diagnostics are fixed codes, never control or credential contents.

Prepared GUI sessions currently reject private projects, unprepared projects,
dynamic profiles/grants/provider changes and transcript deletion/measurement. The
prepared public model configuration and host broker define their authority. The
ordinary GUI path remains compatible when no controller is supplied. The packaged
helper and exported host APIs are available, and the strict carrier bootstraps them automatically for configured projects.
Ordinary builds and direct server/desktop admission still refuse `required`.
Interactive CLI and the full profile/auth lifecycle remain activation gates.
Automatic cgroup provisioning and strict provider OS budgets have separate
qualification in the public startup and provider evidence. Persistent quotas still bound
logical content and entries, not physical filesystem allocation; workspaces are
checkpointed at shutdown, not continuously journaled.

## Explicit maintenance and charged archives

The public `self sessions` commands in [the strict launcher guide](public-sandbox.md)
operate on this same vault, serializing with admission and native execution.
`list`/`inspect` return metadata and a content-bound revision; `release` archives a
nonempty reservation; `restore` copies only committed state into a new reservation;
`delete-archive` requires explicit confirmation. Archives remain fully charged at
peak byte/entry budget, and restoration needs room for both copies. No implicit
reclaim, historical command replay or automatic dirty-owner takeover is added.
A native active marker includes the exact owned cgroup path/device/inode receipt.
Reconciliation only removes that exact empty leaf, or accepts its absence; it
never signals stored PIDs. Legacy opaque markers conservatively refuse release.
