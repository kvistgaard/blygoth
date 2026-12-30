// Deciding which copies are missing or out of date, and making them so. Every
// attempt is written down before it is sent, so a run that stops half way
// never leads to a second copy.
import { createHash } from "node:crypto";
import { pageOf } from "../blyg/item.js";
import { resolveUrl } from "../blyg/origin.js";
import { NetworkError } from "./http.js";
import { publicCopies } from "./names.js";
import { isLinked, wordsFor } from "./text.js";

const MINUTE = 60_000;
const FIRST_RETRY = 5 * MINUTE;
const LAST_RETRY = 12 * 60 * MINUTE;
const TRIES = 8;
const CONFIRM_FOR = 24 * 60 * MINUTE;
const PICTURES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/**
 * What one copy needs: "create", "edit", "remove", "confirm", "continue" (a
 * thread of which some parts are still missing) or null.
 * `selected` is the owner's choice for this post and network.
 */
export function nextAction(item, copy, { selected, canEdit }) {
  const exists = copy?.status === "posted";
  const pending = copy?.attempt != null;
  if (item.kind === "withdrawn") return exists || pending ? "remove" : null;
  if (copy?.status === "removed") return null; // bringing a post back is a new decision
  if (!exists) return selected || pending ? "create" : null;
  if (copy.unconfirmed) return "confirm";
  if (canEdit && selected && item.version > Math.max(copy.version, copy.sameUntil ?? 0)) return "edit";
  if (copy.unfinished && (selected || pending)) return "continue";
  return null;
}

/**
 * A post in the form that one network gets: "cut", "link", "thread" or
 * "nolink". Without a link nothing may be missing from the copy, so a post
 * that quotes another one, which stays on the blyg, keeps it. A text by AI is
 * missing from every copy, and has the link in its place whatever the style.
 */
export function asCopy(item, style) {
  if (!style) return item;
  const { runs } = wordsFor({ ...item, asThread: true });
  const noLink = style === "nolink" && (!item.quotes || isLinked(runs)) && runs.length > 0;
  return { ...item, asLink: style === "link", asThread: style === "thread" || noLink, noLink };
}

/**
 * `posts` is a list of `{ item, networks, follows, styleOn }`; `isLive(item)` says
 * whether the public page already shows this version. `follows` is for a note
 * in a growing thread: what comes before it, as `chainOf` gives it. Its copy
 * then answers the copy before it, on networks where that is possible.
 * `styleOn(network)` is the form of the copy there, as `asCopy` takes it.
 */
export async function crosspost({ posts: all, clients, store, isLive, fetchUrl, now = Date.now() }) {
  const posts = all.map((post) => ({ ...post, networks: post.networks.filter((name) => !onlyTitle(asCopy(post.item, post.styleOn?.(name)))) }));
  const ledger = await store.read("copies", {});
  const save = () => store.write("copies", ledger);
  const results = [];
  const refused = new Set();
  const chosen = new Map(posts.map(({ item, networks }) => [item.id, item.kind === "withdrawn" ? [] : networks]));

  for (const { item: whole, networks, follows = [], styleOn } of posts) {
    let live = null;
    for (const client of clients) {
      if (refused.has(client.name)) continue;
      const item = asCopy(whole, styleOn?.(client.name));
      const copies = ledger[item.id] ?? {};
      const copy = copies[client.name];
      const action = nextAction(item, copy, { selected: networks.includes(client.name), canEdit: client.canEdit });
      if (!action) continue;
      // Giving up on one version says nothing about the next.
      const sameTask = copy?.failure?.version === item.version;
      if (sameTask && (copy.failure.final || copy.failure.nextAt > now)) continue;
      live ??= await isLive(item);
      if (!live) break;
      const before = client.place && action === "create"
        ? earlierCopies(follows, { ledger, network: client.name, chosen }) : [];
      if (!before) continue; // the copy to answer is still to come

      const record = copies[client.name] = { ...copy };
      ledger[item.id] = copies;
      if (!sameTask) delete record.failure;
      try {
        const news = await perform(action, { item, client, record, before, save, fetchUrl, now });
        delete record.failure;
        // `byHand` is something only the owner can do; `url` is where.
        if (news !== null) results.push({ id: item.id, network: client.name, action, ok: true, url: record.url ?? null, ...news });
      } catch (error) {
        if (error.status === 401 || error.status === 403) {
          // The account is the problem, not this post: leave every post as it was.
          refused.add(client.name);
          results.push({ id: item.id, network: client.name, action, ok: false, message: error.message, final: false });
          await save();
          continue;
        }
        // Accepted earlier but never published: there is no copy after all.
        if (action === "confirm" && !error.retry) for (const key of ["status", "remoteId", "url", "unconfirmed", "postedAt"]) delete record[key];
        const retry = error instanceof NetworkError && error.retry;
        const tries = (record.failure?.tries ?? 0) + 1;
        const wait = Math.max(Math.min(FIRST_RETRY * 2 ** (tries - 1), LAST_RETRY), error.retryAfterMs ?? 0);
        record.failure = {
          version: item.version, message: error.message, tries, nextAt: now + wait, final: !retry || tries >= TRIES,
        };
        // A clear refusal means nothing was posted, so there is nothing to look for.
        if (action !== "remove" && error instanceof NetworkError && !error.unsure && !error.retry) delete record.attempt;
        results.push({ id: item.id, network: client.name, action, ok: false, message: error.message, final: record.failure.final });
      }
      await save();
    }
  }
  return results;
}

/** Returns what to tell the owner besides success, or null when there is nothing to tell yet. */
async function perform(action, { item, client, record, before, save, fetchUrl, now }) {
  const page = pageOf(item);
  const post = async () => ({ item, page, images: item.asLink ? [] : await picturesOf(item, fetchUrl) });
  const count = async (content) => (item.asThread && client.countParts ? client.countParts(content) : 1);

  /** The parts of a thread that are not there yet, each as an answer to the one before. */
  async function sendRest(content) {
    const parts = await count(content);
    while (record.parts.length + 1 < parts) {
      const after = lastOf(record);
      const replyTo = await client.place({ remoteId: after });
      if (!replyTo) break; // deleted on the network itself
      const willRepeat = record.attempt?.version === item.version;
      let posted = record.attempt ? await client.findEarlier(record.attempt, { page, now, willRepeat, after }) : null;
      if (!posted) {
        if (!willRepeat) record.attempt = { ...await client.prepare({ ...content, part: record.parts.length + 1 }), version: item.version, startedAt: now };
        await save();
        posted = await client.create({ ...content, part: record.parts.length + 1, attempt: record.attempt, replyTo });
      }
      record.parts.push(posted.remoteId);
      delete record.attempt;
      await save();
    }
    delete record.unfinished;
    if (!record.parts.length) delete record.parts;
  }

  /** Takes away parts from the end until `keep` are left, the first one included. */
  async function removeParts(keep) {
    while ((record.parts?.length ?? 0) + 1 > keep && record.parts?.length) {
      await client.remove({ remoteId: record.parts.at(-1), url: null });
      record.parts.pop();
      await save();
    }
  }

  if (action === "remove") {
    if (record.attempt) {
      const isPart = record.status === "posted";
      const earlier = await client.findEarlier(record.attempt, { page, now, willRepeat: false, ...(isPart && { after: lastOf(record) }) });
      if (earlier && !isPart) Object.assign(record, earlier);
      if (isPart) {
        if (earlier) record.parts.push(earlier.remoteId);
        delete record.attempt;
      }
    }
    await removeParts(1);
    const left = record.remoteId ? await client.remove({ remoteId: record.remoteId, url: record.url ?? null }) : null;
    for (const key of ["attempt", "url", "unconfirmed", "postedAt", "unfinished", "parts"]) delete record[key];
    Object.assign(record, { status: "removed" });
    return left ?? {};
  }
  if (action === "edit") {
    // A thread gets a new version with every note, but its copy shows only the opening.
    const wording = wordingOf(item);
    if (wording === record.wording) {
      record.sameUntil = item.version;
      if (!record.unfinished) return null;
      await sendRest(await post());
      return {};
    }
    const content = await post();
    const parts = await count(content);
    const first = await client.edit({ ...content, remoteId: record.remoteId });
    for (const [i, remoteId] of (record.parts ?? []).slice(0, parts - 1).entries()) await client.edit({ ...content, part: i + 1, remoteId });
    await removeParts(parts);
    if (parts > 1 || record.attempt) Object.assign(record, { parts: record.parts ?? [], unfinished: true });
    Object.assign(record, first, { version: item.version, wording });
    delete record.sameUntil;
    if (record.unfinished) await sendRest(content);
    return {};
  }
  if (action === "continue") {
    await sendRest(await post());
    return {};
  }
  if (action === "confirm") {
    Object.assign(record, await client.confirm({ remoteId: record.remoteId }));
    if (!record.unconfirmed) return settled(record);
    if (now - record.postedAt < CONFIRM_FOR) return null;
    settled(record);
    return { byHand: "No address for this copy arrived within a day; check whether it was published" };
  }
  const willRepeat = record.attempt?.version === item.version;
  let posted = record.attempt ? await client.findEarlier(record.attempt, { page, now, willRepeat }) : null;
  let version = posted ? record.attempt.version : item.version;
  let content = null;
  if (!posted) {
    content = await post();
    const target = await targetAmong(before, client);
    // The same key must always carry the same words, so a new version gets a new one.
    if (!willRepeat) {
      record.attempt = { ...await client.prepare(content), version: item.version, startedAt: now };
    }
    await save();
    posted = await client.create({ ...content, attempt: record.attempt, ...(target && { replyTo: target.place }) });
    version = item.version;
    record.wording = wordingOf(item);
    if (target) record.answers = target.id;
  }
  Object.assign(record, posted, { status: "posted", version });
  delete record.attempt;
  if (record.unconfirmed) record.postedAt = now;
  else settled(record);
  if (item.asThread && client.countParts) {
    Object.assign(record, { parts: [], unfinished: true });
    await save();
    await sendRest(content ?? await post());
  }
  return posted.note ? { note: posted.note } : {};
}

/** The end of a copy, which what follows it answers. */
const lastOf = (copy) => copy.parts?.at(-1) ?? copy.remoteId;

/** What comes before the note `id` in a thread: the thread itself, then its own earlier notes. */
export function chainOf(thread, id) {
  const notes = (thread.transclusions ?? []).filter((t) => !t.origin || t.origin === thread.origin).map((t) => t.id);
  const at = notes.indexOf(id);
  return at < 0 ? [] : [...new Set([thread.id, ...notes.slice(0, at)])];
}

/** Copies a note may answer, nearest first, or null while the nearest one is still on its way. */
function earlierCopies(follows, { ledger, network, chosen }) {
  const found = [];
  for (const id of [...follows].reverse()) {
    const copy = ledger[id]?.[network];
    const isGrowing = copy?.unfinished && !copy.failure?.final && chosen.get(id)?.includes(network);
    if (!found.length && isGrowing) return null;
    if (copy?.status === "posted") found.push(...[...new Set([lastOf(copy), copy.remoteId])].map((remoteId) => ({ id, remoteId })));
    else if (copy?.status === "removed" || copy?.failure?.final) continue;
    else if (!found.length && (copy?.attempt || chosen.get(id)?.includes(network))) return null;
  }
  return found;
}

/** The nearest copy that is still there; it may have been deleted on the network itself. */
async function targetAmong(copies, client) {
  for (const { id, remoteId } of copies) {
    const place = await client.place({ remoteId });
    if (place) return { id, place };
  }
  return null;
}

/** A thread with nothing under its title yet: its first note then starts the thread on the networks. */
function onlyTitle(item) {
  return item.kind === "thread" && !item.asLink && !wordsFor(item).runs.length && !item.media?.some(({ mime }) => PICTURES.has(mime));
}

/** Everything of a post that a copy is made from. */
function wordingOf(item) {
  const { runs } = wordsFor({ ...item, noLink: false });
  return createHash("sha256").update(JSON.stringify([runs, (!item.asLink && item.media) || [], pageOf(item), item.language ?? null, ...(item.asThread ? ["thread"] : []), ...(item.noLink ? ["no link"] : [])])).digest("hex").slice(0, 16);
}

function settled(record) {
  delete record.unconfirmed;
  delete record.postedAt;
  return {};
}

async function picturesOf(item, fetchUrl) {
  const pictures = [];
  for (const media of item.media ?? []) {
    if (!PICTURES.has(media.mime)) continue;
    const url = resolveUrl(media.url, item.origin);
    if (!url) continue;
    const response = await fetchUrl(url, { maxBytes: 20_000_000 });
    if (response.status !== 200) throw new NetworkError(`The picture ${url} answered ${response.status}`, { retry: true });
    pictures.push({ bytes: response.body, mime: media.mime, alt: media.alt ?? "", name: url.split("/").at(-1), url });
  }
  return pictures;
}

/** The `syndication` member of an item document (§5.10), or null when there is nothing to name. */
export function syndicationOf(item, copies = {}) {
  if (item.kind === "withdrawn") return null;
  const entries = publicCopies(copies)
    .filter(([, copy]) => copy.version <= item.version)
    .map(([, { url, version }]) => ({ url, version }));
  return entries.length ? entries : null;
}
