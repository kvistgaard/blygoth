import assert from "node:assert/strict";
import test from "node:test";
import { composeForBluesky } from "../src/crosspost/bluesky.js";
import { composeForBuffer } from "../src/crosspost/buffer.js";
import { composeForDiscord } from "../src/crosspost/discord.js";
import { composeForMastodon } from "../src/crosspost/mastodon.js";
import { parsePost } from "../src/publish/sources.js";
import { share } from "../src/share.js";
import { ID, ME, fakeWeb, makeItem, tempStore } from "./helpers.js";

const page = `${ME}t/${ID.a}/`;
const thread = makeItem(ID.a, { origin: ME, kind: "thread", content_md: "# On *autonomy*\n\nThe opening.\n\nMore.", media: [{ url: "media/a.png", mime: "image/png" }] });

test("a post sent as a link gives its title and address on every network", () => {
  const item = { ...thread, asLink: true };
  assert.deepEqual(composeForBluesky(item, page, { withImages: false }), { text: "On autonomy", title: "On autonomy" });
  assert.equal(composeForMastodon(item, page), `On autonomy\n\n${page}`);
  assert.equal(composeForDiscord(item, page).content, `On autonomy\n\n${page}`);
  for (const name of ["substack", "x", "linkedin"]) assert.equal(composeForBuffer(name, item, page).text, `On autonomy\n\n${page}`);
  const note = makeItem(ID.b, { origin: ME, content_md: `See [this](https://a.example/) ${"word ".repeat(80)}`, asLink: true });
  const { text, facets } = composeForBluesky(note, page, { withImages: false });
  assert.match(text, /^See this word .*word…$/);
  assert.ok(text.length <= 100 && !facets);
});

test("the post decides between text and link, and else the settings", async () => {
  assert.equal(parsePost(null, "---\ncopies: Link\n---\nx").copies, "link");
  assert.deepEqual(["thread", "Cut", "text", ""].map((value) => parsePost(null, `---\ncopies: ${value}\n---\nx`).copies), ["thread", "cut", "cut", null]);
  assert.throws(() => parsePost(null, "---\ncopies: short\n---\nx"), /Write cut, thread, link or no link/);
  const sent = {};
  const client = {
    name: "bluesky", canEdit: true, prepare: () => ({}), findEarlier: async () => null, place: async ({ remoteId }) => remoteId,
    async create({ item, images, replyTo }) { sent[item.id] = [item.asLink ? "link" : item.asThread ? "thread" : "cut", images.length, replyTo ?? null]; return { remoteId: item.id, url: "https://bsky.app/x" }; },
    async edit() { throw new Error("the title is the same"); },
  };
  const web = fakeWeb({ [`${ME}media/a.png`]: "picture" });
  const store = await tempStore();
  const run = (settings, version = 1) => share({
    documents: new Map([
      [ID.a, { ...thread, version, content_md: `${thread.content_md}${version}`, transclusions: [{ id: ID.b, version: 1 }] }],
      [ID.b, makeItem(ID.b, { origin: ME, created: "2027-01-01T10:00:00Z" })],
      [ID.c, makeItem(ID.c, { origin: ME, created: "2027-01-02T10:00:00Z", generated: [{ sources: [] }] })],
      [ID.d, makeItem(ID.d, { origin: ME, created: "2027-01-03T10:00:00Z" })],
    ]),
    posts: new Map([[ID.a, { networks: ["bluesky"], copies: "link" }], [ID.b, { networks: ["bluesky"], copies: null, thread: ID.a }], [ID.c, { networks: ["bluesky"], copies: "thread" }], [ID.d, { networks: ["bluesky"], copies: "thread" }]]),
    settings, clients: [client], store, fetchUrl: web, isLive: async () => true,
  });
  await run({ language: "en" });
  assert.deepEqual(sent, { [ID.a]: ["link", 0, null], [ID.b]: ["cut", 0, ID.a], [ID.c]: ["link", 0, null], [ID.d]: ["thread", 0, null] },
    "a note keeps its own words and answers the link; words by AI are only linked to");
  assert.equal((await run({ language: "en" }, 2)).copies.length, 0, "a new text under the same title leaves the copy alone");
});
