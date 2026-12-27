// The marks around a passage that an assistant writes: `[TK]instruction[/TK]`
// is a request, `[TK]instruction[=]passage[/TK]` an answered one. Neither the
// marks nor the instruction are ever published (§5.7). Until the page is
// drawn, signs that nobody types keep the places where passages begin and end.
import { PostError } from "./error.js";
import { bakesOf, isBalanced } from "./html.js";

// Between two bars, because Markdown and addresses both end at a bar like this.
const INLINE = { open: "\uFF5C\uE002\uFF5C", close: "\uFF5C\uE003\uFF5C" };
export const BLOCK = { open: "\uE004", close: "\uE005" };
const SIGN = /[\uE002-\uE005]/;
const RECORD = /(?:^|\s)record:\s*(?:\[\[)?([\w-]+)(?:\]\])?\s*$/;

const blank = (text) => text.replace(/[^\n]/g, " ");

/** The text with its code blanked out: marks in code are only shown, not meant. */
function withoutCode(text) {
  let fence = null;
  const lines = text.split("\n").map((line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
      return blank(line);
    }
    if (!mark || (mark[1][0] === "`" && mark[2].includes("`"))) return line;
    fence = mark[1];
    return blank(line);
  });
  return lines.join("\n").replace(/(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)/g, blank);
}

/**
 * Every pair of marks: `{ start, end, instruction, record, passage, isBlock }`,
 * where `passage` is null for a request without an answer. `record` is the name
 * of the file that says how the passage came about.
 */
export function marksIn(text) {
  const shown = withoutCode(text);
  return [...shown.matchAll(/\[TK\]((?:(?!\[TK\])[\s\S])*?)\[\/TK\]/g)].map((match) => {
    const [whole, inner] = match;
    const start = match.index;
    const end = start + whole.length;
    const from = start + "[TK]".length;
    const middle = inner.indexOf("[=]");
    const written = text.slice(from, middle < 0 ? from + inner.length : from + middle).trim();
    const record = RECORD.exec(written);
    return {
      start, end,
      instruction: record ? written.slice(0, record.index).trim() : written,
      record: record?.[1] ?? null,
      passage: middle < 0 ? null : text.slice(from + middle + "[=]".length, from + inner.length).trim(),
      isBlock: (start === 0 || text[start - 1] === "\n") && /^[ \t\r]*(?:\n|$)/.test(text.slice(end)),
    };
  });
}

/**
 * A post's text for publishing. `text` has signs where the marks were, `plain`
 * has none, `passages` are the answered ones in order, and `problem` says why
 * the post cannot be published yet.
 */
export function readMarks(source) {
  if (SIGN.test(source)) return { text: source, plain: source, passages: [], problem: "The text has characters in it that are not text" };
  let text = "";
  let from = 0;
  let problem = null;
  const passages = [];
  for (const mark of marksIn(source)) {
    text += source.slice(from, mark.start);
    from = mark.end;
    if (mark.passage === null) {
      problem ??= "The text still has a request to the assistant in it";
      continue;
    }
    if (!mark.passage) continue;
    passages.push(mark);
    if (mark.isBlock) {
      text = `${text.replace(/\n+$/, "")}\n\n${BLOCK.open}\n${mark.passage}\n${BLOCK.close}\n\n`;
      from += /^\s*?(?:\n|$)(?:[ \t]*\n)*/.exec(source.slice(from))[0].length;
    } else {
      if (/\n[ \t]*\n/.test(mark.passage)) problem ??= "A passage with several paragraphs needs its marks on lines of their own";
      text += INLINE.open + mark.passage + INLINE.close;
    }
  }
  text = (text + source.slice(from)).trim();
  return { text, plain: withoutSigns(text), passages, problem };
}

export const withoutSigns = (text) => text
  .replaceAll(`${BLOCK.open}\n`, "").replaceAll(`\n${BLOCK.close}`, "")
  .replaceAll(INLINE.open, "").replaceAll(INLINE.close, "");

const ANY = new RegExp(`${INLINE.open}|${INLINE.close}|${BLOCK.open}\\n?|${BLOCK.close}\\n?`, "g");
const wrapped = (html) => (html.trim() ? `<div class="blyg-tk-gen">\n${html.trim()}\n</div>\n` : "");

/** A passage without the quotes of other posts in it, whose words nobody generated (§5.7). */
function around(html) {
  let out = "";
  let from = 0;
  for (const { start, end } of bakesOf(html)) {
    if (!isBalanced(html.slice(0, start))) throw new PostError("A quote of another post inside a passage by the assistant has to stand by itself, not in a list or a quotation");
    out += `${wrapped(html.slice(from, start))}${html.slice(start, end)}\n`;
    from = end;
  }
  return out + wrapped(html.slice(from));
}

/** Replace the signs in a post's HTML with the elements that disclose the passages. */
export function discloseIn(html, count) {
  const signs = [...html.matchAll(ANY)];
  let out = "";
  let from = 0;
  let found = 0;
  for (let i = 0; i + 1 < signs.length; i += 2) {
    const [open, close] = [signs[i], signs[i + 1]];
    const inside = html.slice(open.index + open[0].length, close.index);
    const isBlock = open[0].startsWith(BLOCK.open);
    const fits = isBlock ? close[0].startsWith(BLOCK.close) : open[0] === INLINE.open && close[0] === INLINE.close;
    const before = html.slice(0, open.index);
    if (!fits || before.lastIndexOf("<") > before.lastIndexOf(">") || !isBalanced(inside)) break;
    out += html.slice(from, open.index) + (isBlock ? around(inside) : `<span class="blyg-tk-gen">${inside}</span>`);
    from = close.index + close[0].length;
    found += 1;
  }
  if (found !== count || signs.length !== 2 * count) {
    throw new PostError("The marks of a passage by the assistant cut through a link, a list, a table or bold words. Put them around the whole of it");
  }
  return out + html.slice(from);
}
