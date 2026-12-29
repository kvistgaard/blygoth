import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { composeForDiscord } from "../src/crosspost/discord.js";
import { asCopy } from "../src/crosspost/engine.js";
import { composeForNostr } from "../src/crosspost/nostr.js";
import { USUAL_COPIES } from "../src/crosspost/rules.js";
import { parsePost, readSettings } from "../src/publish/sources.js";
import { share } from "../src/share.js";
import { ID, ME, OTHER, fakeWeb, makeItem, tempStore } from "./helpers.js";

const page = `${ME}f/${ID.a}/`;

test("a post can say for each network what it gets", () => {
  const post = parsePost(null, "---\nnetworks: bluesky linkedin\ncopies: link\nlinkedin: No link\nx: thread\nmastodon:\n---\nText");
  assert.deepEqual(post.styles, { linkedin: "nolink", x: "thread" });
  assert.deepEqual(post.networks, ["bluesky", "linkedin", "x"], "naming a network chooses it, as with Discord");
  for (const word of ["no link", "no-link", "nolink"]) assert.equal(parsePost(null, `---\ncopies: ${word}\n---\nx`).copies, "nolink");
  assert.throws(() => parsePost(null, "---\nx: short\n---\nx"), /Write cut, thread, link or no link/);
  assert.equal(parsePost(null, "X: a site\n\nText").body, "X: a site\n\nText", "a text may begin with the name of a network");
});

test("the settings have one word for all networks, or one for each", async () => {
  const read = async (more) => {
    const folder = await mkdtemp(path.join(tmpdir(), "blyg-"));
    await writeFile(path.join(folder, "settings.json"), JSON.stringify({ origin: ME, title: "T", author: { id: `${ME}#me` }, ...more }));
    return readSettings(folder);
  };
  assert.deepEqual((await read({})).copies, USUAL_COPIES);
  assert.deepEqual([...new Set(Object.values((await read({ copies: "thread" })).copies))], ["thread"]);
  assert.deepEqual((await read({ copies: { bluesky: "thread", x: "no link" } })).copies, { ...USUAL_COPIES, bluesky: "thread" });
  await assert.rejects(read({ copies: { blusky: "cut" } }), /names “blusky”/);
  await assert.rejects(read({ copies: { x: "short" } }), /for x must be cut/);
  assert.deepEqual([(await read({})).x_limit, (await read({ x_limit: 25_000 })).x_limit], [280, 25_000]);
  for (const x_limit of ["280", 100, 30_000]) await assert.rejects(read({ x_limit }), /`x_limit` must be a number/);
});

test("each network gets its own form: the post decides, then the settings", async () => {
  const sent = {};
  const client = (name) => ({
    name, canEdit: false, prepare: () => ({}), findEarlier: async () => null,
    async create({ item }) { (sent[item.id] ??= {})[name] = item.noLink ? "no link" : item.asLink ? "link" : item.asThread ? "thread" : "cut"; return { remoteId: "1", url: null }; },
  });
  const documents = new Map([
    [ID.a, makeItem(ID.a, { origin: ME, kind: "thread", content_md: `# T\n\nText\n\n![[${ID.b}]]`, transclusions: [{ id: ID.b, version: 1 }] })],
    [ID.b, makeItem(ID.b, { origin: ME })],
    [ID.c, makeItem(ID.c, { origin: ME, kind: "thread", content_md: `Text\n\n![[${ID.d}]]`, transclusions: [{ id: ID.d, version: 1, origin: OTHER }] })],
    [ID.d, makeItem(ID.d, { origin: ME, generated: [{ sources: [] }] })],
  ]);
  const networks = ["bluesky", "linkedin", "x"];
  const posts = new Map([[ID.a, { networks }], [ID.b, { networks, thread: ID.a, copies: "cut", styles: { x: "thread" } }], [ID.c, { networks }], [ID.d, { networks, copies: "nolink" }]]);
  await share({ documents, posts, settings: { copies: { ...USUAL_COPIES, x: "link" } }, clients: networks.map(client), store: await tempStore(), fetchUrl: fakeWeb(), isLive: async () => true });
  assert.deepEqual(sent, {
    [ID.a]: { bluesky: "cut", linkedin: "no link", x: "link" }, [ID.b]: { bluesky: "cut", linkedin: "cut", x: "thread" },
    [ID.c]: { bluesky: "cut", linkedin: "cut", x: "link" }, [ID.d]: { bluesky: "link", linkedin: "link", x: "link" },
  });
});

test("Discord and Nostr leave the link out while the text fits", () => {
  const item = (content_md) => asCopy(makeItem(ID.a, { origin: ME, content_md }), "nolink");
  assert.equal(composeForDiscord(item("Read [this](https://a.example/)"), page).content, "Read this");
  assert.equal(composeForNostr(item("Read [this](https://a.example/)"), page).content, "Read this");
  assert.ok(composeForDiscord(item("a_b ".repeat(450)), page).content.endsWith(`…\n\n${page}`));
  assert.ok(composeForNostr(item("word ".repeat(1200)), page).content.endsWith(`…\n\n${page}`));
});
