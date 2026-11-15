/** How strace is started for a start of the egress check: the options in front of `-o FILE PROGRAM`. */
export const TRACED: string[];
/** What a trace holds beside the proxy of its start, which listens on 127.0.0.1 at `proxyPort`: the attempts, one line a call and an address, and the unix sockets a `connect` reached. */
export function besideTheProxy(trace: string, proxyPort: number): { attempts: string[]; unix: string[] };
