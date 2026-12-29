// Hoppers: the author's lists of posts on one subject (§2, §13.5). A post
// names its hoppers in its settings. Each hopper has a file in `hoppers/`
// that says whether readers may see it, and what it is about. No published
// post names a hopper, and nothing public names one that is private. When a
// hopper goes online, its address is written into its file, so that the file
// can have another name later and the page and the feed stay where they are.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pageOf } from "../blyg/item.js";
import MarkdownIt from "../vendor/markdown-it.js";
import { captionOf, escapeHtml, headingOf, textContent } from "./html.js";
import { cdata, rfc822 } from "./feed.js";

const FOLDER = "hoppers";
const STATES = { private: false, draft: false, public: true, publish: true, published: true };
const NEW = "---\nstate: private\n---\n";
const UNTOUCHED = /^---\r?\n(?:title: .*\r?\n)?state: private\r?\n---\r?\n$/;
const HEAD = /^\uFEFF?\s*---[ \t]*\r?\n(?:[\s\S]*?\n)?---[ \t]*(?:\r?\n|$)/;
const markdown = new MarkdownIt({ html: false, linkify: true });

/** The part of the address that stands for a hopper; names with the same one are the same hopper. */
export const slugOf = (name) => (name.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join("-");

/** Without the signs that a file name cannot hold on every system. */
const fileNameOf = (name) => name.replace(/[\\/:*?"<>|#^[\]\p{C}]+/gu, " ").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "");

/** `isPublic` is null where the file does not say it in a way that can be read. */
function parseHopper(name, source) {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimStart();
  const [head = "", settings = ""] = /^---[ \t]*\n([\s\S]*?\n)?---[ \t]*(?:\n|$)/.exec(text) ?? [];
  const hopper = { title: name, address: "", isPublic: false, description: "", problem: null };
  for (const line of settings.split("\n")) {
    const [, key, given] = /^([a-z]+)[ \t]*:[ \t]*(.*?)[ \t]*$/i.exec(line) ?? [];
    const value = given?.replace(/^(["'])(.*)\1$/, "$2");
    if (key?.toLowerCase() === "title") hopper.title = value || name;
    else if (key?.toLowerCase() === "address") hopper.address = slugOf(value);
    else if (key?.toLowerCase() === "state") {
      hopper.isPublic = STATES[value.toLowerCase()] ?? null;
      if (hopper.isPublic === null) hopper.problem = `“${line.trim()}” is not a possible value. Write private or public`;
    } else if (line.trim() && !line.startsWith("#") && !/^(?:aliases[ \t]*:|[ \t]*-[ \t])/i.test(line)) {
      hopper.problem = `“${line.trim()}” is not a setting of a hopper. The settings are state, title and address`;
    }
  }
  hopper.description = markdown.render(text.slice(head.length)).trim();
  return hopper;
}

/**
 * The hoppers that have a file, by address, and what is wrong with the files.
 * One without an address of its own has the one that its name makes, unless
 * another hopper has kept that from an earlier name.
 */
export async function readHoppers(folder) {
  const hoppers = new Map();
  const problems = [];
  const read = new Map();
  const files = await readdir(path.join(folder, FOLDER)).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return [];
  });
  for (const file of files.sort()) {
    if (!file.endsWith(".md") || file.startsWith(".") || /^readme\.md$/i.test(file)) continue;
    const name = file.slice(0, -3).normalize("NFC");
    const slug = slugOf(name);
    const report = (message) => problems.push({ id: `${FOLDER}/${name}`, message });
    if (!slug) report("The name needs a letter or a digit");
    else if (read.has(slug)) report(`${read.get(slug).file} is the same hopper`);
    else {
      const source = await readFile(path.join(folder, FOLDER, file), "utf8");
      const { problem, ...hopper } = parseHopper(name, source);
      if (problem) report(problem);
      const same = hopper.address && [...read.values()].find(({ address }) => address === hopper.address);
      if (same) {
        // Until the author decides, posts that name either file are in the one hopper.
        report(`${same.file} has the same address. Remove the line “address” from the newer of the two`);
        same.names.push(slug);
        read.set(slug, same);
      } else read.set(slug, { names: [slug], file, isUntouched: UNTOUCHED.test(source), isKept: Boolean(hopper.address), ...hopper });
    }
  }
  for (const hopper of read.values()) if (hopper.isKept) hoppers.set(hopper.address, hopper);
  for (const hopper of read.values()) {
    if (hopper.isKept) continue;
    [hopper.address] = hopper.names;
    for (let n = 2; hoppers.has(hopper.address); n++) hopper.address = `${hopper.names[0]}-${n}`;
    hoppers.set(hopper.address, hopper);
  }
  return { hoppers, problems };
}

/**
 * Which posts are in which hopper, and since when. `record` is what the run
 * before kept: `{ address: { id: time } }`. A post that is a draft again, cannot
 * be published or has lost its file stays where it was, as it does online. A
 * post may name a hopper as its file is called now, or by its address, which is
 * what is left of its first name.
 */
export function fillHoppers({ hoppers, posts, documents, record, isWrong, wasPublic, now }) {
  const at = new Date(now).toISOString().replace(/\.\d+Z$/, "Z");
  const members = {};
  const made = new Map();
  const byName = new Map([...hoppers.values()].flatMap(({ names, address }) => names.map((name) => [name, address])));
  const addressOf = (name) => byName.get(slugOf(name)) ?? slugOf(name);
  for (const [id, doc] of documents) {
    if (doc.kind === "withdrawn") continue;
    const post = posts.get(id);
    const names = post?.state === "publish" && !isWrong(id) ? post.hoppers : null;
    const addresses = names ? names.map(addressOf) : Object.keys(record).filter((address) => record[address][id]);
    names?.forEach((name) => {
      if (!hoppers.has(addressOf(name)) && !made.has(slugOf(name))) made.set(slugOf(name), name);
    });
    for (const address of addresses) (members[address] ??= {})[id] = record[address]?.[id] ?? at;
  }
  const shown = [...hoppers.values()]
    .filter(({ address, isPublic }) => members[address] && (isPublic ?? wasPublic(address)))
    .map(({ address, title, description }) => ({
      address, title, description, page: `h/${address}/`,
      members: Object.entries(members[address]).map(([id, joined]) => ({ doc: documents.get(id), joined }))
        .sort((a, b) => b.joined.localeCompare(a.joined) || b.doc.created.localeCompare(a.doc.created) || b.doc.id.localeCompare(a.doc.id)),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
  // The likely reason is a new name in the posts alone.
  const emptied = [...hoppers.values()].filter(({ address, isPublic }) => isPublic && !members[address] && wasPublic(address))
    .map(({ file }) => ({
      id: `${FOLDER}/${file.slice(0, -3)}`,
      message: "No post is in this hopper any more, so its page and feed are offline. To give a hopper another name, rename its file; the posts can keep the old name",
    }));
  return { shown, members, made, emptied };
}

/**
 * A file for each hopper that a post was the first to name. It is private, so
 * a misspelt name never comes online, and its file goes when no post has the
 * name any more, unless the author wrote in it. The file of a hopper that is
 * online for the first time gets its address.
 */
export async function keepHoppers(folder, { hoppers, members, made, shown }) {
  const place = path.join(folder, FOLDER);
  for (const { address, file, isUntouched } of hoppers.values()) {
    if (isUntouched && !members[address]) await rm(path.join(place, file));
  }
  for (const { address } of shown) {
    const { file, isKept } = hoppers.get(address);
    if (isKept) continue;
    const source = await readFile(path.join(place, file), "utf8");
    // An empty line “address” is replaced.
    const [head] = HEAD.exec(source) ?? [];
    if (!head) continue;
    const line = head.includes("\r\n") ? "\r\n" : "\n";
    const kept = head.replace(/^address[ \t]*:.*\r?\n/gim, "").replace(/(?=---[ \t]*\r?\n?$)/, `address: ${address}${line}`);
    await writeFile(path.join(place, file), kept + source.slice(head.length));
  }
  if (made.size) await mkdir(place, { recursive: true });
  for (const [slug, name] of made) {
    const file = slugOf(fileNameOf(name)) === slug ? fileNameOf(name) : slug;
    await writeFile(path.join(place, `${file}.md`), file === name ? NEW : NEW.replace("---\n", `---\ntitle: ${name}\n`), { flag: "wx" });
  }
}

/** The entries for the manifest (§6.1). */
export const listedHoppers = (shown) => shown.map(({ title, page }) => ({ title, page: encodeURI(page), feed: encodeURI(`${page}feed.xml`) }));

/** The feed of one hopper (§13.5): all of its posts, as excerpts, without Blygger's own elements. */
export function buildHopperFeed(settings, { address: name, title, page, description, members }) {
  const { origin } = settings;
  const address = escapeHtml(new URL(page, origin).href);
  const items = members.map(({ doc, joined }) => {
    const link = escapeHtml(pageOf(doc));
    return `<item>
<guid isPermaLink="false">${escapeHtml(`hopper:${name}:${origin}:${doc.id}`)}</guid>
<link>${link}</link>
<title>${escapeHtml(headingOf(doc.content_html) ?? (captionOf(doc.content_html, 80) || settings.title))}</title>
<description>${cdata(`<p>${escapeHtml(captionOf(doc.content_html, 280))}</p>\n<p><a href="${link}">Read it on ${escapeHtml(settings.title)}</a></p>`)}</description>
<pubDate>${rfc822(joined)}</pubDate>${doc.author?.name ? `\n<dc:creator>${escapeHtml(doc.author.name)}</dc:creator>` : ""}
</item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${escapeHtml(`${title} – ${settings.title}`)}</title>
<link>${address}</link>
<atom:link href="${address}feed.xml" rel="self" type="application/rss+xml"/>
<description>${escapeHtml(textContent(description).replaceAll("\n", " ") || title)}</description>
<language>${escapeHtml(settings.language)}</language>
<lastBuildDate>${rfc822(members[0].joined)}</lastBuildDate>
${items.join("\n")}
</channel>
</rss>
`;
}
