import assert from "node:assert/strict";
import { test } from "node:test";
import { answerIn, changesFor, examplesFrom, gapsIn, passageFrom, readable, requestFor, signed, sourcesOf, stepIn } from "../src/obsidian/fill.js";
import { fillGaps } from "../src/publish/gaps.js";
import { parsePost } from "../src/publish/sources.js";

const POST = "---\nstate: publish\nnetworks: bluesky\n---\nBefore.\n\n[TK]\nSum up [[one]] and [[two#Part|the other]]\n[/TK]\n\nAfter.\n";
const RESULT = { passage: "A [new] text.\n\nIn two parts.", model: "claude-opus-5-6", at: "2026-12-30T12:00:00Z" };

const applied = (text, changes) => changes.toReversed().reduce((whole, { from, to, text: words }) => whole.slice(0, from) + words + whole.slice(to), text);

test("a passage goes into its gap, and the post becomes a draft", () => {
  const [gap] = gapsIn(POST);
  assert.deepEqual(sourcesOf(gap.asked), ["one", "two"]);
  const filled = applied(POST, changesFor(POST, gap, RESULT));
  assert.equal(filled, "---\nstate: draft\nnetworks: bluesky\n---\nBefore.\n\n[TK]\nSum up [[one]] and [[two#Part|the other]]\n[= claude-opus-5-6, 2026-12-30T12:00:00Z]\nA [new] text.\n\nIn two parts.\n[/TK]\n\nAfter.\n");
  assert.equal(parsePost(null, filled).state, "draft");
  const { passages } = fillGaps(filled);
  assert.deepEqual(passages, [{ sources: [], model: "claude-opus-5-6", at: "2026-12-30T12:00:00Z" }]);

  const [again] = gapsIn(filled);
  assert.equal(again.written, RESULT.passage);
  const second = applied(filled, changesFor(filled, again, { ...RESULT, passage: "Shorter." }));
  assert.equal(gapsIn(second)[0].written, "Shorter.");
  assert.equal(second.match(/\[=/g).length, 1);
  assert.equal(readable(second), "Before.\n\nShorter.\n\nAfter.");
});

test("a gap within one line, one in code, and one that has changed", () => {
  const line = "[TK]Say it[/TK]\n\n```\n[TK]\nshown\n[/TK]\n```\n";
  assert.equal(gapsIn(line).length, 1);
  assert.equal(applied(line, changesFor(line, gapsIn(line)[0], RESULT)).split("\n\n```")[0], "[TK]Say it\n[= claude-opus-5-6, 2026-12-30T12:00:00Z]\nA [new] text.\n\nIn two parts.\n[/TK]");
  assert.equal(changesFor(line, { asked: "Something else", written: "", index: 5, count: 6 }, RESULT), null);
});

test("the AI gets the request, the posts and the place, and no settings", () => {
  const [gap] = gapsIn(POST);
  const request = requestFor(POST, gap, [{ name: "one", text: "The first." }]);
  assert.match(request, /Sum up \[\[one\]\]/);
  assert.match(request, /The first\./);
  assert.match(request, /Before\.\n\n<<< WRITE THIS PASSAGE >>>\n\nAfter\./);
  assert.doesNotMatch(request, /bluesky|\[TK\]/);
});

test("answers that are refused or cleaned", () => {
  assert.equal(passageFrom("From [[one|the first]] [TK]\n![[two]]\nEnd"), "From the first \n\nEnd");
  assert.throws(() => passageFrom("CANNOT: this is a picture"), /this is a picture/);
  assert.throws(() => passageFrom("I looked.\n\n<passage>\nCANNOT: no page says it\n</passage>"), /no page says it/);
  assert.equal(passageFrom("I looked it up.\n<passage>\nThe [first use](https://example.org/).\n</passage>\nDone."), "The [first use](https://example.org/).");
  assert.throws(() => answerIn("no JSON"), /no answer/);
  assert.throws(() => answerIn('{"type":"result","is_error":true,"result":"Not signed in"}'), /Not signed in/);
});

test("the answer names the pages that were opened, not those in the text or those that failed", () => {
  const opens = (id, url) => ({ type: "assistant", message: { model: "claude-opus-5-6", content: [{ type: "tool_use", id, name: "WebFetch", input: { url } }] } });
  const gives = (id, content, more, code) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, ...more }] }, tool_use_result: { code } });
  const answer = answerIn([
    { type: "system", subtype: "init" },
    opens("a", "https://one.example/a,b#part"), gives("a", "Words", {}, 200),
    opens("b", "https://two.example/"), gives("b", "Error", { is_error: true }),
    opens("c", "https://three.example/"), gives("c", "Not found", {}, 404),
    opens("d", "https://four.example/"), gives("d", "REDIRECT DETECTED: …", {}, 200),
    { type: "assistant", message: { model: "claude-opus-5-6", content: [{ type: "text", text: "Yes." }] } },
    { type: "result", result: "<passage>[Yes](https://five.example/).</passage>" },
  ].map((one) => JSON.stringify(one)).join("\n"));
  assert.deepEqual(answer, { passage: "[Yes](https://five.example/).", model: "claude-opus-5-6", pages: ["https://one.example/a%2Cb"] });
  const [gap] = gapsIn(POST);
  const filled = applied(POST, changesFor(POST, gap, { ...answer, at: RESULT.at }));
  assert.deepEqual(fillGaps(filled).passages[0].pages, ["https://one.example/a%2Cb"]);
});

test("the button can say what Claude is doing", () => {
  const step = (message) => stepIn(JSON.stringify(message));
  const uses = (name, input) => ({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
  assert.equal(step(uses("WebSearch", { query: "first weblog" })), "Searching for “first weblog”");
  assert.equal(step(uses("WebFetch", { url: "https://www.example.org/page" })), "Reading example.org");
  assert.equal(step({ type: "user", message: { content: [] } }), "Thinking");
  assert.equal(step({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text" } } }), "Writing");
  assert.equal(step({ type: "stream_event", event: { type: "content_block_delta" } }), null);
  assert.equal(step({ type: "system" }), null);
  assert.equal(stepIn("no JSON"), null);
});

test("the author's own words show how the author writes", () => {
  const post = "---\nstate: publish\n---\n# Title\n\nI need to take a closer look at [[one|this post]] tomorrow.\n\n> Words of someone else\n\n[TK]\nask\n[= claude, 2026-12-30T12:00:00Z]\nWords of an AI.\n[/TK]\n\n![a picture](x.png)\n";
  assert.deepEqual(examplesFrom([post, "---\nstate: publish\n---\n# Only a title\n"]), ["I need to take a closer look at this post tomorrow."]);
  assert.equal(examplesFrom(Array(20).fill("word ".repeat(2000))).join("").length <= 12000, true);
  const [gap] = gapsIn(POST);
  const request = requestFor(POST, gap, [], ["I write like this."]);
  assert.match(request, /the way the author writes in the examples below/);
  assert.match(request, /--- example ---\nI write like this\./);
  assert.match(requestFor(POST, gap, []), /the way the author writes around the gap/);
});

test("the author can change the post while the AI writes", () => {
  const [gap] = gapsIn(POST);
  const changed = POST.replace("Sum up", "In short, sum up").replace("Before.", "Long before.");
  const [filled] = gapsIn(applied(changed, changesFor(changed, gap, RESULT)));
  assert.match(filled.asked, /^In short/);
  assert.equal(filled.written, RESULT.passage);
  const own = POST.replace("[/TK]", "[=]\nMy own try\n[/TK]");
  assert.equal(changesFor(own, gap, RESULT), null);
  assert.equal(changesFor("Nothing left.", gap, RESULT), null);
  const pasted = POST.replace("[/TK]", `${signed(RESULT)}\n[/TK]`);
  assert.equal(fillGaps(pasted).passages[0].model, "claude-opus-5-6");
});
