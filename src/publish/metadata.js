// What a post is, as linked data (JSON-LD): a block in its page, and all
// blocks together in posts.jsonld, for a knowledge graph to load.
import { pageOf } from "../blyg/item.js";
import { linksIn, textContent, withoutQuotes } from "./html.js";

export const FILE = "posts.jsonld";

/** Written into every block: parsers that load no remote contexts must understand it. */
export const CONTEXT = {
  "@vocab": "https://schema.org/",
  dcterms: "http://purl.org/dc/terms/",
  xsd: "http://www.w3.org/2001/XMLSchema#",
  url: { "@type": "@id" },
  datePublished: { "@type": "xsd:date" },
  dateModified: { "@type": "xsd:date" },
};

const NAME_LIMIT = 80;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const codePoints = (text) => [...text].length;

function cutName(line) {
  if (codePoints(line) <= NAME_LIMIT) return line;
  let cut = "";
  let left = NAME_LIMIT - 1;
  for (const { segment } of graphemes.segment(line)) {
    left -= codePoints(segment);
    if (left < 0) break;
    cut += segment;
  }
  // One endless word, such as an address, is cut where the room ends.
  if (line[cut.length] !== " " && cut.includes(" ")) cut = cut.slice(0, cut.lastIndexOf(" "));
  return `${cut.replace(/[\s,:;–—-]+$/, "")}…`;
}

/** Posts have no title, so the first line with words in it stands for one. */
export function nameOf(doc, labels) {
  const date = doc.created.slice(0, 10);
  if (doc.kind === "withdrawn") return `${labels.withdrawn}, ${date}`;
  const line = textContent(withoutQuotes(doc.content_html), { describePictures: true })
    .split("\n").find((text) => /[\p{L}\p{N}]/u.test(text));
  return line ? cutName(line) : `${labels.untitled}, ${date}`;
}

/** The address of one of the author's other works without what only leads to a place in it, or null. */
export function workAddress(address, works) {
  const work = works.find(({ prefix }) => address.startsWith(prefix));
  if (!work) return null;
  const [, base, query = ""] = /^([^?#]*)(?:\?([^#]*))?/.exec(address);
  const kept = query.split("&").filter((part) => work.keep?.includes(part.split("=")[0]));
  return kept.length ? `${base}?${kept.join("&")}` : base;
}

/** The page of a post on another blyg, or null; the address of its JSON file is never a stand-in. */
function foreignPage({ id, origin }, doc, held) {
  const file = new URL(`items/${id}.json`, origin).href;
  const cited = [doc.stub_of, doc.forked_from, ...doc.transclusions ?? []]
    .filter((reference) => reference?.id === id && reference.origin === origin).map((reference) => reference.cited?.url);
  const read = (held.get(id) ?? []).filter((item) => item.origin === origin).map((item) => item.page);
  const linked = linksIn(withoutQuotes(doc.content_html)).filter((href) => href.startsWith(origin) && href.includes(id));
  return [...cited, ...read, ...linked].find((address) => address && address !== file) ?? null;
}

/**
 * `held` are the posts in the reader, `topicsOf(id)` the topics chosen for a
 * post. Returns the blyg, its posts by id, the oldest first, and warnings.
 */
export function buildMetadata({ settings, documents, held, topicsOf }) {
  const { origin, works, labels } = settings;
  const author = { "@id": settings.authorId };
  const blyg = { "@id": origin, "@type": "Blog", name: settings.title, url: origin, author };
  const posts = new Map();
  const warnings = [];

  function describe(doc) {
    const address = pageOf(doc);
    if (!address) throw new Error(`${doc.id} has no page address`);
    const pageFor = (reference) => {
      const own = !reference.origin || reference.origin === origin;
      const target = own ? documents.get(reference.id) : null;
      const page = own ? target && pageOf(target) : foreignPage(reference, doc, held);
      if (!page) warnings.push({ id: doc.id, message: `The page of ${reference.id} is not known, so the metadata leaves it out` });
      return page;
    };
    const list = (key, addresses) => {
      const found = [...new Set(addresses)].filter((found) => found && found !== address);
      return found.length ? { [key]: found.map((id) => ({ "@id": id })) } : {};
    };
    const one = (key, page) => (page ? { [key]: { "@id": page } } : {});

    const gone = doc.kind === "withdrawn";
    const node = {
      "@id": address, "@type": "SocialMediaPosting", name: nameOf(doc, labels), url: address,
      ...(!gone && { genre: doc.kind }),
      datePublished: doc.created.slice(0, 10), dateModified: doc.updated.slice(0, 10), version: doc.version,
      author, isPartOf: { "@id": origin },
      ...(gone && { creativeWorkStatus: "Withdrawn" }),
      ...one("isBasedOn", doc.forked_from && pageFor(doc.forked_from)),
    };
    if (gone) return node;

    const answered = doc.stub_of?.id ? pageFor(doc.stub_of) : doc.stub_of?.url ?? doc.stub_of?.cited?.url;
    const copies = new Map((doc.syndication ?? []).map(({ url, version }) => [url, { "@id": url, version }]));
    return {
      ...node,
      ...list("dcterms:subject", topicsOf(doc.id)),
      ...one("parentItem", answered && (workAddress(answered, works) ?? answered)),
      ...list("sharedContent", (doc.transclusions ?? []).map(pageFor)),
      ...list("dcterms:references", [
        ...(doc.links ?? []).map(pageFor),
        ...linksIn(withoutQuotes(doc.content_html)).map((href) => workAddress(href, works)),
      ]),
      ...(copies.size && { workExample: [...copies.values()] }),
    };
  }

  const oldestFirst = [...documents.values()].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  for (const doc of oldestFirst) posts.set(doc.id, describe(doc));
  return { blyg, posts, warnings };
}

export const combined = ({ blyg, posts }) => ({ "@context": CONTEXT, "@graph": [blyg, ...posts.values()] });

const START = '<script type="application/ld+json">';
const END = "</script>";

/** The block for a page's head. A `<` in it could end the script early. */
export const blockFor = (node) => `${START}${JSON.stringify({ "@context": CONTEXT, ...node }).replaceAll("<", "\\u003c")}${END}\n`;

export function blocksIn(html) {
  return html.split(START).slice(1).map((rest) => JSON.parse(rest.slice(0, rest.indexOf(END))));
}
