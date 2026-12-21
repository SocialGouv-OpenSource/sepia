import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { engineEnvironment } from "./host.mjs";
import { desktopProxy, page, preferences } from "./proxy.mjs";

test("the child gets a minimal environment, keeping an isolation requirement", () => {
    const env = engineEnvironment({
        ...{ SystemRoot: "C:\\Windows", SEPIA_SANDBOX: "required" },
        PATH: "bad", NODE_OPTIONS: "bad", BASH_ENV: "bad", PI_CODING_AGENT_DIR: "bad", JITI_FS_CACHE: "bad", Unrelated: "bad"
    }, "/fixture");
    assert.ok(!Object.values(env).includes("bad"));
    assert.equal(env.SEPIA_SANDBOX, "required");
    assert.equal(env.PI_OFFLINE, "1");
    assert.equal(env.JITI_FS_CACHE, "0");
    assert.deepEqual(preferences({ theme: "bad", language: 42 }), { theme: "system", language: "system" });
});

test("only fixed assets and authorized API routes, rotate credentials on reload, preserve headers", async t => {
    const key = randomBytes(32).toString("base64url");
    const calls = [];
    let port;
    const http = createServer((req, res) => {
        calls.push(req.url);
        if (req.url === "/redirect") return res.writeHead(302, { location: "/" }).end();
        if (req.url === "/bad") return res.end();
        if (req.headers.origin !== "http://127.0.0.1:" + port || req.headers.cookie || req.headers.authorization) return res.writeHead(400).end();
        res.setHeader("Content-Security-Policy", "default-src 'none'");
        if (req.url === "/") return res.end("<html data-theme-anchor>");
        if (req.headers["x-sepia-key"] !== key) return res.writeHead(403).end();
        res.end("pass");
    });
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    port = http.address().port;
    t.after(() => http.close());
    const proxy = desktopProxy({ page: ["/bad", "/redirect"], api: ["/api/folders"], mostBody: 8 },
        { port, key }, { theme: "dark", language: "en" }, "fr");
    const get = path => proxy.handle(new Request(page + path));
    const post = (path, body, session, origin = "wails://wails") => proxy.handle(new Request(page + path, {
        method: "POST", headers: { origin, "content-type": "application/json", "x-sepia-key": session || "",
            cookie: "bad", authorization: "bad" }, body: JSON.stringify(body)
    }));
    const doc = await get("");
    assert.ok(doc.headers.has("content-security-policy"));
    assert.equal(await doc.text(), '<html data-theme="dark" data-language="en" data-language-system="fr">');
    for (const route of ["api/threads", "api/folders?x", "api/folders/", "api/%66olders", "file:"]) {
        assert.equal((await post(route, {})).status, 404);
    }
    assert.equal((await get("api/folders")).status, 405);
    assert.equal((await get("bad")).status, 502);
    assert.equal((await get("redirect")).status, 502);
    const code = proxy.code();
    const trade = () => post("api/key", { code });
    const first = (await (await trade()).json()).key;
    assert.ok(first && first !== key);
    assert.equal((await trade()).status, 403);
    assert.equal((await post("api/folders", {}, first, "null")).status, 403);
    assert.equal((await post("api/folders", {}, key)).status, 403);
    assert.equal((await post("api/folders", { n: 12345 }, first)).status, 413);
    assert.equal(await (await post("api/folders", {}, first)).text(), "pass");
    const second = (await (await post("api/key", { code: proxy.code() })).json()).key;
    assert.equal((await post("api/folders", {}, first)).status, 403);
    assert.equal(await (await post("api/folders", {}, second)).text(), "pass");
    proxy.close();
    assert.equal((await post("api/folders", {}, second)).status, 403);
    assert.equal(proxy.code(), "");
    assert.deepEqual(calls, ["/", "/bad", "/redirect", "/api/folders", "/api/folders"]);
});
