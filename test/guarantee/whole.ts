/** A sample is checked separately by test:guarantee and counted during the complete run by check. */
export type Sample = { first: number } | { every: number } | "options";

export function sampleFlags(sample?: Sample): string[] {
	if (!sample) return [];
	if (sample === "options") return ["--sample"];
	// Prefixes use the same default seed as the full generator.
	return "first" in sample ? ["--count", String(sample.first)] : ["--every", String(sample.every)];
}

export const COVERED_FAMILIES: Readonly<Record<string, { atLeast: number; title: string; sample?: Sample }>> = {
	spellings: { atLeast: 300, title: "however a hidden file is spelled", sample: { first: 2500 } },
	options: { atLeast: 5000, title: "with any option of a table program and any value", sample: "options" },
	pairs: { atLeast: 2000, title: "with two options of a table program together, one pair in seven", sample: { every: 7 } },
	pieces: { atLeast: 500, title: "for random pieces of shell text", sample: { first: 12000 } },
	copies: { atLeast: 300, title: "for whole trees copied and moved, one line in seven", sample: { every: 7 } },
	globs: { atLeast: 300, title: "whatever an unquoted glob expands to" },
	operators: { atLeast: 1000, title: "whatever joins two commands" },
	files: { atLeast: 100, title: "for the file commands an edit mode allows" },
	discovery: { atLeast: 300, title: "for git, in the very repository git finds: the engine names the directory git uses, or none" },
	denied: { atLeast: 500, title: "wherever it goes first, by every way bash has of going somewhere" },
};
