// Posting to Bluesky. The record's key is chosen before sending, so asking for
// that key afterwards tells whether an interrupted attempt went through.
import { randomInt } from "node:crypto";
import { NetworkError, call } from "./http.js";
import { LIMITS, homeOnBluesky, onBluesky } from "./rules.js";
import { cutWithLink, isLinked, shorten, split, titleOf, wordsFor } from "./text.js";

const { characters: TEXT_LIMIT, bytes: TEXT_BYTES } = LIMITS.bluesky;
const IMAGE_BYTES = 1_000_000;
const IMAGE_COUNT = 4;
const COLLECTION = "app.bsky.feed.post";
const KEY_ALPHABET = "234567abcdefghijklmnopqrstuvwxyz";

let lastStamp = 0n;

/** A timestamp key (TID): 53 bits of microseconds and 10 random bits. */
export function newKey(now = Date.now()) {
  let stamp = BigInt(now) * 1000n;
  if (stamp <= lastStamp) stamp = lastStamp + 1n;
  lastStamp = stamp;
  let value = (stamp << 10n) | BigInt(randomInt(1024));
  let key = "";
  for (let i = 0; i < 13; i++) {
    key = KEY_ALPHABET[Number(value & 31n)] + key;
    value >>= 5n;
  }
  return key;
}

/** Text and link positions, which Bluesky counts in UTF-8 bytes. */
export function richText(runs) {
  let text = "";
  let bytes = 0;
  const facets = [];
  for (const run of runs) {
    const size = Buffer.byteLength(run.text);
    if (run.href && size) {
      facets.push({
        index: { byteStart: bytes, byteEnd: bytes + size },
        features: [{ $type: "app.bsky.richtext.facet#link", uri: run.href }],
      });
    }
    text += run.text;
    bytes += size;
  }
  return { text, ...(facets.length ? { facets } : {}) };
}

const weight = ({ text }) => onBluesky(text);

/** The post as one text, or that `part` of it if it is sent as a thread. */
export function composeForBluesky(item, page, { withImages, part = 0 }) {
  const said = wordsFor(item);
  // In several posts the link stands where the text by AI was, not in a card on the first.
  const words = { ...said, runs: homeOnBluesky(said.runs, !withImages && (!item.asThread || said.runs.length === 1)) };
  const hasCard = !withImages && (said.runs.length !== words.runs.length || !(item.noLink || isLinked(words.runs)));
  // With pictures there is no room for a link card, so the link goes in the text.
  const end = withImages && !item.noLink ? [{ text: "\n\n" }, { text: new URL(page).host, href: page }] : [];
  const roomBefore = (link) => TEXT_LIMIT - link.reduce((sum, run) => sum + run.text.length, 0);
  const title = titleOf(words.paragraphs) || new URL(page).host;
  if (item.asThread) {
    const link = isLinked(words.runs) ? [] : end;
    const room = roomBefore(link);
    const parts = split(words.runs, (index) => (index ? TEXT_LIMIT : room), weight);
    return { ...richText([...parts[part], ...(part ? [] : link)]), title, hasCard, count: parts.length };
  }
  const runs = cutWithLink(words, (isOpen) => {
    const link = isOpen ? [] : end;
    const room = roomBefore(link);
    let { runs: kept } = shorten(words.runs, room);
    for (let limit = room; Buffer.byteLength(richText([...kept, ...link]).text) > TEXT_BYTES; limit -= 20) {
      ({ runs: kept } = shorten(words.runs, limit));
    }
    return [...kept, ...link];
  });
  return { ...richText(runs), title, hasCard: hasCard || (!withImages && !isLinked(runs)) };
}

const fittingOf = (images) => images.filter((image) => image.bytes.length <= IMAGE_BYTES).slice(0, IMAGE_COUNT);

export function bluesky({ handle, appPassword, service = "https://bsky.social", fetchImpl }) {
  let session = null;
  const xrpc = (method) => new URL(`/xrpc/${method}`, session?.service ?? service).href;

  async function signIn() {
    if (session) return session;
    const { data } = await call(xrpc("com.atproto.server.createSession"), {
      method: "POST", json: { identifier: handle, password: appPassword }, fetchImpl,
    });
    const home = data.didDoc?.service?.find((s) => s.id?.endsWith("#atproto_pds"))?.serviceEndpoint;
    session = { did: data.did, token: data.accessJwt, service: home?.startsWith("https://") ? home : service };
    return session;
  }

  async function authorised(method, options = {}) {
    const { token } = await signIn();
    const { query, headers, ...rest } = options;
    const url = new URL(xrpc(method));
    if (query) url.search = new URLSearchParams(query);
    return call(url.href, { ...rest, headers: { ...headers, authorization: `Bearer ${token}` }, fetchImpl });
  }

  async function readRecord(key) {
    const { did } = await signIn();
    try {
      return (await authorised("com.atproto.repo.getRecord", { query: { repo: did, collection: COLLECTION, rkey: key } })).data;
    } catch (error) {
      if (error instanceof NetworkError && (error.status === 404 || /RecordNotFound|could not locate record/i.test(error.message))) return null;
      throw error;
    }
  }

  const locate = (did, key) => ({ remoteId: key, url: `https://bsky.app/profile/${did}/post/${key}` });

  return {
    name: "bluesky",
    canEdit: false,
    prepare: () => ({ key: newKey() }),

    /** The post left by an earlier attempt with this key, if there is one. */
    async findEarlier({ key }) {
      return await readRecord(key) ? locate(session.did, key) : null;
    },

    /** Where an answer to this copy goes: both the post and the start of its thread. */
    async place({ remoteId }) {
      const found = await readRecord(remoteId);
      if (!found) return null;
      const parent = { uri: found.uri, cid: found.cid };
      return { root: found.value.reply?.root ?? parent, parent };
    },

    /** How many posts a post sent as a thread takes. */
    async countParts({ item, page, images }) {
      return composeForBluesky(item, page, { withImages: fittingOf(images).length > 0 }).count;
    },

    /** The first part has the link and the pictures; the others are only text. */
    async create({ item, page, images, attempt, replyTo, part = 0 }) {
      const { did } = await signIn();
      const fitting = fittingOf(images);
      const uploaded = [];
      for (const image of part ? [] : fitting) {
        const { data } = await authorised("com.atproto.repo.uploadBlob", {
          method: "POST", headers: { "content-type": image.mime }, body: image.bytes,
        });
        uploaded.push({ alt: image.alt, image: data.blob });
      }
      const { title, count, hasCard, ...words } = composeForBluesky(item, page, { withImages: fitting.length > 0, part });
      const record = {
        $type: COLLECTION, ...words, createdAt: new Date().toISOString(),
        ...(item.language ? { langs: [item.language] } : {}),
        ...(replyTo ? { reply: replyTo } : {}),
        ...(uploaded.length ? { embed: { $type: "app.bsky.embed.images", images: uploaded } }
          : part || !hasCard ? {}
            : { embed: { $type: "app.bsky.embed.external", external: { uri: page, title, description: "" } } }),
      };
      await authorised("com.atproto.repo.createRecord", {
        method: "POST", json: { repo: did, collection: COLLECTION, rkey: attempt.key, record },
      });
      return {
        ...locate(did, attempt.key),
        ...(!part && uploaded.length < images.length ? { note: `${images.length - uploaded.length} pictures were too large or too many` } : {}),
      };
    },

    /** Deleting something already gone succeeds, so this is safe to repeat. */
    async remove({ remoteId }) {
      const { did } = await signIn();
      await authorised("com.atproto.repo.deleteRecord", {
        method: "POST", json: { repo: did, collection: COLLECTION, rkey: remoteId },
      });
    },
  };
}
