/**
 * The carrier: the binary that verifies its store and starts pi with the words it is given.
 * Its name and its own words, as a shell line and a rule meet them. The carrier takes one
 * word of its own in front of pi's (`--pi=<which>`, its first argument) and one command of
 * its own (`self …`); every other word is pi's, and the first of them is the one pi
 * dispatches on.
 */

/** The name the carrier is started by. */
export const CARRIER_PROGRAM = "pi-claw";
/** The carrier's own command: what follows it never reaches pi. */
export const CARRIER_OWN_COMMAND = "self";
/**
 * The carrier's own first word: which pi it starts. The carrier refuses the word alone and a
 * value it does not know, and a line that holds one is read here as if pi were handed what
 * follows — the reading a rule needs, since a line the carrier refuses runs nothing.
 */
const SELECTS_A_PI = /^--pi(=|$)/;

/**
 * What a command line of the carrier is, read through the carrier's own words: the words it
 * hands pi, or its own command with what follows. `pi-claw --pi=system auth status` hands pi
 * `auth status`; `pi-claw --pi=system self apply` is the carrier's `self apply`.
 */
export function carrierCommand(args: readonly string[]): { pi: string[] } | { own: string[] } {
	const rest = args.length > 0 && SELECTS_A_PI.test(args[0]) ? args.slice(1) : [...args];
	return rest[0] === CARRIER_OWN_COMMAND ? { own: rest } : { pi: rest };
}
