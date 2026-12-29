import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { slugOf } from "../src/publish/hoppers.js";
import { publish } from "../src/publish/publish.js";
import { annotations, summary } from "../src/publish/report.js";
import { parsePost } from "../src/publish/sources.js";
import { resolve } from "../src/reader/resolve.js";
import { createStore } from "../src/store.js";
import { ID, ME, fakeWeb } from "./helpers.js";

const DAY = 86_400_000;

async function blyg() {
  const folder = await mkdtemp(path.join(tmpdir(), "blygoth-"));
  const output = path.join(folder, "site");
  const store = createStore(path.join(folder, "data"));
  for (const name of ["posts", "pictures"]) await mkdir(path.join(folder, name));
  await writeFile(path.join(folder, "settings.json"), JSON.stringify({ origin: ME, title: "My blyg", author: { name: "Me", id: `${ME}#me` } }));
  let now = Date.parse("2026-12-20T10:00:00Z") - DAY;
  return {
    folder, output,
    read: (name) => readFile(path.join(output, name), "utf8"),
    has: (name) => existsSync(path.join(output, name)),
    write: (id, head, body = "Words.") => writeFile(path.join(folder, "posts", `${id}.md`), `---\nstate: publish\n${head}\n---\n${body}\n`),
    async hopper(name, text) {
      await mkdir(path.join(folder, "hoppers"), { recursive: true });
      await writeFile(path.join(folder, "hoppers", `${name}.md`), text);
    },
    files: () => readdir(path.join(folder, "hoppers")).catch(() => []),
    run: (options) => publish({ folder, output, store, now: now += DAY, ...options }),
  };
}

/** Everything that is online, as one text. */
async function online(site) {
  const names = await readdir(site.output, { recursive: true, withFileTypes: true });
  return (await Promise.all(names.filter((entry) => entry.isFile() && /\.(?:html|json|xml|jsonld)$/.test(entry.name))
    .map((entry) => readFile(path.join(entry.parentPath, entry.name), "utf8")))).join("\n");
}

test("the names of hoppers are read however they are written", () => {
  const names = (line) => parsePost(null, `---\n${line}\n---\nx`).hoppers;
  assert.deepEqual(names("hoppers: Decision making, Blygger"), ["Decision making", "Blygger"]);
  assert.deepEqual(names('hoppers: ["Decision making", Blygger]'), ["Decision making", "Blygger"]);
  assert.deepEqual(names('hoppers:\n  - Risk, trust\n  - "[[Blygger]]"\n  - blygger'), ["Risk, trust", "Blygger"]);
  assert.deepEqual(names("hoppers:"), []);
  assert.throws(() => names("hoppers: ???"), /at most 80 characters/);
  assert.deepEqual(parsePost(null, "---\nnetworks:\n  - bluesky\n  - mastodon\nthread:\n  - some title\n---\nx").networks, ["bluesky", "mastodon"]);
  assert.equal(parsePost(null, "---\nthread:\n  - some title\n---\nx").thread, "some title");
  assert.equal(slugOf("Вземане на решения!"), "вземане-на-решения");
});

test("a hopper is private until its file says otherwise, and nothing online names it before", async () => {
  const site = await blyg();
  await site.write(ID.a, "hoppers: Secret plans");
  await site.write(ID.b, "state: draft\nhoppers: Only a draft");
  const result = await site.run();
  assert.deepEqual(result.newHoppers, ["Secret plans"]);
  assert.match(summary(result), /### New hoppers\n\n- \*\*Secret plans\*\*: private/);
  assert.deepEqual(await site.files(), ["Secret plans.md"]);
  assert.equal(await readFile(path.join(site.folder, "hoppers/Secret plans.md"), "utf8"), "---\nstate: private\n---\n");
  assert.doesNotMatch(await online(site), /hopper|secret/i);

  await site.hopper("Secret plans", "---\nstate: public\n---\nWhat *this* is about.\n");
  assert.deepEqual((await site.run()).events, []); // no new version of any post
  assert.deepEqual(JSON.parse(await site.read("blyg.json")).hoppers, [{ title: "Secret plans", page: "h/secret-plans/", feed: "h/secret-plans/feed.xml" }]);
  assert.match(await site.read("h/secret-plans/index.html"), /<h1>Secret plans<\/h1>\n<div class="hopper-about"><p>What <em>this<\/em> is about\.<\/p><\/div>\n<p>1 post · /);
  assert.match(await site.read(`f/${ID.a}/index.html`), /In the hopper <a href="[^"]*h\/secret-plans\/">Secret plans<\/a>/);
  assert.doesNotMatch(await site.read(`items/${ID.a}.json`) + await site.read("feed.xml"), /hopper|secret/i);
  // It joined on the first run, although nobody could see it.
  assert.match(await site.read("h/secret-plans/feed.xml"), /<pubDate>Sun, 20 Dec 2026/);

  await site.hopper("Secret plans", "---\nstate: private\n---\n");
  await site.run();
  assert.equal(site.has("h/secret-plans"), false);
  assert.doesNotMatch(await online(site), /hopper|secret/i);
});

test("a hopper lists its posts by when they joined, and its feed keeps to the protocol", async () => {
  const site = await blyg();
  await site.hopper("Making", "---\nstate: public\n---\n");
  await site.write(ID.a, "hoppers: making");
  await site.write(ID.b, "", "# A thread\n\nIt opens.");
  await site.write(ID.c, `thread: ${ID.b}\nhoppers: Making`, "A note <in> it");
  await site.run();
  await site.write(ID.d, "", "Later");
  await site.run();
  await site.write(ID.b, "hoppers: Making\nkeep at top: yes", "# A thread\n\nIt opens.");
  await site.run();
  const feed = await site.read("h/making/feed.xml");
  assert.deepEqual([...feed.matchAll(/hopper:making:[^<]*:(\w+)</g)].map(([, id]) => id), [ID.b, ID.c, ID.a]);
  assert.doesNotMatch(feed, /blyg:|xmlns:blyg/);
  const page = await site.read("h/making/index.html");
  assert.match(page, /3 posts/);
  assert.match(page, new RegExp(`From the thread <a href="[^"]*t/${ID.b}/#note-${ID.c}">A thread</a>`));
  assert.doesNotMatch(page, /Kept at top|In the hopper/);

  const web = fakeWeb({ [`${ME}blyg.json`]: await site.read("blyg.json"), [`${ME}h/making/`]: page });
  const found = await resolve(`${ME}h/making/`, web);
  assert.deepEqual([found.type, found.feedUrl, found.title], ["hopper", `${ME}h/making/feed.xml`, "Making"]);

  // A draft again: online nothing changes. Withdrawn: it leaves.
  await site.write(ID.a, "state: draft\nhoppers:");
  await rm(path.join(site.folder, "posts", `${ID.c}.md`));
  await site.write(ID.b, "state: withdrawn\nhoppers: Making", "# A thread\n\nIt opens.");
  await site.run();
  const after = await site.read("h/making/feed.xml");
  assert.deepEqual([...after.matchAll(/hopper:making:[^<]*:(\w+)</g)].map(([, id]) => id), [ID.c, ID.a]);
  assert.equal((await site.run()).written, 0);
});

test("the front page names the hoppers when at least three are public", async () => {
  const site = await blyg();
  await site.write(ID.a, "hoppers: One, Two, Three");
  for (const name of ["One", "Two"]) await site.hopper(name, "---\nstate: public\n---\n");
  await site.run();
  assert.doesNotMatch(await site.read("index.html"), /class="hoppers"/);
  assert.match(await site.read("index.html"), /In the hoppers <a [^>]*>One<\/a> and <a [^>]*>Two</);
  await site.hopper("Three", "---\nstate: public\n---\n");
  await site.run();
  assert.match(await site.read("index.html"), /<nav class="hoppers">Hoppers: <a [^>]*>One<\/a> · <a [^>]*>Three<\/a> · <a [^>]*>Two<\/a><\/nav>/);
});

test("a misspelt hopper leaves nothing behind, and what the author wrote stays", async () => {
  const site = await blyg();
  await site.write(ID.a, "hoppers: Desicions, Risk: a list");
  await site.run({ trial: true });
  assert.deepEqual(await site.files(), []);
  await site.run();
  assert.deepEqual((await site.files()).sort(), ["Desicions.md", "Risk a list.md"]);
  assert.match(await readFile(path.join(site.folder, "hoppers/Risk a list.md"), "utf8"), /^title: Risk: a list$/m);
  await site.hopper("Kept", "---\nstate: private\n---\nIdeas\n");
  await site.write(ID.a, "hoppers: Decisions");
  assert.deepEqual((await site.run()).newHoppers, ["Decisions"]);
  assert.deepEqual((await site.files()).sort(), ["Decisions.md", "Kept.md"]);
});

test("a mistake in a hopper's file changes nothing about who can see it", async () => {
  const site = await blyg();
  await site.write(ID.a, "hoppers: One, Two");
  await site.hopper("One", "---\nstate: public\n---\n");
  await site.run();
  await site.hopper("One", "---\nstate: pubic\n---\n");
  await site.hopper("Two", "---\nstate: pubic\n---\n");
  const result = await site.run();
  assert.deepEqual([site.has("h/one"), site.has("h/two")], [true, false]);
  assert.match(annotations(result)[0], /^::error file=hoppers\/One\.md::.*Write private or public/);
});
