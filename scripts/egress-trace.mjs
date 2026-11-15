/**
 * What a start of the egress check reached beside its proxy, read from the trace strace wrote
 * of it: the calls that connect or send, by every process the start left.
 *
 * An attempt is a call that names an IPv4 or IPv6 address which is not the proxy of the
 * start: `connect`, and `sendto`, `sendmsg` or `sendmmsg` with the address a datagram goes to.
 * It counts whether the address answered or not, on a loopback address as elsewhere: the
 * resolver of a machine often listens on one. A send on a socket that is connected already
 * names no address: its `connect` was the attempt. A unix socket is no attempt: the ones a
 * start reached are named, for a program of the machine behind one may reach out for it.
 * A `sendmmsg` of which strace left messages out is counted once more, as an attempt to
 * addresses that are not known: what a trace does not hold is not taken for nothing.
 */

/**
 * How strace is started: every process followed, the calls that connect or send and nothing
 * else, and every process it follows killed should strace itself be killed. strace writes at
 * most as many messages of a `sendmmsg` as `-s` says, and `...` for the others: 1024 is the
 * most the kernel takes of one call, so every message that was sent is in the trace.
 */
export const TRACED = ["-f", "-qq", "-s", "1024", "-e", "signal=none", "--kill-on-exit", "-e", "trace=connect,sendto,sendmsg,sendmmsg"];

/** An address of the Internet as strace writes it in a call: IPv4, then IPv6. */
const INTERNET = /\{sa_family=AF_INET, sin_port=htons\((\d+)\), sin_addr=inet_addr\("([^"]*)"\)\}|\{sa_family=AF_INET6, sin6_port=htons\((\d+)\), sin6_flowinfo=htonl\(\d+\), inet_pton\(AF_INET6, "([^"]*)", &sin6_addr\)/g;
/**
 * Whether strace left out messages of the list a `sendmmsg` was handed: it writes `...` in
 * their place, among the messages. The texts of the call are taken off first: bytes may be
 * written as anything.
 */
function leavesMessagesOut(text) {
	const bare = text.replace(/"(?:[^"\\]|\\.)*"/g, "");
	let depth = 0;
	for (let at = bare.indexOf("["); at >= 0 && at < bare.length; at++) {
		if (bare[at] === "[" || bare[at] === "{") depth++;
		else if (bare[at] === "]" || bare[at] === "}") depth--;
		else if (depth === 1 && bare.startsWith("...", at)) return true;
		if (depth === 0) return false;
	}
	return false;
}

/** A unix socket as strace writes it in a call, by its path or by its abstract name. */
const UNIX = /\{sa_family=AF_UNIX, sun_path=(@?"(?:[^"\\]|\\.)*")\}/;

/**
 * The calls of a trace, each with its name and its text. A call that another process's output
 * cut in two is put back together, and one that never returned is a call all the same: a
 * connection that was still being made when its process was killed was attempted.
 */
function calls(trace) {
	const found = [];
	const unfinished = new Map();
	const add = (text) => {
		const name = /^(\w+)\(/.exec(text);
		if (name !== null) found.push({ name: name[1], text });
	};
	for (const line of trace.split("\n")) {
		const match = /^(\d+) +(.*)$/.exec(line);
		if (match === null) continue;
		const [, pid, rest] = match;
		if (rest.endsWith(" <unfinished ...>")) {
			unfinished.set(pid, rest.slice(0, -" <unfinished ...>".length));
			continue;
		}
		const resumed = /^<\.\.\. \w+ resumed>(.*)$/.exec(rest);
		if (resumed === null) add(rest);
		else {
			add((unfinished.get(pid) ?? "") + resumed[1]);
			unfinished.delete(pid);
		}
	}
	for (const text of unfinished.values()) add(text);
	return found;
}

/**
 * What a trace holds beside the proxy of its start, which listens on 127.0.0.1 at `proxyPort`:
 * `attempts`, one line a call and an address, and `unix`, the unix sockets a `connect` reached.
 */
export function besideTheProxy(trace, proxyPort) {
	const attempts = [];
	const unix = [];
	for (const { name, text } of calls(trace)) {
		if (!["connect", "sendto", "sendmsg", "sendmmsg"].includes(name)) continue;
		for (const [, port4, address4, port6, address6] of text.matchAll(INTERNET)) {
			const port = Number(port4 ?? port6);
			// The proxy is reached at its IPv4 address, written as such or inside an IPv6 one.
			const isTheProxy = port === proxyPort && (address4 === "127.0.0.1" || address6 === "::ffff:127.0.0.1");
			if (!isTheProxy) attempts.push(`${name} ${address4 === undefined ? `[${address6}]` : address4}:${port} (not through the proxy)`);
		}
		if (name === "sendmmsg" && leavesMessagesOut(text)) attempts.push("sendmmsg to addresses the trace does not hold (not through the proxy)");
		const socket = name === "connect" && / = 0$/.test(text) ? UNIX.exec(text) : null;
		if (socket !== null && !unix.includes(socket[1])) unix.push(socket[1]);
	}
	return { attempts, unix };
}
