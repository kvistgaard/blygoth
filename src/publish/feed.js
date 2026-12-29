// feed.xml (§7), items/index.json (§6.2) and blyg.json (§6.1).
import { pageOf } from "../blyg/item.js";
import { labeller } from "./gaps.js";
import { captionOf, escapeHtml } from "./html.js";

export const GENERATOR = "blygoth/0.1.0";
export const HOME = "https://github.com/kvistgaard/blygoth";
const ENTRIES = 50;
// A thread that grows appears once per version, each time in full.
const FEED_BYTES = 1_500_000;

/** Newest first; of posts published together, threads come after what they quote, so they are newer. */
const newestFirst = (a, b) => b.at.localeCompare(a.at) || b.kind.localeCompare(a.kind) || b.id.localeCompare(a.id);

export const newestItems = (documents) => [...documents.values()]
  .map((doc) => ({ doc, at: doc.updated, kind: doc.kind, id: doc.id })).sort(newestFirst).map(({ doc }) => doc);

export function buildIndex(documents) {
  const items = newestItems(documents);
  return {
    updated: items[0]?.updated ?? null,
    items: items.map(({ id, kind, created, updated, version }) => ({ id, kind, created, updated, version })),
  };
}

/** `updated` moves on only when something in the manifest or an item did. */
export function buildManifest(settings, documents, before, now, hoppers = []) {
  const manifest = {
    blyg: "0.4", level: 2, generator: GENERATOR, generator_url: HOME,
    site: settings.origin, title: settings.title,
    ...(settings.publisher ?? settings.author ? { author: settings.publisher ?? settings.author } : {}),
    feed: "feed.xml", items: "items/index.json",
    ...(settings.webmention && { webmention: settings.webmention }),
    ...(hoppers.length && { hoppers }),
  };
  const { updated: last = null, ...rest } = before ?? {};
  const same = JSON.stringify(rest) === JSON.stringify(manifest);
  const newest = newestItems(documents)[0]?.updated ?? "";
  const time = new Date(now).toISOString().replace(/\.\d+Z$/, "Z");
  return { ...manifest, updated: same && last >= newest ? last : newest > time ? newest : time };
}

export const cdata = (text) => `<![CDATA[${text.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
export const rfc822 = (at) => new Date(at).toUTCString();

export function buildFeed(settings, documents, { description }) {
  const { origin, title } = settings;
  const events = [...documents.values()].flatMap((doc) => {
    // Of a withdrawn post only the withdrawal is left.
    const entries = doc.kind === "withdrawn" ? doc.changelog.slice(-1) : doc.changelog;
    return entries.map(({ version, at, note }) => ({ doc, version, at, note, kind: doc.kind, id: doc.id }));
  }).sort((a, b) => newestFirst(a, b) || b.version - a.version);

  const withLabels = labeller(documents);
  const items = [];
  let bytes = 0;
  for (const { doc, version, at, note } of events.slice(0, ENTRIES)) {
    const gone = doc.kind === "withdrawn";
    const words = gone ? "" : captionOf(doc.content_html, 80);
    const item = `<item>
<guid isPermaLink="false">blyg:${doc.id}:v${version}</guid>
<link>${escapeHtml(pageOf(doc))}</link>
<title>${escapeHtml(gone ? "withdrawn" : [note, words].filter(Boolean).join(" – ") || title)}</title>
<description>${gone ? "" : cdata(citation(doc) + withLabels(doc.content_html, doc.generated))}</description>
<pubDate>${rfc822(at)}</pubDate>${doc.author?.name ? `\n<dc:creator>${escapeHtml(doc.author.name)}</dc:creator>` : ""}
<blyg:id>${doc.id}</blyg:id>
<blyg:kind>${doc.kind}</blyg:kind>
<blyg:version>${version}</blyg:version>
<blyg:created>${doc.created}</blyg:created>
<blyg:item>${escapeHtml(origin)}items/${doc.id}.json</blyg:item>
</item>`;
    bytes += Buffer.byteLength(item);
    if (items.length && bytes > FEED_BYTES) break;
    items.push(item);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:blyg="https://blygger.org/ns/0.1" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${escapeHtml(title)}</title>
<link>${escapeHtml(origin)}</link>
<atom:link href="${escapeHtml(origin)}feed.xml" rel="self" type="application/rss+xml"/>
<description>${escapeHtml(description || title)}</description>
<language>${escapeHtml(settings.language)}</language>
<lastBuildDate>${rfc822(events[0]?.at ?? 0)}</lastBuildDate>
<blyg:level>2</blyg:level>
<blyg:manifest>${escapeHtml(origin)}blyg.json</blyg:manifest>
${items.join("\n")}
</channel>
</rss>
`;
}

/** What a post answers, as a line above it. */
export function citation(doc) {
  if (!doc.stub_of) return "";
  const { url, id, origin, cited } = doc.stub_of;
  const address = url ?? cited?.url ?? new URL(`items/${id}.json`, origin).href;
  const who = [cited?.author, cited?.source].filter(Boolean).join(", ");
  return `<p class="stub-cite"><span class="label">In response to</span> <a href="${escapeHtml(address)}">${escapeHtml(cited?.excerpt ?? address)}</a>${who ? ` (${escapeHtml(who)})` : ""}</p>\n`;
}
