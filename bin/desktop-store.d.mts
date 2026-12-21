export const nativeDesktop: boolean;
export function ensurePrivateFolder(path: string, root?: string): void;
export function checkLocalFolder(path: string): void;
export function checkLocalFolderAsync(path: string, timeout: number): Promise<void>;
export function checkPrivateFile(path: string, root?: string): void;
export function readPrivateFile(path: string, limit: number, root?: string): Buffer | undefined;
export function writePrivateFile(path: string, bytes: Buffer | string, replace: boolean, root?: string): void;
export function holdPrivateFile(path: string, root?: string): Promise<{ release(): Promise<void> } | undefined>;
export function safeRead(path: string, config: { limit: number; cut?: boolean; tail?: boolean; publicFile?: boolean; root?: string }):
  { bytes: Buffer; from?: number } | { missing: true } | { problem: 'too large' | 'not a regular file' | 'unreadable'; detail: string };
export function loadSessionFile(path: string, limit: number): { bytes: Buffer; version: string } | undefined;
export function sessionVersion(path: string): string | undefined;
export function commitSession(op: 'create' | 'replace' | 'append', path: string, input: Buffer, limit: number, lease?: { expected: string; committed?: string }): void;
