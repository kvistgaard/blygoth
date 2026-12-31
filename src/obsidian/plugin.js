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
// A gap for an AI has a button that fills it. Then, and only then, something is
// sent: the request, the posts named in it and this post go to Claude, through
// the Claude Code that the author has installed and signed in to. When the
// request needs facts, Claude searches the web for them.
//
// A picture that is dragged or pasted into a post is written with its place, as
// in other editors, and a list of the pictures opens after `![`. Both ask what the picture shows.
//
// This is the source. `node scripts/obsidian.js` puts it, with the parts of
// blygoth that it imports, into the template as one file, which Obsidian needs.
import { LIMITS, THREAD_OPENING, USUAL_COPIES, asDiscordMarkdown, homeOnBluesky, onBluesky, onX, styleOf, withSiteNames } from "../crosspost/rules.js";
import { TARGET, cutWithLink, graphemes, isLinked, shorten, split, wordsFor } from "../crosspost/text.js";
import { changeEmbeds, embedsAsMarkdown } from "../publish/embeds.js";
import { ANSWER, GAP, isPictures, withoutCode } from "../publish/gap-marks.js";
import { locateClaude, pathFromRegistry } from "./claude.js";
import { answerIn, changesFor, examplesFrom, gapsIn, readable, requestFor, signed, sourcesOf, stepIn } from "./fill.js";
import { isPicture, pictureAt, pictureLine, picturesFor, restOf } from "./pictures.js";

const { EditorSuggest, MarkdownView, Modal, Notice, Platform, Plugin, TFile, debounce, editorInfoField, moment } = require("obsidian");
const { Decoration, ViewPlugin, WidgetType } = require("@codemirror/view");

// Outside a folder too: that is where Obsidian puts it without the setting for new notes.
const UNNAMED = /^(?:posts\/)?Untitled(?: \d+)?\.md$/;
const KEPT = "blygoth-threads";
const NAMED = /^posts\/\d{4}-\d{2}-\d{2}-\d{4}\.md$/;

module.exports = class extends Plugin {
  onload() {
    this.bar = this.addStatusBarItem();
    this.registerEditorExtension(marksFor(this));
    this.busy = new Map();
    this.registerEditorSuggest(new Pictures(this.app));
    this.writePlaces();
    if (Platform.isDesktopApp) {
      this.registerEditorExtension(buttonsFor(this));
      this.addCommand({
        id: "fill-gap",
        name: "Fill the gap with AI",
        editorCheckCallback: (checking, editor, { file }) => {
          const gap = file?.path.startsWith("posts/") && gapAt(editor.getValue(), editor.posToOffset(editor.getCursor()));
          if (gap && !checking) this.fill(file, gap);
          return Boolean(gap);
        },
      });
    }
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

  /**
   * Obsidian asks here for the link to a file that is dragged or pasted. If it
   * should stop asking, it writes `![[name.png]]`, which blygoth reads as well.
   */
  writePlaces() {
    const { app } = this;
    const { fileManager, workspace } = app;
    const usual = fileManager.generateMarkdownLink;
    const ours = function (file, from, ...more) {
      const theirs = usual.call(this, file, from, ...more);
      if (!from?.startsWith("posts/") || !isPicture(file)) return theirs;
      const line = pictureLine(file);
      setTimeout(() => {
        // Once the line stands in the text.
        const editor = workspace.activeEditor?.editor;
        const at = editor?.getCursor();
        if (at && editor.getLine(at.line).slice(0, at.ch).endsWith(line)) new Description(app, file, editor, { line: at.line, ch: at.ch - line.length }).open();
      }, 100);
      // Obsidian may add the sign for a picture later.
      return theirs.startsWith("!") ? line : line.slice(1);
    };
    fileManager.generateMarkdownLink = ours;
    this.register(() => {
      if (fileManager.generateMarkdownLink === ours) fileManager.generateMarkdownLink = usual;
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

  /** Lets Claude write the passage of a gap, and puts it into the post. */
  async fill(file, { asked, written, index }) {
    const key = keyOf(file, index);
    if (this.busy.has(key)) return;
    try {
      if (!asked) throw new Error("Write between [TK] and [/TK] what you want");
      const text = this.viewOf(file)?.editor.getValue() ?? await this.app.vault.read(file);
      const gap = gapsIn(text).find((one) => one.asked === asked && one.written === written);
      if (!gap) return;
      const sources = await Promise.all(sourcesOf(asked).map((name) => this.sourceFor(name, file)));
      const progress = new Progress();
      this.setBusy(key, progress);
      const answer = answerIn(await askClaude(requestFor(text, gap, sources, await this.examplesFor(file)), (step) => progress.goTo(step)));
      const at = new Date().toISOString().replace(/\.\d+Z$/, "Z");
      if (!await this.write(file, gap, { ...answer, at })) {
        await navigator.clipboard.writeText(signed({ ...answer, at }));
        new Notice("The gap has changed in the meantime. The text for it is in the clipboard. Paste it with its first line, [= …], between your request and [/TK]. That line tells blygoth that AI wrote the text.", 0);
      }
    } catch (error) {
      new Notice(`The gap is not filled. ${error.message}`, 0);
    } finally {
      this.setBusy(key, null);
    }
  }

  /** In the file, also when the post is open: the editor does not let a plugin change its settings. */
  async write(file, sent, answer) {
    await this.viewOf(file)?.save();
    let isWritten = false;
    await this.app.vault.process(file, (text) => {
      const changes = changesFor(text, sent, answer);
      isWritten = Boolean(changes);
      // From the end, so that the places before it stay right.
      return (changes ?? []).reverse().reduce((whole, { from, to, text: words }) => whole.slice(0, from) + words + whole.slice(to), text);
    });
    return isWritten;
  }

  /** What a named post says. A thread is its opening and its published notes. */
  async sourceFor(name, from) {
    const { metadataCache, vault } = this.app;
    if (!name) throw new Error("Name a post between [[ and ]], or take them out");
    const file = metadataCache.getFirstLinkpathDest(name, from.path);
    if (!file?.path.startsWith("posts/")) throw new Error(`There is no post “${name}”`);
    const notes = vault.getMarkdownFiles().filter((other) => {
      const { thread, state } = metadataCache.getFileCache(other)?.frontmatter ?? {};
      const [, target] = /^\[\[([^\]|#]+)/.exec(typeof thread === "string" ? thread : "") ?? [];
      return target && state === "publish" && other !== from && metadataCache.getFirstLinkpathDest(target, other.path) === file;
    }).sort((a, b) => a.path.localeCompare(b.path));
    const texts = await Promise.all([file, ...notes].map(async (one) => readable(await vault.cachedRead(one))));
    return { name, text: texts.join("\n\n") };
  }

  /** How the author writes: the published posts that were changed last. */
  async examplesFor(from) {
    const { metadataCache, vault } = this.app;
    const posts = vault.getMarkdownFiles()
      .filter((file) => file !== from && file.path.startsWith("posts/") && metadataCache.getFileCache(file)?.frontmatter?.state === "publish")
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
    return examplesFrom(await Promise.all(posts.slice(0, 40).map((file) => vault.cachedRead(file))));
  }

  viewOf(file) {
    const views = this.app.workspace.getLeavesOfType("markdown").map(({ view }) => view);
    return views.find((view) => view instanceof MarkdownView && view.file === file);
  }

  setBusy(key, progress) {
    this.busy.get(key)?.stop();
    if (progress) this.busy.set(key, progress);
    else this.busy.delete(key);
    // The buttons are drawn again at any change of the editor, also an empty one.
    for (const { view } of this.app.workspace.getLeavesOfType("markdown")) view.editor?.cm?.dispatch({});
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
/** The list of pictures. */
class Pictures extends EditorSuggest {
  onTrigger(cursor, editor, file) {
    if (!file?.path.startsWith("posts/")) return null;
    const found = pictureAt(editor.getLine(cursor.line).slice(0, cursor.ch));
    // Without a fitting picture, the words are a description.
    if (!found || !picturesFor(this.app.vault.getFiles(), found.query).length) return null;
    this.words = found.words;
    return { start: { line: cursor.line, ch: found.start }, end: cursor, query: found.query };
  }

  getSuggestions({ query }) {
    return picturesFor(this.app.vault.getFiles(), query).slice(0, 50);
  }

  renderSuggestion(file, item) {
    item.addClass("blygoth-picture");
    item.createEl("img", { attr: { src: this.app.vault.getResourcePath(file), alt: "", loading: "lazy" } });
    item.createSpan({ text: file.path.slice("pictures/".length) });
  }

  selectSuggestion(file) {
    const { editor, start, end } = this.context;
    const line = editor.getLine(end.line);
    const rest = restOf(line.slice(0, end.ch), line.slice(end.ch));
    const written = pictureLine(file, this.words);
    editor.replaceRange(written, start, { line: end.line, ch: end.ch + rest });
    editor.setCursor({ line: start.line, ch: start.ch + written.length });
    this.close();
    if (!this.words) new Description(this.app, file, editor, start).open();
  }
}

/**
 * Asks what a picture shows, and writes it between the brackets. Obsidian shows
 * the picture in place of its line, so it could not be written there.
 */
class Description extends Modal {
  constructor(app, file, editor, start) {
    super(app);
    Object.assign(this, { file, editor, start });
  }

  onOpen() {
    this.setTitle("What does the picture show?");
    this.contentEl.addClass("blygoth-description");
    this.contentEl.createEl("img", { attr: { src: this.app.vault.getResourcePath(this.file), alt: "" } });
    const field = this.contentEl.createEl("input", { type: "text", attr: { "aria-label": "Description" } });
    this.contentEl.createEl("p", { text: "For people who can't see it. Press Enter when done, or Escape to leave it out." });
    field.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      this.write(field.value.trim());
      this.close();
    });
    field.focus();
  }

  write(words) {
    const { editor, file, start } = this;
    const written = pictureLine(file);
    const end = { line: start.line, ch: start.ch + written.length };
    if (!words || editor.getRange(start, end) !== written) return;
    const line = pictureLine(file, words);
    editor.replaceRange(line, start, end);
    editor.setCursor({ line: start.line, ch: start.ch + line.length });
  }

  onClose() {
    this.contentEl.empty();
    this.editor.focus();
  }
}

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

/** By its place among the gaps, so that the author can change the request while Claude writes. */
const keyOf = (file, index) => `${file.path}\n${index}`;

/** The gap at a place in the text, or the only one. */
function gapAt(text, place) {
  const gaps = gapsIn(text);
  return gaps.find(({ from, to }) => from <= place && place <= to) ?? (gaps.length === 1 ? gaps[0] : null);
}

/** A button after each `[/TK]`. */
function buttonsFor(plugin) {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      this.draw(view);
    }

    update({ view }) {
      this.draw(view);
    }

    draw({ state }) {
      const file = state.field(editorInfoField, false)?.file;
      const gaps = file?.path.startsWith("posts/") ? gapsIn(state.doc.toString()) : [];
      this.decorations = Decoration.set(gaps.map((gap) => Decoration.widget({ widget: new FillButton(plugin, file, gap), side: 1 }).range(gap.to)));
    }
  }, { decorations: (buttons) => buttons.decorations });
}

/** What Claude is doing, and for how long, on the buttons of its gap. */
class Progress {
  constructor() {
    Object.assign(this, { step: "Starting", since: Date.now(), buttons: new Set() });
    this.clock = setInterval(() => this.show(), 1000);
  }

  goTo(step) {
    this.step = step;
    this.show();
  }

  showOn(button) {
    this.buttons.add(button);
    this.show();
  }

  show() {
    const seconds = Math.floor((Date.now() - this.since) / 1000);
    const text = `${this.step}… ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    for (const button of this.buttons) button.setText(text);
  }

  stop() {
    clearInterval(this.clock);
  }
}

class FillButton extends WidgetType {
  constructor(plugin, file, gap) {
    super();
    Object.assign(this, { plugin, file, gap, progress: plugin.busy.get(keyOf(file, gap.index)) });
  }

  eq({ file, gap, progress }) {
    return file === this.file && progress === this.progress && gap.index === this.gap.index && gap.asked === this.gap.asked && gap.written === this.gap.written;
  }

  toDOM() {
    const button = createEl("button", { cls: "blygoth-fill", text: this.gap.written ? "Write again" : "Fill with AI" });
    button.disabled = Boolean(this.progress);
    this.progress?.showOn(button);
    // The cursor stays where it is.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => this.plugin.fill(this.file, this.gap));
    return button;
  }

  ignoreEvent() {
    return true;
  }
}

/** Where the installers of Claude Code put it. Obsidian does not always know the PATH of the terminal. */
function findClaude() {
  const isWindows = process.platform === "win32";
  const { file, looked } = locateClaude({
    env: process.env, home: require("os").homedir(), isWindows, fresh: isWindows ? freshPath() : "", fs: require("fs"), path: require("path"),
  });
  if (!file) throw new Error(`Claude Code was not found on this computer. Looked in: ${looked.join(", ")}`);
  return file;
}

/** The PATH that a new terminal on Windows gets. */
function freshPath() {
  const { execFileSync } = require("child_process");
  return ["HKCU\\Environment", "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"].map((key) => {
    try {
      return pathFromRegistry(execFileSync("reg", ["query", key, "/v", "Path"], { encoding: "utf8", windowsHide: true, timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }), process.env);
    } catch {
      return "";
    }
  }).join(";");
}

/** One question to Claude Code. It can search the web and read pages there, but not read or change anything on the computer. */
function askClaude(request, onStep) {
  const { spawn, execFile } = require("child_process");
  const { tmpdir } = require("os");
  return new Promise((done, fail) => {
    const file = findClaude();
    // Windows runs a .cmd file, which npm and others make, only through its shell. None of these words needs more than quotes there.
    const isScript = /\.cmd$/i.test(file);
    const words = [
      "--print", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--tools", "WebSearch,WebFetch", "--allowedTools", "WebSearch,WebFetch", "--strict-mcp-config", "--setting-sources", "user",
      "--disable-slash-commands", "--no-session-persistence", "--system-prompt", "You write a missing passage of a blog post in the voice of its author. What you write becomes part of the post and is not a reply to anyone.",
    ];
    const claude = spawn(isScript ? `"${file}"` : file, isScript ? words.map((word) => `"${word}"`) : words, {
      cwd: tmpdir(), windowsHide: true, shell: isScript,
    });
    const limit = setTimeout(() => {
      // With a shell in between, ending only the shell would leave Claude at work.
      if (isScript) execFile("taskkill", ["/pid", String(claude.pid), "/t", "/f"], { windowsHide: true }, () => {});
      else claude.kill();
      fail(new Error("Claude took longer than ten minutes"));
    }, 10 * 60 * 1000);
    let output = "";
    let line = "";
    let trouble = "";
    claude.stdout.setEncoding("utf8").on("data", (part) => {
      output += part;
      const lines = (line + part).split("\n");
      line = lines.pop();
      for (const one of lines) {
        const step = stepIn(one);
        if (step) onStep(step);
      }
    });
    claude.stderr.setEncoding("utf8").on("data", (part) => { trouble += part; });
    claude.on("error", (error) => {
      clearTimeout(limit);
      fail(error);
    });
    claude.on("close", (code) => {
      clearTimeout(limit);
      if (output.trim()) done(output);
      else fail(new Error(trouble.trim().slice(0, 300) || `Claude Code ended with the code ${code}`));
    });
    claude.stdin.on("error", () => {}); // The reason is told at the close.
    claude.stdin.end(request);
  });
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
