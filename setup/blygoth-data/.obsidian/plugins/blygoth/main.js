// Made by scripts/obsidian.js in blygoth. Change src/obsidian/plugin.js there, not this file.

// A new note in `posts` gets the date and time as its name, whether it is made
// with the pencil icon, a key or a menu, and the choice of templates opens.
//
// A new thread can be found by its title at once: the title becomes an alias
// in its settings, for the list after `[[`, and the thread gets its own
// template. Publish does the same for posts that are published, in the same
// words (src/publish/sources.js in blygoth), so posts with an id are left to it.
//
// While you write, the bar at the bottom counts what goes to each network of
// the post, and a mark in the text shows where a copy is cut.
//
// Nothing is sent anywhere.
//
// This is the source. `node scripts/obsidian.js` puts it, with the parts of
// blygoth that it imports, into the template as one file, which Obsidian needs.

const { MarkdownView, Plugin, TFile, debounce, editorInfoField, moment } = require("obsidian");
const { Decoration, ViewPlugin, WidgetType } = require("@codemirror/view");

// Outside a folder too: that is where Obsidian puts it without the setting for new notes.
const UNNAMED = /^(?:posts\/)?Untitled(?: \d+)?\.md$/;
const KEPT = "blygoth-threads";
const NAMED = /^posts\/\d{4}-\d{2}-\d{2}-\d{4}\.md$/;

module.exports = class extends Plugin {
  onload() {
    this.bar = this.addStatusBarItem();
    this.registerEditorExtension(marksFor(this));
    // While Obsidian starts, it reports every file as new.
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(this.app.vault.on("create", (file) => this.welcome(file)));
      this.registerEvent(this.app.workspace.on("file-open", () => this.nameThreads()));
      this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.showCount()));
      this.registerEvent(this.app.workspace.on("file-open", () => this.showCount()));
      this.nameThreads();
      this.readSettings();
    });
  }

  async welcome(file) {
    // A file that comes with a text, such as one from Git, is left alone.
    if (!(file instanceof TFile) || file.stat.size > 0) return;
    if (UNNAMED.test(file.path)) await this.app.fileManager.renameFile(file, this.freeName());
    else if (!NAMED.test(file.path)) return;
    const view = await this.opened(file);
    if (!view) return;
    // The name needs no change now, so on to the text.
    view.editor.focus();
    await this.nameThreads();
    this.app.commands.executeCommandById("insert-template");
  }

  /** The view of a new note, once Obsidian has put the cursor in its name. */
  async opened(file) {
    let view = null;
    for (let tries = 0; tries < 20; tries++) {
      await new Promise((done) => setTimeout(done, 50));
      const active = this.app.workspace.getActiveViewOfType(MarkdownView);
      view = active?.file === file ? active : null;
      if (view && document.activeElement?.matches(".inline-title, .view-header-title")) break;
    }
    return view;
  }

  /** One round at a time, so that two do not write the same file. */
  nameThreads() {
    this.round = (this.round ?? Promise.resolve()).then(() => this.nameEach()).catch(console.error);
    return this.round;
  }

  async nameEach() {
    const { vault, workspace } = this.app;
    // What a thread was called before, to replace only what was written here.
    const kept = this.app.loadLocalStorage(KEPT) ?? {};
    const open = workspace.getActiveFile();
    for (const leaf of workspace.getLeavesOfType("markdown")) {
      if (leaf.view instanceof MarkdownView && leaf.view.file !== open) await leaf.view.save();
    }
    for (const file of vault.getMarkdownFiles()) {
      // The author may still be writing the title of the post that is open.
      if (!file.path.startsWith("posts/") || file === open) continue;
      const title = threadTitle(await vault.cachedRead(file));
      const former = kept[file.path];
      if (!title || title === former) continue;
      await vault.process(file, (text) => withAlias(text, title, former));
      await this.keepTemplate(file, title, former);
      kept[file.path] = title;
      this.app.saveLocalStorage(KEPT, kept);
    }
  }

  /** The template for a note in this thread, which follows a new title. */
  async keepTemplate(file, title, former) {
    const { vault } = this.app;
    const at = (name) => `templates/Note in ${fileName(name)}.md`;
    if (!vault.getAbstractFileByPath("templates") || vault.getAbstractFileByPath(at(title))) return;
    const old = former && vault.getAbstractFileByPath(at(former));
    if (old instanceof TFile && (await vault.read(old)).includes(`"[[${file.basename}]]"`)) return vault.rename(old, at(title));
    await vault.create(at(title), `---\nstate: draft\nthread: "[[${file.basename}]]"\nnetworks:\ncopies:\nhoppers:\n---\n`);
  }

  async readSettings() {
    this.settings = JSON.parse(await this.app.vault.adapter.read("settings.json"));
    this.showCount();
  }

  /** What each network gets of a post, or null for any other file. */
  copiesOf(file, text) {
    if (!this.settings || !file?.path.startsWith("posts/")) return null;
    return copiesOf(text, this.settings, (name) => {
      const target = this.app.metadataCache.getFirstLinkpathDest(name, file.path);
      const { aliases } = (target && this.app.metadataCache.getFileCache(target)?.frontmatter) ?? {};
      return target && ([aliases].flat()[0] || target.basename);
    });
  }

  showCount() {
    // Also while the list of files or another panel has the focus.
    const view = this.app.workspace.getMostRecentLeaf()?.view;
    const copies = view instanceof MarkdownView && this.copiesOf(view.file, view.getViewData());
    const counts = copies && copies.map(({ label, says }) => `${label} ${says}`).join(" · ");
    this.bar.setText(counts === "" ? "No network chosen" : counts || "");
  }

  freeName() {
    for (const time = moment(); ; time.add(1, "minute")) {
      const name = `posts/${time.format("YYYY-MM-DD-HHmm")}.md`;
      if (!this.app.vault.getAbstractFileByPath(name)) return name;
    }
  }
};

/** Ends a passage by AI that is blanked out: a sign that nobody types. */
const PASSED = "\uE006";
const HEAD = /^---[ \t]*\r?\n([\s\S]*?\n)---[ \t]*\r?\n/;

/** The title of a thread that is not published yet, as plain text, or null. */
function threadTitle(text) {
  const head = HEAD.exec(text);
  if (!head || /^(?:id|thread)[ \t]*:[ \t]*\S/m.test(head[1])) return null;
  const [, heading = ""] = /^\s*# +(.+)/.exec(text.slice(head[0].length)) ?? [];
  const title = heading
    .replace(new RegExp(`!?\\[([^\\]]*)${TARGET}`, "g"), "$1")
    .replace(/(\*\*|__|[*_`])(?=\S)(.+?)\1/g, "$2")
    .replace(/[|[\]#^]+/g, " ").replace(/\s+/g, " ").trim().replace(/[.,;:]+$/, "");
  // The word in the template for a thread.
  return title && title !== "Title" ? title : null;
}

/** The text with `title` among its aliases, in place of `former`. */
function withAlias(text, title, former) {
  const head = HEAD.exec(text);
  if (!head) return text;
  const line = head[0].includes("\r\n") ? "\r\n" : "\n";
  const [block, inline, list] = /^aliases[ \t]*:[ \t]*([^\r\n]*)\r?\n((?:[ \t]*-[ \t][^\n]*\n)*)/m.exec(head[1]) ?? ["", "", ""];
  // A list within one line was written by hand, so it is left alone.
  if (inline) return text;
  const nameIn = (entry) => entry.replace(/^[ \t]*-[ \t]+/, "").trim().replace(/^(["'])(.*)\1$/, "$2").replace(/\\"/g, '"');
  const entries = list.split(/(?<=\n)/).filter((entry) => entry && nameIn(entry) !== former);
  if (!entries.some((entry) => nameIn(entry) === title)) entries.push(`  - ${JSON.stringify(title)}${line}`);
  const aliases = `aliases:${line}${entries.join("")}`;
  const settings = block ? head[1].replace(block, () => aliases) : head[1] + aliases;
  return head[0].replace(head[1], () => settings) + text.slice(head[0].length);
}

/** Without the signs that a file name or a link cannot hold on every system. */
function fileName(title) {
  const name = title.replace(/[\\/:*?"<>|#^[\]\p{C}]+/gu, " ").replace(/\s+/g, " ");
  return [...name].slice(0, 80).join("").trim().replace(/\.+$/, "");
}

/** The marks at the cuts, which follow a moment after the author stops typing. */
function marksFor(plugin) {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      this.view = view;
      this.decorations = Decoration.none;
      this.later = debounce(() => this.mark(), 200, true);
      this.later();
    }

    update({ docChanged, changes }) {
      if (!docChanged) return;
      this.decorations = this.decorations.map(changes);
      this.later();
    }

    mark() {
      const text = this.view.state.doc.toString();
      const copies = plugin.copiesOf(this.view.state.field(editorInfoField, false)?.file, text) ?? [];
      const places = new Map();
      for (const { label, cuts } of copies) {
        for (const at of cuts) places.set(at, [...(places.get(at) ?? []), label]);
      }
      this.decorations = Decoration.set([...places].sort(([a], [b]) => a - b)
        .map(([at, labels]) => Decoration.widget({ widget: new Cut(labels.join(", ")), side: 1 }).range(at)));
      this.view.dispatch({});
      plugin.showCount();
    }

    destroy() {
      this.later.cancel();
    }
  }, { decorations: (marks) => marks.decorations });
}

class Cut extends WidgetType {
  constructor(label) {
    super();
    this.label = label;
  }

  eq(other) {
    return other.label === this.label;
  }

  toDOM() {
    const mark = createSpan({ cls: "blygoth-cut", text: `✂ ${this.label}` });
    mark.setAttribute("aria-label", "A copy is cut here");
    return mark;
  }
}

// What the networks get, by the rules of src/crosspost.

const LABELS = { bluesky: "Bluesky", mastodon: "Mastodon", discord: "Discord", nostr: "Nostr", substack: "Substack", x: "X", linkedin: "LinkedIn" };
const ANY_ID = "0".repeat(26);
const signs = (text) => graphemes(text).length;

/** How a network counts, how much room the link to the post leaves, and how much there is without it. */
function rulesOf(network, page, hasPictures, xLimit) {
  const host = new URL(page).host.length + 2;
  const { characters: all, perUrl } = LIMITS[network];
  return {
    bluesky: { all, room: all - (hasPictures ? host : 0), prepare: (runs, isThread) => homeOnBluesky(runs, !hasPictures && (!isThread || runs.length === 1)), measure: ({ text }) => signs(text), thread: { next: all, measure: ({ text }) => onBluesky(text) } },
    // A server may allow more; most allow this.
    mastodon: { all, room: all - perUrl - 2, spells: true, measure: ({ text, href }) => (href ? perUrl : signs(text)), thread: { next: all } },
    discord: { all, room: all - page.length - 2, measure: ({ text }) => signs(text), lengthOfAll: (runs) => asDiscordMarkdown(runs).length },
    nostr: { all, room: all, spells: true, measure: ({ text }) => signs(text) },
    substack: { all, room: all - page.length - 2, spells: true, measure: ({ text }) => text.length },
    x: { all: xLimit, room: xLimit - perUrl - 2, spells: true, measure: ({ text, href }) => (href ? perUrl : onX(text)), thread: { next: xLimit, most: LIMITS.x.parts, prepare: withSiteNames } },
    linkedin: { all, room: all - perUrl - 2, spells: true, measure: ({ text, href }) => (href ? perUrl : text.length) },
  }[network];
}

/**
 * `text` is the source with its gaps blanked out, each with PASSED at its end,
 * and `own` is what a copy is made of, with the address `home` in their place.
 * A gap with only a picture is like any other text.
 */
function withoutGaps(source, home) {
  const blank = (text) => text.replace(/[^\n]/g, " ");
  let text = source;
  let own = "";
  let end = 0;
  let isAfterHome = false;
  for (const { 0: whole, 1: shown, index } of withoutCode(source).matchAll(GAP)) {
    const start = index + "[TK]".length;
    const answer = ANSWER.exec(shown);
    const from = answer ? start + answer.index + answer[0].length : start + shown.length;
    const passage = source.slice(from, start + shown.length);
    const isDrawn = passage.trim() && isPictures(embedsAsMarkdown(passage));
    const until = index + whole.length;
    const rest = blank(source.slice(start + shown.length, until));
    text = text.slice(0, index) + blank(source.slice(index, from)) + (isDrawn ? passage + rest : `${blank(passage)}${rest.slice(0, -1)}${PASSED}`) + text.slice(until);
    const before = source.slice(end, index).trimEnd();
    own += `${before}\n\n${isDrawn ? passage : isAfterHome && !before.trim() ? "" : home}\n\n`;
    isAfterHome = !isDrawn;
    end = until;
  }
  return { text, own: own + source.slice(end).trimStart() };
}

/**
 * `{ label, says, cuts }` for each network of a post: what the bar says, and
 * where in `source` its copy ends or goes on in another part.
 */
function copiesOf(source, settings, wordsOf) {
  const head = HEAD.exec(source);
  if (!head) return null;
  const lines = head[1].replace(/\n[ \t]*-[ \t]+/g, " ");
  const setting = (name) => new RegExp(`^${name}[ \\t]*:[ \\t]*(.*)$`, "im").exec(lines)?.[1].trim().replace(/^(["'])(.*)\1$/, "$2") ?? "";
  const networks = [...new Set(setting("networks").toLowerCase().split(/[\s,[\]"']+/))].filter((name) => Object.hasOwn(LABELS, name));
  // The line of a network chooses it too.
  for (const name of Object.keys(LABELS)) if (setting(name) && !networks.includes(name)) networks.push(name);
  const from = head[0].length;
  const page = `${settings.origin}t/${ANY_ID}/`;
  const { text: written, own } = withoutGaps(source.slice(from), page);
  const usual = (name) => (typeof settings.copies === "string" ? settings.copies : settings.copies?.[name]);
  const styleOn = (name) => styleOf((name !== "discord" && setting(name)) || setting("copies") || usual(name)) ?? USUAL_COPIES[name];

  const body = embedsAsMarkdown(own).replace(/(!?\[\[)([^\]|\n]+?)[ \t]*(\|[^\]\n]*)?\]\]/g, (whole, start, name, label) => {
    const words = label ?? `|${wordsOf(name) ?? ""}`;
    return `${start}${ANY_ID}${words}]]`;
  }).trim();
  const kind = !setting("thread") && (setting("kind") === "thread" || /^# /.test(body) || /^\s*!\[\[/m.test(body) || setting("answers")) ? "thread" : "fragment";
  const post = { content_md: body, origin: settings.origin, kind, home: page };
  const isQuoting = /^\s*!\[\[/m.test(body);
  const seen = kind === "thread" ? written.replace(/^\s*#{1,6}[ \t].*/, (title) => " ".repeat(title.length)) : written;
  return networks.map((name) => {
    const label = LABELS[name];
    const style = styleOn(name);
    if (style === "link") return { label, says: "gets the title and the link", cuts: [] };
    const { runs } = wordsFor({ ...post, asThread: true });
    const noLink = style === "nolink" && (!isQuoting || isLinked(runs)) && runs.length > 0;
    const form = { ...post, asThread: style === "thread" || noLink };
    // A thread with only a title starts with its first note.
    if (kind === "thread" && !wordsFor(form).runs.length) return { label, says: "waits for the first note", cuts: [] };
    const rules = rulesOf(name, page, /!\[[^\]]*\]\(/.test(body), settings.x_limit ?? LIMITS.x.characters);
    return (noLink && countOn(label, rules, wordsFor({ ...form, noLink }), { noLink, form, seen, from }))
      || countOn(label, rules, wordsFor(form), { noLink: false, form, seen, from });
  });
}

/** One entry of `copiesOf`, or null for a text that needs the link because it does not fit. */
function countOn(label, rules, words, { noLink, form, seen, from }) {
  const { spells, measure, thread, lengthOfAll = null } = rules;
  const said = rules.prepare?.(words.runs, form.asThread) ?? words.runs;
  const room = noLink || (form.asThread && isLinked(said)) ? rules.all : rules.room;
  // An address that is written after its label has no place of its own in the text.
  const runs = spells ? said.flatMap((run) => (run.href && run.href !== run.text
    ? [{ ...run, href: undefined }, { text: " (", isAdded: true }, { text: run.href, href: run.href, isAdded: true }, { text: ")", isAdded: true }] : [run])) : said;
  const place = placesIn(seen, runs);
  const sizeOf = (some) => some.reduce((sum, run) => sum + measure(run), 0);
  const size = Math.ceil(sizeOf(runs));
  const parts = form.asThread && thread ? split(thread.prepare?.(runs) ?? runs, (part) => (part ? thread.next : room), thread.measure ?? measure) : null;
  if (parts && parts.length <= (thread.most ?? Infinity)) {
    let until = 0;
    const cuts = parts.slice(0, -1).map((part) => from + place(until += lengthOf(part)));
    return { label, says: parts.length > 1 ? `${size} in ${parts.length} posts` : `${size} / ${room}`, cuts };
  }
  if (noLink && (parts || (lengthOfAll ?? sizeOf)(runs) > room)) return null;
  let limit;
  let isCut;
  const kept = cutWithLink({ runs }, (isOpen) => {
    const most = isOpen ? rules.all : rules.room;
    limit = words.whole ? most : Math.min(most, THREAD_OPENING);
    let { runs: left, cut } = shorten(runs, limit, measure);
    // Some signs take more room than they are counted for.
    for (let less = limit; (lengthOfAll ?? sizeOf)(left) > most;) {
      ({ runs: left, cut } = shorten(runs, less -= Math.max(1, Math.floor(less / 50)), measure));
    }
    isCut = cut;
    return left;
  });
  const dots = kept.findLastIndex(({ text }) => text === "…");
  return { label, says: `${size} / ${limit}`, cuts: isCut ? [from + place(lengthOf(dots < 0 ? kept : kept.slice(0, dots)))] : [] };
}

/** Spaces are left out, because a cut may drop them. */
const lengthOf = (runs) => runs.reduce((sum, { text }) => sum + text.replace(/\s/g, "").length, 0);

/**
 * Finds the place in the Markdown after the first `count` signs of `runs`:
 * the signs are the same and in the same order, with Markdown's own between.
 */
function placesIn(source, runs) {
  const blank = (match) => " ".repeat(match.length);
  const seen = changeEmbeds(source, blank)
    .replace(/^\s*#{1,6}[ \t]/, blank)
    .replace(new RegExp(`!\\[[^\\]]*${TARGET}|^!\\[\\[.*\\]\\][ \\t]*$`, "gm"), blank)
    .replace(new RegExp(TARGET, "g"), blank)
    .replace(/\[\[[^\]|\n]+(?=\|)/g, blank);
  const after = [];
  let at = 0;
  for (const { text, isAdded, isHome } of runs) {
    if (isHome) {
      const gap = /\uE006(?:\s*\uE006)*/g;
      gap.lastIndex = at;
      if (gap.test(seen)) at = gap.lastIndex;
    }
    for (const sign of text.replace(/\s/g, "")) {
      const found = isAdded || isHome ? -1 : seen.indexOf(sign, at);
      // Not found are, for example, the dot of a list and the title of a post behind a link.
      if (found >= 0 && found - at < 200) at = found + sign.length;
      for (let i = 0; i < sign.length; i++) after.push(at);
    }
  }
  return (count) => {
    const end = count ? after[Math.min(count, after.length) - 1] : 0;
    // Not between a word and the signs or the address that belong to it.
    return end + new RegExp(`^(?:${TARGET}|\\]\\]|[*_\`]+)*`).exec(source.slice(end))[0].length;
  };
}

// ---- src/crosspost/rules.js

// What fits on each network, and how it counts. The Obsidian plugin counts with
// the same rules: after a change here, run `node scripts/obsidian.js`.

/** `perUrl` is what an address costs, when that is not its length. */
const LIMITS = {
  bluesky: { characters: 300, bytes: 3000 },
  // Used when the server does not say what it allows.
  mastodon: { characters: 500, perUrl: 23 },
  discord: { characters: 2000 },
  nostr: { characters: 5000 },
  substack: { characters: 10_000 },
  linkedin: { characters: 3000, perUrl: 24 },
  // Accounts that pay have more. `parts` is how many posts a thread can have.
  x: { characters: 280, perUrl: 23, parts: 25 },
};
/** How much of a thread's opening a copy shows at most. */
const THREAD_OPENING = 500;

// "text" is an earlier word for "cut".
const COPIES = { cut: "cut", text: "cut", link: "link", thread: "thread", nolink: "nolink" };
/** What a copy of a post is, however "no link" is written, or undefined. */
const styleOf = (value) => {
  const word = typeof value === "string" ? value.toLowerCase().replace(/[\s_-]+/g, "") : "";
  return Object.hasOwn(COPIES, word) ? COPIES[word] : undefined;
};
/** What each network gets unless the settings or a post say otherwise. LinkedIn and X show posts with links to fewer people. */
const USUAL_COPIES = { bluesky: "cut", mastodon: "cut", discord: "cut", nostr: "cut", substack: "cut", x: "nolink", linkedin: "nolink" };

const bytesOf = (text) => new TextEncoder().encode(text).length;
/** Both limits of Bluesky at once: a character counts for more when it takes over ten bytes. */
const onBluesky = (text) => Math.max(graphemes(text).length, bytesOf(text) * LIMITS.bluesky.characters / LIMITS.bluesky.bytes);

/**
 * On Bluesky a link needs no written address, so the site's name is enough. At
 * the end it is left out where a link card (`hasCard`) follows.
 */
const homeOnBluesky = (runs, hasCard) => {
  const shown = hasCard && runs.at(-1)?.isHome ? runs.slice(0, runs.at(-2)?.text === "\n\n" ? -2 : -1) : runs;
  return shown.map((run) => (run.isHome ? { ...run, text: new URL(run.href).host } : run));
};

/** X counts most scripts as 1, and emoji and the rest as 2. */
const NARROW = /^[\u0000-\u10ff\u2000-\u200d\u2010-\u201f\u2032-\u2037]*$/;
// X turns bare site names into links too, at the price of a full address.
const SITE_NAME = /[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu;
function onX(text) {
  const wide = graphemes(text).reduce((sum, g) => sum + (NARROW.test(g) ? g.length : 2), 0);
  return [...text.matchAll(SITE_NAME)].reduce((sum, [name]) => sum + Math.max(0, LIMITS.x.perUrl - name.length), wide);
}

/** Site names in pieces of their own, so that each counts as the address that X makes of it. */
const withSiteNames = (runs) => runs.flatMap((run) => {
  if (run.href) return [run];
  const names = [...run.text.matchAll(SITE_NAME)];
  const ends = [0, ...names.map((name) => name.index + name[0].length)];
  return [...names.flatMap(([name], i) => [{ text: run.text.slice(ends[i], names[i].index) }, { text: name, href: name }]), { text: run.text.slice(ends.at(-1)) }]
    .filter(({ text }) => text);
});

const escapeText = (text) => text.replace(/[\\*_~`|<[\]]/g, "\\$&");

/** Discord reads Markdown. Angle brackets keep it from adding a preview for every link. */
function written({ text, href, isHome }) {
  if (!href) return escapeText(text);
  if (isHome) return href;
  if (href === text) return `<${href}>`;
  // It shows a link as raw text if its label looks like an address.
  return text.includes("://") ? `${escapeText(text)} (<${href}>)` : `[${escapeText(text)}](<${href}>)`;
}
/**
 * Also without the signs that would start a heading, a quote or a list at the
 * start of a line. It shows a quote as one, so our quotation marks are left out.
 */
function asDiscordMarkdown(runs) {
  const blocks = [];
  for (const run of runs) {
    const isQuote = run.quote !== undefined;
    if (run.isAdded) continue;
    if (blocks.at(-1)?.isQuote !== isQuote) blocks.push({ isQuote, text: "" });
    blocks.at(-1).text += written(run);
  }
  return blocks.map(({ isQuote, text }) => {
    const safe = text.replace(/^(\s*)([#>+-])/gm, "$1\\$2");
    return isQuote ? safe.replace(/^/gm, "> ") : safe;
  }).join("");
}

// ---- src/crosspost/text.js

// From a post's Markdown to what a social network shows: plain text, with the
// places where links were.
const ID = "[0-9a-hjkmnp-tv-z]{26}";
const DIRECTIVE_LINE = new RegExp(`^\\s*!\\[\\[${ID}[^\\]]*\\]\\]\\s*$`);
// An address may have brackets in it, if they come in pairs, as in Norris_(philosopher).
const PAIRED = "\\((?:[^\\s()]|\\([^\\s()]*\\))*\\)";
const HREF = `(?:\\\\[()]|\\\\(?![()])|[^\\s()\\\\]|${PAIRED})+`;
/** What stands after the words of a link: its address and perhaps a title. */
const TARGET = `\\]\\((?:${HREF})?(?:\\s+"[^"]*")?\\)`;
const INLINE = new RegExp([
  "(?<code>`+)(?<codeText>.+?)\\k<code>",
  `\\[\\[${ID}(?:\\s*\\|(?<itemLabel>.*?))?\\]\\]`,
  `!\\[(?<alt>[^\\]]*)\\]\\((?:${HREF})?(?:\\s+"[^"]*")?\\)`,
  `\\[(?<label>(?:[^\\[\\]]|\\\\.)+)\\]\\((?<href>${HREF})(?:\\s+"[^"]*")?\\)`,
  "<(?<auto>https?:\\/\\/[^>\\s]+)>",
  `(?<bare>https?:\\/\\/(?:${PAIRED}|[^\\s<>.,;:!?'")\\]]|[.,;:!?'")\\]]+(?=[^\\s<>.,;:!?'")\\]]))+)`,
  "\\\\(?<escaped>[!-/:-@\\[-`{-~])",
  "(?<strong>\\*\\*|__)(?=\\S)(?<strongText>.+?)(?<=\\S)\\k<strong>",
  "(?<![\\w*])(?<em>[*_])(?=\\S)(?<emText>.+?)(?<=\\S)\\k<em>(?![\\w*])",
].join("|"), "gs");

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const graphemes = (text) => Array.from(segmenter.segment(text), (part) => part.segment);

/** Inline Markdown to a list of `{ text, href? }`. */
function inline(source, base, depth = 0) {
  if (depth > 5) return [{ text: source }];
  const runs = [];
  let from = 0;
  for (const match of source.matchAll(INLINE)) {
    if (match.index > from) runs.push({ text: source.slice(from, match.index) });
    from = match.index + match[0].length;
    const { codeText, itemLabel, alt, label, href, auto, bare, escaped, strongText, emText } = match.groups;
    if (codeText !== undefined) runs.push({ text: codeText });
    else if (alt !== undefined) continue; // pictures travel as attachments
    else if (label !== undefined) {
      const text = inline(label, base, depth + 1).map((run) => run.text).join("");
      const url = absolute(href.replace(/\\([()])/g, "$1"), base);
      runs.push(url ? { text, href: url } : { text });
    } else if (auto ?? bare) runs.push({ text: auto ?? bare, href: auto ?? bare });
    else if (escaped !== undefined) runs.push({ text: escaped });
    else if (strongText ?? emText) runs.push(...inline(strongText ?? emText, base, depth + 1));
    else if (itemLabel?.trim()) runs.push({ text: itemLabel.trim() });
  }
  if (from < source.length) runs.push({ text: source.slice(from) });
  return runs;
}

function absolute(href, base) {
  try {
    const url = new URL(href, base);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

const QUOTE_LINE = /^ {0,3}> ?/;
const NEW_BLOCK = /^ {0,3}(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|`{3}|~{3}|([-*_])(?:\s*\1){2,}\s*$)/;
const DASH = /^\s*([-–—―]|--)\s*(?=[^\s–—―-])/;
const PAIRS = ["“”", "„“", "„”", "«»", "»«", "\"\""];

const mark = (text) => ({ text, isAdded: true });

/**
 * The paragraphs of a quote in quotation marks, unless its author wrote them:
 * each paragraph opens with one, and the last one closes. A last line that
 * begins with a dash says whose words they are and stays outside. `quote` in a
 * run holds the mark that is needed if the text ends there; what `isAdded`
 * does not stand in the post.
 */
function quoted(lines, base, depth) {
  const written = lines.findLastIndex((line) => line.trim());
  const others = lines.slice(0, Math.max(written, 0)).filter((line) => line.trim());
  const dash = DASH.exec(lines[written] ?? "")?.[1];
  // Several lines with the same dash are a list or a dialogue.
  const source = dash && others.length && !others.some((line) => DASH.exec(line)?.[1] === dash) ? lines[written].trim() : null;
  const paragraphs = paragraphsOf(lines.slice(0, source === null ? lines.length : written).join("\n"), base, depth + 1);
  if (!paragraphs.length) return source === null ? [] : paragraphsOf(source, base, depth + 1);
  const words = paragraphs.map(plain).join("\n").trim();
  const hasMarks = PAIRS.some(([open, close]) => words.length > 2 && words.startsWith(open) && words.endsWith(close) && !words.slice(1, -1).includes(close));
  const [open, close] = hasMarks ? ["", ""] : depth % 2 ? ["‘", "’"] : ["“", "”"];
  const result = paragraphs.map((runs) => [...(open ? [mark(open)] : []), ...runs.map((run) => ({ ...run, quote: (run.quote ?? "") + close }))]);
  if (close) result.at(-1).push(mark(close));
  if (source !== null) result.at(-1).push({ text: "\n" }, ...inline(source, base));
  return result;
}

/** With its closing mark, if the text ends inside a quote. */
const closed = (runs) => (runs.at(-1)?.quote ? [...runs, mark(runs.at(-1).quote)] : runs);

/** Paragraphs of runs. Quotes of other posts are left to the original. */
function paragraphsOf(markdown, base, depth = 0) {
  const paragraphs = [];
  let lines = [];
  let fence = null;
  let afterDirective = false;
  const end = () => {
    if (lines.length) {
      const runs = lines.flatMap((line, i) => [...(i ? [{ text: line.hard ? "\n" : " " }] : []), ...line.runs]);
      if (runs.some((run) => run.text.trim())) paragraphs.push(runs);
    }
    lines = [];
  };
  let quote = null;
  const endQuote = () => {
    if (quote) paragraphs.push(...quoted(quote, base, depth));
    quote = null;
  };
  for (const raw of markdown.split(/\r?\n/)) {
    if (quote) {
      // A line without the sign still belongs to the paragraph before it.
      if (QUOTE_LINE.test(raw) || (raw.trim() && quote.at(-1).trim() && !NEW_BLOCK.test(raw) && !DIRECTIVE_LINE.test(raw))) {
        quote.push(raw.replace(QUOTE_LINE, ""));
        continue;
      }
      endQuote();
    }
    const fenceMark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (fence) {
      if (fenceMark?.startsWith(fence)) { fence = null; end(); } else lines.push({ hard: true, runs: [{ text: raw }] });
      continue;
    }
    if (fenceMark) { end(); fence = fenceMark; continue; }
    if (!raw.trim()) { end(); afterDirective = false; continue; }
    if (DIRECTIVE_LINE.test(raw)) { end(); afterDirective = true; continue; }
    if (afterDirective && (afterDirective === "quote" || /^ {0,3}>/.test(raw))) { afterDirective = "quote"; continue; }
    afterDirective = false;
    if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(raw)) { end(); continue; }
    const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(raw);
    if (heading) { end(); lines.push({ runs: inline(heading[1], base) }); end(); continue; }
    if (QUOTE_LINE.test(raw) && depth < 5) { end(); quote = [raw.replace(QUOTE_LINE, "")]; continue; }
    const bullet = /^\s*(?:[-*+]|(\d+[.)]))\s+(.*)$/.exec(raw);
    const previousBreaks = lines.at(-1)?.breaks ?? false;
    const text = (bullet?.[2] ?? raw).trim().replace(/\\$/, "");
    const prefix = bullet ? `${bullet[1] ?? "•"} ` : "";
    lines.push({
      hard: Boolean(bullet) || previousBreaks,
      breaks: / {2,}$|\\$/.test(raw),
      runs: [...(prefix ? [{ text: prefix }] : []), ...inline(text, base)],
    });
  }
  end();
  endQuote();
  return paragraphs;
}

const joinParagraphs = (paragraphs) => paragraphs.flatMap((runs, i) => (i ? [{ text: "\n\n" }, ...runs] : runs));
const plain = (runs) => runs.map((run) => run.text).join("");

/**
 * Runs cut to `limit` as `measure` counts them, at a word where possible. After
 * the ellipsis comes the closing mark of a quote that is cut.
 */
function shorten(runs, limit, measure = (run) => graphemes(run.text).length) {
  const total = runs.reduce((sum, run) => sum + measure(run), 0);
  if (total <= limit) return { runs, cut: false };
  const kept = [];
  const most = Math.max(0, ...runs.map((run) => (run.quote ? measure({ text: run.quote }) : 0)));
  let room = limit - 1 - most; // for the ellipsis and that mark
  for (const run of runs) {
    const size = measure(run);
    if (size <= room) { kept.push(run); room -= size; continue; }
    if (!run.href) {
      const part = graphemes(run.text).slice(0, room).join("");
      const word = part.replace(/\s+\S*$/, "");
      kept.push({ ...run, text: word.length > part.length / 2 ? word : part });
    }
    break;
  }
  // Nor may it end with a mark that has just opened a quote.
  while (kept.length && (!kept.at(-1).text.trim() || (kept.at(-1).isAdded && /^[“‘]$/.test(kept.at(-1).text)))) kept.pop();
  if (kept.length) {
    const last = kept.at(-1);
    kept[kept.length - 1] = { ...last, text: last.text.replace(/[\s.,;:]+$/, "") };
  }
  // The link in place of a text by AI also leads to the rest.
  if (kept.at(-1)?.isHome) return { runs: kept, cut: true };
  const { quote } = kept.at(-1) ?? {};
  return { runs: closed([...kept, { text: "…", ...(quote !== undefined && { quote }) }]), cut: true };
}

/**
 * Runs in as many parts as they need, each no longer than `limitOf(part)`:
 * cut between paragraphs where that leaves no short part, else between
 * sentences, else between words. `split(runs, …)[0]` always exists.
 */
function split(runs, limitOf, measure = (run) => graphemes(run.text).length) {
  // An address stays in one piece; everything else is cut anywhere.
  const pieces = runs.flatMap((run) => (run.href === run.text ? [run] : graphemes(run.text).map((text) => ({ ...run, text }))));
  const costs = pieces.map((piece) => measure(piece));
  const isSpace = (piece) => piece !== undefined && !piece.text.trim();
  const kindOf = (at, from) => {
    if (pieces[at].text === "\n" && pieces[at + 1]?.text === "\n") return "paragraph";
    const before = pieces.slice(Math.max(from, at - 3), at).map(({ text }) => text).join("");
    return /(?:\D\.|[!?…])["'”’)\]]?$/.test(before) ? "sentence" : "word";
  };
  const parts = [];
  for (let from = 0; from < pieces.length || !parts.length;) {
    while (isSpace(pieces[from])) from++;
    const limit = limitOf(parts.length);
    const best = {};
    let size = 0;
    let at = from;
    for (; at < pieces.length; at++) {
      if (isSpace(pieces[at]) && !isSpace(pieces[at - 1])) best[kindOf(at, from)] = { at, size };
      if (size + costs[at] > limit) break;
      size += costs[at];
    }
    let end = at;
    if (at < pieces.length) {
      const { paragraph, sentence, word } = best;
      const last = Math.max(...[paragraph, sentence, word].map((cut) => cut?.at ?? 0));
      end = [paragraph, sentence].find((cut) => cut?.size > limit / 2)?.at ?? (last || at);
      if (end === from) { // one address, longer than a whole part
        parts.push([{ ...pieces[from], text: `${graphemes(pieces[from].text).slice(0, limit - 1).join("")}…` }]);
        from++;
        continue;
      }
    }
    const part = [];
    let until = end;
    while (until > from && isSpace(pieces[until - 1])) until--;
    for (const piece of pieces.slice(from, until)) {
      if (part.length && part.at(-1).href === piece.href && piece.href !== piece.text) part.at(-1).text += piece.text;
      else part.push({ ...piece });
    }
    parts.push(part);
    from = end;
    while (isSpace(pieces[from])) from++;
  }
  return parts;
}

/** For networks without labelled links: a label followed by its address. */
function spellLinks(runs) {
  return runs.flatMap((run) => (run.href && run.href !== run.text
    ? [{ ...run, href: undefined, text: `${run.text} (` }, { ...run, text: run.href }, { ...run, href: undefined, text: ")" }]
    : [run]));
}

/** The post's first heading or line, for a link card. */
function titleOf(paragraphs, limit = 100) {
  return paragraphs.length ? plain(shorten(closed(paragraphs[0]).map(({ href, ...run }) => run), limit).runs) : "";
}

/** Whether the link to the post stands in the text itself, so that none is needed at the end. */
const isLinked = (runs) => runs.some((run) => run.isHome);

/**
 * The runs of a copy that is cut where it has to be. `cutTo(isOpen)` cuts for
 * the room with (`false`) or without (`true`) a link at the end, which a copy
 * needs unless the link in place of a text by AI is still in it.
 */
function cutWithLink(words, cutTo) {
  const open = isLinked(words.runs) ? cutTo(true) : null;
  return open && isLinked(open) ? open : cutTo(false);
}

/**
 * What to say: a fragment in full, a thread by its opening, and of a post sent
 * as a link only its title or first words. A post sent as a thread is there in
 * full, whatever it is on the blyg. In one without a link, linked words are
 * only words; an address that stands in the text itself stays. The address
 * `item.home` on a line of its own stands for a text by AI; it is marked `isHome`.
 */
function wordsFor(item) {
  const written = paragraphsOf(item.content_md, item.origin);
  const isHome = (runs) => item.home !== undefined && runs.length === 1 && runs[0].href === item.home;
  const paragraphs = written.map((runs) => (isHome(runs) ? [{ ...runs[0], isHome: true }]
    : item.noLink ? runs.map((run) => (run.href === run.text ? run : { ...run, href: undefined })) : runs));
  const own = (some) => some.filter((runs) => !isLinked(runs));
  if (item.asLink) return { runs: [{ text: titleOf(own(paragraphs)) }], paragraphs: own(paragraphs), whole: true };
  if (item.kind !== "thread") return { runs: joinParagraphs(paragraphs), paragraphs: own(paragraphs), whole: true };
  // The title of a thread stays on the blyg: elsewhere it starts like any other thread.
  const text = /^\s{0,3}#{1,6}\s/.test(item.content_md) ? paragraphs.slice(1) : paragraphs;
  // But a link alone would not say what it leads to.
  const start = text.length && isLinked(text[0]) ? paragraphs.slice(0, paragraphs.length - text.length) : [];
  const named = own(text).length ? own(text) : own(paragraphs);
  if (item.asThread) return { runs: joinParagraphs([...start, ...text]), paragraphs: named, whole: true };
  return { runs: closed(joinParagraphs([...start, ...text.slice(0, 1)])), paragraphs: named, whole: false };
}

// ---- src/publish/embeds.js

// Pictures as Obsidian writes them when they are dragged into a post:
// `![[name.png]]`, or `![[name.png|what it shows]]`. The Obsidian plugin reads
// them too: after a change here, run `node scripts/obsidian.js`.

// Other kinds of files are known as well, so that they are refused and not shown as text.
// Code comes first, to be passed over.
const EMBED = /(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|!\[\[([^\]|#\n]+?\.(?:jpe?g|png|gif|webp|svg|bmp|avif|heic|tiff?|pdf|mp[34]|m4a|mov|webm|wav|ogg))[ \t]*(?:#[^\]|\n]*)?(?:\|((?:(?!\]\])[^\n])*))?\]\]/gi;

/** The text with `change(whole, name, label)` in place of each embedded file. A quote, `![[a post]]`, has no such ending. */
function changeEmbeds(source, change) {
  let text = "";
  let from = 0;
  for (const { 0: whole, 2: name, 3: label = "", index } of withoutCode(source).matchAll(EMBED)) {
    if (!name) continue;
    text += source.slice(from, index) + change(whole, name.trim(), label);
    from = index + whole.length;
  }
  return text + source.slice(from);
}

/** The same pictures in Markdown. `placeOf` gives where a file is within the folder `pictures`. */
function embedsAsMarkdown(source, placeOf = (name) => name) {
  return changeEmbeds(source, (_, name, label) => {
    // Obsidian's width, such as 300 or 300x200, says nothing about the picture.
    const words = label.replace(/(?:^|\|)[ \t]*\d+(?:x\d+)?[ \t]*$/, "").replace(/[\\|]/g, " ").replaceAll("[", "(").replaceAll("]", ")").trim();
    const place = encodeURI(placeOf(name)).replaceAll("(", "%28").replaceAll(")", "%29");
    return `![${words}](../pictures/${place})`;
  });
}

// ---- src/publish/gap-marks.js

// The marks of a gap for an AI. The Obsidian plugin reads them too: after a
// change here, run `node scripts/obsidian.js`.
const GAP = /^\[TK\]((?:(?!^\[TK\])[\s\S])*?)\[\/TK\][ \t]*$/gm;
const ANSWER = /\[=[ \t]*([^\]\n]*)\]/;

/** Whether a passage is only pictures. The label is for text, and so is what the protocol asks (§5.7: "prose"). */
const isPictures = (passage) => !passage.replace(/!\[(?:[^\]\\]|\\.)*\]\([^)\n]*\)/g, "").trim();

/** The text with its code blocks blanked out: marks in code are only shown, not meant. */
function withoutCode(text) {
  let fence = null;
  return text.split("\n").map((line) => {
    const [, mark, rest] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    const isCode = fence || (mark && !(mark[0] === "`" && rest.includes("`")));
    if (!fence && isCode) fence = mark;
    else if (fence && mark?.[0] === fence[0] && mark.length >= fence.length && !rest.trim()) fence = null;
    return isCode ? " ".repeat(line.length) : line;
  }).join("\n");
}
