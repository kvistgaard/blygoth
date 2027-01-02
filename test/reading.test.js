import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { checkApproval } from "../src/publish/approval.js";
import { publish } from "../src/publish/publish.js";
import { parsePost, readSettings } from "../src/publish/sources.js";
import { partsOf, withSetting } from "../src/publish/post.js";
import { blobHash, receive } from "../src/publish/receive.js";
import { changeSaved, readSaved, refreshSaved } from "../src/reader/saved.js";
import { challengeOf, challengeOfDevice } from "../src/publish/note.js";
import { heldItems } from "../src/publish/items.js";
import { checkAll, follow, unfollow, writeTimeline } from "../src/reader/sync.js";
import { createStore } from "../src/store.js";
import { ID, ME, OTHER, fakeWeb, makeItem, publish as onWeb, tempStore } from "./helpers.js";

const REPOSITORY = "me/my-blyg";
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", png: "image/png", webmanifest: "application/manifest+json" };

async function folderWith(settings) {
  const folder = await mkdtemp(path.join(tmpdir(), "blygoth-"));
  await mkdir(path.join(folder, "posts"));
  await writeFile(path.join(folder, "settings.json"), JSON.stringify({
    origin: ME, title: "My blyg", author: { name: "Me", url: ME, id: "https://me.example/#me" }, ...settings,
  }));
  await writeFile(path.join(folder, "posts/first.md"), "---\nstate: publish\n---\nHello\n");
  return folder;
}
async function site(settings) {
  const folder = await folderWith(settings);
  const output = path.join(folder, "site");
  const run = () => publish({ folder, output, store: createStore(path.join(folder, "data")) });
  await run();
  return { folder, output, run };
}

test("publishes the reading page only where it is asked for, and takes it away again", async () => {
  const { folder, output, run } = await site({ reading_page: REPOSITORY });
  const page = await readFile(path.join(output, "read/index.html"), "utf8");
  assert.match(page, /data-repository="me\/my-blyg"/);
  assert.match(page, /script-src 'self';/);
  // The parts of one version only go together.
  const [, version] = /data-version="(\w+)"/.exec(page);
  for (const name of ["read.js", "write.js", "editor.js", "library.js", "markdown.js"]) {
    const imports = (await readFile(path.join(output, "read", name), "utf8")).match(/^(?:import .*|\} )from .*|import\("\.[^)]*\)/gm);
    assert.ok(imports.length && imports.every((line) => line.includes(`.js?v=${version}"`)), `${name}: ${imports}`);
  }
  assert.equal(JSON.parse(await readFile(path.join(output, "read/app.webmanifest"), "utf8")).share_target.method, "GET");
  const settings = JSON.parse(await readFile(path.join(folder, "settings.json"), "utf8"));
  delete settings.reading_page;
  await writeFile(path.join(folder, "settings.json"), JSON.stringify(settings));
  await run();
  assert.equal(existsSync(path.join(output, "read")), false);
});

test("refuses a reading page without a proper repository", async () => {
  await assert.rejects(readSettings(await folderWith({ reading_page: true })), /reading_page/);
  await assert.rejects(readSettings(await folderWith({ writing_toolbar: "no" })), /writing_toolbar/);
});

test("the timeline says what is followed and how each post opens", async () => {
  const long = `<div class="blyg-tk-gen"><h1>A title</h1><p>${"Some words. ".repeat(300)}</p></div>`;
  const web = fakeWeb();
  onWeb(web, OTHER, [makeItem(ID.a), makeItem(ID.b, { content_html: long })]);
  const store = await tempStore();
  await follow(OTHER, { store, fetchUrl: web });
  await checkAll({ store, fetchUrl: web });
  const entries = await writeTimeline({ store });
  const [short, cut] = [ID.a, ID.b].map((id) => entries.find((entry) => entry.id === id));
  assert.equal(short.html, `<p>Text of ${ID.a}</p>`);
  assert.equal(cut.title, "A title");
  assert.match(cut.text, /^Some words\..*…$/);
  assert.equal(cut.html, undefined);
  const { following } = await store.read("timeline");
  assert.deepEqual(following.map(({ title, address, problem }) => ({ title, address, problem })), [{ title: "Other blyg", address: OTHER, problem: null }]);
});

test("a site that writes seldom keeps its last posts in the timeline", async () => {
  const web = fakeWeb();
  const rare = "https://rare.example/";
  onWeb(web, OTHER, [makeItem(ID.a), makeItem(ID.b)]);
  onWeb(web, rare, [ID.c, ID.d].map((id, day) => makeItem(id, { origin: rare, published: `2020-01-0${day + 1}T00:00:00Z`, updated: `2020-01-0${day + 1}T00:00:00Z` })));
  const store = await tempStore();
  for (const origin of [OTHER, rare]) await follow(origin, { store, fetchUrl: web });
  await checkAll({ store, fetchUrl: web });
  const ids = (await writeTimeline({ store, limit: 1, ofEach: 1 })).map(({ id }) => id);
  assert.equal(ids.length, 2);
  assert.equal(ids[1], ID.d);
});

test("saved posts stay after unfollowing, follow changes, and go when withdrawn", async () => {
  const web = fakeWeb();
  onWeb(web, OTHER, [makeItem(ID.a), makeItem(ID.b), makeItem(ID.c)]);
  const store = await tempStore();
  const { key } = await follow(OTHER, { store, fetchUrl: web });
  await checkAll({ store, fetchUrl: web });
  const [a, b, c] = [ID.a, ID.b, ID.c].map((id) => `${key}/${id}`);
  await assert.rejects(changeSaved({ store, save: ["../posts/x"] }), /does not name a post/);
  assert.deepEqual(await changeSaved({ store, save: [a, b, c, `${key}/${ID.d}`] }), [`${key}/${ID.d}`]);
  await changeSaved({ store, save: [a], remove: [c] });
  const ids = async () => (await readSaved(store)).map(({ id }) => id);
  assert.deepEqual(await ids(), [ID.b, ID.a]);
  assert.equal(await store.read(`saved/${c}`), null);

  onWeb(web, OTHER, [
    makeItem(ID.a, { version: 2, content_md: "Newer" }),
    makeItem(ID.b, { version: 2, kind: "withdrawn", content_md: "", content_html: "" }), makeItem(ID.c),
  ]);
  await checkAll({ store, fetchUrl: web });
  await refreshSaved({ store, fetchUrl: web });
  assert.deepEqual((await readSaved(store)).map(({ id, html }) => [id, html]), [[ID.a, "<p>Newer</p>"]]);
  assert.equal(await store.read(`saved/${b}`), null);

  await unfollow(key, { store });
  await refreshSaved({ store, fetchUrl: web });
  assert.deepEqual(await ids(), [ID.a]);
  // It can still be quoted.
  assert.deepEqual((await heldItems(store)).get(ID.a).map(({ version, source }) => [version, source]), [[2, "Other blyg"]]);

  // Its author is still asked, once a day, and no answer changes nothing.
  const day = 24 * 60 * 60 * 1000;
  const address = `${OTHER}items/${ID.a}.json`;
  delete web.pages[address];
  await refreshSaved({ store, fetchUrl: web, now: Date.now() + day });
  assert.deepEqual(await ids(), [ID.a]);
  web.pages[address] = JSON.stringify(makeItem(ID.a, { version: 3, kind: "withdrawn", content_md: "", content_html: "" }));
  await refreshSaved({ store, fetchUrl: web, now: Date.now() + day });
  assert.deepEqual(await ids(), [ID.a]);
  await refreshSaved({ store, fetchUrl: web, now: Date.now() + 3 * day });
  assert.deepEqual(await ids(), []);
  assert.equal(await store.read(`saved/${a}`), null);
});

test("a saved post is looked for where its blyg keeps its documents", async () => {
  const web = fakeWeb();
  const item = makeItem(ID.a, { page: undefined });
  onWeb(web, OTHER, [item], { manifest: { item: "api/{id}" } });
  web.pages[`${OTHER}api/${ID.a}`] = JSON.stringify(item);
  const store = await tempStore();
  const { key } = await follow(OTHER, { store, fetchUrl: web });
  await checkAll({ store, fetchUrl: web });
  const page = async () => (await heldItems(store)).get(ID.a)[0].page;
  assert.equal(await page(), `${OTHER}api/${ID.a}`);
  await changeSaved({ store, save: [`${key}/${ID.a}`] });
  await unfollow(key, { store });
  assert.equal(await page(), `${OTHER}api/${ID.a}`);
  web.pages[`${OTHER}api/${ID.a}`] = JSON.stringify(makeItem(ID.a, { version: 2, kind: "withdrawn", content_md: "", content_html: "" }));
  await refreshSaved({ store, fetchUrl: web });
  assert.deepEqual(await readSaved(store), []);
});

/** A passkey, and a browser whose key it approves. The options tamper with that. */
function passkey(origin = ME) {
  const make = () => generateKeyPairSync("ec", { namedCurve: "P-256" });
  const lineOf = ({ publicKey }) => publicKey.export({ format: "der", type: "spki" }).toString("base64url");
  const author = make();
  const browser = make();
  const hash = (data) => createHash("sha256").update(data).digest();
  return {
    line: lineOf(author),
    device: lineOf(browser),
    async approve(post, { flags = 5, site = origin, type = "webauthn.get", until = "2027-03-01T00:00:00Z", said = until, signer = browser } = {}) {
      const { hostname, origin: from } = new URL(site);
      const device = lineOf(browser);
      const data = Buffer.concat([hash(hostname), Buffer.from([flags, 0, 0, 0, 0])]);
      const challenge = Buffer.from(await challengeOfDevice({ device, until })).toString("base64url");
      const client = Buffer.from(JSON.stringify({ type, challenge, origin: from, crossOrigin: false }));
      const signature = sign("sha256", Buffer.concat([data, hash(client)]), author.privateKey);
      const own = sign("sha256", await challengeOf(post), { key: signer.privateKey, dsaEncoding: "ieee-p1363" });
      return JSON.stringify({
        device, until: said, signature: own.toString("base64url"),
        approval: { data: data.toString("base64url"), client: client.toString("base64url"), signature: signature.toString("base64url") },
      });
    },
  };
}

// The smallest GIF there is.
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

test("a post from the page is saved once, and only with its author's approval", async () => {
  const author = passkey();
  const folder = await folderWith({ writing_key: author.line });
  const now = Date.parse("2027-01-01T13:33:00Z");
  const post = { file: "2027-01-01-143205.md", base: null, source: "---\nstate: publish\n---\n$(rm) `x`\n", at: "2027-01-01T13:32:05Z", pictures: [] };
  const approval = await author.approve(post);
  const save = (change = {}, signature = approval) => receive(folder, { ...post, ...change }, signature, { now });
  for (const change of [{ source: "Another" }, { file: "2027-01-01-143206.md" }, { base: "0".repeat(40) }, { at: "2027-01-01T13:32:06Z" }, { pictures: [{ name: "a.gif", sha256: "0", parts: [] }] }]) {
    await assert.rejects(save(change), /was not saved/, JSON.stringify(change));
  }
  for (const signature of ["", "null", "{}", await passkey().approve(post), await author.approve(post, { flags: 1 }),
    await author.approve(post, { site: "https://evil.example/" }), await author.approve(post, { type: "webauthn.create" }),
    // Somebody who read an approval in a log has no key to sign with, and cannot make it last.
    await author.approve(post, { signer: generateKeyPairSync("ec", { namedCurve: "P-256" }) }),
    await author.approve(post, { until: "2026-12-31T00:00:00Z", said: "2027-03-01T00:00:00Z" }), await author.approve(post, { until: "2026-12-31T00:00:00Z" }),
    await author.approve(post, { until: "2037-01-01T00:00:00Z" }), await author.approve(post, { until: "never" })]) {
    await assert.rejects(save({}, signature), /was not saved/);
  }
  await assert.rejects(receive(folder, null, approval), /was not saved/);
  await assert.rejects(receive(folder, post, approval, { now: Date.parse("2027-01-04T00:00:00Z") }), /too long ago/);
  // A browser without the passkey, whose own key the author put into the settings.
  const other = passkey();
  const several = await folderWith({ writing_key: [author.line, other.device] });
  assert.equal(await receive(several, post, await other.approve(post, { until: "never" }), { now }), true);
  await receive(several, post, approval, { now });
  await assert.rejects(receive(several, post, await passkey().approve(post), { now }), /was not saved/);
  await assert.rejects(receive(several, post, await other.approve(post, { signer: generateKeyPairSync("ec", { namedCurve: "P-256" }) }), { now }), /was not saved/);
  await assert.rejects(readSettings(await folderWith({ writing_key: [] })), /writing_key/);
  const file = path.join(folder, "posts", post.file);
  assert.equal(await save(), true);
  assert.equal(await readFile(file, "utf8"), post.source);
  // Publish has added its lines in the meantime, and the page sends the post again.
  const kept = withSetting(post.source, "id", ID.a);
  await writeFile(file, kept);
  await save();
  assert.equal(await readFile(file, "utf8"), kept);

  const approved = async (change) => save(change, await author.approve({ ...post, ...change }));
  await assert.rejects(approved({ source: "Another" }), /another post with this name/);
  for (const wrong of [{ file: "../settings.json" }, { file: "notes.md" }, { file: "2027-01-01-143206.md", source: "---\nstate: gone\n---\nText" }, { file: "2027-01-01-143206.md", source: "---\n---\n" },
    { base: blobHash(Buffer.from(kept)), file: "../posts/first.md" }]) {
    await assert.rejects(approved(wrong), { name: "PostError" }, JSON.stringify(wrong));
  }
  // A change holds only for the version that it was made from.
  const changed = { base: blobHash(Buffer.from(kept)), source: kept.replace("publish", "draft").replace("$(rm)", "New") };
  await assert.rejects(approved({ ...changed, base: blobHash(Buffer.from("older")) }), /changed elsewhere/);
  assert.equal(await approved(changed), false);
  assert.equal(await readFile(file, "utf8"), changed.source);
  await assert.rejects(approved({ ...changed, file: "gone.md" }), /its file is gone/);

  // A draft can be deleted, but not what was online, nor a newer version, nor without approval.
  const gone = (source) => ({ source: null, base: blobHash(Buffer.from(source)) });
  for (const online of [changed.source, "---\nstate: publish\n---\nText"]) {
    await writeFile(file, online);
    await assert.rejects(approved(gone(online)), /not a draft/);
  }
  const draft = "---\nstate: draft\nmistake\n---\nText";
  await writeFile(file, draft);
  await assert.rejects(approved(gone("older")), /changed elsewhere/);
  await assert.rejects(save(gone(draft), await author.approve(post)), /was not saved/);
  await assert.rejects(approved({ ...gone(draft), file: "../settings.json" }), /not a name/);
  assert.equal(await approved(gone(draft)), false);
  await assert.rejects(readFile(file), { code: "ENOENT" });
  assert.equal(await approved(gone(draft)), false);

  await assert.rejects(receive(await folderWith({}), post, approval, { now }), /no `writing_key`/);
  await assert.rejects(readSettings(await folderWith({ writing_key: "abc" })), /writing_key/);
});

test("the pictures of a post from the page come in parts, and only those that were approved", async () => {
  const author = passkey();
  const folder = await folderWith({ writing_key: author.line });
  const now = Date.parse("2027-01-01T13:33:00Z");
  const text = GIF.toString("base64");
  const parts = { 1: text.slice(0, 30), 2: text.slice(30), 3: "AAAA" };
  const sha256 = createHash("sha256").update(GIF).digest("hex");
  const send = async (picture, number) => {
    const post = { file: `2027-01-01-14320${number}.md`, base: null, source: "![A dot](../pictures/a-dot.gif)", at: "2027-01-01T13:32:05Z", pictures: [{ name: "a-dot.gif", sha256, parts: ["1", "2"], ...picture }] };
    return receive(folder, post, await author.approve(post), { now, readPart: async (run) => parts[run] });
  };
  for (const wrong of [{ parts: ["1", "3"] }, { parts: [] }, { parts: ["1; rm"] }, { parts: undefined }, { name: "../posts/a.gif" }, { name: "a.svg" }, { name: ".gif" },
    { parts: ["3"], sha256: createHash("sha256").update(Buffer.from("AAAA", "base64")).digest("hex") }]) {
    await assert.rejects(send(wrong, 1), { name: "PostError" }, JSON.stringify(wrong));
  }
  await send({}, 1);
  assert.deepEqual(await readFile(path.join(folder, "pictures/a-dot.gif")), GIF);
  await send({}, 2); // the same picture in another post
  await writeFile(path.join(folder, "pictures/a-dot.gif"), "another");
  await assert.rejects(send({}, 3), /another picture/);
});

test("one setting of a post is changed, and the rest stays", () => {
  const source = "---\nid: 1\nhoppers:\n  - One\n  - Two\nx-other: 1\naliases:\n  - \"A\"\n---\n\nText\n---\n";
  assert.equal(withSetting(source, "hoppers", '["Three"]'), source.replace("hoppers:\n  - One\n  - Two", 'hoppers: ["Three"]'));
  assert.equal(withSetting(source, "hoppers", null), source.replace("hoppers:\n  - One\n  - Two\n", ""));
  assert.equal(withSetting(source, "keep at top", "yes"), source.replace('"A"\n', '"A"\nkeep at top: yes\n'));
  assert.equal(withSetting("Text", "state", "draft"), "---\nstate: draft\n---\nText");
  assert.equal(withSetting("---\n---\nText", "state", "draft"), "---\nstate: draft\n---\nText");
  assert.equal(partsOf(source).text, "\nText\n---\n");
});

// In a browser, where there is one: `npm install playwright`, or a global one.
const { chromium } = (() => {
  try { return createRequire(import.meta.url)("playwright"); } catch { return {}; }
})();

const HOSTILE = `<p onclick="parent.hacked=1" style="position:fixed" id="yes">Fine words</p><script>window.hacked=1</script>
<img src=x onerror="window.hacked=1"><img src="https://count.example/p.gif" width="1" height="1"><a href="javascript:window.hacked=1">bad</a>
<a href="/more">good</a><form action="https://evil.example"><input name="key"><button>Send</button></form>
<svg><script>window.hacked=1</script></svg><math><mtext><img src=x onerror="window.hacked=1"></mtext></math>
<iframe src="https://video.example/1"></iframe><noscript><img src=x onerror="window.hacked=1"></noscript>`;

test("the reading page in a browser", { skip: !chromium && "Playwright is not installed" }, async (t) => {
  const { output } = await site({ reading_page: REPOSITORY });
  const files = {
    "posts/first.md": `---\nid: ${ID.b}\nstate: publish\naliases:\n  - "First"\n---\n# First\n\nThe *first* thread\n`,
    "posts/broken.md": "---\nstate: gone\n---\nText\n", "hoppers/Graphs.md": "---\nstate: public\n---\n",
  };
  await writeFile(path.join(output, "items/index.json"), JSON.stringify({ items: [{ id: ID.b, kind: "thread", created: "2026-12-20T10:00:00Z", version: 1 }] }));
  const server = createServer(async (request, response) => {
    const name = new URL(request.url, "http://localhost").pathname;
    const file = path.join(output, name.endsWith("/") ? `${name}index.html` : name);
    if (!existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { "content-type": TYPES[file.split(".").at(-1)] ?? "text/plain" }).end(await readFile(file));
  });
  await new Promise((done) => { server.listen(0, "localhost", done); });
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); server.close(); });
  const home = `http://localhost:${server.address().port}/read/`;

  const context = await browser.newContext();
  context.setDefaultTimeout(8000);
  const github = {
    notes: [], parts: [], asked: { single: 0, together: 0 }, dispatched: [], outcomes: [], runs: 0, saves: [], saved: null, dispatchStatus: 200,
    timeline: {
      following: [{ key: "k1", type: "feed", title: "News", address: "https://news.example/rss", problem: null }],
      entries: [
        { subscription: "k1", source: "News", id: "feed-1", kind: "entry", at: "2026-12-20T10:00:00Z", link: "https://news.example/1", title: "<b>Hostile</b>", html: HOSTILE },
        { subscription: "k1", source: "News", id: "feed-2", kind: "entry", at: "2026-12-19T10:00:00Z", link: "javascript:window.hacked=1", title: "Long", text: "First words…" },
        { subscription: "k2", source: "Other blyg", id: ID.a, kind: "thread", at: "2026-12-18T10:00:00Z", link: `${OTHER}t/${ID.a}/`, html: "<h1>Идея &amp; more</h1>\n<p>Text</p>" },
      ],
    },
  };
  await context.route(/^https:/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
    const json = (body, status = 200) => route.fulfill({ status, headers, json: body });
    if (url.host === "blygger.com") {
      assert.equal(await request.headerValue("authorization"), null);
      return github.directory ? json({ blygs: github.directory }) : json({}, 503);
    }
    if (url.host !== "api.github.com") return route.abort();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if ((await request.headerValue("authorization")) !== "Bearer github_pat_good") return json({}, 401);
    const name = url.pathname.replace(`/repos/${REPOSITORY}/`, "");
    if (name === "contents/data/timeline.json") return json(github.timeline);
    if (name === "contents/data/items/k1/feed-2.json") return json({ content_html: "<p>The whole text</p>" });
    if (name === "actions/workflows/follow.yml/dispatches") {
      if (github.dispatchStatus !== 200) return json({}, github.dispatchStatus);
      github.dispatched.push(request.postDataJSON().inputs);
      return json({ workflow_run_id: ++github.runs });
    }
    if (name === "contents/data/saved.json" && github.saved) return json({ entries: github.saved });
    if (name === "contents/data/saved/k1/feed-2.json") return json({ content_html: "<p>The saved text</p>" });
    if (name === "actions/workflows/save.yml/dispatches") {
      const { save, remove } = request.postDataJSON().inputs;
      github.saves.push({ save, remove });
      const isIn = (list, entry) => list.split(" ").includes(`${entry.subscription}/${entry.id}`);
      if (github.saves.length > 1) github.saved = [...github.timeline.entries.filter((entry) => isIn(save, entry)), ...(github.saved ?? []).filter((entry) => !isIn(remove, entry))];
      return json({ workflow_run_id: "save" });
    }
    if (name === "actions/runs/save") return json({ status: "completed", conclusion: github.saves.length === 1 ? "cancelled" : "success" });
    if (name === "contents/settings.json") return json({ origin: ME, title: "My blyg", author: { id: ME }, copies: { x: "no link" }, x_limit: 280, writing_key: github.writingKey, ...github.damage });
    if (name === "git/trees/main") return json({ tree: Object.entries(files).map(([place, text]) => ({ path: place, type: "blob", sha: blobHash(Buffer.from(text)) })) });
    if (url.pathname === "/graphql") {
      github.asked.together++;
      if (!github.together) return json({}, 403);
      const hashes = [...request.postDataJSON().query.matchAll(/oid: "(\w+)"/g)].map(([, hash]) => hash);
      return json({ data: { repository: Object.fromEntries(hashes.map((hash) => [`t${hash}`, { text: Object.values(files).find((text) => blobHash(Buffer.from(text)) === hash), isTruncated: false }])) } });
    }
    if (name.startsWith("git/blobs/")) github.asked.single++;
    if (name.startsWith("git/blobs/")) return route.fulfill({ headers, body: Object.values(files).find((text) => blobHash(Buffer.from(text)) === name.slice(10)) });
    if (name === "contents/data/published.json") return json({ posts: [{ file: JSON.parse(github.notes.at(-1).post).file, id: ID.c ?? ID.a, state: "publish", problem: null }] });
    if (name === "contents/data/filling.json" && github.reason) return json(github.reason);
    if (name === "contents/data/networks.json") return json({ connected: ["bluesky", "x"] });
    if (name === "actions/workflows/write.yml/dispatches") {
      const { inputs } = request.postDataJSON();
      if (inputs.part) { github.parts.push(inputs.part); return json({ workflow_run_id: `write${github.parts.length}` }); }
      github.notes.push(inputs);
      // As the workflow does.
      const { file, source } = JSON.parse(inputs.post);
      if (github.deletes && source === null) delete files[`posts/${file}`];
      if (github.keeps) files[`posts/${file}`] = source;
      return github.notes.length === 1 ? route.abort() : json({ workflow_run_id: `write-${github.notes.length}` });
    }
    if (name === "actions/workflows/fill.yml/dispatches") {
      (github.fills ??= []).push(request.postDataJSON().inputs.file);
      return json({ workflow_run_id: "fill" });
    }
    if (name === "actions/runs/fill") {
      await github.held?.promise;
      return json({ status: "completed", conclusion: github.hasToken ? "success" : "failure" });
    }
    if (name === "actions/runs/fill/jobs") return json({ jobs: [{ steps: [{ name: "Look for the token", conclusion: github.reason ? "success" : "failure" }] }] });
    if (name.startsWith("actions/runs/write")) return json({ status: "completed", conclusion: github.writing ?? "success", created_at: "2027-01-01T13:00:00Z" });
    if (name === "actions/workflows/publish.yml/runs") return json({ workflow_runs: [{ id: "publish" }] });
    if (name === "actions/runs/publish") {
      await github.online?.promise;
      return json({ status: "completed", conclusion: "success" });
    }
    if (name.startsWith("actions/runs/")) {
      await github.hold?.promise;
      const conclusion = github.outcomes.shift() ?? "success";
      if (conclusion === "success") github.timeline.following.push({ key: `new${github.runs}`, title: "New site", address: "https://new.example/" });
      return json({ status: "completed", conclusion });
    }
    return json({}, 404);
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const clean = async () => {
    assert.equal(await page.evaluate(() => window.hacked), undefined);
    assert.deepEqual(errors, []);
  };

  await t.test("shows nothing without a key, and refuses a wrong one", async () => {
    await page.goto(`${home}#follow=${encodeURIComponent("https://site.example/post?id=1#x")}`);
    await page.locator("#key").waitFor();
    assert.equal(await page.locator("#reading").isVisible(), false);
    assert.equal(await page.locator("#ask").isVisible(), false);
    await page.getByText("To follow site.example, first make the key.").waitFor();
    await page.fill("#key-value", "ghp_old");
    await page.click("#key-form button");
    assert.match(await page.textContent("#message"), /right kind/);
    await page.fill("#key-value", "github_pat_bad");
    await page.click("#key-form button");
    await page.getByText("GitHub does not accept the key").waitFor();
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((name) => name.includes("key"))), []);
  });

  await t.test("opens with a key, and cleans what others wrote", async () => {
    await page.fill("#key-value", "github_pat_good");
    await page.click("#key-form button");
    await page.locator("article").first().waitFor();
    const first = page.locator("article").first();
    assert.equal(await first.locator("h2").textContent(), "<b>Hostile</b>");
    assert.equal(await first.locator(".item-content").locator("form, input, button, script, svg, iframe, [onclick], [style], [id], img[width]").count(), 0);
    assert.deepEqual(await first.locator(".item-content a[href]").evaluateAll((all) => all.map((a) => a.getAttribute("href"))),
      ["https://news.example/1", "https://news.example/more", "https://video.example/1"]);
    const second = page.locator("article").nth(1);
    assert.equal(await second.locator("a").count(), 0);
    assert.equal(await page.getByLabel("Quote").first().isVisible(), false); // writing is not prepared
    await second.getByText("Read on").click();
    await second.getByText("The whole text").waitFor();
    await second.getByText("Show less").click();
    await second.getByText("First words…").waitFor();
    await clean();
  });

  await t.test("starts a response as a draft on GitHub", async () => {
    const drafts = await page.locator("article").evaluateAll((all) => all.map((one) => one.querySelector('a[title="Respond"]')?.href));
    assert.equal(drafts[1], undefined); // a feed's entry without a web address
    const [entry, , post] = drafts.map((address) => address && new URL(address));
    assert.equal(post.origin + post.pathname, `https://github.com/${REPOSITORY}/new/main/posts`);
    assert.equal(post.searchParams.get("filename"), "response-to-идея-more-text.md");
    const parsed = parsePost(null, post.searchParams.get("value"));
    assert.deepEqual([parsed.state, parsed.kind, parsed.answers, parsed.body], ["draft", "thread", ID.a, `![[${ID.a}]]\n\nWrite here.`]);
    const other = parsePost(null, entry.searchParams.get("value"));
    assert.deepEqual([other.kind, other.answers, other.body], ["thread", "https://news.example/1", "Write here."]);
  });

  await t.test("saves a post, lists it, and takes it off again", async () => {
    const save = page.locator("article").nth(1).locator(".save");
    assert.equal(await save.getAttribute("aria-pressed"), "false");
    await save.click();
    assert.equal(await save.getAttribute("title"), "Saved. Click to remove");
    await page.waitForFunction(() => localStorage.getItem(Object.keys(localStorage).find((name) => name.includes("saves"))) === "{}");
    // GitHub dropped the first run.
    assert.deepEqual(github.saves, Array(2).fill({ save: "k1/feed-2", remove: "" }));
    await page.click("#saved");
    assert.equal(await page.locator("article").count(), 1);
    await page.getByText("Read on").click();
    await page.getByText("The saved text").waitFor();
    await page.locator(".save").click();
    await page.waitForFunction(() => localStorage.getItem(Object.keys(localStorage).find((name) => name.includes("saves"))) === "{}");
    assert.deepEqual(github.saves.at(-1), { save: "", remove: "k1/feed-2" });
    await page.click("#all");
    await page.click("#saved");
    await page.getByText("You have not saved any posts yet.").waitFor();
    await page.click("#all");
    assert.equal(await page.locator('.save[aria-pressed="true"]').count(), 0);
    await clean();
  });

  await t.test("follows only after a click, and starts again when GitHub dropped the run", async () => {
    await page.locator("#ask").waitFor(); // the address from before the key was entered
    assert.equal(await page.textContent("#asked-address"), "https://site.example/post?id=1");
    assert.equal(new URL(page.url()).hash, "");
    assert.deepEqual(github.dispatched, []);
    github.outcomes = ["cancelled", "success"];
    await page.click("#yes");
    await page.getByText("You follow New site.").waitFor();
    assert.deepEqual(github.dispatched, Array(2).fill({ address: "https://site.example/post?id=1" }));
    assert.equal(await page.locator("#followed li").count(), 2);
    // Its posts are shown alone.
    assert.equal(await page.locator("#only h2").textContent(), "New site");
    assert.equal(await page.locator("article").count(), 0);
    await page.click("#only .back");
    assert.equal(await page.locator("article").count(), 3);
  });

  await t.test("shows the posts of one site, and does not take away whoever reads on", async () => {
    await page.locator("article .name").first().click();
    assert.equal(await page.locator("#only h2").textContent(), "News");
    assert.deepEqual(await page.locator("article .source .name").allTextContents(), ["News", "News"]);
    await page.goBack();
    assert.equal(await page.locator("article").count(), 3);
    await page.goto(`${home}#follow=https://again.example/`);
    await page.locator("#ask").waitFor();
    github.hold = Promise.withResolvers();
    await page.click("#yes");
    await page.click("#saved");
    github.hold.resolve();
    github.hold = null;
    await page.getByText("See its posts").last().waitFor();
    assert.equal(await page.locator("#only").isVisible(), false);
    await page.getByText("See its posts").last().click();
    assert.equal(await page.locator("#only h2").textContent(), "New site");
    github.timeline.following.pop();
    await page.click("#all");
  });

  await t.test("lists the blygs of the directory, and follows one with a click", async () => {
    await page.click("#find");
    await page.getByText("could not be opened").waitFor();
    github.directory = [
      { origin: "https://new.example/", title: "New site", feed: null, listedAt: "2026-11-01T00:00:00Z" },
      { origin: "https://www.news.example/", title: "News blyg", feed: "https://news.example/rss", listedAt: "2026-12-01T00:00:00Z" },
      { origin: "https://ada.example/blyg/", title: "<b>Notes</b>", author: { name: "Ada" }, activity: { lastPost: "2026-12-20T10:00:00Z" } },
      { origin: "javascript:window.hacked=1", title: "Bad" },
      { origin: new URL("../", home).href, title: "My blyg" },
    ];
    await page.click("#find");
    const rows = page.locator("#blygs li");
    await rows.nth(2).waitFor();
    assert.match(await rows.first().textContent(), /^News blyg/);
    await page.getByText("Most active first").click();
    assert.deepEqual(await rows.allTextContents(), ["New siteFollowing", "News blygFollowing", "<b>Notes</b>Ada. Last post: 20 Dec 2026Follow"]);
    assert.equal(await page.locator("#posts").isVisible(), false);
    github.dispatched.length = 0;
    github.outcomes = ["failure"];
    await page.getByLabel("Follow <b>Notes</b>").click();
    await rows.nth(2).getByText("It could not be added.").waitFor();
    assert.deepEqual(github.dispatched, [{ address: "https://ada.example/blyg/" }]);
    await page.getByText("OK", { exact: true }).last().click();
    await page.click("#all");
    assert.equal(await page.locator("#following").isVisible(), false);
    assert.equal(await page.locator("article").count(), 3);
    await clean();
  });

  await t.test("takes what Android shares, and says when nothing was found", async () => {
    github.dispatched.length = 0;
    github.outcomes = ["failure"];
    await page.goto(`${home}?title=A+page&text=${encodeURIComponent("Look: https://shared.example/a")}`);
    await page.locator("#ask").waitFor();
    await page.click("#yes");
    await page.getByText("No blyg or feed could be added from shared.example.").waitFor();
    assert.deepEqual(github.dispatched, [{ address: "https://shared.example/a" }]);
    assert.equal(await page.getByText("See why").getAttribute("href"), `https://github.com/${REPOSITORY}/actions/runs/${github.runs}`);
    await page.getByText("OK", { exact: true }).click();
    await clean();
  });

  await t.test("sends a note once, also when the connection broke, and keeps one that was not saved", async () => {
    const device = await context.newCDPSession(page);
    await device.send("WebAuthn.enable");
    const { authenticatorId } = await device.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
    await page.click("#write");
    assert.equal(await page.locator("#posts").isVisible(), false);
    await page.click("#make-passkey");
    await page.locator("#line-step").waitFor();
    assert.equal(await page.locator("#note").isVisible(), false);
    await page.click("#passkey-saved");
    await page.locator("#passkey").getByText("not in settings.json yet").waitFor();
    github.writingKey = JSON.parse(`{${(await page.textContent("#line")).slice(0, -1)}}`).writing_key;
    await page.click("#passkey-saved");
    const text = page.locator(".cm-content");
    const sent = () => JSON.parse(github.notes.at(-1).post);
    await text.click();
    await page.keyboard.type("Hello from ");
    await page.click(".italic");
    await page.keyboard.type("here");
    await page.click(".italic");
    await page.keyboard.type(" ");
    assert.deepEqual(await page.locator("#networks li:visible label").allTextContents(), ["Bluesky", "X"]);
    await page.getByLabel("Bluesky", { exact: true }).check();
    await page.getByText("15 / 300").waitFor();
    await page.getByLabel("What Bluesky gets").selectOption("thread");
    await device.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByText("Nothing was sent").waitFor();
    assert.equal(github.notes.length, 0);
    // The other way, without the passkey.
    await page.getByRole("button", { name: "Approve it without the passkey" }).click();
    await page.getByText("Click into the text").waitFor();
    assert.equal(await page.locator("#note").isVisible(), false);
    await page.click("#own-settings-saved");
    await page.locator("#unapproved-problem").getByText("not in settings.json yet").waitFor();
    const phone = github.writingKey;
    const changed = JSON.parse(await page.textContent("#own-settings"));
    assert.equal(changed.title, "My blyg");
    github.writingKey = changed.writing_key;
    github.damage = { title: undefined };
    await page.click("#own-settings-saved");
    await page.locator("#unapproved-problem").getByText("no longer has the line for “title”").waitFor();
    github.damage = {};
    assert.equal(github.writingKey.length, 2);
    assert.equal(github.writingKey[0], phone);
    await page.click("#own-settings-saved");
    await page.getByText("This device is approved").waitFor();
    // Settings with which nothing could be published stop the post here already.
    github.damage = { origin: undefined, title: undefined };
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByText("no longer has the lines for “origin” and “title”").waitFor();
    assert.equal(github.notes.length, 0);
    github.damage = {};
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByText("GitHub could not be reached").waitFor();
    await page.reload();
    await page.getByText("Your note is online.").waitFor();
    assert.equal(github.notes.length, 2);
    assert.deepEqual(github.notes[0], github.notes[1]);
    // What the page sent is what the workflow accepts.
    await checkApproval(sent(), github.notes[0].approval, { settings: { origin: home, writing_key: github.writingKey } });
    assert.match(sent().file, /^\d{4}-\d{2}-\d{2}-\d{6}\.md$/);
    assert.deepEqual([sent().base, sent().source], [null, "---\nstate: publish\nnetworks: bluesky\nbluesky: thread\n---\nHello from *here* "]);
    await page.click("#write");
    await text.waitFor();
    await page.locator(".cm-placeholder").waitFor();
    assert.equal(await page.getByLabel("Bluesky", { exact: true }).isChecked(), true);
    await device.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
    await text.click();
    await page.keyboard.type("Another");
    // Its line is gone from the settings, so the passkey approves it now, and only once.
    github.writingKey = phone;
    await page.reload();
    await page.click("#write");
    await device.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: true });
    github.writing = "failure";
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByText("It is still here").waitFor();
    await page.click("#write");
    assert.equal(await text.innerText(), "Another");
    github.writing = "success";
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByText("saved as a draft").waitFor();
    assert.match(sent().source, /^---\nstate: draft\n/);
    await checkApproval(sent(), github.notes.at(-1).approval, { settings: { origin: home, writing_key: phone } });
    await device.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
    await clean();
  });

  await t.test("writes links, quotes, threads and pictures, and shows what Publish would make of them", async () => {
    const text = page.locator(".cm-content");
    const sent = () => JSON.parse(github.notes.at(-1).post);
    await page.click("#write");
    await text.click();
    await page.keyboard.type("See ");
    await page.click(".tool.link");
    await page.locator("#panel input").fill("fir");
    await page.locator("#panel").getByRole("button", { name: "Link", exact: true }).click();
    await page.keyboard.type(" and here");
    await page.keyboard.press("Control+Shift+ArrowLeft");
    // The keys do what the button does, and Escape goes back to the text.
    await page.keyboard.press("Control+k");
    await page.locator("#panel input").press("Escape");
    assert.equal(await page.locator("#panel").isVisible(), false);
    await page.keyboard.press("Control+k");
    const add = page.locator("#panel").getByRole("button", { name: "Add link" });
    assert.equal(await add.isDisabled(), true);
    await page.keyboard.press("Enter"); // does nothing yet
    assert.equal(await add.isVisible(), true);
    await page.locator("#panel input").fill(`https://example.org/${"Long_".repeat(40)}?a=b`);
    assert.equal(await add.isDisabled(), false);
    await page.locator("#panel input").fill("example.org/a");
    await page.keyboard.press("Enter");
    // The live view says the title, but shows all of a link at the cursor; the text itself has the name of the file.
    assert.match(await text.innerText(), /^See First and (?:here|\[here\]\(https:\/\/example.org\/a\))$/);
    // Undone and done again, in the text and beside it.
    await page.waitForTimeout(600); // What follows at once is undone together.
    await page.keyboard.type(" gone");
    for (const [undo, redo] of [["Control+z", "Control+y"], ["Control+z", "Control+Shift+Z"]]) {
      await page.keyboard.press(undo);
      assert.doesNotMatch(await text.innerText(), /gone/);
      await page.keyboard.press(redo);
      assert.match(await text.innerText(), /gone/);
      await page.focus("#place");
    }
    await page.keyboard.press("Control+z");
    assert.match(await text.innerText(), /^See First and (?:here|\[here\]\(https:\/\/example.org\/a\))$/);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Control+u")]);
    await chooser.setFiles({ name: "x.gif", mimeType: "image/gif", buffer: GIF });
    await page.getByLabel("What does the picture show?").fill("A dot");
    await page.keyboard.press("Enter");
    await page.locator("#editor img[src^=blob]").waitFor();
    await page.selectOption("#place", "first.md");
    await page.click("#more summary");
    await page.getByLabel("In the hopper Graphs").check();
    await page.click("#raw");
    // A change made beside the text can be undone with it.
    await page.getByLabel("In the hopper Graphs").uncheck();
    await page.keyboard.press("Control+z");
    assert.equal(await page.getByLabel("In the hopper Graphs").isChecked(), true);
    assert.match((await text.innerText()).replace(/\n+/g, "\n"), /thread: "\[\[first\]\]"\nhoppers: \["Graphs"\]\n---\nSee \[\[first\]\] and \[here\]\(https:\/\/example.org\/a\)\n!\[A dot\]\(\.\.\/pictures\/a-dot\.gif\)/);
    await page.click("#preview");
    await page.locator("#shown img[src^=blob]").waitFor();
    assert.equal(await page.locator("#shown a").first().getAttribute("href"), new URL(`../t/${ID.b}/`, home).href);
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByText("Your note is online.").waitFor();
    assert.equal(github.parts.join(""), GIF.toString("base64"));
    assert.deepEqual(sent().pictures, [{ name: "a-dot.gif", sha256: createHash("sha256").update(GIF).digest("hex"), parts: ["write1"] }]);
    await checkApproval(sent(), github.notes.at(-1).approval, { settings: { origin: home, writing_key: github.writingKey } });
    await clean();
  });

  await t.test("changes a post, says when it was changed elsewhere, and refuses what Publish would", async () => {
    const text = page.locator(".cm-content");
    const sent = () => JSON.parse(github.notes.at(-1).post);
    const before = files["posts/first.md"];
    const open = async (name) => { await page.click("#mine"); await page.locator("#found button.name").filter({ hasText: name }).click(); };
    await page.click("#write");
    await text.click();
    await page.keyboard.type("Kept");
    await page.click("#mine");
    assert.deepEqual(await page.locator("#found .small").allTextContents(), ["Not sent yet", "It has a problem", "Thread, 20 Dec 2026"]);
    await page.locator("#found button.name").filter({ hasText: "First" }).click();
    assert.equal(await page.getByRole("button", { name: "Publish the change" }).isDisabled(), true);
    await text.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("![[first]]");
    await page.getByRole("button", { name: "Publish the change" }).click();
    await page.getByText("cannot be published yet. It quotes a thread that quotes this one.").waitFor();
    await text.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Backspace"); // It goes as a whole.
    await page.keyboard.type("More");
    await page.getByRole("button", { name: "Publish the change" }).click();
    await page.getByText("Your thread is online.").waitFor();
    assert.deepEqual([sent().file, sent().base, sent().source], ["first.md", blobHash(Buffer.from(before)), `${before}More`]);
    await open("Kept");
    assert.equal(await text.innerText(), "Kept");
    await open("First");
    await text.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("Mine");
    files["posts/first.md"] = before.replace("---\n# ", "x-other: 1\n---\n# ");
    await page.click("#all");
    await open("First");
    await page.getByRole("button", { name: "Keep mine" }).click();
    await page.click("#raw");
    assert.match((await text.innerText()), /x-other: 1[^]*Mine/);
    await page.click("#live");
    await page.locator("#sent").getByText("OK").click();
    if (!await page.locator("#extras").isVisible()) await page.click("#more summary");
    await page.getByRole("button", { name: "Withdraw from the blyg" }).click();
    await page.getByRole("button", { name: "Yes, withdraw it" }).click();
    await page.getByText("Your thread is").waitFor();
    assert.match(sent().source, /\nstate: withdrawn\n/);
    await page.click("#all");
    await page.locator("article").filter({ hasText: "more" }).getByLabel("Respond").click();
    await page.locator("#about").waitFor({ state: "attached" });
    await page.click("#raw");
    await page.getByText(`answers: ${ID.a}`).waitFor();
    await page.click("#all");
    await page.click("#write");
    await page.click("#live");
    // What is not online yet can be reached while one writes.
    await open("First");
    await page.locator("#drafts").click();
    const listed = (await page.locator("#panel li").allTextContents()).map((words) => words.replace(/Delete$/, ""));
    assert.deepEqual([listed[0], ...listed.slice(-2)], ["Not finished", "Drafts", "brokenIt has a problem"]);
    assert.ok(listed.includes("KeptNot sent yet"));
    await page.locator("#panel button.name").filter({ hasText: "Kept" }).click();
    assert.equal(await text.innerText(), "Kept");
    assert.equal(await page.locator("#panel").isVisible(), false);
    assert.equal(await page.locator("#drafts").textContent(), `Drafts (${listed.length - 3})`);
    // What was never sent goes at once, and a draft with the approval of its author; both only after a question.
    await open("Kept");
    await page.locator("#about").getByRole("button", { name: "Delete" }).click();
    await page.locator("#about").getByRole("button", { name: "No" }).click();
    await page.locator("#about").getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await page.locator(".cm-placeholder").waitFor();
    await page.click("#mine");
    assert.equal(await page.locator("#found").getByText("Kept").count(), 0);
    await open("First");
    assert.equal(await page.getByRole("button", { name: "Delete the draft" }).count(), 0);
    await open("broken");
    await page.getByRole("button", { name: "Delete the draft" }).click();
    const { "posts/broken.md": broken } = files;
    delete files["posts/broken.md"];
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await page.getByText("Your draft is deleted.").waitFor();
    assert.deepEqual([sent().file, sent().base, sent().source], ["broken.md", blobHash(Buffer.from(broken)), null]);
    await checkApproval(sent(), github.notes.at(-1).approval, { settings: { origin: home, writing_key: github.writingKey } });
    await page.click("#mine");
    assert.equal(await page.locator("#found").getByText("broken").count(), 0);
    // From the list one after another, while the text that is open stays.
    Object.assign(files, { "posts/broken.md": broken, "posts/other.md": "---\nstate: draft\n---\nOther\n" });
    await page.click("#all");
    await page.click("#write");
    await text.click();
    await page.keyboard.type("Open");
    await page.click("#drafts");
    const inList = (words) => page.locator("#panel li").filter({ hasText: words });
    await inList("Other").waitFor();
    const before2 = github.notes.length;
    github.deletes = true;
    await inList("Other").getByRole("button", { name: "Delete" }).click();
    await inList("broken").getByRole("button", { name: "Delete" }).click();
    await inList("broken").getByRole("button", { name: "Yes" }).click();
    await inList("broken").waitFor({ state: "detached" });
    // The question in the other row is still open.
    await inList("Other").getByRole("button", { name: "Yes" }).click();
    await inList("Other").waitFor({ state: "detached" });
    assert.deepEqual(github.notes.slice(before2).map(({ post }) => [JSON.parse(post).file, JSON.parse(post).source]), [["broken.md", null], ["other.md", null]]);
    assert.equal(await text.innerText(), "Open");
    files["posts/broken.md"] = broken;
    await page.click("#all");
    await clean();
  });

  await t.test("leaves out the toolbar on a computer when the settings say so", async () => {
    github.damage = { writing_toolbar: false };
    await page.click("#all");
    await page.click("#write");
    await page.locator("#tools.unwanted").waitFor({ state: "attached" });
    const wide = page.viewportSize();
    await page.setViewportSize({ width: 1200, height: 800 });
    assert.equal(await page.locator("#tools").isVisible(), false);
    await page.setViewportSize({ width: 400, height: 800 });
    assert.equal(await page.locator(".tool:visible").count(), 9);
    await page.setViewportSize(wide);
    github.damage = {};
    await page.click("#all");
    await page.reload();
    await page.click("#write");
    await page.locator("#tools:not(.unwanted)").waitFor();
    await page.click("#all");
    await clean();
  });

  await t.test("schedules a post, lists it, and takes the time back", async () => {
    const sent = () => JSON.parse(github.notes.at(-1).post);
    await page.click("#write");
    if (await page.locator("#new").isVisible()) await page.click("#new");
    await page.click("#live");
    await page.locator(".cm-content").click();
    await page.keyboard.type("For later");
    assert.equal(await page.locator("#time").isVisible(), false);
    await page.getByLabel("When it goes online").selectOption("later");
    assert.match(await page.inputValue("#time"), /T09:00$/);
    await page.fill("#time", "2020-01-31T10:30");
    await page.getByText("This time has passed").waitFor();
    assert.equal(await page.locator("#publish").innerText(), "Publish");
    await page.fill("#time", "2099-01-31T10:30");
    await page.getByRole("button", { name: "Schedule" }).click();
    await page.getByText(/Your note is saved\. It goes online on Sat,? 31 Jan, 10:30\./).waitFor();
    assert.match(sent().source, /^---\nstate: publish\n[^]*\npublish at: 2099-01-31 10:30\n---\nFor later$/);

    const { file, source } = sent();
    files[`posts/${file}`] = source;
    await page.click("#all");
    await page.click("#mine");
    const entry = page.locator("#found button.name").filter({ hasText: "For later" });
    await entry.waitFor();
    // The same while one writes, beside the drafts.
    await page.click("#write");
    assert.equal(await page.locator("#scheduled").textContent(), "Scheduled (1)");
    await page.click("#scheduled");
    assert.match((await page.locator("#panel li").allTextContents()).join("|"), /^Scheduled\|For laterOn Sat,? 31 Jan, 10:30$/);
    await page.click("#drafts");
    assert.equal(await page.locator("#panel").getByText("For later").count(), 0);
    await page.click("#scheduled");
    await page.locator("#panel").getByRole("button", { name: "For later" }).click();
    await page.locator("#about").getByText("It goes online on Sat").waitFor();
    assert.equal(await page.locator("#scheduled").isVisible(), false); // it is the one on the page
    await page.click("#mine");
    assert.match(await page.locator("#found li").filter({ hasText: "For later" }).locator(".small").textContent(), /^On Sat,? 31 Jan, 10:30$/);
    await entry.click();
    await page.locator("#about").getByText("It goes online on Sat").waitFor();
    assert.equal(await page.locator("#publish").isDisabled(), true);
    assert.equal(await page.locator("#draft").isDisabled(), false);
    await page.getByLabel("When it goes online").selectOption("");
    await page.locator("#publish").click();
    await page.getByText("Your note is online.").waitFor();
    assert.doesNotMatch(sent().source, /publish at/);
    delete files[`posts/${file}`];
    await page.click("#all");
    await clean();
  });

  await t.test("says Fill the gap instead of Publish while a gap is open", async () => {
    const main = page.locator("#publish");
    const about = page.locator("#about");
    await page.click("#write");
    if (await page.locator("#new").isVisible()) await page.click("#new");
    await page.click("#raw");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("Before\n\n[TK]\nOne\n[/TK]\n\n[TK]\nTwo\n[= a model, 2027-01-01T09:00:00Z]\nDone\n[/TK]\n");
    await about.getByText("1 of 2 gaps is open.").waitFor();
    assert.equal(await main.innerText(), "Fill the gap");
    const sent = () => JSON.parse(github.notes.at(-1).post);
    await page.click("#preview");
    await about.getByRole("button", { name: "Go to it" }).click();
    assert.equal(await page.locator("#live").getAttribute("aria-pressed"), "true");

    // The text is saved first, then Claude fills the gap in it. Without a token, the page says what is missing.
    github.keeps = true;
    await main.click();
    await page.getByText("GitHub has no token for your Claude plan yet").waitFor();
    assert.match(sent().source, /state: draft/);
    assert.deepEqual(github.fills, [sent().file]);
    assert.equal(await main.innerText(), "Fill the gap");

    // Why Claude did not fill it, unless the reason is from another run.
    github.reason = { run: "fill", reason: "I can't open that chat" };
    await main.click();
    await page.getByText("The gap is not filled. I can't open that chat. See why").waitFor();
    github.reason.run = "older";
    await main.click();
    await page.getByText("The gap is not filled. See why").waitFor();
    github.fills.length = 1;

    // It is saved already, so it is only filled. The text cannot be changed meanwhile.
    const before = github.notes.length;
    github.held = Promise.withResolvers();
    await main.click();
    await page.getByText("Claude is filling the gap, which takes a few minutes: 0:01").waitFor();
    assert.equal(await main.innerText(), "Filling the gap…");
    assert.equal(await main.isDisabled(), true);
    assert.equal(await page.locator(".cm-content").getAttribute("aria-readonly"), "true");
    const place = `posts/${sent().file}`;
    files[place] = files[place].replace("One\n", "One\n[= claude-opus-5-6, 2027-01-01T09:00:00Z]\nFilled by Claude\n");
    github.hasToken = true;
    github.held.resolve();
    await page.getByText("The gap is filled. Read the text before you publish your note.").waitFor();
    await about.getByText("All 2 gaps are filled.").waitFor();
    assert.match(await page.locator(".cm-content").innerText(), /Filled by Claude/);
    assert.equal(await main.innerText(), "Publish");
    assert.equal(await main.isDisabled(), false);
    assert.equal(github.notes.length, before);
    github.keeps = false;
    delete files[place];
    await page.click("#all");
    await clean();
  });

  await t.test("sends the next note while the last one goes online, and says what it waits for", async () => {
    const main = page.locator("#publish");
    const says = page.locator("#sent");
    const before = github.notes.length;
    const begin = async (words) => {
      await page.click("#write");
      if (await page.locator("#new").isVisible()) await page.click("#new");
      await page.getByText("There is no text yet.").waitFor();
      await page.locator(".cm-content").click();
      await page.keyboard.type(words);
      await page.waitForFunction(() => !document.getElementById("obstacle").textContent);
    };
    github.keeps = true;
    github.online = Promise.withResolvers();
    await begin("The first of two");
    await main.click();
    await says.getByText("Your note is saved and goes online.").waitFor();
    await begin("The second of two");
    await main.click();
    await says.getByText("2 texts are saved and go online.").waitFor();
    assert.equal(github.notes.length, before + 2);
    const places = github.notes.slice(before).map(({ post }) => `posts/${JSON.parse(post).file}`);
    // The same note waits until it is online.
    await page.click("#mine");
    await page.locator("#found button.name").filter({ hasText: "The second of two" }).click();
    await page.getByText("It is going online. You can publish a change after that.").waitFor();
    assert.equal(await main.isDisabled(), true);
    github.online.resolve();
    await page.waitForFunction(() => document.getElementById("sent").textContent.match(/Your note is online\./g)?.length === 2);
    await page.getByText("This is how it is online, without a change.").waitFor();
    await says.getByText("OK").first().click();
    await says.getByText("OK").click();
    assert.equal(await says.textContent(), "");
    github.keeps = false;
    for (const place of places) delete files[place];
    await page.click("#all");
    await clean();
  });

  await t.test("begins a new paragraph with one Enter, where Markdown has paragraphs", async () => {
    const text = page.locator(".cm-content");
    const press = async (...keys) => { for (const key of keys) await (key.length > 1 && /^[A-Z]/.test(key) ? page.keyboard.press(key) : page.keyboard.type(key)); };
    const raw = () => page.evaluate(() => { const { works, current } = JSON.parse(localStorage.getItem("blygoth-note:me/my-blyg")); return works.find(({ key }) => key === current).source.replace(/^---[^]*?\n---\n/, ""); });
    const held = await page.evaluate(() => localStorage.getItem("blygoth-note:me/my-blyg"));
    await page.click("#write");
    for (const [keys, source] of [
      [["one", "Enter", "two"], "one\n\ntwo"],
      [["one", "Enter", "Enter", "two"], "one\n\ntwo"],
      [["one", "Enter", "two", "Home", "Backspace"], "onetwo"],
      [["one", "Enter", "two", "ArrowUp", "End", "Delete"], "onetwo"],
      [["one", "Enter", "two", "Home", "ArrowLeft", "!"], "one!\n\ntwo"],
      [["one", "Enter", "two", "ArrowUp", "ArrowDown", "!"], "one\n\ntwo!"],
      [["- one", "Enter", "two", "Enter", "Enter", "three"], "- one\n- two\n\nthree"],
      [["> one", "Enter", "two", "Enter", "Enter", "three"], "> one\n>\n> two\n\nthree"],
      [["```", "Enter", "a", "Enter", "b", "Enter", "```", "Enter", "c"], "```\na\nb\n```\n\nc"],
      [["[TK]", "Enter", "sum up", "Enter", "[/TK]", "Enter", "c"], "[TK]\nsum up\n[/TK]\n\nc"],
    ]) {
      if (await page.locator("#new").isVisible()) await page.click("#new");
      await text.click();
      await press(...keys);
      assert.equal(await raw(), source, keys.join(" "));
    }
    await page.click("#raw");
    if (await page.locator("#new").isVisible()) await page.click("#new");
    await page.click("#raw");
    await text.click();
    await page.keyboard.press("Control+End");
    await press("one", "Enter", "two");
    assert.equal(await raw(), "one\ntwo");
    await page.evaluate((kept) => localStorage.setItem("blygoth-note:me/my-blyg", kept), held);
    await page.goto(home);
  });

  await t.test("finds threads after [[ and notes after ((, and shows the text of a note", async () => {
    const text = page.locator(".cm-content");
    const option = page.locator("li[role=option]");
    files["posts/lamp.md"] = `---\nid: ${ID.d}\nstate: publish\nthread: first\n---\nÉric's *lamp* (burns\n\n${"all night ".repeat(20)}) until the oil is gone`;
    files["posts/draft.md"] = "---\nstate: draft\n---\nA lamp nobody has seen\n";
    await page.goto(home);
    await page.click("#write");
    if (await page.locator("#new").isVisible()) await page.click("#new");
    await text.click();
    await page.keyboard.type("In [[");
    await option.first().waitFor();
    assert.deepEqual((await option.allInnerTexts()).filter((words) => /lamp/.test(words)), [], "only threads");
    await page.keyboard.type("fir");
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    await page.keyboard.type(" and ((eric oil");
    await option.first().waitFor();
    await page.waitForTimeout(300);
    assert.equal(await option.count(), 1);
    assert.match(await option.innerText(), /^….*until the oil is gone\nFirst · Draft$/);
    await page.keyboard.press("Enter");
    // Its whole text is there at once, and goes as a whole.
    assert.match(await text.innerText(), /^In First and Éric's lamp \(burns all night .* until the oil is gone$/);
    await page.keyboard.press("Backspace");
    assert.match(await text.innerText(), /^In First and $/);
    await page.keyboard.press("Control+z");
    await page.keyboard.type(", `a`");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type(" ((lamp");
    await page.waitForTimeout(300);
    assert.equal(await option.count(), 0, "not in code");
    await page.keyboard.press("End");
    for (let i = 0; i < 12; i++) await page.keyboard.press("Backspace");
    await page.click("#preview");
    assert.match(await page.locator("#shown").innerText(), /^In First and Éric's lamp/);
    assert.equal(await page.locator("#shown a.own").count(), 2);
    await page.click("#raw");
    assert.match(await text.innerText(), /In \[\[first\]\] and !\[\[lamp\]\]$/);
    await page.click("#live");
    await text.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ((nobody");
    await option.first().waitFor();
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    const sent = github.notes.length;
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByText("It leads to “A lamp nobody has seen”, which is not online. Publish that first.").waitFor();
    assert.equal(github.notes.length, sent);
    await page.locator("#sent button").click();
    // Each text is fetched once, many together where GitHub allows it.
    const before = { ...github.asked };
    for (let i = 0; i < 3; i++) files[`posts/more-${i}.md`] = `More ${i}\n`;
    github.together = true;
    await page.reload();
    await page.click("#write");
    await page.waitForFunction(() => document.querySelector("#drafts").textContent === "Drafts (8)");
    assert.deepEqual(github.asked, { single: before.single, together: before.together + 1 });
    // A note shows all of another one, and that one says where it is referenced.
    files["posts/more-0.md"] = "Look:\n![[more-1]]\n";
    files["posts/more-1.md"] = "A **bold** note\n\n- one\n";
    await page.reload();
    await page.click("#write");
    await page.waitForFunction(() => document.querySelector("#drafts").textContent === "Drafts (8)");
    await page.click("#drafts");
    await page.getByRole("button", { name: /^Look/ }).click();
    await page.click("#preview");
    assert.equal(await page.locator("#shown article.fragment blockquote strong").innerText(), "bold");
    assert.equal(await page.locator("#shown blockquote li").innerText(), "one");
    assert.deepEqual(await page.locator("#shown .shown-words").allInnerTexts(), ["A ", "bold", " note", "one"]);
    await page.click("#drafts");
    await page.getByRole("button", { name: /^A bold note/ }).click();
    await page.locator("#about summary").click();
    assert.match(await page.locator("#about details").innerText(), /^Referenced in 1 note\s+Look:\s+Note, draft$/);
    await page.locator("#about details").getByRole("button").click();
    await page.click("#preview");
    await page.locator("#shown blockquote strong").waitFor();
    await page.click("#live");
    await page.click("#drafts");
    await page.getByRole("button", { name: /^In / }).click();
    for (const name of ["lamp", "draft", "more-0", "more-1", "more-2"]) delete files[`posts/${name}.md`];
    await page.locator("#about").getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await page.click("#all");
    await clean();
  });

  await t.test("quotes only the chosen words, in a new thread or at the end of one", async () => {
    const choose = (words) => page.evaluate((wanted) => {
      const walker = document.createTreeWalker(document.querySelector("#posts"), NodeFilter.SHOW_TEXT);
      while (walker.nextNode() && !walker.currentNode.data.includes(wanted));
      const at = walker.currentNode.data.indexOf(wanted);
      getSelection().setBaseAndExtent(walker.currentNode, at, walker.currentNode, at + wanted.length);
    }, words);
    await choose("Идея & more");
    await page.locator("article.chosen .hint").waitFor();
    await page.locator("article.chosen").getByLabel("Quote").click();
    await page.getByRole("button", { name: "A new thread" }).click();
    await page.keyboard.type("Ideas");
    await page.click("#preview");
    assert.equal((await page.locator("#shown blockquote").first().innerText()).trim(), "Идея & more");
    await page.click("#raw");
    assert.match((await page.locator(".cm-content").innerText()).replace(/\n+/g, "\n"), new RegExp(`\n# Ideas\n!\\[\\[${ID.a}\\]\\]\n> Идея `));
    await page.click("#live");
    await page.goBack();
    await page.locator("article").filter({ hasText: "more" }).getByLabel("Quote").click();
    await page.locator("#quoting").getByRole("button", { name: "First" }).click();
    await page.click("#raw");
    assert.match((await page.locator(".cm-content").innerText()).trim(), new RegExp(`The \\*first\\* thread[^]*!\\[\\[${ID.a}\\]\\]$`));
    await page.click("#live");
    await page.goBack();
    await clean();
  });

  await t.test("stops following with one click, follows again, and explains a key that may only read", async () => {
    const following = (name) => page.locator("#followed").getByRole("button", { name });
    github.dispatchStatus = 403;
    await page.click("#find");
    await following("Following News").click();
    await page.getByText("the key may not start workflows").waitFor();
    await following("Following News").waitFor();
    github.dispatchStatus = 200;
    github.dispatched.length = 0;
    github.timeline = { ...github.timeline, following: github.timeline.following.filter(({ key }) => key !== "k1") };
    await following("Following News").click();
    // Before GitHub is done.
    await following("Follow News").waitFor();
    await page.waitForFunction(() => !localStorage.getItem(Object.keys(localStorage).find((name) => name.includes("jobs"))).includes('"unfollow":"k1","name":"News"}'));
    await following("Follow News").click();
    await page.getByText("You follow New site.").waitFor();
    assert.deepEqual(github.dispatched, [{ unfollow: "k1" }, { address: "https://news.example/rss" }]);
  });

  await t.test("stays empty inside another page, and forgets the key", async () => {
    await page.click("#mine");
    await page.getByText("The key in this browser").click();
    await page.click("#forget");
    await page.locator("#key").waitFor();
    assert.equal(await page.locator("article").count(), 0);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), []);
    assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
    await writeFile(path.join(output, "frame.html"), `<iframe src="${home}"></iframe>`);
    await page.goto(new URL("../frame.html", home).href);
    const frame = page.frameLocator("iframe");
    await frame.locator("h1").waitFor();
    assert.equal(await frame.locator("#ready").isVisible(), false);
    await clean();
  });
});

test("a click anywhere in a shown note leads to it, but not one on a link or to select words", { skip: !chromium && "Playwright is not installed" }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const script = await readFile(new URL("../src/site/preview.js", import.meta.url), "utf8");
    const body = `<div class="blyg"><p>Outside</p><blockquote class="shown-note" style="padding: 20px"><p>Words of the note <a href="/other">other</a></p>
<p class="provenance"><a class="to-note" data-preview="Another note" href="/note">date</a></p></blockquote></div>`;
    await page.route("http://blyg.example/**", (route) => route.fulfill({ contentType: "text/html", body: new URL(route.request().url()).pathname === "/" ? `${body}<script>${script}</script>` : "there" }));
    const after = async (action) => {
      await page.goto("http://blyg.example/");
      await action();
      await page.waitForTimeout(100);
      return new URL(page.url()).pathname;
    };
    assert.equal(await after(() => page.locator("blockquote").click({ position: { x: 5, y: 5 } })), "/note");
    assert.equal(await after(() => page.getByText("other").click()), "/other");
    assert.equal(await after(() => page.getByText("Outside").click()), "/");
    assert.equal(await after(async () => {
      const { x, y } = await page.getByText("Words of").boundingBox();
      await page.mouse.move(x + 2, y + 8);
      await page.mouse.down();
      await page.mouse.move(x + 80, y + 8, { steps: 3 });
      await page.mouse.up();
    }), "/");
    assert.equal(await after(async () => {
      const { x, y } = await page.locator("blockquote").boundingBox();
      await page.mouse.move(x + 5, y + 5);
      await page.mouse.down();
      await page.mouse.move(x + 60, y + 6, { steps: 3 });
      await page.mouse.up();
    }), "/", "nor one that moved without selecting any");
  } finally {
    await browser.close();
  }
});
