// Posting to Discord channels, each through a webhook of its own. A webhook can
// change and delete its messages, but not read the channel or answer a message.
import { NetworkError, call } from "./http.js";
import { paragraphsOf, shorten, titleOf, wordsFor } from "./text.js";

const CHARACTERS = 2000;
const THREAD_OPENING = 500;
const FILES = 10;
const FILE_BYTES = 20 * 1024 * 1024;
const FORUM_TITLE = 100;
const UNKNOWN_WEBHOOK = 10015;
const FORUM_NEEDS_TITLE = 220001;
const ADDRESS = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d+)\/([\w-]+)\/?$/;

const escapeText = (text) => text.replace(/[\\*_~`|<[\]]/g, "\\$&");

/** Discord reads Markdown. Angle brackets keep it from adding a preview for every link. */
function written({ text, href }) {
  if (!href) return escapeText(text);
  if (href === text) return `<${href}>`;
  // It shows a link as raw text if its label looks like an address.
  return text.includes("://") ? `${escapeText(text)} (<${href}>)` : `[${escapeText(text)}](<${href}>)`;
}

export function composeForDiscord(item, page) {
  // Signs that would start a heading, a quote or a list at the start of a line.
  const write = (runs) => runs.map(written).join("").replace(/^(\s*)([#>+-])/gm, "$1\\$2");
  // Only a forum channel shows this title, and it takes no post without one.
  const title = titleOf(paragraphsOf(item.content_md, item.origin), FORUM_TITLE) || new URL(page).host;
  if (item.noLink) {
    const content = write(wordsFor(item).runs);
    if (content.length <= CHARACTERS) return { content, title };
  }
  // What does not fit is cut, and then the link leads to the rest.
  const words = wordsFor({ ...item, noLink: false });
  const room = CHARACTERS - page.length - 2;
  let limit = words.whole ? room : Math.min(room, THREAD_OPENING);
  let text = write(shorten(words.runs, limit).runs);
  // Signs and addresses take room that a reader does not see.
  while (text.length > room) text = write(shorten(words.runs, limit -= Math.max(1, Math.floor(limit / 50))).runs);
  return { content: text ? `${text}\n\n${page}` : page, title };
}

/**
 * One client for each line "server/channel: webhook address"; the first is the
 * default. The names are the owner's own, and an address alone needs none.
 */
export function discordChannels(lines, options = {}) {
  const found = new Map();
  for (const line of lines.split(/\r?\n/)) {
    const [, name = "default", webhook] = /^\s*(?:(\S+?)\s*[:=]?\s+)?(https:\S+)\s*$/.exec(line) ?? [];
    if (webhook && !found.has(name.toLowerCase())) found.set(name.toLowerCase(), webhook);
  }
  return [...found].map(([name, webhook], index) => ({ ...discord({ ...options, name, webhook }), isDefault: index === 0 }));
}

export const keyOf = (channel) => `discord:${channel}`;

/**
 * What a post's choice means: the names of its clients. Without a choice of
 * channel, a post stays where it is, even if another channel is the default now.
 */
export function chosenChannels({ networks, discord: channels = [] }, copies = {}, clients = []) {
  const usual = () => Object.keys(copies).find((key) => {
    const { status, attempt } = copies[key];
    return key.startsWith("discord:") && (status || (attempt && !attempt.refused));
  }) ?? clients.find((client) => client.isDefault)?.name ?? keyOf("default");
  const names = channels.length ? channels : networks.includes("discord") ? ["default"] : [];
  const isNamed = (name) => clients.some((client) => client.name === keyOf(name));
  return [...new Set(names.map((name) => (name === "default" && !isNamed(name) ? usual() : keyOf(name))))];
}

/** Stands in for a channel that has no webhook, so that the owner hears of it. */
export function unknownChannel(name, clients) {
  const known = clients.filter((client) => client.name.startsWith("discord:")).map((client) => client.name.slice(8));
  const fail = async ({ attempt } = {}) => {
    if (attempt) attempt.refused = true;
    throw new NetworkError(`DISCORD_WEBHOOKS has no channel ${name.slice(8)}. It has ${known.join(", ") || "none that can be read"}`, { status: 403 });
  };
  return { name, canEdit: true, prepare: () => ({}), findEarlier: () => fail(), create: fail, edit: () => fail(), remove: () => fail() };
}

export function discord({ name, webhook, api = "https://discord.com/api/v10", fetchImpl }) {
  const [, id, token] = ADDRESS.exec(webhook) ?? [];
  let channel = null;

  async function ask(path, options = {}) {
    if (!id) throw new NetworkError(`DISCORD_WEBHOOKS gives ${name} something that is not the address of a webhook`, { status: 403 });
    try {
      const { data } = await call(`${api}/webhooks/${id}/${token}${path}`, {
        ...options, headers: { "user-agent": "DiscordBot (https://github.com/kvistgaard/blygoth, 0.1)" }, fetchImpl,
      });
      return data;
    } catch (error) {
      // This concerns the channel, not the post, so it is reported like a wrong key.
      if (error.code === UNKNOWN_WEBHOOK) throw new NetworkError(`The webhook of ${name} does not exist any more`, { status: 403 });
      throw error;
    }
  }

  const home = async () => channel ??= await ask("");

  function message({ item, page, images }) {
    const { content, title } = composeForDiscord(item, page);
    const files = images.filter((image) => image.bytes.length <= FILE_BYTES).slice(0, FILES);
    const json = {
      content,
      allowed_mentions: { parse: [] }, // a copy never calls anyone
      attachments: files.map((image, index) => ({ id: index, filename: image.name, description: image.alt.slice(0, 1024) })),
    };
    const left = images.length - files.length;
    return { json, files, title, ...(left && { note: `${left} of ${images.length} pictures left out: too large or too many` }) };
  }

  function sending(json, files) {
    if (!files.length) return { json };
    const body = new FormData();
    body.set("payload_json", JSON.stringify(json));
    for (const [index, image] of files.entries()) body.set(`files[${index}]`, new Blob([image.bytes], { type: image.mime }), image.name);
    return { body };
  }

  /** In a forum channel each copy is a thread, which later requests must name. */
  async function pathOf(remoteId) {
    const [place, messageId] = remoteId.split("/");
    return `/messages/${messageId}${place === (await home()).channel_id ? "" : `?thread_id=${place}`}`;
  }

  return {
    name: keyOf(name),
    canEdit: true,
    prepare: () => ({}),

    /** Nobody can look: either Discord had refused, or only the owner can tell. */
    async findEarlier(attempt) {
      if (!attempt.refused) {
        throw new NetworkError("Discord did not confirm this copy. Look in the channel; if it is not there, it is sent with the next version of the post");
      }
      delete attempt.refused;
      return null;
    },

    async create({ attempt, ...post }) {
      const { json, files, title, note } = message(post);
      let sent;
      try {
        const { guild_id: server } = await home();
        const create = (more) => ask("?wait=true", { method: "POST", ...sending({ ...json, ...more }, files) });
        sent = await create().catch((error) => {
          if (error.code !== FORUM_NEEDS_TITLE) throw error;
          return create({ thread_name: title });
        });
        return {
          remoteId: `${sent.channel_id}/${sent.id}`,
          url: server ? `https://discord.com/channels/${server}/${sent.channel_id}/${sent.id}` : null,
          ...(note && { note }),
        };
      } catch (error) {
        if (!error.unsure) attempt.refused = true;
        throw error;
      }
    },

    async edit({ remoteId, ...post }) {
      const { json, files } = message(post);
      await ask(await pathOf(remoteId), { method: "PATCH", ...sending(json, files) });
      return {};
    },

    async remove({ remoteId }) {
      await ask(await pathOf(remoteId), { method: "DELETE", expect: [204] })
        .catch((error) => { if (error.status !== 404) throw error; });
    },
  };
}
