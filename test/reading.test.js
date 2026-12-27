import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { publish } from "../src/publish/publish.js";
import { parsePost, readSettings } from "../src/publish/sources.js";
import { checkAll, follow, writeTimeline } from "../src/reader/sync.js";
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
  assert.equal(JSON.parse(await readFile(path.join(output, "read/app.webmanifest"), "utf8")).share_target.method, "GET");
  const settings = JSON.parse(await readFile(path.join(folder, "settings.json"), "utf8"));
  delete settings.reading_page;
  await writeFile(path.join(folder, "settings.json"), JSON.stringify(settings));
  await run();
  assert.equal(existsSync(path.join(output, "read")), false);
});

test("refuses a reading page without a proper repository", async () => {
  await assert.rejects(readSettings(await folderWith({ reading_page: true })), /reading_page/);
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
  const github = {
    dispatched: [], outcomes: [], runs: 0, dispatchStatus: 200,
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
    if (name.startsWith("actions/runs/")) {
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
    assert.equal(await first.locator("form, input, button, script, .item-content svg, iframe, [onclick], [style], [id], img[width]").count(), 0);
    assert.deepEqual(await first.locator(".item-content a[href]").evaluateAll((all) => all.map((a) => a.getAttribute("href"))),
      ["https://news.example/1", "https://news.example/more", "https://video.example/1"]);
    const second = page.locator("article").nth(1);
    assert.equal(await second.locator("a").count(), 0);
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

  await t.test("stops following after a second click, and explains a key that may only read", async () => {
    github.dispatchStatus = 403;
    await page.click("summary");
    await page.locator("#followed li").first().getByText("Stop following").click();
    await page.getByText("Yes, stop").click();
    await page.getByText("the key may not start workflows").waitFor();
    github.dispatchStatus = 200;
    github.dispatched.length = 0;
    await page.locator("#followed li").first().getByText("Stop following").click();
    await page.getByText("Yes, stop").click();
    await page.getByText("You no longer follow News.").waitFor();
    assert.deepEqual(github.dispatched, [{ unfollow: "k1" }]);
  });

  await t.test("stays empty inside another page, and forgets the key", async () => {
    await page.click("#forget");
    await page.locator("#key").waitFor();
    assert.equal(await page.locator("article").count(), 0);
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    await writeFile(path.join(output, "frame.html"), `<iframe src="${home}"></iframe>`);
    await page.goto(new URL("../frame.html", home).href);
    const frame = page.frameLocator("iframe");
    await frame.locator("h1").waitFor();
    assert.equal(await frame.locator("#ready").isVisible(), false);
    await clean();
  });
});
