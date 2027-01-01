import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { contentHash } from "../src/blyg/item.js";
import { keyOf } from "../src/reader/sync.js";
import { fillGaps, labeller, withoutPlaces } from "../src/publish/gaps.js";
import { firstBlocks, sanitize, textContent } from "../src/publish/html.js";
import { placePictures, withoutPrivateData } from "../src/publish/pictures.js";
import { publish } from "../src/publish/publish.js";
import { annotations, stateOfPosts, summary } from "../src/publish/report.js";
import { newId, parsePost, readSettings } from "../src/publish/sources.js";
import { createStore } from "../src/store.js";
import { ID, ME, OTHER, makeItem } from "./helpers.js";

const SPEC = process.env.BLYGGER_SPEC;
const REMOTE = "1vgtgz0gq5b2c9k7d3m8r4n6xy";
const DAY = 86_400_000;
const START = Date.parse("2026-12-20T10:00:00Z");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** A blyg in a temporary folder, with a clock that moves on one day per run. */
async function blyg(settings = {}) {
  const folder = await mkdtemp(path.join(tmpdir(), "blygoth-"));
  const output = path.join(folder, "site");
  const store = createStore(path.join(folder, "data"));
  await mkdir(path.join(folder, "posts"));
  await mkdir(path.join(folder, "pictures"));
  await writeFile(path.join(folder, "settings.json"), JSON.stringify({
    origin: ME, title: "My blyg", subtitle: "Notes and threads by [me](https://me.example/)",
    author: { name: "Me", url: ME, id: "https://me.example/#me" }, ...settings,
  }));
  let now = START - DAY;
  const read = async (name) => readFile(path.join(output, name), "utf8");
  return {
    folder, output, store, read,
    write: (id, head, body) => writeFile(path.join(folder, "posts", `${id}.md`), `---\nstate: publish\n${head}\n---\n${body}\n`),
    run: () => publish({ folder, output, store, now: now += DAY }),
    item: async (id) => JSON.parse(await read(`items/${id}.json`)),
    async follow(item) {
      const key = keyOf({ type: "blyg", origin: OTHER });
      await store.write(`following/${key}`, { key, type: "blyg", origin: OTHER, title: "Other blyg" });
      await store.write(`items/${key}/${item.id}`, item);
    },
  };
}

/** The checks published with the protocol; the test is skipped where they are not installed. */
async function assertConformant(site) {
  const checks = SPEC && path.join(SPEC, "conformance/schemas/lib/check-site.mjs");
  if (!checks || !existsSync(path.join(SPEC, "conformance/schemas/node_modules"))) return;
  const { checkSite } = await import(checks);
  await writeFile(path.join(site.output, "scenario.json"), JSON.stringify({ origin: ME }));
  const found = checkSite(site.output).docs.flatMap(({ path: file, schema, rules }) => [
    ...schema.fail, ...schema.warn, ...rules.filter((r) => r.level !== "info").flatMap((r) => r.messages.map((m) => `${r.rule}: ${m}`)),
  ].map((message) => `${file}: ${typeof message === "string" ? message : JSON.stringify(message)}`));
  assert.deepEqual(found, []);
}

test("a note is published once, and again only when it changes", async () => {
  const site = await blyg();
  await site.write(ID.a, "note: first", "Hello, *world*. See [home](about/).");
  const first = await site.run();
  assert.deepEqual(first.problems, []);
  assert.deepEqual(first.events, [{ id: ID.a, version: 1, kind: "fragment" }]);
  const item = await site.item(ID.a);
  assert.equal(item.content_html, `<p>Hello, <em>world</em>. See <a href="${ME}about/">home</a>.</p>\n`);
  assert.equal(item.content_hash, contentHash(item.content_md));
  assert.equal(item.page, `f/${ID.a}/`);

  const second = await site.run();
  assert.deepEqual([second.events.length, second.written], [0, 0]);

  await site.write(ID.a, "note: first\nstate: draft", "Half an edit");
  assert.equal((await site.run()).events.length, 0);
  await site.write(ID.a, "note: first", "Hello again.");
  await site.run();
  const changed = await site.item(ID.a);
  assert.deepEqual(changed.changelog, [
    { version: 1, at: "2026-12-20T10:00:00Z", note: "first" },
    { version: 2, at: "2026-12-23T10:00:00Z", note: null }, // the old note does not describe the change
  ]);
  assert.equal(changed.created, "2026-12-20T10:00:00Z");
  await assertConformant(site);
});

test("the pages have colours in code, the post itself and the feed do not", async () => {
  const site = await blyg();
  await site.write(ID.a, "", "```sparql\nSELECT ?cat WHERE { ?cat a ?b }\n```");
  assert.deepEqual((await site.run()).problems, []);
  const colour = '<span class="pl-k">SELECT</span>';
  for (const page of ["index.html", `f/${ID.a}/index.html`]) assert.ok((await site.read(page)).includes(colour), page);
  assert.match((await site.item(ID.a)).content_html, /<pre><code class="language-sparql">SELECT \?cat/);
  assert.ok(!(await site.read("feed.xml")).includes("pl-k"));
  await assertConformant(site);
});

test("a draft is not published, and a broken post does not hold up the others", async () => {
  const site = await blyg();
  await writeFile(path.join(site.folder, "posts", `${ID.a}.md`), "No settings, so a draft.");
  await site.write(ID.b, "colour: red", "x");
  await site.write(ID.c, "", `![[${ID.a}]]`);
  await site.write(ID.d, "", "Fine");
  const { events, problems } = await site.run();
  assert.deepEqual(events.map((e) => e.id), [ID.d]);
  assert.deepEqual(problems.map((p) => p.id).sort(), [ID.b, ID.c]);
  assert.equal(existsSync(path.join(site.output, "items", `${ID.a}.json`)), false);
});

test("other programs can read what is online and what is wrong", async () => {
  const site = await blyg();
  await site.write(ID.a, "x-client: 1", "Fine");
  await site.write(ID.b, "colour: red", "x");
  await site.write(ID.c, "", `![[${ID.d}]]`);
  await site.write(ID.d, "state: draft", "Later");
  const report = stateOfPosts(await site.run());
  assert.deepEqual(report.posts.map(({ file, id, state, version }) => [file, id, state, version]), [
    [`${ID.a}.md`, ID.a, "publish", 1], [`${ID.b}.md`, null, null, null],
    [`${ID.c}.md`, ID.c, "publish", null], [`${ID.d}.md`, ID.d, "draft", null],
  ].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  assert.deepEqual(report.posts.filter(({ problem }) => problem).map(({ file }) => file).sort(), [`${ID.b}.md`, `${ID.c}.md`].sort());
  assert.deepEqual(stateOfPosts(await site.run()), report);
  assert.match(await readFile(path.join(site.folder, "posts", `${ID.a}.md`), "utf8"), /^x-client: 1$/m);

  await site.write("A new idea", "state: draft", "Later");
  assert.deepEqual(stateOfPosts(await site.run()), report, "a new draft changes nothing");
  await site.write("A new idea", "", `![[${ID.d}]]`);
  const broken = stateOfPosts(await site.run());
  assert.equal(broken.posts.find(({ file }) => file === "A new idea.md").id, null);
  assert.deepEqual(stateOfPosts(await site.run()), broken, "nor does its id change with each run");
  await site.write("A new idea", "", "Now");
  const entry = stateOfPosts(await site.run()).posts.find(({ file }) => file === "A new idea.md");
  assert.equal(entry.version, 1);
  assert.match(await readFile(path.join(site.folder, "posts", "A new idea.md"), "utf8"), new RegExp(`^id: ${entry.id}$`, "m"));
});

test("a thread grows with its notes and follows their changes", async () => {
  const site = await blyg();
  await site.write(ID.a, "kind: thread\nkeep at top: yes", "# Building\n\nWhat this is about.");
  await site.write(ID.b, `thread: ${ID.a}`, "Zeroth note");
  await site.run();
  await site.write(ID.c, `thread: ${ID.a}`, "Second note");
  await site.write(ID.d, "", "Unrelated");
  const { events } = await site.run();
  assert.deepEqual(events.map((e) => [e.id, e.version]), [[ID.c, 1], [ID.d, 1], [ID.a, 2]]);
  assert.deepEqual((await site.item(ID.a)).transclusions, [{ id: ID.b, version: 1 }, { id: ID.c, version: 1 }]);

  await site.write(ID.b, `thread: ${ID.a}`, "First note");
  await site.run();
  const thread = await site.item(ID.a);
  assert.deepEqual(thread.transclusions[0], { id: ID.b, version: 2 });
  assert.match(thread.content_html, /First note/);

  const home = await site.read("index.html");
  assert.ok(home.indexOf("Building") < home.indexOf("Unrelated"), "kept at top");
  assert.match(home, /Kept at top/);
  assert.match(home, /3 notes<\/a><br>Latest added <time/, "the opening counts");
  assert.doesNotMatch(home, /First note/);
  assert.match(home, /Read the whole thread<\/a><\/p>\n<blockquote[^>]*>\s*<p>Second note/);
  assert.match(home, new RegExp(`<a href="${ME}t/${ID.a}/#note-${ID.c}"><time`));
  const page = await site.read(`t/${ID.a}/index.html`);
  assert.match(page, new RegExp(`<blockquote id="note-${ID.c}" class="blyg-transclusion`));
  assert.ok(page.indexOf("First note") < page.indexOf("Second note"));
  assert.match(page, new RegExp(`<p class="provenance"><time[^·]*</time> · changed <time[^·]*</time> · <a class="permalink" href="${ME}f/${ID.b}/">Permalink</a></p>`));
  assert.equal(page.match(/· changed </g).length, 1, "only the changed note says so");
  assert.doesNotMatch(home, /· changed </);
  await site.write(ID.c, `thread: ${ID.a}`, "Second note, changed");
  await site.run();
  assert.match(await site.read("index.html"), new RegExp(`#note-${ID.c}"><time[^·]*</a> · changed <time`));

  await site.write(ID.b, `thread: ${ID.a}\nstate: withdrawn`, "First note");
  await site.run();
  assert.deepEqual((await site.item(ID.a)).transclusions, [{ id: ID.c, version: 2 }]);
  await assertConformant(site);
});

test("a thread with one note has no link to the whole of it", async () => {
  const site = await blyg();
  await site.write(ID.a, "", "# Only a title");
  await site.write(ID.b, `thread: ${ID.a}`, "First note");
  await site.run();
  const home = await site.read("index.html");
  assert.match(home, /First note[^]*1 note<\/a>/);
  assert.doesNotMatch(home, /Read the whole thread/);
  await site.write(ID.c, `thread: ${ID.a}`, "Second note");
  await site.run();
  assert.match(await site.read("index.html"), /Read the whole thread<\/a><\/p>\n<blockquote[^>]*>\s*<p>Second note/);
});

test("the start of a long opening is cut between blocks", () => {
  const list = "<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n";
  assert.equal(firstBlocks(`<h1>T</h1>\n<p>Start<br>here</p>\n${list}<h2>Next</h2>\n<p>More</p>\n`, 500), `<h1>T</h1>\n<p>Start<br>here</p>\n${list}`);
  assert.equal(firstBlocks(`<h1>T</h1>\n${list}<p>More</p>\n`, 4), `<h1>T</h1>\n${list}`);
  assert.equal(firstBlocks("<h1>T</h1>\n<h2>U</h2>\n<p>All</p>\n", 500), "<h1>T</h1>\n<h2>U</h2>\n<p>All</p>\n");
});

test("quotes, links and answers of posts from another blyg", async () => {
  const site = await blyg();
  await site.follow(makeItem(REMOTE, {
    author: { name: "Other <b>" }, version: 3,
    content_html: '<h2>Title</h2><p onclick="x()">Some <em>emphasised</em> words <img src="media/a.png" onerror=1></p></blockquote><script>alert(1)</script><a href="javascript:x">y',
  }));
  await site.write(ID.a, `kind: thread\nanswers: ${REMOTE}`,
    `Whole:\n\n![[${REMOTE} | their "note"]]\n\nPart:\n\n![[${REMOTE}]]\n> Some emphasised\nwords\n\nMine, and [[${REMOTE}|a *link*]].`);
  const { problems } = await site.run();
  assert.deepEqual(problems, []);
  const item = await site.item(ID.a);
  assert.deepEqual(item.links, [{ id: REMOTE, origin: OTHER }]);
  assert.equal(item.stub_of.version, 3);
  assert.equal(item.stub_of.cited.excerpt, "Title");
  assert.deepEqual(item.transclusions[1].selector, { exact: "Some emphasised words", prefix: "Title\n", suffix: "\ny" });
  assert.match(item.content_html, /data-blyg-label="their &quot;note&quot;"/);
  assert.match(item.content_html, /<img src="https:\/\/other\.example\/blyg\/media\/a\.png">/);
  assert.match(item.content_html, /<a href="https:\/\/other\.example\/blyg\/f\/[^"]+">a \*link\*<\/a>/);
  assert.doesNotMatch(item.content_html, /script|onclick|onerror|javascript/);
  assert.equal(item.media.length, 0);
  const page = await site.read(`t/${ID.a}/index.html`);
  assert.match(page, /<p class="provenance"><a href="https:\/\/other\.example\/blyg\/f\/[^"]+">Quoting<\/a> <a href="https:\/\/other\.example\/blyg\/"><bdi>Other &lt;b&gt;<\/bdi><\/a><\/p>/);
  assert.match(page, /Quoting<\/a> <a [^>]+><bdi>their &quot;note&quot;<\/bdi>/);
  await assertConformant(site);

  await site.write(ID.b, "kind: thread", `![[${REMOTE}]]\n> never said this`);
  assert.match((await site.run()).problems[0].message, /are not in it/);
});

test("a note is shown within another post, and follows its changes", async () => {
  const site = await blyg();
  await site.write("lamp", "", "A *lamp* costs [nothing](https://example.org/)\n\nmore than [[its light]].");
  await site.write("host", "", "As I wrote: ![[lamp]]. In code `![[lamp]]` stays.\n\n- ![[lamp|my words]]");
  const first = await site.run();
  assert.deepEqual(first.problems, []);
  const byName = Object.fromEntries([...first.posts.values()].map(({ name, id }) => [name, id]));
  const host = await site.item(byName.host);
  const words = "A lamp costs nothing more than [[its light] ] .".replace("] ] .", "] ].");
  assert.equal(host.kind, "fragment");
  assert.ok(host.content_md.startsWith(`As I wrote: [[${byName.lamp}|${words}]]. In code \``), host.content_md);
  assert.ok(host.content_html.includes(`<a href="${ME}f/${byName.lamp}/">${words}</a>`), host.content_html);
  assert.ok(host.content_html.includes(">my words</a></li>"));
  assert.deepEqual(host.links.map(({ id }) => id), [byName.lamp, byName.lamp]);
  // Marked like other links to the blyg's own posts.
  assert.match(await site.read(`f/${byName.host}/index.html`), /<a data-preview="A lamp costs/);
  assert.match(await site.read(`f/${byName.host}/index.html`), /As I wrote: <a data-preview="Another note" data-at/);
  await assertConformant(site);
  assert.deepEqual((await site.run()).events, []);

  await site.write("lamp", `id: ${byName.lamp}`, "A candle.");
  assert.deepEqual((await site.run()).events.map(({ id, version }) => [id, version]), [[byName.lamp, 2], [byName.host, 2]]);
  assert.match((await site.item(byName.host)).content_html, /I wrote: <a [^>]*>A candle\.<\/a>/);
  await site.write("lamp", `id: ${byName.lamp}\nstate: withdrawn`, "A candle.");
  assert.match((await site.run()).problems[0].message, /lamp is not published/);
});

test("a note on a line of its own is a quote in a thread, and its words in a note", async () => {
  const site = await blyg();
  await site.write("lamp", "", "A *lamp*.");
  await site.write("thread", "", "# Light\n\n![[lamp]]\n\nand ![[lamp]]");
  await site.write("own", "thread: thread", "![[lamp]]");
  await site.write("alone", "kind: note", "![[lamp]]");
  const first = await site.run();
  assert.deepEqual(first.problems, []);
  const byName = Object.fromEntries([...first.posts.values()].map(({ name, id }) => [name, id]));
  const thread = await site.item(byName.thread);
  assert.deepEqual(thread.transclusions.map(({ id }) => id), [byName.lamp, byName.own]);
  assert.match(thread.content_html, /and <a [^>]*>A lamp\.<\/a>/);
  assert.match((await site.read(`t/${byName.thread}/index.html`)), /<blockquote class="shown-note blyg-transclusion"/);
  for (const name of ["own", "alone"]) assert.match((await site.item(byName[name])).content_html, /^<p><a [^>]*>A lamp\.<\/a><\/p>/);
  await assertConformant(site);
  await site.write("lamp", `id: ${byName.lamp}`, "A candle.");
  await site.run();
  assert.match((await site.item(byName.thread)).content_html, /<p>A candle\.<\/p>/);
});

test("a note shows all of another note on its page, and its words everywhere else", async () => {
  const site = await blyg();
  await site.write("lamp", "", "A *lamp* & [oil](https://example.org/).\n\n![A lamp](../pictures/lamp.png)");
  await mkdir(path.join(site.folder, "pictures"), { recursive: true });
  await writeFile(path.join(site.folder, "pictures/lamp.png"), PNG);
  await site.write("host", "", "Look:\n![[lamp]]\nSo it is.\n\n![[short]]\n\n[[tiny]]");
  await site.write("short", "", "Short.");
  await site.write("tiny", "", "Tiny.");
  await site.write("outer", "", "![[host]]");
  await site.write("thread", "", "# A thread\n\nText");
  await site.write("member", "thread: thread", "![[lamp]]");
  await site.write("quoting", "", "![[thread]]");
  const first = await site.run();
  assert.deepEqual(first.problems, []);
  const byName = Object.fromEntries([...first.posts.values()].map(({ name, id }) => [name, id]));
  const host = await site.item(byName.host);
  // It stays a note; what quotes a thread is one.
  assert.deepEqual([host.kind, (await site.item(byName.outer)).kind, (await site.item(byName.quoting)).kind], ["fragment", "fragment", "thread"]);
  assert.equal(host.content_md, `Look:\n\n[[${byName.lamp}|A lamp & oil.]]\n\nSo it is.\n\n[[${byName.short}|Short.]]\n\n[[${byName.tiny}]]`);
  const page = await site.read(`f/${byName.host}/index.html`);
  const whole = /<blockquote class="shown-note">\n<p>(<span class="shown-words">)A <\/span><em>\1lamp<\/span><\/em>\1 &amp; <\/span><a href="https:\/\/example\.org\/">oil<\/a>\1\.<\/span><\/p>\n<p><img src="\.\.\/\.\.\/media\/[^>]*><\/p>\n<p class="provenance"><a data-preview="Another note" [^>]*class="to-note"/;
  assert.match(page, whole);
  assert.equal(page.match(/class="shown-note"/g).length, 2, "a link with the same words stays a link");
  assert.equal((await site.read(`f/${byName.outer}/index.html`)).match(/class="shown-note"/g).length, 3);
  assert.match(await site.read(`t/${byName.thread}/index.html`), whole);
  assert.match(await site.read("index.html"), /<blockquote class="shown-note">\n<p><span class="shown-words">A /);
  assert.ok(!(await site.read("feed.xml")).includes("shown-note"));
  assert.match(await site.read(`f/${byName.lamp}/index.html`), /Referenced in 2 notes</);
  await assertConformant(site);
  assert.deepEqual((await site.run()).events, []);
});

test("says why a note cannot be shown", async () => {
  const site = await blyg();
  await site.write("thread", "", "# Light\n\nText");
  await site.write("a", "", "See ![[b]] here");
  await site.write("b", "", "See ![[c]] here");
  await site.write("c", "", "See ![[a]] here");
  await site.write("d", "", "See ![[thread]] here");
  await site.write("e", "", `See ![[${REMOTE}]] here`);
  await site.write("f", "", "[TK]\nWords\n[= claude-opus-5-6, 2026-12-19T09:00:00Z]\nBy AI.\n[/TK]");
  await site.write("g", "", "See ![[f]] here");
  await site.write("h", "kind: note", "![[f]]\n> By AI.");
  await site.follow(makeItem(REMOTE, { origin: OTHER }));
  const messages = Object.fromEntries((await site.run()).problems.map(({ id, message }) => [id, message]));
  assert.ok(["a", "b", "c"].some((name) => /which shows this (?:note|thread)/.test(messages[name])), JSON.stringify(messages));
  assert.match(messages.d, /is a thread/);
  assert.match(messages.e, /is from another blyg/);
  assert.match(messages.g, /needs its label/);
  assert.match(messages.h, /Only a thread can quote some words/);
});

test("a circle is looked for in the version that was quoted", async () => {
  const quoted = async (first, second) => {
    const site = await blyg();
    await site.write(ID.c, "kind: thread", "Three");
    await site.write(ID.b, "kind: thread\npin: 1", first);
    await site.run();
    await site.write(ID.a, "kind: thread", `![[${ID.b}]]\n> Two`);
    await site.run();
    await site.write(ID.b, "kind: thread", second);
    await site.run();
    assert.equal((await site.item(ID.a)).transclusions[0].version, 1);
    await site.write(ID.c, "kind: thread", `![[${ID.a}]]`);
    return (await site.run()).problems.map(({ message }) => message);
  };
  const withQuote = `Two\n\n![[${ID.c}]]`;
  assert.deepEqual(await quoted("Two", withQuote), []);
  assert.match((await quoted(withQuote, "Two"))[0], /which quotes this thread/);
});

test("posts cannot quote each other in a circle", async () => {
  const site = await blyg();
  await site.write(ID.a, "kind: thread", "One");
  await site.write(ID.b, "kind: thread", `![[${ID.a}]]`);
  await site.run();
  await site.write(ID.a, "kind: thread", `![[${ID.b}]]\n> One`);
  const { problems, events } = await site.run();
  assert.equal(events.length, 0);
  assert.match(problems[0].message, /which quotes this thread/);
  await site.write(ID.a, "kind: thread", `![[${ID.a}]]`);
  assert.match((await site.run()).problems[0].message, /quotes/);
});

test("a pinned version stays when the post changes and is withdrawn", async () => {
  const site = await blyg();
  await writeFile(path.join(site.folder, "pictures", "one two.png"), PNG);
  await writeFile(path.join(site.folder, "pictures", "b.png"), Buffer.concat([PNG.subarray(0, 33), Buffer.from("0000000970485973000000010000000100", "hex"), Buffer.from("00000000", "hex"), PNG.subarray(33)]));
  await site.write(ID.a, "pin: 1", "With a ![small dot](pictures/one%20two.png)");
  await site.run();
  const { media: [picture] } = await site.item(ID.a);
  assert.deepEqual([picture.mime, picture.alt], ["image/png", "small dot"]);
  assert.deepEqual(await readFile(path.join(site.output, picture.url)), PNG);
  const pinned = await site.read(`items/${ID.a}/v1.json`);

  await site.write(ID.a, "pin: 1", "With another ![dot](pictures/b.png)");
  await site.run();
  assert.equal(await site.read(`items/${ID.a}/v1.json`), pinned);
  assert.match(await site.read(`f/${ID.a}/index.html`), new RegExp(`f/${ID.a}/v1/">version 1`));
  assert.match(await site.read(`f/${ID.a}/v1/index.html`), new RegExp(`rel="canonical" href="${ME}f/${ID.a}/"`));
  await assertConformant(site);

  await site.write(ID.a, "state: withdrawn", "");
  await site.run();
  const gone = await site.item(ID.a);
  assert.deepEqual([gone.kind, gone.content_md, gone.version, gone.page], ["withdrawn", "", 3, `f/${ID.a}/`]);
  assert.equal(await site.read(`items/${ID.a}/v1.json`), pinned);
  assert.deepEqual(await readdir(path.join(site.output, "media")), [picture.url.slice(6)]);
  assert.equal((await site.read("feed.xml")).match(/<item>/g).length, 1);
  await assertConformant(site);

  await site.write(ID.a, "pin: 1, 2", "Back");
  const { problems, events } = await site.run();
  assert.equal(events[0].version, 4);
  assert.match(problems[0].message, /Version 2 can no longer be pinned/);
  await assertConformant(site);
});

test("a request to pin the version of the moment is done once", async () => {
  const site = await blyg();
  const file = path.join(site.folder, "posts", `${ID.a}.md`);
  await site.write(ID.a, "pin: 5\nnetworks:", "First");
  const early = await site.run();
  assert.match(early.warnings[0].message, /no version 5 yet/);
  assert.match(await readFile(file, "utf8"), /^pin: 5$/m);
  await writeFile(file, "---\r\nstate: publish\r\npin:\r\n  - now\r\nnetworks:\r\n---\r\nSecond\r\n");
  const result = await site.run();
  assert.deepEqual(result.pinned, [{ id: ID.a, version: 2 }]);
  assert.match(summary(result), /can't be taken back\n\n- \[[^\]]*, version 2\]\([^)]*\/v2\/\)/);
  assert.equal(await readFile(file, "utf8"), "---\r\nstate: publish\r\nnetworks:\r\naliases:\r\n  - \"Second\"\r\n---\r\nSecond\r\n");
  await site.write(ID.a, "", "Third");
  assert.deepEqual((await site.run()).pinned, []);
  assert.deepEqual((await site.item(ID.a)).changelog.map((entry) => entry.pinned ?? false), [false, true, false]);
  await assertConformant(site);
});

test("an older version is pinned from the history of the website", async () => {
  const site = await blyg();
  const git = (...args) => execFileSync("git", ["-C", site.output, "-c", "user.name=t", "-c", "user.email=t@t.example", ...args], { stdio: "pipe" });
  const save = () => { git("add", "-A"); git("commit", "-qm", "x"); };
  await writeFile(path.join(site.folder, "pictures", "a.png"), PNG);
  await site.write(ID.a, "", "First ![dot](../pictures/a.png)");
  await site.run();
  git("init", "-q");
  save();
  const { content_md, media: [picture] } = await site.item(ID.a);
  await site.write(ID.a, "", "Second");
  await site.run();
  save();
  await site.write(ID.a, "state: withdrawn", "");
  await site.run();
  save();
  assert.equal(existsSync(path.join(site.output, picture.url)), false);
  // As GitHub's workflow has it: only the newest state.
  const full = `${site.output}-full`;
  await rename(site.output, full);
  execFileSync("git", ["clone", "-q", "--depth", "1", `file://${full}`, site.output]);

  await site.write(ID.a, "pin: 1 3", "Third");
  const { problems, pinned } = await site.run();
  assert.deepEqual(pinned, [{ id: ID.a, version: 1 }]);
  assert.match(problems[0].message, /nothing to pin/);
  const pin = JSON.parse(await site.read(`items/${ID.a}/v1.json`));
  assert.deepEqual([pin.version, pin.content_md, pin.pinned], [1, content_md, true]);
  assert.deepEqual(await readFile(path.join(site.output, picture.url)), PNG);
  assert.match(await site.read(`f/${ID.a}/v1/index.html`), /First/);
  await assertConformant(site);
});

test("copies on other networks are named without a new version", async () => {
  const site = await blyg();
  await site.write(ID.a, "networks: bluesky, x", "Hello");
  await site.run();
  await site.store.write("copies", { [ID.a]: { bluesky: { status: "posted", version: 1, url: "https://bsky.app/1" }, x: { attempt: {} }, "discord:pkm/general": { status: "posted", version: 1, url: "https://discord.com/channels/3/2/1" } } });
  const { events } = await site.run();
  assert.equal(events.length, 0);
  assert.deepEqual((await site.item(ID.a)).syndication, [{ url: "https://bsky.app/1", version: 1 }]);
  assert.match(await site.read("index.html"), /Also on <a href="https:\/\/bsky\.app\/1">Bluesky<\/a><\/p>/);
  assert.doesNotMatch(await site.read(`f/${ID.a}/index.html`), /discord/i, "only members of a server can open a message there");
  await assertConformant(site);
});

test("pages and the combined file describe the posts", async () => {
  const site = await blyg();
  const topic = "https://example.org/concept/autonomy";
  const graph = async () => JSON.parse(await site.read("posts.jsonld"))["@graph"];
  await writeFile(path.join(site.folder, "pictures", "a.png"), PNG);
  await site.write(ID.a, `topics: ${topic}`, "Hello ![dot](pictures/a.png)");
  await site.run();
  const [about, post] = await graph();
  assert.deepEqual([about["@id"], about.name, about.author], [ME, "My blyg", { "@id": "https://me.example/#me" }]);
  assert.deepEqual([post["@id"], post.name, post["dcterms:subject"]], [`${ME}f/${ID.a}/`, "Hello dot", [{ "@id": topic }]]);
  assert.deepEqual((await site.item(ID.a)).author, { name: "Me", url: ME });
  assert.match(await site.read("index.html"), /type="application\/ld\+json" href="posts\.jsonld"/);
  assert.match(await site.read(`f/${ID.a}/index.html`), /<img src="\.\.\/\.\.\/media\/[^"]+\.png"/);

  await site.write(ID.a, "state: draft", "Half an edit");
  assert.equal((await site.run()).written, 0);
  await site.write(ID.a, "state: withdrawn", "Hello");
  await site.run();
  const gone = (await graph())[1];
  assert.deepEqual([gone.name, gone.creativeWorkStatus, "dcterms:subject" in gone], ["Withdrawn post, 2026-12-20", "Withdrawn", false]);

  await writeFile(path.join(site.output, "posts.jsonld"), JSON.stringify({ "@graph": [{ "@id": `${ME}f/${ID.b}/` }] }));
  await site.write(ID.a, "", "Back");
  await assert.rejects(site.run(), /was published and is missing now/);
  assert.equal((await site.item(ID.a)).kind, "withdrawn");
});

test("the link to blygoth can be left out", async () => {
  for (const [settings, linked] of [[{}, true], [{ link_to_blygoth: false }, false]]) {
    const site = await blyg(settings);
    await site.write(ID.a, "", "Hello");
    await site.run();
    for (const name of ["index.html", `f/${ID.a}/index.html`]) {
      const page = await site.read(name);
      assert.match(page, linked ? /Published with <a href="[^"]+">blygoth<\/a>, using/ : /Published with blygoth, using/);
    }
    await assertConformant(site);
  }
});

test("files written by hand, with any name", async () => {
  const site = await blyg();
  const file = (name) => path.join(site.folder, "posts", name);
  const put = (name, text) => writeFile(file(name), text);
  await put("My thread.md", "---\r\nstate: publish\r\n---\r\n# Building\r\n\r\nWhat this is about.\r\n");
  await put("first.md", "---\nstate: publish\nthread: my thread.md\nnetworks: [Bluesky, x]\n---\nFirst note, see [[Hello | that]].\n");
  await put("hello.md", "---\nstate: \"published\"\n---\nHello");
  await put("idea.md", "Only an idea.");
  await put("README.md", "About this folder");
  await writeFile(path.join(site.folder, "pictures", "one two.png"), PNG);
  await put("dot.md", "---\nstate: publish\n---\n![dot](../pictures/one two.png)");

  const trial = await publish({ folder: site.folder, output: path.join(site.folder, "trial"), store: site.store, trial: true });
  assert.deepEqual([trial.events.length, trial.problems], [4, []]);
  assert.doesNotMatch(await readFile(file("hello.md"), "utf8"), /id:/);
  assert.match(summary(trial, { trial: true }), /nothing went online[\s\S]*Ready to publish[\s\S]*\*\*My thread\*\*, a thread[\s\S]*Drafts\n\n- \*\*idea\*\*/);

  const { documents, posts } = await site.run();
  assert.equal(documents.size, 4);
  const idOf = (name) => [...posts.values()].find((post) => post.name === name).id;
  const [thread, first, hello] = ["My thread", "first", "hello"].map(idOf);
  assert.match(await readFile(file("My thread.md"), "utf8"), new RegExp(`^---\r\nid: ${thread}\r\nstate: publish\r\naliases:\r\n  - "Building"\r\n---\r\n# Building`));
  assert.equal(await readFile(file("idea.md"), "utf8"), "Only an idea.");
  assert.deepEqual((await site.item(thread)).transclusions, [{ id: first, version: 1 }]);
  assert.deepEqual((await site.item(first)).links, [{ id: hello }]);
  assert.deepEqual(posts.get(first).networks, ["bluesky", "x"]);
  assert.equal((await site.run()).written, 0);

  // Another name, and no title any more: still the same thread.
  await rename(file("My thread.md"), file("renamed.md"));
  await put("renamed.md", `---\nid: ${thread}\nstate: publish\n---\nNo title now.`);
  await put("first.md", (await readFile(file("first.md"), "utf8")).replace("my thread.md", "renamed"));
  await put("hello.md", (await readFile(file("hello.md"), "utf8")).replace(/Hello$/, "Hello again"));
  const second = await site.run();
  assert.deepEqual([second.problems, second.events.map((e) => [e.id, e.version])], [[], [[hello, 2], [thread, 2]]]);
  assert.equal(second.documents.get(thread).kind, "thread");

  // A note that cannot be read, or whose file is gone, stays where it was.
  await put("first.md", "---\nstat: publish\n---\nx");
  assert.equal((await site.run()).events.length, 0);
  await rm(file("first.md"));
  const { events, written } = await site.run();
  assert.deepEqual([events.length, written], [0, 0]);
  await assertConformant(site);
});

test("settings as Obsidian writes them", () => {
  const post = parsePost(null, '---\nstate: publish\nnetworks:\n  - bluesky\n  - "x"\nthread: "[[My thread]]"\nkeep at top: false\n---\nHello\n\n- a\n- b');
  assert.deepEqual([post.state, post.networks, post.thread, post.top, post.body], ["publish", ["bluesky", "x"], "My thread", false, "Hello\n\n- a\n- b"]);
});

test("a note finds its thread by title", async () => {
  const site = await blyg();
  const at = (...name) => path.join(site.folder, ...name);
  const put = (name, text) => writeFile(at("posts", name), text);
  const templates = async () => (await readdir(at("templates"))).sort();
  await mkdir(at("templates"));
  await writeFile(at("templates", "Note in a thread.md"), "---\nstate: draft\nthread: part of the title of the thread\nnetworks:\n---\n");
  await put("one.md", "---\nstate: publish\n---\n# Building *blygoth*: why?\n\nx");
  await put("two.md", "---\nstate: publish\n---\n# Building bridges\n\nx");
  await put("a.md", "---\r\nstate: publish\r\nthread: BLYGOTH\r\n---\r\nA\r\n");
  await put("b.md", "---\nstate: publish\nthread: building\n---\nB");
  await put("c.md", "---\nstate: publish\nthread: \"[[posts/two|Building bridges]]\"\n---\nC");
  const { problems, posts } = await site.run();
  assert.deepEqual(problems.map(({ id }) => id), ["b"]);
  assert.match(problems[0].message, /Several threads fit “thread: building”: “Building blygoth: why\?” \(one\.md\), “Building bridges” \(two\.md\)/);
  const post = (name) => [...posts.values()].find((entry) => entry.name === name);
  assert.equal(post("a").thread, post("one").id);
  assert.equal(post("c").thread, post("two").id);
  assert.equal(await readFile(at("posts", "a.md"), "utf8"), `---\r\nid: ${post("a").id}\r\nstate: publish\r\nthread: "[[one]]"\r\naliases:\r\n  - "A"\r\n---\r\nA\r\n`);

  // Obsidian offers one template for each thread, by its title.
  assert.deepEqual(await templates(), ["Note in Building blygoth why.md", "Note in Building bridges.md", "Note in a thread.md"]);
  const made = await readFile(at("templates", "Note in Building bridges.md"), "utf8");
  assert.equal(parsePost(null, `${made}Text`).thread, "two");
  assert.match(made, /^networks:\ncopies:$/m);
  for (const old of ["", "copies: cut\n"]) {
    await writeFile(at("templates", "Note in Building bridges.md"), made.replace("copies:\n", old));
    await site.run();
    assert.equal(await readFile(at("templates", "Note in Building bridges.md"), "utf8"), made);
  }
  await writeFile(at("templates", "Note in Building bridges.md"), made.replace("networks:", "networks: bluesky"));
  await put("one.md", (await readFile(at("posts", "one.md"), "utf8")).replace("Building *blygoth*: why?", "How blygoth is built"));
  await put("b.md", "Only a draft");
  assert.deepEqual((await site.run()).problems, []);
  assert.deepEqual(await templates(), ["Note in Building bridges.md", "Note in How blygoth is built.md", "Note in a thread.md"]);
  assert.match(await readFile(at("templates", "Note in Building bridges.md"), "utf8"), /bluesky/);
});

test("the templates are drafts without mistakes", async () => {
  const folder = new URL("../setup/blygoth-data/templates/", import.meta.url);
  for (const name of ["Note.md", "Thread.md", "Note in a thread.md", "Note with a gap for AI.md"]) {
    assert.equal(parsePost(null, await readFile(new URL(name, folder), "utf8")).state, "draft");
  }
  // Without a thread it is a note of its own.
  assert.equal(parsePost(null, await readFile(new URL("Note with a gap for AI.md", folder), "utf8")).thread, null);
});

test("without a post there is no blyg yet", async () => {
  const site = await blyg();
  await writeFile(path.join(site.folder, "posts", "idea.md"), "A draft");
  assert.equal((await site.run()).written, 0);
  assert.equal(existsSync(site.output), false);
});

test("pictures as Obsidian writes them", async () => {
  const site = await blyg();
  const place = (name) => path.join(site.folder, "pictures", name);
  await mkdir(place("trip"));
  await writeFile(place("Pasted image (1).png"), PNG);
  await writeFile(place("trip/sea.png"), PNG);
  await site.write(ID.a, "kind: note", "![[Pasted image (1).png|A [small] dot|300]]\n\nText ![[SEA.png]] and `![[code.png]]`\n\n```\n![[code.png]]\n```");
  await site.write(ID.b, "", "![[pictures/trip/sea.png|300x200]]\n\n[TK]\nDraw\n[=]\n![[sea.png|Sea]]\n[/TK]");
  await site.write(ID.c, "kind: thread", `![[${ID.a}]]\n\n![[sea.png|The sea]]`);
  const { problems, warnings, posts } = await site.run();
  assert.deepEqual(problems, []);
  const a = await site.item(ID.a);
  const { url } = a.media[0];
  assert.equal(posts.get(ID.b).kind, "fragment", "a picture is not a quote");
  assert.equal(a.content_md, `![A (small) dot](${url})\n\nText ![](${url}) and \`![[code.png]]\`\n\n\`\`\`\n![[code.png]]\n\`\`\``);
  assert.equal((await site.item(ID.b)).generated, undefined);
  const thread = await site.item(ID.c);
  assert.deepEqual([thread.transclusions.length, thread.media[0].alt], [1, "The sea"]);
  assert.ok(warnings.some(({ message }) => /no description/.test(message)));
  assert.equal((await site.run()).written, 0);

  await mkdir(place("home"));
  await writeFile(place("home/sea.png"), PNG);
  await writeFile(place("a.svg"), "<svg/>");
  await site.write(ID.b, "", "![[a.svg]]");
  await site.write(ID.d, "", "![[gone.png]]");
  const said = Object.fromEntries((await site.run()).problems.map(({ id, message }) => [id, message]));
  assert.match(said[ID.a], /Several pictures are called SEA\.png/);
  assert.match(said[ID.b], /a\.svg is not a JPEG/);
  assert.match(said[ID.d], /gone\.png is missing/);
});

test("mistakes in files are explained with the file's name", async () => {
  const site = await blyg();
  const put = (name, text) => writeFile(path.join(site.folder, "posts", name), text);
  const good = "---\nstate: publish\n---\n";
  await put("a.md", "state: publish\n\nNo hyphens");
  await put("b.md", "\u2014\nstate: publish\n\u2014\nWrong hyphens");
  await put("c.md", "---\nstate: publsh\n---\nx");
  await put("d.md", "---\nstate: publish\nthread: nowhere\n---\nx");
  await put("e.txt", "x");
  await put("f.md", `${good}[[g]]`);
  await put("g.md", "Draft");
  await put("h.md", `${good}![x](../pictures/No.jpg)`);
  await put("i.md", `${good}![x](https://github.com/user-attachments/assets/1)`);
  await put("j.md", `---\nid: ${ID.a}\nstate: publish\n---\nx`);
  await put("k.md", `---\nid: ${ID.a}\nstate: publish\n---\nx`);
  const result = await site.run();
  const said = Object.fromEntries(result.problems.map(({ id, message }) => [id, message]));
  for (const [name, expected] of Object.entries({
    a: /three hyphens/, b: /three hyphens/, c: /Write draft, publish or withdrawn/, d: /No thread has “nowhere” in its title or as its file name/, "e.txt": /end in \.md/,
    f: /^g is not published/, h: /^pictures\/No\.jpg is missing/, i: /Upload it to the folder pictures/, j: /k\.md has the same id/, k: /j\.md has the same id/,
  })) assert.match(said[name] ?? "", expected, name);
  assert.deepEqual([result.events.length, result.problems.length], [0, 10]);
  assert.ok(annotations(result).includes("::error file=posts/f.md::f: g is not published."));
});

test("links to the blyg's own posts say where they lead", async () => {
  const site = await blyg();
  await site.write(ID.b, "", 'First "words" of [a note](https://a.example/)');
  await site.write(ID.c, "", "# A *thread*\n\nText");
  await site.write(ID.d, "pin: 1", "Pinned words");
  await site.write(ID.a, "", `See [[${ID.b}|this]], [[${ID.c}|that]], [once](${ME}f/${ID.d}/v1/), [home](${ME}), [mine](https://me.example/x), [gone](${ME}f/${newId()}/).`);
  assert.deepEqual((await site.run()).problems, []);
  const page = await site.read(`f/${ID.a}/index.html`);
  assert.deepEqual([...page.matchAll(/<a data-preview="([^"]*)" data-about="([^"]*)" data-at="2026-12-20T10:00:00Z" data-when="([^"]*)" href="[^"]*">(\w+)</g)].map(([, ...found]) => found), [
    ["First &quot;words&quot; of a note", "Note", "20 Dec 2026, 10:00\u00a0UTC", "this"],
    ["A thread", "Thread", "20 Dec 2026, 10:00\u00a0UTC", "that"],
    ["Pinned words", "Note, version 1", "20 Dec 2026, 10:00\u00a0UTC", "once"],
  ]);
  assert.match(page, /preview\.js" defer/);
  assert.match(await site.read(`f/${ID.b}/index.html`), /<summary>Referenced in 1 note<\/summary>\n<ul>\n<li><a data-preview="See this, that/);
  assert.doesNotMatch((await site.item(ID.a)).content_html + await site.read("feed.xml"), /data-preview/);

  await site.write(ID.b, "state: withdrawn", "");
  await site.write(ID.a, "note: x", `See [this](${ME}f/${ID.b}/).`);
  await site.run();
  assert.match(await site.read(`f/${ID.a}/index.html`), /data-preview="This note was withdrawn"/);
  await assertConformant(site);
});

test("older posts move to further pages", async () => {
  const site = await blyg();
  for (let i = 0; i < 21; i++) await site.write(newId(), "", `Note ${i}`);
  await site.run();
  assert.match(await site.read("index.html"), /page\/2\/">Older posts/);
  assert.equal((await site.read("page/2/index.html")).match(/<article/g).length, 1);
});

test("post files", async () => {
  assert.throws(() => parsePost(ID.a, "---\npin: yes\n---\nx"), /not a possible value/);
  assert.throws(() => parsePost(ID.a, "---\nnetworks: myspace\n---\nx"), /not a possible value/);
  const post = parsePost(ID.a, "---\r\nkind: thread\r\nnote: a: b\r\n---\r\nText\r\n\r\n---\r\n");
  assert.deepEqual([post.kind, post.note, post.body], ["thread", "a: b", "Text\n\n---"]);
  assert.match(newId(), /^[0-7][0-9a-hjkmnp-tv-z]{25}$/);
  const site = await blyg({ origin: "ftp://x" });
  await assert.rejects(readSettings(site.folder), /origin/);
  const nameless = await blyg({ author: { name: "Me" } });
  await assert.rejects(readSettings(nameless.folder), /`id`/);
  assert.throws(() => parsePost(ID.a, "---\ntopics: cybernetics\n---\nx"), /not a possible value/);
});

test("text content and safe HTML", () => {
  assert.equal(textContent("<ul><li>a &amp;\n b<ul><li><b>c</b>d</li></ul></li></ul><!-- no --><style>x</style>e<br>f"), "a & b\ncd\ne\nf");
  assert.equal(sanitize('<p>a<b>c</p></div><svg><a href=x></svg><a href="/x" class="y blyg-partial">d', OTHER),
    '<p>a<b>c</b></p><a href="https://other.example/x" class="blyg-partial">d</a>');
  assert.equal(sanitize('<video src="a.mp4" controls autoplay onplay="x()"></video>', OTHER), '<video src="https://other.example/blyg/a.mp4" controls=""></video>');
  assert.equal(sanitize("<math><mi>x</mi></math> <img src='data:x'> a < b <x"), "<math><mi>x</mi></math> <img> a &lt; b &lt;x");
});

test("a photo loses its private data but not its direction", () => {
  const segment = (marker, body) => Buffer.concat([Buffer.from([0xff, marker, 0, body.length + 2]), body]);
  const exif = Buffer.from("457869660000" + "49492a0008000000" + "0200" + "12010300010000000600" + "0000" + "258804000100000026000000" + "00000000", "hex");
  const scan = Buffer.concat([segment(0xda, Buffer.from([1])), Buffer.from([5, 0xff, 0, 7, 0xff, 0xd0, 8])]);
  const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe1, exif), segment(0xed, Buffer.from("Sofia")), segment(0xdb, Buffer.from([9])),
    scan, segment(0xc4, Buffer.from([3])), scan, Buffer.from([0xff, 0xd9]), Buffer.from("a film")]);
  const clean = withoutPrivateData(photo, "jpg");
  assert.equal(clean.includes("Sofia"), false);
  assert.equal(clean.includes("a film"), false);
  assert.equal(clean.includes(Buffer.from([0x88, 0x25])) || clean.includes(Buffer.from([0x25, 0x88])), false);
  assert.equal(clean.readUInt16BE(30), 6);
  assert.deepEqual(clean.subarray(38), Buffer.concat([segment(0xdb, Buffer.from([9])), scan, segment(0xc4, Buffer.from([3])), scan, Buffer.from([0xff, 0xd9])]));
  assert.deepEqual(withoutPrivateData(clean, "jpg"), clean);
});

test("pictures of other kinds lose their private data too", () => {
  const le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const be = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const png = (name, data) => Buffer.concat([be(data.length), Buffer.from(name), data, be(0)]);
  const withText = Buffer.concat([PNG.subarray(0, 33), png("tEXt", Buffer.from("Comment\0Sofia")), png("eXIf", Buffer.from("Sofia")), PNG.subarray(33), Buffer.from("Sofia")]);
  assert.deepEqual(withoutPrivateData(withText, "png"), PNG);

  const webp = (...chunks) => {
    const body = Buffer.concat([Buffer.from("WEBP"), ...chunks.map(([name, data]) => Buffer.concat([Buffer.from(name), le(data.length), data, Buffer.alloc(data.length % 2)]))]);
    return Buffer.concat([Buffer.from("RIFF"), le(body.length), body]);
  };
  const features = (flags) => Buffer.from([flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const pixels = ["VP8L", Buffer.from([1, 2, 3])];
  assert.deepEqual(
    withoutPrivateData(webp(["VP8X", features(0x1c)], pixels, ["EXIF", Buffer.from("Sofia")], ["XMP ", Buffer.from("Sofia")]), "webp"),
    webp(["VP8X", features(0x10)], pixels),
  );

  const head = Buffer.from("GIF89a\x01\0\x01\0\0\0\0", "latin1");
  const frame = Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 1, 0x44, 0]);
  const comment = Buffer.from("!\xfe\x05Sofia\0", "latin1");
  assert.deepEqual(withoutPrivateData(Buffer.concat([head, comment, frame, Buffer.from(";Sofia")]), "gif"), Buffer.concat([head, frame, Buffer.from(";")]));
});

test("a picture that cannot be followed to its end is refused", async () => {
  const site = await blyg();
  for (const [type, bytes] of [["png", PNG.subarray(0, 50)], ["webp", Buffer.from("RIFF\xff\0\0\0WEBPVP8 ", "latin1")], ["gif", Buffer.from("GIF89a\x01\0\x01\0\0\0\0!", "latin1")], ["jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1])]]) {
    assert.throws(() => withoutPrivateData(bytes, type), RangeError, type);
  }
  await writeFile(path.join(site.folder, "pictures", "a.png"), PNG.subarray(0, 50));
  await site.write(ID.a, "", "![x](pictures/a.png)");
  const { problems, events } = await site.run();
  assert.equal(events.length, 0);
  assert.match(problems[0].message, /cannot be removed/);
});

test("a post can be found by its title or first words in Obsidian", async () => {
  const site = await blyg();
  const file = (name) => path.join(site.folder, "posts", name);
  const read = (name) => readFile(file(name), "utf8");
  const put = (name, text) => writeFile(file(name), text);
  await put("one.md", "---\nstate: publish\naliases:\n  - My own name\n---\n# Why [blygoth](https://example.org) | \"a tool\"?\n\nx");
  await put("two.md", "---\nstate: publish\n---\nSee [[one#Why blygoth|Why]] and [[posts/one|this]].");
  await put("hand.md", "---\nstate: publish\naliases: [mine]\n---\nBy hand");
  await put("draft.md", "---\nstate: draft\n---\nNot yet");
  await publish({ folder: site.folder, output: path.join(site.folder, "trial"), store: site.store, trial: true });
  assert.doesNotMatch(await read("two.md"), /aliases/);

  const { posts } = await site.run();
  const idOf = (name) => [...posts.values()].find((post) => post.name === name).id;
  assert.match(await read("one.md"), /\naliases:\n {2}- My own name\n {2}- "Why blygoth \\"a tool\\"\?"\n---\n# Why/);
  assert.match(await read("two.md"), /\naliases:\n {2}- "See Why and this"\n---\nSee/);
  assert.match(await read("hand.md"), /\naliases: \[mine\]\n---\n/);
  assert.equal(await read("draft.md"), "---\nstate: draft\n---\nNot yet");
  assert.deepEqual((await site.item(idOf("two"))).links.map(({ id }) => id), [idOf("one"), idOf("one")]);
  const before = await read("one.md");
  assert.deepEqual([(await site.run()).events.length, await read("one.md")], [0, before]);

  // Obsidian writes names without quotes. Only the one from blygoth follows the title.
  await put("one.md", before.replace(/"Why.*"\n/, "'Why blygoth \"a tool\"?'\n").replace(/# Why.*/, "# Another title"));
  assert.deepEqual((await site.run()).events.map(({ version }) => version), [2]);
  assert.match(await read("one.md"), /\naliases:\n {2}- My own name\n {2}- "Another title"\n---\n/);

  await put("two.md", (await read("two.md")).replace("state: publish", "state: withdrawn"));
  await site.run();
  assert.doesNotMatch(await read("two.md"), /aliases/);
});

test("the subtitle can have several lines, and the first describes the blyg", async () => {
  const site = await blyg({ subtitle: ["Notes by [me](https://me.example/)", "Essays at [A & B](https://ab.example/)"] });
  await site.write(ID.a, "", "One");
  await site.run();
  const home = await site.read("index.html");
  assert.ok(home.includes('<p class="author-bio">Notes by <a href="https://me.example/">me</a><br>\nEssays at <a href="https://ab.example/">A &amp; B</a></p>'));
  assert.ok(home.includes('<meta name="description" content="Notes by me">'));
  assert.match(await site.read("feed.xml"), /<description>Notes by me<\/description>/);
});

test("a blyg has a favicon only if its author chose one", async () => {
  const site = await blyg({ favicon: "my icon.png" });
  await site.write(ID.a, "", "One");
  await assert.rejects(site.run(), /no file “my icon\.png” in the folder pictures/);
  await writeFile(path.join(site.folder, "pictures/my icon.png"), PNG);
  await site.run();
  assert.ok((await readFile(path.join(site.output, "favicon.png"))).equals(PNG));
  assert.match(await site.read("index.html"), /<link rel="icon" href="\.\/favicon\.png">/);
  assert.match(await site.read(`f/${ID.a}/index.html`), /<link rel="icon" href="\.\.\/\.\.\/favicon\.png">/);

  const file = path.join(site.folder, "settings.json");
  const { favicon, ...others } = JSON.parse(await readFile(file, "utf8"));
  await writeFile(file, JSON.stringify(others));
  await site.run();
  assert.ok(!existsSync(path.join(site.output, "favicon.png")));
  assert.doesNotMatch(await site.read("index.html"), /rel="icon"/);
  await assert.rejects((await blyg({ favicon: "../icon.svg" })).run(), /`favicon` must be the name/);
});

test("dates have a time, in the time zone of the settings", async () => {
  const site = await blyg({ timezone: "Europe/Paris" });
  await writeFile(path.join(site.folder, "posts", "one.md"), "---\nstate: publish\n---\nOne");
  await site.run();
  assert.match(await site.read("index.html"), /<time datetime="[^"]+" data-local>20 Dec 2026, 11:00\u00a0CET<\/time>/);
  assert.match(await site.read("index.html"), /<script src="\.\/times\.js" defer>/);
  const wrong = await blyg({ timezone: "Paris" });
  await assert.rejects(wrong.run(), /`timezone` must be a name such as/);
});

test("lists who responded to a post, only on its page and only when switched on", async () => {
  const from = (id, relation, more = {}) => ({
    target: ID.a, relation, class: "response", status: "verified", at: `2026-12-2${id}T10:00:00.000Z`, ...more,
    source: { origin: OTHER, id: ID.c, version: 1, page: `${OTHER}f/${id}/`, author: { name: `<b>N${id}</b>\u202e` }, ...more.source },
  });
  const mentions = {
    2: from(2, "transclusion"), 1: from(1, "stub", { quotes: true }), 3: from(3, "stub", { hidden: true }), 4: from(4, "stub", { status: "gone" }),
    5: from(5, "link", { class: "notice" }), 6: from(6, "stub", { source: { page: "https://evil.example/" } }),
    7: from(7, "stub", { target: ID.b, source: { author: null } }), 8: from(8, "stub", { class: "notice" }),
  };
  const seen = {};
  for (const responses of [true, false]) {
    const site = await blyg({ responses });
    await site.store.write("mentions", { mentions });
    await site.write(ID.a, "", "# A thread\n\nOpening.");
    await site.write(ID.b, `thread: ${ID.a}`, "A note.");
    await site.write(ID.d, "", `See this:\n\n![[${ID.a}]]`);
    assert.deepEqual((await site.run()).problems, []);
    const { page } = await site.item(ID.a);
    seen[responses] = { page: await site.read(`${page}index.html`), rest: await Promise.all(["index.html", "feed.xml", "items/index.json", "posts.jsonld"].map(site.read)), item: await site.item(ID.a), note: await site.read(`f/${ID.b}/index.html`) };
    await assertConformant(site);
  }
  const { page, rest, item, note } = seen.true;
  const lines = [...page.matchAll(/<li[^>]*>(.*?) · <time/g)].map(([, line]) => line);
  assert.deepEqual(lines, [
    `<a href="${OTHER}f/1/">Quoted</a> by <a href="${OTHER}"><bdi>&lt;b&gt;N1&lt;/b&gt;</bdi></a>`,
    `<a href="${OTHER}f/2/">Quoted</a> by <a href="${OTHER}"><bdi>&lt;b&gt;N2&lt;/b&gt;</bdi></a>`,
  ]);
  // A response to a note stands under it.
  const underNote = page.slice(page.indexOf(`id="note-${ID.b}"`), page.indexOf("</blockquote>"));
  assert.ok(underNote.includes(`<a href="${OTHER}f/7/">Mentioned</a> by <a href="${OTHER}">other.example</a>`));
  // The thread is not said to quote its own note.
  assert.ok(note.includes(`${OTHER}f/7/`) && !note.includes("Referenced"));
  for (const { page: shown } of [seen.true, seen.false]) assert.match(shown, /<summary>Referenced in 1 thread<\/summary>\n<ul>\n<li><a [^>]*>See this: A thread Opening\. A note\.<\/a><small>Thread, /);
  assert.ok(!seen.false.page.includes('class="responses"'));
  assert.ok(!rest.join("").includes("other.example"));
  // The front page only counts them; own posts and what is hidden do not count.
  assert.ok(rest[0].includes(` · <a href="${ME}t/${ID.a}/#first-quoted">quoted twice</a> · <a href="${ME}t/${ID.a}/#first-mentioned">mentioned once</a><br>Latest added`));
  assert.ok(!rest.slice(1).join("").includes("quoted twice") && !seen.false.rest.join("").includes("quoted twice"));
  assert.ok(page.includes(`<li id="first-quoted"><a href="${OTHER}f/1/">`) && page.includes(`<p class="provenance" id="first-mentioned"><a href="${OTHER}f/7/">`));
  assert.deepEqual(item.content_html, seen.false.item.content_html);
  await assert.rejects(readSettings((await blyg({ responses: "yes" })).folder), /true or false/);
});

test("a response to a thread stays under what the thread was then", async () => {
  const site = await blyg({ responses: true });
  const quoting = (n, targetVersion) => [n, {
    target: ID.a, relation: "transclusion", quotes: true, targetVersion, class: "response", status: "verified", at: `2026-12-2${n}T10:00:00.000Z`,
    source: { origin: OTHER, id: ID.c, version: 1, page: `${OTHER}f/${n}/`, author: { name: `N${n}` } },
  }];
  await site.store.write("mentions", { mentions: Object.fromEntries([quoting(1, 1), quoting(2, 2), quoting(3, 3), quoting(4, 99)]) });
  await site.write(ID.a, "", "# A thread\n\nOpening.");
  const order = async () => {
    await site.run();
    const page = await site.read(`t/${ID.a}/index.html`);
    return [...page.matchAll(/<p>(Opening|First|Second)|by <a[^>]*><bdi>(N\d)|<h2>(Responses)/g)].map(([, a, b, c]) => a ?? b ?? c);
  };
  assert.deepEqual(await order(), ["Opening", "Responses", "N1", "N2", "N3", "N4"]);
  await site.write(ID.b, `thread: ${ID.a}`, "First");
  assert.deepEqual(await order(), ["Opening", "N1", "First", "Responses", "N2", "N3", "N4"]);
  await site.write(ID.d, `thread: ${ID.a}`, "Second");
  assert.deepEqual(await order(), ["Opening", "N1", "First", "N2", "Second", "Responses", "N3", "N4"]);
  assert.ok(!(await site.read("index.html")).includes("N1"));
  await assertConformant(site);
});

test("a post that quotes both a thread and its note counts once, also under a note without a thread", async () => {
  const site = await blyg({ responses: true });
  const from = (target, page, more = {}) => ({
    target, relation: "transclusion", quotes: true, targetVersion: 1, class: "response", status: "verified", at: "2026-12-21T10:00:00.000Z",
    source: { origin: OTHER, id: ID.c, version: 1, page: `${OTHER}f/${page}/`, author: null }, ...more,
  });
  await site.store.write("mentions", { mentions: {
    1: from(ID.a, 1), 2: from(ID.b, 1), 3: from(ID.b, 2, { relation: "stub", quotes: false }), 4: from(ID.a, 2), 5: from(ID.d, 3), 6: from(ID.d, 4), 7: from(ID.d, 5),
  } });
  await site.write(ID.a, "", "# A thread\n\nOpening.");
  await site.write(ID.b, `thread: ${ID.a}`, "A note.");
  await site.write(ID.d, "", "Alone.");
  await site.run();
  const front = await site.read("index.html");
  assert.deepEqual([...front.matchAll(/#first-\w+">([^<]+)</g)].map(([, words]) => words).sort(), ["quoted 3 times", "quoted twice"]);
});

// Gaps for AI

const [ONE, TWO, POST, NOTE] = ["1", "2", "3", "4"].map((n) => n.repeat(26));
const gap = (answer = "") => `# RSS today\n\nBefore.\n\n[TK]\nSum up [[${ONE}]] and [[${TWO}|two]] secretly\n${answer}[/TK]\n\nAfter.`;
const FILLED = gap("[= claude-opus-5-6, 2026-12-22T12:00:00Z]\nIt **sums** up.\n\n- a\n- b\n");

async function withSources() {
  const site = await blyg();
  await site.write(ONE, "", "Feeds need no server");
  await site.write(TWO, "", "Feeds are old");
  await site.run();
  return site;
}

test("a gap is not published until it is filled, and what was asked for never is", async () => {
  const site = await withSources();
  await site.write(POST, "", gap());
  const waiting = await site.run();
  assert.match(waiting.problems[0].message, /A gap is not filled yet: “Sum up/);

  await site.write(POST, "", FILLED);
  assert.deepEqual((await site.run()).problems, []);
  const item = await site.item(POST);
  assert.equal(item.content_md, "# RSS today\n\nBefore.\n\nIt **sums** up.\n\n- a\n- b\n\nAfter.");
  assert.match(item.content_html, /<div class="blyg-tk-gen">\n<p>It <strong>sums<\/strong> up\.<\/p>\n<ul>[\s\S]*<\/ul>\n<\/div>\n<p>After/);
  assert.deepEqual(item.generated, [{ sources: [{ id: ONE, version: 1 }, { id: TWO, version: 1 }], model: "claude-opus-5-6", at: "2026-12-22T12:00:00Z" }]);
  const page = await site.read(`t/${POST}/index.html`);
  assert.match(page, /<meta property="og:description" content="Before\. After\.">/, "a preview has only the author's own text");
  assert.match(page, /Written with AI from <a [^>]*>Feeds need no server<\/a> and <a [^>]*>Feeds are old<\/a>, as stated by the author/);
  for (const name of [`t/${POST}/index.html`, "index.html", "feed.xml", `items/${POST}.json`]) {
    const text = await site.read(name);
    assert.ok(!/secretly|\[TK\]|\uE004|\uE005/.test(text), name);
    assert.equal(text.includes("Written with AI"), !name.endsWith(".json"), name);
  }
  await assertConformant(site);
});

test("the web pages that a passage draws on are named", async () => {
  const site = await withSources();
  const own = (await site.item(TWO)).page;
  const page = "https://history.example/rss?a=1&b=2";
  const filled = (pages) => `[TK]Look up [[${ONE}]][= claude-opus-5-6, 2026-12-22T12:00:00Z${pages}]Found.[/TK]`;
  await site.write(NOTE, "", filled(`, ${page}, ${new URL(own, ME).href}, ${page}`));
  assert.deepEqual((await site.run()).problems, []);
  assert.deepEqual((await site.item(NOTE)).generated[0].sources, [
    { id: ONE, version: 1 }, { id: TWO, version: 1 },
    { url: page, cited: { source: "history.example", url: page, retrieved: "2026-12-22T12:00:00Z" } },
  ]);
  assert.match(await site.read(`f/${NOTE}/index.html`), / and <a href="https:\/\/history\.example\/rss\?a=1&amp;b=2">history\.example<\/a>, as stated/);
  assert.equal((await site.run()).warnings.length, 0);
  assert.equal((await site.item(NOTE)).version, 1);
  await assertConformant(site);
  await site.write(NOTE, "", filled(", some page"));
  assert.match((await site.run()).problems[0].message, /only the web pages it read/);
});

test("a source that changes later is reported, and the version it had stays on record", async () => {
  const site = await withSources();
  await site.write(POST, "", FILLED);
  await site.run();
  await site.write(ONE, "", "Feeds need no server at all");
  const run = await site.run();
  assert.match(run.warnings.map(({ message }) => message).join(), /“Feeds need no server at all” was changed after AI wrote about it/);
  assert.equal((await site.item(POST)).version, 1);
  // Written again after the change.
  await site.write(POST, "", FILLED.replace("2026-12-22", "2026-12-27").replace("sums", "adds"));
  await site.run();
  const { generated, version } = await site.item(POST);
  assert.equal(version, 2);
  assert.deepEqual(generated[0].sources, [{ id: ONE, version: 2 }, { id: TWO, version: 1 }]);
  assert.deepEqual((await site.run()).warnings, []);
});

test("a note with a passage keeps its label inside a thread and in a pinned version", async () => {
  const site = await withSources();
  await site.write(POST, "", "# A thread\n\nOpening");
  await site.write(NOTE, `thread: ${POST}\npin: now`, `[TK]Sum up [[${ONE}]][= claude-opus-5-6, 2026-12-22T12:00:00Z]Summed up.[/TK]`);
  await site.run();
  assert.equal((await site.read(`t/${POST}/index.html`)).match(/Written with AI from <a [^>]*>Feeds need no server/g).length, 1);
  assert.match(await site.read(`f/${NOTE}/v1/index.html`), /Written with AI from/);
  assert.equal((await site.item(`${NOTE}/v1`)).generated.length, 1);
  await assertConformant(site);
});

test("marks that cannot be read say what to do", async () => {
  assert.throws(() => fillGaps(`[TK]a[=]![[${ONE}]][/TK]`), /cannot be inside/);
  assert.throws(() => fillGaps("[TK]a[= x, yesterday]b[/TK]"), /should name the AI model/);
  const shown = "```\n[TK]a[/TK]\n```";
  assert.deepEqual(fillGaps(shown), { text: shown, passages: [] });
  assert.equal(withoutPlaces(fillGaps("a\n[TK]b[=]c[/TK]\n\n    code").text), "a\n\nc\n\n    code");
  const site = await withSources();
  await site.write(POST, "", "# T\n\n[TK]a[=]\n```\nopen\n[/TK]\n\nAfter");
  await site.write(NOTE, "", "A [TK]gap[=]in[/TK] a line");
  assert.deepEqual((await site.run()).problems.map(({ message }) => /around the whole|\[TK\] mark in it/.test(message)), [true, true]);
});

test("a passage in someone else's quoted post has a label without sources", () => {
  const html = `<blockquote class="blyg-transclusion" data-blyg-id="${ONE}" data-blyg-version="1" data-blyg-origin="https://other.example/">\n<div class="blyg-tk-gen">\n<p>x</p>\n</div>\n</blockquote>`;
  assert.match(labeller(new Map())(html), /<p class="ai-label">Written with AI, as stated by the author<\/p>\n<p>x<\/p>/);
});

/** A PNG of 2 by 3 pixels, from the bytes of its rows. */
function drawing(depth, colour, rows, { more = [], interlaced = 0, filter = 0 } = {}) {
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), Buffer.from(data)]);
    const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(body.length - 4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const lines = Buffer.from(rows.flatMap((row) => [filter, ...[row].flat()]));
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", [0, 0, 0, 2, 0, 0, 0, 3, depth, colour, 0, 0, interlaced]),
    ...more.map(([name, data]) => chunk(name, data)), chunk("IDAT", deflateSync(lines)), chunk("IEND", [])]);
}

test("a drawing in ink can be told from other pictures by its address", async () => {
  const site = await blyg();
  const ink = drawing(4, 0, [0xff, 0xf0, 0xff]);
  await writeFile(path.join(site.folder, "pictures", "flow.png"), ink);
  await writeFile(path.join(site.folder, "pictures", "dot.png"), PNG);
  await site.write(ID.a, "", "![dot](../pictures/dot.png)\n\n[TK]\nDraw the flow\n[= claude-opus-5-6, 2026-12-22T12:00:00Z]\n![A post goes to the blyg](../pictures/flow.png)\n[/TK]");
  assert.deepEqual((await site.run()).problems, []);
  const { media: [dot, flow] } = await site.item(ID.a);
  assert.match(dot.url, /^media\/[0-9a-f]{24}\.png$/);
  assert.match(flow.url, /^media\/[0-9a-f]{24}-ink\.png$/);
  assert.deepEqual([flow.mime, await readFile(path.join(site.output, flow.url))], ["image/png", ink]);
  // The label is for text by AI, not for a drawing.
  assert.equal("generated" in await site.item(ID.a), false);
  const page = await site.read(`f/${ID.a}/index.html`);
  assert.match(page, /<p><img src="[^"]+-ink\.png"/);
  assert.doesNotMatch(page, /blyg-tk-gen|ai-label|Draw the flow/);
  assert.equal(fillGaps("[TK]a[=]![x](../pictures/x.png)\nand words[/TK]").passages.length, 1);
  await assertConformant(site);
});

test("a drawing in ink is known by what it shows, however a program saved it", async () => {
  const site = await blyg();
  const isInk = async (bytes) => {
    await writeFile(path.join(site.folder, "pictures", "x.png"), bytes);
    return [...(await placePictures("![x](../pictures/x.png)", site.folder)).files.keys()][0].endsWith("-ink.png");
  };
  const [W, K, R] = [[255, 255, 255], [17, 17, 17], [255, 0, 0]];
  const list = (...colours) => ({ more: [["PLTE", colours.flat()]] });
  // White paper with one dark pixel, in every way of storing it.
  for (const [way, bytes] of Object.entries({
    "16 greys": drawing(4, 0, [0xff, 0xf0, 0xff]),
    "256 greys": drawing(8, 0, [[255, 255], [255, 0], [255, 255]]),
    "65536 greys": drawing(16, 0, [[255, 255, 255, 255], [255, 255, 0, 0], [255, 255, 255, 255]]),
    "a list of colours": drawing(4, 3, [0x00, 0x01, 0x00], list(W, K)),
    "full colours": drawing(8, 2, [[...W, ...W], [...W, ...K], [...W, ...W]]),
    "full colours, rows as differences": drawing(8, 2, [[...W, 0, 0, 0], [...W, 18, 18, 18], [...W, 0, 0, 0]], { filter: 1 }),
    "see-through paper": drawing(8, 6, [Array(8).fill(0), [0, 0, 0, 0, ...K, 255], Array(8).fill(0)]),
    "see-through paper in a list": drawing(4, 3, [0x00, 0x01, 0x00], { more: [["PLTE", [...K, ...K]], ["tRNS", [0, 255]]] }),
    "interlaced": drawing(8, 0, [255, 255, 255, 255, [255, 0]], { interlaced: 1 }),
  })) assert.equal(await isInk(bytes), true, way);
  for (const [what, bytes] of Object.entries({
    "a colour": drawing(4, 3, [0x00, 0x01, 0x00], list(W, R)),
    "a dark picture": drawing(8, 0, [[0, 0], [0, 255], [0, 0]]),
    "white on nothing": drawing(8, 6, [Array(8).fill(0), [0, 0, 0, 0, ...W, 255], Array(8).fill(0)]),
    "nothing dark": drawing(8, 0, [[255, 255], [255, 200], [255, 255]]),
  })) assert.equal(await isInk(bytes), false, what);
});
