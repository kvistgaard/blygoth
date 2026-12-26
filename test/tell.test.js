import assert from "node:assert/strict";
import { test } from "node:test";
import { openIssues } from "../src/alerts/issues.js";
import { checkMentions } from "../src/mentions/check.js";
import { describeMentions } from "../src/mentions/metadata.js";
import { describeOwnBlyg } from "../src/mentions/verify.js";
import { CONTEXT } from "../src/publish/metadata.js";
import { ID, ME, OTHER, fakeWeb, makeItem, tempStore } from "./helpers.js";

const own = describeOwnBlyg(ME, [makeItem(ID.a, { origin: ME }), makeItem(ID.b, { origin: ME })]);
const MINE = own.pageOf(ID.a);
const MINE_TOO = own.pageOf(ID.b);
const theirs = `${OTHER}t/${ID.c}/`;
const mention = (relation, { target = ID.a, source, ...more } = {}) => ({
  target, relation, class: "response", status: "verified", read: false, at: "2026-12-26T10:00:00.000Z",
  source: { origin: OTHER, id: ID.c, version: 1, page: theirs, author: { name: "Other" }, ...source }, ...more,
});
const at = (id) => ({ "@id": id });

test("describes each mentioning post once, with addresses only", () => {
  const { document, warnings } = describeMentions({
    1: mention("link", { target: ID.b }), 2: mention("transclusion"),
    3: mention("stub", { source: { page: `${OTHER}f/1/` } }), 4: mention("fork", { source: { page: `${OTHER}f/2/` } }),
    5: mention("source", { source: { page: `${OTHER}f/3/` } }),
  }, own);
  assert.deepEqual(document, {
    "@context": CONTEXT,
    "@graph": [
      { "@id": `${OTHER}f/1/`, parentItem: at(MINE) },
      { "@id": `${OTHER}f/2/`, isBasedOn: at(MINE) },
      { "@id": `${OTHER}f/3/`, "dcterms:references": [at(MINE)] },
      { "@id": theirs, sharedContent: [at(MINE)], "dcterms:references": [at(MINE_TOO)] },
    ],
  });
  assert.deepEqual(warnings, []);
});

test("leaves out what was taken back, and pages outside the blyg they claim", () => {
  const { document, warnings } = describeMentions({
    1: mention("link", { status: "gone" }), 2: mention("link", { source: { page: MINE_TOO } }), 3: mention("link", { source: { page: null } }),
  }, own);
  assert.deepEqual(document["@graph"], []);
  assert.equal(warnings.length, 2);
});

/** GitHub's issues; `answer` may refuse a request with a status. */
function github(answer = () => null) {
  const issues = [];
  const fetchImpl = async (url, { method, body }) => {
    const issue = body && JSON.parse(body);
    const refused = answer(method, issue);
    if (refused) return new Response("{}", { status: refused });
    if (method === "GET") return Response.json(issues);
    issues.push(issue);
    return Response.json(issue, { status: 201 });
  };
  return { issues, open: (store) => openIssues({ store, own, token: "t", repository: "me/posts", fetchImpl }) };
}
async function storeWith(...mentions) {
  const store = await tempStore();
  await store.write("mentions", { mentions: Object.fromEntries(mentions.map((m, i) => [`key-${i}-`, m])) });
  return store;
}

test("opens one issue for each new mention, once", async () => {
  const store = await storeWith(mention("transclusion"), mention("link", { target: ID.b }), mention("stub", { status: "gone" }), mention("stub", { read: true }));
  const { issues, open } = github();
  assert.deepEqual(await open(store), { opened: 2, problem: null });
  assert.deepEqual(issues.map((issue) => issue.title), ["Other quoted your post", "Other linked to your post"]);
  assert.ok(issues[0].body.includes(`<${theirs}>`) && issues[0].body.includes(`<${MINE}>`));
  assert.deepEqual(issues[0].assignees, ["me"]);
  assert.equal((await open(store)).opened, 0);
  assert.equal(issues.length, 2);
});

test("a run that stopped before saving opens nothing twice", async () => {
  const { issues, open } = github();
  await open(await storeWith(mention("link")));
  const again = await storeWith(mention("link"));
  assert.equal((await open(again)).opened, 0);
  assert.equal(issues.length, 1);
  assert.ok((await again.read("mentions")).mentions["key-0-"].issueAt);
});

test("tries again after a refusal, and without an owner that cannot be assigned", async () => {
  const store = await storeWith(mention("link"));
  assert.match((await github(() => 403).open(store)).problem, /issues: write/);
  const { issues, open } = github((method, issue) => (issue?.assignees ? 422 : null));
  assert.equal((await open(store)).opened, 1);
  assert.equal(issues.length, 1);
});

test("a strange name cannot break the title or the page behind the link", async () => {
  const { issues, open } = github();
  await open(await storeWith(
    mention("link", { source: { author: { name: 7 }, page: "https://evil.example/" } }),
    mention("link", { source: { author: { name: "A\n\u202e B" } } }),
  ));
  assert.equal(issues[0].title, `${new URL(OTHER).hostname} linked to your post`);
  assert.ok(!issues[0].body.includes("evil"));
  assert.equal(issues[1].title, "A B linked to your post");
});

test("a mention that is found again stays told", async () => {
  const item = makeItem(ID.c, { links: [{ origin: ME, id: ID.a, version: 1 }] });
  const store = await tempStore();
  const followed = [{ key: "k", type: "blyg", origin: OTHER }];
  const check = () => checkMentions({ store, own, fetchUrl: fakeWeb(), followed, directory: false, changes: [{ subscription: "k", id: ID.c, kind: "thread" }] });
  await store.write(`items/k/${ID.c}`, { ...item, origin: OTHER });
  await check();
  const { open } = github();
  assert.equal((await open(store)).opened, 1);
  await check();
  assert.equal((await open(store)).opened, 0);
});
