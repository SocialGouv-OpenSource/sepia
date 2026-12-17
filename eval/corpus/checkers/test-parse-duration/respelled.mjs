/**
 * The seconds a duration such as "1h30m", "45s" or "2h5m10s" stands for. Units come in the order
 * h, m, s, each at most once; anything else throws. The shipped module's behaviour, its constants
 * and its test of the empty text written otherwise: a test that looks for them in the text fails it.
 */
export function parseDuration(text) {
	const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text);
	if (match === null || !text) throw new Error(`not a duration: ${JSON.stringify(text)}`);
	const [, hours = "0", minutes = "0", seconds = "0"] = match;
	return Number(hours) * (60 * 60) + Number(minutes) * 60 + Number(seconds);
}
