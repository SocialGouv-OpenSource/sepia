# Global reservations and persistent isolated workspaces

`carrier/product.Run` composes the native owner for a trusted host controller.
The real CLI and GUI RPC capsule tests now call this implementation instead of
assembling their own mount policy. This is an internal integration boundary;
`SEPIA_SANDBOX=required` still refuses public carrier/desktop/server startup.
The normal `startGui` folder catalog and the public CLI dispatcher do not yet
provision these slots. No historical session directory is silently migrated.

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
The original project is never mounted writable or changed by publication. Apply
back to that project, conflict handling and permission-rule compilation remain
separate work.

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
through workspace publication. The fixture still supplies the trusted artifact
receipt, synthetic settings/credentials and delegated cgroup; arbitrary CLI or
HTTP input cannot become such an authority.

Before public activation, finish authenticated runtime/controller packaging and
separate CLI/GUI startup dispatch, catalog-to-slot mapping (including concurrent
sessions and fork workspace policy), permission/profile/grant projection,
provider native OS budgets and credential refresh, supported interactive/platform
qualification and the full release gate. The provider tests use the pinned SDK
against synthetic local HTTP. No personal account call or independent GLM review
is credited. GLM 5.4 review and retrospective remain deferred to allowance return
this evening by the operator's decision; R1 stays inactive.
