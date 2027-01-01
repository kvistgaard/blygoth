// The pages people read. They are drawn again from the published files on
// every run, so a change of look reaches old posts too.
import MarkdownIt from "../vendor/markdown-it.js";
import { pageOf } from "../blyg/item.js";
import { COUNTED } from "../mentions/shown.js";
import { NETWORK_NAMES, publicCopies } from "../crosspost/names.js";
import { htmlWithoutPassages, labeller } from "./gaps.js";
import { bakesOf, captionOf, decodeEntities, escapeHtml, firstBlocks, headingOf, linksIn, listed, markLinks, markShownWords, textContent, withoutQuotes } from "./html.js";
import { notesIn as notesShownIn, withWholeNotes, wordsIfShown } from "./markdown.js";
import { GENERATOR, HOME, citation, newestItems } from "./feed.js";
import { FILE as METADATA_FILE, blockFor } from "./metadata.js";

const PER_PAGE = 20;
// The front page names the public hoppers from this many on. One line suits a
// few of them; many will need another design.
const HOPPERS_LISTED = 3;
// How much of its opening the stream shows of a thread with notes, in characters.
const OPENING = 500;
// Pages run only their own script and send nothing anywhere.
const POLICY = "default-src 'none'; img-src 'self' https:; media-src 'self' https:; style-src 'self'; font-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'";

const REFERENCES = '<details class="refs">';

const often = (count) => ["once", "twice"][count - 1] ?? `${count} times`;

const inline = new MarkdownIt({ html: false });

/** The lines under the title, one or a list. They may hold links: `Notes by [me](https://…)`. */
const subtitleLines = (settings) => [settings.subtitle ?? []].flat().map((line) => inline.renderInline(line));
export const subtitleHtml = (settings) => subtitleLines(settings).join("<br>\n");
/** What the blyg is, in words only: the first line. */
export const subtitleText = (settings) => textContent(subtitleLines(settings)[0] ?? "");

/** The name under which the blyg's own icon is published, if it has one. */
export const faviconOf = ({ favicon }) => (favicon ? `favicon${favicon.slice(-4)}` : null);

/**
 * `about(id)` gives what is not in the published files: `{ language, top,
 * thread }` of a post, `copies(id)` its copies on other networks,
 * `responses` those from other blygs that may be shown, by post, and
 * `metadata` what the pages say to programs.
 */
export function buildPages({ settings, documents, pins, about, copies, responses = new Map(), metadata, hoppers = [] }) {
  const { origin } = settings;
  const { timezone: timeZone } = settings;
  const days = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone });
  // Three letters for every month: "Sept" is the only one with four.
  const day = (at) => days.format(at).replace("Sept", "Sep");
  const hours = new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone });
  const zones = new Intl.DateTimeFormat("en-GB", { hour: "numeric", timeZoneName: "short", timeZone });
  const zoneAt = (at) => zones.formatToParts(at).find(({ type }) => type === "timeZoneName").value;
  /** In the author's time zone. In a browser, times.js puts the reader's in its place. */
  const moment = (iso) => {
    const at = new Date(iso);
    return `${day(at)}, ${hours.format(at)}\u00a0${zoneAt(at)}`;
  };
  const date = (at) => `<time datetime="${at}" data-local>${moment(at)}</time>`;
  const subtitle = subtitleHtml(settings);
  const favicon = faviconOf(settings);
  const pages = new Map();
  const withLabels = labeller(documents);
  const link = (href, html) => `<a href="${escapeHtml(href)}">${html}</a>`;

  // Pictures get relative addresses, so that a page also works from a folder on a computer.
  function page(path, { title, description, head = "", body, language, canonical = path }) {
    const up = "../".repeat(path.split("/").length - 1) || "./";
    const address = escapeHtml(new URL(canonical, origin).href);
    const name = path === "" ? "h1" : "p";
    pages.set(`${path}index.html`, `<!DOCTYPE html>
<html lang="${escapeHtml(language ?? settings.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${address}">
<meta name="generator" content="${GENERATOR}">
<link rel="canonical" href="${address}">
${head}<link rel="blyg" href="${escapeHtml(origin)}blyg.json">
<link rel="alternate" type="application/rss+xml" title="${escapeHtml(settings.title)}" href="${escapeHtml(origin)}feed.xml">
${settings.webmention ? `<link rel="webmention" href="${escapeHtml(new URL(settings.webmention, origin).href)}">\n` : ""}${favicon ? `<link rel="icon" href="${up}${favicon}">\n` : ""}<link rel="stylesheet" href="${up}style.css">
<script src="${up}theme.js"></script>
${/ data-(local|at)\b/.test(body) ? `<script src="${up}times.js" defer></script>\n` : ""}${body.includes(" data-preview=") ? `<script src="${up}preview.js" defer></script>\n` : ""}</head>
<body>
<div class="blyg">
<header class="blyg-header bare"></header>
<div class="masthead"><div class="masthead-text">
<${name} class="site-name"><a href="${up}">${escapeHtml(settings.title)}</a></${name}>
${subtitle ? `<p class="author-bio">${subtitle}</p>\n` : ""}</div></div>
<main>
${body.replaceAll(`src="${escapeHtml(origin)}media/`, `src="${up}media/`)}
</main>
<div class="foot"><p class="colophon"><a href="${up}feed.xml">RSS</a> · Published with ${settings.link_to_blygoth ? link(HOME, "blygoth") : "blygoth"}, using the <a href="https://blygger.org/">Blygger protocol</a></p></div>
</div>
</body>
</html>
`);
  }

  function alsoOn(id, words) {
    const named = publicCopies(copies(id)).map(([network, copy]) => link(copy.url, escapeHtml(NETWORK_NAMES[network] ?? network)));
    return named.length ? `${words} ${listed(named)}` : "";
  }

  /** The public hoppers of a post, but not the one whose page it is shown on. */
  function inHoppers(id, except) {
    const named = hoppers.filter((hopper) => hopper !== except && hopper.members.some(({ doc }) => doc.id === id)).map(hopperLink);
    return named.length ? `In the hopper${named.length > 1 ? "s" : ""} ${listed(named)}` : "";
  }
  const hopperLink = ({ page: address, title }) => link(new URL(address, origin).href, escapeHtml(title));

  /** What readers call it. A withdrawn one is known only by its page. */
  const wordOf = (doc) => (doc.page.startsWith("t/") ? "thread" : "note");
  /** "2 notes and 1 thread". */
  const counted = (docs) => ["note", "thread"].map((word) => [word, docs.filter((doc) => wordOf(doc) === word).length])
    .filter(([, many]) => many).map(([word, many]) => `${many} ${word}${many === 1 ? "" : "s"}`).join(" and ");

  /** The post of this blyg at an address, as `{ doc, version }`, or null. */
  function postAt(address) {
    if (!address.startsWith(origin)) return null;
    const [, folder, id, version, note] = /^([ft])\/([^/#?]+)\/?(?:v(\d+)\/?)?(?:#note-(\w+))?/.exec(address.slice(origin.length)) ?? [];
    const post = documents.get(id);
    if (!post?.page.startsWith(`${folder}/`)) return null;
    const doc = version ? pins.get(`${id}/v${version}`) : documents.get(note) ?? post;
    return doc ? { doc, version } : null;
  }

  const shownWords = new Map();
  /** The words that stand for a note of this blyg in others, as HTML, or null. */
  function wordsFor(doc) {
    if (!shownWords.has(doc)) {
      const words = doc.kind === "fragment" ? wordsIfShown({ id: doc.id, origin: null, kind: doc.kind, html: doc.content_html }) : null;
      shownWords.set(doc, words && escapeHtml(words));
    }
    return shownWords.get(doc);
  }

  /** For a link to a post of this blyg: what a reader is told before following it. */
  function preview(address) {
    const { doc, version } = postAt(address) ?? {};
    if (!doc) return null;
    if (doc.kind === "withdrawn") return { "data-preview": `This ${wordOf(doc)} was withdrawn`, "data-at": doc.updated, "data-when": moment(doc.updated) };
    const kind = doc.kind === "thread" ? "Thread" : "Note";
    const at = version ? doc.at : doc.created;
    return {
      "data-preview": captionOf(doc.content_html, 140) || "A picture",
      "data-about": `${kind}${version ? `, version ${version}` : ""}`,
      "data-at": at, "data-when": moment(at),
    };
  }

  /** Where a note comes from that can be read already. */
  function whence(doc) {
    const thread = documents.get(about(doc.id).thread);
    const isIn = thread && thread.kind !== "withdrawn" && isNoteIn(doc, thread);
    return {
      "data-preview": isIn ? titleOf(thread) : "Another note", ...(isIn && { "data-about": "A note in this thread" }),
      "data-at": doc.created, "data-when": moment(doc.created),
    };
  }
  /** The line under a note that is shown where it doesn't belong: it leads to the note. */
  const leadingTo = (doc, words) => markLinks(link(pageOf(doc), words).replace("<a ", '<a class="to-note" '), () => whence(doc));

  /**
   * The HTML of a post with all of each note that it shows on a line of its
   * own. In the published post this is a link with the note's words, because
   * in the protocol only threads quote (§10.1); how a page looks is its own (§4).
   */
  function withWhole(doc, seen = new Set([doc.id])) {
    const sources = [doc, ...(doc.transclusions ?? []).filter((t) => !t.origin).map(({ id }) => documents.get(id))].filter((source) => source?.content_md);
    const noteOf = (id) => {
      const note = documents.get(id);
      return note?.kind === "fragment" ? { id, origin: null, kind: note.kind, html: note.content_html } : null;
    };
    const shown = new Set(sources.flatMap((source) => [...notesShownIn(source.content_md, noteOf)].map(({ id }) => id)));
    if (!shown.size) return doc.content_html;
    const noteAt = (href, words) => {
      const note = postAt(decodeEntities(href))?.doc;
      return note && shown.has(note.id) && words === wordsFor(note) ? note : null;
    };
    const html = withWholeNotes(doc.content_html, (href, words) => {
      const note = noteAt(href, words);
      if (!note || seen.has(note.id)) return null;
      return `<blockquote class="shown-note">\n${withWhole(note, new Set([...seen, note.id]))}<p class="provenance">${leadingTo(note, date(note.created))}</p>\n</blockquote>`;
    });
    // Within a line, its words are all there is, so a reader is told where they come from.
    return markLinks(html, (href, words) => { const note = noteAt(href, words); return note && whence(note); });
  }

  /** The address of a post itself; a note in a thread has one too. */
  const permalink = (doc) => (doc.kind === "withdrawn" ? "" : `<a class="permalink" href="${escapeHtml(pageOf(doc))}">Permalink</a>`);

  /** Does this quote show one of the notes written for this thread? */
  const isOwnNote = (bake, thread) => !bake.origin && !bake.partial && about(bake.id).thread === thread;

  /** Says that a note in a thread is not as it was added, if the thread shows its current version. */
  function changed({ id, version }) {
    const note = documents.get(id);
    return note.version === version && note.updated !== note.created ? `changed ${date(note.updated)}` : "";
  }

  /**
   * The post with a line under each quote that says where it comes from, and
   * with what is to be shown `under` the opening and the notes of a thread, and
   * `beside` the notes.
   */
  function withSources(doc, under = new Map(), beside = new Map()) {
    let html = doc.content_html;
    const bakes = bakesOf(html);
    const firstNote = bakes.findIndex((bake) => isOwnNote(bake, doc.id));
    for (let i = bakes.length - 1; i >= 0; i--) {
      const { id, label, start, innerStart, innerEnd } = bakes[i];
      const isOwn = isOwnNote(bakes[i], doc.id);
      const isShown = !isOwn && !bakes[i].origin && !bakes[i].partial && documents.get(id)?.kind === "fragment";
      const cited = doc.transclusions?.[i]?.cited;
      const from = doc.transclusions?.[i]?.origin;
      let line;
      if (from) {
        const address = cited?.url ?? new URL(`items/${id}.json`, from).href;
        line = `${link(address, "Quoting")} ${link(from, `<bdi>${escapeHtml(label ?? cited?.author ?? cited?.source ?? new URL(from).host)}</bdi>`)}`;
      } else {
        const source = documents.get(id);
        if (!source) continue;
        const words = label ? escapeHtml(label) : date(source.created);
        // A note of the thread has its permalink at the end of the line.
        line = [isOwn || source.kind === "withdrawn" ? words : isShown ? leadingTo(source, words) : link(pageOf(source), words), isOwn && changed(bakes[i]), alsoOn(id, "Also on"), isOwn && inHoppers(id), isOwn && permalink(source)].filter(Boolean).join(" · ");
      }
      html = `${html.slice(0, innerEnd)}<p class="provenance">${line}</p>\n${(isOwn && under.get(id)) || ""}${html.slice(innerEnd)}`;
      if (isOwn) html = `${html.slice(0, start)}<blockquote id="${placeOf(id)}"${html.slice(start + "<blockquote".length, innerStart)}${beside.get(id) ?? ""}${html.slice(innerStart)}`;
      else if (isShown) html = `${html.slice(0, start)}<blockquote class="shown-note ${html.slice(start + '<blockquote class="'.length)}`;
      if (i === firstNote) html = `${html.slice(0, start)}${under.get("") ?? ""}${html.slice(start)}`;
    }
    return html;
  }

  /** Where a note stands on the page of its thread. */
  const placeOf = (id) => `note-${id}`;

  /** The notes of a thread that can still be read, and the newest one added to it. */
  function notesIn(doc) {
    const own = bakesOf(doc.content_html).filter((bake) => isOwnNote(bake, doc.id));
    const readable = own.filter(({ id }) => documents.has(id) && documents.get(id).kind !== "withdrawn");
    const newest = readable.reduce((a, b) => (a && documents.get(a.id).created > documents.get(b.id).created ? a : b), null);
    // The opening is a note too, for those who read it, unless it is only a title.
    const isNote = own[0] && /\n/.test(textContent(doc.content_html.slice(0, own[0].start), { describePictures: true }));
    return { first: own[0], readable, count: readable.length + (isNote ? 1 : 0), newest };
  }

  /** What the stream shows of a post: all of it, or of a thread with notes how it opens and its newest note. */
  function inShort(doc, { first, newest, count }) {
    if (!first) return withSources(doc);
    const opening = doc.content_html.slice(0, first.start);
    const start = withSources({ ...doc, content_html: newest ? firstBlocks(opening, OPENING) : opening });
    if (!newest) return start;
    const note = documents.get(newest.id);
    const line = [link(`${pageOf(doc)}#${placeOf(newest.id)}`, date(note.created)), changed(newest), alsoOn(newest.id, "Also on"), permalink(note)].filter(Boolean).join(" · ");
    const more = count > 1 ? `<p class="whole-thread">${link(pageOf(doc), "Read the whole thread")}</p>\n` : "";
    return `${start}${more}${doc.content_html.slice(newest.start, newest.innerEnd)}<p class="provenance">${line}</p>
</blockquote>
`;
  }

  function article(published, { inStream, version = null, under, beside, count: responded = "", hopper = null }) {
    // A version that is kept is shown as it was published (§8.4).
    const whole = version ? published.content_html : withWhole(published);
    const doc = { ...published, content_html: markLinks(withLabels(whole, published.generated), preview) };
    const { language, top } = about(doc.id);
    const address = pageOf(doc);
    if (doc.kind === "withdrawn") {
      return `<article class="fragment withdrawn">
<div class="item-content"><p>This ${wordOf(doc)} was withdrawn.</p></div>
<p class="timestamps">${date(doc.updated)}</p>
${versionLine(doc, version)}</article>`;
    }
    const notes = notesIn(doc);
    let html = markShownWords(inStream ? inShort(doc, notes) : withSources(doc, under, beside));
    if (inStream) {
      html = html.replace(/^(\s*<h([1-6])>)([\s\S]*?)(<\/h\2>)/, (whole, start, _level, words, end) =>
        (words.includes("<a ") ? whole : `${start}<a class="item-title" href="${escapeHtml(address)}">${words}</a>${end}`));
    }
    const latest = doc.updated !== doc.created;
    const { count } = notes;
    const added = notes.newest && date(documents.get(notes.newest.id).created);
    const chip = inStream && top && !hopper ? "Kept at top" : inStream && doc.kind === "thread" ? "Thread" : null;
    const alsoResponded = responded && ` · ${responded}`;
    const when = version ? date(version.at)
      : notes.newest && inStream ? `${link(address, count === 1 ? "1 note" : `${count} notes`)}${alsoResponded}<br>Latest added ${added}`
        : notes.newest ? `Started ${date(doc.created)}, latest note ${added}`
          : `${date(doc.created)}${latest ? `, changed ${date(doc.updated)}` : ""}${alsoResponded}`;
    const elsewhere = version ? "" : alsoOn(doc.id, notes.newest ? "Also a thread on" : "Also on");
    const hopperLine = version ? "" : inHoppers(doc.id, hopper);
    // Away from its thread, a note says where it comes from.
    const thread = version ? null : documents.get(about(doc.id).thread);
    const from = thread && isNoteIn(doc, thread)
      ? markLinks(`From the thread ${link(`${pageOf(thread)}#${placeOf(doc.id)}`, escapeHtml(titleOf(thread)))}`, () => preview(pageOf(thread))) : "";
    const more = `${chip ? `<span class="kind-chip">${chip}</span>\n` : ""}<p class="timestamps">${when}</p>
${notes.newest ? "" : versionLine(doc, version)}${elsewhere ? `<p class="also-on">${elsewhere}</p>\n` : ""}${from ? `<p class="from-thread">${from}</p>\n` : ""}${hopperLine ? `<p class="in-hoppers">${hopperLine}</p>\n` : ""}<p>${permalink(doc)}</p>${beside?.get("") ? `\n${beside.get("").trimEnd()}` : ""}`;
    // The words about a passage by AI, and where a note is referenced, also stand in the margin, below these. For that, these come first.
    const hasLabel = html.includes('<p class="ai-label">') || html.includes(REFERENCES);
    return `<article class="${doc.kind}${hasLabel ? " with-label" : ""}"${language && language !== settings.language ? ` lang="${escapeHtml(language)}"` : ""}>
${citation(doc)}${hasLabel ? `<div class="about">\n${more}\n</div>\n` : ""}<div class="item-content">
${html}</div>
${hasLabel ? "" : `${more}\n`}</article>`;
  }

  /** Only versions that are promised for good are ever named besides the current one. */
  function versionLine(doc, shown) {
    const current = shown?.version ?? doc.version;
    const pinned = (doc.changelog ?? []).filter((entry) => entry.pinned).map((entry) => entry.version);
    if (current === 1 && !pinned.length) return "";
    const copy = (version, words) => link(new URL(`v${version}/`, pageOf(doc)).href, words);
    const others = pinned.filter((version) => version !== current).map((version) => copy(version, `version ${version}`));
    const pins = [
      !shown && pinned.includes(current) ? ` (${copy(current, "permanent copy")})` : "",
      others.length ? `, see also ${listed(others)}` : "",
    ].join("");
    const note = shown ? shown.note : doc.changelog.at(-1).note;
    return `<p class="version-line"><span class="vlabel">Version ${current}</span>${pins ? `<span class="pins">${pins}</span>` : ""}</p>
${note ? `<p class="version-note">“${escapeHtml(note)}”</p>\n` : ""}`;
  }

  const linesOf = (heading, lines) => (lines.length ? `\n<section class="responses">\n<h2>${heading}</h2>\n<ul>\n${lines.join("\n")}\n</ul>\n</section>` : "");

  /**
   * Who responded to a post: `under` its parts, by note ("" is the opening of
   * a thread), and `below` the whole; `count` says how many there are, for the
   * stream. This is only on the pages: the post's own files, the feed and the
   * metadata say nothing of it (§15.5).
   */
  function responsesTo(doc) {
    const under = new Map();
    if (!settings.responses || doc.kind === "withdrawn") return { under, below: "", count: "" };
    const notes = notesIn(doc).readable.map(({ id }) => documents.get(id));
    const rest = [];
    for (const target of [doc, ...notes]) {
      const theirs = (responses.get(target.id) ?? []).map(({ page: address, blyg, word, at, name, host, version }) => ({
        at, version, word, address,
        html: `${link(address, word)} by ${link(blyg, name ? `<bdi>${escapeHtml(name)}</bdi>` : escapeHtml(host))} · ${date(at)}`,
      }));
      for (const response of theirs) {
        const place = target === doc ? endOf(doc, response.version, notes) : target.id;
        if (place === null) rest.push(response);
        else under.set(place, [...under.get(place) ?? [], response]);
      }
    }
    const inOrder = (list) => list.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const placed = ["", ...notes.map(({ id }) => id)].flatMap((place) => inOrder(under.get(place) ?? []));
    const theirs = [...placed, ...inOrder(rest)];
    // The count leads to the first of each kind.
    for (const word of new Set(theirs.map((response) => response.word))) theirs.find((response) => response.word === word).id = placeOfFirst(word);
    const mark = ({ id }) => (id ? ` id="${id}"` : "");
    for (const [place, list] of under) under.set(place, list.map((response) => `<p class="provenance"${mark(response)}>${response.html}</p>\n`).join(""));
    const items = (list) => inOrder(list).map((response) => `<li${mark(response)}>${response.html}</li>`);
    return { under, below: linesOf("Responses", items(rest)), count: countOf(doc, theirs) };
  }

  const placeOfFirst = (word) => `first-${word.toLowerCase()}`;

  /** "quoted twice · mentioned once": each post counts once, as a quote if it quotes at all. */
  function countOf(doc, theirs) {
    const counted = new Set();
    return COUNTED.flatMap((word) => {
      const posts = new Set(theirs.filter((response) => response.word === word && !counted.has(response.address)).map(({ address }) => address));
      for (const address of posts) counted.add(address);
      return posts.size ? [link(`${pageOf(doc)}#${placeOfFirst(word)}`, `${word.toLowerCase()} ${often(posts.size)}`)] : [];
    }).join(" · ");
  }

  /**
   * Where a version of a thread ended, if notes were added after it: the id of
   * its last note, or "" for the opening. Null if it is still the whole thread.
   */
  function endOf(thread, version, notes) {
    const at = thread.changelog.find((entry) => entry.version === version)?.at;
    if (!at || notes.every((note) => note.created <= at)) return null;
    return notes.findLast((note) => note.created <= at)?.id ?? "";
  }

  /** Is this one of the notes written for this thread, and still in it? */
  const isNoteIn = (note, thread) => about(note.id).thread === thread.id
    && Boolean(thread.transclusions?.some(({ id, origin: from }) => id === note.id && !from));

  let references = null;
  /** The posts of this blyg that show, quote, link to or answer this one, oldest first. */
  function referencesTo(doc) {
    if (!references) {
      references = new Map();
      for (const from of documents.values()) {
        if (from.kind === "withdrawn") continue;
        const ids = new Set([...from.transclusions ?? [], from.stub_of, from.forked_from]
          .filter((reference) => reference?.id && (reference.origin ?? origin) === origin).map(({ id }) => id));
        for (const address of linksIn(withoutQuotes(from.content_html))) ids.add(postAt(address)?.doc.id);
        for (const id of ids) references.set(id, [...references.get(id) ?? [], from]);
      }
    }
    return (references.get(doc.id) ?? []).filter((from) => from.id !== doc.id && !isNoteIn(doc, from))
      .sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  }

  /** "Referenced in 2 notes", which opens the list of them. */
  function referencesLine(doc) {
    const from = doc.kind === "withdrawn" ? [] : referencesTo(doc);
    if (!from.length) return "";
    const lines = from.map((other) => `<li>${markLinks(link(pageOf(other), escapeHtml(titleOf(other) || "A picture")), preview)}<small>${wordOf(other) === "thread" ? "Thread" : "Note"}, ${date(other.created)}</small></li>`);
    return `${REFERENCES}<summary>Referenced in ${counted(from)}</summary>\n<ul>\n${lines.join("\n")}\n</ul>\n</details>\n`;
  }

  /** Where a post and the notes in it are referenced, by id; "" is the post itself. */
  const allReferences = (doc) => new Map([["", referencesLine(doc)], ...(doc.kind === "thread" ? notesIn(doc).readable.map(({ id }) => [id, referencesLine(documents.get(id))]) : [])]);

  const back = `<p class="back"><a href="${escapeHtml(origin)}">All posts</a></p>\n`;
  const titleOf = (doc) => (doc.kind === "withdrawn" ? "Withdrawn" : headingOf(doc.content_html) ?? captionOf(doc.content_html, 60));
  const summaryOf = (doc) => (doc.kind === "withdrawn" ? `This ${wordOf(doc)} was withdrawn.` : captionOf(doc.content_html.replace(/^\s*<h([1-6])>[\s\S]*?<\/h\1>/, "") || doc.content_html, 200));
  // A preview elsewhere has no label, so a text by AI is not in it.
  const previewOf = (doc, version) => {
    const own = { ...doc, content_html: htmlWithoutPassages(doc.content_html) };
    return { title: [titleOf(own), version, settings.title].filter(Boolean).join(" – "), description: summaryOf(own) || settings.title };
  };
  const isRelative = (doc) => !/^https?:/.test(doc.page);

  for (const doc of documents.values()) {
    if (!isRelative(doc)) continue;
    const { under, below } = responsesTo(doc);
    page(doc.page, {
      ...previewOf(doc), language: about(doc.id).language,
      head: `<link rel="alternate" type="application/json" href="${escapeHtml(origin)}items/${doc.id}.json">\n${blockFor(metadata.posts.get(doc.id))}`,
      body: back + article(doc, { inStream: false, under, beside: allReferences(doc) }) + below,
    });
    for (const { version } of doc.changelog.filter((entry) => entry.pinned)) {
      const pinned = pins.get(`${doc.id}/v${version}`);
      if (!pinned) continue;
      const frozen = { ...pinned, page: doc.page, created: doc.created, updated: pinned.at, changelog: doc.changelog };
      page(`${doc.page}v${version}/`, {
        ...previewOf(frozen, `version ${version}`),
        language: about(doc.id).language, canonical: doc.page,
        body: `<p class="pinned-banner">This is version ${version}, kept as it was. ${link(pageOf(doc), "See the current version")}</p>\n${article(frozen, { inStream: false, version: pinned })}`,
      });
    }
  }

  for (const hopper of hoppers) {
    const { title, description, members } = hopper;
    const feed = escapeHtml(new URL(`${hopper.page}feed.xml`, origin).href);
    page(hopper.page, {
      title: `${title} – ${settings.title}`, description: textContent(description).replaceAll("\n", " ") || title,
      head: `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(`${title} – ${settings.title}`)}" href="${feed}">\n`,
      body: `${back}<header class="hopper">
<h1>${escapeHtml(title)}</h1>
${description ? `<div class="hopper-about">${description}</div>\n` : ""}<p>${counted(members.map(({ doc }) => doc))} · <a href="${feed}">RSS</a></p>
</header>
${members.map(({ doc }) => article(doc, { inStream: true, count: responsesTo(doc).count, hopper })).join("\n")}`,
    });
  }
  const hopperList = hoppers.length >= HOPPERS_LISTED ? `<nav class="hoppers">Hoppers: ${hoppers.map(hopperLink).join(" · ")}</nav>\n` : "";

  const shown = newestItems(documents).filter((doc) => {
    if (doc.kind === "withdrawn") return false;
    // A note that has its place in a thread is read there.
    const thread = documents.get(about(doc.id).thread);
    return !thread?.transclusions?.some((t) => t.id === doc.id && !t.origin);
  });
  const ordered = [...shown.filter((doc) => about(doc.id).top), ...shown.filter((doc) => !about(doc.id).top)];
  const count = Math.max(1, Math.ceil(ordered.length / PER_PAGE));
  for (let n = 1; n <= count; n++) {
    const part = ordered.slice((n - 1) * PER_PAGE, n * PER_PAGE);
    const older = n < count ? `\n<footer class="older"><a href="${escapeHtml(origin)}page/${n + 1}/">Older posts</a></footer>` : "";
    page(n === 1 ? "" : `page/${n}/`, {
      title: n === 1 ? settings.title : `${settings.title} – page ${n}`,
      description: subtitleText(settings) || settings.title,
      head: n === 1 ? `<link rel="alternate" type="application/ld+json" href="${METADATA_FILE}">\n${blockFor(metadata.blyg)}` : "",
      body: (n === 1 ? hopperList : back) + (part.map((doc) => article(doc, { inStream: true, count: responsesTo(doc).count })).join("\n") || '<p class="withdrawn">Nothing is published yet.</p>') + older,
    });
  }
  return pages;
}
