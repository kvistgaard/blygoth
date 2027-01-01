// Finds posts by their words, among thousands while one types.

/** Without capitals and accents: “Éric” is found with “eric”. */
export const plainly = (text) => text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
export const queryOf = (words) => plainly(words).replace(/\s+/g, " ").trim();

/**
 * The first `most` of `posts` that have all the words, or parts of them,
 * anywhere. Best are those that begin with them, then those that have them in
 * their title or first words, then those with the phrase; the rest stays in
 * the order of `posts`, the newest first. Each has `plain`, its text from
 * `plainly`, which begins with its title, and `opening`, how long that is.
 */
export function search(posts, words, { most, isWanted = () => true }) {
  const query = queryOf(words);
  const parts = query.split(" ");
  const ranks = [[], [], [], []];
  for (const post of posts) {
    if (!isWanted(post)) continue;
    const { plain, opening } = post;
    if (!parts.every((part) => plain.includes(part))) continue;
    const at = plain.indexOf(query);
    const rank = at === 0 ? 0 : at > 0 && at < opening ? 1 : at > 0 ? 2 : 3;
    if (ranks[rank].length < most) ranks[rank].push(post);
    if (ranks[0].length === most) break;
  }
  return ranks.flat().slice(0, most);
}

/** The part of a text where the words are, and their places in it as `[from, to, from, to, …]`. */
export function excerpt(text, words, length) {
  const query = queryOf(words);
  const parts = query ? [...new Set(query.split(" "))] : [];
  const plain = plainly(text);
  // Rarely a sign has another length without its accents. Then the places are not known.
  const isSame = plain.length === text.length;
  let from = 0;
  if (isSame && parts.length) {
    const whole = plain.indexOf(query);
    // Otherwise the word that comes last is what one would not see.
    const at = whole >= 0 ? whole : Math.max(...parts.map((part) => plain.indexOf(part)));
    if (at + query.length > length) from = text.lastIndexOf(" ", Math.max(0, at - length / 4)) + 1;
  }
  let to = from + length;
  if (to < text.length) to = Math.max(text.lastIndexOf(" ", to), from + length / 2);
  const before = from ? "…" : "";
  const shown = before + text.slice(from, to) + (to < text.length ? "…" : "");
  const signs = new Uint8Array(shown.length);
  if (isSame) {
    for (const part of parts) {
      for (let at = plain.indexOf(part, from); at >= 0 && at < to; at = plain.indexOf(part, at + part.length)) signs.fill(1, at - from + before.length, Math.min(at + part.length, to) - from + before.length);
    }
  }
  const places = [];
  for (let at = 0; at <= signs.length; at++) if (Boolean(signs[at]) !== Boolean(places.length % 2)) places.push(at);
  return { shown, places };
}
