// Posting through Buffer: Substack Notes, which offers outside tools no direct
// way in, and X and LinkedIn. Buffer publishes a moment after it accepts a post,
// so the address comes later. A published copy can only be changed on its network.
import { setTimeout as sleep } from "node:timers/promises";
import { NetworkError, call } from "./http.js";
import { LIMITS, THREAD_OPENING, onX, withSiteNames } from "./rules.js";
import { cutWithLink, isLinked, shorten, spellLinks, split, titleOf, wordsFor } from "./text.js";
import { isTraced, traceOf } from "./trace.js";

const units = (text) => text.length;

/**
 * `service` is Buffer's name for the network. `card` says whether a link
 * card is added. What fits is in LIMITS.
 */
const NETWORKS = {
  substack: {
    label: "Substack", service: "substack", ...LIMITS.substack, count: units, card: true,
    images: 6, bytes: { "image/jpeg": 8e6, "image/png": 8e6, "image/webp": 8e6, "image/gif": 15e6 },
  },
  linkedin: {
    label: "LinkedIn", service: "linkedin", ...LIMITS.linkedin, count: units, card: true,
    images: 20, bytes: { "image/jpeg": 10e6, "image/png": 10e6, "image/webp": 10e6 },
  },
  // X makes its own card from the address in the text.
  x: {
    label: "X", service: "twitter", ...LIMITS.x, count: onX, card: false,
    images: 4, bytes: { "image/jpeg": 5e6, "image/png": 5e6, "image/webp": 5e6 },
  },
};

const POST = "id status externalLink error { message }";

const CHANNELS = `query { account { organizations { id } } }`;
const CHANNELS_OF = `query ($input: ChannelsInput!) { channels(input: $input) { id service isDisconnected isLocked } }`;
const CREATE = `mutation ($input: CreatePostInput!) { createPost(input: $input) {
  __typename ... on PostActionSuccess { post { ${POST} } } ... on MutationError { message } } }`;
const FIND = `query ($input: PostsInput!, $after: String) { posts(first: 50, after: $after, input: $input) {
  edges { node { ${POST} text } } pageInfo { hasNextPage endCursor } } }`;
const READ = `query ($input: PostInput!) { post(input: $input) { ${POST} } }`;
const DELETE = `mutation ($input: DeletePostInput!) { deletePost(input: $input) {
  __typename ... on DeletePostSuccess { id } ... on MutationError { message } } }`;

/**
 * The text of a copy, and `parts` if it is a thread. `hasCard` says whether the
 * link is at its end, where a link card fits. The link is left out only
 * where nothing else is: a text that does not fit is cut, and has the link.
 */
export function composeForBuffer(name, item, page, characters = NETWORKS[name].characters) {
  const { count, perUrl, parts: mostParts = 1 } = NETWORKS[name];
  const words = wordsFor({ ...item, noLink: false });
  const title = titleOf(words.paragraphs) || new URL(page).host;
  const measure = (run) => (run.href && perUrl ? perUrl : count(run.text));
  const size = (runs) => runs.reduce((sum, run) => sum + measure(run), 0);
  const room = characters - measure({ text: page, href: page }) - 2;
  if (item.noLink || (item.asThread && mostParts > 1)) {
    const spelled = spellLinks(wordsFor(item).runs);
    const isOpen = item.noLink || isLinked(spelled);
    const parts = split(name === "x" ? withSiteNames(spelled) : spelled, (part) => (part || isOpen ? characters : room), measure)
      .map((part) => part.map((run) => run.text).join(""));
    if (parts[0] && parts.length <= mostParts) {
      if (!isOpen) parts[0] += `\n\n${page}`;
      return { text: parts[0], title, hasCard: parts[0].endsWith(page), ...(parts.length > 1 ? { parts } : {}) };
    }
  }
  const spelled = spellLinks(words.runs);
  const runs = cutWithLink(words, (isOpen) => {
    const most = isOpen ? characters : room;
    let limit = words.whole ? most : Math.min(most, THREAD_OPENING);
    let { runs: kept } = shorten(spelled, limit, measure);
    // Cutting works in whole characters, some of which cost more than one.
    while (size(kept) > most) ({ runs: kept } = shorten(spelled, limit -= Math.max(1, Math.floor(limit / 50)), measure));
    return kept;
  });
  const text = runs.map((run) => run.text).join("");
  if (isLinked(runs)) return { text, title, hasCard: text.endsWith(page) };
  return { text: text ? `${text}\n\n${page}` : page, title, hasCard: true };
}

/**
 * One client for each name in `networks` ("substack", "x", "linkedin").
 * `channelIds` is needed only for a network with several channels in Buffer.
 * `characters` has the limits that depend on the account, such as `{ x: 25000 }`.
 */
export function buffer({ apiKey, networks, channelIds = {}, characters = {}, service = "https://api.buffer.com", fetchImpl, wait = sleep }) {
  let connected = null;

  async function ask(query, variables = {}) {
    const { data: answer } = await call(service, {
      method: "POST", headers: { authorization: `Bearer ${apiKey}` }, json: { query, variables }, fetchImpl,
    });
    const error = answer?.errors?.[0];
    if (error) throw refusal(error.extensions?.code, error.message, (error.extensions?.retryAfterSeconds ?? 0) * 1000);
    if (!answer?.data) throw new NetworkError("Buffer sent an answer that could not be read", { retry: true, unsure: true });
    return answer.data;
  }

  /** Every channel in the account, asked for once per run. */
  function allChannels() {
    connected ??= (async () => {
      const { account } = await ask(CHANNELS);
      const found = [];
      for (const { id: organizationId } of account.organizations) {
        const { channels } = await ask(CHANNELS_OF, { input: { organizationId } });
        found.push(...channels.map((channel) => ({ ...channel, organizationId })));
      }
      return found;
    })();
    return connected;
  }

  async function findChannel(name) {
    const { label, service: known } = NETWORKS[name];
    const found = (await allChannels()).filter((c) => c.service === known && (!channelIds[name] || c.id === channelIds[name]));
    // These concern the account, not the post, so they are reported like a wrong key.
    const problem = !found.length ? `Buffer has no ${label} channel`
      : found.length > 1 ? `Buffer has several ${label} channels; choose one`
        : found[0].isDisconnected ? `Buffer has lost its connection to ${label}; reconnect it there`
          : found[0].isLocked ? `The ${label} channel is locked in Buffer` : null;
    if (problem) throw new NetworkError(problem, { status: 403 });
    return found[0];
  }

  const read = async (id) => (await ask(READ, { input: { id } })).post;

  return networks.map((name) => client(name, { ask, read, wait, characters: characters[name], findChannel: () => findChannel(name) }));
}

function client(name, { ask, read, wait, characters, findChannel }) {
  const { label, service, card, images: most, bytes } = NETWORKS[name];
  return {
    name,
    canEdit: false,
    prepare: ({ item, page }) => traceOf(composeForBuffer(name, item, page, characters).text, page),

    async findEarlier({ startedAt, says }, { page }) {
      const { id, organizationId } = await findChannel();
      const input = {
        organizationId, filter: { channelIds: [id], createdAt: { start: new Date(startedAt - 60_000).toISOString() } },
      };
      for (let after = null; ;) {
        const { posts } = await ask(FIND, { input, after });
        const earlier = posts.edges.map((edge) => edge.node)
          .find((post) => post.status !== "error" && isTraced({ says }, post.text, page));
        if (earlier) return located(earlier);
        if (!posts.pageInfo.hasNextPage) return null;
        after = posts.pageInfo.endCursor;
      }
    },

    async create({ item, page, images }) {
      const { id } = await findChannel();
      const fitting = images.filter((image) => image.bytes.length <= (bytes[image.mime] ?? 0)).slice(0, most);
      const { text, title, hasCard, parts } = composeForBuffer(name, item, page, characters);
      // Buffer fetches the pictures itself. They cannot go together with a link card.
      const assets = fitting.map((image) => ({ image: { url: image.url, metadata: { altText: image.alt } } }));
      const metadata = parts ? { thread: parts.map((part, i) => ({ text: part, assets: i ? [] : assets })) }
        : card && hasCard && !fitting.length ? { linkAttachment: { url: page, title } } : null;
      const { createPost: answer } = await ask(CREATE, {
        input: {
          channelId: id, text, schedulingType: "automatic", mode: "shareNow",
          assets, ...(metadata && { metadata: { [service]: metadata } }),
        },
      });
      if (answer.__typename !== "PostActionSuccess") throw refusal(answer.__typename, answer.message);
      let post = located(answer.post);
      for (let tries = 0; post.unconfirmed && tries < 3; tries++) {
        await wait(2000 * (tries + 1));
        // The post is with Buffer now, so trouble here must not look like a failed post.
        try { post = located(await read(post.remoteId)); } catch { break; }
      }
      return {
        ...post,
        ...(fitting.length < images.length ? { note: `${images.length - fitting.length} pictures were too large, too many or of an unsuitable type` } : {}),
      };
    },

    /** What became of a post that Buffer had accepted but not yet published. */
    confirm: async ({ remoteId }) => located(await read(remoteId)),

    async remove({ remoteId, url }) {
      let post;
      try {
        post = await read(remoteId);
      } catch (error) {
        if (error.status !== 404) throw error;
        return { byHand: `Check on ${label} whether this copy is still there, and delete it`, url };
      }
      if (post.status === "sent") return { byHand: `Delete this copy on ${label}`, url: post.externalLink ?? url };
      if (post.status === "sending") throw new NetworkError("Buffer is publishing this copy right now", { retry: true });
      const { deletePost: answer } = await ask(DELETE, { input: { id: remoteId } });
      if (answer.__typename !== "DeletePostSuccess") throw refusal(answer.__typename, answer.message);
      return null;
    },
  };
}

function located({ id, status, externalLink, error }) {
  if (status === "error") throw new NetworkError(`Buffer could not publish the post: ${error?.message ?? "no reason given"}`);
  return { remoteId: id, url: externalLink ?? null, unconfirmed: status !== "sent" || !externalLink };
}

/** Buffer reports most problems inside an ordinary answer, by name. */
function refusal(name, message, retryAfterMs = 0) {
  const text = `Buffer refused: ${message ?? name ?? "no reason given"}`;
  switch (name) {
    case "UNAUTHORIZED": case "UnauthorizedError": return new NetworkError(text, { status: 401 });
    case "FORBIDDEN": return new NetworkError(text, { status: 403 });
    case "NOT_FOUND": case "NotFoundError": return new NetworkError(text, { status: 404 });
    case "RATE_LIMIT_EXCEEDED": case "LimitReachedError": return new NetworkError(text, { retry: true, retryAfterMs });
    case "UNEXPECTED": case "UnexpectedError": case "RestProxyError":
      return new NetworkError(text, { retry: true, unsure: true });
    default: return new NetworkError(text);
  }
}
