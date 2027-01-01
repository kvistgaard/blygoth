// Pictures as Obsidian writes them when they are dragged into a post:
// `![[name.png]]`, or `![[name.png|what it shows]]`. The Obsidian plugin reads
// them too: after a change here, run `node scripts/obsidian.js`.
import { withoutCode } from "./gap-marks.js";

// Other kinds of files are known as well, so that they are refused and not shown as text.
// Code comes first, to be passed over.
const EMBED = /(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|!\[\[([^\]|#\n]+?\.(?:jpe?g|png|gif|webp|svg|bmp|avif|heic|tiff?|pdf|mp[34]|m4a|mov|webm|wav|ogg))[ \t]*(?:#[^\]|\n]*)?(?:\|((?:(?!\]\])[^\n])*))?\]\]/gi;

/** A line that is only a quote, `![[a post]]`. Within a line, the same form stands for the text of a note. */
export const WHOLE_QUOTE = /^[ \t]*!\[\[(?:(?!\]\])[^\n])+\]\][ \t]*$/m;

/** The text with `change(whole, name, label)` in place of each embedded file. A quote, `![[a post]]`, has no such ending. */
export function changeEmbeds(source, change) {
  let text = "";
  let from = 0;
  for (const { 0: whole, 2: name, 3: label = "", index } of withoutCode(source).matchAll(EMBED)) {
    if (!name) continue;
    text += source.slice(from, index) + change(whole, name.trim(), label);
    from = index + whole.length;
  }
  return text + source.slice(from);
}

/** The same pictures in Markdown. `placeOf` gives where a file is within the folder `pictures`. */
export function embedsAsMarkdown(source, placeOf = (name) => name) {
  return changeEmbeds(source, (_, name, label) => {
    // Obsidian's width, such as 300 or 300x200, says nothing about the picture.
    const words = label.replace(/(?:^|\|)[ \t]*\d+(?:x\d+)?[ \t]*$/, "").replace(/[\\|]/g, " ").replaceAll("[", "(").replaceAll("]", ")").trim();
    const place = encodeURI(placeOf(name)).replaceAll("(", "%28").replaceAll(")", "%29");
    return `![${words}](../pictures/${place})`;
  });
}
