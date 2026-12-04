/** Closed semantic identifiers produced by bash-analysis, never parsed from a reason. */
import { text, type Text } from "../shared/presentation.ts";
export const OPAQUE = {
	"here-document": "reason.opaque.heredoc",
	"redirection": "reason.opaque.redirection",
	"brace expansion": "reason.opaque.brace",
	"escape in a string": "reason.opaque.escape",
	"trailing backslash": "reason.opaque.backslash",
	"line continuation": "reason.opaque.continuation",
	"command substitution": "reason.opaque.command",
	"variable expansion": "reason.opaque.variable",
	"translated string": "reason.opaque.translated",
	"grouping": "reason.opaque.group",
	"process substitution": "reason.opaque.process",
	"named descriptor": "reason.opaque.descriptor",
	"background job": "reason.opaque.background",
	"tilde expansion": "reason.opaque.tilde",
	"unterminated quote": "reason.opaque.quote",
} as const;
export type Opaque = keyof typeof OPAQUE;
export const opaqueReason = (kind: Opaque): Text => text(OPAQUE[kind]);
