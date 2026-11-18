import type { StdioOptions } from "node:child_process";

/** The npm package of pi, as this repository pins it. */
export const PI_PACKAGE: string;
/** The status of a gate in which the pinned pi was started. */
export const STARTED: number;
/** The status a start of the decoy ends with. */
export const DECOY_STATUS: number;
/** The variable that tells the command it runs where the pinned pi cannot be started. */
export const OUT_OF_REACH: string;

/** The programs of pi's package under a checkout, by the paths the kernel reaches, sorted. */
export function pinnedPrograms(root: string): string[];
/** The text of the decoy: a node script, run or imported, that writes its start to the journal and ends. */
export function decoyText(journal: string): string;

/** How a run of the gate ended. */
export interface GateOutcome {
	status: number;
	starts: string[];
	programs: string[];
}

/**
 * Runs the command where the programs of the checkout's pi are the decoy, and says how it
 * ended: its status, or STARTED once the decoy was started, with the starts the journal holds.
 */
export function gate(options: {
	root: string;
	folder: string;
	command: string;
	args?: readonly string[];
	env?: NodeJS.ProcessEnv;
	stdio?: StdioOptions;
}): GateOutcome;
