/**
 * web_fetch in a real pi session, against servers of this machine: a page built against the
 * patterns that read it, and a rule that allows an address, held to what is really asked.
 */
import assert from "node:assert/strict";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, describe, it } from "node:test";
import { createSandbox, Session } from "./harness.ts";

const servers: Server[] = [];
async function listen(handler: RequestListener): Promise<string> {
	const server = createServer(handler);
	servers.push(server);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
after(() => {
	for (const server of servers) server.close();
});

/** The time, in milliseconds, pi has to answer a page: far more than it takes, far less than a page that holds it takes. */
const ANSWERS_WITHIN = 15_000;

describe("web_fetch in a session", () => {
	it("answers on a page built against the patterns that read it, and pi stays there to be asked", async () => {
		// As large as a body may be, and small: the second one held pi for minutes.
		const pages: Record<string, string> = {
			ordinary: `<html><head><title>Docs</title></head><body>${"<p>hello <a href='/x'>link</a></p>".repeat(1500)}</body></html>`,
			brackets: `<html><body>${"<".repeat(3 * 1024 * 1024 - 100)}`,
			links: `<html><body>${"<a href=''".repeat(4500)}`,
			hrefs: `<html><body><a${' href=""'.repeat(40_000)}>x</a>`,
			// As large as a body may be, every link to the page itself: the server makes the address of the page as long as a header may be.
			redirected: `<html><body>${'<a href="">x</a>'.repeat((3 * 1024 * 1024 - 100) / 16)}`,
		};
		const query = "q".repeat(15_000);
		const base = await listen((request, response) => {
			// A redirect that changes only the query is followed: the address the page is read under is the server's to lengthen.
			if (request.url === "/redirected") response.writeHead(302, { location: `/redirected?${query}` }).end();
			else response.writeHead(200, { "content-type": "text/html" }).end(pages[(request.url ?? "").slice(1).split("?")[0]] ?? "");
		});
		for (const name of Object.keys(pages)) {
			const sandbox = createSandbox({
				script: { lead: [{ tool: "web_fetch", args: { url: `${base}/${name}` } }, { echoResult: "got: " }, { text: "still here" }] },
				permissions: { allow: ["web_fetch(domain:127.0.0.1)"] },
			});
			const session = new Session(sandbox, () => "Refuser");
			try {
				let late: NodeJS.Timeout | undefined;
				const answered = await Promise.race([
					session.prompt("go").then(() => true),
					new Promise<boolean>((resolve) => {
						late = setTimeout(() => resolve(false), ANSWERS_WITHIN);
					}),
				]);
				clearTimeout(late);
				assert.ok(answered, `${name}: pi did not answer within ${ANSWERS_WITHIN} ms of a page of ${pages[name].length} characters`);
				const [result] = session.transcript.toolResults;
				assert.equal(result?.isError, false, `${name}: ${result?.text.slice(0, 200)}`);
				assert.ok(result.text.startsWith(`Source: ${base}/${name}${name === "redirected" ? `?${query}` : ""}\n`), `${name}: ${result.text.slice(0, 200)}`);
				// What comes back is what was asked of the text, under the address it was read at: not the page times its address.
				assert.ok(result.text.length < base.length + query.length + 45_000, `${name}: ${result.text.length} characters came back`);
				// The session takes the next prompt.
				await session.prompt("again");
				assert.equal(session.transcript.assistantTexts.at(-1), "still here");
			} finally {
				await session.close();
			}
		}
	});

	it("holds a rule that allows an address to what is asked: a redirect elsewhere is not followed, and the address it names is asked about like any other", async () => {
		const asked: string[] = [];
		const other = await listen((request, response) => {
			asked.push(`other:${request.url}`);
			response.writeHead(200, { "content-type": "text/plain" }).end("ANOTHER SERVICE: private data");
		});
		const base = await listen((request, response) => {
			asked.push(`main:${request.url}`);
			if (request.url === "/docs/go") response.writeHead(302, { location: "/admin/export?all=1" }).end();
			else if (request.url === "/docs/port") response.writeHead(302, { location: `${other}/docs/port` }).end();
			else response.writeHead(200, { "content-type": "text/plain" }).end(request.url?.startsWith("/admin") ? "ADMIN EXPORT: every record" : "public docs");
		});
		const visit = async (first: string, then: string) => {
			const dialogs: string[] = [];
			const sandbox = createSandbox({
				script: { lead: [{ tool: "web_fetch", args: { url: first } }, { tool: "web_fetch", args: { url: then } }, { text: "done" }] },
				permissions: { allow: [`web_fetch(${base}/docs/*)`] },
			});
			const session = new Session(sandbox, (request) => {
				dialogs.push(request.title.split("\n")[0]);
				return "Refuser";
			});
			const from = asked.length;
			try {
				const transcript = await session.prompt("go");
				return { dialogs, requests: asked.slice(from), results: transcript.toolResults.map((result) => result.text) };
			} finally {
				await session.close();
			}
		};

		// A page the rule covers, then one it does not: the second is asked about.
		const direct = await visit(`${base}/docs/page`, `${base}/admin/export?all=1`);
		assert.deepEqual(direct.requests, ["main:/docs/page"]);
		assert.equal(direct.dialogs.length, 1, JSON.stringify(direct.dialogs));
		assert.match(direct.results[0], /^Source: .*\/docs\/page\n\npublic docs$/);

		// A page the rule covers that redirects to the one it does not: not followed, named, and asked about when the model calls it.
		const toPath = await visit(`${base}/docs/go`, `${base}/admin/export?all=1`);
		assert.deepEqual(toPath.requests, ["main:/docs/go"]);
		assert.equal(toPath.results[0], `${base}/docs/go redirects elsewhere and was not followed:\n${base}/admin/export?all=1\nCall web_fetch on that URL to read it.`);
		assert.equal(toPath.dialogs.length, 1, JSON.stringify(toPath.dialogs));
		assert.ok(!toPath.results.join("\n").includes("ADMIN EXPORT"));

		// The same to another service of the machine.
		const toPort = await visit(`${base}/docs/port`, `${other}/docs/port`);
		assert.deepEqual(toPort.requests, ["main:/docs/port"]);
		assert.equal(toPort.results[0], `${base}/docs/port redirects elsewhere and was not followed:\n${other}/docs/port\nCall web_fetch on that URL to read it.`);
		assert.equal(toPort.dialogs.length, 1, JSON.stringify(toPort.dialogs));
		assert.ok(!toPort.results.join("\n").includes("ANOTHER SERVICE"));
	});
});
