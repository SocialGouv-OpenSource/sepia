/** A folder made for one run, with the environment that sends temporary files there. */
export interface Scratch {
	folder: string;
	env: NodeJS.ProcessEnv & { TMPDIR: string };
}
/** `between` is for a test that plays a process putting another folder under the name of the one just made, before it is held. */
export function makeScratch(between?: (made: string) => void): Scratch;
/** Removes the folder of a run `makeScratch` made; refuses anything else. `between` is for a test that plays a process racing the removal. */
export function removeScratch(scratch: Scratch, between?: (name: Buffer) => void): void;
/** The status of a run in which `pi` was started by its name alone. */
export const STARTED_A_BARE_PI: number;
/**
 * The decoy for the name `pi` in the folder of a run `makeScratch` made: the environment that puts it first on the PATH, and the
 * starts it wrote down. `between` is for a test that plays a process putting something else in the place of the folder of the
 * decoy, or in it, once that folder is made and before it is opened.
 */
export function decoyPi(scratch: Scratch, between?: () => void): { env: NodeJS.ProcessEnv & { PATH: string; SEPIA_BARE_PI_DECOY: string }; started(): string[] };
/** The status of a run whose PATH names folders of the nix store that are gone. */
export const GONE_FROM_THE_STORE: number;
/** The entries of a PATH that name a folder of the nix store that is not there, each once, in the order of the PATH. `there` is for a test. */
export function goneFromTheStore(searchPath: string | undefined, there?: (entry: string) => boolean): string[];
