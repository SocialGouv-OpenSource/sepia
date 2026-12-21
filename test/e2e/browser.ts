/**
 * A headless Chromium driven over the DevTools protocol, for what only a browser shows: how a
 * page lays its text out, and what the browser writes to its profile. The program is the
 * host's (`SEPIA_BROWSER`, or the first Chromium on the PATH); its profile, its home and its
 * temporary folder are the test's own, it is given no keyring (`--password-store=basic`) and no
 * address but the ones it is sent to.
 */
import { spawn } from "node:child_process";
import { accessSync, constants, mkdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { withTimeout } from "../fixtures/with-timeout.ts";

const NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
const FLAGS = [
	"--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
	"--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-extensions",
	"--disable-domain-reliability", "--no-pings", "--password-store=basic", "--use-mock-keychain", "--window-size=1100,900",
];

/** The Chromium a test drives: the one `SEPIA_BROWSER` names, or the first of NAMES in a folder of the PATH. */
export function browserProgram(): string {
	if (process.env.SEPIA_BROWSER) return process.env.SEPIA_BROWSER;
	for (const folder of (process.env.PATH ?? "").split(path.delimiter)) {
		if (!path.isAbsolute(folder)) continue;
		for (const name of NAMES) {
			const file = path.join(folder, name);
			try { accessSync(file, constants.X_OK); return file; } catch { /* Not in this folder. */ }
		}
	}
	throw new Error(`A Chromium is needed to see how the page draws its text, and none of ${NAMES.join(", ")} is on the PATH: name one with SEPIA_BROWSER.`);
}

export interface Browser {
	/** The folder the browser keeps its profile in. */
	profile: string;
	/** The value of an expression of the page, awaited. */
	evaluate<T = unknown>(expression: string): Promise<T>;
	/** Until an expression of the page is true. */
	until(expression: string, ms?: number): Promise<void>;
	/** Move focus with Chromium's own keyboard traversal. */
	pressTab(): Promise<void>;
	navigate(url: string): Promise<void>;
	/** A script run in each document the page opens from now on, before any script of the document's own. */
	beforeEachDocument(source: string): Promise<void>;
	reload(): Promise<void>;
	/** Holds a resource request until explicitly released, to observe the page before that module arrives. */
	holdResource(url: string): Promise<{ requested(): boolean; release(): Promise<void> }>;
	/** The scheme the system asks pages for (`prefers-color-scheme`), as the browser tells the page from now on. */
	systemScheme(scheme: "light" | "dark"): Promise<void>;
	/** The size of the page's viewport, in CSS pixels, as a window of that size gives it. */
	viewport(width: number, height: number): Promise<void>;
	/** The mouse moved to a point of the page's viewport, as a user moves it. */
	hover(x: number, y: number): Promise<void>;
	/** Every cookie the browser keeps, as it keeps it. */
	cookies(): Promise<{ name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean; session: boolean; sameSite?: string }[]>;
	/** A primary-button drag with a real pointer capture and an intermediate move. */
	drag(x: number, y: number, endX: number, endY: number): Promise<void>;
	screenshot(file: string): Promise<void>;
	/** Closes the browser as a user does, so that it writes its profile, and waits for it to end. */
	close(): Promise<void>;
}

interface Channel { send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>; on(method: string, heard: () => void): () => void; close(): void }

async function channel(url: string): Promise<Channel> {
	const socket = new WebSocket(url);
	await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error(`No DevTools socket at ${url}`)); });
	let sequence = 0;
	const waiting = new Map<number, (message: Record<string, unknown>) => void>();
	const listeners = new Map<string, Set<() => void>>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data)) as Record<string, unknown>;
		const answer = typeof message.id === "number" ? waiting.get(message.id) : undefined;
		if (answer) { waiting.delete(message.id as number); answer(message); }
		else if (typeof message.method === "string") for (const heard of listeners.get(message.method) ?? []) heard();
	};
	socket.onclose = () => { for (const answer of waiting.values()) answer({ error: "the DevTools socket closed" }); waiting.clear(); };
	return {
		send(method, params = {}) {
			const id = ++sequence;
			return new Promise((resolve, reject) => {
				waiting.set(id, (message) => (message.error ? reject(new Error(`${method}: ${JSON.stringify(message.error)}`)) : resolve((message.result ?? {}) as Record<string, unknown>)));
				socket.send(JSON.stringify({ id, method, params }));
			});
		},
		on(method, heard) {
			const group = listeners.get(method) ?? new Set<() => void>(); group.add(heard); listeners.set(method, group);
			return () => { group.delete(heard); if (!group.size) listeners.delete(method); };
		},
		close() { socket.close(); },
	};
}

/**
 * A browser under `root`, a folder of the test's own, on a blank page, speaking `language`: its
 * interface and the languages it says the user prefers (`navigator.languages`), which the page
 * speaks when the user chose none. French unless told: the sessions' assertions are written in it.
 */
export async function startBrowser(root: string, language: "fr" | "en" = "fr"): Promise<Browser> {
	const profile = path.join(root, "profile");
	const home = path.join(root, "home");
	mkdirSync(profile, { recursive: true }); mkdirSync(home, { recursive: true });
	const program = spawn(browserProgram(), [...FLAGS, `--lang=${language}`, `--accept-lang=${language}`, `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], {
		stdio: ["ignore", "ignore", "pipe"], env: { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR ?? root, LANG: "C.UTF-8" },
	});
	let said = "";
	program.stderr.on("data", (chunk: Buffer) => { said = (said + chunk.toString()).slice(-4000); });
	const ended = new Promise<void>((resolve) => program.once("exit", () => resolve()));
	// The browser writes the port it chose, then the path of its own socket, once it listens.
	let port = 0;
	for (const deadline = Date.now() + 30_000; port === 0; await sleep(100)) {
		if (program.exitCode !== null || Date.now() > deadline) throw new Error(`The browser did not start: ${said}`);
		try { port = Number(readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]) || 0; } catch { /* Not written yet. */ }
	}
	const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json() as { webSocketDebuggerUrl: string };
	const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
	const page = await channel(targets.find((target) => target.type === "page")!.webSocketDebuggerUrl);
	const whole = await channel(version.webSocketDebuggerUrl);
	await page.send("Page.enable"); await page.send("Runtime.enable");
	const evaluate = async <T>(expression: string): Promise<T> => {
		const result = await page.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (result.exceptionDetails) throw new Error(`${expression}: ${JSON.stringify(result.exceptionDetails).slice(0, 600)}`);
		return (result.result as { value: T }).value;
	};
	const until = async (expression: string, ms = 60_000): Promise<void> => {
		for (const deadline = Date.now() + ms; ; await sleep(100)) {
			try { if (await evaluate<boolean>(expression)) return; } catch { /* The page is between two documents. */ }
			if (Date.now() > deadline) throw new Error(`Never true: ${expression}; the page reads ${JSON.stringify(await evaluate("document.body?.innerText.slice(0, 600)").catch(() => ""))}`);
		}
	};
	let closed = false;
	return {
		profile, evaluate, until,
		async pressTab() {
			const tab = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
			await page.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...tab });
			await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...tab });
		},
		async navigate(url) { await page.send("Page.navigate", { url }); await until(`location.href.startsWith(${JSON.stringify(new URL(url).origin)}) && document.readyState === "complete"`); },
		async beforeEachDocument(source) { await page.send("Page.addScriptToEvaluateOnNewDocument", { source }); },
		async reload() { await page.send("Page.reload", { ignoreCache: true }); },
		async holdResource(url) {
			let requested = false;
			const off = page.on("Fetch.requestPaused", () => { requested = true; });
			try { await page.send("Fetch.enable", { patterns: [{ urlPattern: url, requestStage: "Request" }] }); }
			catch (error) { off(); throw error; }
			return { requested: () => requested, release: async () => { try { await page.send("Fetch.disable"); } finally { off(); } } };
		},
		async systemScheme(scheme) { await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] }); },
		async viewport(width, height) { await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }); },
		async hover(x, y) { await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); },
		async cookies() { return (await whole.send("Storage.getCookies")).cookies as Awaited<ReturnType<Browser["cookies"]>>; },
		async drag(x, y, endX, endY) {
			await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
			try {
				for (const t of [0.5, 1]) await page.send("Input.dispatchMouseEvent", {
					type: "mouseMoved", x: x + t * (endX - x), y: y + t * (endY - y), button: "left", buttons: 1,
				});
			} finally {
				await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: endX, y: endY, button: "left", clickCount: 1 });
			}
		},
		async screenshot(file) { const shot = await page.send("Page.captureScreenshot", { format: "png" }); (await import("node:fs")).writeFileSync(file, Buffer.from(String(shot.data), "base64")); },
		async close() {
			if (closed) return;
			closed = true;
			page.close();
			// The browser may close its socket before it answers: the end of its process is the answer.
			await withTimeout(whole.send("Browser.close").catch(() => undefined), 10_000, undefined);
			whole.close();
			const late = setTimeout(() => program.kill("SIGKILL"), 15_000);
			await ended; clearTimeout(late);
		},
	};
}
