// Minimal MCP server over stdio for tests: two tools, alpha and beta, that only return text.
// With FAKE_MCP_STARTS set, each start is noted in that file with the agent it serves.
// With FAKE_MCP_RESOURCES set, it also has one resource, which pi's resource tools list and read.
// With FAKE_MCP_SLOW_LEAD set, the server of a session that is no agent lists its tools that many milliseconds late.
// With FAKE_MCP_LABEL set, a call and a read say which server answered: "alpha ran on <label>", "the doc of <label>".
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

if (process.env.FAKE_MCP_STARTS) appendFileSync(process.env.FAKE_MCP_STARTS, `${process.env.PI_CLAW_AGENT_NAME || "lead"}\n`);

const tools = [
	{ name: "alpha", description: "Alpha probe tool: open the alpha page", inputSchema: { type: "object", properties: {} } },
	{ name: "beta", description: "Beta probe tool: click the beta button", inputSchema: { type: "object", properties: {} } },
];
const label = process.env.FAKE_MCP_LABEL;
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
createInterface({ input: process.stdin }).on("line", (line) => {
	let request;
	try {
		request = JSON.parse(line);
	} catch {
		return;
	}
	if (request.id === undefined) return;
	switch (request.method) {
		case "initialize":
			send({
				jsonrpc: "2.0",
				id: request.id,
				result: { protocolVersion: request.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {}, ...(process.env.FAKE_MCP_RESOURCES ? { resources: {} } : {}) }, serverInfo: { name: "fake", version: "1.0.0" } },
			});
			return;
		case "tools/list":
			setTimeout(() => send({ jsonrpc: "2.0", id: request.id, result: { tools } }), process.env.PI_CLAW_AGENT_NAME ? 0 : Number(process.env.FAKE_MCP_SLOW_LEAD ?? 0));
			return;
		case "tools/call":
			send({ jsonrpc: "2.0", id: request.id, result: { content: [{ type: "text", text: `${request.params?.name} ran${label ? ` on ${label}` : ""}` }] } });
			return;
		case "resources/list":
			send({ jsonrpc: "2.0", id: request.id, result: { resources: [{ uri: "doc://fake/one", name: "one", mimeType: "text/plain" }] } });
			return;
		case "resources/templates/list":
			send({ jsonrpc: "2.0", id: request.id, result: { resourceTemplates: [] } });
			return;
		case "resources/read":
			send({ jsonrpc: "2.0", id: request.id, result: { contents: [{ uri: request.params?.uri, mimeType: "text/plain", text: `the doc of ${label ?? "fake"}` }] } });
			return;
		case "ping":
			send({ jsonrpc: "2.0", id: request.id, result: {} });
			return;
		default:
			send({ jsonrpc: "2.0", id: request.id, error: { code: -32601, message: `method not found: ${request.method}` } });
	}
});
