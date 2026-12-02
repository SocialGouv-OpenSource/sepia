export const FRENCH: Readonly<Record<string, (params: Record<string, any>) => string>>;
export const UNKNOWN: (code: string) => string;
export const NOT_SAID: string;
export function said(value: unknown): string;
export function refusalOf(body: unknown): { code: string; params: unknown } | undefined;
