// What the author writes: one settings file, and one Markdown file per post
// that starts with a few lines of settings of its own.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ITEM_ID, canonicalOrigin } from "../blyg/origin.js";
import { LIMITS, USUAL_COPIES, styleOf } from "../crosspost/rules.js";
import { captionOf } from "./html.js";
import { keysOf, writingKey } from "./approval.js";
import { PostError } from "./error.js";
import { NETWORKS, STYLES, isAddress, linkerFor, parsePost } from "./post.js";

// X allows more to those who pay for it.
const X_LIMIT = { least: LIMITS.x.characters, most: 25_000 };
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
/** A new item id: 128 random bits in Crockford's base 32 (§5.1). */
export function newId() {
  let value = BigInt(`0x${randomBytes(16).toString("hex")}`);
  let id = "";
  for (let i = 0; i < 26; i++, value >>= 5n) id = ALPHABET[Number(value & 31n)] + id;
  return id;
}

export { NETWORKS, parsePost };

export async function readSettings(folder) {
  const settings = JSON.parse(await readFile(path.join(folder, "settings.json"), "utf8"));
  const origin = canonicalOrigin(settings.origin);
  if (!origin) throw new Error("settings.json: `origin` must be the public address of the blyg");
  if (typeof settings.title !== "string" || !settings.title.trim()) throw new Error("settings.json: `title` is missing");
  // The identifier is for metadata only; Blygger's author has a name and a homepage.
  const { id: authorId, ...author } = settings.author ?? {};
  if (!isAddress(authorId)) throw new Error("settings.json: `author` needs an `id`, the address that stands for the author, such as https://example.com/#me");
  const works = settings.works ?? [];
  if (!Array.isArray(works) || !works.every(({ prefix, keep = [] }) => isAddress(prefix) && Array.isArray(keep))) {
    throw new Error("settings.json: each of `works` needs a `prefix`, an address; `keep` is a list of names");
  }
  const copies = copiesFrom(settings.copies);
  const { x_limit: xLimit = X_LIMIT.least } = settings;
  if (!Number.isInteger(xLimit) || xLimit < X_LIMIT.least || xLimit > X_LIMIT.most) {
    throw new Error(`settings.json: \`x_limit\` must be a number from ${X_LIMIT.least} to ${X_LIMIT.most}, without quotes`);
  }
  if (settings.responses !== undefined && typeof settings.responses !== "boolean") throw new Error("settings.json: `responses` must be true or false, without quotes");
  if (settings.writing_toolbar !== undefined && typeof settings.writing_toolbar !== "boolean") throw new Error("settings.json: `writing_toolbar` must be true or false, without quotes");
  if (settings.reading_page !== undefined && !/^[\w-]+\/[\w.-]+$/.test(settings.reading_page)) {
    throw new Error("settings.json: `reading_page` must be the repository with your posts, such as “name/my-blyg”");
  }
  if (settings.writing_key !== undefined && !(keysOf(settings).length && keysOf(settings).every((key) => typeof key === "string" && writingKey(key)))) {
    throw new Error("settings.json: `writing_key` must be the line that your reading page shows under Write");
  }
  if (settings.favicon !== undefined && !/^[\w-][\w .-]*\.(?:svg|png)$/.test(settings.favicon)) {
    throw new Error("settings.json: `favicon` must be the name of an SVG or PNG file in the folder pictures, such as “favicon.svg”");
  }
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: settings.timezone });
  } catch {
    throw new Error(`settings.json: \`timezone\` must be a name such as “Europe/Paris” or “UTC”, not “${settings.timezone}”`);
  }
  const labels = { withdrawn: "Withdrawn post", untitled: "Post", ...settings.labels };
  return { language: "en", timezone: "UTC", link_to_blygoth: true, responses: false, ...settings, author, authorId, works, labels, origin, copies, x_limit: xLimit };
}

/** One word for all networks, or one for each; a network that is not named keeps the usual. */
function copiesFrom(given = {}) {
  const isOne = typeof given === "string";
  const entries = isOne ? NETWORKS.map((name) => [name, given]) : Object.entries(given ?? {});
  for (const [name, value] of entries) {
    if (!NETWORKS.includes(name)) throw new Error(`settings.json: \`copies\` names “${name}”, which is not one of ${NETWORKS.join(", ")}`);
    if (!styleOf(value)) throw new Error(`settings.json: \`copies\` ${isOne ? "" : `for ${name} `}must be ${STYLES}`);
  }
  return { ...USUAL_COPIES, ...Object.fromEntries(entries.map(([name, value]) => [name, styleOf(value)])) };
}

/**
 * Every post in `posts/`, and what is wrong with the files that cannot be
 * read. A file can have any name; `name` is that name, and `isNew` says that
 * the file does not hold its id yet.
 */
export async function readPosts(folder) {
  const problems = [];
  const read = [];
  const pictures = (await readdir(path.join(folder, "pictures"), { recursive: true }).catch(() => [])).map((place) => place.replaceAll(path.sep, "/"));
  for (const file of (await readdir(path.join(folder, "posts")).catch(() => [])).sort()) {
    if (file.startsWith(".") || /^readme(?:\.md)?$/i.test(file)) continue;
    const name = file.replace(/\.md$/i, "");
    try {
      if (name === file) throw new PostError("The file name has to end in .md");
      const post = parsePost(null, await readFile(path.join(folder, "posts", file), "utf8"), pictures);
      if (ITEM_ID.test(name)) {
        if (post.id && post.id !== name) throw new PostError("The id in this file is not the one in its name");
        read.push({ ...post, id: name, name, file, isNew: false });
      } else read.push({ ...post, id: post.id ?? newId(), name, file, isNew: !post.id });
    } catch (error) {
      if (!(error instanceof PostError)) throw error;
      problems.push({ id: name, file, message: error.message });
    }
  }

  const { target, titled, withIds } = linkerFor(read);
  const posts = new Map();
  for (const post of read) {
    const twin = read.find((other) => other !== post && other.id === post.id);
    try {
      if (twin) throw new PostError(`${twin.file} has the same id. If one of them is a new post, delete the line with the id in it`);
      const named = post.thread && !target(post.thread) ? titled(post.thread, post) : null;
      const thread = named?.id ?? (post.thread && target(post.thread));
      const answers = post.answers && (/^https?:\/\/\S+$/.test(post.answers) ? post.answers : target(post.answers));
      if (post.answers && !answers) throw new PostError(`“answers: ${post.answers}” is neither an address nor the name of a file`);
      posts.set(post.id, { ...post, thread, threadFile: named?.name ?? null, answers, body: withIds(post.body) });
    } catch (error) {
      if (!(error instanceof PostError)) throw error;
      problems.push({ id: post.name, file: post.file, message: error.message });
    }
  }
  for (const { thread } of posts.values()) {
    if (thread && posts.has(thread)) posts.get(thread).kind ??= "thread";
  }
  for (const post of posts.values()) if (!post.kind) Object.assign(post, { kind: "fragment", isGuess: true });
  return { posts, problems };
}

/**
 * Write the id into the file of a post that is published for the first time.
 * A thread that was found by its title is named by its file from then on,
 * because titles change and new ones can be alike. A request to pin goes once
 * it is done, or it would pin later versions too. `alias` is what the post is
 * called now, and `formerAlias` what it was called before this run.
 */
export async function keepRecord(folder, { file, id, isNew, threadFile, isSettled, alias = null, formerAlias = null }) {
  const target = path.join(folder, "posts", file);
  const source = (await readFile(target, "utf8")).replace(/^\uFEFF/, "").trimStart();
  const line = source.includes("\r\n") ? "\r\n" : "\n";
  // A post without settings is a draft, so a published one starts with them.
  const [, settings, text] = /^---[ \t]*\r?\n([\s\S]*?\n)(---[\s\S]*)$/.exec(source) ?? [];
  if (!settings) return;
  const asked = isSettled ? settings.replace(/^pin[ \t]*:[^\n]*\n(?:[ \t]*-[ \t][^\n]*\n)*/gim, "") : settings;
  const named = threadFile ? asked.replace(/^thread[ \t]*:.*?(\r?)$/im, (_, end) => `thread: "[[${threadFile}]]"${end}`) : asked;
  const result = `---${line}${isNew ? `id: ${id}${line}` : ""}${withAlias(named, { alias, formerAlias, line })}${text}`;
  if (result !== source) await writeFile(target, result);
}

/** A name to find a post by: the title of a thread, or the first words of a note. */
export function aliasOf(html) {
  const words = captionOf(html, 80).replace(/…$/, "").replace(/[|[\]#^]+/g, " ").replace(/\s+/g, " ").trim();
  return words.replace(/[.,;:]+$/, "") || null;
}

/**
 * Obsidian looks for `aliases` when a link is written. Only the one that
 * blygoth gave is ever replaced; those of the author stay as they are.
 */
function withAlias(settings, { alias, formerAlias, line }) {
  const found = /^aliases[ \t]*:[ \t]*([^\r\n]*)\r?\n((?:[ \t]*-[ \t][^\n]*\n)*)/im.exec(settings);
  const [block, inline, list] = found ?? ["", "", ""];
  // A list within one line was written by hand, so it is left alone.
  if (inline) return settings;
  const nameIn = (entry) => {
    const value = entry.replace(/^[ \t]*-[ \t]+/, "").trim();
    if (/^".*"$/.test(value)) try { return JSON.parse(value); } catch { return value; }
    return /^'.*'$/.test(value) ? value.slice(1, -1).replaceAll("''", "'") : value;
  };
  const entries = list.split(/(?<=\n)/).filter(Boolean);
  const kept = entries.filter((entry) => alias === formerAlias || nameIn(entry) !== formerAlias);
  if (alias && !kept.some((entry) => nameIn(entry) === alias)) kept.push(`  - ${JSON.stringify(alias)}${line}`);
  if (kept.join("") === list) return settings;
  const written = kept.length ? `aliases:${line}${kept.join("")}` : "";
  return found ? settings.replace(block, () => written) : settings + written;
}

const TEMPLATE = /^---\r?\nstate: draft\r?\nthread: "\[\[[^\]\n]+\]\]"\r?\nnetworks:\r?\n(?:copies:(?: (\w+))?\r?\n)?(?:hoppers:\r?\n)?---\r?\n$/;

/**
 * One template for each thread, named after its title: choosing a template in
 * Obsidian then looks the thread up. A template that was changed by hand stays
 * as it is. Returns nothing; without a folder `templates` nothing happens.
 */
export async function keepTemplates(folder, posts) {
  const place = path.join(folder, "templates");
  const names = await readdir(place).catch(() => null);
  if (!names) return;
  const wanted = new Map();
  for (const post of posts.values()) {
    if (post.kind !== "thread" || !post.title || post.state === "withdrawn") continue;
    // Signs that a file name or a link cannot hold on every system.
    const title = [...post.title.replace(/[\\/:*?"<>|#^[\]\p{C}]+/gu, " ").replace(/\s+/g, " ")].slice(0, 80).join("").trim().replace(/\.+$/, "");
    const taken = [...wanted.keys()].some((name) => name.toLowerCase() === `note in ${title}.md`.toLowerCase());
    wanted.set(`Note in ${title || post.name}${taken ? ` (${post.name})` : ""}.md`, `---\nstate: draft\nthread: "[[${post.name}]]"\nnetworks:\ncopies:\nhoppers:\n---\n`);
  }
  for (const name of names.filter((name) => /^Note in .*\.md$/.test(name))) {
    const content = await readFile(path.join(place, name), "utf8");
    const [isOurs, chosen = "cut"] = TEMPLATE.exec(content) ?? [];
    // Before networks had settings of their own, every template said "cut".
    if (!isOurs || chosen !== "cut") wanted.delete(name);
    else if (wanted.get(name) === content.replaceAll("\r\n", "\n")) wanted.delete(name);
    else if (!wanted.has(name)) await rm(path.join(place, name));
  }
  for (const [name, content] of wanted) await writeFile(path.join(place, name), content);
}

/** Start a post file. Returns its path. */
export async function startPost(folder, { kind = "note", thread = null } = {}) {
  const file = path.join(folder, "posts", `${newId()}.md`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `---\nkind: ${kind}\nstate: draft\n${thread ? `thread: ${thread}\n` : ""}networks:\ncopies:\nhoppers:\n---\n\n`, { flag: "wx" });
  return file;
}
