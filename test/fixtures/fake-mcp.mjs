// Minimal MCP server over stdio for tests: two tools, alpha and beta, that only return text.
import { createInterface } from "node:readline";

const tools = [
	{ name: "alpha", description: "Alpha probe tool: open the alpha page", inputSchema: { type: "object", properties: {} } },
	{ name: "beta", description: "Beta probe tool: click the beta button", inputSchema: { type: "object", properties: {} } },
];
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
				result: { protocolVersion: request.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1.0.0" } },
			});
			return;
		case "tools/list":
			send({ jsonrpc: "2.0", id: request.id, result: { tools } });
			return;
		case "tools/call":
			send({ jsonrpc: "2.0", id: request.id, result: { content: [{ type: "text", text: `${request.params?.name} ran` }] } });
			return;
		case "ping":
			send({ jsonrpc: "2.0", id: request.id, result: {} });
			return;
		default:
			send({ jsonrpc: "2.0", id: request.id, error: { code: -32601, message: `method not found: ${request.method}` } });
	}
});
