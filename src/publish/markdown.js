// From a post's Markdown to its published HTML, with the protocol's two
// bracket forms (§10.1): a line `![[id]]` quotes an item, `[[id]]` links to one.
import MarkdownIt from "../vendor/markdown-it.js";
import { resolveUrl } from "../blyg/origin.js";
import { PostError } from "./error.js";
import { bakesOf, captionOf, escapeHtml, sanitize, textContent } from "./html.js";
import { BLOCK, discloseIn } from "./marks.js";

export { PostError };

const ID = "[0-9a-hjkmnp-tv-z]{26}";
const LABEL = "(?:[ \\t]*\\|((?:(?!\\]\\]).)*))?";
const DIRECTIVE = new RegExp(`^\\s*!\\[\\[(${ID})${LABEL}\\]\\]\\s*$`);
const FIXED_VERSION = new RegExp(`^\\s*!\\[\\[${ID}@v\\d+${LABEL}\\]\\]\\s*$`);
const LINK = new RegExp(`\\[\\[(${ID})${LABEL}\\]\\]`, "y");
const AROUND = 32;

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

// Where a passage by the assistant begins and ends. The signs become elements at the very end.
parser.block.ruler.before("fence", "blyg_passage", (state, line, _end, silent) => {
  const text = state.src.slice(state.bMarks[line], state.eMarks[line]);
  if (text !== BLOCK.open && text !== BLOCK.close) return false;
  if (silent) return true;
  state.line = line + 1;
  const token = state.push("blyg_passage", "", 0);
  token.map = [line, line + 1];
  token.content = `${text}\n`;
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
parser.renderer.rules.blyg_passage = (tokens, index) => tokens[index].content;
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

/** The words of a text in Markdown, as a reader sees them. */
export const wordsOf = (markdown) => textContent(plain.render(markdown));

/** The addresses and pictures in a text in Markdown. */
export function addressesIn(markdown) {
  const inline = plain.parse(markdown, {}).flatMap((token) => token.children ?? []);
  return {
    links: inline.filter(({ type }) => type === "link_open").map((token) => token.attrGet("href")),
    pictures: inline.filter(({ type }) => type === "image").map((token) => token.attrGet("src")),
  };
}

/**
 * `find(id)` gives what an id stands for, as `{ id, version, origin, html,
 * page, cited }`, or throws a PostError. `passages` is how many passages by
 * the assistant are marked in the text.
 */
export function render(markdown, { origin, kind, find, passages = 0 }) {
  const { tokens, lines } = parse(markdown);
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
  return { html: discloseIn(parser.renderer.render(tokens, parser.options, {}), passages), transclusions, links };
}

/**
 * Does this item contain the item `id` of the same blyg, at any depth, in the
 * versions that were baked into it? `docOf` finds this blyg's own documents.
 */
export function contains(html, id, docOf) {
  return bakesOf(html).some((bake) => {
    if (bake.origin) return false;
    if (bake.id === id) return true;
    // A partial quote shows no quotes of its own, so ask the document.
    const inside = bake.partial ? docOf(bake.id)?.content_html ?? "" : html.slice(bake.innerStart, bake.innerEnd);
    return contains(inside, id, docOf);
  });
}
