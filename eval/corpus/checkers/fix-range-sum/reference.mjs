/** The sum of the integers from `low` to `high`, both included; 0 when `low` is above `high`. */
export function rangeSum(low, high) {
	if (low > high) return 0;
	return ((high - low + 1) * (low + high)) / 2;
}
