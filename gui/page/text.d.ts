export function visibleText(value: unknown): string;
export function childExitText(code: unknown, signal?: unknown): string;
export function editableText(value: unknown): string;
export function withoutColours(value: unknown): string;
export function putText<T extends { textContent: string | null }>(element: T, value: unknown): T;
export function putCode<T extends { textContent: string | null }>(element: T, value: unknown): T;
export function showsAsItself(value: unknown): boolean;
export function copiedAsDrawn(value: unknown): boolean;
export function messageBlocks(message: unknown): ({ kind: "text" | "thinking" | "other"; text: unknown } | { kind: "call"; id: unknown; tool: unknown; arguments: unknown })[];
