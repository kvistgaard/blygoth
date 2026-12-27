import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, test } from "node:test";
import { crosspost } from "../src/crosspost/engine.js";
import { composeForNostr, encode, nostr, readKey } from "../src/crosspost/nostr.js";
import { schnorr } from "../src/vendor/noble-secp256k1.js";
import { ID, ME, makeItem, tempStore } from "./helpers.js";

// The examples of NIP-19.
const NSEC = "nsec1vl029mgpspedva04g90vltkh6fvh240zqtv9k0t9af8935ke9laqsnlfe5";
const HEX = "67dea2ed018072d675f5415ecfaed7d2597555e202d85b3d65ea4e58d2d92ffa";
const HOUR = 3_600_000;
const page = (id) => `${ME}f/${id}/`;
const post = (id, overrides) => makeItem(id, { origin: ME, ...overrides });

// Stand-ins for relays: they check a note as real ones do, and one can be broken.
const relays = {};
beforeEach(() => Object.assign(relays, { events: new Map(), seen: [], broken: new Set(), refuse: null, silent: false }));
class Socket {
  constructor(address) {
    this.address = address;
    setImmediate(() => (relays.broken.has(address) ? this.onerror() : this.onopen()));
  }
  close() { this.onmessage = this.onclose = this.onerror = () => {}; }
  answer(...message) { setImmediate(() => this.onmessage({ data: JSON.stringify(message) })); }
  send(text) {
    const [type, about, filter] = JSON.parse(text);
    if (type === "REQ") {
      for (const event of relays.events.values()) {
        const fits = (!filter.ids || filter.ids.includes(event.id)) && filter.authors.includes(event.pubkey)
          && event.created_at >= (filter.since ?? 0) && event.created_at <= (filter.until ?? Infinity);
        if (fits) this.answer("EVENT", about, event);
      }
      return this.answer("EOSE", about);
    }
    const { id, pubkey, created_at, kind, tags, content, sig } = about;
    assert.equal(id, createHash("sha256").update(JSON.stringify([0, pubkey, created_at, kind, tags, content])).digest("hex"));
    relays.seen.push(schnorr.verifyAsync(Buffer.from(sig, "hex"), Buffer.from(id, "hex"), Buffer.from(pubkey, "hex")));
    if (relays.refuse) return this.answer("OK", id, false, relays.refuse);
    if (kind === 5) for (const [name, target] of tags) if (name === "e") relays.events.delete(target);
    if (kind === 1) relays.events.set(id, about);
    if (relays.silent) return this.onclose();
    this.answer("OK", id, true, "");
  }
}

async function setup(privateKey = NSEC) {
  const store = await tempStore();
  const client = nostr({ privateKey, relays: ["wss://one.example", "wss://two.example"], Socket });
  const run = (posts, now = Date.now()) => crosspost({
    posts: posts.map((entry) => ({ networks: ["nostr"], ...entry })), clients: [client], store, now, isLive: async () => true,
    fetchUrl: async () => ({ status: 200, body: Buffer.alloc(10) }),
  });
  return { run, copy: async (id) => (await store.read("copies", {}))[id]?.nostr };
}

test("keys and ids are written as on Nostr", () => {
  assert.equal(readKey(` ${NSEC}\n`), HEX);
  assert.equal(readKey(HEX), HEX);
  assert.equal(encode("nsec", HEX), NSEC);
  assert.equal(encode("npub", "7e7e9c42a91bfef19fa929e5fda1b72e0ebc1a4c1141673e2794234d86addf4e"), "npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjptg");
  for (const wrong of ["", "npub1x", NSEC.replace("vl0", "vl9")]) assert.equal(readKey(wrong), null);
});

test("a copy is plain text with the addresses of pictures and of the post", () => {
  const image = { url: `${ME}media/x.png`, mime: "image/png", alt: "A dot" };
  const { content, tags } = composeForNostr(post(ID.a, { content_md: "A *word* and [a link](https://a.example/)" }), page(ID.a), [image]);
  assert.equal(content, `A word and a link (https://a.example/)\n\n${image.url}\n\n${page(ID.a)}`);
  assert.deepEqual(tags, [["imeta", `url ${image.url}`, "m image/png", "alt A dot"]]);
  const link = post(ID.a, { kind: "thread", content_md: "# A title\n\nWords", asLink: true });
  assert.equal(composeForNostr(link, page(ID.a)).content, `A title\n\n${page(ID.a)}`);
});

test("posts once, continues a thread, and asks for deletion with the post", async () => {
  const { run, copy } = await setup();
  relays.broken.add("wss://two.example");
  const posts = [{ item: post(ID.a) }, { item: post(ID.b), follows: [ID.a] }, { item: post(ID.c), follows: [ID.a, ID.b] }];
  assert.deepEqual((await run(posts)).map(({ ok }) => ok), [true, true, true]);
  assert.deepEqual(await run(posts), []);
  assert.equal(relays.events.size, 3);
  assert.ok((await Promise.all(relays.seen)).every(Boolean));
  const [a, b, c] = await Promise.all([ID.a, ID.b, ID.c].map(copy));
  assert.match(a.url, /^https:\/\/primal\.net\/e\/note1[a-z0-9]{58}$/);
  const answered = (entry) => relays.events.get(entry.remoteId).tags.filter(([name]) => name === "e").map(([, id, , marker]) => [id, marker]);
  assert.deepEqual([answered(a), answered(b), answered(c)], [[], [[a.remoteId, "root"]], [[a.remoteId, "root"], [b.remoteId, "reply"]]]);

  assert.deepEqual(await run([{ item: post(ID.a, { version: 2, content_md: "Changed" }) }]), []);
  await run([{ item: post(ID.a, { kind: "withdrawn", version: 3 }) }]);
  assert.equal(relays.events.has(a.remoteId), false);
});

test("a copy whose answer was lost is found again", async () => {
  const { run, copy } = await setup();
  relays.silent = true;
  assert.equal((await run([{ item: post(ID.a) }]))[0].final, false);
  relays.silent = false;
  assert.equal((await run([{ item: post(ID.a) }], Date.now() + HOUR))[0].ok, true);
  assert.equal(relays.events.size, 1);
  assert.equal((await copy(ID.a)).status, "posted");
});

test("a refusal and a wrong key are reported, without the key", async () => {
  const { run } = await setup();
  relays.refuse = "blocked: no";
  const [refused] = await run([{ item: post(ID.a) }]);
  assert.deepEqual([refused.final, refused.message], [true, "No Nostr relay took the note: blocked: no; blocked: no"]);
  const wrong = await setup(`${NSEC}x`);
  const [answer] = await wrong.run([{ item: post(ID.a) }]);
  assert.match(answer.message, /^NOSTR_PRIVATE_KEY is not a private key/);
  assert.ok(!answer.message.includes(NSEC));
});
