/**
 * The processor time of the calling thread, in milliseconds: what the work under measure costs,
 * apart from what the other processes and threads of the machine take of it. A bound on the
 * wall clock fails under the load of the machine; this one does not. The time of the whole
 * process would also count the threads of the collector, which on four times a text may do
 * twelve times the work while the thread that reads it does four to six.
 *
 * What runs on another thread is not counted: a child process, a worker, libuv's pool (an
 * `fs.promises` call, a `zlib` call), a server answering over a socket. A cost measured that
 * way stays on the clock of whoever does the work. Where node does not tell the time of a
 * thread (before 23.9), the wall clock stands in.
 */
export const threadTime: () => number =
	typeof process.threadCpuUsage === "function"
		? () => {
				const time = process.threadCpuUsage();
				return (time.user + time.system) / 1000;
			}
		: () => performance.now();

/** The processor time of this thread that one call of `run` takes, in milliseconds. */
export function threadTimeOf(run: () => unknown): number {
	const before = threadTime();
	run();
	return threadTime() - before;
}

/** The least processor time of this thread that a call of `run` takes over `times` calls, in milliseconds. */
export function leastThreadTimeOf(run: () => unknown, times = 3): number {
	let least = Number.POSITIVE_INFINITY;
	for (let time = 0; time < times; time++) least = Math.min(least, threadTimeOf(run));
	return least;
}
