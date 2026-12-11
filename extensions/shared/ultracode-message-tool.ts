import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { requestTeamMessages, messageLocallyCurrent } from "./ultracode-team.ts";
import { tr } from "./words.ts";
export function installMessageTool(pi: ExtensionAPI): void {
 pi.registerTool({
  name: "team_messages", label: "Team messages", defaultActive: false,
  description: "Inspect the durable Ultracode message journal. List metadata in live pages of eight with offset, read one body with id, or cancel your own still-pending delivery with id and cancel:true (the lead may cancel any pending delivery). Received means accepted into the recipient runtime, not processed or completed effects. Offered/unknown may have been processed; never blindly resend. /ultracode messages resend requires explicit operator confirmation and a current recipient. Capacity is 128 deliveries per workflow, never silently evicted.",
  parameters: Type.Object({ id: Type.Optional(Type.String()), offset: Type.Optional(Type.Integer({ minimum: 0, maximum: 128 })), cancel: Type.Optional(Type.Boolean()) }),
  executionMode: "sequential",
  async execute(id, params, _signal, _update, ctx) {
   const reply = await requestTeamMessages(ctx.sessionManager, id, params);
   if (!reply || _signal?.aborted || !messageLocallyCurrent(ctx.sessionManager)) throw new Error(tr("ultra.messageRefused"));
   return { content: [{ type: "text", text: JSON.stringify(reply) }], details: reply };
  },
 });
}
