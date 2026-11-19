export function visibleText(value: unknown): string;
export function childExitText(code: unknown, signal?: unknown): string;
export function editableText(value: unknown): string;
export function withoutColours(value: unknown): string;
export function putText<T extends { textContent: string | null }>(element: T, value: unknown): T;
export function messageBlocks(message: unknown): { text: unknown; call?: true }[];
