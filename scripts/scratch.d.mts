/** A folder made for one run, with the environment that sends temporary files there. */
export interface Scratch {
	folder: string;
	env: NodeJS.ProcessEnv & { TMPDIR: string };
}
export function makeScratch(): Scratch;
/** Removes the folder of a run `makeScratch` made; refuses anything else. `between` is for a test that plays a process racing the removal. */
export function removeScratch(scratch: Scratch, between?: (name: Buffer) => void): void;
