// From any address to something to follow (§12.1): deterministic, ordered and
// at most six fetches.
import { findLink } from "../blyg/html.js";
import { originOfManifest, parseManifest, resolveUrl } from "../blyg/origin.js";
import { parseFeed } from "./feed.js";

const MAX_FETCHES = 6;
const FEED_TYPES = ["application/rss+xml", "application/atom+xml"];

export class ResolveError extends Error {
  constructor(address, tried) {
    const trail = [...tried].map(([url, outcome]) => `${url} (${outcome})`).join(", ");
    super(`No blyg or feed found at ${address}. Tried: ${trail}`);
    this.name = "ResolveError";
  }
}

/** `{ type: "blyg" | "hopper" | "feed", ... }` */
export async function resolve(address, fetchUrl) {
  const input = new URL(address);
  input.search = "";
  input.hash = "";
  const candidate = new URL(input);
  if (!candidate.pathname.endsWith("/")) candidate.pathname += "/";

  const tried = new Map();
  const get = async (url) => {
    if (tried.has(url) || tried.size >= MAX_FETCHES) return null;
    tried.set(url, "no answer");
    try {
      const response = await fetchUrl(url);
      tried.set(url, response.status);
      return response.status === 200 ? response : null;
    } catch (error) {
      tried.set(url, error.message);
      return null;
    }
  };

  const asBlyg = (response) => {
    const manifest = response && parseManifest(response.text);
    if (!manifest) return null;
    const origin = originOfManifest(response.url);
    return matchHopper(input, origin, manifest) ?? { type: "blyg", origin, manifest };
  };
  const probe = async (url) => asBlyg(await get(url));

  const direct = await probe(new URL("blyg.json", candidate).href);
  if (direct) return direct;

  // The address as given keeps its query: a feed may live at one.
  const page = await get(new URL(address).href);
  let feed = null;
  if (page) {
    const parsed = parseFeed(page.text, page.url);
    if (parsed) {
      const upgraded = parsed.manifest && await probe(parsed.manifest);
      if (upgraded) return upgraded;
      feed = { type: "feed", feedUrl: page.url, title: parsed.title };
    } else {
      const named = resolveUrl(findLink(page.text, "blyg"), page.url);
      const target = named && await get(named);
      const found = asBlyg(target)
        ?? (named && await probe(new URL("blyg.json", named.endsWith("/") ? named : `${named}/`).href));
      if (found) return found;
    }
  }

  for (const path of ["/blyg/blyg.json", "/blyg.json"]) {
    const found = await probe(new URL(path, input.origin).href);
    if (found) return found;
  }

  if (feed) return feed;
  const advertised = page && resolveUrl(findLink(page.text, "alternate", FEED_TYPES), page.url);
  if (advertised) {
    // The page itself names this feed, so running out of fetches does not lose it.
    if (tried.size >= MAX_FETCHES) return { type: "feed", feedUrl: advertised, title: null };
    const response = await get(advertised);
    const parsed = response && parseFeed(response.text, response.url);
    if (parsed) return { type: "feed", feedUrl: response.url, title: parsed.title };
  }
  throw new ResolveError(address, tried);
}

/** Step 7: an address of one of the blyg's public lists follows that list only. */
function matchHopper(input, origin, manifest) {
  if (!Array.isArray(manifest.hoppers)) return null;
  const same = (a, b) => a !== null && a.replace(/\/$/, "") === b.replace(/\/$/, "");
  for (const hopper of manifest.hoppers) {
    const feed = resolveUrl(hopper?.feed, origin);
    if (feed && (feed === input.href || same(resolveUrl(hopper.page, origin), input.href))) {
      return { type: "hopper", origin, manifest, feedUrl: feed, title: hopper.title ?? null };
    }
  }
  return null;
}

