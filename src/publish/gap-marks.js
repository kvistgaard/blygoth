// The marks of a gap for an AI. The Obsidian plugin reads them too: after a
// change here, run `node scripts/obsidian.js`.
export const GAP = /^\[TK\]((?:(?!^\[TK\])[\s\S])*?)\[\/TK\][ \t]*$/gm;
export const ANSWER = /\[=[ \t]*([^\]\n]*)\]/;

/** Whether a passage is only pictures. The label is for text, and so is what the protocol asks (§5.7: "prose"). */
export const isPictures = (passage) => !passage.replace(/!\[(?:[^\]\\]|\\.)*\]\([^)\n]*\)/g, "").trim();

/** The text with its code blocks blanked out: marks in code are only shown, not meant. */
export function withoutCode(text) {
  let fence = null;
  return text.split("\n").map((line) => {
    const [, mark, rest] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    const isCode = fence || (mark && !(mark[0] === "`" && rest.includes("`")));
    if (!fence && isCode) fence = mark;
    else if (fence && mark?.[0] === fence[0] && mark.length >= fence.length && !rest.trim()) fence = null;
    return isCode ? " ".repeat(line.length) : line;
  }).join("\n");
}
