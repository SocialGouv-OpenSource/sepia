import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { requestTeamContexts } from "./ultracode-team.ts";
import { tr } from "./words.ts";
export function installContextTool(pi: ExtensionAPI): void {
 pi.registerTool({
  name: "team_context", label: "Team context", defaultActive: false,
  description: "Read durable Ultracode delegate observations. With offset, list an append-only index in pages of four; pages are live observations, not a frozen snapshot. With agentId, read its bounded original brief and last settled-turn checkpoint. Truncated or interrupted observations do not prove effects; inspect files and reconcile them. This tool starts nothing. Operator /ultracode recover explicitly starts a new delegate with current grants and cumulative budgets.",
  parameters: Type.Object({ agentId: Type.Optional(Type.String()), offset: Type.Optional(Type.Integer({ minimum: 0, maximum: 64 })) }),
  outputSchema: Type.Object({ runId: Type.String(), total: Type.Integer(), next: Type.Optional(Type.Integer()), members: Type.Array(Type.Object({
   id: Type.String(), name: Type.String(), status: Type.String(), resumedFrom: Type.Optional(Type.String()),
   recipe: Type.Optional(Type.Object({ agent: Type.String(), cwd: Type.String(), task: Type.String(), truncated: Type.Boolean() })),
   checkpoint: Type.Optional(Type.Object({ turn: Type.Integer(), text: Type.String(), truncated: Type.Boolean(), outcome: Type.String() })),
  })) }),
  executionMode: "sequential",
  async execute(id, params, _signal, _update, ctx) {
   const reply = await requestTeamContexts(ctx.sessionManager, id, params);
   if (!reply) throw new Error(tr("ultra.contextRefused"));
   return { content: [{ type: "text", text: JSON.stringify(reply) }], details: reply,
    structuredContent: { ...reply, members: reply.members.map(m => ({ id: m.id, name: m.name, status: m.status,
     ...(m.resumedFrom ? { resumedFrom: m.resumedFrom } : {}), ...(m.recipe ? { recipe: { ...m.recipe } } : {}), ...(m.checkpoint ? { checkpoint: { ...m.checkpoint } } : {}) })) } };
  },
 });
}
