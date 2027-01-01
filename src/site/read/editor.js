// The editor: the text stays exactly the Markdown that is saved. In the live
// view its signs are hidden, except where the cursor is, as in Obsidian.
import {
  Compartment, Decoration, EditorSelection, EditorState, EditorView, GFM, Language, ViewPlugin, WidgetType, autocompletion,
  completionKeymap, defaultKeymap, defineLanguageFacet, history, historyKeymap, keymap, parser, placeholder, redo, syntaxTree, undo,
} from "./codemirror.js";

const markdown = new Language(defineLanguageFacet(), parser.configure(GFM), [], "markdown");
const WIKI = /(!?)\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]/g;
const PICTURE_NAME = /\.(?:jpe?g|png|gif|webp|svg)$/i;
const STYLED = { StrongEmphasis: "ed-strong", Emphasis: "ed-em", InlineCode: "ed-code", Strikethrough: "ed-gone" };

class Words extends WidgetType {
  constructor(text, className) {
    super();
    Object.assign(this, { text, className });
  }

  eq(other) { return other.text === this.text && other.className === this.className; }

  toDOM() {
    const element = document.createElement("span");
    element.className = this.className;
    element.textContent = this.text;
    return element;
  }

  ignoreEvent() { return false; }
}

class Picture extends WidgetType {
  constructor(name, words, addressOf) {
    super();
    Object.assign(this, { name, words, addressOf });
  }

  eq(other) { return other.name === this.name && other.words === this.words; }

  toDOM(view) {
    const picture = document.createElement("img");
    picture.className = "ed-picture";
    picture.alt = this.words || "A picture without a description";
    picture.addEventListener("load", () => view.requestMeasure());
    Promise.resolve(this.addressOf(this.name)).then((address) => { if (address) picture.src = address; }, () => {});
    return picture;
  }

  ignoreEvent() { return false; }
}

const hidden = Decoration.replace({});

function decorationsFor(view, { titleOf, addressOf }) {
  const { state } = view;
  const marks = [];
  const add = (from, to, decoration) => { if (to > from) marks.push(decoration.range(from, to)); };
  const isNear = (from, to) => view.hasFocus && state.selection.ranges.some((range) => range.from <= to && range.to >= from);
  const isOnLine = (at) => { const line = state.doc.lineAt(at); return isNear(line.from, line.to); };
  const lineClass = (at, name) => marks.push(Decoration.line({ class: name }).range(state.doc.lineAt(at).from));
  const picture = (from, to, name, words) => { if (!isNear(from, to)) add(from, to, Decoration.replace({ widget: new Picture(name, words, addressOf) })); };
  for (const { from, to } of view.visibleRanges) {
    const code = [];
    syntaxTree(state).iterate({ from, to, enter: ({ name, from: start, to: end }) => { if (/Code/.test(name)) code.push([start, end]); } });
    const own = [];
    for (const match of state.doc.sliceString(from, to).matchAll(WIKI)) {
      const [whole, sign, name, label] = match;
      const start = from + match.index;
      const end = start + whole.length;
      if (code.some(([a, b]) => a < end && b > start)) continue;
      own.push([start, end]);
      if (sign && PICTURE_NAME.test(name.trim())) picture(start, end, name.trim().replace(/^(?:\.{0,2}\/)*(?:pictures\/)?/, ""), label ?? "");
      else if (isNear(start, end)) add(start, end, Decoration.mark({ class: "ed-link" }));
      else add(start, end, Decoration.replace({ widget: new Words(label?.trim() || titleOf(name.trim()) || name, sign ? "ed-quoted" : "ed-link") }));
    }
    syntaxTree(state).iterate({ from, to, enter(node) {
      const { name, from: start, to: end } = node;
      if (own.some(([a, b]) => a < end && b > start) && /^(?:Link|Image|LinkMark|URL)$/.test(name)) return false;
      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading) lineClass(start, `ed-h${heading[1]}`);
      else if (name === "HeaderMark" && node.node.parent.name.startsWith("ATX")) {
        if (!isOnLine(start)) add(start, Math.min(end + 1, state.doc.lineAt(end).to), hidden);
      } else if (name === "Blockquote") {
        for (let at = Math.max(start, from); at <= Math.min(end, to);) { lineClass(at, "ed-quote"); at = state.doc.lineAt(at).to + 1; }
      } else if (name === "QuoteMark") {
        if (!isOnLine(start)) add(start, state.doc.sliceString(end, end + 1) === " " ? end + 1 : end, hidden);
      } else if (name === "ListMark" && /[-*+]/.test(state.doc.sliceString(start, end))) {
        if (!isNear(start, end)) add(start, end, Decoration.replace({ widget: new Words("•", "ed-bullet") }));
      } else if (name === "FencedCode" || name === "CodeBlock") {
        for (let at = Math.max(start, from); at <= Math.min(end, to);) { lineClass(at, "ed-block"); at = state.doc.lineAt(at).to + 1; }
        return false;
      } else if (STYLED[name]) {
        add(start, end, Decoration.mark({ class: STYLED[name] }));
        if (!isNear(start, end)) for (const mark of [node.node.firstChild, node.node.lastChild]) if (mark) add(mark.from, mark.to, hidden);
      } else if (name === "Image" || name === "Link") {
        const address = node.node.getChild("URL");
        const [open, close] = node.node.getChildren("LinkMark");
        if (!address || !close) return undefined;
        const words = state.doc.sliceString(open.to, close.from);
        const at = state.doc.sliceString(address.from, address.to).replace(/^<|>$/g, "");
        const place = /^(?:\.{0,2}\/)?pictures\/(.+)$/.exec(at)?.[1];
        if (name === "Image") {
          if (place) picture(start, end, decodeURI(place), words);
          return false;
        }
        add(open.to, close.from, Decoration.mark({ class: "ed-link" }));
        if (!isNear(start, end)) { add(start, open.to, hidden); add(close.from, end, hidden); }
      } else if (name === "URL") add(start, end, Decoration.mark({ class: "ed-link" }));
      return undefined;
    } });
  }
  return Decoration.set(marks, true);
}

const liveView = (options) => ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = decorationsFor(view, options); }

  update(update) {
    // While an input method writes a word, the page must not change under it.
    if (update.view.composing && update.docChanged) this.decorations = this.decorations.map(update.changes);
    else if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged || update.transactions.length) this.decorations = decorationsFor(update.view, options);
  }
}, { decorations: (plugin) => plugin.decorations });

// What the buttons do.

const TYPES = { "**": "StrongEmphasis", "*": "Emphasis", "`": "InlineCode" };
function wrap(view, sign) {
  const { state } = view;
  view.dispatch(state.changeByRange((range) => {
    for (let node = syntaxTree(state).resolveInner(range.from, range.empty ? 0 : 1); node; node = node.parent) {
      if (node.name !== TYPES[sign] || node.to < range.to) continue;
      const [first, last] = [node.firstChild, node.lastChild];
      const size = first.to - first.from;
      // At the end of bold words, the button ends them.
      if (range.empty && range.head === last.from && last.from > first.to) return { range: EditorSelection.cursor(last.to) };
      const moved = (at) => Math.max(node.from, Math.min(at - size, node.to - 2 * size));
      return { changes: [{ from: first.from, to: first.to }, { from: last.from, to: last.to }], range: EditorSelection.range(moved(range.anchor), moved(range.head)) };
    }
    const word = range.empty ? state.wordAt(range.head) : null;
    let { from, to } = word ?? range;
    // A sign beside a space is no sign.
    const text = state.doc.sliceString(from, to);
    from += text.length - text.trimStart().length;
    to = Math.max(from, to - (text.length - text.trimEnd().length));
    const at = sign.length;
    return { changes: [{ from, insert: sign }, { from: to, insert: sign }], range: range.empty ? EditorSelection.cursor(range.head + at) : EditorSelection.range(from + at, to + at) };
  }), { userEvent: "input", scrollIntoView: true });
}

/** Changes the beginning of each chosen line with `change(beginnings)`, which gives the new ones. */
function changeLines(view, pattern, change) {
  const { state } = view;
  const { from, to } = state.selection.main;
  const lines = [];
  for (let at = from; at <= to;) { const line = state.doc.lineAt(at); lines.push(line); at = line.to + 1; }
  const before = lines.map((line) => pattern.exec(line.text)[0]);
  const after = change(before);
  const changes = state.changes(lines.map((line, i) => ({ from: line.from, to: line.from + before[i].length, insert: after[i] })));
  view.dispatch({ changes, selection: state.selection.map(changes, 1), userEvent: "input", scrollIntoView: true });
}

const COMMANDS = {
  bold: (view) => wrap(view, "**"),
  italic: (view) => wrap(view, "*"),
  code: (view) => wrap(view, "`"),
  heading: (view) => changeLines(view, /^(?:#{1,6} +)?/, (signs) => signs.map((sign) => ({ 0: "## ", 2: "### ", 3: "" }[sign.trim().length] ?? "## "))),
  list: (view) => changeLines(view, /^(?:(?:[-*+]|\d+[.)]) +)?/, (signs) => (
    signs.every((sign) => /^[-*+]/.test(sign)) ? signs.map((_, i) => `${i + 1}. `) : signs.every((sign) => /^\d/.test(sign)) ? signs.map(() => "") : signs.map(() => "- "))),
  quote: (view) => changeLines(view, /^(?:> ?)?/, (signs) => signs.map(() => (signs.every(Boolean) ? "" : "> "))),
  undo, redo,
};

/** Goes on with a list or a quote on the next line. An empty one ends it, with the blank line that Markdown needs. */
function nextLine(view) {
  const { state } = view;
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  const [sign, quotes, , number, after] = /^((?:> ?)*)(\s*)(?:(\d+)([.)])|[-*+])? */.exec(line.text) ?? [];
  const isList = /(?:[-*+]|\d[.)]) $/.test(sign);
  if (!main.empty || !(quotes || isList) || main.head < line.from + sign.length) return false;
  if (line.text.length === sign.length) view.dispatch({ changes: { from: line.from, to: line.to, insert: "\n" }, selection: { anchor: line.from + 1 }, userEvent: "input" });
  else {
    const insert = `\n${number ? sign.replace(number + after, Number(number) + 1 + after) : sign}`;
    view.dispatch({ changes: { from: main.head, insert }, selection: { anchor: main.head + insert.length }, userEvent: "input", scrollIntoView: true });
  }
  return true;
}

/**
 * `suggest()` gives the posts as `{ name, caption }`, `titleOf(name)` the words
 * for one, `addressOf(name)` a picture; `onPicture` gets a file that is pasted or dropped.
 */
/** Says where the title of a new thread goes. */
const untitled = EditorView.decorations.compute(["doc"], ({ doc }) => {
  const { text, to } = doc.line(1);
  return /^# ?$/.test(text) ? Decoration.set(Decoration.widget({ widget: new Words("Title", "ed-title"), side: 1 }).range(to)) : Decoration.none;
});

export function createEditor({ parent, nonce, suggest, titleOf, addressOf, onChange, onPicture, onLink, onChoose }) {
  const view = new EditorView({ parent });
  const lock = new Compartment();
  const cutMarks = new Compartment();

  const posts = ({ state, pos }) => {
    const before = /(!?)\[\[([^\]|\n]*)$/.exec(state.doc.lineAt(pos).text.slice(0, pos - state.doc.lineAt(pos).from));
    if (!before) return null;
    return {
      from: pos - before[2].length,
      options: suggest().map(({ name, caption }) => ({
        label: caption ?? name,
        apply(target, _, from, to) {
          const closed = target.state.doc.sliceString(to, to + 2) === "]]";
          const insert = `${name}]]`;
          target.dispatch({ changes: { from, to: closed ? to + 2 : to, insert }, selection: { anchor: from + insert.length }, userEvent: "input.complete" });
        },
      })),
    };
  };

  const filesIn = (transfer) => [...(transfer?.files ?? [])].filter((file) => file.type.startsWith("image/"));
  const events = EditorView.domEventHandlers({
    paste(event) {
      const [file] = filesIn(event.clipboardData);
      const address = event.clipboardData?.getData("text/plain").trim();
      const { main } = view.state.selection;
      if (file && !address) onPicture(file);
      // An address that is pasted over words becomes their link.
      else if (!main.empty && /^https?:\/\/\S+$/.test(address)) link(address);
      else return false;
      event.preventDefault();
      return true;
    },
    drop(event) {
      const [file] = filesIn(event.dataTransfer);
      if (!file) return false;
      event.preventDefault();
      onPicture(file);
      return true;
    },
  });

  function insert(text, { at = view.state.selection.main } = {}) {
    view.dispatch({ changes: { from: at.from, to: at.to, insert: text }, selection: { anchor: at.from + text.length }, userEvent: "input", scrollIntoView: true });
    view.focus();
  }
  function link(address) {
    const { main } = view.state.selection;
    const words = view.state.doc.sliceString(main.from, main.to).replace(/\s+/g, " ").trim();
    insert(words ? `[${words}](${address})` : address);
  }

  return {
    set(text, { isLive, isLocked, words }) {
      view.setState(EditorState.create({ doc: text, extensions: [
        EditorView.cspNonce.of(nonce), history(), markdown, EditorView.lineWrapping, placeholder(words), events, cutMarks.of([]), lock.of(EditorState.readOnly.of(isLocked)),
        EditorView.contentAttributes.of({ "aria-label": "Your text", autocapitalize: "sentences", autocorrect: "on", spellcheck: "true" }),
        untitled, autocompletion({ override: [posts], icons: false }),
        keymap.of([
          { key: "Mod-b", run: (target) => { COMMANDS.bold(target); return true; } }, { key: "Mod-i", run: (target) => { COMMANDS.italic(target); return true; } },
          { key: "Mod-k", run: ({ state }) => { if (!state.readOnly) onLink(); return true; } },
          // On Windows, CodeMirror knows only Ctrl+Y for this.
          { key: "Mod-Shift-z", run: (target) => { redo(target); return true; } },
          // Before the one of CodeMirror, which takes back a selection.
          { key: "Mod-u", run: ({ state }) => { if (!state.readOnly) onChoose(); return true; } },
          ...completionKeymap, { key: "Enter", run: nextLine }, ...defaultKeymap, ...historyKeymap,
        ]),
        ...(isLive ? [liveView({ titleOf, addressOf })] : []),
        EditorView.updateListener.of(({ docChanged, state }) => { if (docChanged) onChange(state.doc.toString()); }),
      ] }));
      parent.classList.toggle("raw", !isLive);
    },
    /** The same text, changed from outside. It can be undone. */
    update(text) {
      const old = view.state.doc.toString();
      if (old === text) return;
      let from = 0;
      while (from < old.length && old[from] === text[from]) from++;
      let same = 0;
      while (same < Math.min(old.length, text.length) - from && old.at(-1 - same) === text.at(-1 - same)) same++;
      view.dispatch({ changes: { from, to: old.length - same, insert: text.slice(from, text.length - same) } });
    },
    lock: (isLocked) => view.dispatch({ effects: lock.reconfigure(EditorState.readOnly.of(isLocked)) }),
    /** Marks where a copy is cut: `places` is a list of `[place, words]`. */
    setCuts(places) {
      const length = view.state.doc.length;
      const marks = places.filter(([at]) => at >= 0 && at <= length).sort(([a], [b]) => a - b)
        .map(([at, words]) => Decoration.widget({ widget: new Words(`✂ ${words}`, "ed-cut"), side: 1 }).range(at));
      view.dispatch({ effects: cutMarks.reconfigure(EditorView.decorations.of(Decoration.set(marks))) });
    },
    run(name) { COMMANDS[name](view); view.focus(); },
    /** On lines of its own. */
    insertBlock(text) {
      // After words that are chosen, not in their place.
      const { to } = view.state.selection.main;
      const before = view.state.doc.sliceString(0, to);
      const gap = !before.trim() || /\n[ \t]*\n$/.test(before) ? "" : before.endsWith("\n") ? "\n" : "\n\n";
      insert(`${gap}${text}\n\n`, { at: { from: to, to } });
    },
    insert, link,
    chosen: () => view.state.doc.sliceString(view.state.selection.main.from, view.state.selection.main.to),
    focus: () => view.focus(),
    /** Draws the live view again, with what is known now. */
    refresh: () => view.dispatch({}),
    /** The cursor at the end of a line, or of the text. */
    toEnd(line) {
      view.dispatch({ selection: { anchor: line ? view.state.doc.line(line).to : view.state.doc.length } });
      view.focus();
    },
  };
}
