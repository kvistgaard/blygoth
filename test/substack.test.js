import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { crosspost, syndicationOf } from "../src/crosspost/engine.js";
import { composeForSubstack, substack } from "../src/crosspost/substack.js";
import { ID, ME, makeItem, tempStore } from "./helpers.js";

const NOW = Date.now();
const MINUTE = 60_000;
const post = (overrides) => makeItem(ID.a, { origin: ME, ...overrides });
const page = `${ME}f/${ID.a}/`;

// A stand-in for Buffer, following its published reference.
const buffer = {};
beforeEach(() => Object.assign(buffer, {
  notes: new Map(), inputs: [], publishes: true, lose: false, refuse: null,
  channels: [{ id: "x", service: "bluesky" }, { id: "s", service: "substack", isDisconnected: false, isLocked: false }],
}));

async function fakeBuffer(url, { headers, body }) {
  assert.equal(url, "https://api.buffer.com");
  const { query, variables: { input } } = JSON.parse(body);
  const reply = (data) => Response.json(data);
  if (headers.authorization !== "Bearer key") return reply({ errors: [{ message: "no", extensions: { code: "UNAUTHORIZED" } }] });
  if (query.includes("account {")) return reply({ data: { account: { organizations: [{ id: "org" }] } } });
  if (query.includes("channels(")) return reply({ data: { channels: buffer.channels } });
  if (query.includes("createPost(")) {
    if (buffer.refuse) return reply({ data: { createPost: buffer.refuse } });
    // Buffer rejects a link card together with pictures.
    assert.ok(!(input.assets.length && input.metadata?.substack?.linkAttachment));
    buffer.inputs.push(input);
    const note = { id: `n${buffer.notes.size + 1}`, text: input.text, status: "sending", externalLink: null, error: null };
    buffer.notes.set(note.id, note);
    if (buffer.lose) { buffer.lose = false; throw new Error("connection lost"); }
    return reply({ data: { createPost: { __typename: "PostActionSuccess", post: { ...note } } } });
  }
  if (query.includes("posts(")) {
    assert.deepEqual(input.filter.channelIds, ["s"]);
    return reply({ data: { posts: { edges: [...buffer.notes.values()].map((node) => ({ node })), pageInfo: { hasNextPage: false } } } });
  }
  const note = buffer.notes.get(input.id);
  if (!note) return reply({ data: null, errors: [{ message: "gone", extensions: { code: "NOT_FOUND" } }] });
  if (query.includes("deletePost(")) { buffer.notes.delete(input.id); return reply({ data: { deletePost: { __typename: "DeletePostSuccess", id: input.id } } }); }
  if (buffer.publishes) Object.assign(note, { status: "sent", externalLink: `https://substack.com/@me/note/${note.id}` });
  return reply({ data: { post: note } });
}

async function setup({ apiKey = "key", pictureSize = 10 } = {}) {
  const store = await tempStore();
  const run = (item, now = NOW) => crosspost({
    posts: [{ item, networks: ["substack"] }], store, now, isLive: async () => true,
    clients: [substack({ apiKey, fetchImpl: fakeBuffer, wait: async () => {} })],
    fetchUrl: async () => ({ status: 200, body: Buffer.alloc(pictureSize) }),
  });
  return { run, copy: async () => (await store.read("copies", {}))[ID.a]?.substack };
}

test("a note carries the full text, spelled-out links and the page's address", () => {
  const { text } = composeForSubstack(post({ content_md: "**Read** [this](https://a.example/x)" }), page);
  assert.equal(text, `Read this (https://a.example/x)\n\n${page}`);
  const long = composeForSubstack(post({ content_md: "👩‍👩‍👧 дума ".repeat(3000) }), page).text;
  assert.ok(long.length <= 10_000);
  assert.ok(long.endsWith(`…\n\n${page}`));
});

test("posts a note once and records its address", async () => {
  const { run, copy } = await setup();
  const [result] = await run(post());
  assert.deepEqual([result.ok, result.url], [true, "https://substack.com/@me/note/n1"]);
  assert.deepEqual(await run(post()), []);
  assert.deepEqual(await run(post({ version: 2 })), [], "a published note cannot be edited");
  assert.equal(buffer.notes.size, 1);
  const [input] = buffer.inputs;
  assert.deepEqual([input.channelId, input.mode, input.schedulingType], ["s", "shareNow", "automatic"]);
  assert.equal(input.metadata.substack.linkAttachment.url, page);
  assert.deepEqual(syndicationOf(post(), { substack: await copy() }), [{ url: "https://substack.com/@me/note/n1", version: 1 }]);
});

test("the address is filled in later when Buffer is slow", async () => {
  const { run, copy } = await setup();
  buffer.publishes = false;
  assert.equal((await run(post()))[0].url, null);
  assert.equal(syndicationOf(post(), { substack: await copy() }), null);
  assert.deepEqual(await run(post(), NOW + 15 * MINUTE), [], "nothing to tell yet");
  buffer.publishes = true;
  const [result] = await run(post(), NOW + 30 * MINUTE);
  assert.deepEqual([result.action, result.url], ["confirm", "https://substack.com/@me/note/n1"]);
  assert.deepEqual(await run(post(), NOW + 45 * MINUTE), []);
  assert.equal(buffer.notes.size, 1);
});

test("asks the owner to look when no address arrives within a day", async () => {
  const { run } = await setup();
  buffer.publishes = false;
  await run(post());
  assert.match((await run(post(), NOW + 25 * 60 * MINUTE))[0].byHand, /check/);
  assert.deepEqual(await run(post(), NOW + 26 * 60 * MINUTE), []);
});

test("a note Buffer fails to publish is reported and not kept as a copy", async () => {
  const { run, copy } = await setup();
  buffer.publishes = false;
  await run(post());
  Object.assign(buffer.notes.get("n1"), { status: "error", error: { message: "Substack said no" } });
  const [result] = await run(post(), NOW + 15 * MINUTE);
  assert.deepEqual([result.ok, result.final], [false, true]);
  assert.match(result.message, /Substack said no/);
  assert.equal((await copy()).status, undefined);
  assert.deepEqual(await run(post(), NOW + 60 * MINUTE), []);
});

test("an answer lost on the way does not lead to a second note", async () => {
  const { run } = await setup();
  buffer.lose = true;
  assert.equal((await run(post()))[0].ok, false);
  await run(post(), NOW + 30 * MINUTE);
  assert.equal(buffer.notes.size, 1);
});

test("withdrawing cancels a waiting note, and asks the owner to delete a published one", async () => {
  const gone = post({ version: 2, kind: "withdrawn", content_md: "" });
  const published = await setup();
  await published.run(post());
  const [result] = await published.run(gone);
  assert.match(result.byHand, /Delete this note/);
  assert.match(JSON.stringify(result), /substack\.com\/@me\/note\/n1/);
  assert.deepEqual(await published.run(gone), []);

  buffer.notes.clear();
  buffer.publishes = false;
  const waiting = await setup();
  await waiting.run(post());
  buffer.notes.get("n1").status = "scheduled";
  assert.equal((await waiting.run(gone))[0].byHand, undefined);
  assert.equal(buffer.notes.size, 0);
});

test("pictures replace the link card, and too large ones are left out", async () => {
  const picture = post({ media: [{ url: "media/a.png", mime: "image/png", alt: "A diagram" }] });
  await (await setup()).run(picture);
  assert.deepEqual(buffer.inputs[0].assets, [{ image: { url: `${ME}media/a.png`, metadata: { altText: "A diagram" } } }]);
  await (await setup({ pictureSize: 8_000_001 })).run(picture);
  assert.deepEqual(buffer.inputs[1].assets, []);
  assert.ok(buffer.inputs[1].metadata.substack.linkAttachment);
});

test("a wrong key or a lost connection to Substack spoils no post", async () => {
  const wrong = await setup({ apiKey: "other" });
  assert.equal((await wrong.run(post()))[0].ok, false);
  assert.equal((await wrong.copy()).failure, undefined);
  const { run } = await setup();
  buffer.channels[1].isDisconnected = true;
  assert.match((await run(post()))[0].message, /reconnect/);
  buffer.channels[1].isDisconnected = false;
  assert.equal((await run(post()))[0].ok, true);
});

test("a limit is waited out, and a refused note is not repeated", async () => {
  const { run } = await setup();
  buffer.refuse = { __typename: "LimitReachedError", message: "limit" };
  assert.equal((await run(post()))[0].final, false);
  buffer.refuse = { __typename: "InvalidInputError", message: "bad" };
  assert.equal((await run(post(), NOW + 60 * MINUTE))[0].final, true);
  buffer.refuse = null;
  assert.deepEqual(await run(post(), NOW + 48 * 60 * MINUTE), []);
});
