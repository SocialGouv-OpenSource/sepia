/**
 * The closed set of what the GUI's server, and the desktop's proxy in front of it, say to the
 * page: each text a code with named parameters, never the words. The server cannot know the
 * page's language (neither the proxy nor the page's requests hand it anything that tells it):
 * the page draws each code in its own words (`gui/page/said.js`), which
 * `test/gui-said.test.ts` holds to this list, code by code and parameter by parameter.
 *
 * A parameter is text someone else wrote (a path, a name, what pi or the system said), a number,
 * or another said text, drawn in its turn. An error goes to the page as `{ error: <code>, params }`
 * with its status; a field of an answer that holds a text the server makes is a said text
 * (`{ code, params }`).
 */
import { saidIn } from "./page/said.js";
import { useLanguage } from "./page/words.js";

// The texts the server's process draws with the page's words (a block of a running output that is
// no text, bounds.js) are French, as its console is, until the server is given a language of its own.
useLanguage("fr");

/** Every code, with the names of its parameters. */
export const CODES = Object.freeze({
	// Requests (the server's and the proxy's).
	"request.denied": [],
	"request.tooLarge": [],
	"request.json": [],
	"request.jsonRequired": [],
	"request.object": [],
	"request.post": [],
	"request.get": [],
	"request.unreadable": [],
	"address.notFound": [],
	"page.notFound": [],
	"page.unavailable": [],
	"server.stopping": [],
	"server.error": [],
	"key.codeRequired": [],
	"key.spent": [],
	"proxy.address": [],
	"proxy.codeSpent": [],
	"proxy.notReady": [],
	"proxy.unreachable": [],
	"proxy.silent": [],
	"proxy.redirect": [],
	"proxy.refused": ["status"],
	// Commands of a page (protocol.ts).
	"images.invalid": [],
	"images.tooMany": ["max"],
	"images.tooLarge": [],
	"image.invalid": [],
	"image.type": [],
	"image.notBase64": [],
	"image.notOfType": [],
	"command.invalid": [],
	"command.shell": [],
	"command.forbidden": [],
	"command.field": [],
	"prompt.invalid": [],
	"prompt.streaming": [],
	"prompt.slash": [],
	"model.provider": [],
	"model.id": [],
	"thinking.level": [],
	"compact.instructions": ["max"],
	"session.nameInvalid": ["max"],
	"fork.entry": [],
	// Answers to a question (dialogs.ts).
	"answer.invalid": [],
	"answer.notFirst": [],
	"answer.unknownChoice": [],
	"answer.mismatch": [],
	// A thread's pi (child.ts).
	"launch.notAbsolute": [],
	"launch.changed": [],
	"pi.stopped": [],
	"pi.refused": ["detail"],
	"pi.refusedPlain": [],
	"pi.answerTooLarge": [],
	"pi.late": [],
	"pi.silent": [],
	"pi.unprovenSilent": [],
	"pi.unprovenStopped": [],
	"pi.unprovenNoCommands": [],
	"pi.noPermissions": [],
	"pi.stoppedWhileChecking": [],
	"pi.sessionNotHeld": [],
	"pi.forkUnsaid": [],
	"pi.forkOtherFolder": [],
	"thread.ended": [],
	"thread.tooManyCommands": [],
	"thread.unchecked": [],
	"thread.notFound": [],
	"thread.tooManyPages": [],
	"thread.name": ["number"],
	"threads.tooMany": ["max"],
	"pages.tooMany": [],
	"compact.duringRun": [],
	"compact.duringQuestion": [],
	"fork.duringRun": [],
	"fork.duringQuestion": [],
	"fork.duringCompaction": [],
	"fork.withAgents": ["names"],
	"fork.already": [],
	// Sessions (sessions.ts, server.ts).
	"session.invalid": [],
	"session.notFound": [],
	"session.held": [],
	"session.unreadable": [],
	"session.otherFolder": [],
	"session.alreadyOpen": [],
	"session.tooLarge": ["mib"],
	"session.openDuringFork": [],
	"session.heldElsewhere": [],
	"session.heldElsewhereStopped": [],
	"session.deleteWhileOpen": [],
	"session.beingDeleted": [],
	"session.notPrivate": [],
	"sessions.unreadable": [],
	"sessions.notAFolder": [],
	"sessions.wayNotAFolder": ["at"],
	"sessions.wayNotYours": ["at"],
	"sessions.notMade": ["detail"],
	"search.invalid": [],
	"hold.notUnder": [],
	"hold.whatSession": [],
	"hold.whatServer": [],
	"hold.made": ["what", "detail"],
	"hold.notOpened": ["what", "folder", "detail"],
	"hold.notYours": ["what", "folder", "mode"],
	"hold.churn": ["what", "name", "folder"],
	"hold.bind": ["what", "detail"],
	"hold.notSocket": ["path"],
	"hold.noAnswer": ["detail"],
	// Folders (folders.ts).
	"folder.private": [],
	"folder.invalid": [],
	"folder.tooLong": [],
	"folder.missing": [],
	"folder.notAFolder": [],
	"folder.unreadable": [],
	"folder.internal": [],
	"folder.tooWide": [],
	"folder.unknown": [],
	"folder.badName": [],
	"folder.privateName": [],
	"folder.privateForget": [],
	"folder.open": [],
	"folder.noProposal": [],
	"folder.tooManyPins": [],
	"folder.tooManyFolders": [],
	"folder.badRequest": [],
	"folder.gone": [],
	"folder.deletionChanged": [],
	"folder.home": ["home"],
	"folder.privateRootNotTaken": ["detail"],
	"folder.privateNotAFolder": ["path"],
	"folder.privateNotMade": ["detail"],
	"folder.privateNotRemade": ["detail"],
	"folders.notWritten": ["detail"],
	"notice.startRefused": ["start", "why"],
	"notice.fileNotRegular": ["file"],
	"notice.fileTooLarge": ["file", "bytes"],
	"notice.fileHeld": ["file"],
	"notice.fileUnreadable": ["file", "detail"],
	"notice.notJsonSetAside": ["aside"],
	"notice.notJsonKept": ["detail"],
	"notice.otherSchemaSetAside": ["aside"],
	"notice.otherSchemaKept": ["detail"],
	"notice.newer": [],
	"notice.dropped": ["count"],
	"notice.migrationLeft": ["left"],
	"notice.migrationItem": ["path", "why"],
	"notice.pinNotWritten": ["detail"],
	"notice.activityNotWritten": ["detail"],
	// Providers (providers.ts, extensions/shared/discovery.ts, the refresh of a thread: child.ts).
	"provider.invalid": [],
	"provider.address": [],
	"credential.invalid": [],
	"credential.unknown": [],
	"credential.tooMany": ["max"],
	"credential.unsendable": [],
	"destination.forbidden": [],
	"destination.unresolved": [],
	"destination.keyInClear": [],
	"discovery.unreachable": ["endpoint", "kind"],
	"discovery.slow": ["endpoint", "seconds"],
	"discovery.tooLarge": ["endpoint", "mib"],
	"discovery.redirect": ["endpoint"],
	"discovery.redirectTo": ["endpoint", "to"],
	"discovery.status": ["endpoint", "status"],
	"discovery.notJson": ["endpoint"],
	"providers.badId": [],
	"providers.badDefinition": [],
	"providers.badKey": [],
	"providers.keySource": [],
	"providers.unreadable": [],
	"providers.comments": [],
	"providers.conflict": [],
	"providers.unknownProvider": [],
	"providers.locked": [],
	"providers.authUnreadable": [],
	"providers.writeFailed": [],
	"providers.definitionWithoutKey": [],
	"providers.subscriptionToken": [],
	"models.refreshNoCommand": [],
	"models.refreshFailed": [],
	"models.refreshLate": [],
	"models.refreshEnded": [],
	// A deletion of a session « Sans dossier » (private-removal.ts).
	"removal.notPrivate": [],
	"removal.stopped": ["reason", "left"],
	"removal.whyRootNotAFolder": ["detail"],
	"removal.whyRootOtherUser": [],
	"removal.whyPrivateNotAFolder": ["detail"],
	"removal.whyMountsUnreadable": [],
	"removal.whyMountInside": ["mount"],
	"removal.whyReplaced": [],
	"removal.whyNotRemoved": ["detail"],
	"removal.whyTooDeep": ["most"],
	"removal.whyFolderUnreadable": ["detail"],
	"removal.whyTooMany": ["most"],
	"removal.whyEnding": [],
	"removal.whyEntryNotOpened": ["detail"],
	"removal.whyEntryNotRemoved": ["detail"],
	"removal.whyMount": [],
	"removal.whyFolderNotRemoved": ["detail"],
	"removal.whySessionsNotAFolder": ["detail"],
	"removal.whySessionsOtherUser": [],
	"removal.whySessionNotRegular": [],
	"removal.whySessionNotRemoved": ["detail"],
	"removal.leftNothing": ["where"],
	"removal.leftReplaced": ["where"],
	"removal.leftWithAdded": ["where"],
	"removal.leftPartial": ["name", "where"],
	"removal.leftSession": ["name"],
	"removal.leftFile": ["name"],
} as const);

export type Code = keyof typeof CODES;
/** A said text's parameter: text someone else wrote, a number, a list, or another said text. */
export type Param = string | number | Said | readonly (string | Said)[];
export type Said = { code: string; params: Record<string, Param> };
type ParamsOf<C extends Code> = { [K in (typeof CODES)[C][number]]: Param };
/** The parameters of a code, as its call takes them: none for a code that has none. */
export type ParamsArg<C extends Code> = (typeof CODES)[C]["length"] extends 0 ? [] : [ParamsOf<C>];

/** A said text. */
export function said<C extends Code>(code: C, ...params: ParamsArg<C>): Said {
	return { code, params: (params[0] ?? {}) as Record<string, Param> };
}

/** What a said text reads in French, as a French page draws it (`saidIn` of `gui/page/said.js`): for the server's console alone. */
export const french = (value: Said | string): string => saidIn("fr", value);

/** What an error says, as a parameter of another said text: a GuiError's said text, else the system's code or message as it is. */
export function detailOf(error: unknown): Param {
	if (error !== null && typeof error === "object" && "said" in error) return (error as { said: Said }).said;
	const code = (error as NodeJS.ErrnoException | undefined)?.code;
	if (typeof code === "string") return code;
	return error instanceof Error ? error.message : String(error);
}
