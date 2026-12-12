# UDM-NAV: restore branch availability without reviving an old attempt

This lot builds on signed UDM `79eb317` and is included in the coordinated integration
with Claude's validated A/B/C lots. EVAL remains outside this wave. R1 is inactive and
no workflow is automatically replayed. Qualification uses one disposable copy under
the shared heavy lock; see the [integration record](integration-udm-wave.md).

A publication can explicitly report branch detachment. The old attempt then closes and
drains its owned agents without latching a journal failure. Only the winning tree hook,
still on its exact selected leaf after draining, can restore admission. A new incarnation
rejects late callbacks even if the restored observation has the same workflow UUID.
Genuine recording and unconfirmed-shutdown failures remain latched across navigation.

Current branch ownership gates tools, reservations, task/message operations, workflow
start/resume, context injection and widgets. Failed publication rolls back terminal
changes. Resume confirmation and fresh-start admission are revalidated after awaits;
a stale operation cannot install tools or stop a newer attempt. Display failures cannot
invalidate durable acknowledgement or authorize a refused prompt.

Pi releases its navigation controller before awaiting the tree hook, so another prompt
can arrive while child shutdown is pending. Text input is handled before persistence,
clears any pending Ultracode keyword and displays a warning. A display exception does
not let that input proceed. The operator must explicitly submit the request again.
Internal custom-message turns skip input: they await the full restoration hook before
aborting, because Pi persists initial messages even on an aborted turn. The exact leaf
check is retained; no broader ancestry acceptance or automatic retry is introduced.

Qualification covers agent/result/stop detachment, transition ownership while draining,
same-UUID restoration, genuine journal/shutdown failures, a changed leaf during drain,
terminal rollback, stale and evicted fresh/resume injection, detached command/admission,
older observation suffixes, widget clearing and presentation errors. Historical original,
v1 and v2 defects have named assertion-red witnesses with calibrated verdict parsing.
The concurrent-prompt defect was also reproduced on the first immutable NAV binary.

Runtime probes invoke the real tree-navigation API while a real background child belongs
to the workflow. They inject an observation between branch installation and the tree
hook, require a live owned child before injection and its confirmed exit afterward,
and check that no old result reaches the selected branch. Ordinary reads recover after
detachment; actual injected journal/shutdown faults preserve Ultracode's admission refusal.
A held drain tests concurrent input: the GUI probe requires `handled`, the warning and
no user-message persistence before releasing the drain, then a successful ordinary read.

CLI uses the existing RPC harness. GUI uses the real ThreadChild pipe transport; only
fixture control commands go below the GUI slash-command filter, while ordinary prompts
use its public command path. These probes are not a new HTTP command, GUI tree-navigation
control or desktop visual acceptance test. Real paid-provider calls are outside this lot.
The standalone probes make the pinned Pi entry points unreachable and verify all six
immutable runtime hashes before and after execution.

Types, 128 Ultracode unit tests, 10 language tests and eight focused immutable CLI/GUI
navigation scenarios pass. Four complete touched E2E files pass 75 tests with one
launcher-inapplicable skip. All 105 affected mutations are killed on the final product;
6,284 non-R1 mutation anchors are unique, with 43 R1 entries excluded. Sol reviewed the
product and bounded corrections; the final review found no material product high or
critical issue. The proof collector additionally passes 22 calibration cases.

The coordinated full standalone gate now passes on the integrated product. Its
[record](integration-udm-wave.md) distinguishes that gate from these earlier targeted
controls and records local-installation acceptance separately. See
`docs/hardening-evidence.md` for historical receipt names and limitations. Only completed
owned worktrees and acknowledged, stopped qualification scratch are retired.
