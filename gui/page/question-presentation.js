import { questionPresentation, matchesQuestion } from "../../extensions/shared/question-presentation.ts";
import { render } from "../../extensions/shared/presentation.ts";
import { printable, oneItem } from "../../extensions/shared/visible.ts";
import { language } from "/words.js";

/** Only this queued question's reserved presentation may replace owned words. */
export function questionWords(request) {
	const view = questionPresentation(request.sepiaPresentation);
	if (view === undefined || !matchesQuestion(request, view)) return undefined;
	const shown = value => printable(render(language(), value));
	const taken = new Set();
	const options = view.options.map((option, index) => {
		let label = oneItem(render(language(), option.text));
		while (taken.has(label)) label = `${label} (${index + 1})`;
		taken.add(label); return label;
	});
	return { title: shown(view.title), head: shown(view.head), foot: shown(view.foot), message: view.message === undefined ? undefined : shown(view.message), placeholder: view.placeholder === undefined ? undefined : shown(view.placeholder), options };
}
