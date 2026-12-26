// What the author wrote on GitHub: an issue made with one of the two forms,
// or a comment on a thread's issue, which is a note in that thread.
import { NETWORKS } from "../publish/sources.js";
import { NETWORK_NAMES } from "../crosspost/names.js";

/** The labels in setup/blygoth-data/.github/ISSUE_TEMPLATE must stay the same as these. */
const TEXT = { "### Note": "fragment", "### Opening text": "thread" };
const AFTER_TEXT = "\n### Also post to\n";
const EMPTY = "_No response_";

const STATES = [[/^publish/i, "publish"], [/^(?:save as )?draft/i, "draft"], [/^withdraw/i, "withdrawn"]];
const stateOf = (words) => STATES.find(([pattern]) => pattern.test(words))?.[1] ?? null;
const tidy = (text) => (text ?? "").replace(/\r\n?/g, "\n").trim();

/** `{ kind, text, networks, top, state, note }`, or null when it was not written with a form. */
export function readForm(body) {
  const source = tidy(body);
  const heading = Object.keys(TEXT).find((line) => source.startsWith(`${line}\n`));
  // The author's text may hold headings too, so its end is looked for from the end.
  const end = source.lastIndexOf(AFTER_TEXT);
  if (!heading || end < 0) return null;
  const answers = {};
  for (const part of source.slice(end).split(/^### /m).slice(1)) {
    const [name, ...lines] = part.split("\n");
    answers[name.trim()] = lines.join("\n").trim().replace(EMPTY, "");
  }
  const ticked = [...source.slice(end).matchAll(/^- \[x\] (.+)$/gim)].map(([, name]) => name.trim());
  return {
    kind: TEXT[heading],
    text: source.slice(heading.length, end).trim().replace(new RegExp(`^${EMPTY}$`), ""),
    networks: NETWORKS.filter((network) => ticked.includes(NETWORK_NAMES[network])),
    top: ticked.includes("Keep at the top"),
    state: stateOf(answers["What to do"] ?? ""),
    note: (answers["What changed"] ?? "").replace(/\s+/g, " ") || null,
  };
}

/** A comment is published, unless its first line is the word `draft` or `withdraw`. */
export function readComment(body) {
  const source = tidy(body);
  const [first, ...rest] = source.split("\n");
  if (/^(?:draft|withdraw)$/i.test(first.trim())) return { state: stateOf(first.trim()), text: rest.join("\n").trim() };
  return { state: "publish", text: source };
}
