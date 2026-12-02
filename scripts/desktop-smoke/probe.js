// The smoke's probe, planted by smokeproxy after the page's own /desktop.js in the window's main
// frame: it says what the page and the window are (facts, sent to smokeproxy's log) and does what
// the smoke asks (commands, read from smokeproxy). It is test code: nothing of it ships.
;(() => {
	const CHANNEL = "/bounds.js";
	const TYPE = "application/x-sepia-smoke";
	const violations = [];
	addEventListener("securitypolicyviolation", (event) => violations.push({ directive: event.violatedDirective, blocked: String(event.blockedURI).slice(0, 80), sample: String(event.sample ?? "").slice(0, 80) }));
	const drags = [];
	// What WebKit gives the page of a drag, said at once on the runtime's log: a page that leaves
	// for the file sends nothing more.
	const dragged = (what) => { if (drags.length < 40) { drags.push(what); window.runtime?.LogError(`smoke drag ${JSON.stringify(what)}`); } };
	for (const name of ["dragenter", "drop"]) addEventListener(name, (event) => dragged({ name, types: [...(event.dataTransfer?.types ?? [])], files: event.dataTransfer?.files?.length ?? null, ...(name === "drop" ? { uris: String(event.dataTransfer?.getData("text/uri-list") ?? "").slice(0, 80) } : {}) }), true);
	addEventListener("drop", (event) => dragged({ name: "drop-after", prevented: event.defaultPrevented }), false);
	addEventListener("beforeunload", () => dragged({ name: "beforeunload" }));
	const fact = (value) => fetch(CHANNEL, { headers: { Accept: `${TYPE}; f=${encodeURIComponent(JSON.stringify(value))}` } }).catch(() => {});
	const said = () => {
		const bindings = window.go?.main?.Desktop;
		return {
			href: location.href,
			theme: document.documentElement.dataset.theme ?? null,
			language: document.documentElement.dataset.language ?? null,
			languageSystem: document.documentElement.dataset.languageSystem ?? null,
			lang: document.documentElement.lang ?? null,
			navigatorLanguage: navigator.language ?? null,
			navigatorLanguages: Array.isArray(navigator.languages) ? [...navigator.languages] : null,
			bindings: bindings ? Object.keys(bindings).sort() : null,
			runtime: typeof window.runtime,
			inline: window.__smokeInline === 1,
			connection: document.getElementById("connection")?.textContent ?? null,
			heading: document.getElementById("heading")?.textContent ?? null,
			error: document.getElementById("error")?.textContent ?? null,
			focused: document.hasFocus(),
			bg: getComputedStyle(document.documentElement).backgroundColor,
			violations: violations.slice(-8),
			active: document.activeElement?.id ?? null,
			screen: { x: window.screenX, y: window.screenY, w: innerWidth, h: innerHeight },
		};
	};
	const rect = (element) => { const r = element.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };
	const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const base64 = (bytes) => { let text = ""; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(text); };
	const ACTIONS = {
		report: async () => ({ ...said() }),
		drags: async () => ({ drags: drags.slice(-12) }),
		csp: async () => { const answer = await fetch("/"); return { status: answer.status, csp: answer.headers.get("content-security-policy") }; },
		jsurl: async () => {
			try { location.href = "javascript:window.__smokeJsUrl=1;void 0"; } catch (failure) { /* Refused at once. */ }
			await later(800);
			return { ran: window.__smokeJsUrl === 1, violations: violations.slice(-4) };
		},
		link: async () => {
			let anchor = document.getElementById("smoke-link");
			if (!anchor) {
				anchor = document.createElement("a");
				anchor.id = "smoke-link";
				anchor.href = "https://example.com/smoke?lien=1";
				anchor.textContent = "Lien de la fumée — cliquez ici";
				anchor.style.cssText = "position:fixed;left:40%;top:45%;z-index:2147483647;padding:16px 24px;font-size:20px;background:#ffd;color:#00e";
				document.body.append(anchor);
			}
			await later(100);
			return { rect: rect(anchor) };
		},
		rect: async (command) => { const element = document.querySelector(command.sel); return element ? { rect: rect(element) } : { missing: command.sel }; },
		focus: async (command) => { const element = document.querySelector(command.sel); element?.focus(); await later(100); return { active: document.activeElement?.id ?? null, disabled: element?.disabled ?? null }; },
		click: async (command) => { const element = document.querySelector(command.sel); element?.click(); await later(200); return { clicked: element !== null }; },
		away: async () => { location.replace("about:blank"); return {}; },
		reload: async () => { setTimeout(() => location.reload(), 50); return {}; },
		select: async (command) => { const element = document.querySelector(command.sel); if (!element) return { missing: command.sel }; getSelection().selectAllChildren(element); return { selected: getSelection().toString() }; },
		text: async (command) => { const element = document.querySelector(command.sel); return element ? { text: element.textContent.slice(0, 2000), hidden: element.hidden } : { missing: command.sel }; },
		count: async (command) => ({ count: document.querySelectorAll(command.sel).length }),
		value: async (command) => { const element = document.querySelector(command.sel); return element ? { value: element.value ?? null } : { missing: command.sel }; },
		pick: async () => { try { return { picked: await window.go.main.Desktop.PickFolder() }; } catch (failure) { return { failed: String(failure).slice(0, 200) }; } },
		bindings: async (command) => {
			const results = {};
			for (const [name, args] of command.calls) {
				try { results[name] = { ok: await window.go.main.Desktop[name](...args) ?? null }; } catch (failure) { results[name] = { failed: String(failure).slice(0, 200) }; }
			}
			return { results };
		},
		logerror: async (command) => { window.runtime.LogError(command.text); return {}; },
		// The presses of Ctrl+V the page heard since the first call (a key held repeats its press).
		keys: async () => { if (window.__keys === undefined) { window.__keys = 0; addEventListener("keydown", (event) => { if (event.ctrlKey && event.code === "KeyV") window.__keys++; }, true); } return { down: window.__keys }; },
		// What the window says a drop or a paste brought, taken as a script of the page takes it.
		take: async (command) => { const answer = await window.go.main.Desktop.Brought(command.kind); return { brought: answer.images.length + answer.ignored }; },
		// An element a script made draggable, whose drag offers the address the command names and which accepts its own drop: what the window says that drop brought.
		pagedrag: async (command) => {
			const box = document.createElement("div");
			box.id = "smoke-pagedrag";
			box.draggable = true;
			box.textContent = "Note de la fumée";
			box.style.cssText = "position:fixed;left:40%;top:30%;z-index:2147483647;padding:24px 32px;font-size:18px;background:#eef;color:#004;user-select:none";
			box.addEventListener("dragstart", (event) => { event.dataTransfer.setData("text/uri-list", command.uri); event.dataTransfer.effectAllowed = "all"; });
			box.addEventListener("dragover", (event) => { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "copy"; });
			box.addEventListener("drop", async (event) => { event.preventDefault(); event.stopPropagation(); const answer = await window.go.main.Desktop.Brought("drop"); window.__pagedrop = { brought: answer.images.length + answer.ignored }; });
			document.body.append(box);
			await later(100);
			return { rect: rect(box) };
		},
		pagedropped: async () => { const dropped = window.__pagedrop ?? null; document.getElementById("smoke-pagedrag")?.remove(); return { dropped }; },
		// A drop forged as Wails' own native drop reports one, then what the window says a drop brought.
		forgedrop: async (command) => {
			window.WailsInvoke(`DD:10:10:${command.path}`);
			await later(500);
			const answer = await window.go.main.Desktop.Brought("drop");
			return { brought: answer.images.length + answer.ignored };
		},
		// A Ctrl+V forged as events of the page and the editing command, then what the window says a paste brought.
		forgepaste: async () => {
			const field = document.getElementById("message");
			field?.focus();
			for (const type of ["keydown", "keypress", "keyup"]) field?.dispatchEvent(new KeyboardEvent(type, { key: "v", code: "KeyV", ctrlKey: true, bubbles: true }));
			let pasted = null;
			try { pasted = document.execCommand("paste"); } catch (failure) { pasted = String(failure).slice(0, 120); }
			const answer = await window.go.main.Desktop.Brought("paste");
			return { pasted, brought: answer.images.length + answer.ignored };
		},
		fatal: async () => { window.runtime.LogFatal("x"); return {}; },
		big: async (command) => {
			// A page of its own: a code of the window, traded for a token, then a new thread and a
			// prompt that carries an image of command.size bytes of base64.
			const code = await window.go.main.Desktop.Code();
			const traded = await fetch("/api/key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
			const { key } = await traded.json();
			const post = (route, body) => fetch(route, { method: "POST", headers: { "Content-Type": "application/json", "X-Sepia-Key": key }, body: JSON.stringify(body) });
			const made = await post("/api/new", { private: true });
			const thread = (await made.json()).id;
			const bytes = new Uint8Array(Math.floor(command.size * 3 / 4));
			bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
			for (let i = 8; i < bytes.length; i++) bytes[i] = i % 251;
			const data = base64(bytes);
			const sent = await post("/api/command", { thread, command: { type: "prompt", message: "Une image.", images: [{ type: "image", data, mimeType: "image/png" }] } });
			return { traded: traded.status, made: made.status, sent: sent.status, length: data.length, answer: (await sent.text()).slice(0, 200) };
		},
	};
	fact({ ev: "load", ...said() });
	addEventListener("load", () => fact({ ev: "loaded", ...said() }));
	let busy = false;
	setInterval(async () => {
		if (busy) return;
		busy = true;
		try {
			const answer = await fetch(CHANNEL, { headers: { Accept: TYPE } });
			if (answer.status !== 200) return;
			const command = await answer.json();
			if (typeof command.do !== "string") return;
			const action = ACTIONS[command.do];
			let result;
			try { result = action ? await action(command) : { unknown: command.do }; } catch (failure) { result = { failed: String(failure).slice(0, 200) }; }
			fact({ ev: "done", do: command.do, id: command.id ?? null, ...result });
		} catch {
			// The proxy is not ready, or the page is leaving: the next poll asks again.
		} finally {
			busy = false;
		}
	}, 250);
})();
