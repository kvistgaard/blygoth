// From a post's Markdown to its published HTML, with the protocol's two
// bracket forms (§10.1): a line `![[id]]` quotes an item, `[[id]]` links to one.
import MarkdownIt from "../vendor/markdown-it.js";
import { resolveUrl } from "../blyg/origin.js";
import { PostError } from "./error.js";
import { CLOSE, OPEN } from "./gaps.js";
import { withoutCode } from "./gap-marks.js";
import { bakesOf, captionOf, escapeHtml, sanitize, textContent } from "./html.js";

const ID = "[0-9a-hjkmnp-tv-z]{26}";
const LABEL = "(?:[ \\t]*\\|((?:(?!\\]\\]).)*))?";
const DIRECTIVE = new RegExp(`^\\s*!\\[\\[(${ID})${LABEL}\\]\\]\\s*$`);
const FIXED_VERSION = new RegExp(`^\\s*!\\[\\[${ID}@v\\d+${LABEL}\\]\\]\\s*$`);
// Code comes first, to be passed over.
const SHOWN = new RegExp(`(?<!\`)(\`+)(?!\`)[^\\n]*?(?<!\`)\\1(?!\`)|!\\[\\[(${ID})${LABEL}\\]\\]`, "g");
const LINK = new RegExp(`\\[\\[(${ID})${LABEL}\\]\\]`, "y");
const AROUND = 32;

export { PostError };

const labelOf = (text) => text?.trim() || null;

function newParser() {
  const parser = new MarkdownIt({ html: false, linkify: true });
  // Only full addresses become links; "index.html" and "e.g.this" stay words.
  parser.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
  // Inline styles would be refused by the pages' own security policy.
  for (const cell of ["th_open", "td_open"]) {
    parser.renderer.rules[cell] = (tokens, index, options, env, self) => {
      const align = /text-align:(\w+)/.exec(tokens[index].attrGet("style") ?? "")?.[1];
      tokens[index].attrs = align ? [["align", align]] : null;
      return self.renderToken(tokens, index, options);
    };
  }
  return parser;
}

/** Whether a line quotes the post `id`. */
export const isQuoteOf = (id, line) => DIRECTIVE.exec(line)?.[1] === id;

/** The notes that are shown in the text, as `{ id, label, index, whole, isAlone }`. In a thread, a line of its own is a quote instead. */
function* shownIn(markdown, kind) {
  for (const { 0: whole, 2: id, 3: label, index } of withoutCode(markdown).matchAll(SHOWN)) {
    if (!id) continue;
    const from = markdown.lastIndexOf("\n", index - 1) + 1;
    const [line, next = ""] = markdown.slice(from).split("\n", 2);
    const isAlone = DIRECTIVE.test(line);
    if (isAlone && kind === "thread") continue;
    if (isAlone && /^ {0,3}>/.test(next)) throw new PostError("Only a thread can quote some words of a post. A note can show a whole note, or link to a post with [[…]]");
    yield { id, label: labelOf(label), index, whole, isAlone: isAlone && !/^[ \t]/.test(line) };
  }
}
export const notesShownIn = (markdown, kind) => [...shownIn(markdown, kind)].map(({ id }) => id);

/** The text of a note in one line, for the words of a link. */
export function wordsOfNote({ id, origin, kind, html }) {
  if (origin) throw new PostError(`${id} is from another blyg. Only a thread can quote it, on a line of its own; a note can link to it with [[…]]`);
  if (kind === "thread") throw new PostError(`${id} is a thread, and only the text of a note can stand here. Link to it with [[…]]`);
  if (html.includes('class="blyg-tk-gen"')) throw new PostError(`${id} has text written with AI, which needs its label. Quote it in a thread, on a line of its own, or link to it with [[…]]`);
  const words = textContent(html) || textContent(html, { describePictures: true }) || "A picture";
  // Two closing brackets would end the link.
  return words.replace(/\n/g, " ").replace(/\](?=\]|$)/g, "] ");
}

/**
 * The text with the words of each note that is shown in it. To others this is
 * a link whose words are those of the note (§10.1), so every client can show it.
 * Where the note has a line of its own, the link is a paragraph of its own.
 */
export function withNotesShown(markdown, { kind, find }) {
  let text = "";
  let from = 0;
  for (const { id, label, index, whole, isAlone } of shownIn(markdown, kind)) {
    text += markdown.slice(from, index);
    if (isAlone && text && !/\n[ \t]*\n$/.test(text)) text += "\n";
    text += `[[${id}|${label ?? wordsOfNote(find(id))}]]`;
    from = index + whole.length;
    if (isAlone && /^[ \t]*\n(?![ \t]*\n)/.test(markdown.slice(from))) text += "\n";
  }
  return text + markdown.slice(from);
}

const LABELLED = new RegExp(`(?<!\`)(\`+)(?!\`)[^\\n]*?(?<!\`)\\1(?!\`)|(?<!!)\\[\\[(${ID})${LABEL}\\]\\]`, "g");

/** The links in published Markdown that stand for a whole note: their words are all of its words. `noteOf(id)` gives the note, or nothing. */
export function* notesIn(content, noteOf) {
  for (const { 0: whole, 2: id, 3: label, index } of withoutCode(content).matchAll(LABELLED)) {
    const note = label && noteOf(id);
    if (note && labelOf(label) === wordsIfShown(note)) yield { id, index, whole };
  }
}

/** The lines of a published thread that quote all of a post, as `{ id, from, to }`. */
export function* wholeQuotesIn(content) {
  const lines = withoutCode(content).split("\n");
  let from = 0;
  for (const [number, line] of lines.entries()) {
    const id = DIRECTIVE.exec(line)?.[1];
    if (id && !/^ {0,3}>/.test(lines[number + 1] ?? "")) yield { id, from, to: from + line.length };
    from += line.length + 1;
  }
}

/** The words that stand for a note, or null for what cannot be shown in a note. */
export function wordsIfShown(note) {
  try {
    return wordsOfNote(note).trim();
  } catch (error) {
    if (error instanceof PostError) return null;
    throw error;
  }
}

const ALONE = /<p><a href="([^"]*)">([^<]*)<\/a><\/p>/g;

/** The HTML with `wholeOf(href, words)` in place of each paragraph that is only a link, where that gives something. */
export const withWholeNotes = (html, wholeOf) => html.replace(ALONE, (link, href, words) => wholeOf(href, words) ?? link);

const plain = newParser();
const parser = newParser();

parser.block.ruler.before("fence", "blyg_directive", (state, line, _end, silent) => {
  // The rule is about whole lines of the source, whatever list or quote they are in.
  const match = DIRECTIVE.exec(state.env.lines[line]);
  if (!match) return false;
  if (silent) return true;
  state.line = line + 1;
  const token = state.push("blyg_directive", "", 0);
  token.map = [line, line + 1];
  token.meta = { id: match[1], label: labelOf(match[2]) };
  return true;
}, { alt: ["paragraph", "reference", "blockquote", "list"] });

// Where a passage that was written by AI begins and ends (§5.7).
parser.block.ruler.before("fence", "blyg_passage", (state, line, _end, silent) => {
  const text = state.src.slice(state.bMarks[line], state.eMarks[line]);
  if (text !== OPEN && text !== CLOSE) return false;
  if (silent) return true;
  state.line = line + 1;
  state.push(text === OPEN ? "blyg_passage_open" : "blyg_passage_close", "", 0).map = [line, line + 1];
  return true;
}, { alt: ["paragraph", "reference", "blockquote", "list"] });

parser.inline.ruler.before("link", "blyg_link", (state, silent) => {
  LINK.lastIndex = state.pos;
  if (state.src[state.pos - 1] === "!") return false; // `![[id]]` within a line is ordinary text
  const match = LINK.exec(state.src);
  if (!match || LINK.lastIndex > state.posMax) return false;
  if (!silent) {
    const token = state.push("blyg_link", "", 0);
    token.meta = { id: match[1], label: labelOf(match[2]), nested: state.linkLevel > 0 };
  }
  state.pos = LINK.lastIndex;
  return true;
});

parser.renderer.rules.blyg_directive = (tokens, index) => tokens[index].content;
parser.renderer.rules.blyg_passage_open = () => '<div class="blyg-tk-gen">\n';
parser.renderer.rules.blyg_passage_close = () => "</div>\n";
parser.renderer.rules.blyg_link = (tokens, index) => {
  const { href, text } = tokens[index].meta;
  return `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;
};

/**
 * Where a directive line is indented so far under a paragraph that Markdown
 * would read it as more of that paragraph, it is still a directive (§10.1).
 */
function parse(markdown) {
  const lines = markdown.split("\n");
  const env = { lines };
  const read = () => parser.parse(lines.join("\n"), env);
  const tokens = read();
  const settled = new Set();
  for (const { type, map } of tokens) {
    if (type !== "fence" && type !== "code_block" && type !== "blyg_directive") continue;
    for (let line = map[0]; line < map[1]; line++) settled.add(line);
  }
  let missed = false;
  lines.forEach((line, index) => {
    if (settled.has(index)) return;
    if (FIXED_VERSION.test(line)) throw new PostError(`${line.trim()}: a quote cannot name a version`);
    if (!DIRECTIVE.test(line)) return;
    lines[index] = line.trim();
    missed = true;
  });
  return { tokens: missed ? read() : tokens, lines };
}

/** The end of the attached blockquote that starts at `index`, or null. */
function selectionAfter(tokens, index) {
  const directive = tokens[index];
  const next = tokens[index + 1];
  if (next?.type !== "blockquote_open" || next.map[0] !== directive.map[1]) return null;
  let last = index + 1;
  while (tokens[last].type !== "blockquote_close" || tokens[last].level !== next.level) last++;
  return { from: index + 1, to: last, map: next.map };
}

function selectorFor(selected, target) {
  const text = textContent(target.html);
  const at = selected ? text.indexOf(selected) : -1;
  if (at < 0) throw new PostError(`The words quoted from ${target.id} are not in it: “${selected.slice(0, 60)}”`);
  const prefix = [...text.slice(0, at)].slice(-AROUND).join("");
  const suffix = [...text.slice(at + selected.length)].slice(0, AROUND).join("");
  return { exact: selected, ...(prefix && { prefix }), ...(suffix && { suffix }) };
}

/** `target` is `{ id, version, origin, html }`; `origin` is null for an item of this blyg. */
function bake(target, label, selector) {
  const attributes = [
    ["class", `blyg-transclusion${selector ? " blyg-partial" : ""}`],
    ["data-blyg-id", target.id], ["data-blyg-version", target.version],
    ...(target.origin ? [["data-blyg-origin", target.origin]] : []),
    ...(label ? [["data-blyg-label", label]] : []),
  ].map(([name, value]) => ` ${name}="${escapeHtml(String(value))}"`).join("");
  const inside = selector
    ? selector.exact.split("\n").map((line) => `<p>${escapeHtml(line)}</p>\n`).join("")
    : target.html;
  return `<blockquote${attributes}>\n${inside.trimEnd()}\n</blockquote>\n`;
}

const DRAFT_MARK = /\[\/?TK\]/;

/**
 * `find(id)` gives what an id stands for, as `{ id, version, origin, html,
 * page, cited }`, or throws a PostError. `passages` is how many passages
 * written by AI are marked in the text.
 */
export function render(markdown, { origin, kind, find, passages = 0 }) {
  const { tokens, lines } = parse(markdown);
  const places = tokens.filter(({ type, level }) => level === 0 && type.startsWith("blyg_passage")).length;
  if (places !== 2 * passages) throw new PostError("A list, a quotation or code goes on across a [TK] or [/TK]. Put the marks around the whole of it");
  const transclusions = [];
  const links = [];

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type === "blyg_directive") {
      if (kind !== "thread") throw new PostError("Only a thread can quote another post; a note can link to it with [[…]]");
      const { id, label } = token.meta;
      const held = find(id);
      const target = held.origin ? { ...held, html: sanitize(held.html, held.origin) } : held;
      const selection = selectionAfter(tokens, index);
      let selector = null;
      if (selection) {
        const quoted = lines.slice(...selection.map).map((line) => line.replace(/^\s+(?=>)/, "")).join("\n");
        selector = selectorFor(textContent(plain.render(quoted)), target);
        tokens.splice(selection.from, selection.to - selection.from + 1);
      }
      token.content = bake(target, label, selector);
      transclusions.push({
        id, version: target.version, ...(target.origin && { origin: target.origin }),
        ...(selector && { selector }), ...(target.cited && { cited: target.cited }),
      });
    } else if (token.type === "inline") {
      for (const child of token.children) {
        if (child.type === "text" && DRAFT_MARK.test(child.content)) throw new PostError("The text still has a [TK] mark in it");
        if (child.type === "blyg_link") {
          const { id, label, nested } = child.meta;
          if (nested) throw new PostError(`The link to ${id} is inside another link`);
          const target = find(id);
          Object.assign(child.meta, { href: target.page, text: label ?? captionOf(target.html, 60) });
          links.push({ id, ...(target.origin && { origin: target.origin }) });
        }
        const [attribute, value] = child.type === "link_open" ? ["href", child.attrGet("href")]
          : child.type === "image" ? ["src", child.attrGet("src")] : [];
        if (attribute && !/^mailto:/i.test(value)) {
          const url = resolveUrl(value, origin);
          if (!url) throw new PostError(`The address ${value} cannot be used on the web`);
          child.attrSet(attribute, url);
        }
      }
    }
  }
  return { html: parser.renderer.render(tokens, parser.options, {}), transclusions, links };
}

/**
 * Does this item contain the item `id` of the same blyg, at any depth, in the
 * versions that were baked into it? `htmlOf(id, version)` finds the HTML of
 * this blyg's own posts.
 */
export async function contains(html, id, htmlOf) {
  for (const bake of bakesOf(html)) {
    if (bake.origin) continue;
    if (bake.id === id) return true;
    // A partial quote shows no quotes of its own, so ask the version it was taken from.
    const inside = bake.partial ? await htmlOf(bake.id, bake.version) : html.slice(bake.innerStart, bake.innerEnd);
    if (await contains(inside, id, htmlOf)) return true;
  }
  return false;
}
