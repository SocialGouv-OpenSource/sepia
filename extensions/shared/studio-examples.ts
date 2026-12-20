/** Ordinary, editable component source shared by the gallery and the model's
 * component_help reference. No library or runtime access is required. */
export const readingTime = String.raw`const fr = locale === "fr";
const words = data.words ?? 0;
const rate = state.rate ?? 160;
if (event === "slower") state.rate = Math.max(80, rate - 20);
if (event === "faster") state.rate = Math.min(320, rate + 20);
const speed = state.rate ?? rate;
const seconds = Math.ceil(60 * words / speed);
const time = Math.floor(seconds / 60) + " min " + seconds % 60 + " s";

return h("row", null,
  h("stat", { label: fr ? "À voix haute" : "Reading aloud" }, time),
  h("button", { event: "slower" }, fr ? "Plus lent" : "Slower"),
  h("badge", null, speed, fr ? " mots/min" : " words/min"),
  h("button", { event: "faster" }, fr ? "Plus vite" : "Faster")
);`;

export const topicWheel = String.raw`const fr = locale === "fr";
const topics = (local.topics ?? "").split(/[,\n]/)
  .map(s => s.trim().slice(0, 100)).filter(Boolean);
if (!topics.length) return h("text", null,
  fr ? "Écris un ou plusieurs sujets." : "Enter one or more topics.");

const step = event === "next" ? 1 : event === "back" ? -1 : 0;
const i = ((state.i ?? 0) + topics.length + step) % topics.length;
if (event) state.i = i;
const prompt = (fr ? "Explique-moi " : "Explain ") + topics[i] +
  (fr ? " en partant d’un exemple." : " with an example.");

return h("stack", null,
  h("progress", { label: fr ? "Sujet" : "Topic", value: i + 1, max: topics.length }),
  h("heading", null, topics[i]),
  h("row", null,
    h("button", { event: "back" }, fr ? "Précédent" : "Previous"),
    h("button", { event: "next" }, fr ? "Suivant" : "Next"),
    h("button", { insert: prompt }, fr ? "Expliquer" : "Explain")
  )
);`;

export const listTransform = String.raw`const fr = locale === "fr";
if (selection !== null) {
  return selection.split("\n").map(line => {
    const text = line.trim();
    if (!text) return line;
    const item = text.replace(/^(?:[-*+] |\d+[.)] )(?:\[[xX ]\] )?/, "");
    return (event === "todo" ? "- [ ] " : "• ") + item;
  }).join("\n");
}
return h("row", null,
  h("button", { transform: "todo" }, fr ? "Cases à cocher" : "Checklist"),
  h("button", { transform: "bullets" }, fr ? "Puces" : "Bullets")
);`;
