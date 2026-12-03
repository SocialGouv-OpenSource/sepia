/**
 * Where a request this package makes for the user may go, and how it goes there: the one policy
 * of an address the user types for a provider (the GUI's discovery and save, `/provider add`'s
 * discovery).
 *
 * An address the user types may name a server of their own on purpose (a LiteLLM or an Ollama on
 * the machine or on the LAN): loopback and private addresses are allowed. What no provider is
 * reached at, and what a request from this machine must never reach, is refused: the unspecified
 * and broadcast addresses, multicast, link-local (169.254.0.0/16, fe80::/10, where the clouds keep
 * their metadata service at 169.254.169.254), and the metadata addresses outside it (AWS's
 * fd00:ec2::254, Alibaba's 100.100.100.200). An IPv6 address that carries an IPv4 one (mapped,
 * compatible, NAT64, 6to4, Teredo) is judged by the IPv4 one it carries. IPv4 written in decimal,
 * octal or hexadecimal is read as the URL parser reads it, which is how it is reached.
 *
 * A name is resolved once, every address it resolves to judged, and the request then sent to the
 * first of them (`pinnedRequest`), with the name kept for the Host header and the TLS server name:
 * a name that resolves to an allowed address when it is judged and to a refused one when it is
 * reached (DNS rebinding) reaches the address judged. No redirect is followed, and an answer is
 * read within a bound of bytes and of time.
 */
import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest, validateHeaderValue, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIPv4, isIPv6, type LookupFunction } from "node:net";

/** What an address is, for this policy. */
export type AddressKind = "loopback" | "private" | "public" | "refused";

/** An address resolved: its text and family. */
export interface Resolved {
	address: string;
	family: 4 | 6;
}

/** How a name is resolved: every address it has. Injected by the tests, the system's resolver otherwise. */
export type Resolver = (hostname: string) => Promise<Resolved[]>;

/** The system's resolver, every address in the order it gives them. */
export const systemResolver: Resolver = (hostname) =>
	new Promise((resolve, reject) => {
		dnsLookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
			if (error) reject(error);
			else resolve(addresses.map((entry) => ({ address: entry.address, family: entry.family === 6 ? 6 : 4 })));
		});
	});

/** An IPv4 address as a number, or undefined for no dotted quad. */
function ipv4Number(address: string): number | undefined {
	if (!isIPv4(address)) return undefined;
	return address.split(".").reduce((value, part) => value * 256 + Number(part), 0);
}

/** Whether `value` is in `base`/`bits`. */
const within = (value: number, base: string, bits: number): boolean => {
	const start = ipv4Number(base)!;
	const size = 2 ** (32 - bits);
	return value >= start && value < start + size;
};

/** What an IPv4 address (as a number) is. */
function ipv4Kind(value: number): AddressKind {
	if (within(value, "0.0.0.0", 8) || within(value, "169.254.0.0", 16) || within(value, "224.0.0.0", 4) || within(value, "240.0.0.0", 4) || within(value, "192.0.0.0", 24)) return "refused";
	// Alibaba Cloud's metadata service, inside the shared address space.
	if (value === ipv4Number("100.100.100.200")) return "refused";
	if (within(value, "127.0.0.0", 8)) return "loopback";
	if (within(value, "10.0.0.0", 8) || within(value, "172.16.0.0", 12) || within(value, "192.168.0.0", 16) || within(value, "100.64.0.0", 10)) return "private";
	return "public";
}

/** An IPv6 address as its eight groups, or undefined for none. */
function ipv6Groups(address: string): number[] | undefined {
	if (!isIPv6(address)) return undefined;
	let text = address.toLowerCase();
	// An IPv4 address at its end is two groups.
	const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
	if (dotted) {
		const value = ipv4Number(dotted[1]);
		if (value === undefined) return undefined;
		text = `${text.slice(0, dotted.index)}${Math.floor(value / 65536).toString(16)}:${(value % 65536).toString(16)}`;
	}
	const [head, tail] = text.includes("::") ? text.split("::") : [text, undefined];
	const parse = (part: string): number[] => (part === "" ? [] : part.split(":").map((group) => Number.parseInt(group, 16)));
	const first = parse(head);
	const last = tail === undefined ? [] : parse(tail);
	const groups = tail === undefined ? first : [...first, ...new Array(8 - first.length - last.length).fill(0), ...last];
	return groups.length === 8 && groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : undefined;
}

/** The IPv4 address in the last two of eight groups. */
const lastFour = (groups: number[]): number => groups[6] * 65536 + groups[7];
const zero = (groups: number[], from: number, to: number): boolean => groups.slice(from, to).every((group) => group === 0);

/** What an IPv6 address (as its groups) is. */
function ipv6Kind(groups: number[]): AddressKind {
	if (zero(groups, 0, 8)) return "refused";
	if (zero(groups, 0, 7) && groups[7] === 1) return "loopback";
	// Mapped (::ffff:a.b.c.d), compatible (::a.b.c.d), NAT64 (64:ff9b::/96, 64:ff9b:1::/48): the IPv4 address they carry.
	if (zero(groups, 0, 5) && groups[5] === 0xffff) return ipv4Kind(lastFour(groups));
	if (zero(groups, 0, 6)) return ipv4Kind(lastFour(groups));
	if (groups[0] === 0x64 && groups[1] === 0xff9b && (zero(groups, 2, 6) || groups[2] === 1)) return ipv4Kind(lastFour(groups));
	// 6to4 (2002::/16): the IPv4 address in its second and third groups.
	if (groups[0] === 0x2002) return ipv4Kind(groups[1] * 65536 + groups[2]);
	// Teredo (2001:0::/32): the client's IPv4 address, its bits inverted, in the last two groups.
	if (groups[0] === 0x2001 && groups[1] === 0) return ipv4Kind((lastFour(groups) ^ 0xffffffff) >>> 0);
	if ((groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xffc0) === 0xfec0 || (groups[0] & 0xff00) === 0xff00) return "refused";
	// AWS's metadata service over IPv6.
	if (groups[0] === 0xfd00 && groups[1] === 0x0ec2 && zero(groups, 2, 7) && groups[7] === 0x254) return "refused";
	if ((groups[0] & 0xfe00) === 0xfc00) return "private";
	return "public";
}

/** What an address written as an IP is: undefined for a text that is no IP address. */
export function addressKind(address: string): AddressKind | undefined {
	const bare = address.startsWith("[") && address.endsWith("]") ? address.slice(1, -1) : address;
	const v4 = ipv4Number(bare);
	if (v4 !== undefined) return ipv4Kind(v4);
	const v6 = ipv6Groups(bare);
	return v6 === undefined ? undefined : ipv6Kind(v6);
}

/** Whether an address is the machine's or the LAN's. */
export const isLocal = (kind: AddressKind): boolean => kind === "loopback" || kind === "private";

/** Why a destination is refused: no http(s) address of a host and a path, an address that is refused, a name that does not resolve. */
export type DestinationRefusal = "address" | "forbidden" | "unresolved";

/** A destination judged: the address a request goes to, and whether every address of its host is local. */
export interface Destination {
	url: URL;
	hostname: string;
	pinned: Resolved;
	local: boolean;
}

/**
 * Judges where an address leads: its host, written as an IP or resolved once by `resolve`, each
 * of its addresses judged. Refused when any of them is refused: a name with one allowed address
 * and one refused one may be reached at either.
 */
export async function destinationOf(address: string, resolve: Resolver = systemResolver): Promise<Destination | { refused: DestinationRefusal }> {
	if (!URL.canParse(address)) return { refused: "address" };
	const url = new URL(address);
	if ((url.protocol !== "http:" && url.protocol !== "https:") || url.hostname === "") return { refused: "address" };
	const hostname = url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
	let addresses: Resolved[];
	if (addressKind(hostname) !== undefined) addresses = [{ address: hostname, family: isIPv6(hostname) ? 6 : 4 }];
	else {
		try {
			addresses = await resolve(hostname);
		} catch {
			return { refused: "unresolved" };
		}
		if (addresses.length === 0) return { refused: "unresolved" };
	}
	const kinds = addresses.map((entry) => addressKind(entry.address));
	if (kinds.some((kind) => kind === undefined || kind === "refused")) return { refused: "forbidden" };
	return { url, hostname, pinned: addresses[0], local: kinds.every((kind) => isLocal(kind!)) };
}

/** Whether a key sent to a destination goes in clear over a network that is not the machine's or the LAN's. */
export const keyInClear = (destination: Destination): boolean => destination.url.protocol === "http:" && !destination.local;

/** Whether a header value may be sent: node refuses a value that holds a character a header does not take. */
export function sendableHeader(value: string): boolean {
	try {
		validateHeaderValue("x", value);
		return true;
	} catch {
		return false;
	}
}

/** An answer read whole within its bounds. */
export interface Answer {
	status: number;
	headers: IncomingHttpHeaders;
	body: Buffer;
}

/** Why a request got no answer: none at all (with the code of its cause), none within the time, or more bytes than the bound. */
export type RequestFailure = { failure: "unreachable"; kind: string } | { failure: "slow" } | { failure: "tooLarge" };

/** The code of a failure of the network, or its name: never its message, which may quote the address. */
export function kindOf(error: unknown): string {
	const code = (error as { code?: unknown } | undefined)?.code;
	if (typeof code === "string" && /^[A-Z][A-Z0-9_]*$/.test(code)) return code;
	return error instanceof Error && /^[A-Za-z]+$/.test(error.name) ? error.name : "Error";
}

/**
 * A GET of `path` at a destination judged: sent to the address pinned, the name kept for the Host
 * header and the TLS server name, no redirect followed (the answer is given as it is), its body
 * read up to `maxBytes`, the whole within `timeoutMs`.
 */
export function pinnedRequest(destination: Destination, path: string, headers: Record<string, string>, bounds: { timeoutMs: number; maxBytes: number }): Promise<Answer | RequestFailure> {
	const { url, hostname, pinned } = destination;
	// Every lookup of the connection answers the address judged: the name is never resolved again.
	const lookup = ((_host: string, options: { all?: boolean }, callback: (error: Error | null, address: string | { address: string; family: number }[], family?: number) => void) => {
		if (options?.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
		else callback(null, pinned.address, pinned.family);
	}) as unknown as LookupFunction;
	const request = url.protocol === "https:" ? httpsRequest : httpRequest;
	return new Promise((resolve) => {
		let settled = false;
		const settle = (value: Answer | RequestFailure): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve(value);
		};
		const sent = request({ host: hostname, servername: isIPv4(hostname) || isIPv6(hostname) ? undefined : hostname, port: url.port === "" ? undefined : Number(url.port), path, method: "GET", headers, lookup, agent: false }, (response) => {
			const chunks: Buffer[] = [];
			let length = 0;
			response.on("data", (chunk: Buffer) => {
				length += chunk.length;
				if (length > bounds.maxBytes) {
					settle({ failure: "tooLarge" });
					sent.destroy();
					return;
				}
				chunks.push(chunk);
			});
			response.on("end", () => settle({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
			response.on("error", (error) => settle({ failure: "unreachable", kind: kindOf(error) }));
		});
		const timer = setTimeout(() => {
			settle({ failure: "slow" });
			sent.destroy();
		}, bounds.timeoutMs);
		sent.on("error", (error) => settle({ failure: "unreachable", kind: kindOf(error) }));
		sent.end();
	});
}
