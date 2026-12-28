// The owner's private list of posts to keep, a hopper in the protocol's words.
// It holds copies, so that a post stays when its blyg is no longer followed.
import { parseItem } from "../blyg/item.js";
import { defaultItemUrl, surfaceOf } from "../blyg/origin.js";
import { eachLimited } from "../store.js";
import { entryOf, itemName, subscriptions } from "./sync.js";

const DAY = 24 * 60 * 60 * 1000;
const REFERENCE = /^[0-9a-f]{16}\/(?:feed-[0-9a-f]{26}|[0-9a-hjkmnp-tv-z]{26})$/;
export const savedName = (reference) => `saved/${reference}`;
const referenceOf = ({ subscription, id }) => `${subscription}/${id}`;

/** The saved posts as the reading page lists them, the last one saved first. */
export const readSaved = async (store) => (await store.read("saved"))?.entries ?? [];

/** Copy a post from the reader; null if it is not there. */
async function copyPost(store, states, reference) {
  const [key, id] = reference.split("/");
  const state = states.find((followed) => followed.key === key);
  const document = state?.items[id] && await store.read(itemName(key, id));
  if (!document) return null;
  await store.write(savedName(reference), document);
  const entry = entryOf(state, id, state.items[id], document);
  // Where to look for the post once its blyg is no longer followed.
  return state.type === "blyg" ? { ...entry, address: surfaceOf(state.origin, state.manifest ?? {}).item(id) } : entry;
}

/** Save posts and take others off the list, by `subscription/id`. Returns those that are not in the reader. */
export async function changeSaved({ store, save = [], remove = [] }) {
  const wrong = [...save, ...remove].find((reference) => !REFERENCE.test(reference));
  if (wrong !== undefined) throw new Error(`“${wrong}” does not name a post`);
  const states = await subscriptions(store);
  let entries = await readSaved(store);
  const missing = [];
  for (const reference of save) {
    if (entries.some((entry) => referenceOf(entry) === reference)) continue;
    const entry = await copyPost(store, states, reference);
    if (entry) entries = [entry, ...entries];
    else missing.push(reference);
  }
  for (const reference of remove) {
    entries = entries.filter((entry) => referenceOf(entry) !== reference);
    await store.remove(savedName(reference));
  }
  await store.write("saved", { entries });
  return missing;
}

/** Has the author withdrawn this post? Only the post's own document can say so. */
async function isWithdrawn(entry, { store, fetchUrl }) {
  const saved = await store.read(savedName(referenceOf(entry)));
  if (!saved) return false;
  try {
    const response = await fetchUrl(entry.address ?? defaultItemUrl(saved.origin, entry.id));
    const { item } = response.status === 200 ? parseItem(response.text) : {};
    return item?.kind === "withdrawn" && item.id === entry.id && item.origin === saved.origin && item.version > entry.version;
  } catch {
    return false; // no answer says nothing about the post
  }
}

/** The references of posts that were withdrawn since their blyg was unfollowed. Each is asked for once a day. */
async function withdrawnElsewhere(entries, { store, fetchUrl, now }) {
  const before = await store.read("saved-checked", {});
  const checked = {};
  const withdrawn = new Set();
  await eachLimited(entries, 6, async (entry) => {
    const reference = referenceOf(entry);
    checked[reference] = before[reference] ?? 0;
    if (now - checked[reference] < DAY) return;
    checked[reference] = now;
    if (await isWithdrawn(entry, { store, fetchUrl })) {
      withdrawn.add(reference);
      delete checked[reference];
    }
  });
  if (entries.length || Object.keys(before).length) await store.write("saved-checked", checked);
  return withdrawn;
}

/** Bring saved posts up to date. What its author withdrew must not be kept (§13.4). */
export async function refreshSaved({ store, fetchUrl, now = Date.now() }) {
  const before = await readSaved(store);
  if (!before.length) return;
  const states = await subscriptions(store);
  const isFollowed = ({ subscription }) => states.some(({ key }) => key === subscription);
  const withdrawn = await withdrawnElsewhere(before.filter((entry) => entry.kind !== "entry" && !isFollowed(entry)), { store, fetchUrl, now });
  const entries = [];
  for (const entry of before) {
    const reference = referenceOf(entry);
    const item = states.find(({ key }) => key === entry.subscription)?.items[entry.id];
    if (item?.kind === "withdrawn" || withdrawn.has(reference)) await store.remove(savedName(reference));
    else if (item && item.version !== entry.version) entries.push(await copyPost(store, states, reference) ?? entry);
    else entries.push(entry);
  }
  await store.write("saved", { entries });
}
