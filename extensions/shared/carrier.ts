/**
 * The carrier: the binary that verifies its store and starts pi with the words it is given.
 * Its name and its own words, as a shell line and a rule meet them. The carrier reads its own
 * words in front of pi's as carrier/grammar.go does: the word that selects a pi
 * (`--pi=<which>`), its own command (`self …`), and `--`, which ends its words; the first word
 * that is none of these, and every word after it, is pi's, and the first of pi's words is the
 * one pi dispatches on.
 */

/** The name the carrier is started by. */
export const CARRIER_PROGRAM = "pi-claw";
/** The carrier's own command: what follows it never reaches pi. */
export const CARRIER_OWN_COMMAND = "self";
/** The word after which nothing is the carrier's: `pi-claw -- auth status` hands pi `auth status`. */
const END_OF_ITS_OWN = "--";
/**
 * The word that selects which pi the carrier starts. The carrier refuses the word alone, a
 * value it does not know and a pi chosen twice, and a line that holds one is read here as if
 * pi were handed what follows the carrier's words — the reading a rule needs, since a line the
 * carrier refuses runs nothing.
 */
const SELECTS_A_PI = /^--pi(=|$)/;

/**
 * What a command line of the carrier is, read through the carrier's own words: the words it
 * hands pi, or its own command with what follows. `pi-claw --pi=system auth status` and
 * `pi-claw --pi=system -- auth status` hand pi `auth status`; `pi-claw --pi=system self apply`
 * is the carrier's `self apply`, and `pi-claw -- self apply` hands pi `self apply`.
 * `test/carrier-name.test.ts` holds this reading against carrier/grammar.go on every line of
 * up to four of its words.
 */
export function carrierCommand(args: readonly string[]): { pi: string[] } | { own: string[] } {
	let at = 0;
	while (at < args.length && SELECTS_A_PI.test(args[at])) at++;
	if (args[at] === END_OF_ITS_OWN) return { pi: args.slice(at + 1) };
	if (args[at] === CARRIER_OWN_COMMAND) return { own: args.slice(at) };
	return { pi: args.slice(at) };
}
