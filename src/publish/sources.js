// What the author writes: one settings file, and one Markdown file per post
// that starts with a few lines of settings of its own.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ITEM_ID, canonicalOrigin } from "../blyg/origin.js";
import { PostError } from "./markdown.js";

export const NETWORKS = ["bluesky", "mastodon", "discord", "substack", "x", "linkedin"];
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
  const labels = { withdrawn: "Withdrawn post", untitled: "Post", ...settings.labels };
  return { language: "en", timezone: "UTC", link_to_blygoth: true, ...settings, author, authorId, works, labels, origin };
}

const isYes = (value) => /^(?:yes|true)$/i.test(value);
const words = (value) => value.split(/[\s,[\]]+/).filter(Boolean);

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
  // Which channels, by the names given to them. Without this line it is the first.
  discord: (value) => words(value.toLowerCase()),
  // The name of the thread's file, or its id.
  thread: (value) => value.replace(/^\[\[(.+?)(?:\|.*)?\]\]$/, "$1"),
  "keep at top": isYes,
  // Version numbers, never "yes": a pin is a promise that cannot be taken back.
  pin: (value) => {
    const versions = words(value).map(Number);
    return versions.every((version) => Number.isSafeInteger(version) && version > 0) ? versions : undefined;
  },
  language: (value) => (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(value) ? value : undefined),
  // Identifiers of concepts, for the metadata.
  topics: (value) => {
    const topics = words(value);
    return topics.every(isAddress) ? topics : undefined;
  },
  // A file name, the id of a post in the reader, or the address of any page.
  answers: (value) => value,
};
const EXPECTED = {
  id: "Leave this line out for a new post", kind: "Write note or thread", state: "Write draft, publish or withdrawn",
  networks: `Choose from ${NETWORKS.join(", ")}`, pin: "Write version numbers, such as 1",
  language: "Write a language code, such as en or bg", topics: "Write addresses that begin with https://",
};
const SETTING = new RegExp(`^(?:${Object.keys(READERS).join("|")})[ \\t]*:`, "i");

/**
 * One post file. A post is a draft until it says otherwise. `kind` is null
 * where neither the settings nor the text decide it.
 */
export function parsePost(id, source) {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimStart();
  const match = /^---[ \t]*\n([\s\S]*?\n)?---[ \t]*(?:\n|$)/.exec(text);
  const [first, second = ""] = text.split("\n");
  if (!match && (SETTING.test(first) || (/^[-–—]+\s*$/.test(first) && SETTING.test(second)))) {
    throw new PostError("The settings at the top need a line with exactly three hyphens (---) above and below them");
  }
  const post = { id, kind: null, state: "draft", note: null, networks: [], discord: [], thread: null, top: false, pin: [], language: null, topics: [], answers: null };
  // Obsidian writes a list with one value on each line.
  const settings = (match?.[1] ?? "").replace(/\n[ \t]*-[ \t]+(["']?)(.*?)\1[ \t]*(?=\n)/g, " $2");
  for (const line of settings.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [, name, given] = /^([a-z ]+?)\s*:\s*(.*?)\s*$/i.exec(line) ?? [];
    const key = name?.toLowerCase();
    if (!key || !Object.hasOwn(READERS, key)) throw new PostError(`“${line.trim()}” is not a setting of a post. The settings are ${Object.keys(READERS).slice(1).join(", ")}`);
    const value = given.replace(/^(["'])(.*)\1$/, "$2");
    if (!value) continue;
    const read = READERS[key](value);
    if (read === undefined) throw new PostError(`“${line.trim()}” is not a possible value. ${EXPECTED[key]}`);
    post[key === "keep at top" ? "top" : key] = read;
  }
  const body = text.slice(match?.[0].length ?? 0).trim().normalize("NFC");
  if (FORBIDDEN_TEXT.test(body) || !body.isWellFormed()) throw new PostError("The text has characters in it that are not text");
  if (!post.kind && post.thread) post.kind = "fragment";
  // Only threads have a title, quote posts or answer them.
  else if (!post.kind && (/^# /.test(body) || /^\s*!\[\[/m.test(body) || post.answers)) post.kind = "thread";
  return { ...post, body };
}

const plainName = (name) => name.trim().replace(/\.md$/i, "").normalize("NFC").toLowerCase();
const REFERENCE = /(!?\[\[)([^\]|\n]+?)(\s*(?:\|[^\]\n]*)?\]\])/g;

/**
 * Every post in `posts/`, and what is wrong with the files that cannot be
 * read. A file can have any name; `name` is that name, and `isNew` says that
 * the file does not hold its id yet.
 */
export async function readPosts(folder) {
  const problems = [];
  const read = [];
  for (const file of (await readdir(path.join(folder, "posts")).catch(() => [])).sort()) {
    if (file.startsWith(".") || /^readme(?:\.md)?$/i.test(file)) continue;
    const name = file.replace(/\.md$/i, "");
    try {
      if (name === file) throw new PostError("The file name has to end in .md");
      const post = parsePost(null, await readFile(path.join(folder, "posts", file), "utf8"));
      if (ITEM_ID.test(name)) {
        if (post.id && post.id !== name) throw new PostError("The id in this file is not the one in its name");
        read.push({ ...post, id: name, name, file, isNew: false });
      } else read.push({ ...post, id: post.id ?? newId(), name, file, isNew: !post.id });
    } catch (error) {
      if (!(error instanceof PostError)) throw error;
      problems.push({ id: name, message: error.message });
    }
  }

  const byName = new Map(read.map((post) => [plainName(post.name), post]));
  const target = (reference) => byName.get(plainName(reference))?.id ?? (ITEM_ID.test(reference) ? reference : null);
  const posts = new Map();
  for (const post of read) {
    const twin = read.find((other) => other !== post && other.id === post.id);
    try {
      if (twin) throw new PostError(`${twin.file} has the same id. If one of them is a new post, delete the line with the id in it`);
      const thread = post.thread && target(post.thread);
      if (post.thread && !thread) throw new PostError(`There is no file ${plainName(post.thread)}.md for the thread this note belongs to`);
      const answers = post.answers && (/^https?:\/\/\S+$/.test(post.answers) ? post.answers : target(post.answers));
      if (post.answers && !answers) throw new PostError(`“answers: ${post.answers}” is neither an address nor the name of a file`);
      const body = post.body.replace(REFERENCE, (whole, start, name, end) => {
        const id = target(name);
        return id ? `${start}${id}${end}` : whole;
      });
      posts.set(post.id, { ...post, thread, answers, body });
    } catch (error) {
      if (!(error instanceof PostError)) throw error;
      problems.push({ id: post.name, message: error.message });
    }
  }
  for (const { thread } of posts.values()) {
    if (thread && posts.has(thread)) posts.get(thread).kind ??= "thread";
  }
  for (const post of posts.values()) if (!post.kind) Object.assign(post, { kind: "fragment", isGuess: true });
  return { posts, problems };
}

/** Write the id into the file of a post that is published for the first time. */
export async function keepId(folder, { file, id }) {
  const target = path.join(folder, "posts", file);
  const source = (await readFile(target, "utf8")).replace(/^\uFEFF/, "").trimStart();
  const line = source.includes("\r\n") ? "\r\n" : "\n";
  // A post without settings is a draft, so a published one starts with them.
  await writeFile(target, source.replace(/^---[ \t]*\r?\n/, `---${line}id: ${id}${line}`));
}

/** Start a post file. Returns its path. */
export async function startPost(folder, { kind = "note", thread = null } = {}) {
  const file = path.join(folder, "posts", `${newId()}.md`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `---\nkind: ${kind}\nstate: draft\n${thread ? `thread: ${thread}\n` : ""}networks:\n---\n\n`, { flag: "wx" });
  return file;
}
