import { validMessageRef, type MessageRef } from "../shared/ultracode-messages.ts";
/**
 * Team mailbox: how agents of one session talk to each other.
 *
 * A team is a directory shared by the lead session and every agent it starts:
 *
 *   <team>/members/<name>.json     who is on the team and what they are doing
 *   <team>/inbox/<name>/<id>.json  messages waiting for <name>
 *   <team>/read/<name>/<id>.json   messages <name> has taken
 *
 * Files are the transport because each agent is its own process. A message is written under
 * a temporary name and renamed into place, so a reader never sees half of one.
 */

import { LEAD_AGENT_NAME } from "../shared/env.ts";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, type FSWatcher, watch, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { readRegularBytes } from "../shared/regular-file.ts";
import { isPlainEntry } from "../shared/data-root.ts";

export const BROADCAST = "*";

export interface TeamMessage {
	id: string;
	from: string;
	to: string;
	body: string;
	sentAt: number;
 durable?: MessageRef;
}

export type MemberStatus = "running" | "idle" | "failed" | "stopped";

export interface TeamMember {
	name: string;
	/** Agent definition the member runs, or "lead" for the session the user talks to. */
	agent: string;
	task: string;
	status: MemberStatus;
	parent?: string;
	model?: string;
	/** Public name and private lease reference, never account fingerprints. */
	profile?: string;
	grantLease?: string;
	startedAt: number;
	updatedAt: number;
}

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;

/** Member names become file names, so they are restricted to a safe alphabet. */
export function isValidMemberName(name: string): boolean {
	return NAME_PATTERN.test(name) && isPlainEntry(name);
}

function requireValidName(name: string): void {
	if (!isValidMemberName(name)) {
		throw new Error(`Invalid agent name "${name}": use letters, digits, "-" and "_", at most 40 characters`);
	}
}

export function createTeamDir(): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), "sepia-team-"));
	mkdirSync(path.join(dir, "members"));
	mkdirSync(path.join(dir, "inbox"));
	return dir;
}

/**
 * Whether a folder of the team is one: every agent of the team may write there, and a link in
 * the place of a folder would send whoever reads or writes it to a place of the planter's
 * choosing.
 */
function isOwnFolder(teamDir: string, ...below: string[]): boolean {
	let current = teamDir;
	for (const part of below) {
		current = path.join(current, part);
		try {
			if (!lstatSync(current).isDirectory()) return false;
		} catch {
			return false;
		}
	}
	return true;
}

const MAX_TEAM_RECORD_BYTES = 1024 * 1024;

type TeamRecord = TeamMember | TeamMessage;

function requireRecordSize(bytes: number): void {
	if (bytes > MAX_TEAM_RECORD_BYTES) {
		throw new Error(`Team record exceeds ${MAX_TEAM_RECORD_BYTES} bytes of UTF-8 JSON`);
	}
}

function encodeRecord(value: TeamRecord): string {
	const json = JSON.stringify(value);
	requireRecordSize(Buffer.byteLength(json, "utf8"));
	return json;
}

function writeJsonAtomically(file: string, json: string): void {
	mkdirSync(path.dirname(file), { recursive: true });
	const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
	writeFileSync(temporary, json, { encoding: "utf8", mode: 0o600 });
	renameSync(temporary, file);
}

type RecordRead<T> = { value: T; oversized?: never } | { value?: never; oversized: true };

function readJson<T>(file: string): RecordRead<T> | undefined {
	// Read the opened regular file without following links or parsing a truncated record.
	const read = readRegularBytes(file, MAX_TEAM_RECORD_BYTES, { follow: false });
	if (!("bytes" in read)) return "problem" in read && read.problem === "too large" ? { oversized: true } : undefined;
	try {
		return { value: JSON.parse(read.bytes.toString("utf8")) as T };
	} catch {
		return undefined;
	}
}

export function writeMember(teamDir: string, member: TeamMember): void {
	requireValidName(member.name);
	writeJsonAtomically(path.join(teamDir, "members", `${member.name}.json`), encodeRecord(member));
}

function isMember(value: unknown): value is TeamMember {
	if (typeof value !== "object" || value === null) return false;
	const member = value as Record<string, unknown>;
	return typeof member.name === "string" && typeof member.agent === "string" && typeof member.task === "string"
		&& (member.status === "running" || member.status === "idle" || member.status === "failed" || member.status === "stopped")
		&& typeof member.startedAt === "number" && Number.isFinite(member.startedAt)
		&& typeof member.updatedAt === "number" && Number.isFinite(member.updatedAt)
		&& (member.parent === undefined || typeof member.parent === "string")
		&& (member.model === undefined || typeof member.model === "string")
		&& (member.profile === undefined || typeof member.profile === "string")
		&& (member.grantLease === undefined || typeof member.grantLease === "string");
}

/** A malformed or oversized member record still reserves its filename. */
export function memberNameTaken(teamDir: string, name: string): boolean {
	requireValidName(name);
	return lstatSync(path.join(teamDir, "members", `${name}.json`), { throwIfNoEntry: false }) !== undefined;
}

export function readMember(teamDir: string, name: string): TeamMember | undefined {
	if (!isValidMemberName(name)) return undefined;
	const member = readJson<unknown>(path.join(teamDir, "members", `${name}.json`))?.value;
	return isMember(member) && member.name === name ? member : undefined;
}

export function listMembers(teamDir: string): TeamMember[] {
	let files: string[];
	try {
		files = readdirSync(path.join(teamDir, "members"));
	} catch {
		return [];
	}
	// A member is the one its file is named after: the files are in a folder every agent of
	// the team may write to, and a name read from one would be a path of that agent's choosing.
	return files
		.filter((file) => file.endsWith(".json") && !file.startsWith("."))
		.map((file) => readMember(teamDir, file.slice(0, -5)))
		.filter((member) => member !== undefined)
		.sort((a, b) => a.startedAt - b.startedAt || a.name.localeCompare(b.name));
}

let messageSequence = 0;

/**
 * An id whose text order is the send order, because an inbox is read by sorting file names.
 * Wall-clock microseconds order messages across processes; the sequence number orders the
 * messages one process sends within the same microsecond, where the clock cannot.
 */
export function messageId(micros: number, pid: number, sequence: number, unique: string): string {
	return [String(micros).padStart(17, "0"), String(pid).padStart(8, "0"), String(sequence).padStart(8, "0"), unique].join("-");
}

function nextMessageId(): string {
	const micros = Math.floor((performance.timeOrigin + performance.now()) * 1000);
	return messageId(micros, process.pid, ++messageSequence, randomUUID());
}

const isReachable = (member: TeamMember): boolean => member.status === "running" || member.status === "idle";

/** The identities authorized before an asynchronous check, never a request to enumerate again. */
export interface RecipientIdentity { name: string; grantLease?: string; }
export class RecipientsChanged extends Error {
 constructor() { super("Team recipients changed before publication"); }
}
function checkedRecipients(teamDir: string, from: string, to: string, expected: readonly RecipientIdentity[]): string[] {
 const seen = new Set<string>();
 if (to !== BROADCAST && (expected.length !== 1 || expected[0].name !== to)) throw new RecipientsChanged();
 for (const identity of expected) {
  requireValidName(identity.name);
  const member = readMember(teamDir, identity.name);
  if (identity.name === from || seen.has(identity.name) || !member || !isReachable(member) || member.grantLease !== identity.grantLease) throw new RecipientsChanged();
  if (identity.name === LEAD_AGENT_NAME ? identity.grantLease !== undefined || member.agent !== LEAD_AGENT_NAME : typeof identity.grantLease !== "string") throw new RecipientsChanged();
  seen.add(identity.name);
 }
 return [...seen];
}

/**
 * Deliver a message to one member, or to everyone but the sender with `to: "*"`.
 * Returns the messages written. Throws when the recipient is not on the team or has ended:
 * nobody would ever read the message.
 */
export function sendMessage(teamDir: string, from: string, to: string, body: string, expected?: readonly RecipientIdentity[], durable?: MessageRef): TeamMessage[] {
	requireValidName(from);
 if (durable !== undefined && !validMessageRef(durable)) throw new Error("Invalid durable message reference");
	let recipients: string[];
	if (expected !== undefined) {
		recipients = checkedRecipients(teamDir, from, to, expected);
	} else if (to === BROADCAST) {
		recipients = listMembers(teamDir)
			.filter((member) => member.name !== from && isReachable(member))
			.map((member) => member.name);
	} else {
		requireValidName(to);
		const member = readMember(teamDir, to);
		if (!member) {
			const known = listMembers(teamDir).map((candidate) => candidate.name);
			throw new Error(`No agent named "${to}" on this team. Members: ${known.join(", ") || "none"}`);
		}
		if (!isReachable(member)) throw new Error(`Agent "${to}" has ended (${member.status}) and cannot receive messages`);
		recipients = [to];
	}
	const sentAt = Date.now();
	if (recipients.length === 0) return [];
	const encodedBody = JSON.stringify(body);
	const bodyBytes = Buffer.byteLength(encodedBody, "utf8");
	// Keep one copy of the encoded body and validate every envelope before publishing any of them.
	const records = recipients.map((to) => {
		const envelope = { id: nextMessageId(), from, to, sentAt, ...(durable ? { durable } : {}) };
		const prefix = `${JSON.stringify(envelope).slice(0, -1)},"body":`;
		requireRecordSize(Buffer.byteLength(prefix, "utf8") + bodyBytes + 1);
		return { envelope, prefix };
	});
	return records.map(({ envelope, prefix }) => {
		const { to: recipient, id } = envelope;
		mkdirSync(path.join(teamDir, "inbox", recipient), { recursive: true });
		if (!isOwnFolder(teamDir, "inbox", recipient)) throw new Error(`The inbox of "${recipient}" is not a folder of this team: nothing was written`);
		writeJsonAtomically(path.join(teamDir, "inbox", recipient, `${id}.json`), `${prefix}${encodedBody}}`);
		return { ...envelope, body };
	});
}

/** Take every waiting message for `name`, oldest first. Taken messages move to `read/`. */
export function takeMessages(teamDir: string, name: string): TeamMessage[] {
	requireValidName(name);
	const inbox = path.join(teamDir, "inbox", name);
	if (!isOwnFolder(teamDir, "inbox", name)) return [];
	let files: string[];
	try {
		files = readdirSync(inbox);
	} catch {
		return [];
	}
	const taken: TeamMessage[] = [];
	const archive = path.join(teamDir, "read", name);
	for (const file of files.filter((entry) => entry.endsWith(".json") && !entry.startsWith(".")).sort()) {
		const source = path.join(inbox, file);
		const record = readJson<unknown>(source);
		if (record === undefined) continue;
		mkdirSync(archive, { recursive: true });
		if (!isOwnFolder(teamDir, "read", name)) continue;
		try {
			renameSync(source, path.join(archive, file));
		} catch {
			// Another reader of the same inbox took it first.
			continue;
		}
		// What any agent of the team may have written there is a message only if it is one, for this reader: anything else is put aside unread.
		const message = record.value;
		if (isMessage(message) && message.to === name) taken.push(message);
	}
	return taken;
}

function isMessage(value: unknown): value is TeamMessage {
	if (typeof value !== "object" || value === null) return false;
	const message = value as Record<string, unknown>;
	return typeof message.id === "string" && typeof message.from === "string" && typeof message.to === "string" && typeof message.body === "string" && typeof message.sentAt === "number" && (message.durable === undefined || validMessageRef(message.durable));
}

/**
 * Call `onMessages` whenever messages arrive for `name`. Uses a directory watch and a slow
 * poll, since watches are not reliable on every filesystem. Returns a function that stops it.
 */
export function watchInbox(
	teamDir: string,
	name: string,
	onMessages: (messages: TeamMessage[]) => void,
	pollMs = 1500,
): () => void {
	requireValidName(name);
	const inbox = path.join(teamDir, "inbox", name);
	mkdirSync(inbox, { recursive: true });
	const check = () => {
		const messages = takeMessages(teamDir, name);
		if (messages.length > 0) onMessages(messages);
	};
	let watcher: FSWatcher | undefined;
	try {
		watcher = watch(inbox, check);
		watcher.on("error", () => watcher?.close());
	} catch {
		watcher = undefined;
	}
	const timer = setInterval(check, pollMs);
	timer.unref();
	check();
	return () => {
		clearInterval(timer);
		watcher?.close();
	};
}
