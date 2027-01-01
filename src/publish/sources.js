// What the author writes: one settings file, and one Markdown file per post
// that starts with a few lines of settings of its own.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ITEM_ID, canonicalOrigin } from "../blyg/origin.js";
import { LIMITS, USUAL_COPIES, styleOf } from "../crosspost/rules.js";
import { paragraphsOf } from "../crosspost/text.js";
import { embedsAsMarkdown } from "./embeds.js";
import { captionOf } from "./html.js";
import { checkApproval, writingKey } from "./approval.js";
import { slugOf } from "./hoppers.js";
import { PostError } from "./markdown.js";
import { noteSource } from "./note.js";

export const NETWORKS = ["bluesky", "mastodon", "discord", "nostr", "substack", "x", "linkedin"];
const STYLES = "cut, thread, link or no link";
// X allows more to those who pay for it.
const X_LIMIT = { least: LIMITS.x.characters, most: 25_000 };
const KINDS = { note: "fragment", thread: "thread" };
const STATES = { draft: "draft", publish: "publish", published: "publish", withdrawn: "withdrawn", withdraw: "withdrawn" };
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
// eslint-disable-next-line no-control-regex
const FORBIDDEN_TEXT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

/** A new item id: 128 random bits in Crockford's base 32 (§5.1). */
export function newId() {
  let value = BigInt(`0x${randomBytes(16).toString("hex")}`);
  let id = "";
  for (let i = 0; i < 26; i++, value >>= 5n) id = ALPHABET[Number(value & 31n)] + id;
  return id;
}

const isAddress = (value) => typeof value === "string" && /^https?:\/\/[^\s"<>]+$/.test(value) && URL.canParse(value);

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
  if (settings.reading_page !== undefined && !/^[\w-]+\/[\w.-]+$/.test(settings.reading_page)) {
    throw new Error("settings.json: `reading_page` must be the repository with your posts, such as “name/my-blyg”");
  }
  if (settings.writing_key !== undefined && !(typeof settings.writing_key === "string" && writingKey(settings.writing_key))) {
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

const isYes = (value) => /^(?:yes|true)$/i.test(value);
// Between the values of a list that has one on each line.
const NEXT = "\u0001";
const words = (value) => value.split(/[\s,[\]]+/).filter(Boolean);

const HOPPER_NAME = 80;
const READERS = {
  // Filled in when the post is first published. It keeps the post the same when its file is renamed.
  id: (value) => (ITEM_ID.test(value) ? value : undefined),
  kind: (value) => KINDS[value.toLowerCase()],
  state: (value) => STATES[value.toLowerCase()],
  // What changed in this version; readers see it.
  note: (value) => value,
  networks: (value) => {
    const names = words(value.toLowerCase());
    return names.every((name) => NETWORKS.includes(name)) ? names : undefined;
  },
  // What a copy is: cut to what fits, a thread with all of it, only its title and address, or all of it without the address.
  copies: styleOf,
  // The same for one network, which is then chosen too. Discord's line is for its channels.
  ...Object.fromEntries(NETWORKS.filter((name) => name !== "discord").map((name) => [name, styleOf])),
  // Which channels, by the names given to them. Without this line it is the first.
  discord: (value) => words(value.toLowerCase()),
  // The lists of posts that it belongs to, by name.
  hoppers: (value) => {
    const names = value.split(value.includes(NEXT) ? NEXT : ",").map((name) => name.replace(/[[\]]/g, "").trim().replace(/^(["'])(.*)\1$/, "$2").trim().normalize("NFC")).filter(Boolean);
    if (!names.every((name) => slugOf(name) && [...name].length <= HOPPER_NAME)) return undefined;
    return names.filter((name, i) => names.findIndex((other) => slugOf(other) === slugOf(name)) === i);
  },
  // The thread's title or a part of it, the name of its file, or its id.
  thread: (value) => value.replace(/^\[\[(?:.*\/)?(.+?)(?:[|#].*)?\]\]$/, "$1"),
  "keep at top": isYes,
  // The version of this moment, or versions by number. A pin is a promise that
  // cannot be taken back, so the line goes once it is done.
  pin: (value) => {
    const versions = words(value.toLowerCase()).map((word) => (word === "now" ? word : Number(word)));
    return versions.every((version) => version === "now" || (Number.isSafeInteger(version) && version > 0)) ? versions : undefined;
  },
  language: (value) => (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(value) ? value : undefined),
  // Identifiers of concepts, for the metadata.
  topics: (value) => {
    const topics = words(value);
    return topics.every(isAddress) ? topics : undefined;
  },
  // A file name, the id of a post in the reader, or the address of any page.
  answers: (value) => value,
  // Obsidian's own: other names to find a file by.
  aliases: words,
};
const EXPECTED = {
  hoppers: `Write names with a letter or a digit in them and at most ${HOPPER_NAME} characters`,
  id: "Leave this line out for a new post", kind: "Write note or thread", state: "Write draft, publish or withdrawn",
  networks: `Choose from ${NETWORKS.join(", ")}`, copies: `Write ${STYLES}`, pin: "Write now, or version numbers, such as 1",
  language: "Write a language code, such as en or bg", topics: "Write addresses that begin with https://",
};
// Not the names of networks, with which a text can begin too.
const SETTING = new RegExp(`^(?:${Object.keys(READERS).filter((name) => name === "discord" || !NETWORKS.includes(name)).join("|")})[ \\t]*:`, "i");

/** Lines that other clients keep for themselves, such as `x-burrow: 1`. */
const OTHER_CLIENTS = /^x-[a-z0-9-]+[ \t]*:/i;

/**
 * One post file. A post is a draft until it says otherwise. `kind` is null
 * where neither the settings nor the text decide it. `pictures` are the files
 * in the folder of that name.
 */
export function parsePost(id, source, pictures = []) {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimStart();
  const match = /^---[ \t]*\n([\s\S]*?\n)?---[ \t]*(?:\n|$)/.exec(text);
  const [first, second = ""] = text.split("\n");
  if (!match && (SETTING.test(first) || (/^[-–—]+\s*$/.test(first) && SETTING.test(second)))) {
    throw new PostError("The settings at the top need a line with exactly three hyphens (---) above and below them");
  }
  const post = { id, kind: null, state: "draft", note: null, networks: [], hoppers: [], discord: [], copies: null, styles: {}, thread: null, top: false, pin: [], language: null, topics: [], answers: null };
  // Obsidian writes a list with one value on each line.
  const settings = (match?.[1] ?? "").replace(/\n[ \t]*-[ \t]+(["']?)(.*?)\1[ \t]*(?=\n)/g, `${NEXT}$2`);
  for (const line of settings.split("\n")) {
    if (!line.trim() || line.startsWith("#") || OTHER_CLIENTS.test(line)) continue;
    const [, name, given] = /^([a-z ]+?)\s*:\s*(.*?)\s*$/i.exec(line) ?? [];
    const key = name?.toLowerCase();
    if (!key || !Object.hasOwn(READERS, key)) throw new PostError(`“${line.trim()}” is not a setting of a post. The settings are ${Object.keys(READERS).slice(1).join(", ")}`);
    const value = given.replace(/^(["'])(.*)\1$/, "$2");
    if (!value) continue;
    const read = READERS[key](key === "hoppers" ? value : value.replaceAll(NEXT, " ").trim());
    if (read === undefined) throw new PostError(`“${line.trim()}” is not a possible value. ${EXPECTED[key] ?? EXPECTED.copies}`);
    if (NETWORKS.includes(key) && key !== "discord") post.styles[key] = read;
    else post[key === "keep at top" ? "top" : key] = read;
  }
  post.networks = [...new Set([...post.networks, ...Object.keys(post.styles)])];
  const body = embedsAsMarkdown(text.slice(match?.[0].length ?? 0).trim().normalize("NFC"), (name) => pictureNamed(name, pictures));
  if (FORBIDDEN_TEXT.test(body) || !body.isWellFormed()) throw new PostError("The text has characters in it that are not text");
  if (!post.kind && post.thread) post.kind = "fragment";
  // Only threads have a title, quote posts or answer them.
  else if (!post.kind && (/^# /.test(body) || /^\s*!\[\[/m.test(body) || post.answers)) post.kind = "thread";
  return { ...post, title: titleOf(body), body };
}

/**
 * The place of a picture that Obsidian names. Like Obsidian, it finds a file by
 * its name alone in any folder within `pictures`, whatever its capital letters.
 */
function pictureNamed(name, pictures) {
  const within = name.replace(/^(?:\.{0,2}\/)*(?:pictures\/)?/, "");
  const plain = (place) => place.normalize("NFC").toLowerCase();
  const fits = (test) => pictures.filter((place) => test(place.normalize("NFC")));
  const [exact] = [...fits((place) => place === within), ...fits((place) => plain(place) === plain(within))];
  if (exact) return exact;
  const found = fits((place) => plain(place).endsWith(`/${plain(within)}`));
  if (found.length > 1) throw new PostError(`Several pictures are called ${within}: ${found.join(", ")}. Write the folder too, as in ![[pictures/${found[0]}]]`);
  // One that is missing is explained when the post is published.
  return found[0] ?? within;
}

/** The heading a thread starts with, as plain text, or null. */
function titleOf(body) {
  const heading = /^# .*/.exec(body);
  return heading && (paragraphsOf(heading[0], "https://blyg.invalid/")[0]?.map((run) => run.text).join("").trim() || null);
}

/** The thread whose title is `words`, or the only one with `words` in its title. */
function threadTitled(words, posts) {
  const wanted = plainName(words);
  const titled = posts.filter((post) => post.title && post.kind !== "fragment" && post.state !== "withdrawn");
  const exact = titled.filter((post) => plainName(post.title) === wanted);
  const found = exact.length ? exact : titled.filter((post) => plainName(post.title).includes(wanted));
  if (found.length === 1) return found[0];
  const named = (list) => list.map((post) => `“${post.title}” (${post.file})`).join(", ");
  if (found.length) throw new PostError(`Several threads fit “thread: ${words}”: ${named(found)}. Write more of the title, or the name of the file`);
  throw new PostError(`No thread has “${words}” in its title or as its file name.${titled.length ? ` There are ${named(titled)}` : ""}`);
}

const plainName = (name) => name.trim().replace(/\.md$/i, "").normalize("NFC").toLowerCase();
// Obsidian adds the heading after a # when a post was chosen by its title, with [[##.
const REFERENCE = /(!?\[\[)([^\]|\n]+?)(\s*(?:\|[^\]\n]*)?\]\])/g;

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

  const byName = new Map(read.map((post) => [plainName(post.name), post]));
  // Obsidian names the folder too where two files have the same name.
  const target = (reference) => byName.get(plainName(reference.replace(/^.*\//, "")))?.id ?? (ITEM_ID.test(reference) ? reference : null);
  const posts = new Map();
  for (const post of read) {
    const twin = read.find((other) => other !== post && other.id === post.id);
    try {
      if (twin) throw new PostError(`${twin.file} has the same id. If one of them is a new post, delete the line with the id in it`);
      const titled = post.thread && !target(post.thread) ? threadTitled(post.thread, read.filter((other) => other !== post)) : null;
      const thread = titled?.id ?? (post.thread && target(post.thread));
      const answers = post.answers && (/^https?:\/\/\S+$/.test(post.answers) ? post.answers : target(post.answers));
      if (post.answers && !answers) throw new PostError(`“answers: ${post.answers}” is neither an address nor the name of a file`);
      const body = post.body.replace(REFERENCE, (whole, start, name, end) => {
        const id = target(name) ?? target(name.replace(/#.*$/, ""));
        return id ? `${start}${id}${end}` : whole;
      });
      posts.set(post.id, { ...post, thread, threadFile: titled?.name ?? null, answers, body });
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

const NOTE_NAME = /^\d{4}-\d{2}-\d{2}-\d{6}$/;
/**
 * Saves a note that was written on the phone. `name` comes from there, so that
 * a note that is sent twice, because the connection broke, is there once.
 */
export async function writeNote(folder, { name, text, networks: given, state, approval }, { now } = {}) {
  if (!NOTE_NAME.test(name)) throw new PostError(`“${name}” is not a name for a note`);
  if (!["draft", "publish"].includes(state)) throw new PostError(`A new note cannot be “${state}”`);
  const networks = words(given);
  await checkApproval({ name, text, networks, state }, approval, { settings: await readSettings(folder), now });
  const source = noteSource({ text, networks, state });
  if (!parsePost(null, source).body) throw new PostError("The note has no text");
  const file = path.join(folder, "posts", `${name}.md`);
  await mkdir(path.dirname(file), { recursive: true });
  try {
    await writeFile(file, source, { flag: "wx" });
  } catch (error) {
    // By now the file may have an id, so only the text is compared.
    if (error.code !== "EEXIST" || parsePost(null, await readFile(file, "utf8")).body !== parsePost(null, source).body) throw error;
  }
  return file;
}
