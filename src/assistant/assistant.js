// The optional writing assistant: it answers the requests in the posts, and
// leaves the rest of each file and the decision to publish to the author.
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pageOf } from "../blyg/item.js";
import { captionOf, textContent } from "../publish/html.js";
import { heldItems } from "../publish/items.js";
import { marksIn } from "../publish/marks.js";
import { plainName, readPosts } from "../publish/sources.js";
import { reviewing, writing } from "./prompts.js";
import { hashOf, refusedRequests, writeRecord } from "./record.js";
import { check, combine, parseInstruction } from "./rules.js";

const ATTEMPTS = 2;
const HEAD = /^\uFEFF?\s*---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** The text of a post file without its settings, and where it starts. */
function textIn(file) {
  const start = HEAD.exec(file)?.[0].length ?? 0;
  return { start, text: file.slice(start) };
}
const openIn = (file) => marksIn(textIn(file).text).filter(({ passage, instruction }) => passage === null && instruction);

/** The files with requests in them: `[{ file, name, isWithdrawn }]`. */
export async function openRequests(folder) {
  const { posts } = await readPosts(folder);
  const found = [];
  for (const { file, name, state } of posts.values()) {
    if (state === "withdrawn") continue;
    if (openIn(await readFile(path.join(folder, "posts", file), "utf8")).length) found.push({ file, name });
  }
  return found;
}

/** The published post that a `source:` line names, with its version. */
function findSource(wanted, { posts, documents, held, now }) {
  const name = plainName(wanted.replace(/^\[\[(?:.*\/)?(.+?)(?:[|#].*)?\]\]$/, "$1"));
  const all = [...posts.values()];
  const byName = all.filter((post) => plainName(post.name) === name || post.id === name);
  const found = byName.length ? byName : all.filter((post) => post.title && plainName(post.title).includes(name));
  if (found.length > 1) throw new Error(`Several posts fit “source: ${wanted}”: ${found.map((post) => post.file).join(", ")}`);
  const doc = documents.get(found[0]?.id ?? name);
  if (doc && doc.kind !== "withdrawn") {
    return { name: wanted, version: doc.version, text: doc.content_md, reference: { id: doc.id, version: doc.version } };
  }
  // Readers are told which posts were used, so a source has to be one they can open.
  if (found.length) throw new Error(`“source: ${wanted}” is not published, so it cannot be a source`);
  const others = held.get(name) ?? [];
  if (others.length !== 1) throw new Error(`“source: ${wanted}” is not a post here or in the reader`);
  const [{ id, origin, version, html, page, source, author }] = others;
  return {
    name: wanted, version, text: textContent(html),
    reference: {
      origin, id, version,
      cited: { ...(source && { source }), ...(author && { author }), excerpt: captionOf(html, 160), url: page, retrieved: now },
    },
  };
}

/** The draft as the assistant sees it: other passages as text, and no instruction but its own. */
function draftAround(text, chosen) {
  let out = "";
  let from = 0;
  for (const mark of marksIn(text)) {
    out += text.slice(from, mark.start) + (mark.start === chosen.start ? "[WRITE HERE]" : mark.passage ?? "[…]");
    from = mark.end;
  }
  return (out + text.slice(from)).trim();
}

async function opinionOn(passage, { free, draft, sources, ask }) {
  if (!free.length) return { entries: [] };
  const sent = reviewing({ free, passage, draft, sources });
  let raw = null;
  try {
    const answer = await ask(sent);
    raw = answer.text;
    const given = JSON.parse(raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1));
    const flat = (text) => text.replace(/\s+/g, " ").trim();
    const entries = free.map((line, i) => {
      const entry = given.find(({ number }) => number === i + 1) ?? {};
      const words = flat(String(entry.words ?? ""));
      return {
        line, words, why: String(entry.why ?? ""), isThere: flat(passage).includes(words),
        verdict: ["followed", "not followed"].includes(entry.verdict) ? entry.verdict : "unclear",
      };
    });
    return { entries, sent, raw, cost: answer.cost };
  } catch (error) {
    return { entries: [], problem: error instanceof SyntaxError ? "the answer could not be read." : error.message, sent, raw };
  }
}

const stateDraft = (head) => (/^state[ \t]*:/im.test(head) ? head.replace(/^(state[ \t]*:)[^\r\n]*/im, "$1 draft") : head);

/** Put a passage in the place of its request. Fails if the request is no longer there. */
async function putInto(file, mark, passage, name) {
  const before = await readFile(file, "utf8");
  const { start, text } = textIn(before);
  const now = marksIn(text).find((other) => other.start === mark.start && other.passage === null && other.instruction === mark.instruction);
  if (!now) throw new Error("The post changed in the meantime");
  const line = before.includes("\r\n") ? "\r\n" : "\n";
  const answered = now.isBlock
    ? ["[TK]", now.instruction, `record: [[${name}]]`, "[=]", passage.replaceAll("\n", line), "[/TK]"].join(line)
    : `[TK]${now.instruction} record: [[${name}]][=]${passage}[/TK]`;
  const [head, tail] = [stateDraft(before.slice(0, start)) + text.slice(0, now.start), text.slice(now.end)];
  await writeFile(file, head + answered + tail);
  const after = await readFile(file, "utf8");
  if (after.length !== head.length + answered.length + tail.length || !after.startsWith(head) || !after.endsWith(tail)) {
    await writeFile(file, before);
    throw new Error("More than the passage would have changed, so the file was put back");
  }
}

const passageIn = (text) => (/<passage>([\s\S]*)<\/passage>/.exec(text)?.[1] ?? "").replace(/\r\n?/g, "\n").trim().normalize("NFC");

/**
 * Answer every request in the posts. Returns `{ written, refused, problems }`,
 * each a list with the name of the post.
 */
export async function assist({ folder, store, documents, ask, now = () => Date.now(), suffix = () => randomBytes(2).toString("hex") }) {
  const { posts } = await readPosts(folder);
  const held = await heldItems(store);
  const refusedBefore = await refusedRequests(folder);
  const standingText = (await readFile(path.join(folder, "assistant", "rules.md"), "utf8").catch(() => "")).replace(/<!--[\s\S]*?-->/g, "").trim();
  const standing = parseInstruction(standingText);
  const result = { written: [], refused: [], problems: [] };

  async function answer({ file, name: post }, mark, text) {
    const key = hashOf(`${post}\n${mark.instruction}\n${standingText}`);
    if (refusedBefore.has(key)) {
      result.refused.push({ post, record: refusedBefore.get(key), again: true });
      return;
    }
    const at = new Date(now()).toISOString().replace(/\.\d+Z$/, "Z");
    const { rules, free } = combine(standing, parseInstruction(mark.instruction));
    const sources = (rules.source ?? []).map((wanted) => findSource(wanted, { posts, documents, held, now: at }));
    const draft = draftAround(text, mark);
    const given = [draft, mark.instruction, standingText, ...sources.map((source) => source.text)].join("\n");

    const attempts = [];
    for (let failed = null; attempts.length < ATTEMPTS;) {
      const sent = writing({ instruction: mark.instruction, standing: standingText, draft, sources, isBlock: mark.isBlock, failed });
      const { text: raw, model, cost } = await ask(sent);
      const passage = passageIn(raw);
      const results = check(passage, { rules, given, isBlock: mark.isBlock });
      attempts.push({ sent, raw, passage, results, model, cost });
      const broken = results.filter(({ ok }) => !ok);
      if (!broken.length) break;
      failed = { passage, results: broken };
    }
    const { passage, results } = attempts.at(-1);
    const kept = results.every(({ ok }) => ok);
    const opinion = kept ? await opinionOn(passage, { free, draft, sources, ask }) : null;
    const costs = [...attempts, opinion].map((call) => call?.cost).filter((cost) => typeof cost === "number");
    const record = `${at.slice(0, 16).replace(/[:T]/g, "-")}-${suffix()}`;
    if (kept) await putInto(path.join(folder, "posts", file), mark, passage, record);
    await writeRecord(folder, record, {
      post, at, instruction: mark.instruction, attempts, sources, free, opinion, key, kept,
      cost: costs.length ? costs.reduce((a, b) => a + b) : null,
    });
    if (kept) result.written.push({ post, record, checked: results.length, opinion, free });
    else result.refused.push({ post, record, broken: results.filter(({ ok }) => !ok) });
  }

  for (const request of await openRequests(folder)) {
    // Each answer moves what follows it, so the file is read again; `done` counts what stays open.
    for (let done = 0; ;) {
      const { text } = textIn(await readFile(path.join(folder, "posts", request.file), "utf8"));
      const open = marksIn(text).filter(({ passage, instruction }) => passage === null && instruction);
      if (done >= open.length) break;
      try {
        await answer(request, open[done], text);
      } catch (error) {
        result.problems.push({ post: request.name, message: error.message });
      }
      const left = openIn(await readFile(path.join(folder, "posts", request.file), "utf8")).length;
      if (left === open.length) done += 1;
    }
  }
  return result;
}
