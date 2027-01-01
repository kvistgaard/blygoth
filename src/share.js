// After publishing: once the public pages are up to date, post copies to the
// networks chosen for each post and tell the blygs it mentions.
import { setTimeout as sleep } from "node:timers/promises";
import { pageOf, parseItem } from "./blyg/item.js";
import { bluesky } from "./crosspost/bluesky.js";
import { buffer } from "./crosspost/buffer.js";
import { chainOf, crosspost } from "./crosspost/engine.js";
import { chosenChannels, discordChannels, unknownChannel } from "./crosspost/discord.js";
import { mastodon } from "./crosspost/mastodon.js";
import { nostr } from "./crosspost/nostr.js";
import { sendMentions } from "./mentions/send.js";
import { withoutPassages } from "./publish/gaps.js";
import { captionOf } from "./publish/html.js";
import { heldItems } from "./publish/items.js";
import { notesIn, wholeQuotesIn } from "./publish/markdown.js";
import { USUAL_COPIES } from "./crosspost/rules.js";

const BARE_LINK = /(?<!!)\[\[([0-9a-hjkmnp-tv-z]{26})\]\]/g;
const LOOK_AGAIN = 10_000;
const VIA_BUFFER = ["substack", "x", "linkedin"];

/** The networks there are keys for. */
export function clientsFrom(env, settings = {}) {
  const clients = [];
  if (env.BLUESKY_HANDLE && env.BLUESKY_APP_PASSWORD) {
    clients.push(bluesky({ handle: env.BLUESKY_HANDLE, appPassword: env.BLUESKY_APP_PASSWORD }));
  }
  if (env.MASTODON_SERVER && env.MASTODON_TOKEN) {
    clients.push(mastodon({ server: env.MASTODON_SERVER, token: env.MASTODON_TOKEN }));
  }
  if (env.DISCORD_WEBHOOKS) clients.push(...discordChannels(env.DISCORD_WEBHOOKS));
  if (env.NOSTR_PRIVATE_KEY) {
    const relays = env.NOSTR_RELAYS?.split(/[\s,]+/).filter(Boolean);
    clients.push(nostr({ privateKey: env.NOSTR_PRIVATE_KEY, ...(relays?.length && { relays }) }));
  }
  if (env.BUFFER_API_KEY) clients.push(...buffer({ apiKey: env.BUFFER_API_KEY, networks: VIA_BUFFER, characters: { x: settings.x_limit } }));
  return clients;
}

const ACCOUNTS = {
  bluesky: ["BLUESKY_HANDLE", "BLUESKY_APP_PASSWORD"], mastodon: ["MASTODON_SERVER", "MASTODON_TOKEN"], discord: ["DISCORD_WEBHOOKS"],
  nostr: ["NOSTR_PRIVATE_KEY"], ...Object.fromEntries(VIA_BUFFER.map((name) => [name, ["BUFFER_API_KEY"]])),
};
/**
 * The networks that a post can go to, for the page for writing, which cannot
 * see the keys. A key that is not set is empty; one that is missing altogether
 * is not known to this workflow, and then what was known `before` still holds.
 */
export const connected = (env, before = []) => Object.entries(ACCOUNTS)
  .filter(([network, names]) => (names.some((name) => env[name] === undefined) ? before.includes(network) : names.every((name) => env[name])))
  .map(([network]) => network);

/** Is this version on the public site? A host may take a few minutes to show it. */
export function liveCheck({ fetchUrl, waitMs = 0, wait = sleep, now = () => Date.now() }) {
  const until = now() + waitMs;
  const known = new Map();
  return async function isLive({ id, version, origin }) {
    while (!known.get(id)) {
      let live = false;
      try {
        // The version in the address passes by copies kept along the way.
        const { status, text } = await fetchUrl(`${origin}items/${id}.json?v=${version}`);
        live = status === 200 && (parseItem(text).item?.version ?? 0) >= version;
      } catch { /* not reachable yet */ }
      known.set(id, live);
      if (live || now() + LOOK_AGAIN > until) break;
      await wait(LOOK_AGAIN);
    }
    return known.get(id);
  };
}

/** The text with words for each link that has none, as on the blyg: the title or first words of its post. */
function withLinkWords(content, documents) {
  return content.replace(BARE_LINK, (link, id) => {
    const target = documents.get(id);
    const words = target?.content_html && captionOf(target.content_html, 60).replace(/[|[\]\s]+/g, " ").trim();
    return words ? `[[${id}|${words}]]` : link;
  });
}

/**
 * The text with the address of each note that is shown in it, in place of the
 * note. Those for which `isMember(id)` is true, the thread's own, have copies of their own.
 */
function withPermalinks(content, documents, isMember) {
  const noteOf = (id) => {
    const doc = documents.get(id);
    return doc && doc.kind !== "withdrawn" ? { id, kind: doc.kind, origin: null, html: doc.content_html } : null;
  };
  const places = [
    ...[...notesIn(content, noteOf)].map(({ id, index, whole }) => ({ id, from: index, to: index + whole.length, around: "" })),
    ...[...wholeQuotesIn(content)].filter(({ id }) => noteOf(id)?.kind === "fragment" && !isMember(id)).map((quote) => ({ ...quote, around: "\n" })),
  ].sort((one, other) => one.from - other.from);
  let text = "";
  let end = 0;
  for (const { id, from, to, around } of places) {
    text += `${content.slice(end, from)}${around}<${pageOf(documents.get(id))}>${around}`;
    end = to;
  }
  return text + content.slice(end);
}

/**
 * Other networks have no place for the label of a text by AI, so a copy has
 * the link to the post in its place, and only the pictures of the author's part.
 */
function withoutAI(doc, post) {
  if (!doc.generated || !post) return doc;
  const home = pageOf(doc);
  // A file that says something else by now cannot tell what is by AI: only the link is safe.
  const content_md = withoutPassages(doc, post.body, home) ?? home;
  return { ...doc, home, content_md, media: doc.media.filter(({ url }) => content_md.includes(url)) };
}

/** `documents` is what is published and `posts` what was written, both by id. */
export async function share({ documents, posts, settings, clients, store, fetchUrl, isLive, now = Date.now() }) {
  const ledger = await store.read("copies", {});
  const list = [...documents.values()]
    // Earlier notes first, so that a later one finds the copy it answers.
    .sort((a, b) => a.created.localeCompare(b.created) || b.kind.localeCompare(a.kind) || a.id.localeCompare(b.id))
    .map((doc) => {
      const post = posts.get(doc.id);
      const thread = post?.thread && documents.get(post.thread);
      const styleOn = (network) => {
        const [name] = network.split(":");
        return post?.styles?.[name] ?? post?.copies ?? settings.copies?.[name] ?? USUAL_COPIES[name];
      };
      // The notes of a thread are sent by themselves. So is one whose file is gone, as far as anybody knows.
      const isMember = (id) => !posts.has(id) || posts.get(id).thread === doc.id;
      const own = withoutAI(doc, post);
      const content_md = withPermalinks(own.content_md, documents, isMember);
      // What else stands in a thread is a quote, which stays on the blyg, unless the copy has its address.
      const named = new Set([...wholeQuotesIn(own.content_md)].map(({ id }) => id));
      const quotes = doc.transclusions?.some(({ id, origin, selector }) => origin || selector
        || (posts.get(id)?.thread !== doc.id && !(posts.has(id) && named.has(id) && documents.get(id)?.kind === "fragment"))) ?? false;
      return {
        item: { ...own, content_md: withLinkWords(content_md, documents), language: post?.language ?? settings.language, quotes },
        styleOn,
        // A post whose file is gone is left alone.
        networks: post ? [...post.networks.filter((name) => name !== "discord"), ...chosenChannels(post, ledger[doc.id], clients)] : [],
        follows: thread ? chainOf(thread, doc.id) : [],
      };
    });
  const channels = clients.some((client) => client.name.startsWith("discord:"))
    ? list.flatMap(({ item, networks }) => [...networks, ...Object.keys(ledger[item.id] ?? {})]).filter((name) => name.startsWith("discord:")) : [];
  const unknown = [...new Set(channels)].filter((name) => !clients.some((client) => client.name === name));
  const results = await crosspost({ posts: list, clients: [...clients, ...unknown.map((name) => unknownChannel(name, clients))], store, isLive, fetchUrl, now });

  const mentioning = [];
  const told = await store.read("sent", {});
  for (const doc of documents.values()) {
    const remote = doc.stub_of || doc.links?.some((l) => l.origin) || doc.transclusions?.some((t) => t.origin)
      || doc.generated?.some(({ sources }) => sources.some((s) => s.origin));
    if ((remote || told[doc.id]) && await isLive(doc)) mentioning.push(doc);
  }
  const mentions = await sendMentions({ items: mentioning, held: await heldItems(store), store, fetchUrl, now });
  return { copies: results, mentions };
}
