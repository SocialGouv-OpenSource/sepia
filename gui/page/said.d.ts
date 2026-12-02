export const isCode: (code: unknown) => boolean;
export const UNKNOWN: (code: string, language?: string) => string;
export const NOT_SAID: (language?: string) => string;
export function saidIn(language: string, value: unknown): string;
export function said(value: unknown): string;
export function refusalOf(body: unknown): { code: string; params: unknown } | undefined;
