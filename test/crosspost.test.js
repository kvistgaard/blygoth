import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { bluesky, composeForBluesky, newKey } from "../src/crosspost/bluesky.js";
import { asCopy, chainOf, crosspost, syndicationOf } from "../src/crosspost/engine.js";
import { composeForMastodon, mastodon } from "../src/crosspost/mastodon.js";
import { graphemes, paragraphsOf, split, wordsFor } from "../src/crosspost/text.js";
import { ID, ME, makeItem, tempStore } from "./helpers.js";

const NOW = Date.now();
const HOUR = 3_600_000;
const post = (overrides) => makeItem(ID.a, { origin: ME, ...overrides });
const page = `${ME}f/${ID.a}/`;
const spoken = (item) => wordsFor(item).runs.map((run) => run.text).join("");

test("turns Markdown into the text a reader would see", () => {
  const cases = {
    "Some **bold** and *soft* `a_b` words": "Some bold and soft a_b words",
    "# Title\n\nBody\nwrapped": "Title\n\nBody wrapped",
    "- one\n- two\n\n1. first": "• one\n• two\n\n1. first",
    "snake_case_name and 2 * 3 * 4": "snake_case_name and 2 * 3 * 4",
    "\\*not soft\\*": "*not soft*",
    "Look ![a cat](cat.png) here": "Look  here",
    [`See [[${ID.b} | that note]] now`]: "See that note now",
    [`Mine\n![[${ID.b}]]\n> quoted\nlazy\n\nAlso mine`]: "Mine\n\nAlso mine",
    "```\n*code*\n```": "*code*",
    "Mine\n\n> Some *quoted*\n> words\n\nMore": "Mine\n\n“Some quoted words”\n\nMore",
    "Mine\n> quoted\nlazy\n# Title": "Mine\n\n“quoted lazy”\n\nTitle",
    "> One.\n>\n> Two.\n> — Somebody, *A book*": "“One.\n\n“Two.”\n— Somebody, A book",
    "> One.\n> - Somebody": "“One.”\n- Somebody",
    "> – Hello\n> – Hi": "“– Hello – Hi”",
    "> Two things:\n> - one\n> - two": "“Two things:\n• one\n• two”",
    '> "Has marks"\n> — Me': '"Has marks"\n— Me',
    "> „One.\n>\n> „Two.“": "„One.\n\n„Two.“",
    '> "One" and "two"': '“"One" and "two"”',
    "> Outer\n>\n> > inner": "“Outer\n\n“‘inner’”",
    "> ![a cat](cat.png)": "",
  };
  for (const [markdown, expected] of Object.entries(cases)) assert.equal(spoken(post({ content_md: markdown })), expected);
});

test("Bluesky links point at the right bytes, whatever the script", () => {
  const { text, facets } = composeForBluesky(post({ content_md: "Здравей 👩‍👩‍👧 [свят](https://a.example/x) край" }), page, { withImages: false });
  const bytes = Buffer.from(text);
  assert.equal(facets.length, 1);
  assert.equal(bytes.subarray(facets[0].index.byteStart, facets[0].index.byteEnd).toString(), "свят");
  assert.equal(facets[0].features[0].uri, "https://a.example/x");
});

test("long texts are cut to each network's limit", () => {
  const long = post({ content_md: "👩‍👩‍👧 дума ".repeat(400) });
  for (const withImages of [false, true]) {
    const { text } = composeForBluesky(long, page, { withImages });
    assert.ok(graphemes(text).length <= 300);
    assert.ok(Buffer.byteLength(text) <= 3000);
    assert.ok(text.includes("…"));
  }
  const status = composeForMastodon(long, page, { characters: 1337, perUrl: 23, images: 4 });
  assert.ok(graphemes(status.replace(page, "x".repeat(23))).length <= 1337);
  assert.ok(status.endsWith(page));
});

test("a thread is announced by its opening, without its title", () => {
  const thread = post({ kind: "thread", content_md: "# On autonomy\n\nThe opening.\n\nThe rest." });
  assert.deepEqual(composeForBluesky(thread, page, { withImages: false }), { text: "The opening.", title: "The opening.", hasCard: true });
  assert.equal(composeForMastodon(thread, page), `The opening.\n\n${page}`);
});

test("a quote that is cut still ends with its mark", () => {
  const long = "word ".repeat(100).trim();
  const { text, title } = composeForBluesky(post({ content_md: `> ${long}` }), page, { withImages: false });
  assert.match(text, /^“word .*word…”$/);
  assert.ok(graphemes(text).length <= 300);
  assert.match(title, /^“word .*word…”$/);
  assert.match(composeForMastodon(post({ content_md: `> See [this ${long}](https://a.example/)\n\nEnd` }), page, { characters: 100, perUrl: 23 }), /^“See this word .*word…”\n\nhttps/);
  assert.match(composeForMastodon(post({ content_md: `> "${long}"` }), page, { characters: 100, perUrl: 23 }), /^"word .*word…\n\nhttps/, "marks of the author's own are left alone");
  const opening = post({ kind: "thread", content_md: "# Title\n\n> One.\n>\n> Two." });
  assert.equal(composeForMastodon(opening, page), `“One.”\n\n${page}`);
});

test("record keys are valid, increasing and unique", () => {
  const keys = Array.from({ length: 200 }, () => newKey(NOW));
  assert.deepEqual([...keys].sort(), keys);
  assert.equal(new Set(keys).size, 200);
  for (const key of keys) assert.match(key, /^[234567abcdefghij][234567a-z]{12}$/);
});

// A stand-in for both networks, strict about what the real ones are strict about.
const network = { records: new Map(), statuses: new Map(), keys: new Map(), log: [], fail: null, blobs: 0, nextId: 1 };
let server;
let base;

before(async () => {
  server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const url = new URL(request.url, base);
    const name = `${request.method} ${url.pathname}`;
    network.log.push(name);
    const answer = (status, data) => {
      // "lost" acts on the request but breaks the connection before answering.
      if (network.fail?.when === name && network.fail.how === "lost") { network.fail = null; return response.destroy(); }
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(data));
    };
    if (network.fail?.when === name && typeof network.fail.how === "number") {
      const status = network.fail.how;
      if (!network.fail.always) network.fail = null;
      return answer(status, { error: "no" });
    }
    const json = request.headers["content-type"] === "application/json" ? JSON.parse(raw) : null;
    if (url.pathname.startsWith("/xrpc/")) return bskyAnswer(url, json, raw, request, answer);
    return mastodonAnswer(url, json, request, answer);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => Object.assign(network, { records: new Map(), statuses: new Map(), keys: new Map(), log: [], fail: null, blobs: 0, nextId: 1 }));

function bskyAnswer(url, json, raw, request, answer) {
  const method = url.pathname.slice("/xrpc/".length);
  if (method === "com.atproto.server.createSession") {
    return json.password === "app-pass" ? answer(200, { did: "did:plc:me", accessJwt: "jwt" }) : answer(401, { error: "AuthenticationRequired" });
  }
  if (request.headers.authorization !== "Bearer jwt") return answer(401, { error: "AuthMissing" });
  if (method === "com.atproto.repo.uploadBlob") {
    network.blobs += 1;
    return answer(200, { blob: { $type: "blob", size: raw.length, mimeType: request.headers["content-type"], ref: { $link: "x" } } });
  }
  if (method === "com.atproto.repo.getRecord") {
    const found = network.records.get(url.searchParams.get("rkey"));
    return found ? answer(200, { uri: `at://did:plc:me/app.bsky.feed.post/${url.searchParams.get("rkey")}`, cid: "c", value: found }) : answer(400, { error: "RecordNotFound", message: "Could not locate record" });
  }
  if (method === "com.atproto.repo.deleteRecord") { network.records.delete(json.rkey); return answer(200, {}); }
  assert.equal(method, "com.atproto.repo.createRecord");
  if (network.records.has(json.rkey)) return answer(400, { error: "InvalidRequest", message: "exists" });
  network.records.set(json.rkey, json.record);
  return answer(200, { uri: `at://did:plc:me/app.bsky.feed.post/${json.rkey}`, cid: "c" });
}

function mastodonAnswer(url, json, request, answer) {
  const show = (id) => {
    const status = network.statuses.get(id);
    return {
      id, url: `https://social.example/@me/${id}`, created_at: status.at, in_reply_to_id: status.in_reply_to_id ?? null,
      content: `<a href="${/https?:\S+$/.exec(status.status)?.[0]}">x</a>`,
    };
  };
  if (url.pathname === "/api/v2/instance") {
    return answer(200, { configuration: { statuses: { max_characters: 1337, characters_reserved_per_url: 23, max_media_attachments: 4 } } });
  }
  if (request.headers.authorization !== "Bearer token") return answer(401, { error: "The access token is invalid" });
  if (url.pathname === "/api/v2/media") { network.blobs += 1; return answer(202, { id: `m${network.blobs}` }); }
  if (url.pathname.startsWith("/api/v1/media/")) return answer(200, {});
  if (url.pathname === "/api/v1/accounts/verify_credentials") return answer(200, { id: "7" });
  if (url.pathname === "/api/v1/accounts/7/statuses") return answer(200, [...network.statuses.keys()].map(show));
  const id = url.pathname.split("/")[4];
  if (request.method === "POST") {
    const key = request.headers["idempotency-key"];
    if (!network.keys.has(key)) {
      const next = String(network.nextId++);
      network.keys.set(key, next);
      network.statuses.set(next, { ...json, at: new Date().toISOString() });
    }
    return answer(200, show(network.keys.get(key)));
  }
  if (!network.statuses.has(id)) return answer(404, { error: "Record not found" });
  if (request.method === "PUT") { Object.assign(network.statuses.get(id), json); return answer(200, show(id)); }
  if (url.pathname.endsWith("/source")) return answer(200, { id, text: network.statuses.get(id).status });
  if (request.method === "GET") return answer(200, show(id));
  network.statuses.delete(id);
  return answer(200, {});
}

async function setup(options = {}) {
  const store = await tempStore();
  const clients = () => [
    bluesky({ handle: "me.example", appPassword: options.password ?? "app-pass", service: base }),
    mastodon({ server: base, token: "token", wait: async () => {} }),
  ];
  const run = (item, { now = NOW, networks = ["bluesky", "mastodon"], live = true } = {}) => crosspost({
    posts: [{ item, networks }], clients: clients(), store, now, isLive: async () => live,
    fetchUrl: async () => ({ status: 200, body: Buffer.alloc(options.pictureSize ?? 10) }),
  });
  return { store, run, copies: async () => (await store.read("copies", {}))[ID.a] };
}

test("posts once to each chosen network and records where", async () => {
  const { run, copies } = await setup();
  assert.deepEqual((await run(post())).map((r) => [r.network, r.ok]), [["bluesky", true], ["mastodon", true]]);
  assert.deepEqual(await run(post()), []);
  assert.equal(network.records.size, 1);
  assert.equal(network.statuses.size, 1);
  const [record] = network.records.values();
  assert.equal(record.embed.external.uri, page);
  const entries = syndicationOf(post(), await copies());
  assert.equal(entries.length, 2);
  assert.deepEqual(Object.keys(entries[0]), ["url", "version"]);
  assert.match(entries[0].url, /^https:\/\/bsky\.app\/profile\/did:plc:me\/post\//);
});

test("posts nothing that was not chosen or is not public yet", async () => {
  const { run } = await setup();
  assert.deepEqual(await run(post(), { networks: [] }), []);
  assert.deepEqual(await run(post(), { live: false }), []);
  assert.deepEqual(network.log, []);
});

test("a new version edits Mastodon and leaves Bluesky as it is", async () => {
  const { run, copies } = await setup();
  await run(post());
  const next = post({ version: 2, content_md: "Second thoughts" });
  assert.deepEqual((await run(next)).map((r) => [r.network, r.action]), [["mastodon", "edit"]]);
  assert.match(network.statuses.get("1").status, /^Second thoughts/);
  assert.equal(network.statuses.size, 1);
  assert.equal((await copies()).bluesky.version, 1);
});

test("withdrawing removes both copies, and they do not come back", async () => {
  const { run, copies } = await setup();
  await run(post());
  const gone = post({ version: 2, kind: "withdrawn", content_md: "" });
  await run(gone);
  assert.equal(network.records.size + network.statuses.size, 0);
  assert.equal(syndicationOf(post(), await copies()), null);
  assert.deepEqual(await run(gone), []);
  assert.deepEqual(await run(post({ version: 3 })), []);
});

const LOST = [
  ["bluesky", "POST /xrpc/com.atproto.repo.createRecord", () => network.records],
  ["mastodon", "POST /api/v1/statuses", () => network.statuses],
];
for (const [name, when, copiesOn] of LOST) {
  test(`${name}: an answer lost on the way does not lead to a second copy`, async () => {
    for (const later of [HOUR / 2, 5 * HOUR]) {
      Object.assign(network, { records: new Map(), statuses: new Map(), keys: new Map() });
      const { run, copies } = await setup();
      network.fail = { when, how: "lost" };
      const [first] = await run(post(), { networks: [name] });
      assert.equal(first.ok, false);
      if (later > HOUR) network.keys.clear(); // Mastodon forgets keys after an hour
      const [second] = await run(post(), { networks: [name], now: NOW + later });
      assert.equal(second.ok, true);
      assert.equal(copiesOn().size, 1);
      assert.equal((await copies())[name].status, "posted");
    }
  });

  test(`${name}: nor does publishing a new version before the retry, or withdrawing`, async () => {
    for (const next of [post({ version: 2 }), post({ version: 2, kind: "withdrawn", content_md: "" })]) {
      Object.assign(network, { records: new Map(), statuses: new Map(), keys: new Map() });
      const { run } = await setup();
      network.fail = { when, how: "lost" };
      await run(post(), { networks: [name] });
      await run(next, { networks: [name], now: NOW + HOUR / 2 });
      assert.equal(copiesOn().size, next.kind === "withdrawn" ? 0 : 1);
    }
  });
}

test("one network being down does not hold up the other, and it is tried again", async () => {
  const { run } = await setup();
  network.fail = { when: "POST /xrpc/com.atproto.server.createSession", how: 503, always: true };
  assert.deepEqual((await run(post())).map((r) => r.ok), [false, true]);
  assert.deepEqual(await run(post(), { now: NOW + 1000 }), [], "waits before trying again");
  network.fail = null;
  assert.deepEqual((await run(post(), { now: NOW + HOUR })).map((r) => [r.network, r.ok]), [["bluesky", true]]);
});

test("a refused post is not repeated, but its next version is tried", async () => {
  const { run } = await setup();
  network.fail = { when: "POST /api/v1/statuses", how: 422 };
  const [result] = await run(post(), { networks: ["mastodon"] });
  assert.equal(result.final, true);
  assert.deepEqual(await run(post(), { networks: ["mastodon"], now: NOW + 24 * HOUR }), []);
  assert.equal((await run(post({ version: 2 }), { networks: ["mastodon"], now: NOW + 24 * HOUR }))[0].ok, true);
});

test("a wrong password is reported and spoils no post", async () => {
  const { run, copies } = await setup({ password: "wrong" });
  const [result] = await run(post(), { networks: ["bluesky"] });
  assert.match(result.message, /401/);
  assert.equal((await copies()).bluesky.failure, undefined);
  assert.equal((await run(post(), { networks: ["bluesky"] })).length, 1);
});

test("pictures travel with their descriptions, and too large ones fall back to the link", async () => {
  const picture = post({ media: [{ url: "media/a.png", mime: "image/png", alt: "A diagram" }] });
  const small = await setup();
  await small.run(picture);
  const [record] = network.records.values();
  assert.equal(record.embed.images[0].alt, "A diagram");
  assert.equal(record.facets.at(-1).features[0].uri, page);
  assert.deepEqual(network.statuses.get("1").media_ids, ["m2"]);

  network.records.clear();
  const large = await setup({ pictureSize: 1_000_001 });
  await large.run(picture, { networks: ["bluesky"] });
  assert.equal([...network.records.values()][0].embed.external.uri, page);
  assert.match((await large.copies()).bluesky.note, /too large/);
});

const thread = (ids, more) => makeItem(ID.a, {
  origin: ME, kind: "thread", page: `t/${ID.a}/`, version: ids.length + 1,
  content_md: ["# Building it", "Notes as I go.", ...ids.map((id) => `![[${id}]]`)].join("\n\n"),
  transclusions: ids.map((id) => ({ id, version: 1 })), ...more,
});
const note = (id, more) => makeItem(id, { origin: ME, ...more });
const recordOf = (text) => [...network.records].find(([, record]) => record.text.includes(text));
const uri = (text) => `at://did:plc:me/app.bsky.feed.post/${recordOf(text)[0]}`;

/** Publishes the thread as it stands and all its notes, as a run of the publisher would. */
async function series(options) {
  const { store } = await setup(options);
  return {
    store,
    run: (ids, { now = NOW, networks = () => ["bluesky", "mastodon"], change = () => ({}) } = {}) => {
      const start = thread(ids);
      return crosspost({
        posts: [{ item: start, networks: networks(ID.a) },
          ...ids.map((id) => ({ item: note(id, change(id)), networks: networks(id), follows: chainOf(start, id) }))],
        store, now, isLive: async () => true,
        clients: [bluesky({ handle: "me.example", appPassword: "app-pass", service: base }), mastodon({ server: base, token: "token", wait: async () => {} })],
      });
    },
  };
}

test("a thread that grows also grows on Bluesky and Mastodon", async () => {
  const { run } = await series();
  await run([]);
  await run([ID.b]);
  const third = await run([ID.b, ID.c]);
  assert.deepEqual(third.map((r) => [r.id, r.network]), [[ID.c, "bluesky"], [ID.c, "mastodon"]], "the opening is left alone");
  const opening = { uri: uri("Notes as I go."), cid: "c" };
  assert.equal(recordOf("Notes as I go.")[1].reply, undefined);
  assert.deepEqual(recordOf(ID.b)[1].reply, { root: opening, parent: opening });
  assert.deepEqual(recordOf(ID.c)[1].reply, { root: opening, parent: { uri: uri(ID.b), cid: "c" } });
  assert.deepEqual([...network.statuses.values()].map((s) => s.in_reply_to_id), [undefined, "1", "2"]);
  assert.deepEqual(await run([ID.b, ID.c]), []);
});

test("a thread with only a title starts on the networks with its first note", async () => {
  const { store } = await series();
  const start = thread([ID.b, ID.c], { content_md: `# Building it\n\n![[${ID.b}]]\n\n![[${ID.c}]]` });
  await crosspost({
    posts: [{ item: start, networks: ["bluesky"] }, ...[ID.b, ID.c].map((id) => ({ item: note(id), networks: ["bluesky"], follows: chainOf(start, id) }))],
    store, now: NOW, isLive: async () => true, clients: [bluesky({ handle: "me.example", appPassword: "app-pass", service: base })],
  });
  assert.equal(network.records.size, 2);
  const first = { uri: uri(ID.b), cid: "c" };
  assert.equal(recordOf(ID.b)[1].reply, undefined);
  assert.deepEqual(recordOf(ID.c)[1].reply, { root: first, parent: first });
});

test("a text is split between paragraphs, sentences or words, and nothing of it is lost", () => {
  const texts = (runs, limit) => split(runs, () => limit).map((part) => part.map((run) => run.text).join(""));
  assert.deepEqual(texts([{ text: "One two. Three four.\n\nFive six." }], 25), ["One two. Three four.", "Five six."]);
  assert.deepEqual(texts([{ text: "One two. Three four five" }], 14), ["One two.", "Three four", "five"]);
  assert.deepEqual(texts([{ text: "abcdefghij" }], 4), ["abcd", "efgh", "ij"]);
  assert.deepEqual(texts([], 4), [""]);
  assert.deepEqual(texts([{ text: "See https", href: undefined }, { text: " " }, { text: "https://a.example/long", href: "https://a.example/long" }, { text: " now" }], 10), ["See https", "https://a…", "now"]);
  const linked = split([{ text: "Read " }, { text: "a long label here", href: "https://a.example/" }], () => 12);
  assert.deepEqual(linked, [[{ text: "Read " }, { text: "a long", href: "https://a.example/" }], [{ text: "label here", href: "https://a.example/" }]]);
});

const essay = (sentences) => Array.from({ length: sentences }, (_, i) => `Sentence ${i} has a [link](https://a.example/${i}) and some words after it.${i % 6 === 5 ? "\n\n" : ""}`).join(" ");
const long = (sentences, more) => post({ content_md: essay(sentences), asThread: true, ...more });
const said = (item) => spoken(item).replace(/\s+/g, "");
/** The posts of a thread in order, following the answers. */
function chain(posts, parentOf) {
  const list = [...posts].map(([id, value]) => ({ id, value, parent: parentOf(value) }));
  const ordered = [];
  for (let next = list.find(({ parent }) => !parent); next; next = list.find(({ parent }) => parent === next.id)) ordered.push(next);
  assert.equal(ordered.length, list.length);
  return ordered;
}
const onBluesky = () => chain(network.records, (record) => record.reply?.parent.uri.split("/").at(-1));
const onMastodon = () => chain(network.statuses, (status) => status.in_reply_to_id);

test("a long note sent as a thread is there in full, with the link in the first part", async () => {
  const { run, copies } = await setup();
  const item = long(40);
  assert.deepEqual((await run(item)).map((r) => [r.network, r.action, r.ok]), [["bluesky", "create", true], ["mastodon", "create", true]]);
  const parts = onBluesky().map(({ value }) => value);
  assert.ok(parts.length > 5 && parts.every(({ text }) => graphemes(text).length <= 300 && !/^\s|\s$|…/.test(text)));
  assert.equal(parts.map(({ text }) => text).join("").replace(/\s+/g, ""), said(item));
  assert.deepEqual(parts.map(({ embed }) => embed?.external.uri), [page, ...parts.slice(1).map(() => undefined)]);
  for (const { text, facets } of parts) for (const { index } of facets) assert.equal(Buffer.from(text).subarray(index.byteStart, index.byteEnd).toString(), "link");
  assert.ok(parts.slice(1).every(({ reply }) => reply.root.uri.endsWith(onBluesky()[0].id)));
  const statuses = onMastodon().map(({ value }) => value.status);
  assert.ok(statuses.length > 1 && statuses[0].endsWith(`\n\n${page}`) && !statuses[1].includes(page));
  assert.equal(syndicationOf(item, await copies()).length, 2);
  assert.deepEqual(await run(item), []);
  await run(post({ version: 2, kind: "withdrawn", content_md: "" }));
  assert.equal(network.records.size + network.statuses.size, 0);
});

test("without a link a copy has all of the text and no address, as a thread if it is long", async () => {
  const { run } = await setup();
  const item = asCopy(post({ content_md: essay(40) }), "nolink");
  await run(item);
  const parts = onBluesky().map(({ value }) => value);
  assert.ok(parts.length > 5 && parts.every(({ embed, facets }) => !embed && !facets));
  assert.equal(parts.map(({ text }) => text).join("").replace(/\s+/g, ""), said(item));
  const statuses = onMastodon().map(({ value }) => value.status);
  assert.ok(statuses.length > 1 && statuses.every((status) => !status.includes("https:")));
  await run(asCopy(post({ version: 2, content_md: "Short [now](https://a.example/)" }), "cut"), { networks: ["mastodon"] });
  assert.deepEqual(onMastodon().map(({ value }) => value.status), [`Short now (https://a.example/)\n\n${page}`]);
});

test("a copy without a link is found again after a lost answer", async () => {
  for (const later of [HOUR / 2, 5 * HOUR]) for (const change of [{}, { version: 2, content_md: "Other words" }]) {
    Object.assign(network, { records: new Map(), statuses: new Map(), keys: new Map(), log: [], nextId: 1 });
    const { run } = await setup();
    network.fail = { when: "POST /api/v1/statuses", how: "lost" };
    assert.equal((await run(asCopy(post(), "nolink"), { networks: ["mastodon"] }))[0].ok, false);
    if (later > HOUR) network.keys.clear();
    const results = await run(asCopy(post(change), "nolink"), { networks: ["mastodon"], now: NOW + later });
    assert.equal(results[0].ok, true);
    assert.equal(network.statuses.size, 1);
  }
});

test("the link stays where something is missing from the copy", () => {
  assert.equal(asCopy(post({ quotes: true }), "nolink").noLink, false, "a quote is only on the blyg");
  assert.equal(asCopy(post({ content_md: "![](a.png)" }), "nolink").noLink, false);
  assert.equal(asCopy(post(), "nolink").noLink, true);
});

test("a short note sent as a thread is one post", async () => {
  const { run, copies } = await setup();
  await run(post({ asThread: true }));
  assert.equal(network.records.size + network.statuses.size, 2);
  assert.equal((await copies()).bluesky.parts, undefined);
});

test("a thread that stops half way goes on where it stopped", async () => {
  for (const [name, when] of LOST) for (const how of [503, "lost"]) for (const later of [HOUR / 2, 5 * HOUR]) {
    Object.assign(network, { records: new Map(), statuses: new Map(), keys: new Map(), log: [], nextId: 1 });
    const { store, run, copies } = await setup();
    const item = long(40);
    const place = name === "bluesky" ? "GET /xrpc/com.atproto.repo.getRecord" : "GET /api/v1/statuses/1";
    network.fail = { when: place, how: 503 };
    assert.equal((await run(item, { networks: [name], now: NOW - HOUR }))[0].ok, false);
    const only = (await copies())[name];
    assert.equal(only.status, "posted");
    network.fail = { when, how };
    assert.equal((await run(item, { networks: [name], now: NOW }))[0].ok, false);
    if (later > HOUR) network.keys.clear();
    assert.equal((await run(item, { networks: [name], now: NOW + later }))[0].ok, true);
    const parts = name === "bluesky" ? onBluesky().map(({ value }) => value.text) : onMastodon().map(({ value }) => value.status.replace(page, ""));
    if (name === "bluesky") assert.equal(parts.join("").replace(/\s+/g, ""), said(item));
    assert.equal(parts.length, (await store.read("copies", {}))[ID.a][name].parts.length + 1);
    assert.equal((await copies())[name].unfinished, undefined);
  }
});

test("a thread on Mastodon grows and shrinks with a new version", async () => {
  const { run } = await setup();
  const only = { networks: ["mastodon"] };
  await run(long(40), only);
  const before = network.statuses.size;
  await run(long(90, { version: 2 }), only);
  assert.ok(onMastodon().length > before);
  await run(long(1, { version: 3 }), only);
  assert.equal(network.statuses.size, 1);
  await run(long(40, { version: 4 }), only);
  assert.equal(onMastodon().length, before);
});

test("the next note of a thread answers the last part of the one before", async () => {
  const { run } = await series();
  await run([ID.b, ID.c], { networks: (id) => (id === ID.a ? [] : ["bluesky", "mastodon"]), change: (id) => (id === ID.b ? { content_md: essay(40), asThread: true } : {}) });
  assert.match(onBluesky().at(-1).value.text, new RegExp(ID.c));
  assert.match(onMastodon().at(-1).value.status, new RegExp(ID.c));
});

test("changing the opening of a thread still edits its copy on Mastodon", async () => {
  const { store } = await series();
  const run = (item) => crosspost({ posts: [{ item, networks: ["mastodon"] }], store, now: NOW, isLive: async () => true, clients: [mastodon({ server: base, token: "token" })] });
  await run(thread([]));
  assert.deepEqual(await run(thread([ID.b])), []);
  const changed = thread([ID.b], { version: 3, content_md: "# A better title\n\nA better opening." });
  assert.equal((await run(changed))[0].action, "edit");
  assert.match(network.statuses.get("1").status, /^A better opening/);
});

test("a note waits for the one before it, so the order holds", async () => {
  const { run } = await series();
  network.fail = { when: "POST /xrpc/com.atproto.repo.createRecord", how: 503 };
  const only = { networks: () => ["bluesky"] };
  await run([ID.b, ID.c], only);
  assert.equal(network.records.size, 0);
  await run([ID.b, ID.c], { ...only, now: NOW + HOUR });
  assert.equal(network.records.size, 3);
  assert.equal(recordOf(ID.c)[1].reply.parent.uri, uri(ID.b));
});

test("a note answers the nearest copy that exists", async () => {
  const { run } = await series();
  const without = (left) => ({ networks: (id) => (id === left ? [] : ["bluesky", "mastodon"]) });
  await run([ID.b, ID.c], without(ID.b));
  assert.equal(recordOf(ID.c)[1].reply.parent.uri, uri("Notes as I go."));
  // Deleted by hand on both networks: the client does not know until it asks.
  network.records.delete(recordOf(ID.c)[0]);
  network.statuses.delete("2");
  await run([ID.b, ID.c, ID.d], without(ID.b));
  assert.equal(recordOf(ID.d)[1].reply.parent.uri, uri("Notes as I go."));
  assert.equal([...network.statuses.values()].at(-1).in_reply_to_id, "1");
});

test("a note of a thread that was never copied stands on its own", async () => {
  const { run } = await series();
  await run([ID.b], { networks: (id) => (id === ID.b ? ["bluesky"] : []) });
  assert.equal(recordOf(ID.b)[1].reply, undefined);
});

test("only the owner's own notes belong to the chain", () => {
  const mixed = thread([], { transclusions: [{ id: ID.b, version: 1 }, { id: ID.d, version: 1, origin: "https://other.example/blyg/" }, { id: ID.c, version: 1 }] });
  assert.deepEqual(chainOf(mixed, ID.c), [ID.a, ID.b]);
  assert.deepEqual(chainOf(mixed, ID.d), []);
});

test("the address of a link may have brackets in it", () => {
  const read = (text) => paragraphsOf(text, ME)[0].map(({ text, href }) => (href ? [text, href] : text));
  const norris = "https://en.wikipedia.org/wiki/John_Norris_(philosopher)";
  assert.deepEqual(read(`If [John Norris](${norris}) is right`), ["If ", ["John Norris", norris], " is right"]);
  assert.deepEqual(read(`[Norris](${norris.replace(/[()]/g, "\\$&")} "Him"), [b](https://b.example/) (c)`), [["Norris", norris], ", ", ["b", "https://b.example/"], " (c)"]);
  assert.deepEqual(read(`(see ${norris}).`), ["(see ", [norris, norris], ")."]);
  assert.deepEqual(read("(see https://b.example/c), and https://b.example/d."), ["(see ", ["https://b.example/c", "https://b.example/c"], "), and ", ["https://b.example/d", "https://b.example/d"], "."]);
});
