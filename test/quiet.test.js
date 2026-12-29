import assert from "node:assert/strict";
import { test } from "node:test";
import { checkMentions } from "../src/mentions/check.js";
import { describeOwnBlyg } from "../src/mentions/verify.js";
import { DIRECTORY } from "../src/mentions/watch.js";
import { quietly } from "../src/quiet.js";
import { checkAll, follow, subscriptions } from "../src/reader/sync.js";
import { ID, ME, OTHER, fakeWeb, makeItem, publish, tempStore } from "./helpers.js";

const HOUR = 3_600_000;
const NOON = Date.parse("2026-12-20T12:00:00Z");
const LISTED = "https://listed.example/";
const idOf = (n) => ID.a.slice(0, -2) + String(n).padStart(2, "0");
const own = describeOwnBlyg(ME, [makeItem(ID.a, { origin: ME })]);

/** A followed blyg and a listed one, checked at any hour. `run` says which files changed. */
async function setUp() {
  const web = fakeWeb({ [DIRECTORY]: JSON.stringify({ blygs: [{ origin: LISTED }] }) });
  const store = await tempStore();
  publish(web, OTHER, [makeItem(ID.b)]);
  publish(web, LISTED, [makeItem(ID.c, { origin: LISTED })]);
  const { key } = await follow(OTHER, { store, fetchUrl: web, now: NOON });
  const files = { following: `following/${key}`, mentions: "mentions" };
  const run = async (now, timezone) => {
    const before = {};
    for (const [name, file] of Object.entries(files)) before[name] = JSON.stringify(await store.read(file));
    await quietly(store, async () => {
      const changes = await checkAll({ store, fetchUrl: web, now });
      await checkMentions({ store, own, fetchUrl: web, changes, followed: await subscriptions(store), now });
    }, { now, timezone });
    const changed = [];
    for (const [name, file] of Object.entries(files)) if (JSON.stringify(await store.read(file)) !== before[name]) changed.push(name);
    return changed;
  };
  return { web, store, run };
}

test("a check that finds nothing new changes no file, but for once a night", async () => {
  const { web, run } = await setUp();
  assert.deepEqual(await run(NOON), ["following", "mentions"], "the first check");
  publish(web, OTHER, [makeItem(ID.b)]); // the same post with a new etag
  publish(web, LISTED, [makeItem(ID.c, { origin: LISTED }), makeItem(ID.d, { origin: LISTED })]); // news, but not about us
  assert.deepEqual(await run(NOON + 3 * HOUR), []);
  assert.deepEqual(await run(NOON + 13 * HOUR), [], "01:00 is too early");
  assert.deepEqual(await run(NOON + 13 * HOUR, "Europe/Paris"), ["following", "mentions"], "02:00 in Paris");
  assert.deepEqual(await run(NOON + 15 * HOUR, "Europe/Paris"), [], "once is enough");
});

test("the notes are stored by day when no check ran at night", async () => {
  const { run } = await setUp();
  await run(NOON);
  assert.deepEqual(await run(NOON + 47 * HOUR), []);
  assert.ok((await run(NOON + 48 * HOUR)).includes("mentions"));
});

test("news is stored at once", async () => {
  const { web, store, run } = await setUp();
  await run(NOON);
  publish(web, OTHER, [makeItem(ID.b), makeItem(ID.d)]);
  assert.deepEqual(await run(NOON + HOUR), ["following"]);
  publish(web, LISTED, [makeItem(ID.d, { origin: LISTED, stub_of: { origin: ME, id: ID.a, version: 1 } })]);
  assert.deepEqual(await run(NOON + 2 * HOUR), ["mentions"]);
  assert.equal(Object.keys((await store.read("mentions")).mentions).length, 1);
});

test("a blyg that was just listed is watched from then on", async () => {
  const { web, run } = await setUp();
  await run(NOON);
  const later = "https://later.example/";
  web.pages[DIRECTORY] = JSON.stringify({ blygs: [{ origin: LISTED }, { origin: later }] });
  publish(web, later, [makeItem(ID.d, { origin: later })]);
  assert.deepEqual(await run(NOON + HOUR), ["mentions"]);
  assert.deepEqual(await run(NOON + 2 * HOUR), []);
});

test("more news than one check reads is not read from the start each time", async () => {
  const { web, store, run } = await setUp();
  await run(NOON);
  const many = Array.from({ length: 12 }, (_, n) => makeItem(idOf(n + 10), { origin: LISTED }));
  publish(web, LISTED, many);
  assert.deepEqual(await run(NOON + HOUR), ["mentions"]);
  assert.equal(Object.keys((await store.read("mentions")).watched[LISTED].seen).length, 10);
});
