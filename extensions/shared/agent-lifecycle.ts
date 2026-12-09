/** A status removal observes a confirmed direct-child exit without drawing metadata. */
export const AGENT_STOPPED_PREFIX = "sepia-agent-stopped-v1:";
export function stoppedAgent(key: unknown, value: unknown): string | undefined {
 if (typeof key !== "string" || key.length > AGENT_STOPPED_PREFIX.length + 256) return;
 if (value !== undefined || !key.startsWith(AGENT_STOPPED_PREFIX)) return;
 const name = key.slice(AGENT_STOPPED_PREFIX.length);
 return /^[a-zA-Z0-9_-]+$/.test(name) ? name : undefined;
}
