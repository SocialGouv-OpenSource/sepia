/**
 * Keeps pi from contacting anyone on its own.
 *
 * At startup pi asks pi.dev whether a newer version exists and which models each configured
 * provider offers, and reports a new installation. None of it is needed to work:
 * `task update:models` refreshes the model catalog on request. pi has no setting for the first two, only
 * `PI_OFFLINE`, which it reads when each request is about to be made, so it is set here, as
 * the package loads. Subagents inherit it. A pi that another program starts in RPC mode
 * asks for the model catalogs before it loads any package: only `PI_OFFLINE=1` in that
 * program's environment, or the --offline option, prevents that.
 *
 * `PI_CLAW_ONLINE=1` leaves pi's own behaviour untouched. `scripts/egress.mjs` shows what pi
 * tries to reach, with and without this.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { holdSessionsToTheVerifiedStore } from "./shared/verified-store.ts";

export default function (pi: ExtensionAPI): void {
	holdSessionsToTheVerifiedStore(pi);
	if (process.env.PI_CLAW_ONLINE) return;
	// pi takes any value of PI_OFFLINE for "offline", so one the user set is left as it is.
	process.env.PI_OFFLINE ??= "1";
}
