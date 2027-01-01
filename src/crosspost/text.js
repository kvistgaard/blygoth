// From a post's Markdown to what a social network shows: plain text, with the
// places where links were.
const ID = "[0-9a-hjkmnp-tv-z]{26}";
const DIRECTIVE_LINE = new RegExp(`^\\s*!\\[\\[${ID}[^\\]]*\\]\\]\\s*$`);
// An address may have brackets in it, if they come in pairs, as in Norris_(philosopher).
const PAIRED = "\\((?:[^\\s()]|\\([^\\s()]*\\))*\\)";
const HREF = `(?:\\\\[()]|\\\\(?![()])|[^\\s()\\\\]|${PAIRED})+`;
/** What stands after the words of a link: its address and perhaps a title. */
export const TARGET = `\\]\\((?:${HREF})?(?:\\s+"[^"]*")?\\)`;
const INLINE = new RegExp([
  "(?<code>`+)(?<codeText>.+?)\\k<code>",
  `\\[\\[${ID}(?:\\s*\\|(?<itemLabel>.*?))?\\]\\]`,
  `!\\[(?<alt>[^\\]]*)\\]\\((?:${HREF})?(?:\\s+"[^"]*")?\\)`,
  `\\[(?<label>(?:[^\\[\\]]|\\\\.)+)\\]\\((?<href>${HREF})(?:\\s+"[^"]*")?\\)`,
  "<(?<auto>https?:\\/\\/[^>\\s]+)>",
  `(?<bare>https?:\\/\\/(?:${PAIRED}|[^\\s<>.,;:!?'")\\]]|[.,;:!?'")\\]]+(?=[^\\s<>.,;:!?'")\\]]))+)`,
  "\\\\(?<escaped>[!-/:-@\\[-`{-~])",
  "(?<strong>\\*\\*|__)(?=\\S)(?<strongText>.+?)(?<=\\S)\\k<strong>",
  "(?<![\\w*])(?<em>[*_])(?=\\S)(?<emText>.+?)(?<=\\S)\\k<em>(?![\\w*])",
].join("|"), "gs");

/** Before the words of a link that stand in another post, not in this one. */
export const ELSEWHERE = "\uE007";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (text) => Array.from(segmenter.segment(text), (part) => part.segment);

/** Inline Markdown to a list of `{ text, href? }`. */
function inline(source, base, depth = 0) {
  if (depth > 5) return [{ text: source }];
  const runs = [];
  let from = 0;
  for (const match of source.matchAll(INLINE)) {
    if (match.index > from) runs.push({ text: source.slice(from, match.index) });
    from = match.index + match[0].length;
    const { codeText, itemLabel, alt, label, href, auto, bare, escaped, strongText, emText } = match.groups;
    if (codeText !== undefined) runs.push({ text: codeText });
    else if (alt !== undefined) continue; // pictures travel as attachments
    else if (label !== undefined) {
      const text = inline(label, base, depth + 1).map((run) => run.text).join("");
      const url = absolute(href.replace(/\\([()])/g, "$1"), base);
      runs.push(url ? { text, href: url } : { text });
    } else if (auto ?? bare) runs.push({ text: auto ?? bare, href: auto ?? bare });
    else if (escaped !== undefined) runs.push({ text: escaped });
    else if (strongText ?? emText) runs.push(...inline(strongText ?? emText, base, depth + 1));
    else if (itemLabel?.startsWith(ELSEWHERE)) {
      const words = mark(itemLabel.slice(1).trim());
      runs.push(/^https?:\/\//.test(words.text) ? { ...words, href: words.text } : words);
    }
    else if (itemLabel?.trim()) runs.push({ text: itemLabel.trim() });
  }
  if (from < source.length) runs.push({ text: source.slice(from) });
  return runs;
}

function absolute(href, base) {
  try {
    const url = new URL(href, base);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

const QUOTE_LINE = /^ {0,3}> ?/;
const NEW_BLOCK = /^ {0,3}(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|`{3}|~{3}|([-*_])(?:\s*\1){2,}\s*$)/;
const DASH = /^\s*([-–—―]|--)\s*(?=[^\s–—―-])/;
const PAIRS = ["“”", "„“", "„”", "«»", "»«", "\"\""];

const mark = (text) => ({ text, isAdded: true });

/**
 * The paragraphs of a quote in quotation marks, unless its author wrote them:
 * each paragraph opens with one, and the last one closes. A last line that
 * begins with a dash says whose words they are and stays outside. `quote` in a
 * run holds the mark that is needed if the text ends there; what `isAdded`
 * does not stand in the post.
 */
function quoted(lines, base, depth) {
  const written = lines.findLastIndex((line) => line.trim());
  const others = lines.slice(0, Math.max(written, 0)).filter((line) => line.trim());
  const dash = DASH.exec(lines[written] ?? "")?.[1];
  // Several lines with the same dash are a list or a dialogue.
  const source = dash && others.length && !others.some((line) => DASH.exec(line)?.[1] === dash) ? lines[written].trim() : null;
  const paragraphs = paragraphsOf(lines.slice(0, source === null ? lines.length : written).join("\n"), base, depth + 1);
  if (!paragraphs.length) return source === null ? [] : paragraphsOf(source, base, depth + 1);
  const words = paragraphs.map(plain).join("\n").trim();
  const hasMarks = PAIRS.some(([open, close]) => words.length > 2 && words.startsWith(open) && words.endsWith(close) && !words.slice(1, -1).includes(close));
  const [open, close] = hasMarks ? ["", ""] : depth % 2 ? ["‘", "’"] : ["“", "”"];
  const result = paragraphs.map((runs) => [...(open ? [mark(open)] : []), ...runs.map((run) => ({ ...run, quote: (run.quote ?? "") + close }))]);
  if (close) result.at(-1).push(mark(close));
  if (source !== null) result.at(-1).push({ text: "\n" }, ...inline(source, base));
  return result;
}

/** With its closing mark, if the text ends inside a quote. */
const closed = (runs) => (runs.at(-1)?.quote ? [...runs, mark(runs.at(-1).quote)] : runs);

/** Paragraphs of runs. Quotes of other posts are left to the original. */
export function paragraphsOf(markdown, base, depth = 0) {
  const paragraphs = [];
  let lines = [];
  let fence = null;
  let afterDirective = false;
  const end = () => {
    if (lines.length) {
      const runs = lines.flatMap((line, i) => [...(i ? [{ text: line.hard ? "\n" : " " }] : []), ...line.runs]);
      if (runs.some((run) => run.text.trim())) paragraphs.push(runs);
    }
    lines = [];
  };
  let quote = null;
  const endQuote = () => {
    if (quote) paragraphs.push(...quoted(quote, base, depth));
    quote = null;
  };
  for (const raw of markdown.split(/\r?\n/)) {
    if (quote) {
      // A line without the sign still belongs to the paragraph before it.
      if (QUOTE_LINE.test(raw) || (raw.trim() && quote.at(-1).trim() && !NEW_BLOCK.test(raw) && !DIRECTIVE_LINE.test(raw))) {
        quote.push(raw.replace(QUOTE_LINE, ""));
        continue;
      }
      endQuote();
    }
    const fenceMark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (fence) {
      if (fenceMark?.startsWith(fence)) { fence = null; end(); } else lines.push({ hard: true, runs: [{ text: raw }] });
      continue;
    }
    if (fenceMark) { end(); fence = fenceMark; continue; }
    if (!raw.trim()) { end(); afterDirective = false; continue; }
    if (DIRECTIVE_LINE.test(raw)) { end(); afterDirective = true; continue; }
    if (afterDirective && (afterDirective === "quote" || /^ {0,3}>/.test(raw))) { afterDirective = "quote"; continue; }
    afterDirective = false;
    if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(raw)) { end(); continue; }
    const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(raw);
    if (heading) { end(); lines.push({ runs: inline(heading[1], base) }); end(); continue; }
    if (QUOTE_LINE.test(raw) && depth < 5) { end(); quote = [raw.replace(QUOTE_LINE, "")]; continue; }
    const bullet = /^\s*(?:[-*+]|(\d+[.)]))\s+(.*)$/.exec(raw);
    const previousBreaks = lines.at(-1)?.breaks ?? false;
    const text = (bullet?.[2] ?? raw).trim().replace(/\\$/, "");
    const prefix = bullet ? `${bullet[1] ?? "•"} ` : "";
    lines.push({
      hard: Boolean(bullet) || previousBreaks,
      breaks: / {2,}$|\\$/.test(raw),
      runs: [...(prefix ? [{ text: prefix }] : []), ...inline(text, base)],
    });
  }
  end();
  endQuote();
  return paragraphs;
}

const joinParagraphs = (paragraphs) => paragraphs.flatMap((runs, i) => (i ? [{ text: "\n\n" }, ...runs] : runs));
const plain = (runs) => runs.map((run) => run.text).join("");

/**
 * Runs cut to `limit` as `measure` counts them, at a word where possible. After
 * the ellipsis comes the closing mark of a quote that is cut.
 */
export function shorten(runs, limit, measure = (run) => graphemes(run.text).length) {
  const total = runs.reduce((sum, run) => sum + measure(run), 0);
  if (total <= limit) return { runs, cut: false };
  const kept = [];
  const most = Math.max(0, ...runs.map((run) => (run.quote ? measure({ text: run.quote }) : 0)));
  let room = limit - 1 - most; // for the ellipsis and that mark
  for (const run of runs) {
    const size = measure(run);
    if (size <= room) { kept.push(run); room -= size; continue; }
    if (!run.href) {
      const part = graphemes(run.text).slice(0, room).join("");
      const word = part.replace(/\s+\S*$/, "");
      kept.push({ ...run, text: word.length > part.length / 2 ? word : part });
    }
    break;
  }
  // Nor may it end with a mark that has just opened a quote.
  while (kept.length && (!kept.at(-1).text.trim() || (kept.at(-1).isAdded && /^[“‘]$/.test(kept.at(-1).text)))) kept.pop();
  if (kept.length) {
    const last = kept.at(-1);
    kept[kept.length - 1] = { ...last, text: last.text.replace(/[\s.,;:]+$/, "") };
  }
  // The link in place of a text by AI also leads to the rest.
  if (kept.at(-1)?.isHome) return { runs: kept, cut: true };
  const { quote } = kept.at(-1) ?? {};
  return { runs: closed([...kept, { text: "…", ...(quote !== undefined && { quote }) }]), cut: true };
}

/**
 * Runs in as many parts as they need, each no longer than `limitOf(part)`:
 * cut between paragraphs where that leaves no short part, else between
 * sentences, else between words. `split(runs, …)[0]` always exists.
 */
export function split(runs, limitOf, measure = (run) => graphemes(run.text).length) {
  // An address stays in one piece; everything else is cut anywhere.
  const pieces = runs.flatMap((run) => (run.href === run.text ? [run] : graphemes(run.text).map((text) => ({ ...run, text }))));
  const costs = pieces.map((piece) => measure(piece));
  const isSpace = (piece) => piece !== undefined && !piece.text.trim();
  const kindOf = (at, from) => {
    if (pieces[at].text === "\n" && pieces[at + 1]?.text === "\n") return "paragraph";
    const before = pieces.slice(Math.max(from, at - 3), at).map(({ text }) => text).join("");
    return /(?:\D\.|[!?…])["'”’)\]]?$/.test(before) ? "sentence" : "word";
  };
  const parts = [];
  for (let from = 0; from < pieces.length || !parts.length;) {
    while (isSpace(pieces[from])) from++;
    const limit = limitOf(parts.length);
    const best = {};
    let size = 0;
    let at = from;
    for (; at < pieces.length; at++) {
      if (isSpace(pieces[at]) && !isSpace(pieces[at - 1])) best[kindOf(at, from)] = { at, size };
      if (size + costs[at] > limit) break;
      size += costs[at];
    }
    let end = at;
    if (at < pieces.length) {
      const { paragraph, sentence, word } = best;
      const last = Math.max(...[paragraph, sentence, word].map((cut) => cut?.at ?? 0));
      end = [paragraph, sentence].find((cut) => cut?.size > limit / 2)?.at ?? (last || at);
      if (end === from) { // one address, longer than a whole part
        parts.push([{ ...pieces[from], text: `${graphemes(pieces[from].text).slice(0, limit - 1).join("")}…` }]);
        from++;
        continue;
      }
    }
    const part = [];
    let until = end;
    while (until > from && isSpace(pieces[until - 1])) until--;
    for (const piece of pieces.slice(from, until)) {
      if (part.length && part.at(-1).href === piece.href && piece.href !== piece.text) part.at(-1).text += piece.text;
      else part.push({ ...piece });
    }
    parts.push(part);
    from = end;
    while (isSpace(pieces[from])) from++;
  }
  return parts;
}

/** For networks without labelled links: a label followed by its address. */
export function spellLinks(runs) {
  return runs.flatMap((run) => (run.href && run.href !== run.text
    ? [{ ...run, href: undefined, text: `${run.text} (` }, { ...run, text: run.href }, { ...run, href: undefined, text: ")" }]
    : [run]));
}

/** The post's first heading or line, for a link card. */
export function titleOf(paragraphs, limit = 100) {
  return paragraphs.length ? plain(shorten(closed(paragraphs[0]).map(({ href, ...run }) => run), limit).runs) : "";
}

/** Whether the link to the post stands in the text itself, so that none is needed at the end. */
export const isLinked = (runs) => runs.some((run) => run.isHome);

/**
 * The runs of a copy that is cut where it has to be. `cutTo(isOpen)` cuts for
 * the room with (`false`) or without (`true`) a link at the end, which a copy
 * needs unless the link in place of a text by AI is still in it.
 */
export function cutWithLink(words, cutTo) {
  const open = isLinked(words.runs) ? cutTo(true) : null;
  return open && isLinked(open) ? open : cutTo(false);
}

/**
 * What to say: a fragment in full, a thread by its opening, and of a post sent
 * as a link only its title or first words. A post sent as a thread is there in
 * full, whatever it is on the blyg. In one without a link, linked words are
 * only words; an address that stands in the text itself stays. The address
 * `item.home` on a line of its own stands for a text by AI; it is marked `isHome`.
 */
export function wordsFor(item) {
  const written = paragraphsOf(item.content_md, item.origin);
  const isHome = (runs) => item.home !== undefined && runs.length === 1 && runs[0].href === item.home;
  const paragraphs = written.map((runs) => (isHome(runs) ? [{ ...runs[0], isHome: true }]
    : item.noLink ? runs.map((run) => (run.href === run.text ? run : { ...run, href: undefined })) : runs));
  const own = (some) => some.filter((runs) => !isLinked(runs));
  if (item.asLink) return { runs: [{ text: titleOf(own(paragraphs)) }], paragraphs: own(paragraphs), whole: true };
  if (item.kind !== "thread") return { runs: joinParagraphs(paragraphs), paragraphs: own(paragraphs), whole: true };
  // The title of a thread stays on the blyg: elsewhere it starts like any other thread.
  const text = /^\s{0,3}#{1,6}\s/.test(item.content_md) ? paragraphs.slice(1) : paragraphs;
  // But a link alone would not say what it leads to.
  const start = text.length && isLinked(text[0]) ? paragraphs.slice(0, paragraphs.length - text.length) : [];
  const named = own(text).length ? own(text) : own(paragraphs);
  if (item.asThread) return { runs: joinParagraphs([...start, ...text]), paragraphs: named, whole: true };
  return { runs: closed(joinParagraphs([...start, ...text.slice(0, 1)])), paragraphs: named, whole: false };
}
