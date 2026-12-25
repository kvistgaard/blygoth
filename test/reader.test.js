import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseItem } from "../src/blyg/item.js";
import { parseFeed } from "../src/reader/feed.js";
import { parseXml } from "../src/reader/xml.js";
import { resolve } from "../src/reader/resolve.js";
import { checkAll, follow, subscriptions, unfollow, writeTimeline } from "../src/reader/sync.js";
import { ID, OTHER, fakeWeb, makeItem, publish, tempStore } from "./helpers.js";

const NOW = Date.parse("2026-12-20T00:00:00Z");
const HOUR = 3_600_000;

async function following(items, options) {
  const web = fakeWeb();
  const store = await tempStore();
  publish(web, OTHER, items, options);
  await follow(OTHER, { store, fetchUrl: web, now: NOW });
  const check = (now = NOW) => checkAll({ store, fetchUrl: web, now });
  const state = async () => (await subscriptions(store))[0];
  return { web, store, check, state };
}

test("finds a blyg from its address, its feed, a linking page and the usual folder", async () => {
  const web = fakeWeb();
  publish(web, OTHER, [makeItem(ID.a)]);
  web.pages["https://other.example/about"] = `<link href='/blyg/' rel='me blyg'>`;
  web.pages["https://other.example/plain"] = "<p>nothing</p>";
  for (const address of [OTHER, "https://other.example/blyg", `${OTHER}feed.xml`, "https://other.example/about", "https://other.example/plain"]) {
    web.log.length = 0;
    const found = await resolve(address, web);
    assert.equal(found.type, "blyg", address);
    assert.equal(found.origin, OTHER, address);
    assert.ok(web.log.length <= 6);
  }
});

test("takes identity from where the manifest was fetched, not from what it claims", async () => {
  const web = fakeWeb({
    "https://mirror.example/blyg.json": JSON.stringify({ blyg: "0.4", site: OTHER }),
    "https://old.example/blyg.json": { redirect: "https://mirror.example/blyg.json" },
  });
  assert.equal((await resolve("https://mirror.example/", web)).origin, "https://mirror.example/");
  assert.equal((await resolve("https://old.example/", web)).origin, "https://mirror.example/");
});

test("follows an ordinary feed that a page advertises", async () => {
  const web = fakeWeb({
    "https://plain.example/": `<link rel="alternate" type="application/atom+xml" href="/atom.xml">`,
    "https://plain.example/atom.xml": `<feed xmlns="http://www.w3.org/2005/Atom"><title>Plain</title></feed>`,
  });
  assert.deepEqual(await resolve("https://plain.example/", web),
    { type: "feed", feedUrl: "https://plain.example/atom.xml", title: "Plain" });
  await assert.rejects(resolve("https://nothing.example/", web), /Tried: https:\/\/nothing.example/);
});

test("follows one public list when given its address", async () => {
  const web = fakeWeb();
  publish(web, OTHER, [], { manifest: { hoppers: [{ title: "AI", page: "h/ai/", feed: "h/ai/feed.xml" }] } });
  const found = await resolve(`${OTHER}h/ai`, web);
  assert.equal(found.type, "hopper");
  assert.equal(found.feedUrl, `${OTHER}h/ai/feed.xml`);
});

test("stores every item, including those the feed no longer lists", async () => {
  const { store, check, state } = await following([makeItem(ID.a), makeItem(ID.b), makeItem(ID.c)], { window: 1 });
  const changes = await check();
  assert.deepEqual(changes.map((c) => c.id).sort(), [ID.a, ID.b, ID.c]);
  assert.equal((await store.read(`items/${(await state()).key}/${ID.a}`)).content_md, `Text of ${ID.a}`);
  assert.equal((await writeTimeline({ store })).length, 3);
});

test("asks only for the feed when nothing changed", async () => {
  const { web, check } = await following([makeItem(ID.a)]);
  await check();
  web.log.length = 0;
  assert.deepEqual(await check(NOW + HOUR), []);
  assert.deepEqual(web.log, [`${OTHER}feed.xml`]);
});

test("takes a new version, and marks one with the same words as quiet", async () => {
  const { web, check, state } = await following([makeItem(ID.a)]);
  await check();
  publish(web, OTHER, [makeItem(ID.a, { version: 2 })]);
  await check(NOW + HOUR);
  assert.equal((await state()).items[ID.a].version, 2);
  assert.equal((await state()).items[ID.a].quiet, true);
  publish(web, OTHER, [makeItem(ID.a, { version: 3, content_md: "New words" })]);
  await check(NOW + 2 * HOUR);
  assert.equal((await state()).items[ID.a].quiet, false);
});

test("drops withdrawn text and does not let the old version return", async () => {
  const { web, store, check, state } = await following([makeItem(ID.a)]);
  await check();
  publish(web, OTHER, [makeItem(ID.a, { version: 2, kind: "withdrawn", content_md: "" })]);
  await check(NOW + HOUR);
  const { key } = await state();
  assert.equal(await store.read(`items/${key}/${ID.a}`), null);
  publish(web, OTHER, [makeItem(ID.a)]);
  await check(NOW + 48 * HOUR);
  assert.equal((await state()).items[ID.a].version, 2);
  assert.equal(await store.read(`items/${key}/${ID.a}`), null);
  assert.match((await state()).discrepancies[0].problem, /older version/);
});

test("a failing blyg keeps its stored items and is asked less often", async () => {
  const { web, check, state } = await following([makeItem(ID.a)]);
  await check();
  for (const url of Object.keys(web.pages)) web.pages[url] = { status: 503 };
  await check(NOW + HOUR);
  assert.equal((await state()).failures, 1);
  assert.ok((await state()).items[ID.a]);
  web.log.length = 0;
  await check(NOW + HOUR + 60_000);
  assert.deepEqual(web.log, []);
});

test("an unreadable feed falls back to the index", async () => {
  const { web, check, state } = await following([makeItem(ID.a)]);
  await check();
  publish(web, OTHER, [makeItem(ID.a), makeItem(ID.b)]);
  web.pages[`${OTHER}feed.xml`] = "<rss><broken";
  await check(NOW + HOUR);
  assert.ok((await state()).items[ID.b]);
});

test("one missing item does not hold up the others, and is tried again", async () => {
  const { web, check, state } = await following([makeItem(ID.a), makeItem(ID.b)]);
  const saved = web.pages[`${OTHER}items/${ID.a}.json`];
  delete web.pages[`${OTHER}items/${ID.a}.json`];
  await check();
  assert.ok((await state()).items[ID.b]);
  web.pages[`${OTHER}items/${ID.a}.json`] = saved;
  await check(NOW + HOUR);
  assert.ok((await state()).items[ID.a]);
});

test("refuses an item that claims to belong to another blyg", async () => {
  const { check, state } = await following([makeItem(ID.a, { origin: "https://victim.example/" })]);
  await check();
  assert.deepEqual((await state()).items, {});
});

test("reads a large blyg over several checks", async () => {
  const digits = "0123456789abcdefghjkmnpqrstvwxyz";
  const many = Array.from({ length: 60 }, (_, i) => makeItem(ID.a.slice(0, 24) + digits[i >> 5] + digits[i & 31]));
  const { check, state } = await following(many);
  await check();
  assert.equal(Object.keys((await state()).items).length, 40);
  await check(NOW + HOUR);
  assert.equal(Object.keys((await state()).items).length, 60);
});

test("keeps feed entries, counts an edit as a version, and unfollows cleanly", async () => {
  const feed = (body) => `<rss version="2.0"><channel><title>News</title><item><guid>x1</guid>
    <link>https://news.example/1</link><title>One &amp; two</title><description>${body}</description></item></channel></rss>`;
  const web = fakeWeb({ "https://news.example/rss": feed("first") });
  const store = await tempStore();
  const { key } = await follow("https://news.example/rss", { store, fetchUrl: web, now: NOW });
  await checkAll({ store, fetchUrl: web, now: NOW });
  web.pages["https://news.example/rss"] = feed("second");
  const [change] = await checkAll({ store, fetchUrl: web, now: NOW + HOUR });
  assert.equal(change.version, 2);
  const [entry] = await writeTimeline({ store });
  assert.equal(entry.link, "https://news.example/1");
  await unfollow(key, { store });
  assert.deepEqual(await writeTimeline({ store }), []);
});

test("feeds cannot define entities, and broken ones are refused", () => {
  assert.equal(parseXml(`<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>`), null);
  assert.equal(parseXml("<a><b></a>"), null);
  assert.equal(parseXml("<a>1 &lt; 2<![CDATA[ & 3]]></a>").text, "1 < 2 & 3");
  const atom = parseFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>1</id><link href="/p"/>
    <content type="xhtml"><div>a <b>c</b> d</div></content></entry></feed>`, "https://x.example/");
  assert.equal(atom.entries[0].link, "https://x.example/p");
  assert.equal(atom.entries[0].html, "<div>a <b>c</b> d</div>");
});

// Real output of Blygger Studio, kept beside the specification.
const SAMPLES = process.env.BLYGGER_SPEC && `${process.env.BLYGGER_SPEC}/conformance/schemas/samples`;
test("reads the sample blygs that come with the specification", { skip: !SAMPLES || !existsSync(SAMPLES) }, async () => {
  for (const [folder, origin] of [["studio", "https://studio.example/"], ["fake-remote", "https://source.example/"]]) {
    const store = await tempStore();
    const web = async (url) => {
      const file = `${SAMPLES}/${folder}/${url.slice(origin.length)}`;
      const found = url.startsWith(origin) && existsSync(file) && !url.endsWith("/");
      return { status: found ? 200 : 404, url, headers: {}, text: found ? readFileSync(file, "utf8") : "" };
    };
    await follow(origin, { store, fetchUrl: web });
    await checkAll({ store, fetchUrl: web });
    const [state] = await subscriptions(store);
    const index = JSON.parse(readFileSync(`${SAMPLES}/${folder}/items/index.json`, "utf8")).items;
    assert.equal(Object.keys(state.items).length, index.length, folder);
    assert.deepEqual(state.discrepancies, [], folder);
    assert.equal(state.problem, null, folder);
    for (const { id } of index) assert.ok(parseItem(readFileSync(`${SAMPLES}/${folder}/items/${id}.json`, "utf8")).item);
  }
});
