/** Only public SDK response fields cross the credential process boundary. */
const shapes = {
 start: ["partial"], text_start: ["contentIndex", "partial"], text_delta: ["contentIndex", "delta", "partial"], text_end: ["contentIndex", "content", "partial"],
 thinking_start: ["contentIndex", "partial"], thinking_delta: ["contentIndex", "delta", "partial"], thinking_end: ["contentIndex", "content", "partial"],
 toolcall_start: ["contentIndex", "partial"], toolcall_delta: ["contentIndex", "delta", "partial"], toolcall_end: ["contentIndex", "toolCall", "partial"], done: ["reason", "message"],
};
const fields = (value, names) => Object.fromEntries(names.filter(name => Object.hasOwn(value, name)).map(name => [name, value[name]]));
function content(value) {
 const keys = { text: ["type", "text", "textSignature"], thinking: ["type", "thinking", "thinkingSignature", "redacted"], toolCall: ["type", "id", "name", "arguments", "thoughtSignature", "namespace", "argumentsError"] };
 if (!value || !Object.hasOwn(keys, value.type)) throw new Error("SEPIA_PROVIDER_REFUSED");
 return fields(value, keys[value.type]);
}
function message(value) {
 if (!value || value.role !== "assistant" || !Array.isArray(value.content) || !value.usage?.cost) throw new Error("SEPIA_PROVIDER_REFUSED");
 const clean = fields(value, ["role", "api", "provider", "model", "responseId", "providerThinkingLevel", "thinkingLevel", "stopReason", "timestamp", "durationMs", "endTurn", "rawStopReason"]);
 clean.content = value.content.map(content);
 clean.usage = fields(value.usage, ["input", "output", "cacheRead", "cacheWrite", "cacheWrite1h", "reasoning", "totalTokens"]);
 clean.usage.cost = fields(value.usage.cost, ["input", "output", "cacheRead", "cacheWrite", "total", "totalFromProvider"]);
 return clean;
}
export function providerEvent(event) {
 if (!event || !Object.hasOwn(shapes, event.type) || (event.type === "done" && !["stop", "length", "toolUse"].includes(event.reason))) throw new Error("SEPIA_PROVIDER_REFUSED");
 /** @type {Record<string, any>} */
 const clean = { type: event.type };
 for (const key of shapes[event.type]) clean[key] = key === "partial" || key === "message" ? message(event[key]) : key === "toolCall" ? content(event[key]) : event[key];
 return clean;
}
