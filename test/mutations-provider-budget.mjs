const optional = "provider budgets distinguish omitted limits from zero and reread changes";
const schema = "provider budgets reject malformed and duplicate limits before rounding";
const files = "provider budgets refuse oversized public unreadable and multiply linked files";
const paths = "provider budgets refuse redirected paths and unsafe parent directories";
const currency = "provider amounts round decimal USD up once to safe microdollars";
const service = "provider reservations cover the highest Responses service tier before rounding";
const fallbacks = "provider reservations keep tokens when Anthropic can switch price tables";
const overflow = "provider reservations keep independent token limits on monetary overflow";
const prices = "provider reservations cover both model bounds and the highest cache rate";
const tiers = "provider reservations take the highest complete price across every tier";
const invalid = "provider reservations reject invalid dimensions rates thresholds and overflow";

function mutation(name, find, replace, expect) {
	return { name: "COST-B " + name, file: "supervisor/provider-budget.ts", find, replace, expect, tests: ["test/provider-budget.test.ts"] };
}

export const providerBudgetMutations = [
	mutation("treat an omitted monetary limit as zero", "maxMicroUsd: null", "maxMicroUsd: 0", optional),
	mutation("drop a zero limit", "limits[key] = amount", "if (amount) limits[key] = amount", optional),
	mutation("accept unsupported budget versions", ".version !== 1", ".version > 2", schema),
	mutation("permit a policy with no limits", " || keys.length < 2", "", schema),
	mutation("retain the last duplicate limit", "members.length !== keys.length || ", "", schema),
	mutation("let fractional limits round away", "members.some(", "false && members.some(", schema),
	mutation("accept unknown limit names", '(key !== "maxTokens" && key !== "maxMicroUsd") || ', "", schema),
	mutation("allow unsafe integer limits", "Number.isSafeInteger(value)", "Number.isInteger(value)", schema),
	mutation("disable limits on invalid input", "catch {\n\t\treturn refused();", "catch {\n\t\treturn unlimited();", schema),
	mutation("admit relative budget roots", "if (!isAbsolute(dir)) return refused();", "", paths),
	mutation("follow symlinked budget folders", "holdFolder(path)", 'holdFolder(process.getBuiltinModule("node:fs").realpathSync(path))', paths),
	mutation("trust writable budget folders", " || (folder.mode & 0o022) !== 0", "", paths),
	mutation("trust public limit files", "(before.mode & 0o077n) !== 0n || ", "", files),
	mutation("trust hardlinked limit files", "before.nlink !== 1n || ", "", files),
	mutation("ignore oversized limit files", "readRegularBytes(path, 4096", "readRegularBytes(path, 8192", files),
	mutation("treat failed limit reads as missing", 'if (!("bytes" in read)) return refused();', 'if (!("bytes" in read)) return unlimited();', files),
	mutation("round provider spend down", "amount + units - 1n", "amount", currency),
	mutation("charge an extra microdollar for integral costs", "amount + units - 1n", "amount + units", currency),
	mutation("lose the exponent in decimal amounts", "places + Number(exponent)", "places", currency),
	mutation("convert dollars into cents", "1_000_000n", "100n", currency),
	mutation("trust negative prices", " || value < 0", "", invalid),
	mutation("accept rounded monetary overflow", "integer(rounded) ? rounded : null", "rounded", currency),
	mutation("refuse token reservations on quote overflow", "integer(rounded) ? rounded : null", "integer(rounded) ? rounded : refused()", overflow),
	mutation("skip the actual Responses tier", 'if (api === "openai-responses")', "if (false)", service),
	mutation("double all Responses prices uniformly", 'id === "gpt-5.5"', "false", service),
	mutation("omit the default Responses premium", "ceiling(amount * 2n)", "ceiling(amount)", service),
	mutation("round before computing the priority premium", "ceiling(amount * 5n, scale * 2n)", "ceiling(BigInt(ceiling(amount)) * 5n, 2n)", service),
	mutation("miss the minimum Responses output", "Math.max(16, tariff.maxTokens)", "tariff.maxTokens", service),
	mutation("cap all Responses outputs at sixteen", "Math.max(16, tariff.maxTokens)", "16", service),
	mutation("block token limits for invalid optional prices", "tier !== cost && ", "false && ", overflow),
	mutation("price Anthropic fallback from the primary model", "fallbacks.length > 0", "false", fallbacks),
	mutation("refuse empty fallback lists", "fallbacks.length > 0", "fallbacks.length >= 0", fallbacks),
	mutation("apply Anthropic fallback rules to all APIs", 'api === "anthropic-messages" && ', "", fallbacks),
	mutation("omit the output token reserve", "const tokens = contextWindow + maxTokens", "const tokens = contextWindow", prices),
	mutation("allow unsafe combined token bounds", "!integer(tokens) || ", "", invalid),
	mutation("allow no input capacity", "!tariff.contextWindow || ", "", invalid),
	mutation("allow no output capacity", " || !tariff.maxTokens", "", invalid),
	mutation("omit the long cache premium", "2n * input", "input", prices),
	mutation("omit the cache read rate", "2n * input, read, write", "2n * input, write", prices),
	mutation("omit the cache write rate", "2n * input, read, write", "2n * input, read", prices),
	mutation("omit output spend", " + output * BigInt(maxTokens)", "", prices),
	mutation("ignore catalog tiers", "[cost, ...tiers]", "[cost]", tiers),
	mutation("ignore the base tariff", "[cost, ...tiers]", "tiers", tiers),
	mutation("prefer the last tier", "if (charge > highest) highest", "highest", tiers),
	mutation("drop fractional tier thresholds", "!Number.isFinite(tier.inputTokensAbove)", "!integer(tier.inputTokensAbove)", invalid),
	mutation("trust nonfinite tier thresholds", "!Number.isFinite(tier.inputTokensAbove)", "false", invalid),
	mutation("treat zero input pricing as known", "!input || !output", "input === undefined || !output", tiers),
	mutation("treat zero output pricing as known", "!input || !output", "!input || output === undefined", tiers),
	mutation("skip an incomplete tier", "priced = false;", "", tiers),
];
