import type { EventEmitter } from "node:events";

/** Both handlers stay installed while startup or cleanup is pending. The first signal wins. */
export async function untilShutdown(start: () => Promise<{ close(): Promise<void> }>, signals: Pick<EventEmitter, "on" | "removeListener"> = process): Promise<number> {
	let status = 0;
	let asked!: () => void;
	const stopping = new Promise<void>((resolve) => { asked = resolve; });
	const stop = (code: number) => { if (status === 0) status = code; asked(); };
	const interrupt = () => stop(130);
	const terminate = () => stop(143);
	signals.on("SIGINT", interrupt); signals.on("SIGTERM", terminate);
	try {
		const gui = await start();
		await stopping;
		await gui.close();
		return status;
	} finally { signals.removeListener("SIGINT", interrupt); signals.removeListener("SIGTERM", terminate); }
}
