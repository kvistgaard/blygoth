import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { checkMentions } from "../src/mentions/check.js";
import { webmentionIo } from "../src/mentions/inbox.js";
import { describeOwnBlyg, mentionsIn, verifyMention } from "../src/mentions/verify.js";
import { DIRECTORY } from "../src/mentions/watch.js";
import { checkAll, follow, subscriptions } from "../src/reader/sync.js";
import { ownWords } from "../src/blyg/item.js";
import { ID, ME, OTHER, fakeWeb, makeItem, publish, tempStore } from "./helpers.js";

const NOW = Date.parse("2026-12-20T00:00:00Z");
const HOUR = 3_600_000;
const mine = makeItem(ID.a, { origin: ME, changelog: [{ version: 1, pinned: true }] });
const own = describeOwnBlyg(ME, [mine]);
const target = `${ME}f/${ID.a}/`;
const ref = (extra = {}) => ({ origin: ME, id: ID.a, version: 1, ...extra });
const sourceOf = (item) => `${OTHER}${item.page}`;

async function verify(item, { claim = {}, change = () => {} } = {}) {
  const web = fakeWeb();
  publish(web, OTHER, [item]);
  change(web);
  return { web, result: await verifyMention({ source: sourceOf(item), target, ...claim }, own, web) };
}

test("recognises every way one post can name another", async () => {
  const words = "Some thoughts of my own";
  const cases = [
    [{ stub_of: ref() }, "stub", "response"],
    [{ transclusions: [ref()] }, "transclusion", "response"],
    [{ forked_from: ref() }, "fork", "response"],
    [{ generated: [{ sources: [ref()] }] }, "source", "response"],
    [{ links: [ref()] }, "link", "notice"],
    [{ transclusions: [ref()], content_md: `![[${ID.a}]]\n> quoted words\nlazy` }, "transclusion", "notice"],
  ];
  for (const [fields, relation, kind] of cases) {
    const { result, web } = await verify(makeItem(ID.b, { content_md: words, ...fields }));
    assert.equal(result.status, "verified");
    assert.equal(result.relation, relation);
    assert.equal(result.class, kind, relation);
    assert.ok(web.log.length <= 2);
  }
});

test("does not believe claims the sender's document does not support", async () => {
  const reasons = [
    await verify(makeItem(ID.b)),
    await verify(makeItem(ID.b, { stub_of: { origin: "https://me.example/", id: ID.a, version: 1 } })),
    await verify(makeItem(ID.b, { forked_from: ref({ version: 7 }) })),
    await verify(makeItem(ID.b, { stub_of: ref() }), { claim: { target: `${ME}f/unknown/` } }),
    await verify(makeItem(ID.b, { stub_of: ref(), origin: "https://famous.example/" })),
    await verify(makeItem(ID.b, { stub_of: ref() }), {
      change: (web) => { web.pages[`${OTHER}f/${ID.b}/`] = `<a href="${target}">just a link</a>`; },
    }),
  ];
  for (const { result } of reasons) assert.equal(result.status, "failed", result.reason);
});

test("a frozen version cannot stand in for the live post", async () => {
  const item = makeItem(ID.b, { stub_of: ref() });
  const { result } = await verify(item, {
    claim: { source: `${OTHER}items/${ID.b}/v1.json` },
    change: (web) => { web.pages[`${OTHER}items/${ID.b}/v1.json`] = JSON.stringify(item); },
  });
  assert.equal(result.status, "failed");
});

test("accepts a blyg whose manifest keeps its items elsewhere", async () => {
  const item = makeItem(ID.b, { stub_of: ref() });
  const { result, web } = await verify(item, {
    claim: { source: "https://other.example/api/items?id=" + ID.b },
    change: (w) => {
      w.pages["https://other.example/api/items?id=" + ID.b] = JSON.stringify(item);
      w.pages[`${OTHER}blyg.json`] = JSON.stringify({ blyg: "0.4", item: "https://other.example/api/items?id={id}" });
    },
  });
  assert.equal(result.status, "verified");
  assert.ok(web.log.length <= 3);
});

test("tells a withdrawn sender from one that is only unreachable", async () => {
  assert.equal((await verify(makeItem(ID.b, { kind: "withdrawn", content_md: "" }))).result.status, "gone");
  const down = await verify(makeItem(ID.b), { change: (web) => { web.pages[`${OTHER}f/${ID.b}/`] = { status: 502 }; } });
  assert.equal(down.result.status, "unreachable");
});

test("the author's own words are what remains without the quotes", () => {
  const quote = `![[${ID.a}]]`;
  assert.equal(ownWords(`${quote}\n> chosen words\nlazy line\n\n${quote}`), "");
  assert.equal(ownWords(`${quote}\n\n> a quotation of my own`), "> a quotation of my own");
  assert.equal(ownWords(`Before\n${quote}\nAfter`), "Before\nAfter");
  assert.equal(ownWords("```\n" + quote + "\n```"), "```\n" + quote + "\n```");
});

function inboxWith(...claims) {
  return webmentionIo({
    token: "secret", domain: "me.example",
    fetchUrl: async (address, { headers }) => {
      const url = new URL(address);
      assert.equal(headers.authorization, "Bearer secret");
      assert.ok(!address.includes("secret"));
      const after = Number(url.searchParams.get("since_id"));
      const children = claims.map((c, i) => ({ "wm-id": i + 1, "wm-source": c.source, "wm-target": c.target }))
        .filter((c) => c["wm-id"] > after);
      return { status: 200, text: JSON.stringify({ children }) };
    },
  });
}

test("alerts once for a mention, whichever way it is found", async () => {
  const web = fakeWeb();
  const store = await tempStore();
  const reply = makeItem(ID.b, { stub_of: ref(), content_md: "I disagree" });
  publish(web, OTHER, [reply]);
  await follow(OTHER, { store, fetchUrl: web, now: NOW });
  const run = async (now, inbox) => {
    const changes = await checkAll({ store, fetchUrl: web, now });
    return checkMentions({ store, own, fetchUrl: web, inbox, changes, followed: await subscriptions(store), directory: false, now });
  };
  const inbox = inboxWith({ source: sourceOf(reply), target });
  const first = await run(NOW, inbox);
  assert.equal(first.length, 1);
  assert.equal(first[0].foundBy, "followed");
  assert.deepEqual(await run(NOW + HOUR, inbox), []);

  publish(web, OTHER, [makeItem(ID.b, { version: 2, kind: "withdrawn", content_md: "" })]);
  assert.deepEqual(await run(NOW + 2 * HOUR, inbox), []);
  assert.equal(Object.values((await store.read("mentions")).mentions)[0].status, "gone");
});

test("asks an unreachable sender again later, and gives up in the end", async () => {
  const web = fakeWeb();
  const store = await tempStore();
  const reply = makeItem(ID.b, { stub_of: ref() });
  publish(web, OTHER, [reply]);
  const page = web.pages[sourceOf(reply)];
  web.pages[sourceOf(reply)] = { status: 503 };
  const run = (now) => checkMentions({ store, own, fetchUrl: web, inbox: inboxWith({ source: sourceOf(reply), target }), directory: false, now });
  assert.deepEqual(await run(NOW), []);
  assert.equal((await store.read("mentions")).waiting.length, 1);
  web.pages[sourceOf(reply)] = page;
  assert.deepEqual(await run(NOW + 60_000), []);
  assert.equal((await run(NOW + HOUR)).length, 1);

  web.pages[sourceOf(reply)] = { status: 503 };
  const other = await tempStore();
  for (let hour = 0; hour < 60; hour++) {
    await checkMentions({ store: other, own, fetchUrl: web, inbox: inboxWith({ source: sourceOf(reply), target }), directory: false, now: NOW + hour * HOUR });
  }
  assert.deepEqual((await other.read("mentions")).waiting, []);
});

test("finds responses in listed blygs from the moment it starts watching", async () => {
  const web = fakeWeb({ [DIRECTORY]: JSON.stringify({ blygs: [{ origin: OTHER }, { origin: ME }, { origin: "nonsense" }] }) });
  const store = await tempStore();
  const old = makeItem(ID.b, { stub_of: ref() });
  publish(web, OTHER, [old]);
  const run = (now) => checkMentions({ store, own, fetchUrl: web, now });
  assert.deepEqual(await run(NOW), []);
  publish(web, OTHER, [old, makeItem(ID.c, { transclusions: [ref()] })]);
  assert.deepEqual(await run(NOW + 60_000), [], "listed blygs are asked once an hour");
  const [found] = await run(NOW + HOUR);
  assert.equal(found.source.id, ID.c);
  assert.equal(found.foundBy, "directory");
});

test("an inbox that is down does not stop the other routes", async () => {
  const store = await tempStore();
  const inbox = { claimsAfter: async () => { throw new Error("The mention inbox answered 500"); } };
  assert.deepEqual(await checkMentions({ store, own, fetchUrl: fakeWeb(), inbox, directory: false, now: NOW }), []);
  assert.match((await store.read("mentions")).problems.inbox, /500/);
});

const SAMPLES = process.env.BLYGGER_SPEC && `${process.env.BLYGGER_SPEC}/conformance/schemas/samples/studio/items`;
test("finds the references in Blygger Studio's own output", { skip: !SAMPLES || !existsSync(SAMPLES) }, () => {
  const items = readdirSync(SAMPLES).filter((f) => f.endsWith(".json") && f !== "index.json")
    .map((f) => JSON.parse(readFileSync(`${SAMPLES}/${f}`, "utf8")));
  const targets = new Set(items.flatMap((i) => [i.stub_of, i.forked_from, ...(i.transclusions ?? []), ...(i.links ?? [])])
    .filter((r) => r?.origin === "https://source.example/").map((r) => r.id));
  const remote = describeOwnBlyg("https://source.example/", [...targets].map((id) =>
    ({ id, origin: "https://source.example/", changelog: [{ version: 1, pinned: true }, { version: 2, pinned: true }] })));
  const relations = items.flatMap((item) => mentionsIn(item, remote)).map((m) => m.relation);
  assert.ok(relations.length > 0, "the samples quote the remote blyg");
  assert.ok(relations.includes("transclusion") || relations.includes("stub"), relations.join());
});

test("an answer that also quotes the post is known to quote it", () => {
  const own = describeOwnBlyg(ME, [makeItem(ID.a, { origin: ME })]);
  const answer = { stub_of: { origin: ME, id: ID.a, version: 1 } };
  const found = (more) => mentionsIn(makeItem(ID.c, { ...answer, ...more }), own).map(({ relation, quotes, targetVersion }) => [relation, quotes, targetVersion]);
  assert.deepEqual(found({ transclusions: [{ origin: ME, id: ID.a, version: 2 }] }), [["stub", true, 2]]);
  assert.deepEqual(found({ transclusions: [{ origin: OTHER, id: ID.a, version: 1 }] }), [["stub", false, 1]]);
});

test("a mention may name a pinned version, by its document or its page", () => {
  const own = describeOwnBlyg(ME, [makeItem(ID.a, { origin: ME, version: 2, changelog: [{ version: 1, pinned: true }, { version: 2 }] })]);
  assert.equal(own.itemAt(`${ME}items/${ID.a}/v1.json`), ID.a);
  assert.equal(own.itemAt(`${ME}f/${ID.a}/v1/`), ID.a);
  assert.equal(own.itemAt(`${ME}items/${ID.a}/v2.json`), null);
  assert.equal(own.itemAt(`${ME}f/${ID.a}/v2/`), null);
});
