// From a post's Markdown to what a social network shows: plain text, with the
// places where links were.
const ID = "[0-9a-hjkmnp-tv-z]{26}";
const DIRECTIVE_LINE = new RegExp(`^\\s*!\\[\\[${ID}[^\\]]*\\]\\]\\s*$`);
const INLINE = new RegExp([
  "(?<code>`+)(?<codeText>.+?)\\k<code>",
  `\\[\\[${ID}(?:\\s*\\|(?<itemLabel>.*?))?\\]\\]`,
  "!\\[(?<alt>[^\\]]*)\\]\\([^)\\s]*(?:\\s+\"[^\"]*\")?\\)",
  "\\[(?<label>(?:[^\\[\\]]|\\\\.)+)\\]\\((?<href>[^)\\s]+)(?:\\s+\"[^\"]*\")?\\)",
  "<(?<auto>https?:\\/\\/[^>\\s]+)>",
  "(?<bare>https?:\\/\\/[^\\s<>]+[^\\s<>.,;:!?'\")\\]])",
  "\\\\(?<escaped>[!-/:-@\\[-`{-~])",
  "(?<strong>\\*\\*|__)(?=\\S)(?<strongText>.+?)(?<=\\S)\\k<strong>",
  "(?<![\\w*])(?<em>[*_])(?=\\S)(?<emText>.+?)(?<=\\S)\\k<em>(?![\\w*])",
].join("|"), "gs");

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
      const url = absolute(href, base);
      runs.push(url ? { text, href: url } : { text });
    } else if (auto ?? bare) runs.push({ text: auto ?? bare, href: auto ?? bare });
    else if (escaped !== undefined) runs.push({ text: escaped });
    else if (strongText ?? emText) runs.push(...inline(strongText ?? emText, base, depth + 1));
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

/** Paragraphs of runs. Quotes of other posts are left to the original. */
export function paragraphsOf(markdown, base) {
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
  for (const raw of markdown.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (fence) {
      if (mark?.startsWith(fence)) { fence = null; end(); } else lines.push({ hard: true, runs: [{ text: raw }] });
      continue;
    }
    if (mark) { end(); fence = mark; continue; }
    if (!raw.trim()) { end(); afterDirective = false; continue; }
    if (DIRECTIVE_LINE.test(raw)) { end(); afterDirective = true; continue; }
    if (afterDirective && (afterDirective === "quote" || /^ {0,3}>/.test(raw))) { afterDirective = "quote"; continue; }
    afterDirective = false;
    if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(raw)) { end(); continue; }
    const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(raw);
    if (heading) { end(); lines.push({ runs: inline(heading[1], base) }); end(); continue; }
    const quote = /^ {0,3}>\s?(.*)$/.exec(raw);
    const bullet = /^\s*(?:[-*+]|(\d+[.)]))\s+(.*)$/.exec(raw);
    const previousBreaks = lines.at(-1)?.breaks ?? false;
    const text = (bullet?.[2] ?? quote?.[1] ?? raw).trim().replace(/\\$/, "");
    const prefix = bullet ? `${bullet[1] ?? "•"} ` : "";
    lines.push({
      hard: Boolean(bullet) || previousBreaks,
      breaks: / {2,}$|\\$/.test(raw),
      runs: [...(prefix ? [{ text: prefix }] : []), ...inline(text, base)],
    });
  }
  end();
  return paragraphs;
}

const joinParagraphs = (paragraphs) => paragraphs.flatMap((runs, i) => (i ? [{ text: "\n\n" }, ...runs] : runs));
const plain = (runs) => runs.map((run) => run.text).join("");

/** Runs cut to `limit` as `measure` counts them, at a word where possible. */
export function shorten(runs, limit, measure = (run) => graphemes(run.text).length) {
  const total = runs.reduce((sum, run) => sum + measure(run), 0);
  if (total <= limit) return { runs, cut: false };
  const kept = [];
  let room = limit - 1; // for the ellipsis
  for (const run of runs) {
    const size = measure(run);
    if (size <= room) { kept.push(run); room -= size; continue; }
    if (!run.href) {
      const part = graphemes(run.text).slice(0, room).join("");
      const word = part.replace(/\s+\S*$/, "");
      kept.push({ text: word.length > part.length / 2 ? word : part });
    }
    break;
  }
  while (kept.length && !kept.at(-1).text.trim()) kept.pop();
  if (kept.length) {
    const last = kept.at(-1);
    kept[kept.length - 1] = { ...last, text: last.text.replace(/[\s.,;:]+$/, "") };
  }
  return { runs: [...kept, { text: "…" }], cut: true };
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
    ? [{ text: `${run.text} (` }, { text: run.href, href: run.href }, { text: ")" }]
    : [run]));
}

/** The post's first heading or line, for a link card. */
export function titleOf(paragraphs, limit = 100) {
  return paragraphs.length ? plain(shorten(paragraphs[0].map(({ text }) => ({ text })), limit).runs) : "";
}

/**
 * What to say: a fragment in full, a thread by its opening, and of a post sent
 * as a link only its title or first words. A post sent as a thread is there in
 * full, whatever it is on the blyg. In one without a link, linked words are
 * only words; an address that stands in the text itself stays.
 */
export function wordsFor(item) {
  const written = paragraphsOf(item.content_md, item.origin);
  const paragraphs = item.noLink ? written.map((runs) => runs.map((run) => (run.href === run.text ? run : { text: run.text }))) : written;
  if (item.asLink) return { runs: [{ text: titleOf(paragraphs) }], paragraphs, whole: true };
  if (item.kind !== "thread") return { runs: joinParagraphs(paragraphs), paragraphs, whole: true };
  // The title of a thread stays on the blyg: elsewhere it starts like any other thread.
  const text = /^\s{0,3}#{1,6}\s/.test(item.content_md) ? paragraphs.slice(1) : paragraphs;
  if (item.asThread) return { runs: joinParagraphs(text), paragraphs: text, whole: true };
  return { runs: joinParagraphs(text.slice(0, 1)), paragraphs: text, whole: false };
}
