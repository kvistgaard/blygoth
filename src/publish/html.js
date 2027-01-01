// Working with published HTML: making foreign HTML safe to include, reading
// its text the way the protocol defines (§2, "text content"), and finding the
// quotes in it.
import MarkdownIt from "../vendor/markdown-it.js";
import { resolveUrl } from "../blyg/origin.js";

const { utils } = new MarkdownIt();
export const escapeHtml = utils.escapeHtml;
// The library decodes entities and backslash escapes together, so double the backslashes first.
export const decodeEntities = (text) => utils.unescapeAll(text.replace(/\\/g, "\\\\"));

/** "a, b and c" */
export const listed = (parts) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>|[^<]+|</giy;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** `{ open, close, name, attributes, raw }` for a tag, `{ text }` for the rest, comments left out. */
function* tokens(html) {
  TOKEN.lastIndex = 0;
  for (let match; TOKEN.lastIndex < html.length && (match = TOKEN.exec(html));) {
    const [raw, slash, name, rest] = match;
    if (raw.startsWith("<!--")) continue;
    if (name === undefined) yield { text: raw, end: TOKEN.lastIndex };
    else yield { name: name.toLowerCase(), close: slash === "/", open: slash !== "/", rest, raw, start: match.index, end: TOKEN.lastIndex };
  }
}

function attributesOf(rest) {
  const attributes = {};
  for (const [, name, double, single, bare] of rest.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase();
    if (!Object.hasOwn(attributes, key)) attributes[key] = decodeEntities(double ?? single ?? bare ?? "");
  }
  return attributes;
}

const VOID = new Set(["br", "hr", "img", "wbr", "source"]);
const MEDIA = new Set(["img", "video", "audio", "source"]);
const REMOVED_WHOLE = new Set(["script", "style", "iframe", "object", "embed", "template", "noscript", "svg", "title", "textarea", "select", "xmp", "noembed", "noframes", "plaintext", "annotation-xml"]);
const ALLOWED = new Set(`a abbr audio b blockquote br caption cite code col colgroup data dd del details dfn div dl dt em figcaption figure
  h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q rp rt ruby s samp small source span strong sub summary sup table tbody td tfoot
  th thead time tr u ul var video wbr
  math semantics annotation mrow mi mo mn ms mtext mspace msup msub msubsup mfrac msqrt mroot munder mover munderover mtable mtr mtd mstyle mpadded mphantom`
  .split(/\s+/));
const PLAIN = new Set(["title", "alt", "lang", "dir", "datetime", "display", "encoding", "scope"]);
const NUMBER = new Set(["width", "height", "start", "colspan", "rowspan"]);
const CLASSES = new Set(["blyg-transclusion", "blyg-partial", "blyg-tk-gen"]);

function safeAttribute(tag, name, value, base) {
  if (PLAIN.has(name)) return value;
  if (NUMBER.has(name)) return /^-?\d{1,6}$/.test(value) ? value : null;
  if (name === "href" && tag === "a") return /^mailto:/i.test(value) ? value : resolveUrl(value, base);
  if (name === "src" && MEDIA.has(tag)) return resolveUrl(value, base);
  if (name === "poster" && tag === "video") return resolveUrl(value, base);
  // Never playing by itself: "controls" stays, "autoplay" does not.
  if (["controls", "loop", "muted"].includes(name) && (tag === "video" || tag === "audio")) return "";
  if (name === "type" && tag === "source") return value;
  if (name === "value" && tag === "data") return value;
  if (name === "class") return value.split(/\s+/).filter((c) => CLASSES.has(c)).join(" ") || null;
  if (/^data-blyg-(?:id|version|origin|label)$/.test(name)) return value;
  return null;
}

/**
 * Someone else's HTML with only harmless elements left, every address absolute
 * and every element closed, so that it cannot break out of a quote.
 */
export function sanitize(html, base) {
  const open = [];
  let out = "";
  let removing = null;
  for (const { text, name, close, rest } of tokens(html)) {
    if (removing) {
      if (close && name === removing) removing = null;
      continue;
    }
    if (text !== undefined) out += text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    else if (REMOVED_WHOLE.has(name)) {
      if (!close) removing = name;
    } else if (!ALLOWED.has(name)) continue;
    else if (close) {
      if (!open.includes(name)) continue;
      for (let last; last !== name;) out += `</${last = open.pop()}>`;
    } else {
      const attributes = Object.entries(attributesOf(rest))
        .map(([key, value]) => [key, safeAttribute(name, key, value, base)])
        .filter(([, value]) => value !== null)
        .map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join("");
      out += `<${name}${attributes}>`;
      if (!VOID.has(name)) open.push(name);
    }
  }
  return out + open.reverse().map((name) => `</${name}>`).join("");
}

const BOUNDARY = new Set(`p h1 h2 h3 h4 h5 h6 li ul ol dl dt dd blockquote pre div table thead tbody tfoot tr td th figure
  figcaption section article aside header footer details summary br hr`.split(/\s+/));

/** The lines of text in an item's HTML, joined by line feeds; on request with pictures' descriptions. */
export function textContent(html, { describePictures = false } = {}) {
  const runs = [""];
  let removing = null;
  for (const { text, name, close, rest } of tokens(html)) {
    if (removing) {
      if (close && name === removing) removing = null;
    } else if (text !== undefined) runs[runs.length - 1] += text;
    else if (describePictures && name === "img") runs[runs.length - 1] += escapeHtml(attributesOf(rest).alt ?? "");
    else if (!close && (name === "script" || name === "style")) removing = name;
    else if (BOUNDARY.has(name)) runs.push("");
  }
  return runs.map((run) => decodeEntities(run).replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

/** The outermost quotes baked into an item, in order. Positions are in `html`. */
export function bakesOf(html) {
  const found = [];
  let depth = 0;
  let current = null;
  for (const { name, open, close, rest, start, end } of tokens(html)) {
    if (name !== "blockquote") continue;
    if (open) {
      depth += 1;
      if (current) continue;
      const attributes = attributesOf(rest);
      if (!attributes.class?.split(/\s+/).includes("blyg-transclusion")) continue;
      current = {
        depth, start, innerStart: end, id: attributes["data-blyg-id"], version: Number(attributes["data-blyg-version"]),
        origin: attributes["data-blyg-origin"] ?? null, label: attributes["data-blyg-label"] ?? null,
        partial: attributes.class.split(/\s+/).includes("blyg-partial"),
      };
    } else if (close) {
      if (current?.depth === depth) {
        found.push({ ...current, innerEnd: start, end });
        current = null;
      }
      depth -= 1;
    }
  }
  return found;
}

/**
 * The first whole blocks of an item's HTML: up to the one that reaches `limit`
 * characters of text, or up to the first heading that follows some text.
 */
export function firstBlocks(html, limit) {
  let depth = 0;
  let from = 0;
  let length = 0;
  for (const { name, open, close, end } of [...tokens(html)]) {
    if (name === undefined || (VOID.has(name) && (depth || name !== "hr"))) continue;
    if (open && !VOID.has(name)) depth += 1;
    if (close) depth -= 1;
    if (depth) continue;
    const heading = /^h[1-6]$/.test(name);
    if (heading && length) return `${html.slice(0, from)}\n`;
    if (!heading) length += textContent(html.slice(from, end), { describePictures: true }).length;
    from = end;
    if (length >= limit) return `${html.slice(0, end)}\n`;
  }
  return html;
}

/** An item's HTML without the outermost quotes: the author's own words. */
export function withoutQuotes(html) {
  let out = "";
  let from = 0;
  for (const { start, end } of bakesOf(html)) {
    out += html.slice(from, start);
    from = end;
  }
  return out + html.slice(from);
}

/** The addresses that an item's HTML links to, in order. */
export function linksIn(html) {
  const found = [];
  for (const { name, open, rest } of tokens(html)) {
    const { href } = name === "a" && open ? attributesOf(rest) : {};
    if (href) found.push(href);
  }
  return found;
}

/** `html` with more attributes on its links: those that `attributesFor(address, html)` gives, if any; the second is what is inside the link. */
export function markLinks(html, attributesFor) {
  let out = "";
  let from = 0;
  for (const { name, open, rest, start, end } of [...tokens(html)]) {
    const attributes = name === "a" && open ? attributesOf(rest) : {};
    const more = attributes.href && !("data-preview" in attributes) && attributesFor(attributes.href, html.slice(end, html.indexOf("</a>", end)));
    if (!more) continue;
    const at = start + "<a".length;
    out += html.slice(from, at) + Object.entries(more).map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join("");
    from = at;
  }
  return out + html.slice(from);
}

/**
 * Every run of words in a shown note gets an element for its underline, but
 * not the links: a line of the whole note would run under theirs too.
 */
export function markShownWords(html) {
  if (!html.includes("shown-note")) return html;
  const inside = [false];
  let out = "";
  for (const { text, raw, name, open, rest } of tokens(html)) {
    const isMarked = inside.at(-1);
    if (text !== undefined) {
      out += isMarked && text.trim() ? `<span class="shown-words">${text}</span>` : text;
      continue;
    }
    out += raw;
    if (VOID.has(name)) continue;
    if (!open) {
      if (inside.length > 1) inside.pop();
      continue;
    }
    const classes = (attributesOf(rest).class ?? "").split(" ");
    if (name === "blockquote") inside.push(classes.includes("shown-note"));
    else inside.push(isMarked && !["a", "pre", "math", "audio", "video"].includes(name) && !classes.includes("provenance") && !classes.includes("ai-label"));
  }
  return out;
}

/** Addresses of pictures in an item's HTML, with their descriptions. */
export function picturesIn(html) {
  const found = [];
  for (const { name, open, rest } of tokens(html)) {
    if (name !== "img" || !open) continue;
    const { src, alt = "" } = attributesOf(rest);
    if (src) found.push({ src, alt });
  }
  return found;
}

const HEADING = /^\s*<h([1-6])>([\s\S]*?)<\/h\1>/;

/** The heading an item opens with. Items have no title of their own (§5.3); this is for display only. */
export function headingOf(html) {
  const match = HEADING.exec(html);
  return match ? textContent(match[0]).replace(/\n/g, " ") || null : null;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first words of a text, cut at a word where possible. */
export function shortened(text, limit) {
  const parts = Array.from(segmenter.segment(text), (part) => part.segment);
  if (parts.length <= limit) return text;
  const cut = parts.slice(0, limit - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > cut.length / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** A short caption for an item: its heading, or else its first words. */
export const captionOf = (html, limit) => shortened(headingOf(html) ?? textContent(html).replace(/\n/g, " "), limit);
