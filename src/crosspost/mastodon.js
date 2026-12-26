// Posting to a Mastodon server. The server remembers an Idempotency-Key for an
// hour; after that, an interrupted attempt is looked for on the account.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { NetworkError, call } from "./http.js";
import { graphemes, shorten, spellLinks, wordsFor } from "./text.js";

const KEY_LIFETIME = 50 * 60 * 1000;
const THREAD_OPENING = 500;
const FALLBACK = { characters: 500, perUrl: 23, images: 4 };

export function composeForMastodon(item, page, limits = FALLBACK) {
  const words = wordsFor(item);
  const measure = (run) => (run.href ? limits.perUrl : graphemes(run.text).length);
  const room = limits.characters - limits.perUrl - 2;
  const { runs } = shorten(spellLinks(words.runs), words.whole ? room : Math.min(room, THREAD_OPENING), measure);
  const text = runs.map((run) => run.text).join("");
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

  async function content({ item, page, images }) {
    const allowed = await readLimits();
    const mediaIds = [];
    for (const image of images.slice(0, allowed.images)) mediaIds.push(await upload(image));
    return {
      status: composeForMastodon(item, page, allowed),
      ...(mediaIds.length ? { media_ids: mediaIds } : {}),
      ...(item.language ? { language: item.language } : {}),
    };
  }

  const located = (status) => ({ remoteId: status.id, url: status.url });

  return {
    name: "mastodon",
    canEdit: true,
    prepare: () => ({ key: randomUUID() }),

    async findEarlier({ startedAt }, { page, now = Date.now(), willRepeat = false }) {
      if (willRepeat && now - startedAt < KEY_LIFETIME) return null; // sending the same key again is safe
      const { data: account } = await authorised("/api/v1/accounts/verify_credentials");
      const { data: statuses } = await authorised(`/api/v1/accounts/${account.id}/statuses?limit=40&exclude_reblogs=true`);
      const earlier = statuses.find((status) =>
        Date.parse(status.created_at) >= startedAt - 60_000 && status.content.includes(`href="${page}"`));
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
