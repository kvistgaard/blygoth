import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { publish } from "../src/publish/publish.js";
import { parsePost } from "../src/publish/sources.js";
import { createStore } from "../src/store.js";
import { answer, collect } from "../src/write/collect.js";
import { readComment, readForm } from "../src/write/form.js";
import { github } from "../src/write/github.js";
import { ME } from "./helpers.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const LABELS = { withdrawn: "Withdrawn post", untitled: "Post" };
const PICTURE = "5b9e3a52-2f4c-4d0e-9a41-0123456789ab";

/** What GitHub makes of a form, as far as known from its documentation. */
const form = (heading, text, { networks = [], what = "Publish now", changed = "_No response_", top = null } = {}) => [
  `### ${heading}`, text,
  "### Also post to", ["Bluesky", "Mastodon", "Substack Notes", "X", "LinkedIn"].map((name) => `- [${networks.includes(name) ? "x" : " "}] ${name}`).join("\n"),
  ...(top === null ? [] : ["### Place on the blyg", `- [${top ? "x" : " "}] Keep at the top`]),
  "### What to do", what, "### What changed", changed,
].join("\n\n").replace(/\n/g, "\r\n");

async function desk() {
  const folder = await mkdtemp(path.join(tmpdir(), "blygoth-"));
  await writeFile(path.join(folder, "settings.json"), JSON.stringify({ origin: ME, title: "My blyg", author: { name: "Me", id: `${ME}#me` } }));
  const store = createStore(path.join(folder, "data"));
  const issues = [];
  const removed = [];
  let clock = 0;
  const touch = (issue) => { issue.updated_at = new Date(Date.parse("2026-12-26T12:00:00Z") + 1000 * clock++).toISOString(); };
  const api = {
    issues: async ({ since }) => issues.filter((issue) => !since || issue.updated_at >= since).sort((a, b) => a.updated_at.localeCompare(b.updated_at)),
    comments: async (number) => issues.find((issue) => issue.number === number).list,
    async answer(number, body) {
      const issue = issues.find((one) => one.number === Number(number));
      const comment = { id: 1000 + clock, body, user: { login: "github-actions[bot]" } };
      issue.list.push(comment);
      issue.comments += 1;
      touch(issue);
      return comment;
    },
    async removeAnswer(id) {
      removed.push(id);
      for (const issue of issues) issue.list = issue.list.filter((comment) => comment.id !== id);
    },
    async rename(number, title) { issues.find((issue) => issue.number === Number(number)).title = title; },
  };
  const fetchUrl = async (url) => ({ status: url.includes("jwt=ok&x") ? 200 : 404, body: PNG });
  return {
    folder, store, issues, removed,
    open(title, body, login = "me", more = {}) {
      const issue = { number: issues.length + 1, title, body, user: { login }, comments: 0, list: [], ...more };
      issues.push(issue);
      touch(issue);
      return issue;
    },
    comment(issue, body, login = "me") {
      const comment = { id: 100 + clock, body, user: { login } };
      issue.list.push(comment);
      issue.comments += 1;
      touch(issue);
      return comment;
    },
    edit(issue, entry, body) { entry.body = body; touch(issue); },
    async run({ online = true } = {}) {
      const count = await collect({ api, owner: "Me", folder, store, fetchUrl });
      const result = online ? await publish({ folder, output: path.join(folder, "site"), store, now: Date.parse("2026-12-26T12:00:00Z") + 60_000 * clock }) : null;
      await answer({ api, folder, store, documents: result?.documents ?? null, problems: await store.read("problems", {}), labels: LABELS });
      return { count, documents: result?.documents };
    },
    last: (issue) => issue.list.at(-1)?.body,
  };
}

test("what a form says", () => {
  const body = form("Opening text", "One\n\n### Also post to\n\nTwo", { networks: ["Bluesky", "Substack Notes"], top: true, changed: "A  typo" });
  assert.deepEqual(readForm(body), {
    kind: "thread", text: "One\n\n### Also post to\n\nTwo", networks: ["bluesky", "substack"], top: true, state: "publish", note: "A typo",
  });
  assert.equal(readForm(form("Note", "x", { what: "Save as draft" })).state, "draft");
  assert.equal(readForm(form("Note", "x", { what: "withdraw" })).state, "withdrawn");
  assert.equal(readForm("Just text"), null);
  assert.deepEqual(readComment("Draft\r\nHello"), { state: "draft", text: "Hello" });
  assert.deepEqual(readComment("Draft of a law"), { state: "publish", text: "Draft of a law" });
});

test("the forms ask what the program reads", async () => {
  for (const [name, heading] of [["note", "Note"], ["thread", "Opening text"]]) {
    const source = await readFile(new URL(`../setup/blygoth-data/.github/ISSUE_TEMPLATE/${name}.yml`, import.meta.url), "utf8");
    const labels = [...source.matchAll(/label: (.+)$/gm)].map(([, label]) => label);
    assert.deepEqual(labels, [heading, "Also post to", "Bluesky", "Mastodon", "Substack Notes", "X", "LinkedIn",
      ...(name === "thread" ? ["Place on the blyg", "Keep at the top"] : []), "What to do", "What changed"]);
  }
});

test("a note is written, changed and withdrawn from GitHub", async () => {
  const site = await desk();
  const issue = site.open("Note", form("Note", "Autonomy is not independence.", { networks: ["Mastodon"] }));
  const { documents } = await site.run();
  const [doc] = documents.values();
  assert.equal(doc.content_md, "Autonomy is not independence.");
  assert.match(site.last(issue), new RegExp(`Online at ${ME}f/${doc.id}/\\.`));
  assert.equal(issue.title, "Autonomy is not independence.");
  assert.equal((await site.run()).count, 0);
  assert.equal(issue.list.length, 1);

  const file = path.join(site.folder, "posts", `${doc.id}.md`);
  await writeFile(file, (await readFile(file, "utf8")).replace("---\n\n", "language: bg\n---\n\n"));
  site.edit(issue, issue, form("Note", "Autonomy is not isolation.", { changed: "Better word" }));
  const second = (await site.run()).documents.get(doc.id);
  assert.deepEqual([second.version, second.changelog[1].note], [2, "Better word"]);
  assert.match(site.last(issue), /version 2/);
  assert.equal(issue.list.length, 1, "only the newest answer stays");
  const post = parsePost(doc.id, await readFile(file, "utf8"));
  assert.deepEqual([post.language, post.networks], ["bg", []]);

  site.edit(issue, issue, form("Note", "Autonomy is not isolation.", { what: "Withdraw" }));
  assert.equal((await site.run()).documents.get(doc.id).kind, "withdrawn");
  assert.equal(site.last(issue), "Withdrawn.");
});

test("comments add notes to a thread", async () => {
  const site = await desk();
  const issue = site.open("Building", form("Opening text", "What this is about.", { networks: ["Bluesky"], top: false }));
  await site.run();
  const first = site.comment(issue, "First note");
  site.comment(issue, "Not mine", "someone");
  await site.run();
  site.comment(issue, "draft\nSecond note\n\nMore");
  const { documents } = await site.run();
  const thread = [...documents.values()].find((doc) => doc.kind === "thread");
  assert.match(thread.content_md, /^# Building\n\nWhat this is about\.\n\n!\[\[\w{26}\]\]$/);
  assert.equal(documents.size, 2);
  assert.match(site.last(issue), /“Second note”: Saved as a draft/);
  const { entries } = await site.store.read("written");
  const noteFile = path.join(site.folder, "posts", `${entries[`comment/${first.id}`].id}.md`);
  assert.deepEqual(parsePost("x", await readFile(noteFile, "utf8")).networks, ["bluesky"]);

  // Another network for the thread is not for notes that are already out.
  site.edit(issue, issue, form("Opening text", "What this is about.", { networks: ["Bluesky", "X"], top: true }));
  site.edit(issue, first, "First note, corrected");
  await site.run();
  const note = parsePost("x", await readFile(noteFile, "utf8"));
  assert.deepEqual([note.networks, note.body], [["bluesky"], "First note, corrected"]);
  assert.match((await readFile(path.join(site.folder, "site", "index.html"), "utf8")), /Kept at top/);
  site.edit(issue, first, "withdraw");
  assert.equal((await site.run()).documents.get(entries[`comment/${first.id}`].id).kind, "withdrawn");
});

test("pictures move to the pictures folder", async () => {
  const site = await desk();
  const address = `https://github.com/user-attachments/assets/${PICTURE}`;
  const signed = `<img src="https://private-user-images.githubusercontent.com/1/2-${PICTURE}.png?jwt=ok&amp;x=1">`;
  const issue = site.open("Note", form("Note", `<img width="9" alt="Image" src="${address}" />\n\n![A [small\\] dot](${address})`), "me", { body_html: signed });
  const [doc] = (await site.run()).documents.values();
  assert.deepEqual(await readdir(path.join(site.folder, "pictures")), [`${PICTURE}.png`]);
  assert.match(doc.content_md, /^!\[\]\(media\/\w+\.png\)\n\n!\[A \[small\\\] dot\]\(media/);
  assert.match(site.last(issue), /has no description/);

  const lost = site.open("Note", form("Note", `![x](${address.replace("5b", "6b")})`));
  const film = site.open("Note", form("Note", address));
  await site.run();
  assert.match(site.last(lost), /could not be downloaded/);
  assert.match(site.last(film), /Only pictures/);
});

test("what cannot be published is answered, and nothing goes online while publishing is off", async () => {
  const site = await desk();
  const plain = site.open("A question", "Just text");
  const foreign = site.open("Note", form("Note", "Hello"), "someone");
  const quoting = site.open("Note", form("Note", "![[7c9wk2mhq0v3xj8tn5rzfd41ba]]"));
  await site.run({ online: false });
  assert.match(site.last(plain), /not written with one of the two forms/);
  assert.equal(site.last(foreign), undefined);
  assert.match(site.last(quoting), /switched off/);
  assert.equal(existsSync(path.join(site.folder, "site")), false);

  site.edit(quoting, quoting, form("Note", "![[7c9wk2mhq0v3xj8tn5rzfd41ba]] "));
  site.comment(quoting, "A comment");
  await site.run();
  assert.match(site.last(quoting), /Only comments on a thread[\s\S]*Not published.*Only a thread can quote/);
  assert.equal(plain.list.length, 1);
});

test("requests to GitHub", async () => {
  const log = [];
  const replies = [Array(100).fill({}), [{}], { id: 7 }, null];
  const api = github({
    token: "t", repository: "me/data",
    fetchImpl: async (url, { method, headers }) => {
      log.push(`${method} ${url.slice("https://api.github.com/repos/me/data/".length)}`);
      assert.equal(headers.authorization, "Bearer t");
      const reply = replies.shift();
      return new Response(reply && JSON.stringify(reply), { status: { POST: 201, DELETE: reply ? 204 : 404 }[method] ?? 200 });
    },
  });
  assert.equal((await api.issues({ author: "me", since: "2026-01-01T00:00:00Z" })).length, 101);
  assert.equal((await api.answer(3, "x")).id, 7);
  await api.removeAnswer(7);
  assert.deepEqual(log, [
    "GET issues?state=all&sort=updated&direction=asc&creator=me&since=2026-01-01T00:00:00Z&per_page=100&page=1",
    "GET issues?state=all&sort=updated&direction=asc&creator=me&since=2026-01-01T00:00:00Z&per_page=100&page=2",
    "POST issues/3/comments", "DELETE issues/comments/7",
  ]);
});
