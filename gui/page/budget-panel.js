// The supervisor owns this session-wide ledger. Neither a worker nor the thread stream
// can change the panel's readings or supply inputs to a decision.
import { api } from "/api.js";
import { $, icon, make, set } from "/dom.js";
import { count, language, onLanguageChange, t } from "/i18n.js";
import { putText } from "/text.js";

const reasons = Object.freeze({
	overflow: "budget.alert.overflow", overrun: "budget.alert.overrun", unknown: "budget.alert.unknown",
	exhausted: "budget.alert.exhausted", unpriced: "budget.alert.unpriced", insufficient: "budget.alert.insufficient",
	near: "budget.alert.near",
});
const unit = dimension => dimension === "tokens" ? "budget.tokens" : "budget.microUsd";
const integer = value => Number.isSafeInteger(value) && value >= 0;
const optional = value => value === null || integer(value);
const amount = value => value === null || (Number.isFinite(value) && value >= 0);
function valid(view) {
	return view?.version === 1 && typeof view.revision === "string" && /^[0-9a-f]{96}$/.test(view.revision)
		&& [view.calls, view.pending, view.uncertain, view.missingCost, view.missingTokens,
			view.committed?.tokens, view.committed?.microUsd, view.held?.tokens, view.held?.microUsd].every(integer)
		&& [view.totalTokens, view.limits?.maxTokens, view.limits?.maxMicroUsd, view.remaining?.tokens, view.remaining?.microUsd].every(optional)
		&& amount(view.providerUsd) && amount(view.estimatedUsd)
		&& (view.forecast === null || (integer(view.forecast?.tokens) && optional(view.forecast.calls) && optional(view.forecast.microUsd)))
		&& Array.isArray(view.alerts) && view.alerts.every(item => ["tokens", "microUsd"].includes(item?.dimension) && Object.hasOwn(reasons, item.reason));
}

// Keep the six places of a limit exact, even at the safe integer boundary.
function dollars(micros) {
	const raw = String(micros).padStart(7, "0");
	const fraction = raw.slice(-6).replace(/0+$/, "");
	return count(Number(raw.slice(0, -6))) + (fraction ? (language() === "fr" ? "," : ".") + fraction : "") + " USD";
}
function reported(value) {
	return value === null ? t("budget.unknown") : value.toLocaleString(language(), { maximumSignificantDigits: 16 }) + " USD";
}
function choiceFor(view, tokens, usd) {
	const change = {};
	if (tokens.length > 16 || usd.length > 20) return;
	if (tokens !== "") {
		if (!/^(0|[1-9]\d*)$/.test(tokens) || !integer(Number(tokens))) return;
		if (view.limits.maxTokens !== null && Number(tokens) >= view.limits.maxTokens) return;
		change.maxTokens = tokens;
	}
	if (usd !== "") {
		const parts = /^(0|[1-9]\d*)(?:[.,](\d{1,6}))?$/.exec(usd);
		if (!parts) return;
		const micros = Number(parts[1] + (parts[2] ?? "").padEnd(6, "0"));
		if (!integer(micros) || (view.limits.maxMicroUsd !== null && micros >= view.limits.maxMicroUsd)) return;
		change.maxMicroUsd = String(micros);
	}
	if (Object.keys(change).length) return Object.freeze({ revision: view.revision, ...change });
}

function limitsOf(view, choice = {}) {
	const tokens = choice.maxTokens ?? view.limits.maxTokens;
	const cost = choice.maxMicroUsd ?? view.limits.maxMicroUsd;
	return t("budget.limits", {
		tokens: tokens === null ? t("budget.unlimited") : count(Number(tokens)),
		cost: cost === null ? t("budget.unlimited") : dollars(Number(cost)),
	});
}

function readings(view) {
	const next = view.forecast;
	const block = make("div");
	const pair = (key, value) => {
		const row = make("div", { class: "budget-row" });
		row.append(make("span", {}, t(key)), make("strong", {}, value));
		block.append(row);
	};
	block.append(make("p", { class: "pnote" }, t("budget.scope")));
	pair("budget.calls", count(view.calls));
	block.append(make("p", {}, t("budget.inFlight", view)));
	pair("budget.tokens", view.totalTokens === null ? t("budget.unknown") : count(view.totalTokens));
	pair("budget.provider", reported(view.providerUsd));
	pair("budget.estimate", reported(view.estimatedUsd));
	if (view.missingTokens || view.missingCost) block.append(make("p", {}, t("budget.missing", view)));
	block.append(make("p", { class: "sect" }, t("budget.current")), make("p", {}, limitsOf(view)));
	for (const dimension of ["tokens", "microUsd"]) {
		const show = dimension === "tokens" ? count : dollars;
		const remaining = view.remaining[dimension];
		const limited = (dimension === "tokens" ? view.limits.maxTokens : view.limits.maxMicroUsd) !== null;
		pair(unit(dimension), remaining === null ? t(limited ? "budget.unknown" : "budget.unlimited") : t("budget.left", { value: show(remaining) }));
		block.append(make("p", {}, t("budget.exposure", { used: show(view.committed[dimension]), held: show(view.held[dimension]) })));
	}
	block.append(make("p", { class: "pnote" }, t("budget.holds")));
	block.append(make("p", { class: "sect" }, t("budget.next")));
	if (next === null) block.append(make("p", {}, t("budget.unavailable")));
	else {
		block.append(make("p", {}, t("budget.reserve", { tokens: next.tokens, cost: next.microUsd === null ? t("budget.unknown") : dollars(next.microUsd) })));
		if (next.calls !== null) block.append(make("p", {}, t("budget.affordable", { count: next.calls })));
	}
	return block;
}

let active;
export function budgetThread(thread) {
	if (active?.thread === thread) return;
	active?.stop();
	const root = $("budget-panel");
	root.replaceChildren();
	set(root, "hidden", thread === undefined);
	active = thread === undefined ? undefined : watch(root, thread);
}
onLanguageChange(() => active?.draw());

function watch(root, thread) {
	const details = make("details", { class: "panel" });
	const summary = make("summary"), title = make("span", { class: "pname" }), badge = make("span", { class: "count" });
	const alert = make("div", { class: "budget-alert", role: "status" });
	const body = make("div", { class: "pbody" }), view = make("div", { class: "budget-view" });
	const help = make("p", { class: "pnote" }), status = make("div", { class: "budget-status", role: "status" });
	const field = name => {
		const label = make("label", { class: "provider-field" }), caption = make("span");
		const input = make("input", { type: "text", class: name, autocomplete: "off" });
		label.append(caption, input);
		return { label, caption, input };
	};
	const tokens = field("budget-tokens"), cost = field("budget-cost");
	const review = make("button", { type: "button", class: "budget-review" });
	const decision = make("div", { class: "budget-decision" });
	const proposed = make("strong"), caution = make("p");
	summary.append(icon("gauge"), title, badge);
	body.append(view, help, tokens.label, cost.label, review, decision, status);
	details.append(summary, body);
	root.append(alert, details);

	let snapshot, choice, confirm, cancel, timer, request;
	let stopped = false, applying = false, message = "";
	let lastAlert = "", lastStatus = "", lastReadings = "";
	function draw() {
		putText(title, t("budget.title"));
		putText(badge, snapshot ? t("budget.callCount", { count: snapshot.calls }) : t("budget.unavailable"));
		const warnings = snapshot?.alerts.map(item => t(unit(item.dimension)) + " · " + t(reasons[item.reason])).join("\n") ?? "";
		if (warnings !== lastAlert) putText(alert, lastAlert = warnings);
		const fingerprint = snapshot ? language() + JSON.stringify(snapshot) : "";
		if (fingerprint !== lastReadings) {
			lastReadings = fingerprint;
			view.replaceChildren(...(snapshot ? [readings(snapshot)] : []));
		}
		putText(help, t("budget.help"));
		putText(tokens.caption, t("budget.tokenInput"));
		putText(cost.caption, t("budget.costInput"));
		for (const field of [tokens, cost]) set(field.input, "disabled", Boolean(choice));
		set(review, "hidden", Boolean(choice));
		set(review, "disabled", !snapshot);
		putText(review, t("budget.review"));
		if (choice) {
			putText(confirm, t("budget.confirm"));
			putText(cancel, t("budget.cancel"));
			set(confirm, "disabled", applying);
			set(cancel, "disabled", applying);
			putText(proposed, limitsOf(snapshot, choice));
			putText(caution, t("budget.irreversible"));
			if (!decision.contains(confirm)) decision.replaceChildren(proposed, caution, cancel, confirm);
		} else decision.replaceChildren();
		const line = message ? t(message) : "";
		if (line !== lastStatus) putText(status, lastStatus = line);
	}

	review.onclick = () => {
		if (stopped || choice || !snapshot) return;
		const proposal = choiceFor(snapshot, tokens.input.value, cost.input.value);
		if (!proposal) { message = "budget.invalid"; draw(); return; }
		choice = proposal;
		message = "";
		cancel = make("button", { type: "button", class: "budget-cancel" });
		confirm = make("button", { type: "button", class: "budget-confirm primary" });
		cancel.onclick = () => {
			if (stopped || applying || choice !== proposal) return;
			choice = undefined; draw(); review.focus();
		};
		confirm.onclick = () => {
			if (stopped || applying || choice !== proposal) return;
			applying = true; message = "budget.saving"; draw();
			clearTimeout(timer);
			// A read already in flight will first check the revision, then submit once.
			if (!request) void round();
		};
		draw(); cancel.focus();
	};

	// Start the next read only after the previous response has settled. A failed
	// write is never repeated. Even a re-selection of this thread gets fresh controls.
	async function round() {
		if (stopped) return;
		const update = applying ? choice : undefined;
		const controller = new AbortController();
		request = controller;
		const timeout = setTimeout(() => controller.abort(), 15000);
		timeout?.unref?.();
		try {
			const data = update ? { thread, action: "set", ...update, confirm: true } : { thread };
			const result = await (await api("budget", data, controller.signal)).json();
			if (stopped) return;
			if (!valid(result)) throw new Error();
			snapshot = result;
			if (update) {
				message = "budget.saved";
				tokens.input.value = ""; cost.input.value = "";
				choice = undefined; applying = false;
			} else if (choice && choice.revision !== result.revision) {
				message = "said.budget.stale";
				choice = undefined; applying = false;
			} else if (message === "budget.readError") message = "";
		} catch (cause) {
			if (stopped) return;
			choice = undefined; applying = false; snapshot = undefined;
			const code = "said." + cause?.code;
			message = !update ? "budget.readError" : code === "said.budget.stale" || code === "said.budget.refused"
				? code : "said.budget.unconfirmed";
		} finally {
			clearTimeout(timeout); request = undefined;
		}
		draw();
		if (applying) void round();
		else {
			timer = setTimeout(round, 2000);
			timer?.unref?.();
		}
	}
	draw();
	void round();
	return { thread, draw, stop() { stopped = true; clearTimeout(timer); request?.abort(); } };
}
