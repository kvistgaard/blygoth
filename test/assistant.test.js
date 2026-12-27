import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { assist, openRequests } from "../src/assistant/assistant.js";
import { claude } from "../src/assistant/claude.js";
import { reportLines } from "../src/assistant/report.js";
import { check, combine, parseInstruction } from "../src/assistant/rules.js";
import { contentHash } from "../src/blyg/item.js";
import { marksIn, readMarks } from "../src/publish/marks.js";
import { publish, readPublished } from "../src/publish/publish.js";
import { keyOf } from "../src/reader/sync.js";
import { createStore } from "../src/store.js";
import { ID, ME, OTHER, makeItem } from "./helpers.js";

const NOW = Date.parse("2026-12-27T12:00:00Z");
const RECORD = "2026-12-27-12-00-ab12";

/** A blyg with an assistant that gives the answers in `answers`, in order. */
async function blyg(answers = [], { rules = "" } = {}) {
  const folder = await mkdtemp(path.join(tmpdir(), "blygoth-"));
  const output = path.join(folder, "site");
  const store = createStore(path.join(folder, "data"));
  for (const name of ["posts", "assistant"]) await mkdir(path.join(folder, name));
  await writeFile(path.join(folder, "assistant", "rules.md"), rules);
  await writeFile(path.join(folder, "settings.json"), JSON.stringify({ origin: ME, title: "My blyg", author: { name: "Me", url: ME, id: "https://me.example/#me" } }));
  const sent = [];
  const ask = async (request) => {
    sent.push(request);
    const next = answers.shift();
    if (next instanceof Error) throw next;
    if (typeof next === "object") return { text: JSON.stringify(next), model: "claude-opus-5-6", cost: 0.01 };
    return { text: `<passage>\n${next}\n</passage>`, model: "claude-opus-5-6", cost: 0.02 };
  };
  let number = 0;
  let day = 0;
  return {
    folder, output, store, sent, answers,
    file: (name) => readFile(path.join(folder, "posts", `${name}.md`), "utf8"),
    write: (name, text) => writeFile(path.join(folder, "posts", `${name}.md`), text),
    log: async () => (await readdir(path.join(folder, "assistant", "log")).catch(() => [])),
    record: (name = RECORD) => readFile(path.join(folder, "assistant", "log", `${name}.md`), "utf8"),
    assist: async () => assist({ folder, store, documents: (await readPublished(output)).documents, ask, now: () => NOW, suffix: () => (number++ ? `ab${12 + number}` : "ab12") }),
    publish: () => publish({ folder, output, store, commit: "abc123", now: NOW + 86_400_000 * ++day }),
    item: async (id) => JSON.parse(await readFile(path.join(output, "items", `${id}.json`), "utf8")),
    page: (name) => readFile(path.join(output, name, "index.html"), "utf8"),
  };
}
const post = (id, body, state = "publish") => `---\nid: ${id}\nstate: ${state}\n---\n${body}\n`;
const followed = (count) => Array.from({ length: count }, (_, i) => ({ number: i + 1, verdict: "followed", words: "no server", why: "It says so." }));

test("a request is answered in its place, checked, recorded and published only by the author", async () => {
  const site = await blyg(["The feed is a file, so it needs *no server*.", followed(2)], { rules: "Write plainly.\nnever: seamless, —\n" });
  const before = post(ID.a, "My own words.  \n\n[TK]\nSay why the feed needs no server.\nmax words: 12\n[/TK]\n\nMore of mine, `[TK]` in code.");
  await site.write("one", before);
  // Before the answer it cannot go online.
  assert.match((await site.publish()).problems[0].message, /request to the assistant/);

  const result = await site.assist();
  assert.deepEqual([result.written.length, result.refused.length, result.problems.length], [1, 0, 0]);
  const file = await site.file("one");
  assert.equal(file, before.replace("state: publish", "state: draft")
    .replace("max words: 12\n", `max words: 12\nrecord: [[${RECORD}]]\n[=]\nThe feed is a file, so it needs *no server*.\n`));
  assert.equal((await site.publish()).events.length, 0);
  assert.equal((await site.assist()).written.length, 0); // nothing is left to answer

  assert.match(site.sent[0].prompt, /My own words\.[\s\S]*\[WRITE HERE\][\s\S]*Write plainly[\s\S]*Say why/);
  const record = await site.record();
  for (const { system, prompt } of site.sent) assert.ok(record.includes(system) && record.includes(prompt));
  assert.match(record, /\| max words: 12 \| kept \| 10 words \|/);
  assert.match(record, /\| never: — \| kept \|/);
  assert.match(record, /AI's opinion, not a check[\s\S]*\| Write plainly\. \| followed \| “no server” \|/);

  await site.write("one", file.replace("state: draft", "state: publish"));
  assert.deepEqual((await site.publish()).problems, []);
  const item = await site.item(ID.a);
  assert.equal(item.content_md, "My own words.  \n\nThe feed is a file, so it needs *no server*.\n\nMore of mine, `[TK]` in code.");
  assert.equal(item.content_hash, contentHash(item.content_md));
  assert.deepEqual(item.generated, [{ sources: [], model: "claude-opus-5-6", at: "2026-12-27T12:00:00Z" }]);
  assert.equal(item.content_html, '<p>My own words.</p>\n<div class="blyg-tk-gen">\n<p>The feed is a file, so it needs <em>no server</em>.</p>\n</div>\n<p>More of mine, <code>[TK]</code> in code.</p>\n');
  assert.match(await site.page(`f/${ID.a}`), /written by AI, as stated by the author/);
  // No word of the instruction leaves the private repository.
  for (const name of await readdir(site.output, { recursive: true })) {
    if (/\.(?:html|json|jsonld|xml)$/.test(name)) assert.doesNotMatch(await readFile(path.join(site.output, name), "utf8"), /Say why|max words|ab12|\uE004|\uE002/);
  }
  assert.match(await site.record(), /published: \w{64}\n---[\s\S]*Published in version 1\n\n2026-\d\d-\d\dT12:00:00Z, from commit abc123\. The passage is as the assistant wrote it\./);
  assert.equal((await site.publish()).events.length, 0);
});

test("what the author changes in a passage is recorded and stays disclosed; without marks it is the author's", async () => {
  const site = await blyg(["Made by a machine."]);
  await site.write("one", post(ID.a, "Before [TK]max words: 5[/TK] after.", "draft"));
  await site.assist();
  assert.equal(site.sent.length, 1); // nothing to judge, so no second opinion
  const file = (await site.file("one")).replace("state: draft", "state: publish");
  await site.write("one", file.replace("by a machine", "by me"));
  await site.publish();
  const item = await site.item(ID.a);
  assert.equal(item.content_html, '<p>Before <span class="blyg-tk-gen">Made by me.</span> after.</p>\n');
  assert.equal(item.generated.length, 1);
  assert.match(await site.record(), /The author changed the passage:\n\n~~~text\nMade by me\.\n~~~/);

  await site.write("one", post(ID.a, "Before Made by me. after."));
  assert.equal((await site.publish()).events[0].version, 2);
  assert.equal("generated" in await site.item(ID.a), false);
});

test("a broken rule is tried once more, and then nothing is written", async () => {
  const site = await blyg(["One two three four.", "One two three.", "Far too many words here.", "Still too many words here."]);
  await site.write("one", post(ID.a, "[TK]max words: 3[/TK]"));
  assert.equal((await site.assist()).written.length, 1);
  assert.match(site.sent[1].prompt, /max words: 3 \(found: 4 words\)[\s\S]*One two three four/);
  assert.match(await site.record(), /## Answer 1[\s\S]*\*\*broken\*\*[\s\S]*## Answer 2/);

  const request = post(ID.b, "Mine\n\n[TK]\nmax words: 3\n[/TK]");
  await site.write("two", request);
  const { refused } = await site.assist();
  assert.equal(refused.length, 1);
  assert.equal(await site.file("two"), request);
  assert.match(await site.record(refused[0].record), /result: refused[\s\S]*Still too many/);
  // The same request is not paid for again.
  const again = await site.assist();
  assert.equal(site.sent.length, 4);
  assert.equal(again.refused[0].again, true);
  assert.match(reportLines(again)[0].text, /refused before/);
});

test("without an answer the post stays as it is and the others go on", async () => {
  const site = await blyg([new Error("Claude gave no answer: limit reached"), "Fine."]);
  const request = post(ID.a, "[TK]max words: 3[/TK]");
  await site.write("one", request);
  await site.write("two", request.replace(ID.a, ID.b));
  const { written, problems } = await site.assist();
  assert.deepEqual([written[0].post, problems], ["two", [{ post: "one", message: "Claude gave no answer: limit reached" }]]);
  assert.equal(await site.file("one"), request);
  assert.equal((await site.log()).length, 1);
});

test("several requests in one file, in the file's own line ends", async () => {
  const site = await blyg(["A", "B"]);
  await site.write("one", post(ID.a, "[TK]max words: 3[/TK]\n\nMine\n\n[TK]\nmax words: 4\n[/TK]").replaceAll("\n", "\r\n"));
  assert.equal((await site.assist()).written.length, 2);
  const file = await site.file("one");
  assert.equal(/[^\r]\n/.test(file), false);
  assert.match(site.sent[1].prompt, /<draft>\nA\r?\n\r?\nMine\r?\n\r?\n\[WRITE HERE\]/);
  await site.write("one", file.replace("draft", "publish"));
  await site.publish();
  assert.equal((await site.item(ID.a)).content_md, "A\n\nMine\n\nB");
});

test("a request that changed while the answer was written is left alone", async () => {
  const site = await blyg();
  await site.write("one", post(ID.a, "[TK]max words: 3[/TK]"));
  site.answers.push("A");
  const slow = await assist({
    folder: site.folder, store: site.store, documents: new Map(),
    ask: async () => { await site.write("one", post(ID.a, "[TK]max words: 9[/TK]")); return { text: "<passage>A</passage>", model: "m", cost: null }; },
  });
  assert.match(slow.problems[0].message, /changed in the meantime/);
  assert.equal(await site.file("one"), post(ID.a, "[TK]max words: 9[/TK]"));
});

test("sources are published posts, and readers are told which", async () => {
  const site = await blyg(["Drawn from both."]);
  await site.write("first post", post(ID.b, "# About feeds\n\nA feed is a file."));
  await site.write("hidden", post(ID.d, "Secret", "draft"));
  await site.publish();
  const key = keyOf({ type: "blyg", origin: OTHER });
  await site.store.write(`following/${key}`, { key, type: "blyg", origin: OTHER, title: "Other blyg" });
  await site.store.write(`items/${key}/${ID.c}`, makeItem(ID.c, { version: 4 }));
  await site.write("one", post(ID.a, `[TK]\nsource: about feeds, ${ID.c}\n[/TK]`));
  await site.write("two", post("7c9wk2mhq0v3xj8tn5rzfd41be", "[TK]source: hidden[/TK]"));
  const { problems } = await site.assist();
  assert.deepEqual(problems, [{ post: "two", message: "“source: hidden” is not published, so it cannot be a source" }]);
  assert.match(site.sent[0].prompt, /A feed is a file\.[\s\S]*Text of /);
  await site.write("one", (await site.file("one")).replace("draft", "publish"));
  await site.publish();
  const [{ sources }] = (await site.item(ID.a)).generated;
  assert.deepEqual(sources[0], { id: ID.b, version: 1 });
  assert.deepEqual([sources[1].origin, sources[1].id, sources[1].version, sources[1].cited.source], [OTHER, ID.c, 4, "Other blyg"]);
});

test("an assistant may write a whole thread, and quotes in it stay outside the disclosure", async () => {
  const site = await blyg();
  await site.write("quoted", post(ID.b, "Quoted words"));
  await site.write("one", post(ID.a, "[TK]\nAll of it\n[=]\n# A title\n\nText.\n\n![[quoted]]\n\n- a\n- b\n[/TK]"));
  await site.write("note", `---\nid: ${ID.c}\nstate: publish\nthread: a title\n---\nA note of mine\n`);
  const { problems, warnings } = await site.publish();
  assert.deepEqual(problems, []);
  assert.match(warnings[0].message, /no record/);
  const { kind, content_html, generated } = await site.item(ID.a);
  assert.equal(kind, "thread");
  assert.deepEqual(generated, [{ sources: [] }]);
  assert.match(content_html, /^<div class="blyg-tk-gen">\n<h1>A title<\/h1>\n<p>Text\.<\/p>\n<\/div>\n<blockquote[^>]*>\n<p>Quoted words<\/p>\n<\/blockquote>\n<div class="blyg-tk-gen">\n<ul>[\s\S]*<\/ul>\n<\/div>\n<blockquote/);
  assert.match(await site.page(`t/${ID.a}`), /<title>A title – My blyg<\/title>/);
  assert.match(await site.page(""), /<h1><a class="item-title"/);
});

test("marks that cut through the text are refused, others are not", async () => {
  const site = await blyg();
  const cases = {
    "**bold [TK]x[=]and** more[/TK]": false, "[a link]([TK]x[=]https://a.example/[/TK])": false, "![[TK]x[=]a[/TK]](https://a.example/a.png)": false,
    "[TK]\nx\n[=]\n~~~\nopen\n[/TK]": null, "a [TK]x[=]b\n\nc[/TK]": false,
    "**[TK]x[=]bold[/TK]** and _[TK]x[=]slanted[/TK]_": "<p><strong><span class=\"blyg-tk-gen\">bold</span></strong> and <em><span class=\"blyg-tk-gen\">slanted</span></em></p>\n",
    "See [TK]x[=]https://a.example/b[/TK].": '<p>See <span class="blyg-tk-gen"><a href="https://a.example/b">https://a.example/b</a></span>.</p>\n',
    "A [TK]x[=]_b_ and **c**[/TK] d": '<p>A <span class="blyg-tk-gen"><em>b</em> and <strong>c</strong></span> d</p>\n',
    "- a [TK]x[=]b[/TK]\n- c": '<ul>\n<li>a <span class="blyg-tk-gen">b</span></li>\n<li>c</li>\n</ul>\n',
    "Text[TK]x[=][/TK] stays": "<p>Text stays</p>\n",
  };
  for (const [body, html] of Object.entries(cases)) {
    await site.write("one", post(ID.a, body));
    const { problems } = await site.publish();
    if (html === null) assert.equal(problems.length, 1, body);
    else if (html === false) assert.match(problems[0]?.message ?? "", /cut through|lines of their own/, body);
    else assert.deepEqual([problems, (await site.item(ID.a)).content_html], [[], html], body);
  }
});

test("only closed marks outside code count", () => {
  assert.equal(marksIn("`[TK]a[/TK]` and\n```\n[TK]b[/TK]\n```\n[TK] open").length, 0);
  assert.deepEqual(marksIn("[TK]a `[/TK]` b[/TK]").map((m) => m.instruction), ["a `[/TK]` b"]);
  assert.equal(readMarks("a\n[TK]x[=]b[/TK]\nc").plain, "a\n\nb\n\nc");
});

test("rules are read from lines, and everything else is left to judge", () => {
  const standing = parseInstruction("# Voice\n\n- Short sentences.\n- never: seamless\n- max words: 200\n<!-- never: x -->");
  const both = combine(standing, parseInstruction("max words: 80\nmax word: 5\nnever: \"game changer\"\nBe kind."));
  assert.deepEqual(both, { rules: { never: ["seamless", "game changer"], "max words": 80 }, free: ["Short sentences.", "max word: 5", "Be kind."] });

  const broken = (passage, rules = {}, given = "", isBlock = true) => check(passage, { rules, given, isBlock }).filter(({ ok }) => !ok).map(({ rule }) => rule);
  assert.deepEqual(broken("A fine start."), []);
  assert.deepEqual(broken("Start with ART — now", { never: ["art", "—"], "must include": ["now", "later"] }), ["never: art", "never: —", "must include: later"]);
  assert.deepEqual(broken("A restart", { never: ["art", "start"] }), []);
  assert.deepEqual(broken("One &mdash; two", { never: ["—"] }), ["never: —"]);
  assert.equal(broken("See [this](https://x.example/a)").length, 1);
  assert.deepEqual(broken("See [this](https://x.example/a/)", {}, "https://x.example/a"), []);
  assert.deepEqual(broken("See https://x.example/a", { links: [] }, "https://x.example/a"), ["links: none"]);
  assert.equal(broken("They said “this was never said by them”.", {}, "nothing").length, 1);
  assert.deepEqual(broken("They said “this was said\nby them.”", {}, 'Text "This was said by them" here'), []);
  assert.equal(broken("a\n\nb", {}, "", false).length, 1);
  assert.equal(broken("x ![a](https://x.example/a.png)").length, 1);
  assert.equal(broken("").length, 1);
});

test("the second opinion is shown as an opinion, also when its quotation is false", async () => {
  const site = await blyg(["Short.", [{ number: 1, verdict: "followed", words: "never written", why: "x" }]]);
  await site.write("one", post(ID.a, "[TK]\nBe short.\nBe kind.\n[/TK]"));
  const [line] = reportLines(await site.assist());
  assert.match(line.text, /2 instructions are for you to judge\. The second opinion has doubts about: “Be short\.”, “Be kind\.”/);
  assert.match(await site.record(), /never written” \(\*\*not in the passage\*\*\)[\s\S]*\| Be kind\. \| unclear/);
});

test("withdrawn posts and posts without requests start nothing", async () => {
  const site = await blyg();
  await site.write("one", post(ID.a, "[TK]x[/TK]", "withdrawn"));
  await site.write("two", post(ID.b, "[TK]x"));
  assert.deepEqual(await openRequests(site.folder), []);
});

test("Claude Code gets the text, the key and nothing else", { skip: process.platform === "win32" }, async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "claude-"));
  const command = path.join(folder, "claude");
  const stand = async (body) => { await writeFile(command, `#!${process.execPath}\n${body}`); await chmod(command, 0o755); };
  await stand(`const { readFileSync, readdirSync } = require("node:fs");
    const seen = { input: readFileSync(0, "utf8"), arguments: process.argv.slice(2), env: Object.keys(process.env), files: readdirSync(".") };
    console.log(JSON.stringify({ is_error: false, result: JSON.stringify(seen), total_cost_usd: 0.5, modelUsage: { small: { outputTokens: 1 }, big: { outputTokens: 9 } } }));`);
  const ask = claude({ token: "t", command, env: { PATH: process.env.PATH, WEBSITE_KEY: "secret" } });
  const { text, model, cost } = await ask({ system: "S", prompt: "P".repeat(200_000) });
  const seen = JSON.parse(text);
  assert.deepEqual([model, cost, seen.input.length, seen.files], ["big", 0.5, 200_000, []]);
  assert.equal(seen.arguments[seen.arguments.indexOf("--tools") + 1], "");
  assert.ok(!seen.env.includes("WEBSITE_KEY") && seen.env.includes("CLAUDE_CODE_OAUTH_TOKEN"));
  await stand('console.log(JSON.stringify({ is_error: true, result: "Limit reached" })); process.exit(1);');
  await assert.rejects(ask({ system: "S", prompt: "P" }), /Limit reached/);
  await stand('console.error("broken"); process.exit(1);');
  await assert.rejects(ask({ system: "S", prompt: "P" }), /gave no answer: broken/);
});
