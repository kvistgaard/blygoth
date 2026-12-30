import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { chosenChannels, composeForDiscord, discord as connect, discordChannels } from "../src/crosspost/discord.js";
import { crosspost } from "../src/crosspost/engine.js";
import { parsePost } from "../src/publish/sources.js";
import { share } from "../src/share.js";
import { ID, ME, makeItem, tempStore } from "./helpers.js";

const NOW = Date.now();
const HOUR = 3_600_000;
const WEBHOOK = "https://discord.com/api/webhooks/11/to-ken_1";
const post = (overrides) => makeItem(ID.a, { origin: ME, ...overrides });
const page = `${ME}f/${ID.a}/`;

// A stand-in for Discord, following its published reference.
const channel = {};
beforeEach(() => Object.assign(channel, { messages: new Map(), requests: [], forum: false, fail: null, gone: false }));

async function fakeDiscord(address, { method, body, headers }) {
  const url = new URL(address);
  assert.ok(address.startsWith("https://discord.com/api/v10/webhooks/11/to-ken_1"));
  assert.match(headers["user-agent"], /^DiscordBot \(/);
  const refuse = (status, code) => Response.json({ message: "no", code }, { status });
  if (channel.gone) return refuse(404, 10015);
  const messageId = url.pathname.split("/messages/")[1];
  if (method === "GET") return Response.json({ id: "11", channel_id: "22", guild_id: "33" });
  if (channel.fail === "lost") { channel.fail = null; throw new Error("connection lost"); }
  if (channel.fail) { const status = channel.fail; channel.fail = null; return refuse(status, 0); }
  const json = body instanceof FormData ? JSON.parse(body.get("payload_json")) : body && JSON.parse(body);
  if (json) channel.requests.push({ ...json, files: body instanceof FormData ? [...body.keys()].filter((key) => key.startsWith("files")) : [] });
  if (method === "POST") {
    assert.equal(url.searchParams.get("wait"), "true");
    if (channel.forum && !json.thread_name) return refuse(400, 220001);
    const id = String(100 + channel.messages.size);
    const place = channel.forum ? id : "22";
    channel.messages.set(id, { ...json, place });
    return Response.json({ id, channel_id: place });
  }
  const found = channel.messages.get(messageId);
  if (!found || (url.searchParams.get("thread_id") ?? "22") !== found.place) return refuse(404, 10008);
  if (method === "PATCH") { Object.assign(found, json); return Response.json({ id: messageId }); }
  channel.messages.delete(messageId);
  return new Response(null, { status: 204 });
}

async function setup({ webhook = WEBHOOK, pictureSize = 10 } = {}) {
  const store = await tempStore();
  const run = (item, now = NOW) => crosspost({
    posts: [{ item, networks: ["discord:pkm"] }], store, now, isLive: async () => true,
    clients: [connect({ name: "pkm", webhook, fetchImpl: fakeDiscord })],
    fetchUrl: async () => ({ status: 200, body: Buffer.alloc(pictureSize) }),
  });
  return { run, copy: async () => (await store.read("copies", {}))[ID.a]?.["discord:pkm"] };
}

test("the words arrive as written, with links and without accidental formatting", () => {
  const { content } = composeForDiscord(post({ content_md: "A \\*star\\* and [a link](https://a.example/x_y)\n\n\\# no heading @everyone\n\nhttps://b.example/" }), page);
  assert.equal(content, `A \\*star\\* and [a link](<https://a.example/x_y>)\n\n\\# no heading @everyone\n\n<https://b.example/>\n\n${page}`);
});

test("shows a quote as a quote, without marks of ours", () => {
  const { content } = composeForDiscord(post({ content_md: "Mine\n\n> One [link](https://a.example/).\n>\n> # Two\n> - three\n> — Me\n\nEnd" }), page);
  assert.equal(content, `Mine\n\n> One [link](<https://a.example/>).\n\n> Two\n\n> • three\n— Me\n\nEnd\n\n${page}`);
  assert.match(composeForDiscord(post({ content_md: `> ${"word ".repeat(600)}` }), page).content, /^> word .*word…\n\nhttps/);
});

test("long posts are cut to 2,000 characters, and threads to their opening", () => {
  for (const words of ["дума_ ", "👩‍👩‍👧 ", "[x](https://a.example/a/long/address) "]) {
    const { content } = composeForDiscord(post({ content_md: words.repeat(900) }), page);
    assert.ok(content.length <= 2000 && content.includes("…") && content.endsWith(`\n\n${page}`));
  }
  const thread = post({ kind: "thread", content_md: "# On autonomy\n\nThe opening.\n\nThe rest." });
  assert.deepEqual(composeForDiscord(thread, page), { content: `The opening.\n\n${page}`, title: "On autonomy" });
});

test("posts once, calls nobody, follows changes, and disappears with the post", async () => {
  const { run, copy } = await setup();
  await run(post());
  assert.deepEqual(await run(post()), []);
  assert.equal(channel.messages.size, 1);
  assert.deepEqual(channel.requests[0].allowed_mentions, { parse: [] });
  assert.equal((await copy()).url, "https://discord.com/channels/33/22/100");
  await run(post({ version: 2, content_md: "Better words" }));
  assert.ok(channel.messages.get("100").content.startsWith("Better words"));
  assert.equal((await copy()).url, "https://discord.com/channels/33/22/100");
  await run(post({ version: 3, kind: "withdrawn", content_md: "" }));
  assert.equal(channel.messages.size, 0);
});

test("in a forum channel each copy is a thread with a title", async () => {
  channel.forum = true;
  const { run } = await setup();
  await run(post({ content_md: "First line\n\nMore" }));
  assert.equal(channel.messages.get("100").thread_name, "First line");
  await run(post({ version: 2, content_md: "Changed" }));
  assert.ok(channel.messages.get("100").content.startsWith("Changed"));
  await run(post({ version: 3, kind: "withdrawn", content_md: "" }));
  assert.equal(channel.messages.size, 0);
});

test("pictures travel with their descriptions, and too large ones are left out", async () => {
  const media = [{ url: "media/a.png", mime: "image/png", alt: "A cat" }];
  await (await setup()).run(post({ media }));
  assert.deepEqual(channel.requests[0].files, ["files[0]"]);
  assert.equal(channel.requests[0].attachments[0].description, "A cat");
  const [result] = await (await setup({ pictureSize: 21 * 1024 * 1024 })).run(post({ media }));
  assert.match(result.note, /1 of 1 pictures/);
  assert.deepEqual(channel.requests[1].files, []);
});

test("a refusal is tried again, but a copy that may exist is not sent twice", async () => {
  const { run } = await setup();
  channel.fail = 429;
  assert.equal((await run(post()))[0].final, false);
  assert.equal((await run(post(), NOW + HOUR))[0].ok, true);

  const other = await setup();
  channel.fail = "lost";
  await other.run(post());
  const [result] = await other.run(post(), NOW + HOUR);
  assert.match(result.message, /Look in the channel/);
  assert.equal(result.final, true);
  assert.equal(channel.messages.size, 1);
  assert.deepEqual(await other.run(post(), NOW + 2 * HOUR), []);
  assert.equal((await other.run(post({ version: 2 }), NOW + 3 * HOUR))[0].ok, true);
});

test("a wrong or deleted webhook spoils no post and is never shown", async () => {
  for (const webhook of ["https://evil.example/secret", WEBHOOK]) {
    channel.gone = webhook === WEBHOOK;
    const { run, copy } = await setup({ webhook });
    const [result] = await run(post());
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.message, /secret|to-ken/);
    assert.equal((await copy()).failure, undefined);
    channel.gone = false;
  }
});

const TWO = `pkm/general: ${WEBHOOK}\nOntology/News ${WEBHOOK}`;
const names = (clients) => clients.map((client) => client.name);

test("reads the channels, the first being the default", () => {
  const clients = discordChannels(`\n${TWO}\r\nnot a line\n`);
  assert.deepEqual(names(clients), ["discord:pkm/general", "discord:ontology/news"]);
  assert.deepEqual(clients.map((client) => client.isDefault), [true, false]);
  assert.deepEqual(names(discordChannels(WEBHOOK)), ["discord:default"]);
});

test("a post names its channels, or gets the default and stays there", () => {
  const clients = discordChannels(TWO);
  const choose = (settings, copies) => chosenChannels(parsePost(ID.a, `---\n${settings}\n---\nText`), copies, clients);
  assert.deepEqual(choose("networks: bluesky"), []);
  assert.deepEqual(choose("networks: bluesky, discord"), ["discord:pkm/general"]);
  assert.deepEqual(choose("networks: discord\ndiscord: Ontology/News"), ["discord:ontology/news"]);
  assert.deepEqual(choose("discord:\n  - default\n  - ontology/news"), ["discord:pkm/general", "discord:ontology/news"]);
  assert.deepEqual(choose("networks: discord", { "discord:old/one": { status: "posted" } }), ["discord:old/one"]);
  assert.deepEqual(choose("networks: discord", { "discord:old/one": { attempt: { refused: true } } }), ["discord:pkm/general"]);
});

test("sends to each chosen channel, and says when one is not known", async () => {
  const store = await tempStore();
  const send = (channels, lines = TWO, item = post()) => share({
    documents: new Map([[ID.a, item]]), posts: new Map([[ID.a, { networks: [], discord: channels }]]), settings: { language: "en" },
    clients: discordChannels(lines, { fetchImpl: fakeDiscord }), store, fetchUrl: async () => ({ status: 404 }), isLive: async () => true,
  });
  const { copies } = await send(["pkm/general", "typo"]);
  assert.deepEqual(copies.map((copy) => [copy.network, copy.ok]), [["discord:pkm/general", true], ["discord:typo", false]]);
  assert.match(copies[1].message, /no channel typo. It has pkm\/general, ontology\/news/);
  // Once the channel is there, the copy is sent, and the first one is not repeated.
  assert.deepEqual((await send(["pkm/general", "typo"], `${TWO}\ntypo ${WEBHOOK}`)).copies.map((copy) => [copy.network, copy.ok]), [["discord:typo", true]]);
  assert.equal(channel.messages.size, 2);
});
