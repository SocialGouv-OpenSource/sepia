/**
 * What the egress check reads in the trace of a start. The calls are written as strace 6.8
 * wrote them of real programs, started as the check starts strace: the process, the
 * descriptor, the port of the proxy, the bytes sent and the text of an error are this file's,
 * and so is the place where a call is cut in two. The addresses are ones no machine has, or
 * loopback ones.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { besideTheProxy } from "../scripts/egress-trace.mjs";

/** The port the proxy of the start listens on, on 127.0.0.1. */
const PROXY = 40123;
const lines = (...calls: string[]): string => `${calls.join("\n")}\n`;

describe("what a start reached beside its proxy, read in its trace,", () => {
	it("is every call that names an address of the Internet: a connection over IPv4 and over IPv6, a datagram sent to an address by any of the three calls that send one, reached or not", () => {
		const trace = lines(
			'58    connect(23, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("192.0.2.10")}, 16) = -1 ENETUNREACH (Network is unreachable)',
			'58    connect(23, {sa_family=AF_INET6, sin6_port=htons(443), sin6_flowinfo=htonl(0), inet_pton(AF_INET6, "2001:db8::1", &sin6_addr), sin6_scope_id=0}, 28) = -1 EINPROGRESS (Operation now in progress)',
			'58    connect(24, {sa_family=AF_INET, sin_port=htons(8443), sin_addr=inet_addr("192.0.2.20")}, 16) = 0',
			'58    sendto(25, "x", 1, 0, {sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("192.0.2.53")}, 16) = -1 ENETUNREACH (Network is unreachable)',
			'58    sendmsg(26, {msg_name={sa_family=AF_INET6, sin6_port=htons(53), sin6_flowinfo=htonl(0), inet_pton(AF_INET6, "2001:db8::53", &sin6_addr), sin6_scope_id=0}, msg_namelen=28, msg_iov=[{iov_base="x", iov_len=1}], msg_iovlen=1, msg_controllen=0, msg_flags=0}, 0) = -1 EADDRNOTAVAIL (Cannot assign requested address)',
			'58    sendmmsg(27, [{msg_hdr={msg_name={sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("192.0.2.54")}, msg_namelen=16, msg_iov=[{iov_base="x", iov_len=1}], msg_iovlen=1, msg_controllen=0, msg_flags=0}}, {msg_hdr={msg_name={sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("192.0.2.55")}, msg_namelen=16, msg_iov=[{iov_base="x", iov_len=1}], msg_iovlen=1, msg_controllen=0, msg_flags=0}}], 2, MSG_NOSIGNAL) = -1 ENETUNREACH (Network is unreachable)',
		);
		assert.deepEqual(besideTheProxy(trace, PROXY).attempts, [
			"connect 192.0.2.10:443 (not through the proxy)",
			"connect [2001:db8::1]:443 (not through the proxy)",
			"connect 192.0.2.20:8443 (not through the proxy)",
			"sendto 192.0.2.53:53 (not through the proxy)",
			"sendmsg [2001:db8::53]:53 (not through the proxy)",
			"sendmmsg 192.0.2.54:53 (not through the proxy)",
			"sendmmsg 192.0.2.55:53 (not through the proxy)",
		]);
	});

	it("is a resolver on a loopback address, and any other port of the address the proxy listens on: the proxy alone is no attempt, at its address and its port", () => {
		const trace = lines(
			`66    connect(7, {sa_family=AF_INET, sin_port=htons(${PROXY}), sin_addr=inet_addr("127.0.0.1")}, 16) = -1 EINPROGRESS (Operation now in progress)`,
			`66    connect(8, {sa_family=AF_INET6, sin6_port=htons(${PROXY}), sin6_flowinfo=htonl(0), inet_pton(AF_INET6, "::ffff:127.0.0.1", &sin6_addr), sin6_scope_id=0}, 28) = 0`,
			'66    connect(9, {sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("127.0.0.53")}, 16) = 0',
			`66    connect(10, {sa_family=AF_INET, sin_port=htons(${PROXY + 1}), sin_addr=inet_addr("127.0.0.1")}, 16) = 0`,
			`66    connect(11, {sa_family=AF_INET, sin_port=htons(${PROXY}), sin_addr=inet_addr("127.0.0.2")}, 16) = 0`,
			`66    connect(12, {sa_family=AF_INET6, sin6_port=htons(${PROXY}), sin6_flowinfo=htonl(0), inet_pton(AF_INET6, "::1", &sin6_addr), sin6_scope_id=0}, 28) = -1 ECONNREFUSED (Connection refused)`,
		);
		assert.deepEqual(besideTheProxy(trace, PROXY).attempts, [
			"connect 127.0.0.53:53 (not through the proxy)",
			`connect 127.0.0.1:${PROXY + 1} (not through the proxy)`,
			`connect 127.0.0.2:${PROXY} (not through the proxy)`,
			`connect [::1]:${PROXY} (not through the proxy)`,
		]);
	});

	it("is no send on a socket that is connected already, which names no address, and no call that names a socket of another family", () => {
		const trace = lines(
			'66    sendto(23, "x", 1, MSG_NOSIGNAL, NULL, 0) = 1',
			'66    sendmsg(24, {msg_name=NULL, msg_namelen=0, msg_iov=[{iov_base="x", iov_len=1}], msg_iovlen=1, msg_controllen=0, msg_flags=0}, MSG_NOSIGNAL) = 1',
			'66    sendmmsg(25, [{msg_hdr={msg_name=NULL, msg_namelen=0, msg_iov=[{iov_base="x", iov_len=1}], msg_iovlen=1, msg_controllen=0, msg_flags=0}, msg_len=1}], 1, MSG_NOSIGNAL) = 1',
			'66    sendto(26, [{nlmsg_len=20, nlmsg_type=0x16 /* NLMSG_??? */, nlmsg_flags=NLM_F_REQUEST|0x300, nlmsg_seq=0, nlmsg_pid=0}, "\\x00\\x00\\x00\\x00"], 20, 0, {sa_family=AF_NETLINK, nl_pid=0, nl_groups=00000000}, 12) = 20',
			'66    connect(27, {sa_family=AF_UNSPEC, sa_data="\\0\\0\\0\\0\\0\\0\\0\\0\\0\\0\\0\\0\\0\\0"}, 16) = 0',
			'66    connect(28, {sa_family=AF_UNIX, sun_path="/var/run/nscd/socket"}, 110) = -1 ENOENT (No such file or directory)',
		);
		assert.deepEqual(besideTheProxy(trace, PROXY), { attempts: [], unix: [] });
	});

	it("names the unix sockets a connection reached, each once, by its path or by its abstract name, and counts none: one that was not there reached nothing", () => {
		const trace = lines(
			'70    connect(22, {sa_family=AF_UNIX, sun_path="/run/a daemon/listening.sock"}, 110) = 0',
			'71    connect(22, {sa_family=AF_UNIX, sun_path="/run/a daemon/listening.sock"}, 110) = 0',
			'70    connect(23, {sa_family=AF_UNIX, sun_path=@"an abstract name"}, 19) = 0',
			'70    connect(24, {sa_family=AF_UNIX, sun_path="/run/no-such.sock"}, 110) = -1 ENOENT (No such file or directory)',
			// A path that is written as an address of the Internet: strace puts its quotes behind a backslash.
			'70    connect(25, {sa_family=AF_UNIX, sun_path="{sa_family=AF_INET, sin_port=htons(1), sin_addr=inet_addr(\\"192.0.2.99\\")}"}, 110) = 0',
		);
		assert.deepEqual(besideTheProxy(trace, PROXY), {
			attempts: [],
			unix: ['"/run/a daemon/listening.sock"', '@"an abstract name"', '"{sa_family=AF_INET, sin_port=htons(1), sin_addr=inet_addr(\\"192.0.2.99\\")}"'],
		});
	});

	it("puts back together a call that the output of another process cut in two, and counts one that never returned: a connection still being made when its process was killed", () => {
		const trace = lines(
			'58    connect(22, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("192.0.2.10")}, 16 <unfinished ...>',
			'66    connect(23, {sa_family=AF_UNIX, sun_path="/run/listening.sock"}, 110 <unfinished ...>',
			"58    <... connect resumed>) = -1 ENETUNREACH (Network is unreachable)",
			"66    <... connect resumed>) = 0",
			'70    connect(24, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("192.0.2.30")}, 16 <unfinished ...>',
		);
		assert.deepEqual(besideTheProxy(trace, PROXY), {
			attempts: ["connect 192.0.2.10:443 (not through the proxy)", "connect 192.0.2.30:443 (not through the proxy)"],
			unix: ['"/run/listening.sock"'],
		});
	});

	it("takes the bytes a call sends for bytes, whatever they are written as: strace puts the quotes of a text behind a backslash", () => {
		const trace = lines(
			'58    sendto(3, "{sa_family=AF_INET, sin_port=htons(1), sin_addr=inet_addr(\\"192.0.2.99\\")}", 72, 0, {sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("192.0.2.56")}, 16) = -1 ENETUNREACH (Network is unreachable)',
		);
		assert.deepEqual(besideTheProxy(trace, PROXY).attempts, ["sendto 192.0.2.56:53 (not through the proxy)"]);
	});

	it("counts a sendmmsg of which strace left messages out as an attempt to addresses it does not know: what a trace does not hold is not taken for nothing", () => {
		// What strace writes of two datagrams handed over by one call when it is told to write no message, then one.
		const trace = lines(
			"58    sendmmsg(3, [...], 2, MSG_NOSIGNAL) = 2",
			'58    sendmmsg(3, [{msg_hdr={msg_name={sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("192.0.2.54")}, msg_namelen=16, msg_iov=[{iov_base="x", iov_len=1}], msg_iovlen=1, msg_controllen=0, msg_flags=0}}, ...], 2, MSG_NOSIGNAL) = -1 ENETUNREACH (Network is unreachable)',
		);
		assert.deepEqual(besideTheProxy(trace, PROXY).attempts, [
			"sendmmsg to addresses the trace does not hold (not through the proxy)",
			"sendmmsg 192.0.2.54:53 (not through the proxy)",
			"sendmmsg to addresses the trace does not hold (not through the proxy)",
		]);
		// Every message is there: the pieces of one are cut short, and the bytes of another are written as what strace writes for messages left out.
		const whole = lines(
			'58    sendmmsg(3, [{msg_hdr={msg_name=NULL, msg_namelen=0, msg_iov=[{iov_base="x", iov_len=1}, ...], msg_iovlen=2, msg_controllen=0, msg_flags=0}, msg_len=2}], 1, MSG_NOSIGNAL) = 1',
			'58    sendmmsg(4, [{msg_hdr={msg_name=NULL, msg_namelen=0, msg_iov=[{iov_base="}]}}, ...", iov_len=9}], msg_iovlen=1, msg_controllen=0, msg_flags=0}, msg_len=9}], 1, MSG_NOSIGNAL) = 1',
		);
		assert.deepEqual(besideTheProxy(whole, PROXY).attempts, []);
	});

	it("reads the calls that connect or send, and no other line of a trace", () => {
		const trace = lines(
			'58    bind(22, {sa_family=AF_INET, sin_port=htons(0), sin_addr=inet_addr("192.0.2.10")}, 16) = 0',
			'58    getsockname(22, {sa_family=AF_INET, sin_port=htons(40000), sin_addr=inet_addr("192.0.2.11")}, [16]) = 0',
			"58    +++ exited with 0 +++",
			'strace: a line of its own {sa_family=AF_INET, sin_port=htons(1), sin_addr=inet_addr("192.0.2.12")}',
		);
		assert.deepEqual(besideTheProxy(trace, PROXY), { attempts: [], unix: [] });
	});
});
