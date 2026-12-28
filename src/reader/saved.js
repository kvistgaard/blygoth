// The owner's private list of posts to keep, a hopper in the protocol's words.
// It holds copies, so that a post stays when its blyg is no longer followed.
import { entryOf, itemName, subscriptions } from "./sync.js";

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
  return entryOf(state, id, state.items[id], document);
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

/** Bring saved posts up to date. What its author withdrew must not be kept (§13.4). */
export async function refreshSaved({ store }) {
  const before = await readSaved(store);
  if (!before.length) return;
  const states = await subscriptions(store);
  const entries = [];
  for (const entry of before) {
    const reference = referenceOf(entry);
    const item = states.find(({ key }) => key === entry.subscription)?.items[entry.id];
    if (item?.kind === "withdrawn") await store.remove(savedName(reference));
    else if (item && item.version !== entry.version) entries.push(await copyPost(store, states, reference) ?? entry);
    else entries.push(entry);
  }
  await store.write("saved", { entries });
}
