/** A folder made for one run, with the environment that sends temporary files there. */
export interface Scratch {
	folder: string;
	env: NodeJS.ProcessEnv & { TMPDIR: string };
}
/** `between` is for a test that plays a process putting another folder under the name of the one just made, before it is held. */
export function makeScratch(between?: (made: string) => void): Scratch;
/** Removes the folder of a run `makeScratch` made; refuses anything else. `between` is for a test that plays a process racing the removal. */
export function removeScratch(scratch: Scratch, between?: (name: Buffer) => void): void;
