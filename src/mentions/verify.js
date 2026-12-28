// Believing a mention only when the sender's own item document names one of
// our posts (§15.4). Links on a page prove nothing.
import { findLink } from "../blyg/html.js";
import { isRepost, pageOf, parseItem, referencesOf } from "../blyg/item.js";
import { canonicalOrigin, defaultItemUrl, parseManifest, resolveUrl, surfaceOf } from "../blyg/origin.js";

const LIMITS = { maxRedirects: 3, timeoutMs: 5_000, maxBytes: 1_000_000 };

/** What the receiver knows about its own blyg. `items` are its item documents. */
export function describeOwnBlyg(origin, items, manifest = {}) {
  const surface = surfaceOf(origin, manifest);
  const addresses = new Map();
  const pins = new Set();
  const pages = new Map();
  for (const item of items) {
    pages.set(item.id, pageOf(item));
    for (const address of [pageOf(item), surface.item(item.id), defaultItemUrl(origin, item.id)]) {
      if (address) addresses.set(address, item.id);
    }
    for (const { version, pinned } of item.changelog ?? []) {
      if (!pinned) continue;
      pins.add(`${item.id}/${version}`);
      // A pinned version has a document and a page of its own (§15.3).
      for (const address of [surface.pin(item.id, version), resolveUrl(`v${version}/`, pageOf(item) ?? undefined)]) {
        if (address) addresses.set(address, item.id);
      }
    }
  }
  return {
    origin,
    has: (id) => pages.has(id),
    pageOf: (id) => pages.get(id) ?? null,
    isPinned: (id, version) => pins.has(`${id}/${version}`),
    /** The item an address belongs to, or null. */
    itemAt(address) {
      const url = resolveUrl(address);
      if (!url) return null;
      return addresses.get(url.split("#")[0]) ?? null;
    },
  };
}

/** How `item` refers to our post `id`: a relation, or null. */
export function relationTo(item, own, id) {
  return referencesOf(item).find((reference) =>
    reference.origin === own.origin && reference.id === id
    && (reference.relation !== "fork" || own.isPinned(id, reference.version)))?.relation ?? null;
}

/** Every post of ours that `item` refers to, each with its strongest relation. */
export function mentionsIn(item, own) {
  if (item.kind === "withdrawn") return [];
  const ids = new Set(referencesOf(item).filter((r) => r.origin === own.origin && own.has(r.id)).map((r) => r.id));
  return [...ids].flatMap((id) => {
    const relation = relationTo(item, own, id);
    return relation ? [toMention(item, own, id, relation)] : [];
  });
}

function toMention(item, own, target, relation) {
  const repost = (relation === "stub" || relation === "transclusion") && isRepost(item);
  const references = referencesOf(item).filter((r) => r.origin === own.origin && r.id === target);
  const quote = references.find((r) => r.relation === "transclusion");
  return {
    target, relation,
    // An answer that also shows our post is recorded as an answer, the stronger relation.
    quotes: Boolean(quote),
    // What they had read: a thread may have grown since.
    targetVersion: (quote ?? references.find((r) => r.relation === relation)).version,
    // Responses carry the sender's own words; links and reposts are notices (§15.5).
    class: relation === "link" || repost ? "notice" : "response",
    source: {
      origin: item.origin, id: item.id, version: item.version, kind: item.kind,
      page: pageOf(item), author: item.author ?? null,
    },
  };
}

/**
 * Check one claim. The status is `verified`, `gone` (the sender withdrew it),
 * `failed` (it does not name us) or `unreachable` (worth asking again).
 */
export async function verifyMention({ source, target }, own, fetchUrl) {
  const failed = (reason) => ({ status: "failed", reason });
  const id = own.itemAt(target);
  if (!id) return failed("the target is not one of our posts");

  const get = async (url) => {
    try {
      return await fetchUrl(url, LIMITS);
    } catch (error) {
      if (["private_address", "bad_scheme", "too_large"].includes(error.code)) throw error;
      return { status: 0 };
    }
  };
  const settle = (response) => {
    if (response.status === 404 || response.status === 410) return failed(`answered ${response.status}`);
    if (response.status !== 200) return { status: "unreachable", reason: `answered ${response.status}` };
    return null;
  };

  try {
    let response = await get(source);
    let problem = settle(response);
    if (problem) return problem;
    let { item } = parseItem(response.text);
    if (!item) {
      const alternate = resolveUrl(findLink(response.text, "alternate", ["application/json"]), response.url);
      if (!alternate) return failed("the page names no item document");
      response = await get(alternate);
      problem = settle(response);
      if (problem) return problem;
      ({ item } = parseItem(response.text));
      if (!item) return failed("the page names no item document");
    }

    const origin = canonicalOrigin(item.origin);
    if (response.url !== defaultItemUrl(origin, item.id)) {
      const manifest = await get(new URL("blyg.json", origin).href);
      if (manifest.status === 0 || manifest.status >= 500) return { status: "unreachable", reason: "no manifest" };
      const parsed = manifest.status === 200 ? parseManifest(manifest.text) : null;
      if (!parsed || surfaceOf(origin, parsed).item(item.id) !== response.url) {
        return failed("the document was not served by the blyg it claims");
      }
    }

    if (item.origin !== origin) return failed("the origin is not in its canonical form");
    if (item.origin === own.origin) return failed("our own post");
    if (item.kind === "withdrawn") {
      return { status: "gone", target: id, source: { origin: item.origin, id: item.id, version: item.version } };
    }
    const relation = relationTo(item, own, id);
    if (!relation) return { ...failed("the post does not name ours"), target: id, source: { origin: item.origin, id: item.id } };
    return { status: "verified", ...toMention(item, own, id, relation) };
  } catch (error) {
    return failed(error.message);
  }
}
