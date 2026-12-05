# Supervised persistent transcripts

The isolated writer can now use a trusted native storage service. This does not
activate the product sandbox or the R1 command journal. The product still needs
bounded workspace persistence, aggregate provisioning and production dispatch.
The generated catalog, explicit host/guest mapping and SDK bridge now have
qualified components; see `session-mapping.md` and `provider-broker.md`.

## Authority and quotas

`carrier/transcriptstore.Open` borrows a held private data directory under an owned
transcript lease. Only the trusted supervisor can write it. The worker sees a
read-only mount at `/session`; it receives neither the control directory nor a
writable directory descriptor. Arbitrary shell writes therefore cannot bypass the
service's accounting. The caller must fence/reap previous workers and keep parent
namespaces and directory topology stable. A cooperative lock alone is insufficient.

The controller supplies three positive limits: committed content bytes (at most
1 GiB), bytes per file (at most 256 MiB and no more than the total), and file count
(at most 1024). They are API ceilings, not product defaults. A single atomic
replacement may temporarily consume one additional file and FileBytes extra data;
peak content is at most Bytes+FileBytes. These are enforced content/inode-count
budgets, not filesystem block quotas or a free-space reservation. Metadata,
filesystem journal, allocation granularity and other sessions require separate
aggregate provisioning. The fixture uses 128 MiB total, 64 MiB per file, 32 files.

Startup inventories only this bounded private directory. Ordinary JSONL basenames
are accepted; paths, hidden staging files, unknown entries, directories, symlinks,
hardlinks, shared modes, foreign ownership and existing over-budget data fail.
Nothing is pruned or repaired implicitly. Safe files are opened without following
links, checked again by descriptor, and compared to their admitted identity/size
before writes. This is not a transaction against another concurrent host writer:
exclusive lifecycle ownership is required.

Publication creates one exclusive staging file, fixes its mode, writes and syncs
its data, then atomically links a new file without clobbering or renames a replacement.
The parent directory is synced before acknowledgement. Append charges a missing
newline before its bounded write and fsync. No retry follows partial I/O or an
uncertain fsync. Such a failure poisons the store and keeps the lifecycle dirty
marker/flock after the worker is reaped. Explicit reconciliation is separate.
No claim is made for power-loss recovery on a filesystem that does not honor sync.

## Protocol and pinned writer

The trusted owner creates a Unix listener private to one worker. SPST version 1
carries a 16-byte header: magic, version, operation, two-byte basename length and
eight-byte body length (integers big-endian), then name and bytes. Operations are
create, replace and append. Size/name/version checks precede body allocation;
truncated, trailing or non-half-closed requests never mutate storage. A server
processes one operation at a time and bounds lifetime connections and request time.
Each response is one fixed status after persistence. Paths, request contents and
underlying error messages never appear in protocol diagnostics.

`transcript-client` is a static helper packaged outside PATH. The writer invokes
only `/opt/sepia/libexec/transcript-client`, with an empty environment and a fixed
`/run/session.sock` endpoint. Input/output and deadlines are bounded. The helper
has no credentials and accepts no endpoint from worker arguments or environment.
The readonly runtime protects its bytes; the namespace protects its socket scope.

`SEPIA_SESSION_STORAGE=broker` selects the backend in `bin/session-storage.mjs`.
The existing pinned pi writer still validates and serializes transcript records;
there is no second logical JSONL writer. Loading remains a bounded descriptor read
through the readonly directory. Host storage accepts opaque bytes and enforces
resource/authority bounds; it does not claim to validate all message schemas.
The writer's existing poison behavior also applies to a refused or ambiguous helper
acknowledgement. Absence of the selector preserves the historical writer; changing
it inside a confined worker cannot make the persistent mount writable.

`WorkerSpec.Storage` must own the same data directory as the transcript lease.
After native reap its server closes incoming and active transports, drains admitted
work, then closes storage before the marker or flock can be released. A persistence
error remains an error on repeated cleanup. The caller retains cleanup ownership
just as with failed cgroup removal. Storage must not be shared between lifecycle
owners or independently closed while its worker is active.

## Qualification boundary

The capsule fixture uses the real pinned pi CLI, resume and GUI `ThreadChild` RPC.
Its in-capsule census proves the executed entry and EROFS on a direct persistent
write; transcript writes still succeed through the native service. Tests cover
quota exhaustion/reopen/shrink, inode replacement, unsafe inputs, partial I/O and
sync failure, malformed requests, cancellation/closure and dirty reservation.
Mutations include making the persistent mount writable and omitting the writer
transport; neither is allowed to pass the real CLI test.

The fixture now uses the shared native controller, permanent global content/entry
reservations and a persistent private workspace backed by a bounded active tmpfs;
see `product-provisioning.md`. It still is not the public CLI/GUI startup dispatcher.
The real provider SDK is exercised against local synthetic HTTP. Workspace apply,
profile/auth binding and interactive terminal handling are not inferred from it.
The GLM 5.4 review and retrospective remain deferred by operator decision.
