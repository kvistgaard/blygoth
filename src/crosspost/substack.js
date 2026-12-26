// Posting to Substack Notes through Buffer, because Substack offers outside
// tools no direct way in. Buffer publishes a moment after it accepts a note, so
// the address comes later. A published note can only be changed in Substack.
import { setTimeout as sleep } from "node:timers/promises";
import { NetworkError, call } from "./http.js";
import { graphemes, shorten, spellLinks, titleOf, wordsFor } from "./text.js";

const CHARACTERS = 10_000;
const THREAD_OPENING = 500;
const IMAGE_COUNT = 6;
const IMAGE_BYTES = 8_000_000;
const GIF_BYTES = 15_000_000;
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

/** The page's address is always in the text: it is also how an interrupted attempt is found again. */
export function composeForSubstack(item, page) {
  const words = wordsFor(item);
  const room = CHARACTERS - page.length - 2;
  // Counted in UTF-16 units, the strictest way a limit is counted.
  const { runs } = shorten(spellLinks(words.runs), words.whole ? room : THREAD_OPENING, (run) => run.text.length);
  let text = runs.map((run) => run.text).join("");
  // Cutting works in whole characters, which can be several units long.
  while (text.length > room) text = `${graphemes(text).slice(0, -21).join("")}…`;
  return { text: text ? `${text}\n\n${page}` : page, title: titleOf(words.paragraphs) || new URL(page).host };
}

/** `channelId` is needed only when Buffer has more than one Substack channel. */
export function substack({ apiKey, channelId = null, service = "https://api.buffer.com", fetchImpl, wait = sleep }) {
  let channel = null;

  async function ask(query, variables = {}) {
    const { data: answer } = await call(service, {
      method: "POST", headers: { authorization: `Bearer ${apiKey}` }, json: { query, variables }, fetchImpl,
    });
    const error = answer?.errors?.[0];
    if (error) throw refusal(error.extensions?.code, error.message, (error.extensions?.retryAfterSeconds ?? 0) * 1000);
    if (!answer?.data) throw new NetworkError("Buffer sent an answer that could not be read", { retry: true, unsure: true });
    return answer.data;
  }

  async function findChannel() {
    if (channel) return channel;
    const { account } = await ask(CHANNELS);
    const found = [];
    for (const { id: organizationId } of account.organizations) {
      const { channels } = await ask(CHANNELS_OF, { input: { organizationId } });
      found.push(...channels.filter((c) => c.service === "substack" && (!channelId || c.id === channelId))
        .map((c) => ({ ...c, organizationId })));
    }
    // These concern the account, not the post, so they are reported like a wrong key.
    const problem = !found.length ? "Buffer has no Substack channel"
      : found.length > 1 ? "Buffer has several Substack channels; choose one"
        : found[0].isDisconnected ? "Buffer has lost its connection to Substack; reconnect it there"
          : found[0].isLocked ? "The Substack channel is locked in Buffer" : null;
    if (problem) throw new NetworkError(problem, { status: 403 });
    [channel] = found;
    return channel;
  }

  const read = async (id) => (await ask(READ, { input: { id } })).post;

  return {
    name: "substack",
    canEdit: false,
    prepare: () => ({}),

    async findEarlier({ startedAt }, { page }) {
      const { id, organizationId } = await findChannel();
      const input = {
        organizationId, filter: { channelIds: [id], createdAt: { start: new Date(startedAt - 60_000).toISOString() } },
      };
      for (let after = null; ;) {
        const { posts } = await ask(FIND, { input, after });
        const earlier = posts.edges.map((edge) => edge.node)
          .find((post) => post.status !== "error" && (post.text === page || post.text.endsWith(`\n${page}`)));
        if (earlier) return located(earlier);
        if (!posts.pageInfo.hasNextPage) return null;
        after = posts.pageInfo.endCursor;
      }
    },

    async create({ item, page, images }) {
      const { id } = await findChannel();
      const fitting = images
        .filter((image) => image.bytes.length <= (image.mime === "image/gif" ? GIF_BYTES : IMAGE_BYTES))
        .slice(0, IMAGE_COUNT);
      const { text, title } = composeForSubstack(item, page);
      const { createPost: answer } = await ask(CREATE, {
        input: {
          channelId: id, text, schedulingType: "automatic", mode: "shareNow",
          // Buffer fetches the pictures itself. They cannot go together with a link card.
          assets: fitting.map((image) => ({ image: { url: image.url, metadata: { altText: image.alt } } })),
          ...(fitting.length ? {} : { metadata: { substack: { linkAttachment: { url: page, title } } } }),
        },
      });
      if (answer.__typename !== "PostActionSuccess") throw refusal(answer.__typename, answer.message);
      let post = located(answer.post);
      for (let tries = 0; post.unconfirmed && tries < 3; tries++) {
        await wait(2000 * (tries + 1));
        // The note is with Buffer now, so trouble here must not look like a failed post.
        try { post = located(await read(post.remoteId)); } catch { break; }
      }
      return {
        ...post,
        ...(fitting.length < images.length ? { note: `${images.length - fitting.length} pictures were too large or too many` } : {}),
      };
    },

    /** What became of a note that Buffer had accepted but not yet published. */
    confirm: async ({ remoteId }) => located(await read(remoteId)),

    async remove({ remoteId, url }) {
      let post;
      try {
        post = await read(remoteId);
      } catch (error) {
        if (error.status !== 404) throw error;
        return { byHand: "Check in Substack whether this note is still there, and delete it", url };
      }
      if (post.status === "sent") return { byHand: "Delete this note in Substack", url: post.externalLink ?? url };
      if (post.status === "sending") throw new NetworkError("Buffer is publishing this note right now", { retry: true });
      const { deletePost: answer } = await ask(DELETE, { input: { id: remoteId } });
      if (answer.__typename !== "DeletePostSuccess") throw refusal(answer.__typename, answer.message);
      return null;
    },
  };
}

function located({ id, status, externalLink, error }) {
  if (status === "error") throw new NetworkError(`Buffer could not publish the note: ${error?.message ?? "no reason given"}`);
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
