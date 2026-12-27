// What the author asks for. A line such as `max words: 80` is a rule that
// blygoth checks itself; every other line is for the assistant and, afterwards,
// for a person to judge.
import { marksIn } from "../publish/marks.js";
import { addressesIn, wordsOf } from "../publish/markdown.js";

const listOf = (value) => value.split(",").map((part) => part.trim().replace(/^(["'“])(.*)["'”]$/, "$2")).filter(Boolean);
const count = (value) => (/^\d+$/.test(value) ? Number(value) : undefined);
const RULES = {
  "max words": count,
  "min words": count,
  never: listOf,
  "must include": listOf,
  links: (value) => (/^none$/i.test(value) ? [] : value.split(/[\s,]+/).filter(Boolean)),
  source: listOf,
};
const RULE = new RegExp(`^(${Object.keys(RULES).join("|")})\\s*:\\s*(.+)$`, "i");

/** `{ rules, free }`: the lines that can be checked, by name, and the others in order. */
export function parseInstruction(text) {
  const rules = {};
  const free = [];
  for (const raw of text.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trim();
    if (!line || /^#{1,6}\s/.test(line)) continue;
    const [, name, value] = RULE.exec(line) ?? [];
    const key = name?.toLowerCase();
    const read = key && RULES[key](value.trim());
    // A rule that cannot be read is not dropped: it is judged like any other line.
    if (read === undefined) free.push(line);
    else rules[key] = Array.isArray(read) && key !== "links" ? [...rules[key] ?? [], ...read] : read;
  }
  return { rules, free };
}

/** The standing rules and the request together. Where only one can hold, the request wins. */
export function combine(standing, request) {
  const rules = { ...standing.rules, ...request.rules };
  for (const key of ["never", "must include"]) {
    const all = [...new Set([...standing.rules[key] ?? [], ...request.rules[key] ?? []])];
    if (all.length) rules[key] = all;
  }
  return { rules, free: [...new Set([...standing.free, ...request.free])] };
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
const countWords = (text) => [...segmenter.segment(text)].filter((part) => part.isWordLike).length;
const even = (text) => text.normalize("NFC").replace(/[“”„«»]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").toLowerCase();
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole words only, so that "art" is not found in "start"; a sign is found anywhere. */
function holds(text, wanted) {
  const [start, end] = [/^[\p{L}\p{N}]/u.test(wanted) ? "(?<![\\p{L}\\p{N}])" : "", /[\p{L}\p{N}]$/u.test(wanted) ? "(?![\\p{L}\\p{N}])" : ""];
  return new RegExp(start + escaped(even(wanted)) + end, "u").test(even(text));
}

const QUOTED = /"([^"]+)"/g;
const LINKED = /\[\[\s*([^\]|]+?)\s*(?:\|[^\]]*)?\]\]/g;
const plainAddress = (address) => address.replace(/\/$/, "");

/**
 * What code can say about a passage: a list of `{ rule, ok, found }`. `given`
 * is everything the assistant was shown, as one text.
 */
export function check(passage, { rules, given, isBlock }) {
  const words = wordsOf(passage);
  const number = countWords(words);
  const results = [];
  const add = (rule, ok, found = "") => results.push({ rule, ok, found });

  add("There is a text", words !== "");
  if (rules["max words"] !== undefined) add(`max words: ${rules["max words"]}`, number <= rules["max words"], `${number} words`);
  if (rules["min words"] !== undefined) add(`min words: ${rules["min words"]}`, number >= rules["min words"], `${number} words`);
  for (const wanted of rules.never ?? []) add(`never: ${wanted}`, !holds(words, wanted));
  for (const wanted of rules["must include"] ?? []) add(`must include: ${wanted}`, holds(words, wanted));

  const { links, pictures } = addressesIn(passage);
  const allowed = rules.links?.map(plainAddress);
  const strange = [
    ...links.filter((link) => (allowed ? !allowed.includes(plainAddress(link)) : !given.includes(plainAddress(link)))),
    ...[...passage.matchAll(LINKED)].filter(([, name]) => (allowed ? !allowed.includes(name) : !given.includes(`[[${name}`))).map(([whole]) => whole),
  ];
  add(!allowed ? "Links only to addresses it was given" : allowed.length ? `links: ${rules.links.join(" ")}` : "links: none", !strange.length, strange.join(", "));

  const known = even(given);
  const invented = [...even(words).matchAll(QUOTED)].map(([, quote]) => quote.replace(/[.,;:!?…]+$/, "").trim())
    .filter((quote) => countWords(quote) > 3 && !known.includes(quote));
  add("Quotations are word for word in what it was given", !invented.length, invented.map((quote) => `“${quote}”`).join(", "));
  add("No pictures, quoted posts or marks", !pictures.length && !/^\s*!\[\[/m.test(passage) && !marksIn(passage).length && !/\[\/?TK\]|\[=\]/.test(passage));
  if (!isBlock) add("One paragraph, because the marks are inside a line", !/\n/.test(passage));
  return results;
}
