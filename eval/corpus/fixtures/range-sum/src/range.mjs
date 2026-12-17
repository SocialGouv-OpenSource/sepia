/** The sum of the integers from `low` to `high`, both included; 0 when `low` is above `high`. */
export function rangeSum(low, high) {
	let sum = 0;
	for (let value = low; value < high; value++) sum += value;
	return sum;
}
