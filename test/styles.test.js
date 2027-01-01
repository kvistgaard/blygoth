import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { copiesOf as countOf } from "../src/crosspost/count.js";
import { composeForBluesky } from "../src/crosspost/bluesky.js";
import { composeForBuffer } from "../src/crosspost/buffer.js";
import { composeForDiscord } from "../src/crosspost/discord.js";
import { asCopy } from "../src/crosspost/engine.js";
import { composeForMastodon, partsForMastodon } from "../src/crosspost/mastodon.js";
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
    [ID.d, makeItem(ID.d, { origin: ME, content_md: "Mine\n\nBy AI", generated: [{ sources: [] }] })],
  ]);
  const networks = ["bluesky", "linkedin", "x"];
  const posts = new Map([[ID.a, { networks }], [ID.b, { networks, thread: ID.a, copies: "cut", styles: { x: "thread" } }], [ID.c, { networks }], [ID.d, { networks, copies: "nolink", body: "Mine\n[TK]x[=]By AI[/TK]" }]]);
  await share({ documents, posts, settings: { copies: { ...USUAL_COPIES, x: "link" } }, clients: networks.map(client), store: await tempStore(), fetchUrl: fakeWeb(), isLive: async () => true });
  assert.deepEqual(sent, {
    [ID.a]: { bluesky: "cut", linkedin: "no link", x: "link" }, [ID.b]: { bluesky: "cut", linkedin: "cut", x: "thread" },
    [ID.c]: { bluesky: "cut", linkedin: "cut", x: "link" }, [ID.d]: { bluesky: "no link", linkedin: "no link", x: "no link" },
  });
});

test("Discord and Nostr leave the link out while the text fits", () => {
  const item = (content_md) => asCopy(makeItem(ID.a, { origin: ME, content_md }), "nolink");
  assert.equal(composeForDiscord(item("Read [this](https://a.example/)"), page).content, "Read this");
  assert.equal(composeForNostr(item("Read [this](https://a.example/)"), page).content, "Read this");
  assert.ok(composeForDiscord(item("a_b ".repeat(450)), page).content.endsWith(`…\n\n${page}`));
  assert.ok(composeForNostr(item("word ".repeat(1200)), page).content.endsWith(`…\n\n${page}`));
});

test("a copy has the author's own text, and a link in place of a text by AI", async () => {
  const body = (text) => text.replaceAll("AI", "[TK]\nask\n[=]\n**By** a machine.\n\n![x](../pictures/a b.png)\n[/TK]");
  const written = (text) => text.replaceAll("AI", "**By** a machine.\n\n![x](media/a.png)");
  async function copiesOf(text, { copies = null, kind = "fragment", file = text } = {}) {
    const sent = {};
    const client = (name, compose) => ({
      name, canEdit: false, prepare: () => ({}), findEarlier: async () => null,
      async create({ item, page, images }) { sent[name] = compose(item, page, { withImages: images.length > 0 }); return { remoteId: "1", url: null }; },
    });
    const doc = makeItem(ID.a, {
      origin: ME, kind, content_md: written(text), media: [{ url: "media/a.png", mime: "image/png", alt: "x" }, { url: "media/b.png", mime: "image/png", alt: "y" }],
      generated: [...text.matchAll(/AI/g)].map(() => ({ sources: [] })),
    });
    await share({
      documents: new Map([[ID.a, doc]]), posts: new Map([[ID.a, { networks: ["bluesky", "mastodon", "discord", "nostr", "substack", "x", "linkedin"], copies, body: body(file) }]]),
      settings: { copies: USUAL_COPIES }, store: await tempStore(), fetchUrl: fakeWeb({ [`${ME}media/b.png`]: "picture" }), isLive: async () => true,
      clients: [
        client("bluesky", composeForBluesky), client("mastodon", (item) => (item.asThread ? partsForMastodon(item, page)[0] : composeForMastodon(item, page))),
        client("discord:default", (item) => composeForDiscord(item, page).content), client("nostr", (item) => composeForNostr(item, page).content),
        ...["substack", "x", "linkedin"].map((name) => client(name, (item) => composeForBuffer(name, item, page))),
      ].map((one) => (one.name === "discord:default" ? { ...one, isDefault: true } : one)),
    });
    return sent;
  }
  const middle = await copiesOf("Before.\n\nAI\n\nAfter.");
  const expected = `Before.\n\n${page}\n\nAfter.`;
  for (const name of ["mastodon", "nostr", "discord:default"]) assert.equal(middle[name], expected, name);
  for (const name of ["substack", "x", "linkedin"]) assert.deepEqual([middle[name].text, middle[name].hasCard], [expected, false], name);
  assert.equal(middle.bluesky.text, "Before.\n\nme.example\n\nAfter.");
  assert.equal(middle.bluesky.facets[0].features[0].uri, page);

  const last = await copiesOf("Before.\n\nAI");
  for (const name of ["mastodon", "nostr", "discord:default"]) assert.equal(last[name], `Before.\n\n${page}`, name);
  assert.deepEqual([last.linkedin.text, last.linkedin.hasCard], [`Before.\n\n${page}`, true]);
  assert.deepEqual([last.bluesky.text, last.bluesky.hasCard], ["Before.", true]);

  assert.equal((await copiesOf("AI")).x.text, page);
  assert.deepEqual((await copiesOf("AI")).bluesky, { text: "", title: "me.example", hasCard: true });
  assert.equal((await copiesOf("# Title\n\nAI", { kind: "thread" })).mastodon, `Title\n\n${page}`);
  assert.equal((await copiesOf("# Title\n\nMine.\n\nAI\n\nMore.", { kind: "thread" })).mastodon, `Mine.\n\n${page}`);
  assert.equal((await copiesOf("AI\n\nAfter.", { copies: "link" })).mastodon, `After.\n\n${page}`);
  assert.equal((await copiesOf("One.\n\nAI\n\nAI\n\nTwo.\n\nAI\n\nThree.")).x.text, `One.\n\n${page}\n\nTwo.\n\n${page}\n\nThree.`);
  const long = await copiesOf(`${"word ".repeat(400).trim()}\n\nAI\n\nAfter.`);
  assert.match(long.mastodon, /word…\n\nhttps:\S+$/, "cut before the passage");
  assert.equal(long.x.parts.length > 5 && long.x.parts.filter((part) => part.includes(page)).length, 1);
  assert.match((await copiesOf(`Before.\n\nAI\n\n${"word ".repeat(400).trim()}`)).mastodon, /^Before\.\n\nhttps:\S+\n\nword .*word…$/, "cut after it");
  for (const copy of Object.values(await copiesOf("Mine.\n\nAI", { file: "Changed since.\n\nAI" }))) {
    assert.ok(!/machine|Mine|Changed/.test(JSON.stringify(copy)), "only the link, when the file cannot tell what is by AI");
  }
});

test("a note shown in a text counts with its address, and a cut is found behind it", () => {
  const note = `${ME}f/${"0".repeat(26)}/`;
  const count = (body, more = "") => countOf(`---\nnetworks: bluesky\n${more}---\n${body}`, { origin: ME }, () => "Title", (name) => name === "lamp")[0];
  assert.equal(count("See ![[lamp]] and [[thread]]").says, `${`See ${note} and Title`.length} / 300`);
  assert.equal(count("# A\n\nSee.\n![[lamp]]\nMore.", "copies: thread\n").says, `${6 + note.length + 2 + 5} / 300`);
  // In a thread, any other quote is no part of the copy.
  for (const quote of ["![[thread]]", "![[lamp]]\n> light"]) assert.equal(count(`# A\n\nSee.\n\n${quote}`, "copies: thread\n").says, "4 / 300");
  for (const more of ["kind: note\n", ""]) assert.equal(count("See.\n\n![[lamp]]", more).says, `${6 + note.length} / 300`);
  // Only a thread quotes a thread, or some words.
  for (const quote of ["![[thread]]", "![[lamp]]\n> light"]) assert.equal(count(`See.\n\n${quote}`).says, "4 / 300");
  const text = `![[lamp]] ${"word ".repeat(80)}`;
  const source = `---\nnetworks: bluesky\n---\n${text}`;
  const [at] = count(text).cuts;
  const shown = source.slice(source.indexOf("word"), at);
  assert.ok(Math.abs(shown.length + note.length + 1 - 299) < 6, `${shown.length}`);
});
