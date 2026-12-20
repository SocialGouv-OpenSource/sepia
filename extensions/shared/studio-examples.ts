/** Ordinary, editable component source shared by the gallery and the model's
 * component_help reference. No library or runtime access is required. */
export const readingTime = String.raw`const fr = locale === "fr";
const words = data.words ?? 0;
if (event === "rate") state.rate = value;
if (event === "silent") state.silent = value;
const speed = state.silent ? 250 : state.rate ?? 160;
const seconds = Math.ceil(60 * words / speed);
const time = Math.floor(seconds / 60) + " min " + seconds % 60 + " s";

return h("row", null,
  h("stat", { label: fr ? "Durée" : "Duration", look: { icon: "clock", surface: "tinted" } }, time),
  !state.silent && h("slider", { key: "rate", label: fr ? "Mots/min" : "Words/min",
    min: 80, max: 320, initial: speed }),
  state.silent && h("badge", null, speed, fr ? " mots/min" : " words/min"),
  h("check", { key: "silent", label: fr ? "Lecture silencieuse" : "Silent reading", initial: !!state.silent })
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
  h("heading", { look: { size: "large", font: "serif", icon: "message" } }, topics[i]),
  h("row", null,
    h("button", { event: "back" }, fr ? "Précédent" : "Previous"),
    h("button", { event: "next" }, fr ? "Suivant" : "Next"),
    h("button", { insert: prompt, look: { emphasis: "primary" } }, fr ? "Expliquer" : "Explain")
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
