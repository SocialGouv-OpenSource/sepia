/** Bounded data-only configuration readers. No interpolation, includes or commands are evaluated. */
export type Table = Record<string, unknown>;
export const record = (value: unknown): value is Table => value !== null && typeof value === "object" && !Array.isArray(value);
const table = (): Table => Object.create(null) as Table;
const unsupported = (): never => { throw new Error("unsupported configuration"); };

/** JSONC's line/block comments and trailing commas, preserving every byte inside strings. */
export function jsonConfig(text: string): Table {
	let out = "", quoted = false, escaped = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) { out += c; if (escaped) escaped = false; else if (c === "\\") escaped = true; else if (c === '"') quoted = false; continue; }
		if (c === '"') { quoted = true; out += c; }
		else if (c === "/" && text[i + 1] === "/") { while (i + 1 < text.length && text[i + 1] !== "\n") i++; out += " "; }
		else if (c === "/" && text[i + 1] === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) { if (text[i] === "\n") out += "\n"; i++; } if (i === text.length) unsupported(); i++; out += " "; }
		else out += c;
	}
	// The bounded token walk only removes a comma outside strings before a closing delimiter.
	out = out.replace(/"(?:\\.|[^"\\])*"|,(\s*[}\]])/g, (all, tail: string | undefined) => tail ?? all);
	const value: unknown = JSON.parse(out.startsWith("\ufeff") ? out.slice(1) : out);
	if (!record(value)) unsupported();
	return value as Table;
}

/**
 * The TOML data forms used by Codex and Kimi: quoted/dotted keys, tables, arrays of tables,
 * strings (including multiline), booleans, finite decimal numbers, arrays and inline tables.
 * Datetimes, alternate-base integers and unknown syntax are unsupported, never guessed.
 * Depth, node count and source size are bounded by the caller and this parser.
 */
export function tomlConfig(text: string): Table {
	let at = 0, nodes = 0;
	const root = table();
	let current = root;
	const declared = new WeakSet<Table>();
	const sealed = new WeakSet<Table>();
	const peek = () => text[at];
	const blanks = (lines = true) => {
		for (;;) {
			while (peek() === " " || peek() === "\t" || (lines && (peek() === "\r" || peek() === "\n"))) at++;
			if (peek() !== "#") break;
			while (at < text.length && peek() !== "\n") at++;
			if (!lines) break;
		}
	};
	const string = (): string => {
		const quote = peek();
		if (quote !== '"' && quote !== "'") unsupported();
		const multi = text.slice(at, at + 3) === quote.repeat(3);
		at += multi ? 3 : 1;
		if (multi && text.slice(at, at + 2) === "\r\n") at += 2;
		else if (multi && peek() === "\n") at++;
		let result = "";
		while (at < text.length) {
			if (text.slice(at, at + (multi ? 3 : 1)) === quote.repeat(multi ? 3 : 1)) { at += multi ? 3 : 1; return result; }
			const c = text[at++];
			if ((!multi && (c === "\n" || c === "\r")) || (c.charCodeAt(0) < 32 && !["\n", "\r", "\t"].includes(c))) unsupported();
			if (quote !== '"' || c !== "\\") { result += c; continue; }
			const escape = text[at++];
			const known: Record<string, string> = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", '"': '"', "\\": "\\" };
			if (Object.hasOwn(known, escape)) result += known[escape];
			else if (escape === "u" || escape === "U") {
				const length = escape === "u" ? 4 : 8, digits = text.slice(at, at + length);
				if (digits.length !== length || !/^[0-9a-fA-F]+$/.test(digits)) unsupported();
				const code = Number.parseInt(digits, 16); if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) unsupported();
				result += String.fromCodePoint(code); at += length;
			} else if (multi && /[ \t\r\n]/.test(escape ?? "")) {
				let newline = escape === "\n" || escape === "\r";
				while (at < text.length && /[ \t\r\n]/.test(peek())) { if (peek() === "\n") newline = true; at++; }
				if (!newline) unsupported();
			} else unsupported();
		}
		return unsupported();
	};
	const keys = (): string[] => {
		const result: string[] = [];
		for (;;) {
			blanks(false);
			let key: string;
			if (peek() === '"' || peek() === "'") { if(text.slice(at,at+3)===peek().repeat(3))unsupported();key = string(); }
			else { const begin = at; while (at < text.length && /[A-Za-z0-9_-]/.test(peek())) at++; if (at === begin) unsupported(); key = text.slice(begin, at); }
			if (key === "__proto__" || key === "constructor" || key === "prototype" || result.length >= 32) unsupported();
			result.push(key); blanks(false); if (peek() !== ".") return result; at++;
		}
	};
	const descend = (base: Table, names: string[]): Table => {
		let next = base;
		for (const name of names) {
			if (!Object.hasOwn(next, name)) next[name] = table();
			const value = next[name];
			const child = Array.isArray(value) ? value.at(-1) : value;
			if (!record(child) || sealed.has(child)) unsupported();
			next = child;
		}
		return next;
	};
	const put = (base: Table, names: string[], value: unknown) => {
		const target = descend(base, names.slice(0, -1)), key = names.at(-1)!;
		if (Object.hasOwn(target, key)) unsupported(); target[key] = value;
	};
	const value = (depth = 0): unknown => {
		if (depth > 32 || ++nodes > 20_000) unsupported();
		blanks(false);
		if (peek() === '"' || peek() === "'") return string();
		if (peek() === "[") {
			at++; const result: unknown[] = []; blanks();
			while (peek() !== "]") { result.push(value(depth + 1)); blanks(); if (peek() === "]") break; if (peek() !== ",") unsupported(); at++; blanks(); }
			at++; return result;
		}
		if (peek() === "{") {
			at++; const result = table(); blanks(false);
			while (peek() !== "}") { const names = keys(); if (peek() !== "=") unsupported(); at++; put(result, names, value(depth + 1)); blanks(false); if (peek() === "}") break; if (peek() !== ",") unsupported(); at++; blanks(false); if (peek() === "}") unsupported(); }
			at++; sealed.add(result);return result;
		}
		const begin = at; while (at < text.length && !/[\s,#\]}]/.test(peek())) at++;
		const word = text.slice(begin, at);
		if (word === "true") return true; if (word === "false") return false;
		if (!/^[+-]?(?:0|[1-9](?:_?[0-9])*)(?:\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/.test(word)) unsupported();
		const number = Number(word.replaceAll("_", "")); if (!Number.isFinite(number) || !/[.eE]/.test(word)&&!Number.isSafeInteger(number)) unsupported(); return number;
	};
	while (at < text.length) {
		blanks(); if (at === text.length) break;
		if (peek() === "[") {
			at++; const array = peek() === "["; if (array) at++;
			const names = keys(); if (peek() !== "]") unsupported(); at++;
			if (array) { if (peek() !== "]") unsupported(); at++; const owner = descend(root, names.slice(0, -1)), key = names.at(-1)!; if (!Object.hasOwn(owner, key)) owner[key] = []; if (!Array.isArray(owner[key])) unsupported(); current = table(); (owner[key] as Table[]).push(current); }
			else { current = descend(root, names); if (declared.has(current)) unsupported(); declared.add(current); }
		} else { const names = keys(); if (peek() !== "=") unsupported(); at++; put(current, names, value()); }
		blanks(false); if (at < text.length && peek() !== "\n" && peek() !== "\r") unsupported();
	}
	return root;
}
