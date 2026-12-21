/** Keep the deadline while waiting, then let the test process exit even if the operation won early. */
export function withTimeout<T, const U>(operation: Promise<T>, ms: number, fallback: U): Promise<T | U> {
	const timeout = Promise.withResolvers<U>();
	const timer = setTimeout(() => timeout.resolve(fallback), ms);
	return Promise.race([operation, timeout.promise]).finally(() => clearTimeout(timer));
}
