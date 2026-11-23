export const MAX_DEPTH: number;
export const MAX_COLUMNS: number;
export const MAX_ROWS: number;
export type Span =
	| { type: "text"; text: string }
	| { type: "emphasis"; children: Span[] }
	| { type: "strong"; children: Span[] }
	| { type: "inlineCode"; text: string }
	| { type: "link"; url: string; source: string; children: Span[] };
export type Block =
	| { type: "paragraph"; children: Span[] }
	| { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; children: Span[] }
	| { type: "quote"; children: Block[] }
	| { type: "list"; ordered: boolean; start: number | undefined; items: { type: "item"; children: Block[] }[] }
	| { type: "code"; language: string; text: string }
	| { type: "table"; align: ("left" | "center" | "right" | null)[]; head: Span[][]; rows: Span[][][] };
export function parse(text: unknown): Block[];
