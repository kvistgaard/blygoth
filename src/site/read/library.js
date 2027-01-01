// The author's posts, as they are in the repository, and what Publish would
// make of a text. The posts are read and shown with Publish's own code.
import { PostError, render, withNotesShown, wordsOfNote } from "./markdown.js";
import { fillGaps } from "./gaps.js";
import { linkerFor, parsePost, picturesOf, withPictures } from "./post.js";
import { paragraphsOf } from "./text.js";
import { cleaned } from "./clean.js";
import { plainly } from "./search.js";
import { textsOf } from "./texts.js";

/** So long the page may stand still while posts are read, in milliseconds. */
const AT_A_TIME = 12;
const DIGITS = "0123456789abcdefghjkmnpqrstvwxyz";
/** Stands for the folder of pictures until they are shown. */
const PICTURES = "https://pictures.invalid/";
const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };
const mimeOf = (name) => MIME[name.split(".").at(-1).toLowerCase()] ?? "";

/** An id for a post that has none yet, for this page only. */
const standIn = (number) => [...number.toString(32)].map((digit) => DIGITS[parseInt(digit, 32)]).join("").padStart(26, "0");

/** All words of a post, as plain text in one line. */
function wordsIn(body) {
  const text = body.replace(/^\[TK\][\s\S]*?(?:\[=[^\]]*\]|\[\/TK\])/gm, " ").replace(/!?\[\[[^\]|\n]*\|?([^\]\n]*)\]\]/g, "$1");
  return paragraphsOf(text, "https://blyg.invalid/").map((runs) => runs.map((run) => run.text).join("")).join(" ").replace(/\s+/g, " ").trim();
}
/** The title of a post or its first words, or null. */
function captionOf(body, title, words = title ? "" : wordsIn(body)) {
  if (title) return title;
  return words.length > 70 ? `${words.slice(0, 70).replace(/\s+\S*$/, "")}…` : words || null;
}

/** What was made of each text, by its hash: most are the same when the posts are read again. */
const known = new Map();
function wordsAbout(sha, { body, title }) {
  if (!known.has(sha)) {
    const words = wordsIn(body);
    const caption = captionOf(body, title, words);
    known.set(sha, { words, caption, plain: plainly(words), opening: caption?.length ?? 0 });
  }
  return known.get(sha);
}

/**
 * `found(id)` gives a post of somebody else from the reader, and `fresh(name)`
 * the address of a picture that is not in the repository yet.
 */
export async function openLibrary({ github, textsTogether, origin, found, fresh }) {
  const { tree } = await github("git/trees/main?recursive=1", { isLong: true });
  const files = tree.filter(({ type }) => type === "blob");
  const within = (folder) => files.filter(({ path }) => path.startsWith(folder)).map(({ path, sha }) => ({ name: path.slice(folder.length), sha }));
  const pictures = new Map(within("pictures/").map(({ name, sha }) => [name, sha]));
  const hoppers = within("hoppers/").filter(({ name }) => /^[^/]+\.md$/i.test(name)).map(({ name }) => name.slice(0, -3));
  // When each was published, as anybody can see.
  const index = await fetch("../items/index.json").then((response) => (response.ok ? response.json() : { items: [] }), () => ({ items: [] }));
  const online = new Map(index.items.map((item) => [item.id, item]));

  const listed = within("posts/").filter(({ name }) => /^[^./][^/]*\.md$/i.test(name) && !/^readme\.md$/i.test(name));
  const texts = await textsOf(listed.map(({ sha }) => sha), { ask: (sha) => github(`git/blobs/${sha}`, { as: "text" }), askTogether: textsTogether });
  const posts = listed.map(({ name, sha }) => ({ file: name, name: name.slice(0, -3), sha, source: texts.get(sha) }));
  for (const sha of known.keys()) if (!texts.has(sha)) known.delete(sha);
  const names = [...pictures.keys()];
  let since = performance.now();
  for (const [number, post] of posts.entries()) {
    if (performance.now() - since > AT_A_TIME) {
      await new Promise((done) => { setTimeout(done); });
      since = performance.now();
    }
    try {
      const parsed = parsePost(null, post.source, names);
      const id = parsed.id ?? standIn(number + 1);
      Object.assign(post, { ...parsed, id, kind: parsed.kind ?? online.get(id)?.kind ?? "fragment", ...wordsAbout(post.sha, parsed), published: online.get(id) ?? null });
      if (parsed.isByQuote && post.published?.kind === "fragment") post.kind = "fragment";
    } catch (error) {
      if (!(error instanceof PostError)) throw error;
      Object.assign(post, { problem: error.message, id: standIn(number + 1), state: null, kind: null, title: null, caption: null, words: "", plain: "", opening: 0, body: "", published: null });
    }
  }
  const timeOf = ({ published, name }) => published?.created ?? name;
  posts.sort((a, b) => (timeOf(a) < timeOf(b) ? 1 : -1));
  const { target, titled, withIds } = linkerFor(posts);
  const byId = new Map(posts.map((post) => [post.id, post]));
  const named = (name) => byId.get(target(name) ?? target(name.replace(/#.*$/, "")));

  const addresses = new Map();
  /** Where the browser finds a picture, by its name in the folder. */
  function pictureAt(name) {
    const sha = pictures.get(name);
    if (!sha) return Promise.resolve(fresh(name));
    if (!addresses.has(sha)) {
      addresses.set(sha, github(`git/blobs/${sha}`, { as: "blob" }).then((blob) => URL.createObjectURL(new Blob([blob], { type: mimeOf(name) }))));
      addresses.get(sha).catch(() => addresses.delete(sha));
    }
    return addresses.get(sha);
  }

  const opened = [];
  function htmlOf(post, doubts) {
    if (opened.includes(post.id)) throw new PostError(`It quotes a ${byId.get(opened.at(-1))?.kind === "thread" ? "thread" : "note"} that quotes this one`);
    opened.push(post.id);
    try {
      const { text, passages } = fillGaps(withIds(post.body));
      const find = (id) => {
        const own = byId.get(id);
        if (own) return { id, version: own.published?.version ?? 1, kind: own.kind, origin: null, html: htmlOf(own, doubts), page: new URL(`t/${id}/`, origin).href };
        const other = found(id);
        // Of a long post, only its beginning is there until it is opened.
        if (!other?.html) doubts.push(id);
        const from = other?.link ? new URL(other.link).origin : "https://blyg.invalid";
        return { id, version: 1, origin: `${from}/`, html: other?.html ?? `<p>${other?.text ? new Option(other.text).innerHTML : "A post of another blyg, which is not in your reader now."}</p>`, page: other?.link ?? "https://blyg.invalid/" };
      };
      const body = withNotesShown(withPictures(text, (name) => PICTURES + name.slice("pictures/".length)), { kind: post.kind, find });
      return render(body, { origin, kind: post.kind, find, passages: passages.length }).html;
    } finally {
      opened.pop();
    }
  }

  /** In a message, a post has its name and not its id, as in those of Publish. */
  const withNames = (error) => {
    if (error instanceof PostError) error.message = error.message.replace(/[0-9a-hjkmnp-tv-z]{26}/g, (id) => byId.get(id)?.caption ?? id);
    return error;
  };

  const shownWords = new Map();
  return {
    posts, pictures, hoppers, named, pictureAt, captionOf,
    /** The text that stands for a note where another post shows it, or null if it cannot be shown. */
    textOf(name) {
      const post = named(name);
      if (!post || post.kind !== "fragment") return null;
      if (!shownWords.has(post.id)) {
        try {
          shownWords.set(post.id, wordsOfNote({ id: post.id, origin: null, kind: post.kind, html: htmlOf(post, []) }));
        } catch (error) {
          if (!(error instanceof PostError)) throw error;
          shownWords.set(post.id, null);
        }
      }
      return shownWords.get(post.id);
    },
    /** A post that is being written, as Publish would read it. Throws a PostError. */
    read(source, file) {
      const post = parsePost(null, source, [...pictures.keys()]);
      const before = posts.find((other) => other.file === file);
      const id = before?.id ?? standIn(0);
      const kind = post.isByQuote && before?.published?.kind === "fragment" ? "fragment" : post.kind;
      return { ...post, id, file, kind: kind ?? before?.kind ?? "fragment" };
    },
    /** The file of the thread to which a post belongs, or null. */
    threadOf: (post) => (post.thread ? byId.get(target(post.thread)) ?? titled(post.thread, post) : null),
    /** Throws a PostError if the post names a draft: Publish cannot link to what is not online. */
    checkLinks(post) {
      for (const [, id] of withIds(post.body).matchAll(/\[\[([0-9a-hjkmnp-tv-z]{26})/g)) {
        const other = byId.get(id);
        if (other && !other.published && other.state !== "publish") throw new PostError(`It leads to “${other.caption ?? other.name}”, which is not online. Publish that first`);
      }
    },
    /** The post as it will look. Throws a PostError if Publish would refuse it, as far as that is known here. */
    show(post) {
      if (!post.body) throw new PostError("There is no text yet");
      this.threadOf(post);
      for (const name of picturesOf(post.body)) {
        const plain = decodeURI(name).slice("pictures/".length);
        if (!pictures.has(plain) && !fresh(plain)) throw new PostError(`The picture ${plain} is missing`);
      }
      const doubts = [];
      let html;
      try {
        html = htmlOf(post, doubts);
      } catch (error) {
        // Without the other post, nothing can be said about words from it.
        if (!(error instanceof PostError) || !doubts.length) throw withNames(error);
        html = "<p>This quotes a post that is not in your reader now, or not all of it, so it can only be seen once it is published.</p>";
      }
      // The browser must not look for pictures at the address that only stands for them.
      const content = cleaned(html.replaceAll(`<img src="${PICTURES}`, `<img title="${PICTURES}`), origin);
      for (const link of content.querySelectorAll("a[href]")) if (/^[ft]\//.test(link.href.startsWith(origin) ? link.href.slice(origin.length) : "")) link.classList.add("own");
      for (const picture of content.querySelectorAll(`img[title^="${PICTURES}"]`)) {
        const name = decodeURI(picture.title.slice(PICTURES.length));
        picture.removeAttribute("title");
        pictureAt(name).then((address) => { if (address) picture.src = address; }, () => {});
      }
      return content;
    },
  };
}
