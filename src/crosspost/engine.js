// Deciding which copies are missing or out of date, and making them so. Every
// attempt is written down before it is sent, so a run that stops half way
// never leads to a second copy.
import { pageOf } from "../blyg/item.js";
import { resolveUrl } from "../blyg/origin.js";
import { NetworkError } from "./http.js";

const MINUTE = 60_000;
const FIRST_RETRY = 5 * MINUTE;
const LAST_RETRY = 12 * 60 * MINUTE;
const TRIES = 8;
const PICTURES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/**
 * What one copy needs: "create", "edit", "remove" or null.
 * `selected` is the owner's choice for this post and network.
 */
export function nextAction(item, copy, { selected, canEdit }) {
  const exists = copy?.status === "posted";
  const pending = copy?.attempt != null;
  if (item.kind === "withdrawn") return exists || pending ? "remove" : null;
  if (copy?.status === "removed") return null; // bringing a post back is a new decision
  if (!exists) return selected || pending ? "create" : null;
  if (canEdit && selected && item.version > copy.version) return "edit";
  return null;
}

/**
 * `posts` is a list of `{ item, networks }`; `isLive(item)` says whether the
 * public page already shows this version.
 */
export async function crosspost({ posts, clients, store, isLive, fetchUrl, now = Date.now() }) {
  const ledger = await store.read("copies", {});
  const save = () => store.write("copies", ledger);
  const results = [];
  const refused = new Set();

  for (const { item, networks } of posts) {
    let live = null;
    for (const client of clients) {
      if (refused.has(client.name)) continue;
      const copies = ledger[item.id] ?? {};
      const copy = copies[client.name];
      const action = nextAction(item, copy, { selected: networks.includes(client.name), canEdit: client.canEdit });
      if (!action) continue;
      // Giving up on one version says nothing about the next.
      const sameTask = copy?.failure?.version === item.version;
      if (sameTask && (copy.failure.final || copy.failure.nextAt > now)) continue;
      live ??= await isLive(item);
      if (!live) break;

      const record = copies[client.name] = { ...copy };
      ledger[item.id] = copies;
      if (!sameTask) delete record.failure;
      try {
        await perform(action, { item, client, record, save, fetchUrl, now });
        delete record.failure;
        results.push({ id: item.id, network: client.name, action, ok: true, url: record.url ?? null });
      } catch (error) {
        if (error.status === 401 || error.status === 403) {
          // The account is the problem, not this post: leave every post as it was.
          refused.add(client.name);
          results.push({ id: item.id, network: client.name, action, ok: false, message: error.message, final: false });
          await save();
          continue;
        }
        const retry = error instanceof NetworkError && error.retry;
        const tries = (record.failure?.tries ?? 0) + 1;
        const wait = Math.max(Math.min(FIRST_RETRY * 2 ** (tries - 1), LAST_RETRY), error.retryAfterMs ?? 0);
        record.failure = {
          version: item.version, message: error.message, tries, nextAt: now + wait, final: !retry || tries >= TRIES,
        };
        // A clear refusal means nothing was posted, so there is nothing to look for.
        if (action === "create" && error instanceof NetworkError && !error.unsure && !error.retry) delete record.attempt;
        results.push({ id: item.id, network: client.name, action, ok: false, message: error.message, final: record.failure.final });
      }
      await save();
    }
  }
  return results;
}

async function perform(action, { item, client, record, save, fetchUrl, now }) {
  const page = pageOf(item);
  const post = async () => ({ item, page, images: await picturesOf(item, fetchUrl) });

  if (action === "remove") {
    if (record.attempt) {
      const earlier = await client.findEarlier(record.attempt, { page, now, willRepeat: false });
      if (earlier) Object.assign(record, earlier);
    }
    if (record.remoteId) await client.remove({ remoteId: record.remoteId });
    delete record.attempt;
    delete record.url;
    Object.assign(record, { status: "removed" });
    return;
  }
  if (action === "edit") {
    Object.assign(record, await client.edit({ ...await post(), remoteId: record.remoteId }), { version: item.version });
    return;
  }
  const willRepeat = record.attempt?.version === item.version;
  let posted = record.attempt ? await client.findEarlier(record.attempt, { page, now, willRepeat }) : null;
  let version = posted ? record.attempt.version : item.version;
  if (!posted) {
    const content = await post();
    // The same key must always carry the same words, so a new version gets a new one.
    if (!willRepeat) {
      record.attempt = { ...client.prepare(), version: item.version, startedAt: now };
    }
    await save();
    posted = await client.create({ ...content, attempt: record.attempt });
    version = item.version;
  }
  Object.assign(record, posted, { status: "posted", version });
  delete record.attempt;
}

async function picturesOf(item, fetchUrl) {
  const pictures = [];
  for (const media of item.media ?? []) {
    if (!PICTURES.has(media.mime)) continue;
    const url = resolveUrl(media.url, item.origin);
    if (!url) continue;
    const response = await fetchUrl(url, { maxBytes: 20_000_000 });
    if (response.status !== 200) throw new NetworkError(`The picture ${url} answered ${response.status}`, { retry: true });
    pictures.push({ bytes: response.body, mime: media.mime, alt: media.alt ?? "", name: url.split("/").at(-1) });
  }
  return pictures;
}

/** The `syndication` member of an item document (§5.10), or null when there is nothing to name. */
export function syndicationOf(item, copies = {}) {
  if (item.kind === "withdrawn") return null;
  const entries = Object.values(copies)
    .filter((copy) => copy.status === "posted" && copy.url?.startsWith("https://") && copy.version <= item.version)
    .map(({ url, version }) => ({ url, version }));
  return entries.length ? entries : null;
}
