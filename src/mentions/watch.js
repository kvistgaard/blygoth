// Looking for responses in blygs that are listed publicly but not followed.
// Only what appears after watching began is read, and nothing is stored but
// the version last seen.
import { parseItem } from "../blyg/item.js";
import { ITEM_ID, canonicalOrigin, parseManifest, surfaceOf } from "../blyg/origin.js";
import { parseFeed } from "../reader/feed.js";
import { eachLimited } from "../store.js";

export const DIRECTORY = "https://blygger.com/blygs.json";
const DAY = 24 * 60 * 60 * 1000;
const DOCUMENTS_PER_BLYG = 10;

export async function listedOrigins(fetchUrl, directory = DIRECTORY) {
  const response = await fetchUrl(directory);
  if (response.status !== 200) throw new Error(`The blyg directory answered ${response.status}`);
  const { blygs } = JSON.parse(response.text);
  if (!Array.isArray(blygs)) throw new Error("The blyg directory is not readable");
  return blygs.map((entry) => canonicalOrigin(entry?.origin)).filter(Boolean);
}

/** New item documents from `origins`. `watched` is updated in place. */
export async function newDocuments(origins, watched, { fetchUrl, now = Date.now() }) {
  const documents = [];
  await eachLimited(origins, 6, async (origin) => {
    const state = watched[origin] ??= { feed: null, item: null, manifestAt: 0, etag: null, seen: null, failures: 0, nextAt: 0 };
    if (state.nextAt > now) return;
    try {
      if (now - state.manifestAt >= DAY) {
        const manifest = parseManifest((await expectOk(fetchUrl(new URL("blyg.json", origin).href))).text);
        if (!manifest) throw new Error("no manifest");
        Object.assign(state, { feed: surfaceOf(origin, manifest).feed, item: manifest.item ?? null, manifestAt: now });
      }
      const response = await fetchUrl(state.feed, { headers: state.etag ? { "if-none-match": state.etag } : {} });
      if (response.status !== 304) {
        await expectOk(response);
        await readNew(origin, state, response, { fetchUrl, documents });
      }
      Object.assign(state, { failures: 0, nextAt: 0 });
    } catch {
      state.failures += 1;
      state.nextAt = now + Math.min(DAY, 2 ** state.failures * 60 * 60 * 1000);
    }
  });
  return documents;
}

async function expectOk(pending) {
  const response = await pending;
  if (response.status !== 200) throw new Error(`answered ${response.status}`);
  return response;
}

async function readNew(origin, state, response, { fetchUrl, documents }) {
  const feed = parseFeed(response.text, response.url);
  if (!feed) throw new Error("unreadable feed");
  const listed = {};
  for (const { blyg } of feed.entries) {
    if (blyg && ITEM_ID.test(blyg.id)) listed[blyg.id] = Math.max(listed[blyg.id] ?? 0, blyg.version);
  }
  const first = state.seen === null;
  const seen = state.seen ?? {};
  const fresh = first ? [] : Object.keys(listed).filter((id) => listed[id] > (seen[id] ?? 0));
  const next = { ...listed };
  const surface = surfaceOf(origin, state.item ? { item: state.item } : {});
  let complete = true;
  for (const [index, id] of fresh.entries()) {
    const document = index < DOCUMENTS_PER_BLYG ? await fetchUrl(surface.item(id)).catch(() => null) : null;
    const { item } = document?.status === 200 ? parseItem(document.text) : {};
    if (item?.id === id && item.origin === origin) documents.push(item);
    else {
      complete = false; // keep the old number, so the next check asks again
      if (seen[id]) next[id] = seen[id];
      else delete next[id];
    }
  }
  state.seen = next;
  state.unfinished = fresh.length > DOCUMENTS_PER_BLYG;
  state.etag = complete ? response.headers.etag ?? null : null;
}
