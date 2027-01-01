// Turning posts into item documents (§5), pins (§8) and withdrawals (§9).
// Everything already published is read back from the published files, so they
// are the only record of versions.
import { contentHash, pageOf } from "../blyg/item.js";
import { ITEM_ID, canonicalOrigin, defaultItemUrl, surfaceOf } from "../blyg/origin.js";
import { fillGaps, withoutPlaces } from "./gaps.js";
import { captionOf, picturesIn } from "./html.js";
import { readSaved, savedName } from "../reader/saved.js";
import { PostError, contains, isQuoteOf, notesShownIn, render, withNotesShown } from "./markdown.js";
import { MIME, placePictures } from "./pictures.js";

const NOTE_LIMIT = 2000;
const FOLDER = { fragment: "f", thread: "t" };

/** Posts of others that the reader holds or its owner saved, by id. */
export async function heldItems(store) {
  const held = new Map();
  // A post without a page is linked to by its document, wherever its blyg keeps it (§10.1).
  const hold = (item, source, address) => {
    const origin = canonicalOrigin(item.origin);
    held.set(item.id, [...held.get(item.id) ?? [], {
      id: item.id, version: item.version, origin, html: item.content_html,
      page: pageOf(item) ?? address ?? defaultItemUrl(origin, item.id),
      source, author: typeof item.author?.name === "string" ? item.author.name : null,
    }]);
  };
  for (const name of await store.list("following")) {
    const subscription = await store.read(name);
    if (subscription.type !== "blyg") continue;
    const surface = surfaceOf(subscription.origin, subscription.manifest ?? {});
    for (const itemName of await store.list(`items/${subscription.key}`)) {
      if (!ITEM_ID.test(itemName.split("/").at(-1))) continue;
      const item = await store.read(itemName);
      if (canonicalOrigin(item.origin) === subscription.origin) hold(item, subscription.title, surface.item(item.id));
    }
  }
  for (const { subscription, id, kind, source, address } of await readSaved(store)) {
    const item = kind !== "entry" && await store.read(savedName(`${subscription}/${id}`));
    if (item && !held.get(id)?.some(({ origin }) => origin === canonicalOrigin(item.origin))) hold(item, source, address);
  }
  return held;
}

const sameTarget = (a, b) => a === b || Boolean(a && b && (a.url ?? null) === (b.url ?? null) && a.id === b.id && a.origin === b.origin);

/**
 * `documents` (id → item) and `pins` (`id/vN` → pinned file) are what is
 * published now; both are updated in place. A post that cannot be published
 * stays as it was. Returns what was published and pinned, the problems and new
 * pictures. `isSettled` on a post says that all it asked to pin is pinned.
 */
/** What people call it. */
const wordFor = (kind) => (kind === "thread" ? "thread" : "note");

export async function publishPosts({ posts, documents, pins, held, settings, folder, history, now = Date.now() }) {
  const { origin } = settings;
  const at = new Date(now).toISOString().replace(/\.\d+Z$/, "Z");
  const events = [];
  const pinned = [];
  const problems = [];
  const warnings = [];
  const pictures = new Map();
  const status = new Map();
  const isShown = (id) => documents.has(id) && documents.get(id).kind !== "withdrawn";

  function find(id) {
    if (posts.has(id) || documents.has(id)) {
      if (!isShown(id)) throw new PostError(`${id} is not published`);
      const doc = documents.get(id);
      return { id, version: doc.version, kind: doc.kind, origin: null, html: doc.content_html, page: pageOf(doc) };
    }
    const matches = held.get(id) ?? [];
    if (!matches.length) throw new PostError(`${id} is not a post here or in the reader`);
    if (matches.length > 1) throw new PostError(`Several blygs in the reader have a post ${id}`);
    const { source, author, ...target } = matches[0];
    const cited = {
      ...(source && { source }), ...(author && { author }),
      excerpt: captionOf(target.html, 160), url: target.page, retrieved: at,
    };
    return { ...target, cited };
  }

  /** The HTML of a version of a post here, to look for quotes in it. Only threads have any. */
  async function htmlOf(id, version) {
    const doc = documents.get(id);
    if (!doc?.transclusions) return "";
    if (doc.version === version) return doc.content_html;
    const entry = doc.changelog.find((known) => known.version === version);
    const then = pins.get(`${id}/v${version}`) ?? (entry && await history.version(doc, entry));
    return (then ?? doc).content_html;
  }

  /** Published notes of a thread whose files are gone or cannot be read: they stay online, so they stay in it. */
  const lostNotes = (post) => (documents.get(post.id)?.transclusions ?? [])
    .filter(({ id, origin: from }) => !from && !posts.has(id) && isShown(id));

  /** The thread's own text, then every published note that was written for it. */
  function withNotes(post, body) {
    const notes = [...posts.values()]
      .filter((note) => note.thread === post.id && isShown(note.id))
      .concat(lostNotes(post))
      .sort((a, b) => documents.get(a.id).created.localeCompare(documents.get(b.id).created) || a.id.localeCompare(b.id))
      .filter(({ id }) => !body.split("\n").some((line) => isQuoteOf(id, line)));
    return [body, ...notes.map(({ id }) => `![[${id}]]`)].filter(Boolean).join("\n\n");
  }

  /** Whether the note `from` shows the note `id`, perhaps within another one. */
  function shows(from, id, seen = new Set()) {
    if (from === id) return true;
    if (seen.has(from) || !posts.has(from)) return false;
    seen.add(from);
    return notesShownIn(posts.get(from).body, "fragment").some((next) => shows(next, id, seen));
  }

  function stubOf(target, before, transclusions) {
    if (!target) return null;
    if (!ITEM_ID.test(target)) return { url: new URL(target).href };
    const known = before?.id === target ? before : null;
    let reference = known;
    if (!reference) {
      const { version, origin: from, cited } = find(target);
      reference = { origin: from ?? origin, id: target, version, ...(cited && { cited }) };
    }
    // Quoting the target moves the reference on to the version that was quoted.
    const quoted = transclusions.find((t) => t.id === target);
    return quoted ? { ...reference, version: Math.max(quoted.version, known?.version ?? 0) } : reference;
  }

  /**
   * What readers are told of a passage written by AI (§5.7): the model, the
   * time, and the version of each source as it was then. An entry that was
   * published keeps its sources, however they change later.
   */
  function disclosureOf({ sources, model, at: written, pages = [] }, before) {
    const known = (before?.generated ?? []).filter((entry) => entry.at === written).flatMap((entry) => entry.sources);
    // The address of a post of this blyg means the post (§16.16).
    const own = new Map([...documents.values()].filter(({ kind }) => kind !== "withdrawn").map((doc) => [pageOf(doc), doc.id]));
    const ids = new Set([...sources, ...pages.map((url) => own.get(url)).filter(Boolean)]);
    return {
      sources: [...[...ids].map((id) => {
        const same = written && known.find((source) => source.id === id);
        if (same) return same;
        const { version, origin: from, cited } = find(id);
        const then = !from && written ? documents.get(id).changelog.findLast((entry) => entry.at <= written)?.version : null;
        return { ...(from && { origin: from }), id, version: then ?? version, ...(cited && { cited }) };
      }), ...pages.filter((url) => !own.has(url)).map((url) => ({ url, ...(written && { cited: { source: new URL(url).host, url, retrieved: written } }) }))],
      ...(model && { model }), ...(written && { at: written }),
    };
  }

  /** The sources of a post that say something else by now. */
  const outdated = (generated) => [...new Set(generated.flatMap(({ sources }) => sources)
    .filter(({ id, origin: from, version }) => id && !from && isShown(id) && documents.get(id).version > version).map(({ id }) => id))];

  function commit(post, before, members, note) {
    const version = (before?.version ?? 0) + 1;
    // Never earlier than the version before it, even if a clock is wrong.
    const when = before && before.updated > at ? before.updated : at;
    const { kind, ...rest } = members;
    const doc = {
      blyg: "0.4", id: post.id, kind, origin, page: before?.page ?? `${FOLDER[kind]}/${post.id}/`,
      ...(settings.author && { author: settings.author }),
      created: before?.created ?? when, updated: when, version, ...rest,
      changelog: [...before?.changelog ?? [], { version, at: when, note: note || null }],
    };
    documents.set(post.id, doc);
    events.push({ id: post.id, version, kind: doc.kind });
  }

  async function publishOne(post) {
    const before = documents.get(post.id) ?? null;
    const lastNote = before?.changelog.findLast((entry) => entry.note)?.note ?? null;
    // A note left over from the version before says nothing about this one.
    const note = post.note === lastNote ? null : post.note;

    if (post.state === "withdrawn") {
      if (!before || before.kind === "withdrawn") return;
      const thread = "transclusions" in before;
      commit(post, before, {
        kind: "withdrawn", content_md: "", content_html: "", content_hash: contentHash(""), media: [],
        ...(thread && { transclusions: [] }),
      }, note);
      return;
    }

    const authored = before?.page.startsWith("t/") ? "thread" : before ? "fragment" : post.kind;
    if (authored !== post.kind) throw new PostError(`This was published as a ${wordFor(authored)} and stays one`);
    const { text, passages } = fillGaps(post.body);
    const placed = await placePictures(text, folder);
    for (const id of notesShownIn(placed.markdown, post.kind)) if (shows(id, post.id)) throw new PostError(`It shows ${id}, which shows this ${wordFor(post.kind)}`);
    const own = withNotesShown(placed.markdown, { kind: post.kind, find });
    const marked = post.kind === "thread" ? withNotes(post, own) : own;
    const content_md = withoutPlaces(marked);
    if (!content_md) throw new PostError("There is no text yet");

    const generated = passages.map((passage) => disclosureOf(passage, before));
    for (const id of outdated(generated)) {
      warnings.push({ id: post.id, message: `“${captionOf(documents.get(id).content_html, 60)}” was changed after AI wrote about it here. To have the passage written again, ask for it` });
    }
    // A thread shows its notes, and the author's others, as they are now. Chosen words stay those that were chosen.
    const notesChanged = () => before.transclusions?.some((t) =>
      !t.origin && !t.selector && isShown(t.id) && documents.get(t.id).kind === "fragment" && documents.get(t.id).version > t.version);
    const answered = before?.stub_of ? before.stub_of.id ?? before.stub_of.url : null;
    const answers = post.answers && !ITEM_ID.test(post.answers) ? new URL(post.answers).href : post.answers;
    const changed = !before || before.kind === "withdrawn" || before.content_md !== content_md
      || answered !== answers || notesChanged()
      || JSON.stringify(before.generated ?? []) !== JSON.stringify(generated);
    if (!changed) return;

    if (answers && post.kind !== "thread") throw new PostError("Only a thread can answer another post");
    const { html, transclusions, links } = render(marked, { origin, kind: post.kind, find, passages: passages.length });
    for (const { id, origin: from } of transclusions) {
      if (!from && (id === post.id || await contains(documents.get(id).content_html, post.id, htmlOf))) {
        throw new PostError(`It quotes ${id}, which quotes this ${wordFor(post.kind)}`);
      }
    }
    const media = new Map();
    for (const { src, alt } of picturesIn(html)) {
      const mime = MIME[/\.(\w+)$/.exec(src)?.[1]];
      // Pictures inside a quote belong to the quoted post.
      if (mime && src.startsWith(`${origin}media/`) && content_md.includes(src.slice(origin.length))) {
        media.set(src, { url: src.slice(origin.length), mime, alt });
      }
    }
    if ([...media.values()].some(({ alt }) => !alt.trim())) {
      warnings.push({ id: post.id, message: "A picture has no description for people who cannot see it. Write one as in ![[name.png|what it shows]] or ![what it shows](../pictures/name.png)" });
    }
    const stub = stubOf(answers, before?.stub_of, transclusions);
    for (const [address, bytes] of placed.files) pictures.set(address, bytes);
    if (post.kind === "fragment" && content_md.length > NOTE_LIMIT) {
      warnings.push({ id: post.id, message: `This note has ${content_md.length} characters; the protocol advises at most ${NOTE_LIMIT}` });
    }
    commit(post, before, {
      kind: post.kind, content_md, content_html: html, content_hash: contentHash(content_md), media: [...media.values()],
      ...(post.kind === "thread" && { transclusions }),
      ...(generated.length && { generated }),
      ...(links.length && { links }),
      ...(stub && { stub_of: stub }),
    }, note);
  }

  /** An earlier version as it was online, with the pictures it needs. */
  async function recall(doc, entry) {
    const found = await history.version(doc, entry);
    if (!found) throw new PostError(`Version ${entry.version} can no longer be pinned, because the website's repository does not have it`);
    if (found.kind === "withdrawn") throw new PostError(`Version ${entry.version} says that the ${doc.page.startsWith("t/") ? "thread" : "note"} was withdrawn, so there is nothing to pin`);
    const files = new Map();
    for (const { src } of picturesIn(found.content_html)) {
      if (!src.startsWith(`${origin}media/`)) continue;
      const name = src.slice(origin.length);
      const bytes = await history.file(name);
      if (!bytes) throw new PostError(`Version ${entry.version} can no longer be pinned, because its picture ${name} is gone`);
      files.set(name, bytes);
    }
    for (const [name, bytes] of files) pictures.set(name, bytes);
    return found;
  }

  async function pin(post) {
    const doc = documents.get(post.id);
    if (!doc || !post.pin.length) return;
    for (const wanted of new Set(post.pin.map((version) => (version === "now" ? doc.version : version)))) {
      const entry = doc.changelog.find((e) => e.version === wanted);
      if (!entry) {
        warnings.push({ id: post.id, message: `There is no version ${wanted} yet. It will be pinned when there is` });
        continue;
      }
      if (entry.pinned) continue;
      if (doc.version === wanted && doc.kind === "withdrawn") throw new PostError("A withdrawn version cannot be pinned");
      const { blyg, id, kind, author, content_md, content_html, content_hash, transclusions, generated, links, stub_of } =
        doc.version === wanted ? doc : await recall(doc, entry);
      pins.set(`${id}/v${wanted}`, {
        blyg, id, kind, version: wanted, at: entry.at, note: entry.note, pinned: true, origin, ...(author && { author }),
        content_md, content_html, content_hash,
        ...(transclusions && { transclusions }), ...(generated && { generated }), ...(links && { links }), ...(stub_of && { stub_of }),
      });
      entry.pinned = true;
      pinned.push({ id, version: wanted });
    }
    post.isSettled = post.pin.every((version) => version === "now" || doc.changelog.some((entry) => entry.version === version));
  }

  // What a thread quotes comes before the thread, so that it quotes the newest version.
  async function visit(post, path) {
    if (status.get(post.id) === "done") return;
    if (path.includes(post.id)) return; // a circle; `contains` says so when it would be published
    const needed = [
      ...[...post.body.matchAll(/!?\[\[([0-9a-hjkmnp-tv-z]{26})/g)].map((match) => match[1]),
      ...[...posts.values()].filter((note) => note.thread === post.id).map((note) => note.id),
      ...(post.answers ? [post.answers] : []),
    ];
    for (const id of needed) if (posts.has(id)) await visit(posts.get(id), [...path, post.id]);
    if (status.get(post.id) === "done") return;
    status.set(post.id, "done");
    if (post.state === "draft") return;
    try {
      await publishOne(post);
      await pin(post);
    } catch (error) {
      if (!(error instanceof PostError)) throw error;
      problems.push({ id: post.id, message: error.message });
    }
  }
  for (const post of [...posts.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))) await visit(post, []);
  for (const { id, thread } of posts.values()) {
    if (thread && posts.has(thread) && posts.get(thread).kind !== "thread") {
      problems.push({ id, message: `${thread} is a note, so other notes cannot belong to it` });
    }
  }
  return { events, pinned, problems, warnings, pictures };
}
