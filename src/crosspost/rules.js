// What fits on each network, and how it counts. The Obsidian plugin counts with
// the same rules: after a change here, run `node scripts/obsidian.js`.
import { graphemes } from "./text.js";

/** `perUrl` is what an address costs, when that is not its length. */
export const LIMITS = {
  bluesky: { characters: 300, bytes: 3000 },
  // Used when the server does not say what it allows.
  mastodon: { characters: 500, perUrl: 23 },
  discord: { characters: 2000 },
  nostr: { characters: 5000 },
  substack: { characters: 10_000 },
  linkedin: { characters: 3000, perUrl: 24 },
  // Accounts that pay have more. `parts` is how many posts a thread can have.
  x: { characters: 280, perUrl: 23, parts: 25 },
};
/** How much of a thread's opening a copy shows at most. */
export const THREAD_OPENING = 500;

// "text" is an earlier word for "cut".
const COPIES = { cut: "cut", text: "cut", link: "link", thread: "thread", nolink: "nolink" };
/** What a copy of a post is, however "no link" is written, or undefined. */
export const styleOf = (value) => {
  const word = typeof value === "string" ? value.toLowerCase().replace(/[\s_-]+/g, "") : "";
  return Object.hasOwn(COPIES, word) ? COPIES[word] : undefined;
};
/** What each network gets unless the settings or a post say otherwise. LinkedIn and X show posts with links to fewer people. */
export const USUAL_COPIES = { bluesky: "cut", mastodon: "cut", discord: "cut", nostr: "cut", substack: "cut", x: "nolink", linkedin: "nolink" };

export const bytesOf = (text) => new TextEncoder().encode(text).length;
/** Both limits of Bluesky at once: a character counts for more when it takes over ten bytes. */
export const onBluesky = (text) => Math.max(graphemes(text).length, bytesOf(text) * LIMITS.bluesky.characters / LIMITS.bluesky.bytes);

/**
 * On Bluesky a link needs no written address, so the site's name is enough. At
 * the end it is left out where a link card (`hasCard`) follows.
 */
export const homeOnBluesky = (runs, hasCard) => {
  const shown = hasCard && runs.at(-1)?.isHome ? runs.slice(0, runs.at(-2)?.text === "\n\n" ? -2 : -1) : runs;
  return shown.map((run) => (run.isHome ? { ...run, text: new URL(run.href).host } : run));
};

/** X counts most scripts as 1, and emoji and the rest as 2. */
const NARROW = /^[\u0000-\u10ff\u2000-\u200d\u2010-\u201f\u2032-\u2037]*$/;
// X turns bare site names into links too, at the price of a full address.
const SITE_NAME = /[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu;
export function onX(text) {
  const wide = graphemes(text).reduce((sum, g) => sum + (NARROW.test(g) ? g.length : 2), 0);
  return [...text.matchAll(SITE_NAME)].reduce((sum, [name]) => sum + Math.max(0, LIMITS.x.perUrl - name.length), wide);
}

/** Site names in pieces of their own, so that each counts as the address that X makes of it. */
export const withSiteNames = (runs) => runs.flatMap((run) => {
  if (run.href) return [run];
  const names = [...run.text.matchAll(SITE_NAME)];
  const ends = [0, ...names.map((name) => name.index + name[0].length)];
  return [...names.flatMap(([name], i) => [{ text: run.text.slice(ends[i], names[i].index) }, { text: name, href: name }]), { text: run.text.slice(ends.at(-1)) }]
    .filter(({ text }) => text);
});

const escapeText = (text) => text.replace(/[\\*_~`|<[\]]/g, "\\$&");

/** Discord reads Markdown. Angle brackets keep it from adding a preview for every link. */
function written({ text, href, isHome }) {
  if (!href) return escapeText(text);
  if (isHome) return href;
  if (href === text) return `<${href}>`;
  // It shows a link as raw text if its label looks like an address.
  return text.includes("://") ? `${escapeText(text)} (<${href}>)` : `[${escapeText(text)}](<${href}>)`;
}
/**
 * Also without the signs that would start a heading, a quote or a list at the
 * start of a line. It shows a quote as one, so our quotation marks are left out.
 */
export function asDiscordMarkdown(runs) {
  const blocks = [];
  for (const run of runs) {
    const isQuote = run.quote !== undefined;
    if (run.isAdded) continue;
    if (blocks.at(-1)?.isQuote !== isQuote) blocks.push({ isQuote, text: "" });
    blocks.at(-1).text += written(run);
  }
  return blocks.map(({ isQuote, text }) => {
    const safe = text.replace(/^(\s*)([#>+-])/gm, "$1\\$2");
    return isQuote ? safe.replace(/^/gm, "> ") : safe;
  }).join("");
}
