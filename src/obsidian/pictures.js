// Pictures as every Markdown editor writes them: `![what it shows](../pictures/name.png)`.
const PICTURES = /^pictures\/.+\.(?:jpe?g|png|gif|webp)$/i;

/** Whether a file is a picture that blygoth can publish. */
export const isPicture = ({ path }) => PICTURES.test(path);

/** The line for a picture, from a post. */
export const pictureLine = ({ path }, words = "") =>
  `![${words.replaceAll("\\", " ").replaceAll("[", "(").replaceAll("]", ")")}](../${encodeURI(path).replaceAll("(", "%28").replaceAll(")", "%29")})`;

/**
 * What of a picture is written before the cursor: after `![` its name, or
 * after `](` its place. `{ words, query, start }`, or null. `![[` is Obsidian's own.
 */
export function pictureAt(before) {
  const placed = /!\[([^[\]\n]*)\]\(([^()\n]*)$/.exec(before);
  if (placed) {
    // The place may be written with or without its folder.
    const query = placed[2].replace(/^\.{1,2}$|^(?:\.{0,2}\/)*(?:pictures(?:\/|$))?/, "").replaceAll("%20", " ");
    return { words: placed[1], query, start: placed.index };
  }
  const named = /!\[([^[\]()\n]*)$/.exec(before);
  return named && { words: "", query: named[1], start: named.index };
}

/** How much after the cursor belongs to it: the brackets that Obsidian closes by itself, and what they hold. */
export const restOf = (before, after) => (/\]\([^()\n]*$/.test(before) ? /^[^()\n]*\)|^/ : /^\](?:\([^()\n]*\))?|^/).exec(after)[0].length;

/** The pictures whose names have all words of the query, the newest first. */
export function picturesFor(files, query) {
  const wanted = query.normalize("NFC").toLowerCase().split(/[\s/]+/).filter(Boolean);
  return files.filter((file) => isPicture(file) && wanted.every((word) => file.path.slice("pictures/".length).normalize("NFC").toLowerCase().includes(word)))
    .sort((a, b) => b.stat.mtime - a.stat.mtime);
}
