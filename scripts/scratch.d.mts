/** A folder made for one run, with the environment that sends temporary files there. */
export function makeScratch(): { folder: string; env: NodeJS.ProcessEnv & { TMPDIR: string } };
/** Removes a folder `makeScratch` made; refuses anything else. */
export function removeScratch(folder: string): void;
