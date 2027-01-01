// What the networks get of a text while it is being written: how much fits and
// where a copy is cut. The Obsidian plugin and the page for writing on a phone
// both count with this: after a change here, run `node scripts/obsidian.js`.
import { LIMITS, THREAD_OPENING, USUAL_COPIES, asDiscordMarkdown, homeOnBluesky, onBluesky, onX, styleOf, withSiteNames } from "./rules.js";
import { ELSEWHERE, TARGET, cutWithLink, graphemes, isLinked, shorten, split, wordsFor } from "./text.js";
import { WHOLE_QUOTE, changeEmbeds, embedsAsMarkdown } from "../publish/embeds.js";
import { ANSWER, GAP, isPictures, withoutCode } from "../publish/gap-marks.js";

/** The settings at the top of a post. */
export const HEAD = /^---[ \t]*\r?\n([\s\S]*?\n)---[ \t]*\r?\n/;
/** Ends a passage by AI that is blanked out: a sign that nobody types. */
const PASSED = "\uE006";

export const LABELS = { bluesky: "Bluesky", mastodon: "Mastodon", discord: "Discord", nostr: "Nostr", substack: "Substack", x: "X", linkedin: "LinkedIn" };
const ANY_ID = "0".repeat(26);
const signs = (text) => graphemes(text).length;

/** How a network counts, how much room the link to the post leaves, and how much there is without it. */
function rulesOf(network, page, hasPictures, xLimit) {
  const host = new URL(page).host.length + 2;
  const { characters: all, perUrl } = LIMITS[network];
  return {
    bluesky: { all, room: all - (hasPictures ? host : 0), prepare: (runs, isThread) => homeOnBluesky(runs, !hasPictures && (!isThread || runs.length === 1)), measure: ({ text }) => signs(text), thread: { next: all, measure: ({ text }) => onBluesky(text) } },
    // A server may allow more; most allow this.
    mastodon: { all, room: all - perUrl - 2, spells: true, measure: ({ text, href }) => (href ? perUrl : signs(text)), thread: { next: all } },
    discord: { all, room: all - page.length - 2, measure: ({ text }) => signs(text), lengthOfAll: (runs) => asDiscordMarkdown(runs).length },
    nostr: { all, room: all, spells: true, measure: ({ text }) => signs(text) },
    substack: { all, room: all - page.length - 2, spells: true, measure: ({ text }) => text.length },
    x: { all: xLimit, room: xLimit - perUrl - 2, spells: true, measure: ({ text, href }) => (href ? perUrl : onX(text)), thread: { next: xLimit, most: LIMITS.x.parts, prepare: withSiteNames } },
    linkedin: { all, room: all - perUrl - 2, spells: true, measure: ({ text, href }) => (href ? perUrl : text.length) },
  }[network];
}

/**
 * `text` is the source with its gaps blanked out, each with PASSED at its end,
 * and `own` is what a copy is made of, with the address `home` in their place.
 * A gap with only a picture is like any other text.
 */
function withoutGaps(source, home) {
  const blank = (text) => text.replace(/[^\n]/g, " ");
  let text = source;
  let own = "";
  let end = 0;
  let isAfterHome = false;
  for (const { 0: whole, 1: shown, index } of withoutCode(source).matchAll(GAP)) {
    const start = index + "[TK]".length;
    const answer = ANSWER.exec(shown);
    const from = answer ? start + answer.index + answer[0].length : start + shown.length;
    const passage = source.slice(from, start + shown.length);
    const isDrawn = passage.trim() && isPictures(embedsAsMarkdown(passage));
    const until = index + whole.length;
    const rest = blank(source.slice(start + shown.length, until));
    text = text.slice(0, index) + blank(source.slice(index, from)) + (isDrawn ? passage + rest : `${blank(passage)}${rest.slice(0, -1)}${PASSED}`) + text.slice(until);
    const before = source.slice(end, index).trimEnd();
    own += `${before}\n\n${isDrawn ? passage : isAfterHome && !before.trim() ? "" : home}\n\n`;
    isAfterHome = !isDrawn;
    end = until;
  }
  return { text, own: own + source.slice(end).trimStart() };
}

/**
 * `{ label, says, cuts }` for each network of a post: what the bar says, and
 * where in `source` its copy ends or goes on in another part. `wordsOf(name)`
 * gives the words for a link to a post, and `isNote(name)` says whether it is
 * one of the author's own notes, which a copy names by its address.
 */
export function copiesOf(source, settings, wordsOf, isNote) {
  const head = HEAD.exec(source);
  if (!head) return null;
  const lines = head[1].replace(/\n[ \t]*-[ \t]+/g, " ");
  const setting = (name) => new RegExp(`^${name}[ \\t]*:[ \\t]*(.*)$`, "im").exec(lines)?.[1].trim().replace(/^(["'])(.*)\1$/, "$2") ?? "";
  const networks = [...new Set(setting("networks").toLowerCase().split(/[\s,[\]"']+/))].filter((name) => Object.hasOwn(LABELS, name));
  // The line of a network chooses it too.
  for (const name of Object.keys(LABELS)) if (setting(name) && !networks.includes(name)) networks.push(name);
  const from = head[0].length;
  const page = `${settings.origin}t/${ANY_ID}/`;
  const { text: written, own } = withoutGaps(source.slice(from), page);
  const usual = (name) => (typeof settings.copies === "string" ? settings.copies : settings.copies?.[name]);
  const styleOn = (name) => styleOf((name !== "discord" && setting(name)) || setting("copies") || usual(name)) ?? USUAL_COPIES[name];

  const plainText = embedsAsMarkdown(own).trim();
  const note = `${settings.origin}f/${ANY_ID}/`;
  const textLines = plainText.split("\n");
  // A line with all of one's own note has its address in a copy, in a thread too; any other quote stays on the blyg.
  const quotes = textLines.map((line, number) => WHOLE_QUOTE.test(line)
    && !(isNote(/!\[\[([^[\]|]*)/.exec(line)?.[1].trim() ?? "") && !/^ {0,3}>/.test(textLines[number + 1] ?? "")));
  const kind = !setting("thread") && (setting("kind") === "thread" || (setting("kind") !== "note" && (/^# /.test(plainText) || quotes.includes(true) || setting("answers")))) ? "thread" : "fragment";
  const body = textLines.map((line, number) => {
    const isQuote = kind === "thread" && quotes[number];
    const around = kind === "thread" && !isQuote && WHOLE_QUOTE.test(line) ? "\n" : "";
    return around + line.replace(/(!?)\[\[([^[\]|\n]+?)[ \t]*(\|[^\]\n]*)?\]\]/g, (whole, sign, name, label) => (
      `${isQuote ? sign : ""}[[${ANY_ID}${label ?? `|${ELSEWHERE}${(sign && !isQuote ? isNote(name) && note : wordsOf(name)) || ""}`}]]`)) + around;
  }).join("\n");
  const post = { content_md: body, origin: settings.origin, kind, home: page };
  const isQuoting = WHOLE_QUOTE.test(body);
  const seen = kind === "thread" ? written.replace(/^\s*#{1,6}[ \t].*/, (title) => " ".repeat(title.length)) : written;
  return networks.map((name) => {
    const label = LABELS[name];
    const style = styleOn(name);
    if (style === "link") return { label, says: "gets the title and the link", cuts: [] };
    const { runs } = wordsFor({ ...post, asThread: true });
    const noLink = style === "nolink" && (!isQuoting || isLinked(runs)) && runs.length > 0;
    const form = { ...post, asThread: style === "thread" || noLink };
    // A thread with only a title starts with its first note.
    if (kind === "thread" && !wordsFor(form).runs.length) return { label, says: "waits for the first note", cuts: [] };
    const rules = rulesOf(name, page, /!\[[^\]]*\]\(/.test(body), settings.x_limit ?? LIMITS.x.characters);
    return (noLink && countOn(label, rules, wordsFor({ ...form, noLink }), { noLink, form, seen, from }))
      || countOn(label, rules, wordsFor(form), { noLink: false, form, seen, from });
  });
}

/** One entry of `copiesOf`, or null for a text that needs the link because it does not fit. */
function countOn(label, rules, words, { noLink, form, seen, from }) {
  const { spells, measure, thread, lengthOfAll = null } = rules;
  const said = rules.prepare?.(words.runs, form.asThread) ?? words.runs;
  const room = noLink || (form.asThread && isLinked(said)) ? rules.all : rules.room;
  // An address that is written after its label has no place of its own in the text.
  const runs = spells ? said.flatMap((run) => (run.href && run.href !== run.text
    ? [{ ...run, href: undefined }, { text: " (", isAdded: true }, { text: run.href, href: run.href, isAdded: true }, { text: ")", isAdded: true }] : [run])) : said;
  const place = placesIn(seen, runs);
  const sizeOf = (some) => some.reduce((sum, run) => sum + measure(run), 0);
  const size = Math.ceil(sizeOf(runs));
  const parts = form.asThread && thread ? split(thread.prepare?.(runs) ?? runs, (part) => (part ? thread.next : room), thread.measure ?? measure) : null;
  if (parts && parts.length <= (thread.most ?? Infinity)) {
    let until = 0;
    const cuts = parts.slice(0, -1).map((part) => from + place(until += lengthOf(part)));
    return { label, says: parts.length > 1 ? `${size} in ${parts.length} posts` : `${size} / ${room}`, cuts };
  }
  if (noLink && (parts || (lengthOfAll ?? sizeOf)(runs) > room)) return null;
  let limit;
  let isCut;
  const kept = cutWithLink({ runs }, (isOpen) => {
    const most = isOpen ? rules.all : rules.room;
    limit = words.whole ? most : Math.min(most, THREAD_OPENING);
    let { runs: left, cut } = shorten(runs, limit, measure);
    // Some signs take more room than they are counted for.
    for (let less = limit; (lengthOfAll ?? sizeOf)(left) > most;) {
      ({ runs: left, cut } = shorten(runs, less -= Math.max(1, Math.floor(less / 50)), measure));
    }
    isCut = cut;
    return left;
  });
  const dots = kept.findLastIndex(({ text }) => text === "…");
  return { label, says: `${size} / ${limit}`, cuts: isCut ? [from + place(lengthOf(dots < 0 ? kept : kept.slice(0, dots)))] : [] };
}

/** Spaces are left out, because a cut may drop them. */
const lengthOf = (runs) => runs.reduce((sum, { text }) => sum + text.replace(/\s/g, "").length, 0);

/**
 * Finds the place in the Markdown after the first `count` signs of `runs`:
 * the signs are the same and in the same order, with Markdown's own between.
 */
function placesIn(source, runs) {
  const blank = (match) => " ".repeat(match.length);
  const seen = changeEmbeds(source, blank)
    .replace(/^\s*#{1,6}[ \t]/, blank)
    .replace(new RegExp(`!\\[[^\\]]*${TARGET}|^!\\[\\[.*\\]\\][ \\t]*$`, "gm"), blank)
    .replace(new RegExp(TARGET, "g"), blank)
    .replace(/\[\[[^\]|\n]+(?:(?=\|)|\]\])/g, blank);
  const after = [];
  let at = 0;
  for (const { text, isAdded, isHome } of runs) {
    if (isHome) {
      const gap = /\uE006(?:\s*\uE006)*/g;
      gap.lastIndex = at;
      if (gap.test(seen)) at = gap.lastIndex;
    }
    for (const sign of text.replace(/\s/g, "")) {
      const found = isAdded || isHome ? -1 : seen.indexOf(sign, at);
      // Not found are, for example, the dot of a list and the title of a post behind a link.
      if (found >= 0 && found - at < 200) at = found + sign.length;
      for (let i = 0; i < sign.length; i++) after.push(at);
    }
  }
  return (count) => {
    const end = count ? after[Math.min(count, after.length) - 1] : 0;
    // Not between a word and the signs or the address that belong to it.
    return end + new RegExp(`^(?:${TARGET}|\\]\\]|[*_\`]+)*`).exec(source.slice(end))[0].length;
  };
}
