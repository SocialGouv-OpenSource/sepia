// The same routes.json and wails://wails origin as the Linux desktop. The
// loopback address and credential never enter a document, URL or log.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { request as httpRequest } from "node:http";
import { Readable } from "node:stream";

export const page = "wails://wails/";
const token = () => randomBytes(48).toString("base64url");
const denied = (status = 403) => new Response(null, { status });
const matches = (a, b) => typeof a === "string" && !!b && Buffer.byteLength(a) === b.length &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function bounded(body, limit) {
    if (!body) return Buffer.alloc(0);
    const chunks = [];
    let n = 0;
    for await (const chunk of body) {
        n += chunk.byteLength;
        if (n > limit) throw new Error("body limit");
        chunks.push(chunk);
    }
    return Buffer.concat(chunks, n);
}

// No redirect, credentials, proxy settings or renderer-controlled target.
// A response outside the GUI handler (including parser errors) is rejected.
function forward(port, path, key, body, signal) {
    return new Promise((resolve, reject) => {
        const headers = { origin: "http://127.0.0.1:" + port };
        if (key) Object.assign(headers, { "content-type": "application/json", "x-sepia-key": key });
        const upstream = httpRequest({ hostname: "127.0.0.1", port, path, method: key ? "POST" : "GET",
            headers, signal, agent: false }, res => {
            if (!res.headers["content-security-policy"] || res.statusCode >= 300 && res.statusCode < 400) {
                res.destroy();
                reject(new Error("not a GUI response"));
                return;
            }
            const keep = {};
            for (const name of ["content-type", "content-security-policy", "x-content-type-options", "referrer-policy",
                "cache-control", "cross-origin-resource-policy", "x-frame-options"]) {
                if (res.headers[name]) keep[name] = res.headers[name];
            }
            resolve({ stream: res, options: { status: res.statusCode, headers: keep } });
        });
        upstream.once("error", reject);
        upstream.setTimeout(120000, () => upstream.destroy(new Error("deadline")));
        upstream.end(body);
    });
}

const themes = ["system", "dark", "light"];
const languages = ["system", "en", "fr"];
export function preferences(values) {
    return {
        theme: themes.includes(values?.theme) ? values.theme : "system",
        language: languages.includes(values?.language) ? values.language : "system"
    };
}

export function desktopProxy(routes, ready, settings, locale, onFolders) {
    const { port, key } = ready;
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[\w-]{43}$/.test(key)) throw new Error("engine handshake");
    const pages = new Set(routes.page);
    const api = new Set(routes.api);
    const streams = new Map();
    let code, current, closed = false;
    function retire() {
        code = current = undefined;
        for (const stream of streams.values()) stream.abort();
        streams.clear();
    }
    async function handle(request) {
        if (closed || !request.url.startsWith(page)) return denied();
        const from = request.headers.get("origin");
        if (from != null && from !== page.slice(0, -1)) return denied();
        const path = request.url.slice(page.length - 1);
        const trade = path === "/api/key";
        const post = trade || api.has(path);
        if (!post && path !== "/" && !pages.has(path)) return denied(404);
        if (request.method !== (post ? "POST" : "GET")) return denied(405);
        const session = current;
        let body;
        if (post) {
            if (request.headers.get("content-type") !== "application/json") return denied(415);
            if (!trade && !matches(request.headers.get("x-sepia-key"), session)) return denied();
            try { body = await bounded(request.body, trade ? 4096 : routes.mostBody); }
            catch { return denied(413); }
            if (closed || current !== session) return denied();
            if (trade) {
                let data;
                try { data = JSON.parse(body); } catch { return denied(); }
                if (!data || Object.keys(data).join() !== "code" || !matches(data.code, code)) return denied();
                retire();
                current = token();
                return Response.json({ key: current }, { headers: { "cache-control": "no-store" } });
            }
        }
        const stream = path === "/api/events" || path === "/api/attention";
        const cancel = new AbortController();
        if (stream) {
            streams.get(path)?.abort();
            streams.set(path, cancel);
        }
        try {
            const response = await forward(port, path, post ? key : undefined, body, AbortSignal.any([request.signal, cancel.signal]));
            if (closed || post && current !== session) { response.stream.destroy(); return denied(); }
            if (path === "/") {
                const html = (await bounded(response.stream, 1 << 20)).toString();
                if (response.options.status !== 200 || !html.includes("<html data-theme-anchor")) return denied(502);
                const { theme, language } = preferences(settings);
                const system = locale === "fr" ? "fr" : "en";
                return new Response(html.replace("<html data-theme-anchor",
                    `<html data-theme="${theme}" data-language="${language}" data-language-system="${system}"`), response.options);
            }
            if (path === "/api/folders" && post && response.options.status === 200) onFolders?.();
            return new Response(Readable.toWeb(response.stream), response.options);
        } catch { return denied(502); }
    }
    return {
        code() { if (closed) return ""; code = token(); return code; },
        handle,
        close() { closed = true; retire(); }
    };
}
