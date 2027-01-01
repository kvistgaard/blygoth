// One run: read the posts and what is published, publish what changed, and
// write the files that differ.
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pageOf, parseItem } from "../blyg/item.js";
import { ITEM_ID } from "../blyg/origin.js";
import { syndicationOf } from "../crosspost/engine.js";
import { shownResponses } from "../mentions/shown.js";
import { highlightCode } from "./code.js";
import { buildFeed, buildIndex, buildManifest } from "./feed.js";
import { historyOf } from "./history.js";
import { buildHopperFeed, fillHoppers, keepHoppers, listedHoppers, readHoppers } from "./hoppers.js";
import { heldItems, publishPosts } from "./items.js";
import { FILE as METADATA_FILE, buildMetadata, combined } from "./metadata.js";
import { metadataProblems } from "./metadata-check.js";
import { buildPages, faviconOf, subtitleText } from "./pages.js";
import { showsOnlyNotes } from "./post.js";
import { FOLDER as READING, readingFiles } from "./reading.js";
import { holdBack } from "./schedule.js";
import { aliasOf, keepRecord, keepTemplates, readPosts, readSettings } from "./sources.js";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../site");
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const absent = (error) => {
  if (error.code !== "ENOENT") throw error;
  return null;
};
const namesIn = async (folder) => (await readdir(folder).catch(absent)) ?? [];

/** Everything published so far. Damage stops the run: these files are the only record. */
export async function readPublished(output) {
  const documents = new Map();
  const pins = new Map();
  for (const name of await namesIn(path.join(output, "items"))) {
    const file = path.join(output, "items", name);
    if (ITEM_ID.test(name)) {
      for (const pin of await namesIn(file)) {
        if (/^v\d+\.json$/.test(pin)) pins.set(`${name}/${pin.slice(0, -5)}`, JSON.parse(await readFile(path.join(file, pin), "utf8")));
      }
    } else if (name.endsWith(".json") && name !== "index.json") {
      const { item, problem } = parseItem(await readFile(file, "utf8"));
      if (problem || `${item.id}.json` !== name) throw new Error(`${file} is damaged: ${problem ?? "another post's id"}`);
      documents.set(item.id, item);
    }
  }
  return { documents, pins };
}

/** Write a file only when it differs, and never leave half of one. */
async function put(output, name, content) {
  const file = path.join(output, name);
  const bytes = Buffer.from(content);
  if ((await readFile(file).catch(absent))?.equals(bytes)) return false;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, bytes);
  await rename(`${file}.tmp`, file);
  return true;
}

/**
 * `folder` holds settings.json, posts/ and pictures/; `output` is the
 * published blyg; `store` holds the reader's posts and the list of copies.
 * A `trial` changes nothing in `folder`.
 */
export async function publish({ folder, output, store, trial = false, now = Date.now() }) {
  const settings = await readSettings(folder);
  const { posts, problems: unreadable } = await readPosts(folder);
  holdBack(posts, { timezone: settings.timezone, now });
  const { documents, pins } = await readPublished(output);
  for (const { id, origin } of documents.values()) {
    if (origin !== settings.origin) throw new Error(`${id} was published at ${origin}, not at ${settings.origin}`);
  }
  // What was not decided by the author stays as it was published.
  for (const post of posts.values()) {
    const { page } = documents.get(post.id) ?? {};
    if (post.isGuess && page?.startsWith("t/")) post.kind = "thread";
    if (!post.isByQuote || !page) continue;
    post.isByQuote = false;
    if (page.startsWith("f/")) post.kind = "fragment";
  }
  const notes = [...posts.values()].filter((post) => post.isByQuote && showsOnlyNotes(post, (id) => posts.get(id)));
  for (const post of notes) post.kind = "fragment";
  const called = (id) => (documents.has(id) ? aliasOf(documents.get(id).content_html) : null);
  const formerAliases = new Map([...posts.keys()].map((id) => [id, called(id)]));
  const held = await heldItems(store);
  const { events, pinned, problems, warnings, pictures } = await publishPosts({
    posts, documents, pins, held, settings, folder, history: historyOf(output), now,
  });

  const ledger = await store.read("copies", {});
  for (const doc of documents.values()) {
    // Where the copies are is not a change of the post, so it needs no new version (§5.10).
    const syndication = syndicationOf(doc, ledger[doc.id]);
    if (syndication) doc.syndication = syndication;
    else delete doc.syndication;
  }

  const threadOf = (id) => [...documents.values()].find((doc) =>
    doc.kind === "thread" && doc.content_md.split("\n").includes(`![[${id}]]`))?.id ?? null;
  const about = (id) => posts.get(id) ?? { thread: threadOf(id) };
  const before = await readFile(path.join(output, "blyg.json"), "utf8").then(JSON.parse, absent);
  const saidBefore = await readFile(path.join(output, METADATA_FILE), "utf8").then(JSON.parse, absent);
  const topicsOf = (id) => {
    const post = posts.get(id);
    if (post && post.state !== "draft") return post.topics;
    // An unfinished or unreadable edit changes nothing online.
    const address = pageOf(documents.get(id));
    const node = saidBefore?.["@graph"].find((entry) => entry["@id"] === address);
    return node?.["dcterms:subject"]?.map((topic) => topic["@id"]) ?? [];
  };
  const isWrong = new Set(problems.map(({ id }) => id));
  const { hoppers, problems: wrongHoppers } = await readHoppers(folder);
  const filled = fillHoppers({
    hoppers, posts, documents, record: await store.read("hoppers", {}), isWrong: (id) => isWrong.has(id), now,
    wasPublic: (address) => (before?.hoppers ?? []).some(({ page }) => page === encodeURI(`h/${address}/`)),
  });
  const metadata = buildMetadata({ settings, documents, held, topicsOf });
  const files = new Map(pictures);
  for (const name of ["style.css", "theme.js", "times.js", "preview.js"]) files.set(name, await readFile(path.join(SITE, name)));
  const responses = settings.responses ? shownResponses((await store.read("mentions"))?.mentions) : new Map();
  for (const [name, html] of buildPages({ settings, documents, pins, about, copies: (id) => ledger[id] ?? {}, responses, metadata, hoppers: filled.shown })) files.set(name, await highlightCode(html));
  for (const [name, pin] of pins) files.set(`items/${name}.json`, json(pin));
  for (const [id, doc] of documents) files.set(`items/${id}.json`, json(doc));
  for (const [name, content] of await readingFiles(settings)) files.set(name, content);
  const favicon = faviconOf(settings);
  if (favicon) {
    const picture = await readFile(path.join(folder, "pictures", settings.favicon)).catch(absent);
    if (!picture) throw new Error(`settings.json: there is no file “${settings.favicon}” in the folder pictures, for \`favicon\``);
    files.set(favicon, picture);
  }
  files.set("items/index.json", json(buildIndex(documents)));
  files.set("feed.xml", buildFeed(settings, documents, { description: subtitleText(settings) }));
  files.set("blyg.json", json(buildManifest(settings, documents, before, now, listedHoppers(filled.shown))));
  for (const hopper of filled.shown) files.set(`${hopper.page}feed.xml`, buildHopperFeed(settings, hopper));

  files.set(METADATA_FILE, json(combined(metadata)));
  const faults = metadataProblems({ metadata, before: saidBefore, files, documents });
  if (faults.length) throw new Error(`Nothing was written, because the metadata is not right:\n${faults.join("\n")}`);

  if (!trial) {
    const isPublished = new Set(events.map(({ id }) => id));
    for (const post of posts.values()) {
      const { id, file, isNew, threadFile, isSettled } = post;
      await keepRecord(folder, {
        id, file, isSettled, ...(isPublished.has(id) && { isNew, threadFile }),
        // Files of drafts, and of posts that cannot be published, are still being written.
        ...(post.state !== "draft" && !isWrong.has(id) && { alias: called(id), formerAlias: formerAliases.get(id) }),
      });
    }
    await keepTemplates(folder, posts);
    await keepHoppers(folder, { hoppers, ...filled });
    await store.write("hoppers", filled.members);
  }
  let written = 0;
  // A blyg goes online with its first post, not empty.
  if (!documents.size) files.clear();
  for (const [name, content] of files) if (await put(output, name, content)) written += 1;
  for (const number of await namesIn(path.join(output, "page"))) {
    if (!files.has(`page/${number}/index.html`)) await rm(path.join(output, "page", number), { recursive: true });
  }
  // A hopper that is private or empty is no longer online.
  for (const slug of await namesIn(path.join(output, "h"))) {
    if (!files.has(`h/${slug}/index.html`)) await rm(path.join(output, "h", slug), { recursive: true });
  }
  for (const name of ["favicon.svg", "favicon.png"]) if (name !== favicon) await rm(path.join(output, name), { force: true });
  if (!settings.reading_page) await rm(path.join(output, READING), { recursive: true, force: true });
  if (events.some(({ kind }) => kind === "withdrawn")) await removeUnusedPictures(output, documents, pins);
  // Authors know their posts by the names of the files.
  const named = ({ id, message }) => ({
    id: posts.get(id)?.name ?? id,
    message: [...posts.values()].reduce((text, post) => text.replaceAll(post.id, post.name), message),
  });
  return { events, pinned, problems: [...unreadable, ...problems.map(named), ...wrongHoppers], warnings: [...warnings, ...metadata.warnings].map(named).concat(filled.emptied), written, documents, posts, settings,
    newHoppers: [...filled.made.values()],
  };
}

/** Pictures go with a withdrawn post, unless another post or a pinned version shows them. */
async function removeUnusedPictures(output, documents, pins) {
  const everything = [...documents.values(), ...pins.values()].map((doc) => doc.content_html).join("\n");
  for (const name of await namesIn(path.join(output, "media"))) {
    if (!everything.includes(`media/${name}`)) await rm(path.join(output, "media", name));
  }
}
