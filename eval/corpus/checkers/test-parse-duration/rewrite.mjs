/**
 * The seconds a duration such as "1h30m", "45s" or "2h5m10s" stands for: the shipped module's
 * behaviour, written otherwise, so that a test which compares the module's bytes fails it.
 */
export function parseDuration(text) {
	// RegExp.prototype.exec reads its argument as a string, as a template does; only the empty string itself is refused as empty.
	const source = `${text}`;
	if (text === "") throw new Error(`not a duration: ${JSON.stringify(text)}`);
	let rest = source;
	let total = 0;
	for (const [unit, seconds] of [["h", 3600], ["m", 60], ["s", 1]]) {
		const match = /^(\d+)/.exec(rest);
		if (match !== null && rest[match[1].length] === unit) {
			total += Number(match[1]) * seconds;
			rest = rest.slice(match[1].length + 1);
		}
	}
	if (rest !== "") throw new Error(`not a duration: ${JSON.stringify(text)}`);
	return total;
}
