/** The authenticated GUI approves pairs. A worker can only address a live peer
 * by its short, server-assigned name. No paths, prompts or titles go to workers. */
import { validSessionMail, type SessionMail } from "../extensions/shared/session-messages.ts";
import { GuiError, object } from "./protocol.ts";

export const LINK_LIMIT = 12;
export interface LinkEndpoint {
	id: string;
	address: string;
	model: string;
	title: string | null;
	folder: string;
}
type Link = { a: string; b: string; remaining: number };
type Reply = { peers: string[] } | { queued: true } | { error: "unlinked" | "limit" | "unavailable" | "unknown" };
const changed = (): never => { throw new GuiError(409, "links.changed"); };
const other = (pair: Link, id: string) => pair.a === id ? pair.b : pair.b === id ? pair.a : undefined;

export class SessionLinks {
	private revision = 0;
	private links = new Set<Link>();
	private receiving = new Set<string>();
	private changed: () => void;

	constructor(changed: () => void) { this.changed = changed; }

	active(id: string): boolean {
		for (const pair of this.links) if (pair.remaining && other(pair, id)) return true;
		return false;
	}

	/** Invalidate stale confirmation dialogs even when there is no previous link.
	 * A fork reuses the GUI thread id but is a new conversation. */
	forget(id: string): void {
		this.revision++;
		const before = this.links.size;
		for (const pair of this.links) if (other(pair, id)) this.links.delete(pair);
		if (before !== this.links.size) this.changed();
	}
	private find(a: string, b: string) {
		return [...this.links].find(pair => other(pair, a) === b);
	}

	/** Read or edit one link, synchronously against the current host view. */
	view(current: LinkEndpoint, eligible: LinkEndpoint[], data: Record<string, unknown>) {
		const peers = eligible.filter(item => item.id !== current.id);
		if (Object.keys(data).length !== 1 || data.thread !== current.id) {
			if (data.thread !== current.id || data.confirm !== true || typeof data.linked !== "boolean" ||
				typeof data.peer !== "string" || !Number.isSafeInteger(data.revision) || Object.keys(data).length !== 5) {
				throw new GuiError(400, "request.object");
			}
			const peer = peers.find(item => item.id === data.peer);
			if (!peer || data.revision !== this.revision) return changed();
			const pair = this.find(current.id, peer.id);
			if (data.linked) {
				if (pair) return changed();
				this.links.add({ a: current.id, b: peer.id, remaining: LINK_LIMIT });
			} else {
				if (!pair) return changed();
				this.links.delete(pair);
			}
			this.revision++;
			this.changed();
		}
		return {
			revision: this.revision, current, limit: LINK_LIMIT,
			peers: peers.map(peer => {
				const pair = this.find(current.id, peer.id);
				return { ...peer, linked: !!pair, remaining: pair?.remaining ?? 0 };
			}),
		};
	}

	/** Reserve before writing to pi. No deferred sends or automatic retries.
	 * An uncertain write counts against the shared budget in either direction. */
	async exchange(source: LinkEndpoint, eligible: LinkEndpoint[], request: unknown,
		deliver: (id: string, mail: SessionMail, allowed: () => boolean) => Promise<void>): Promise<Reply> {
		if (!object(request)) return { error: "unavailable" };
		if (request.action === "list" && Object.keys(request).length === 1) {
			return { peers: eligible.filter(item => this.find(source.id, item.id)?.remaining).map(item => item.address) };
		}
		const mail = { from: source.address, message: request.message };
		if (request.action !== "send" || Object.keys(request).length !== 3 || typeof request.to !== "string" || !validSessionMail(mail)) {
			return { error: "unavailable" };
		}
		const target = eligible.find(item => item.address === request.to);
		const pair = target && this.find(source.id, target.id);
		if (!target || !pair) return { error: "unlinked" };
		if (!pair.remaining) return { error: "limit" };
		if (this.receiving.has(target.id)) return { error: "unavailable" };
		this.receiving.add(target.id);
		pair.remaining--;
		if (pair.remaining === 0) this.changed();
		try {
			await deliver(target.id, mail, () => this.links.has(pair));
			return { queued: true };
		} catch {
			return { error: "unknown" };
		} finally { this.receiving.delete(target.id); }
	}
}
