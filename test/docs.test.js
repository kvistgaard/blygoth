// The user guide in docs/: its menu, its links and the look it shares with a blyg.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { find } from "../docs/assets/search.js";
import { buildPages } from "../src/publish/pages.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = path.join(ROOT, "docs");
const read = (...names) => readFile(path.join(...names), "utf8");
const withoutCode = (text) => text.replace(/^ *```[\s\S]*?^ *```/gm, "");
const pages = new Map(await Promise.all((await readdir(DOCS)).filter((name) => name.endsWith(".md"))
  .map(async (name) => [name, withoutCode(await read(DOCS, name))])));

/** How GitHub Pages names the headings of a page. */
const placesIn = (text) => [...text.matchAll(/^#{1,6} (.*)$/gm)]
  .map(([, heading]) => heading.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-"));

// The look comes from src/site by itself, when the guide is built. These two
// tests find what does not: examples and pictures that show how it used to be.

/** What a reader sees of a piece of a page, without addresses and what only scripts use. */
const seen = (html) => html.replace(/<\/?(?:time|bdi)\b[^>]*>/g, "").replace(/ (?:id|href|style|data-(?:at|when|local|blyg-[a-z]+))(?:="[^"]*")?/g, "")
  .replaceAll("\u00a0", " ").replaceAll("&quot;", '"');

test("examples in the guide look as blygoth makes them now", async () => {
  const posts = JSON.parse(await read(ROOT, "test/fixtures/guide-posts.json"));
  const threads = new Map(posts.flatMap((post) => (post.transclusions ?? []).map(({ id }) => [id, post.id])));
  const sample = (id, html, more) => ({ ...posts[1], id, page: `f/${id}/`, content_html: html, ...more });
  posts.push(sample("guides", "<p>A note about gentle guides</p>"), sample("references", "<p>Internal and external references</p>"), sample("ai",
    "<p>My own words before it.</p>\n<div class=\"blyg-tk-gen\">\n<p>A guide helps most when it goes one step at a time, and links that look different show where they lead.</p>\n</div>\n<p>My own words after it.</p>\n",
    { generated: [{ sources: [{ id: "guides" }, { id: "references" }] }] }));
  const quoted = (name, blyg, address, at, version) => ({ page: address, blyg, word: "Quoted", at, name, host: new URL(blyg).host, version });
  const html = seen([...buildPages({
    settings: { origin: posts[0].origin, title: "Ivo's Blyg", timezone: "Europe/Paris", language: "en", responses: true },
    documents: new Map(posts.map((post) => [post.id, post])), pins: new Map(),
    about: (id) => ({ thread: threads.get(id) }),
    copies: (id) => (id === "396eqw97mtpg4f7gzy960xk61f" ? { bluesky: { status: "posted", version: 1, url: "https://bsky.app/profile/x/post/y" } } : {}),
    responses: new Map([[posts[0].id, [
      quoted("Venkatesh Rao", "https://venkateshrao.com/blyg/", "https://venkateshrao.com/blyg/t/x/", "2026-12-26T18:51:40Z", 1),
      quoted("Aneesh Sathe", "https://blyg.aneeshsathe.com/", "https://blyg.aneeshsathe.com/t/x/", "2026-12-28T01:26:45Z", 4),
    ]]]),
    metadata: { posts: new Map(), blyg: {} },
  }).values()].join("\n"));
  let count = 0;
  for (const [name, text] of pages) {
    for (const [, example] of text.matchAll(/<figure class="example">\n<figcaption>.*<\/figcaption>\n([\s\S]*?)<\/figure>/g)) {
      // Copies on other networks don't have the look of a blyg.
      if (/class="(?:copy|bluesky-embed)"/.test(example)) continue;
      count += 1;
      for (const line of seen(example).trim().split("\n")) {
        // An example may show only the end of a paragraph.
        assert.ok(html.includes(line.replace(/^<p>/, "")), `docs/${name} shows an older look, because blygoth no longer makes this:\n${line}`);
      }
    }
  }
  assert.ok(count >= 7, `only ${count} examples were found`);
});

test("pictures of Obsidian show its present settings", async () => {
  const folder = path.join(ROOT, "setup/blygoth-data");
  const files = (await Promise.all([".obsidian", "templates"].map(async (part) =>
    (await readdir(path.join(folder, part), { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name))))).flat().toSorted();
  const hash = createHash("sha256");
  for (const file of files) hash.update(path.relative(folder, file).replaceAll("\\", "/")).update(await readFile(file));
  const now = hash.digest("hex").slice(0, 16);
  assert.equal((await read(DOCS, "assets/pictures/taken-with.txt")).trim(), now,
    `The Obsidian settings or templates have changed. Look at docs/assets/pictures/obsidian-*.png, take new ones if they differ, and write ${now} into taken-with.txt`);
});

test("the search of the guide finds what readers may type", () => {
  const parts = [["Hoppers", "A list of posts on one subject"], ["Withdraw a post", "Its page says so"], ["Pictures", "Shopping for a pin"], ["Try it", "Cross-posting to X"]]
    .map(([title, text]) => ({ page: "Guide", title, text, url: title }));
  const first = (query) => find(parts, query).found.map(({ title }) => title)[0];
  assert.equal(first("hopper"), "Hoppers");
  assert.equal(first("How do I delete a post?"), "Withdraw a post");
  assert.equal(first("photos"), "Pictures");
  assert.equal(first("crossposting"), "Try it");
  assert.equal(first("twitter"), "Try it");
  assert.equal(first("("), undefined);
  assert.deepEqual(find(parts, "hopp").found.length, 1);
  assert.equal(first("xyz"), undefined);
});

test("every page of the guide is in the menu once", async () => {
  const menu = [...(await read(DOCS, "_data/navigation.yml")).matchAll(/\bfile: ([\w-]+)/g)].map(([, name]) => `${name}.md`);
  assert.deepEqual(menu.toSorted(), [...pages.keys()].toSorted());
});

test("old addresses of the guide lead to where the text is now", async () => {
  const moved = (await readdir(path.join(DOCS, "moved"))).filter((name) => name.endsWith(".html"));
  assert.ok(moved.length >= 9);
  for (const name of moved) {
    const text = await read(DOCS, "moved", name);
    assert.ok(!pages.has(name.replace(".html", ".md")) && text.includes(`permalink: /${name}\n`), name);
    for (const [, page, place] of text.matchAll(/ ([\w-]+\.html)?#([\w-]+)/g)) {
      assert.ok(placesIn(pages.get((page ?? "index.html").replace(".html", ".md"))).includes(place), `${name}: ${place}`);
    }
  }
});

test("links and pictures in the guide lead somewhere", async () => {
  const files = new Set(await readdir(DOCS, { recursive: true }));
  for (const [name, text] of pages) {
    for (const [, target] of text.replace(/`[^`]*`/g, "").matchAll(/\]\((?!https?:)([^)]+)\)/g)) {
      const [file, place] = target.split("#");
      assert.ok(files.has(file || name), `${name}: ${target}`);
      if (place) assert.ok(placesIn(pages.get(file || name)).includes(place), `${name}: ${target}`);
    }
  }
});
