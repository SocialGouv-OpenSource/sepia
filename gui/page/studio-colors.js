// Derive a complete, legible palette from user colours. Values reaching the
// builder are integer RGB triples converted back to six-digit colours.
const rgb = hex => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
const hex = values => "#" + values.map(n => Math.round(n).toString(16).padStart(2, "0")).join("");
const mix = (a, b, weight) => a.map((n, i) => Math.round(n + (b[i] - n) * weight));
const blackInk = [0, 0, 0], whiteInk = [255, 255, 255];
function luminance(color) {
	const [r, g, b] = color.map(n => n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
	const x = luminance(a) + 0.05, y = luminance(b) + 0.05;
	return Math.max(x, y) / Math.min(x, y);
}
function palette(paper, accent, dark) {
	const base = rgb(paper ?? (dark ? "#1c1a15" : "#fbf6e4"));
	const light = luminance(base) > 0.18;
	const ink = light ? blackInk : whiteInk, opposite = light ? whiteInk : blackInk;
	const seed = rgb(accent ?? (light ? "#7b5a13" : "#e5c271"));
	let bg = base;
	// Mid-tones need room for the raised, tinted and hovered surfaces too.
	for (let i = 1; i <= 50 && contrast(ink, bg) < 8; i++) bg = mix(base, opposite, i / 50);
	const surfaces = {
		bg, "bg-side": mix(bg, ink, 0.035), "bg-card": mix(bg, opposite, 0.33),
		"bg-raise": mix(bg, ink, 0.065), "accent-quiet": mix(bg, seed, 0.13),
	};
	const grounds = Object.values(surfaces);
	const fit = (color, ratio) => {
		for (let i = 0; i <= 100; i++) {
			const adjusted = mix(color, ink, i / 100);
			if (grounds.every(ground => contrast(ground, adjusted) >= ratio)) return adjusted;
		}
		return ink;
	};
	const primary = fit(seed, 4.6);
	const colors = { ...surfaces, fg: fit(mix(bg, ink, 0.86), 5), "fg-dim": fit(mix(bg, ink, 0.55), 4.6),
		line: mix(bg, ink, 0.22), "line-soft": mix(bg, ink, 0.14), edge: fit(bg, 3.1),
		danger: fit(rgb(light ? "#9e432f" : "#eba292"), 4.6), accent: primary,
		"on-accent": contrast(primary, whiteInk) >= 4.5 ? whiteInk : blackInk,
	};
	return Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, hex(v)]));
}

export function inheritedColors(layout = {}, local = {}) {
	const paper = local.paper ?? layout.paper, accent = local.accent ?? layout.accent;
	const darkPaper = local.darkPaper ?? local.paper ?? layout.darkPaper ?? paper;
	const darkAccent = local.darkAccent ?? local.accent ?? layout.darkAccent ?? accent;
	return { paper, accent, darkPaper, darkAccent };
}

// A page reached from the sidebar renders centrally, in the same region as
// a view. Widget and block overrides build on the region they render in.
const regionOf = {
	composer: "composer", actions: "composer", header: "header", sidebar: "sessions",
	chat: "conversation", welcome: "conversation", footer: "conversation", page: "conversation", view: "conversation", workshop: "workshop",
};
export function slotColors(layout, slot) {
	return inheritedColors(layout, layout.regions?.[regionOf[slot]]);
}

export function studioColors(layout, local) {
	const { paper, accent, darkPaper, darkAccent } = inheritedColors(layout, local);
	const colors = [paper, accent, darkPaper, darkAccent];
	if (colors.every(c => c === undefined)) return {};
	if (colors.some(c => c !== undefined && (typeof c !== "string" || !/^#[a-f0-9]{6}$/i.test(c)))) return {};
	const light = palette(paper, accent, false);
	const dark = palette(darkPaper, darkAccent, true);
	return Object.fromEntries(Object.keys(light).map(k => [k, [light[k], dark[k]]]));
}
