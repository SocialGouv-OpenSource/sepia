// Every change runs only the named accounting test in the disposable checkout.
const shape = "provider usage projects only explicit fields from records";
const counts = "provider usage requires complete safe counters and the exact sum";
const subsets = "provider usage keeps optional subsets within their own counters";
const pricing = "provider usage distinguishes reported totals from estimates";
const invalid = "provider usage preserves counts when pricing is absent or invalid";
const empty = "provider usage retains only actual positive spend with unknown tokens";
function mutation(name, find, replace, expect) {
	return { name: "COST-A " + name, file: "supervisor/provider-usage.ts", find, replace, expect, tests: ["test/provider-usage.test.ts"] };
}

export const providerUsageMutations = [
	mutation("accept missing usage", "value !== null && ", "", shape),
	mutation("accept function records", 'typeof value === "object" && ', "", shape),
	mutation("accept array records", " && !Array.isArray(value)", "", shape),
	mutation("accept inherited usage", "Object.hasOwn(object, name) ? object[name] : undefined", "object[name]", shape),
	mutation("forward unlisted fields", "const usage: Usage = { input,", "const usage: Usage = { ...raw, input,", shape),
	mutation("allow negative tokens", " && value >= 0", "", counts),
	mutation("allow unsafe integer totals", "Number.isSafeInteger(value)", "Number.isInteger(value)", counts),
	mutation("allow fractional tokens", "Number.isSafeInteger(value)", "Number.isFinite(value)", counts),
	...["input", "output", "cacheRead", "cacheWrite", "totalTokens"].map((key) =>
		mutation("skip validation of " + key, "!count(" + key + ")", "false", counts)),
	mutation("accept an inconsistent total", "input + output + cacheRead + cacheWrite !== totalTokens", "false", counts),
	mutation("skip reasoning validation", "!count(reasoning) || ", "", subsets),
	mutation("skip long cache validation", "!count(cacheWrite1h) || ", "", subsets),
	mutation("allow reasoning above output", " || reasoning > output", "", subsets),
	mutation("allow long writes above cache writes", " || cacheWrite1h > cacheWrite", "", subsets),
	mutation("omit zero reasoning", "if (reasoning !== undefined) usage", "if (reasoning) usage", subsets),
	mutation("omit zero long cache writes", "if (cacheWrite1h !== undefined) usage", "if (cacheWrite1h) usage", subsets),
	mutation("accept array costs", "if (!record(raw)) return null;\n\tconst usd", "const usd", invalid),
	mutation("allow nonfinite charges", "!Number.isFinite(usd) || ", "", invalid),
	mutation("allow negative charges", " || usd < 0", "", invalid),
	mutation("reject a reported zero charge", "usd < 0", "usd <= 0", pricing),
	mutation("trust a truthy cost source", "reported === true", "reported", invalid),
	mutation("treat an invalid price source as an estimate", "reported !== undefined && reported !== false", "false", invalid),
	mutation("use billed price as estimate", 'source: "provider", usd', 'source: "estimate", usd', pricing),
	mutation("use estimated price as billed", 'source: "estimate", usd', 'source: "provider", usd', pricing),
	mutation("make missing pricing free", "return usd > 0 ?", "return usd >= 0 ?", pricing),
	mutation("allow zero token placeholders", "totalTokens === 0 &&", "false &&", empty),
	mutation("discard billed spend without tokens", 'totalTokens === 0 && (cost?.source !== "provider" || cost.usd === 0)', "totalTokens === 0", empty),
	mutation("trust estimated spend without tokens", 'cost?.source !== "provider"', "cost === null", empty),
	mutation("trust zero spend without tokens", " || cost.usd === 0", "", empty),
];
