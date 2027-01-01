// One post as its author wrote it: a few lines of settings, then the text. The
// page for writing reads posts with this too, so nothing here needs Node.
import { ITEM_ID } from "../blyg/origin.js";
import { styleOf } from "../crosspost/rules.js";
import { paragraphsOf } from "../crosspost/text.js";
import { WHOLE_QUOTE, embedsAsMarkdown } from "./embeds.js";
import { PostError } from "./error.js";
import { withoutCode } from "./gap-marks.js";
import { wallTime } from "./schedule.js";

export const isAddress = (value) => typeof value === "string" && /^https?:\/\/[^\s"<>]+$/.test(value) && URL.canParse(value);
export const NETWORKS = ["bluesky", "mastodon", "discord", "nostr", "substack", "x", "linkedin"];
export const STYLES = "cut, thread, link or no link";
const KINDS = { note: "fragment", thread: "thread" };
const STATES = { draft: "draft", publish: "publish", published: "publish", withdrawn: "withdrawn", withdraw: "withdrawn" };
// eslint-disable-next-line no-control-regex
const FORBIDDEN_TEXT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

/** The part of the address that stands for a hopper; names with the same one are the same hopper. */
export const slugOf = (name) => (name.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join("-");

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
  // When it goes online, by the clock of the blyg. Without it that is at once.
  "publish at": wallTime,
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
  "publish at": "Write a day and time, such as 2027-01-31 09:00",
  networks: `Choose from ${NETWORKS.join(", ")}`, copies: `Write ${STYLES}`, pin: "Write now, or version numbers, such as 1",
  language: "Write a language code, such as en or bg", topics: "Write addresses that begin with https://",
};
// Not the names of networks, with which a text can begin too.
const SETTING = new RegExp(`^(?:${Object.keys(READERS).filter((name) => name === "discord" || !NETWORKS.includes(name)).join("|")})[ \\t]*:`, "i");

const HEAD = /^---[ \t]*\n([\s\S]*?\n)?---[ \t]*(?:\n|$)/;

/** Lines that other clients keep for themselves, such as `x-burrow: 1`. */
const OTHER_CLIENTS = /^x-[a-z0-9-]+[ \t]*:/i;

/**
 * One post file. A post is a draft until it says otherwise. `kind` is null
 * where neither the settings nor the text decide it. `pictures` are the files
 * in the folder of that name.
 */
export function parsePost(id, source, pictures = []) {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimStart();
  const match = HEAD.exec(text);
  const [first, second = ""] = text.split("\n");
  if (!match && (SETTING.test(first) || (/^[-–—]+\s*$/.test(first) && SETTING.test(second)))) {
    throw new PostError("The settings at the top need a line with exactly three hyphens (---) above and below them");
  }
  const post = { id, kind: null, state: "draft", publishAt: null, note: null, networks: [], hoppers: [], discord: [], copies: null, styles: {}, thread: null, top: false, pin: [], language: null, topics: [], answers: null };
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
    else post[{ "keep at top": "top", "publish at": "publishAt" }[key] ?? key] = read;
  }
  post.networks = [...new Set([...post.networks, ...Object.keys(post.styles)])];
  const body = embedsAsMarkdown(text.slice(match?.[0].length ?? 0).trim().normalize("NFC"), (name) => pictureNamed(name, pictures));
  if (FORBIDDEN_TEXT.test(body) || !body.isWellFormed()) throw new PostError("The text has characters in it that are not text");
  if (!post.kind && post.thread) post.kind = "fragment";
  // Only threads have a title, quote posts or answer them.
  else if (!post.kind && (/^# /.test(body) || post.answers)) post.kind = "thread";
  else if (!post.kind && WHOLE_QUOTE.test(body)) Object.assign(post, { kind: "thread", isByQuote: true });
  return { ...post, title: titleOf(body), body };
}

const QUOTE = /^[ \t]*!\[\[([^[\]|\n]+?)[ \t]*(?:\|[^\]\n]*)?\]\][ \t]*$/;

/**
 * Whether a post that quotes, and is a thread for no other reason, only shows
 * notes of the author's own: a note can do that too. `named(name)` gives a post.
 */
export function showsOnlyNotes(post, named, seen = new Set([post])) {
  const lines = withoutCode(post.body).split("\n");
  return lines.every((line, number) => {
    if (!WHOLE_QUOTE.test(line)) return true;
    const other = named(QUOTE.exec(line)?.[1] ?? "");
    if (!other?.body || /^ {0,3}>/.test(lines[number + 1] ?? "") || other.body.includes("[TK]")) return false;
    if (other.kind !== "thread") return true;
    return Boolean(other.isByQuote) && (seen.has(other) || showsOnlyNotes(other, named, seen.add(other)));
  });
}

/** The settings at the top of a post and its text. */
export function partsOf(source) {
  const head = HEAD.exec(source)?.[0] ?? "";
  return { head, text: source.slice(head.length) };
}

/** The post with one setting changed, or left out if `value` is null. All other lines stay as they are. */
export function withSetting(source, name, value) {
  const { head, text } = partsOf(source);
  const lines = head.split("\n").slice(1, -2);
  const isIt = (line) => new RegExp(`^${name}[ \\t]*:`, "i").test(line);
  const at = lines.findIndex(isIt);
  let end = at + 1;
  // A list with one value on each line.
  while (at >= 0 && /^[ \t]+\S|^-[ \t]/.test(lines[end] ?? "")) end++;
  const written = value === null ? [] : [`${name}: ${value}`.trimEnd()];
  lines.splice(at < 0 ? lines.length : at, at < 0 ? 0 : end - at, ...written);
  return `---\n${lines.map((line) => `${line}\n`).join("")}---\n${text}`;
}

// `../pictures/` is how a file in posts/ reaches the folder, so previews show the picture.
const PICTURE = /(!\[(?:[^\]\\]|\\.)*\]\(\s*<?)(?:\.{0,2}\/)?(pictures\/[^\s)>]+)/g;
const WITH_SPACES = /(!\[(?:[^\]\\]|\\.)*\]\(\s*)((?:\.{0,2}\/)?pictures\/[^)<>"\n]*?\.(?:jpe?g|png|gif|webp))(?=\s*[)"])/gi;
const spacesWritten = (body) => body.replace(WITH_SPACES, (_, start, name) => start + name.replaceAll(" ", "%20"));
/** The pictures in a text from the author's folder, each once, such as `pictures/one%20two.png`. */
export const picturesOf = (body) => [...new Set([...spacesWritten(body).matchAll(PICTURE)].map((match) => match[2]))];
/** The text with the address `addressOf(name)` for each of them. */
export const withPictures = (body, addressOf) => spacesWritten(body).replace(PICTURE, (_, before, name) => before + addressOf(name));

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
const REFERENCE = /(!?\[\[)([^[\]|\n]+?)(\s*(?:\|[^\]\n]*)?\]\])/g;

/**
 * What the names in posts stand for. `target` gives the id for the name of a
 * file, `titled` the thread for its title, and `withIds` puts the ids in a text.
 */
export function linkerFor(posts) {
  const byName = new Map(posts.map((post) => [plainName(post.name), post]));
  // Obsidian names the folder too where two files have the same name.
  const target = (reference) => byName.get(plainName(reference.replace(/^.*\//, "")))?.id ?? (ITEM_ID.test(reference) ? reference : null);
  return {
    target,
    titled: (words, post) => threadTitled(words, posts.filter((other) => other !== post)),
    withIds: (body) => body.replace(REFERENCE, (whole, start, name, end) => {
      const id = target(name) ?? target(name.replace(/#.*$/, ""));
      return id ? `${start}${id}${end}` : whole;
    }),
  };
}
