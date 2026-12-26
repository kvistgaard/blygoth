// What the author writes: one settings file, and one Markdown file per post
// that starts with a few lines of settings of its own.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ITEM_ID, canonicalOrigin } from "../blyg/origin.js";
import { PostError } from "./markdown.js";

export const NETWORKS = ["bluesky", "mastodon", "substack", "x", "linkedin"];
const KINDS = { note: "fragment", thread: "thread" };
const STATES = ["draft", "publish", "withdrawn"];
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

const READERS = {
  kind: (value) => KINDS[value.toLowerCase()],
  state: (value) => STATES.find((state) => state === value.toLowerCase()),
  // What changed in this version; readers see it.
  note: (value) => value,
  networks: (value) => {
    const names = value.toLowerCase().split(/[\s,]+/).filter(Boolean);
    return names.every((name) => NETWORKS.includes(name)) ? names : undefined;
  },
  thread: (value) => (ITEM_ID.test(value) ? value : undefined),
  "keep at top": isYes,
  // Version numbers, never "yes": a pin is a promise that cannot be taken back.
  pin: (value) => {
    const versions = value.split(/[\s,]+/).filter(Boolean).map(Number);
    return versions.every((version) => Number.isSafeInteger(version) && version > 0) ? versions : undefined;
  },
  language: (value) => (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(value) ? value : undefined),
  // Identifiers of concepts, for the metadata.
  topics: (value) => {
    const topics = value.split(/[\s,]+/).filter(Boolean);
    return topics.every(isAddress) ? topics : undefined;
  },
  // The id of a post in the reader, or the address of any page.
  "answers": (value) => (ITEM_ID.test(value) || /^https?:\/\/\S+$/.test(value) ? value : undefined),
};

/** One post file. A post is a draft until it says otherwise. */
export function parsePost(id, source) {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const match = /^---\n([\s\S]*?\n)?---(?:\n|$)/.exec(text);
  const post = { id, kind: "fragment", state: "draft", note: null, networks: [], thread: null, top: false, pin: [], language: null, topics: [], answers: null };
  for (const line of (match?.[1] ?? "").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [, name, value] = /^([a-z ]+?)\s*:\s*(.*?)\s*$/i.exec(line) ?? [];
    const key = name?.toLowerCase();
    if (!key || !Object.hasOwn(READERS, key)) throw new PostError(`“${line.trim()}” is not a setting of a post`);
    if (!value) continue;
    const read = READERS[key](value);
    if (read === undefined) throw new PostError(`“${line.trim()}” is not a possible value`);
    post[key === "keep at top" ? "top" : key] = read;
  }
  const body = text.slice(match?.[0].length ?? 0).trim().normalize("NFC");
  if (FORBIDDEN_TEXT.test(body) || !body.isWellFormed()) throw new PostError("The text has characters in it that are not text");
  return { ...post, body };
}

/** The file for a post, as `parsePost` reads it. */
export function formatPost({ kind, state, note, networks = [], thread, top, pin = [], language, topics = [], answers, body }) {
  const settings = {
    kind: kind === "thread" ? "thread" : "note", state, note, networks: networks.join(" "), thread,
    "keep at top": top ? "yes" : null, pin: pin.join(" "), language, topics: topics.join(" "), answers,
  };
  const lines = Object.entries(settings).filter(([, value]) => value).map(([name, value]) => `${name}: ${value}\n`);
  return `---\n${lines.join("")}---\n\n${body}\n`;
}

/** Every post in `posts/`, and what is wrong with the ones that cannot be read. */
export async function readPosts(folder) {
  const posts = new Map();
  const problems = [];
  const files = (await readdir(path.join(folder, "posts")).catch(() => [])).filter((name) => name.endsWith(".md")).sort();
  for (const file of files) {
    const id = file.slice(0, -3);
    if (!ITEM_ID.test(id)) {
      problems.push({ id: file, message: "The file name is not the id of a post" });
      continue;
    }
    try {
      posts.set(id, parsePost(id, await readFile(path.join(folder, "posts", file), "utf8")));
    } catch (error) {
      if (!(error instanceof PostError)) throw error;
      problems.push({ id, message: error.message });
    }
  }
  return { posts, problems };
}

/** Start a post file. Returns its path. */
export async function startPost(folder, { kind = "note", thread = null } = {}) {
  const file = path.join(folder, "posts", `${newId()}.md`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `---\nkind: ${kind}\nstate: draft\n${thread ? `thread: ${thread}\n` : ""}networks:\n---\n\n`, { flag: "wx" });
  return file;
}
