import assert from "node:assert/strict";
import test from "node:test";
import { pageOf } from "../src/blyg/item.js";
import { wordsFor } from "../src/crosspost/text.js";
import { sendMentions } from "../src/mentions/send.js";
import { connected, liveCheck, share } from "../src/share.js";
import { ID, ME, OTHER, fakeWeb, makeItem, tempStore } from "./helpers.js";

const HOUR = 3_600_000;
const mine = (id, overrides) => makeItem(id, { origin: ME, ...overrides });
const thirdParty = "https://site.example/post";

test("notes of a thread are sent in order, each answering the one before", async () => {
  const sent = [];
  const client = {
    name: "bluesky", canEdit: true, prepare: () => ({}), findEarlier: async () => null,
    place: async ({ remoteId }) => remoteId,
    async create({ item, replyTo }) { sent.push([item.id, replyTo ?? null, item.language]); return { remoteId: `at-${item.id}`, url: "https://bsky.app/x" }; },
  };
  const documents = new Map([
    [ID.a, mine(ID.a, { kind: "thread", created: "2026-12-02T10:00:00Z", transclusions: [{ id: ID.c, version: 1 }, { id: ID.b, version: 1 }] })],
    [ID.b, mine(ID.b, { created: "2026-12-04T10:00:00Z" })],
    [ID.c, mine(ID.c, { created: "2026-12-03T10:00:00Z" })],
    [ID.d, mine(ID.d)],
  ]);
  const post = (thread, language = null) => ({ networks: ["bluesky"], thread, language });
  const posts = new Map([[ID.a, post(null)], [ID.b, post(ID.a, "bg")], [ID.c, post(ID.a)]]);
  const { copies } = await share({
    documents, posts, settings: { language: "en" }, clients: [client], store: await tempStore(), fetchUrl: fakeWeb(), isLive: async () => true,
  });
  assert.deepEqual(sent, [[ID.a, null, "en"], [ID.c, `at-${ID.a}`, "en"], [ID.b, `at-${ID.c}`, "bg"]]);
  assert.equal(copies.every((copy) => copy.ok), true);
});

test("nothing is sent before the public page shows the version", async () => {
  const web = fakeWeb({ [`${ME}items/${ID.a}.json?v=2`]: JSON.stringify(mine(ID.a)) });
  let clock = 0;
  const waits = [];
  const wait = async (ms) => {
    waits.push(ms);
    clock += ms;
    if (waits.length === 2) web.pages[`${ME}items/${ID.a}.json?v=2`] = JSON.stringify(mine(ID.a, { version: 2 }));
  };
  const options = { fetchUrl: web, wait, now: () => clock };
  assert.equal(await liveCheck(options)(mine(ID.a, { version: 2 })), false);
  assert.equal(await liveCheck({ ...options, waitMs: 60_000 })(mine(ID.a, { version: 2 })), true);
  assert.equal(waits.length, 2);
});

test("mentions go out once per version, are tried again, and are withdrawn", async () => {
  const posted = [];
  let answer = 503;
  const web = fakeWeb({
    [`${OTHER}blyg.json`]: JSON.stringify({ blyg: "0.4", title: "Other", webmention: "inbox" }),
    [`${OTHER}inbox`]: (options) => { posted.push(options.content); return { status: answer }; },
    [thirdParty]: { text: `<!-- <link rel=webmention href="/no"> --><a href="/hook" rel="nofollow webmention">x</a>` },
    "https://site.example/hook": (options) => { posted.push(options.content); return { status: 202 }; },
  });
  const store = await tempStore();
  const run = (item, now) => sendMentions({ items: [item], held: new Map(), store, fetchUrl: web, now });
  const item = mine(ID.a, { kind: "thread", stub_of: { url: thirdParty }, transclusions: [{ id: ID.b, version: 1, origin: OTHER }, { id: ID.c, version: 1 }] });

  assert.deepEqual((await run(item, 0)).map((r) => r.state).sort(), ["sent", "waiting"]);
  assert.equal(posted.length, 2);
  assert.ok(posted.includes(new URLSearchParams({ source: `${ME}f/${ID.a}/`, target: `${OTHER}items/${ID.b}.json` }).toString()));
  assert.equal((await run(item, 1000)).length, 0);
  answer = 200;
  assert.deepEqual((await run(item, HOUR)).map((r) => r.state), ["sent"]);
  assert.equal((await run({ ...item, version: 2 }, 2 * HOUR)).length, 0);
  assert.equal((await run({ ...item, transclusions: [{ id: ID.b, version: 2, origin: OTHER }] }, 3 * HOUR)).length, 1);
  assert.equal((await run(mine(ID.a, { kind: "withdrawn", content_md: "" }), 4 * HOUR)).length, 2);
  assert.equal((await run(mine(ID.a, { kind: "withdrawn", content_md: "" }), 5 * HOUR)).length, 0);
});

test("a site that takes no mentions is not asked again", async () => {
  const web = fakeWeb({ [thirdParty]: "<p>No</p>" });
  const store = await tempStore();
  const item = mine(ID.a, { stub_of: { url: thirdParty } });
  const run = (doc) => sendMentions({ items: [doc], held: new Map(), store, fetchUrl: web, now: 0 });
  assert.equal((await run(item))[0].state, "none");
  assert.equal((await run(item)).length, 0);
  assert.equal((await run(mine(ID.a))).length, 0);
});

test("a link without words of its own gets those of its post in a copy", async () => {
  const sent = [];
  const client = {
    name: "bluesky", canEdit: true, prepare: () => ({}), findEarlier: async () => null,
    async create({ item }) { sent.push(item.content_md); return { remoteId: "1", url: "https://bsky.app/x" }; },
  };
  const documents = new Map([
    [ID.a, mine(ID.a, { content_md: `See [[${ID.b}]], [[${ID.b}|this]] and [[${ID.c}]].` })],
    [ID.b, mine(ID.b, { content_html: "<h1>My [first] thread</h1>\n" })],
  ]);
  const posts = new Map([[ID.a, { networks: ["bluesky"], thread: null, language: null }]]);
  await share({ documents, posts, settings: { language: "en" }, clients: [client], store: await tempStore(), fetchUrl: fakeWeb({}), isLive: async () => true, now: Date.parse("2026-12-05T10:00:00Z") });
  assert.deepEqual(sent, [`See [[${ID.b}|My first thread]], [[${ID.b}|this]] and [[${ID.c}]].`]);
});

test("a copy has the address of a note that is shown, and not its words", async () => {
  const sent = [];
  const client = {
    name: "bluesky", canEdit: true, prepare: () => ({}), findEarlier: async () => null,
    async create({ item }) { sent.push([item.content_md, wordsFor(item).runs.map(({ text }) => text).join("")]); return { remoteId: "1", url: "https://bsky.app/x" }; },
  };
  const documents = new Map([
    [ID.a, mine(ID.a, { kind: "fragment", content_md: `Look:\n\n[[${ID.b}|A lamp.]]\n\nMore [[${ID.b}|A lamp.]] and [[${ID.b}|light]], \`[[${ID.b}|A lamp.]]\`.` })],
    [ID.b, mine(ID.b, { kind: "fragment", content_html: "<p>A <em>lamp</em>.</p>\n" })],
  ]);
  const posts = new Map([[ID.a, { networks: ["bluesky"], thread: null, language: null }]]);
  await share({ documents, posts, settings: { language: "en" }, clients: [client], store: await tempStore(), fetchUrl: fakeWeb({}), isLive: async () => true, now: Date.parse("2026-12-05T10:00:00Z") });
  const address = pageOf(documents.get(ID.b));
  assert.equal(sent[0][0], `Look:\n\n<${address}>\n\nMore <${address}> and [[${ID.b}|light]], \`[[${ID.b}|A lamp.]]\`.`);
  assert.ok(sent[0][1].startsWith(`Look:\n\n${address}\n\nMore ${address} and light, `));
});

test("only networks with an account are offered, and a workflow that lacks a line forgets none", () => {
  const env = { BLUESKY_HANDLE: "me", BLUESKY_APP_PASSWORD: "p", MASTODON_SERVER: "https://m.example", MASTODON_TOKEN: "", NOSTR_PRIVATE_KEY: "", BUFFER_API_KEY: "" };
  assert.deepEqual(connected({ ...env, DISCORD_WEBHOOKS: "" }, ["mastodon", "discord"]), ["bluesky"]);
  assert.deepEqual(connected({ ...env, BUFFER_API_KEY: "b" }, ["discord"]), ["bluesky", "discord", "substack", "x", "linkedin"]);
});

test("a thread's copy has the address of a note that it shows, but not of its own notes or of quotes", async () => {
  const sent = [];
  const client = {
    name: "x", canEdit: true, prepare: () => ({}), findEarlier: async () => null,
    async create({ item }) { sent.push([wordsFor(item).runs.map(({ text }) => text).join(""), Boolean(item.noLink)]); return { remoteId: "1", url: "https://x.com/x" }; },
  };
  const note = (id, more) => mine(id, { kind: "fragment", content_html: "<p>Words.</p>\n", ...more });
  const send = async (content_md, transclusions) => {
    const documents = new Map([
      [ID.a, mine(ID.a, { kind: "thread", content_md, transclusions })], [ID.b, note(ID.b)], [ID.c, note(ID.c)],
    ]);
    const posts = new Map([[ID.a, { networks: ["x"], thread: null, language: null }], [ID.b, { networks: [], thread: null }], [ID.c, { networks: [], thread: ID.a }]]);
    await share({ documents, posts, settings: { language: "en" }, clients: [client], store: await tempStore(), fetchUrl: fakeWeb({}), isLive: async () => true, now: Date.parse("2026-12-05T10:00:00Z") });
    return sent.at(-1);
  };
  const [b, c, d] = [ID.b, ID.c, ID.d].map((id) => ({ id, version: 1 }));
  assert.deepEqual(await send(`# A\n\nLook:\n![[${ID.b}]]\nMore.\n\n![[${ID.c}]]`, [b, c]), [`Look:\n\n${ME}f/${ID.b}/\n\nMore.`, true]);
  // Some words of a note, and posts of others, stay on the blyg, so the copy links to it.
  assert.deepEqual(await send(`# A\n\nLook:\n\n![[${ID.b}]]\n> Words`, [{ ...b, selector: { exact: "Words" } }]), ["Look:", false]);
  assert.deepEqual(await send(`# A\n\nLook:\n\n![[${ID.d}]]`, [{ ...d, origin: OTHER }]), ["Look:", false]);
});
