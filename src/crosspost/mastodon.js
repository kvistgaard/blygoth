// Posting to a Mastodon server. The server remembers an Idempotency-Key for an
// hour; after that, an interrupted attempt is looked for on the account.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { NetworkError, call } from "./http.js";
import { LIMITS, THREAD_OPENING } from "./rules.js";
import { cutWithLink, graphemes, isLinked, shorten, spellLinks, split, wordsFor } from "./text.js";
import { isTraced, traceOf } from "./trace.js";

const KEY_LIFETIME = 50 * 60 * 1000;
const FALLBACK = { ...LIMITS.mastodon, images: 4 };

const measureOf = (limits) => (run) => (run.href ? limits.perUrl : graphemes(run.text).length);
const roomIn = (limits) => limits.characters - limits.perUrl - 2;

/** The texts of a post sent as a thread. The first has the link, if there is one. */
export function partsForMastodon(item, page, limits = FALLBACK) {
  const { runs: words } = wordsFor(item);
  const isOpen = item.noLink || isLinked(words);
  const parts = split(spellLinks(words), (part) => (part || isOpen ? limits.characters : roomIn(limits)), measureOf(limits))
    .map((runs) => runs.map((run) => run.text).join(""));
  if (isOpen) return parts;
  return [parts[0] ? `${parts[0]}\n\n${page}` : page, ...parts.slice(1)];
}

export function composeForMastodon(item, page, limits = FALLBACK) {
  const words = wordsFor(item);
  const measure = measureOf(limits);
  const runs = cutWithLink(words, (isOpen) => {
    const room = isOpen ? limits.characters : roomIn(limits);
    return shorten(spellLinks(words.runs), words.whole ? room : Math.min(room, THREAD_OPENING), measure).runs;
  });
  const text = runs.map((run) => run.text).join("");
  if (isLinked(runs)) return text;
  return text ? `${text}\n\n${page}` : page;
}

export function mastodon({ server, token, visibility = "public", fetchImpl, wait = sleep }) {
  const at = (path) => new URL(path, server).href;
  const authorised = (path, options = {}) => call(at(path), {
    ...options, headers: { ...options.headers, authorization: `Bearer ${token}` }, fetchImpl,
  });
  let limits = null;

  async function readLimits() {
    if (limits) return limits;
    const { data } = await call(at("/api/v2/instance"), { fetchImpl });
    const statuses = data?.configuration?.statuses ?? {};
    limits = {
      characters: statuses.max_characters ?? FALLBACK.characters,
      perUrl: statuses.characters_reserved_per_url ?? FALLBACK.perUrl,
      images: statuses.max_media_attachments ?? FALLBACK.images,
    };
    return limits;
  }

  async function upload(image) {
    const form = new FormData();
    form.set("file", new Blob([image.bytes], { type: image.mime }), image.name);
    if (image.alt) form.set("description", image.alt);
    const { status, data } = await authorised("/api/v2/media", { method: "POST", body: form, expect: [200, 202] });
    for (let tries = 0, ready = status === 200; !ready; tries++) {
      if (tries === 10) throw new NetworkError("A picture is still being processed", { retry: true });
      await wait(1000 * (tries + 1));
      ready = (await authorised(`/api/v1/media/${data.id}`, { expect: [200, 206] })).status === 200;
    }
    return data.id;
  }

  async function content({ item, page, images, part = 0 }) {
    const allowed = await readLimits();
    const mediaIds = [];
    for (const image of part ? [] : images.slice(0, allowed.images)) mediaIds.push(await upload(image));
    return {
      status: item.asThread ? partsForMastodon(item, page, allowed)[part] : composeForMastodon(item, page, allowed),
      ...(mediaIds.length ? { media_ids: mediaIds } : {}),
      ...(item.language ? { language: item.language } : {}),
    };
  }

  const located = (status) => ({ remoteId: status.id, url: status.url });

  return {
    name: "mastodon",
    canEdit: true,
    async prepare({ item, page, part = 0 }) {
      return { key: randomUUID(), ...(item.asThread && !part ? traceOf(partsForMastodon(item, page, await readLimits())[0], page) : {}) };
    },

    /** How many posts a post sent as a thread takes. */
    async countParts({ item, page }) {
      return partsForMastodon(item, page, await readLimits()).length;
    },

    /** The first part is known by its link or its text, a later one by the part it answers. */
    async findEarlier({ startedAt, says }, { page, now = Date.now(), willRepeat = false, after = null }) {
      if (willRepeat && now - startedAt < KEY_LIFETIME) return null; // sending the same key again is safe
      const { data: account } = await authorised("/api/v1/accounts/verify_credentials");
      const { data: statuses } = await authorised(`/api/v1/accounts/${account.id}/statuses?limit=40&exclude_reblogs=true`);
      const recent = statuses.filter((status) => Date.parse(status.created_at) >= startedAt - 60_000);
      if (says && !after) {
        for (const status of recent) {
          const { data: source } = await authorised(`/api/v1/statuses/${encodeURIComponent(status.id)}/source`);
          if (isTraced({ says }, source.text, page)) return located(status);
        }
        return null;
      }
      const earlier = recent.find((status) => (after ? status.in_reply_to_id === after : status.content.includes(`href="${page}"`)));
      return earlier ? located(earlier) : null;
    },

    /** What an answer to this copy names, or null when the copy is gone. */
    async place({ remoteId }) {
      const { status } = await authorised(`/api/v1/statuses/${encodeURIComponent(remoteId)}`, { expect: [200, 404] });
      return status === 200 ? remoteId : null;
    },

    async create({ attempt, replyTo, ...post }) {
      const { data } = await authorised("/api/v1/statuses", {
        method: "POST", headers: { "idempotency-key": attempt.key }, json: { ...await content(post), visibility, ...(replyTo ? { in_reply_to_id: replyTo } : {}) },
      });
      return located(data);
    },

    async edit({ remoteId, ...post }) {
      const { data } = await authorised(`/api/v1/statuses/${encodeURIComponent(remoteId)}`, { method: "PUT", json: await content(post) });
      return located(data);
    },

    async remove({ remoteId }) {
      await authorised(`/api/v1/statuses/${encodeURIComponent(remoteId)}`, { method: "DELETE", expect: [200, 404] });
    },
  };
}
