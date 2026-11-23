export const TAIL_BYTES: number;
export const MESSAGE_LIMIT: number;
export function tailOf(text: unknown, limit?: number): { text: string; hidden: number };
export function headOf(text: unknown, limit?: number): { text: string; cut: boolean };
export function outputOf(value: unknown): string;
export function grouped(count: number): string;
