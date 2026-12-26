import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { metadataProblems } from "../src/publish/metadata-check.js";
import { blockFor, blocksIn, buildMetadata, combined, nameOf, workAddress } from "../src/publish/metadata.js";
import { render } from "../src/publish/markdown.js";
import { ID, ME, OTHER, makeItem } from "./helpers.js";

const LABELS = { withdrawn: "Withdrawn post", untitled: "Post" };
const WORKS = [{ prefix: "https://essays.example/p/" }, { prefix: "https://me.example/slides/" }, { prefix: "https://old.example/", keep: ["p"] }];
const settings = { origin: ME, title: "My blyg", authorId: "https://me.example/#me", works: WORKS, labels: LABELS };
const REMOTE = "1vgtgz0gq5b2c9k7d3m8r4n6xy";
const page = `${OTHER}f/${REMOTE}/`;

const describe = (items, { held = new Map(), topics = {} } = {}) => buildMetadata({
  settings, documents: new Map(items.map((item) => [item.id, item])), held, topicsOf: (id) => topics[id] ?? [],
});

// The samples and their results come from the design of the metadata.
test("the design's samples", async () => {
  const { items, combined: expected } = JSON.parse(await readFile(new URL("fixtures/metadata.json", import.meta.url), "utf8"));
  const held = new Map([[REMOTE, [{ origin: OTHER, page }]]]);
  const topics = { [ID.a]: ["https://example.org/concept/autonomy"] };
  const metadata = describe(items, { held, topics });
  assert.deepEqual(metadata.warnings, []);
  assert.deepEqual(combined(metadata), expected);
  assert.deepEqual(Object.keys(metadata.posts.get(ID.a)), Object.keys(expected["@graph"][2]));

  const { syndication, ...uncopied } = items[0];
  const { workExample, ...before } = expected["@graph"][2];
  assert.ok(syndication && workExample);
  assert.deepEqual(describe([uncopied], { topics }).posts.get(ID.a), before);
});

test("the name of a post", () => {
  const quoted = { id: REMOTE, version: 1, origin: OTHER, html: "<p>Quoted</p>", page };
  const cases = [
    ["Autonomy is not independence.", "Autonomy is not independence."],
    ["# Autonomy and cohesion\n\nMore text", "Autonomy and cohesion"],
    [`![[${REMOTE}]]\n\nI see it **differently**.`, "I see it differently."],
    ["![A bridge in fog](media/x.jpg)", "A bridge in fog"],
    ["![](media/x.jpg)", "Post, 2027-01-10"],
    ["Every protocol that wins a layer hands somebody the right to build on top of it, and nobody voted for them.",
      "Every protocol that wins a layer hands somebody the right to build on top of…"],
    ["Автономията не е независимост. Тя е способността да се вземат информирани и непринудени решения, казва той.",
      "Автономията не е независимост. Тя е способността да се вземат информирани и…"],
    ["x".repeat(80), "x".repeat(80)],
    ["x".repeat(81), `${"x".repeat(79)}…`],
    [`${"x".repeat(77)}, and`, `${"x".repeat(77)}…`],
    [`${"x".repeat(79)} y`, `${"x".repeat(79)}…`],
    ["🌉\n\n![5 < 6 & more](media/x.jpg)", "5 < 6 & more"],
  ];
  for (const [text, name] of cases) {
    const { html } = render(text, { origin: ME, kind: "thread", find: () => quoted });
    assert.equal(nameOf({ kind: "thread", created: "2027-01-10T09:30:00Z", content_html: html }, LABELS), name);
  }
});

test("links to the author's other works", () => {
  for (const [link, recorded] of [
    ["https://essays.example/p/one-way?utm_source=share&r=ab1#footnote-2", "https://essays.example/p/one-way"],
    ["https://me.example/slides/talk/2026/#/5", "https://me.example/slides/talk/2026/"],
    ["https://old.example/?p=230&utm_medium=x", "https://old.example/?p=230"],
    ["https://example.com/a", null],
  ]) assert.equal(workAddress(link, WORKS), recorded);

  const quote = `<blockquote class="blyg-transclusion" data-blyg-id="${ID.b}" data-blyg-version="1">\n<p><a href="https://essays.example/p/quoted">x</a></p>\n</blockquote>\n`;
  const post = makeItem(ID.a, {
    origin: ME, content_html: `${quote}<p><a href="https://essays.example/p/a#1">x</a> <a href="https://essays.example/p/a">y</a></p>`,
    stub_of: { url: "https://essays.example/p/b?utm_source=x" }, links: [{ id: ID.b }, { id: ID.a }],
    transclusions: [{ id: ID.b, version: 1 }], forked_from: { origin: ME, id: ID.b, version: 1 },
  });
  const node = describe([post, makeItem(ID.b, { origin: ME })]).posts.get(ID.a);
  const own = { "@id": `${ME}f/${ID.b}/` };
  assert.deepEqual(node["dcterms:references"], [own, { "@id": "https://essays.example/p/a" }]);
  assert.deepEqual([node.parentItem, node.sharedContent, node.isBasedOn], [{ "@id": "https://essays.example/p/b" }, [own], own]);
});

test("a post of someone else is named by its page or not at all", () => {
  const file = `${OTHER}items/${REMOTE}.json`;
  const post = (href) => makeItem(ID.a, { origin: ME, content_html: `<p><a href="${href}">x</a></p>`, links: [{ id: REMOTE, origin: OTHER }] });
  assert.deepEqual(describe([post(page)]).posts.get(ID.a)["dcterms:references"], [{ "@id": page }]);
  const unknown = describe([post(file)], { held: new Map([[REMOTE, [{ origin: OTHER, page: file }]]]) });
  assert.equal("dcterms:references" in unknown.posts.get(ID.a), false);
  assert.match(unknown.warnings[0].message, /is not known/);
});

test("the checks before publishing notice every kind of fault", () => {
  const post = makeItem(ID.a, { origin: ME, content_html: "<p>One</p><p>Two &lt; three</p>" });
  const documents = new Map([[ID.a, post]]);
  const attempt = ({ change = () => {}, html = "<p>One</p><p>Two &lt; three</p>", before = null, block } = {}) => {
    const metadata = structuredClone(describe([post]));
    const node = metadata.posts.get(ID.a);
    change(node, metadata);
    const files = new Map([["index.html", blockFor(metadata.blyg)], [`f/${ID.a}/index.html`, (block ?? blockFor(node)) + html]]);
    return metadataProblems({ metadata, before, files, documents }).join("\n");
  };
  assert.equal(attempt(), "");
  for (const [fault, options] of [
    [/unknown key nam/, { change: (node) => { node.nam = "x"; } }],
    [/has no name/, { change: (node) => { delete node.name; } }],
    [/name is empty/, { change: (node) => { node.name = ""; } }],
    [/sharedContent is empty/, { change: (node) => { node.sharedContent = []; } }],
    [/not a web address/, { change: (node) => { node.author = { "@id": "me" }; } }],
    [/not a list of references/, { change: (node) => { node.workExample = [{ "@id": "https://x.example/" }]; } }],
    [/whether it is withdrawn/, { change: (node) => { node.creativeWorkStatus = "Withdrawn"; } }],
    [/same address/, { change: (node, { posts }) => { posts.set(ID.b, node); documents.set(ID.b, post); } }],
    [/is missing now/, { before: { "@graph": [{ "@id": `${ME}f/${ID.b}/` }] } }],
    [/something else/, { block: "" }],
    [/does not show “Two < three”/, { html: "<p>One</p>" }],
    [/from a folder/, { html: '<p>One</p><p>Two &lt; three</p><img alt="" src="/a.png">' }],
    [/no page of its own/, { change: (node) => { node["@id"] = node.url = `${ME}elsewhere/`; } }],
  ]) assert.match(attempt(options), fault);
});

test("a block cannot end its own script", () => {
  const block = blockFor({ name: "</script><b>" });
  assert.equal(block.match(/<\/script>/g).length, 1);
  assert.equal(blocksIn(block)[0].name, "</script><b>");
});
