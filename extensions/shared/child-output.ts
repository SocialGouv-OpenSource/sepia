import type { ChildProcess } from "node:child_process";

/** How long the output of a child that has exited is read, from the exit or the latest chunk on. */
export const EXIT_GRACE_MS = 1000;

/**
 * Calls `end` once, with the child's status, when its output is over. The output is whole only at
 * the close, which comes after the exit; but a process the child left behind may hold the output
 * open and never close it. Once the child has exited, its output is read until it has been idle
 * for `EXIT_GRACE_MS`, a chunk on either stream taking the grace again (as pi's
 * `waitForChildProcess` waits for a process it starts); the streams are then destroyed, and `end`
 * is called with the exit's status. What `end` flushes (a record or a line without its end) is
 * all that was read.
 */
export function whenOutputEnds(child: ChildProcess, end: (code: number | null, signal: NodeJS.Signals | null) => void): void {
	let idle: ReturnType<typeof setTimeout> | undefined;
	let over = false;
	const finish = (code: number | null, signal: NodeJS.Signals | null) => {
		if (over) return;
		over = true;
		clearTimeout(idle);
		child.stdout?.destroy();
		child.stderr?.destroy();
		end(code, signal);
	};
	child.on("close", finish);
	child.on("exit", (code, signal) => {
		const again = () => {
			clearTimeout(idle);
			idle = setTimeout(() => finish(code, signal), EXIT_GRACE_MS);
		};
		child.stdout?.on("data", again);
		child.stderr?.on("data", again);
		again();
	});
}
