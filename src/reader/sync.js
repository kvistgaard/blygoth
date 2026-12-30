// Keeping local copies of what is followed (§13). The feed only says that
// something may have changed; the archive index finds everything that did, and
// nothing but a fetched item document changes what is stored.
import { createHash } from "node:crypto";
import { contentHash, isRepost, pageOf, parseItem } from "../blyg/item.js";
import { ITEM_ID, originOfManifest, parseManifest, surfaceOf } from "../blyg/origin.js";
import { headingOf, shortened, textContent } from "../publish/html.js";
import { eachLimited } from "../store.js";
import { parseFeed } from "./feed.js";
import { resolve } from "./resolve.js";

const DAY = 24 * 60 * 60 * 1000;
const FIRST_RETRY = 15 * 60 * 1000;
const DOCUMENTS_PER_CHECK = 40;
const TRIES_PER_DOCUMENT = 5;
const FEED_HTML_LIMIT = 20_000;
const DISCREPANCIES_KEPT = 50;
// In characters: posts up to this length are in the timeline whole, others with their first words.
const SHORT = 1500;
const FIRST_WORDS = 400;

const shortHash = (text, length) => createHash("sha256").update(text).digest("hex").slice(0, length);
export const keyOf = ({ type, origin, feedUrl }) => shortHash([type, origin ?? "", feedUrl ?? ""].join("|"), 16);

const stateName = (key) => `following/${key}`;
export const itemName = (key, id) => `items/${key}/${id}`;

/** Follow an address. Following the same thing twice changes nothing. */
export async function follow(address, { store, fetchUrl, now = Date.now() }) {
  const found = await resolve(address, fetchUrl);
  const { type, origin = null, feedUrl = null } = found;
  const key = keyOf(found);
  const existing = await store.read(stateName(key));
  if (existing) return existing;
  const state = {
    key, type, origin, feedUrl,
    title: (type === "blyg" ? found.manifest.title : found.title) ?? origin ?? feedUrl,
    manifest: found.manifest ?? null,
    manifestAt: now, indexAt: 0, nextAt: 0, failures: 0, problem: null,
    etag: null, lastModified: null, newest: null, retries: {}, unfinished: false,
    lossy: false, discrepancies: [], items: {}, followedAt: now,
  };
  await store.write(stateName(key), state);
  return state;
}

export async function unfollow(key, { store }) {
  for (const name of await store.list(`items/${key}`)) await store.remove(name);
  await store.remove(stateName(key));
}

export async function subscriptions(store) {
  const names = await store.list("following");
  return Promise.all(names.map((name) => store.read(name)));
}

/** Check everything that is due. Returns what changed, for the caller to act on. */
export async function checkAll({ store, fetchUrl, now = Date.now(), force = false }) {
  const changes = [];
  await eachLimited(await subscriptions(store), 6, async (state) => {
    if (!force && state.nextAt > now) return;
    changes.push(...await checkOne(state, { store, fetchUrl, now }));
  });
  return changes;
}

export async function checkOne(state, { store, fetchUrl, now = Date.now() }) {
  const context = { state, store, fetchUrl, now, changes: [] };
  try {
    await (state.type === "blyg" ? checkBlyg(context) : checkFeed(context));
    Object.assign(state, { failures: 0, nextAt: 0, problem: null });
  } catch (error) {
    // A failed check never touches stored items; it only slows down the next one.
    state.failures += 1;
    state.problem = error.message;
    const wait = Math.max(FIRST_RETRY * 2 ** Math.min(state.failures - 1, 6), error.retryAfterMs ?? 0);
    state.nextAt = now + Math.min(wait, DAY);
  }
  await store.write(stateName(state.key), state);
  return context.changes;
}

function requireOk(response, what) {
  if (response.status === 200) return response;
  const error = new Error(`${what} answered ${response.status}`);
  const after = response.headers["retry-after"];
  if (after && (response.status === 429 || response.status === 503)) {
    const wait = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
    if (wait > 0) error.retryAfterMs = wait;
  }
  throw error;
}

/** The feed if it changed, or null when the server says it did not. */
async function changedFeed({ state, fetchUrl }, url) {
  const headers = {};
  if (state.etag) headers["if-none-match"] = state.etag;
  if (state.lastModified) headers["if-modified-since"] = state.lastModified;
  const response = await fetchUrl(url, { headers });
  if (response.status === 304) return null;
  requireOk(response, "The feed");
  return {
    feed: parseFeed(response.text, response.url),
    validators: { etag: response.headers.etag ?? null, lastModified: response.headers["last-modified"] ?? null },
  };
}

async function checkBlyg(context) {
  const { state, now } = context;
  if (now - state.manifestAt >= DAY) await refreshManifest(context);
  const surface = surfaceOf(state.origin, state.manifest);

  // Without a usable feed, the index alone still finds every change.
  let update = null;
  let feedFailure = null;
  try {
    update = await changedFeed(context, surface.feed);
  } catch (error) {
    feedFailure = error;
  }
  const entries = update?.feed?.entries.filter((entry) => entry.blyg && ITEM_ID.test(entry.blyg.id)) ?? [];
  const gap = update !== null && (!update.feed || !state.newest || !entries.some((e) => e.guid === state.newest));
  const indexDue = feedFailure || gap || state.unfinished
    || Object.keys(state.retries).length > 0 || now - state.indexAt >= DAY;

  const wanted = new Map(entries.map(({ blyg }) => [blyg.id, 0]));
  for (const { blyg } of entries) wanted.set(blyg.id, Math.max(wanted.get(blyg.id), blyg.version));
  if (indexDue) {
    const index = await readIndex(context, surface.index);
    state.lossy = index === null;
    if (index === null && feedFailure) throw feedFailure;
    for (const { id, version } of index ?? []) {
      wanted.set(id, Math.max(wanted.get(id) ?? 0, version));
      const known = state.items[id];
      if (known && version < known.version) report(context, id, version, "the origin lists an older version than one already seen");
    }
    state.indexAt = now;
  }

  const outdated = [...wanted].filter(([id, version]) => version > (state.items[id]?.version ?? 0));
  for (const [id, version] of outdated.slice(0, DOCUMENTS_PER_CHECK)) {
    await fetchItem(context, surface.item(id), id, version);
  }
  state.unfinished = outdated.length > DOCUMENTS_PER_CHECK;
  if (update) {
    Object.assign(state, update.validators);
    if (entries.length) state.newest = entries[0].guid;
  }
}

async function refreshManifest({ state, fetchUrl, now, ...context }) {
  const response = requireOk(await fetchUrl(new URL("blyg.json", state.origin).href), "The manifest");
  const manifest = parseManifest(response.text);
  if (!manifest) throw new Error("The manifest is not readable");
  const origin = originOfManifest(response.url);
  if (origin !== state.origin) {
    // A move is an identity change, so it waits for the reader's owner (§12.2).
    report({ state, now, ...context }, null, null, `the blyg now answers from ${origin}`);
  } else {
    state.manifest = manifest;
    if (typeof manifest.title === "string" && manifest.title) state.title = manifest.title;
  }
  state.manifestAt = now;
}

async function readIndex({ fetchUrl }, url) {
  const response = await fetchUrl(url);
  if (response.status === 404) return null;
  requireOk(response, "The archive index");
  let items;
  try {
    ({ items } = JSON.parse(response.text));
  } catch {
    throw new Error("The archive index is not readable");
  }
  if (!Array.isArray(items)) throw new Error("The archive index is not readable");
  return items.filter((entry) => ITEM_ID.test(entry?.id) && Number.isSafeInteger(entry.version) && entry.version > 0);
}

function report({ state, now }, id, version, problem) {
  if (state.discrepancies.some((d) => d.id === id && d.version === version && d.problem === problem)) return;
  state.discrepancies = [{ id, version, problem, at: new Date(now).toISOString() }, ...state.discrepancies]
    .slice(0, DISCREPANCIES_KEPT);
}

async function fetchItem(context, url, id, expected) {
  const { state, fetchUrl } = context;
  let problem;
  try {
    const response = await fetchUrl(url);
    if (response.status !== 200) problem = `the item answered ${response.status}`;
    else {
      const { item, problem: unreadable } = parseItem(response.text);
      if (!item) problem = unreadable;
      else if (item.id !== id || item.origin !== state.origin) problem = "the item says it belongs somewhere else";
      else {
        await adopt(context, item);
        if ((state.items[id]?.version ?? 0) < expected) problem = "the item is older than the feed or index says";
      }
    }
  } catch (error) {
    problem = error.message;
  }
  if (!problem) {
    delete state.retries[id];
    return;
  }
  const tries = (state.retries[id] ?? 0) + 1;
  if (tries < TRIES_PER_DOCUMENT) state.retries[id] = tries;
  else {
    delete state.retries[id]; // the daily index check will try again
    report(context, id, expected, problem);
  }
}

async function adopt(context, item) {
  const { state, store, now, changes } = context;
  const { id, version } = item;
  const known = state.items[id];
  if (known && version < known.version) {
    return report(context, id, version, `the origin went back from version ${known.version}`);
  }
  if (known && version === known.version) {
    if (item.content_hash === known.hash && item.kind === known.kind) return;
    if (known.kind === "withdrawn") return report(context, id, version, "a withdrawn version came back");
    report(context, id, version, "the text changed without a new version");
  }
  if (known && known.kind !== item.kind && known.kind !== "withdrawn" && item.kind !== "withdrawn") {
    report(context, id, version, `changed from ${known.kind} to ${item.kind}`);
  }
  const withdrawn = item.kind === "withdrawn";
  if (!withdrawn && item.content_hash !== contentHash(item.content_md)) {
    report(context, id, version, "the text does not match its published hash");
  }
  // The version number outlives the text, so an old copy cannot return.
  if (withdrawn) await store.remove(itemName(state.key, id));
  else await store.write(itemName(state.key, id), item);
  const updated = Date.parse(item.updated);
  state.items[id] = {
    version, kind: item.kind, hash: item.content_hash,
    at: new Date(Number.isNaN(updated) ? now : Math.min(updated, now)).toISOString(),
    // Worth showing again only when the author's own words changed.
    quiet: !withdrawn && (item.content_hash === known?.hash || isRepost(item)),
  };
  changes.push({ subscription: state.key, id, version, kind: item.kind, isNew: !known });
}

async function checkFeed(context) {
  const { state, store, now, changes } = context;
  const update = await changedFeed(context, state.feedUrl);
  if (!update) return;
  if (!update.feed) throw new Error("The feed is not readable");
  if (state.type === "feed" && update.feed.title) state.title = update.feed.title;

  const present = new Set();
  for (const entry of update.feed.entries) {
    const identity = entry.guid ?? entry.link;
    if (!identity) continue;
    const id = `feed-${shortHash(identity, 26)}`;
    if (present.has(id)) continue;
    present.add(id);
    const html = (entry.html ?? "").slice(0, FEED_HTML_LIMIT);
    const hash = contentHash(JSON.stringify([entry.title, entry.link, html]));
    const known = state.items[id];
    if (known?.hash === hash) continue;
    const version = (known?.version ?? 0) + 1;
    const date = entry.date ? Math.min(Date.parse(entry.date), now) : now;
    const at = known?.at ?? new Date(date).toISOString();
    await store.write(itemName(state.key, id), {
      id, kind: "entry", version, title: entry.title, link: entry.link, author: entry.author, content_html: html, at,
    });
    // Feeds rewrite old entries for trivial reasons, so an edit stays quiet.
    state.items[id] = { version, kind: "entry", hash, at, quiet: Boolean(known) };
    changes.push({ subscription: state.key, id, version, kind: "entry", isNew: !known });
  }
  if (state.type === "hopper") {
    for (const id of Object.keys(state.items)) {
      if (present.has(id)) continue;
      await store.remove(itemName(state.key, id));
      delete state.items[id];
    }
  }
  Object.assign(state, update.validators);
}

/** What a list of posts shows of one, so that it need not fetch each of them. */
function openingOf({ kind, title, content_html: html }) {
  const isEntry = kind === "entry";
  if (html.length <= SHORT) return { ...(isEntry && { title }), html };
  // Some blygs wrap a post, and its heading with it.
  const heading = headingOf(html.replace(/^\s*(?:<div\b[^>]*>\s*)+/i, ""));
  const words = textContent(html).replace(/\n/g, " ");
  const text = !isEntry && heading && words.startsWith(heading) ? words.slice(heading.length).trimStart() : words;
  return { title: isEntry ? title : heading, text: shortened(text.slice(0, 4 * FIRST_WORDS), FIRST_WORDS) };
}

/** A post as the reading page lists it. */
export const entryOf = (state, id, item, document) => ({
  subscription: state.key, source: state.title, id, version: item.version, kind: item.kind,
  at: item.at, quiet: item.quiet, link: item.kind === "entry" ? document.link : pageOf(document),
  author: (item.kind === "entry" ? document.author : document.author?.name) ?? null, ...openingOf(document),
});

/** The newest posts of everything followed, and what that is, for the reading page and the app. */
export async function writeTimeline({ store, limit = 500, ofEach = 20 }) {
  const states = await subscriptions(store);
  const newestFirst = (a, b) => b.item.at.localeCompare(a.item.at) || a.id.localeCompare(b.id);
  const newest = states
    .flatMap((state) => Object.entries(state.items)
      .filter(([, item]) => item.kind !== "withdrawn")
      .map(([id, item]) => ({ state, id, item }))
      .sort(newestFirst)
      .map((one, place) => ({ ...one, place })))
    .sort(newestFirst)
    // A site that writes seldom keeps its last posts beside those that write a lot.
    .filter(({ place }, index) => index < limit || place < ofEach);
  const entries = [];
  for (const { state, id, item } of newest) {
    const document = await store.read(itemName(state.key, id));
    if (document) entries.push(entryOf(state, id, item, document));
  }
  // The stored HTML is as its author sent it. Whatever shows it must clean it first.
  const following = states
    .map(({ key, type, title, origin, feedUrl, problem }) => ({ key, type, title, address: type === "blyg" ? origin : feedUrl, problem }))
    .sort((a, b) => a.title.localeCompare(b.title));
  await store.write("timeline", { following, entries });
  return entries;
}
