// Gaps for an AI to fill: `[TK] what is wanted, with [[posts]] to draw on
// [/TK]` on lines of its own. A filled gap holds the text as well, after a sign
// that may say who wrote it and when: `[= model, time]`. The marks and what was
// asked for are never published (§5.7).
import { pageOf } from "../blyg/item.js";
import { PostError } from "./error.js";
import { bakesOf, captionOf, escapeHtml, listed, shortened } from "./html.js";

// Lines that nobody types, to keep the place of a passage until the HTML is made.
export const OPEN = "\uE004";
export const CLOSE = "\uE005";
const GAP = /^\[TK\]((?:(?!^\[TK\])[\s\S])*?)\[\/TK\][ \t]*$/gm;
const ANSWER = /\[=[ \t]*([^\]\n]*)\]/;
const SOURCE = /\[\[([0-9a-hjkmnp-tv-z]{26})(?:[ \t]*\|[^\]\n]*)?\]\]/g;

/** Whether a passage is only pictures. The label is for text, and so is what the protocol asks (§5.7: "prose"). */
const isPictures = (passage) => !passage.replace(/!\[(?:[^\]\\]|\\.)*\]\([^)\n]*\)/g, "").trim();

/** The text with its code blocks blanked out: marks in code are only shown, not meant. */
function withoutCode(text) {
  let fence = null;
  return text.split("\n").map((line) => {
    const [, mark, rest] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    const isCode = fence || (mark && !(mark[0] === "`" && rest.includes("`")));
    if (!fence && isCode) fence = mark;
    else if (fence && mark?.[0] === fence[0] && mark.length >= fence.length && !rest.trim()) fence = null;
    return isCode ? " ".repeat(line.length) : line;
  }).join("\n");
}

function signatureOf(written) {
  const [model, time, ...more] = written.split(",").map((part) => part.trim());
  if (!written.trim()) return {};
  if (more.length || !model || (time !== undefined && Number.isNaN(Date.parse(time)))) {
    throw new PostError(`“[= ${written}]” should name the AI model and the time, such as [= claude-opus-5-6, 2026-12-28T09:00:00Z]`);
  }
  return { model, ...(time && { at: new Date(time).toISOString().replace(/\.\d+Z$/, "Z") }) };
}

/**
 * The text for publishing, with OPEN and CLOSE around each written passage, and the
 * `passages` in order: `{ sources, model, at }`, where `sources` are the ids of
 * the posts that were named.
 */
export function fillGaps(source) {
  if (source.includes(OPEN) || source.includes(CLOSE)) throw new PostError("The text has characters in it that are not text");
  const passages = [];
  let text = "";
  let from = 0;
  for (const { 0: whole, 1: shown, index } of withoutCode(source).matchAll(GAP)) {
    const start = index + "[TK]".length;
    const answer = ANSWER.exec(shown);
    const asked = source.slice(start, start + (answer?.index ?? shown.length)).trim();
    const passage = answer && source.slice(start + answer.index + answer[0].length, start + shown.length).trim();
    if (!passage) throw new PostError(`A gap is not filled yet: “${shortened(asked.replace(/\s+/g, " "), 60)}”`);
    if (/^\s*!\[\[/m.test(passage)) throw new PostError("A quote of another post cannot be inside [TK] and [/TK]. Put it before or after them");
    const signature = signatureOf(answer[1]);
    const drawn = isPictures(passage);
    if (!drawn) passages.push({ sources: [...new Set([...asked.matchAll(SOURCE)].map((match) => match[1]))], ...signature });
    text += `${source.slice(from, index).trimEnd()}\n\n${drawn ? passage : `${OPEN}\n${passage}\n${CLOSE}`}\n\n`;
    from = index + whole.length;
    from += /^\s*?(?:\n[ \t]*)*(?=\S|$)/.exec(source.slice(from))[0].replace(/[ \t]+$/, "").length;
  }
  return { text: (text + source.slice(from)).trim(), passages };
}

export const withoutPlaces = (text) => text.replaceAll(`${OPEN}\n`, "").replaceAll(`\n${CLOSE}`, "");

const PASSAGE = /<div class="blyg-tk-gen">[\s\S]*?(?=<\/div>)/g;

/**
 * Gives a function that puts a line into each passage of a post's HTML, to tell
 * readers that AI wrote it and from which posts. The line is not in the post's
 * own files: those say it in `generated`.
 */
export function labeller(documents) {
  function linkTo({ id, origin, cited }) {
    if (origin) return `<a href="${escapeHtml(cited?.url ?? new URL(`items/${id}.json`, origin).href)}">${escapeHtml(shortened(cited?.excerpt || new URL(origin).host, 60))}</a>`;
    const doc = documents.get(id);
    if (!doc || doc.kind === "withdrawn") return "a withdrawn post";
    return `<a href="${escapeHtml(pageOf(doc))}">${escapeHtml(captionOf(doc.content_html, 60) || "a picture")}</a>`;
  }
  const label = (sources = []) =>
    `<p class="ai-label">Written with AI${sources.length ? ` from ${listed(sources.map(linkTo))}` : ""}, as stated by the author</p>\n`;

  return function withLabels(html, generated = []) {
    const passages = [...generated];
    const own = (part) => part.replace(PASSAGE, (inside) => inside + label(passages.shift()?.sources));
    let out = "";
    let from = 0;
    for (const { start, innerStart, innerEnd, end, id, version, origin, partial } of bakesOf(html)) {
      const doc = !origin && !partial ? documents.get(id) : null;
      // What a quoted post says of its passages holds for the version that is quoted.
      const inside = withLabels(html.slice(innerStart, innerEnd), doc?.version === version ? doc.generated : []);
      out += own(html.slice(from, start)) + html.slice(start, innerStart) + inside + html.slice(innerEnd, end);
      from = end;
    }
    return out + own(html.slice(from));
  };
}
