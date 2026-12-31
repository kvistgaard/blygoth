import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { before, test } from "node:test";
import { composeForBluesky } from "../src/crosspost/bluesky.js";
import { composeForBuffer } from "../src/crosspost/buffer.js";
import { composeForDiscord } from "../src/crosspost/discord.js";
import { asCopy } from "../src/crosspost/engine.js";
import { composeForMastodon, partsForMastodon } from "../src/crosspost/mastodon.js";
import { composeForNostr } from "../src/crosspost/nostr.js";
import { USUAL_COPIES } from "../src/crosspost/rules.js";
import { fillGaps, withoutPassages, withoutPlaces } from "../src/publish/gaps.js";
import { placePictures } from "../src/publish/pictures.js";
import { pictureAt, pictureLine, picturesFor, restOf } from "../src/obsidian/pictures.js";
import { NETWORKS, keepTemplates, parsePost } from "../src/publish/sources.js";
import { PLUGIN, buildPlugin } from "../scripts/obsidian.js";
import { ID, ME } from "./helpers.js";

const vault = path.join(path.dirname(PLUGIN), "../..");
let plugin;

before(async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "plugin-"));
  const stubs = {
    obsidian: "class Plugin {} class EditorSuggest {} class Modal {} class MarkdownView {} class TFile {} module.exports = { EditorSuggest, Modal, Plugin, MarkdownView, TFile };",
    "@codemirror/view": "class WidgetType {} module.exports = { WidgetType, ViewPlugin: {}, Decoration: {} };",
  };
  for (const [name, text] of Object.entries(stubs)) {
    await mkdir(path.join(folder, "node_modules", name), { recursive: true });
    await writeFile(path.join(folder, "node_modules", name, "index.js"), text);
  }
  await writeFile(path.join(folder, "main.js"), await readFile(PLUGIN));
  plugin = new (createRequire(path.join(folder, "main.js"))("./main.js"))();
  plugin.app = { metadataCache: { getFirstLinkpathDest: () => null } };
});

const copiesOf = (text, settings = {}) => {
  plugin.settings = { origin: ME, ...settings };
  return Object.fromEntries(plugin.copiesOf({ path: "posts/a.md" }, text).map(({ label, ...copy }) => [label.toLowerCase(), copy]));
};

test("the plugin in the template is made from the code of today", async () => {
  assert.equal(await readFile(PLUGIN, "utf8"), await buildPlugin(), "run: node scripts/obsidian.js");
});

test("the plugin is switched off in the template, and stays out of the list of links", async () => {
  assert.equal(existsSync(path.join(vault, "community-plugins.json")), false);
  assert.ok(JSON.parse(await readFile(path.join(vault, "app.json"), "utf8")).userIgnoreFilters.includes("CLAUDE.md"));
});

/** The parts that blygoth itself would send, without the link after the first. */
function sent(network, item, page, withImages) {
  if (network === "bluesky") {
    const { text, count = 1 } = composeForBluesky(item, page, { withImages });
    return count === 1 ? [text] : Array.from({ length: count }, (_, part) => composeForBluesky(item, page, { withImages, part }).text);
  }
  if (network === "mastodon") return item.asThread ? partsForMastodon(item, page) : [composeForMastodon(item, page)];
  if (network === "discord") return [composeForDiscord(item, page).content];
  if (network === "nostr") return [composeForNostr(item, page).content];
  const { text, parts = [text] } = composeForBuffer(network, item, page);
  return parts;
}
/** Without spaces, and without the marks that a quote has on the blyg or in a copy. */
// Without the address of the one link in these texts, which each network writes in its own way.
const bare = (text) => text.replace(/\[Norris\]\((?:<\S+>|\S+\))\)|Norris \(https:\S+\)\)/, "Norris").replace(/[\s>“”]/g, "");

test("the plugin marks the places where blygoth cuts", () => {
  const sentences = (count) => Array.from({ length: count }, (_, i) => `Sentence ${i} has a few words.${i % 5 === 4 ? "\n\n" : " "}`).join("").trim();
  const texts = {
    short: "A few words", sentences: sentences(60), long: sentences(230), "one word": "a".repeat(700),
    Cyrillic: "Здравей свят ".repeat(80).trim(), emoji: "👩‍👩‍👧 word ".repeat(60).trim(), sites: "See example.com now. ".repeat(40).trim(),
    thread: `# A title\n\n${sentences(40)}`,
    drawing: `${sentences(8)}\n\n[TK]\nDraw it, with [[b]]\n[= a-model, 2026-12-28T09:00:00Z]\n![A drawing](../pictures/a.png)\n[/TK]\n\n${sentences(30)}`,
    quote: `${sentences(5)}\n\n> ${sentences(5)}\n>\n> ${sentences(5)}\n> — Somebody\n\n${sentences(60)}`,
    "only a quote": `> ${"word ".repeat(150).trim()}`,
    brackets: `${sentences(3)} [Norris](https://en.example/wiki/Norris_(philosopher)) ${sentences(70)}`,
    "by AI": `${sentences(4)}\n\n[TK]\nSum up\n[=]\n${sentences(20)}\n[/TK]\n\n${sentences(60)}\n\n[TK]\nAgain\n[=]\n${sentences(9)}\n[/TK]\n[TK]\nAnd again\n[=]\n${sentences(9)}\n[/TK]\n\n${sentences(30)}`,
    "by AI later": `${sentences(20)}\n\n[TK]\nSum up\n[=]\n${sentences(20)}\n[/TK]`,
    "by AI at first": `# A title\n\n[TK]\nSum up\n[=]\n${sentences(20)}\n[/TK]\n\n${sentences(70)}`,
    embed: `${sentences(8)}\n\n![[a drawing.png|What it shows]]\n\n${sentences(30)}`,
  };
  for (const [name, text] of Object.entries(texts)) {
    for (const style of [undefined, "cut", "thread", "no link"]) {
      const source = `---\nnetworks: ${NETWORKS.join(" ")}\ncopies: ${style ?? ""}\n---\n${text}\n`;
      const post = parsePost(ID.a, source);
      const { text: filled, passages } = fillGaps(post.body);
      const item = { id: ID.a, origin: ME, kind: post.kind ?? "fragment", content_md: withoutPlaces(filled) };
      const page = `${ME}${item.kind === "thread" ? "t" : "f"}/${ID.a}/`;
      if (passages.length) Object.assign(item, { home: page, content_md: withoutPassages({ ...item, generated: passages }, post.body, page) });
      const shown = copiesOf(source);
      for (const network of NETWORKS) {
        const parts = sent(network, asCopy(item, post.copies ?? USUAL_COPIES[network]), page, name === "drawing" || name === "embed");
        const { says, cuts } = shown[network];
        const where = `${name}, ${style}, ${network}: ${says}`;
        // A cut right after the link in place of a text by AI has no dots.
        const isCut = parts.length === 1 && (parts[0].includes("…") || (item.home && cuts.length === 1 && /(?:me\.example|\/)$/.test(parts[0]) && !parts[0].includes("few words.\n\nhttps")));
        assert.equal(cuts.length, isCut ? 1 : parts.length - 1, where);
        assert.equal(/ in (\d+) posts$/.exec(says)?.[1] ?? "1", String(parts.length), where);
        // The gap has nothing that a copy shows, and neither has the title.
        const seen = (end) => bare(source.slice(source.indexOf("---\n", 4) + 4, end).replace(/\[TK\][\s\S]*?\[\/TK\]/g, "").replace(/!\[\[.*\]\]/, "").replace(/^# .*/, ""));
        const said = isCut ? [parts[0].replace(/…[\s\S]*/, "")] : parts;
        let before = "";
        for (const [i, at] of cuts.entries()) {
          before += bare(said[i].replace(/(?:^A title\n\n|^|\n\n)(?:https:\S+|me\.example)(?=\n\n|$)/g, ""));
          // The cut may leave out the full stop before the ellipsis.
          assert.equal(seen(at).replace(/[.,;:]+$/, ""), before.replace(/[.,;:]+$/, ""), where);
        }
      }
    }
  }
});

test("the plugin counts a link in place of a text by AI", () => {
  const says = (gap) => copiesOf(`---\nnetworks: bluesky\n---\nWords.\n\n${gap}\n\nMore.\n`).bluesky.says;
  assert.equal(says("[TK]\nSum up\n[=]\nText.\n[/TK]"), "25 / 300");
  assert.equal(says("[TK]\nNot filled yet\n[/TK]"), "25 / 300");
  assert.equal(says("[TK]a[/TK]\n\n[TK]b[=]c[/TK]"), "25 / 300", "one link for two in a row");
  assert.equal(says("[TK]\nDraw\n[=]\n![A drawing](../pictures/a.png)\n[/TK]"), "13 / 288");
  assert.equal(says("[TK]\nDraw\n[=]\n![[a.png]]\n[/TK]"), "13 / 288");
  assert.match(says("```\n[TK]\nSum up\n[=]\nText.\n[/TK]\n```"), /^4\d \/ 300$/);
  assert.equal(copiesOf("---\nnetworks: bluesky\n---\nWords.\n[TK]a[/TK]").bluesky.says, "6 / 300", "the link card at the end takes no room");
});

test("the plugin follows the settings of a post and of the blyg", () => {
  const source = `---\nnetworks: bluesky\nlinkedin: link\n---\n${"word ".repeat(100)}`;
  assert.equal(copiesOf(source, { copies: { bluesky: "thread" } }).bluesky.cuts.length, 1);
  assert.match(copiesOf(source, { copies: { bluesky: "thread" } }).bluesky.says, /in 2 posts/);
  assert.equal(copiesOf(source).linkedin.says, "gets the title and the link");
  assert.match(copiesOf("---\nnetworks: x\n---\nword", { x_limit: 25_000 }).x.says, /\/ 25000$/);
});

test("the plugin knows when a picture is being written, and writes it with its place", async () => {
  const at = (text) => { const { words, query, start } = pictureAt(text) ?? {}; return [words, query, start]; };
  assert.deepEqual(at("Text ![sea"), ["", "sea", 5]);
  assert.deepEqual(at("![The sea](../pictures/s"), ["The sea", "s", 0]);
  assert.deepEqual(at("![](/pictures/"), ["", "", 0]);
  for (const place of ["", ".", "..", "../", "../pictures", "/pictures/"]) assert.equal(pictureAt(`![](${place}`).query, "", place);
  for (const none of ["![[sea", "![sea]", "![sea](a.png)", "[sea"]) assert.equal(pictureAt(none), null, none);
  assert.deepEqual([["![s", "] more"], ["![s", "](old.png) more"], ["![](s", ") more"], ["![](s", " more"], ["![s", " more"]].map(([a, b]) => restOf(a, b)), [1, 10, 1, 0, 0]);
  const files = ["pictures/a sea (1).png", "pictures/trip/Sea.jpg", "pictures/a.svg", "posts/sea.md"].map((name, mtime) => ({ path: name, stat: { mtime } }));
  assert.deepEqual(picturesFor(files, "sea").map(({ path: name }) => name), ["pictures/trip/Sea.jpg", "pictures/a sea (1).png"]);
  const line = pictureLine(files[0]);
  assert.equal(line, "![](../pictures/a%20sea%20%281%29.png)");

  assert.match(pictureLine(files[0], "a [b]"), /^!\[a \(b\)\]\(/);

  const vaultFolder = await mkdtemp(path.join(tmpdir(), "pictures-"));
  await mkdir(path.join(vaultFolder, "pictures"));
  await copyFile(new URL("../docs/assets/pictures/obsidian-link.png", import.meta.url), path.join(vaultFolder, "pictures/a sea (1).png"));
  assert.equal((await placePictures(line, vaultFolder)).files.size, 1, "blygoth finds what the plugin writes");
});

test("the plugin writes the same templates for threads as Publish", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "vault-"));
  await mkdir(path.join(folder, "templates"));
  await keepTemplates(folder, new Map([["a", { kind: "thread", title: "Why: a?", name: "a", state: "publish" }]]));
  const made = {};
  plugin.app.vault = { getAbstractFileByPath: (name) => name === "templates", create: (name, text) => { made[name] = text; } };
  await plugin.keepTemplate({ basename: "a" }, "Why: a?");
  assert.deepEqual(made, { "templates/Note in Why a.md": await readFile(path.join(folder, "templates/Note in Why a.md"), "utf8") });
});
