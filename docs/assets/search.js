// The search of the guide. It needs no index: when a reader opens the search,
// it reads the pages that are in the menu. A result is a part of a page, from
// one heading to the next. Without scripts there is no search field.
// What a reader types never leaves the browser, and it is only ever shown as
// text, never as HTML.

const SMALL = new Set("a an and are at can do does for how i in is it my of on or the to what when where which why with you your".split(" "));
/** What readers may call something that the guide calls by another name. */
const ALSO = {
  delete: ["deleting", "withdraw"], remove: ["withdraw"], image: ["picture"], photo: ["picture"], screenshot: ["picture"], drop: ["drag"], dragging: ["drag"], twitter: ["x"],
  edit: ["change"], token: ["key"], password: ["key"], tag: ["hopper"], category: ["hopper"], install: ["set up"], error: ["wrong"],
};
const MOST = 8;

const escaped = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Finds a word where another begins with it. "hoppers" finds "hopper" too, and "crosspost" finds "cross-post". */
function patternOf(word) {
  const single = word.length > 3 ? word.replace(/s$/, "") : word;
  const forms = [single, ...(ALSO[single] ?? [])].map((form) => (
    form.length < 3 ? `${escaped(form)}(?![\\p{L}\\p{N}])` : [...form].map(escaped).join("-?")));
  return `(?<![\\p{L}\\p{N}])(?:${forms.join("|")})`;
}

/** The parts that fit best. A part is { page, title, text, url }. */
export function find(parts, query) {
  const all = query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  const telling = all.filter((word) => !SMALL.has(word));
  const patterns = [...new Set(telling.length ? telling : all)].map(patternOf);
  if (!patterns.length) return { found: [], marks: null };
  const count = (pattern, text) => (text.match(new RegExp(pattern, "giu")) ?? []).length;
  const rated = parts.map((part) => {
    const points = patterns.map((pattern) => count(pattern, part.title) * 10 + count(pattern, part.page) * 2 + Math.min(count(pattern, part.text), 4));
    return { part, words: points.filter(Boolean).length, points: points.reduce((sum, each) => sum + each, 0) };
  });
  const words = Math.max(0, ...rated.map((each) => each.words));
  return {
    found: rated.filter((each) => words && each.words === words).sort((a, b) => b.points - a.points).slice(0, MOST).map((each) => each.part),
    marks: new RegExp(patterns.join("|"), "giu"),
  };
}

/** The words around the first match. */
export function around(text, marks) {
  const at = Math.max(0, text.search(marks));
  const from = at < 60 ? 0 : text.indexOf(" ", at - 50) + 1;
  const to = text.length - from < 170 ? text.length : text.lastIndexOf(" ", from + 160);
  return `${from ? "… " : ""}${text.slice(from, to)}${to < text.length ? " …" : ""}`;
}

function partsOf(html, url) {
  const content = new DOMParser().parseFromString(html, "text/html").querySelector(".item-content");
  const list = content.querySelector("#markdown-toc");
  list?.previousElementSibling.remove();
  list?.remove();
  for (const block of content.querySelectorAll("p, li, td, th, pre, figcaption")) block.append(" ");
  const parts = [];
  for (const element of content.children) {
    if (/^H[1-4]$/.test(element.tagName)) {
      parts.push({ page: parts[0]?.title ?? "", title: element.textContent, text: "", url: parts.length ? `${url}#${element.id}` : url });
    } else if (parts.length) parts.at(-1).text += ` ${element.textContent}`;
  }
  for (const part of parts) part.text = part.text.replace(/\s+/g, " ").trim();
  return parts;
}

function start() {
  const make = (tag, more) => Object.assign(document.createElement(tag), more);
  const form = make("form", { className: "search" });
  form.setAttribute("role", "search");
  const field = make("input", { type: "search", placeholder: "Search the guide", autocomplete: "off", spellcheck: false, enterKeyHint: "search", title: "Search the guide. Press / to come here." });
  field.setAttribute("aria-label", "Search the guide");
  const said = make("p", { className: "search-said" });
  said.setAttribute("role", "status");
  const results = make("ul");
  const box = make("div", { className: "search-results", hidden: true });
  box.append(said, results);
  form.append(field, box);
  document.querySelector(".github").after(form);

  let reading, left = false;
  const read = () => reading ??= Promise.all([...document.querySelectorAll(".menu a")].map(async ({ href }) => {
    const answer = await fetch(href);
    if (!answer.ok) throw new Error(`${href}: ${answer.status}`);
    return partsOf(await answer.text(), href);
  })).then((pages) => pages.flat()).catch((error) => { reading = null; throw error; });

  const marked = (tag, className, text, marks) => {
    const element = make(tag, { className });
    let done = 0;
    for (const match of marks ? text.matchAll(marks) : []) {
      element.append(text.slice(done, match.index), make("mark", { textContent: match[0] }));
      done = match.index + match[0].length;
    }
    element.append(text.slice(done));
    return element;
  };

  const close = () => { box.hidden = true; };
  const show = async () => {
    const query = field.value.trim();
    if (!query) return close();
    let parts;
    try {
      parts = await read();
    } catch {
      results.replaceChildren();
      said.textContent = "The guide could not be searched. Check your connection and try again.";
      box.hidden = false;
      return;
    }
    // The reader has typed on in the meantime.
    if (query !== field.value.trim()) return;
    const { found, marks } = find(parts, query);
    said.textContent = found.length ? "" : `Nothing found for “${query}”.`;
    results.replaceChildren(...found.map((part) => {
      const link = make("a", { href: part.url });
      link.append(marked("span", "search-title", part.title, marks));
      if (part.page) link.append(make("span", { className: "search-page", textContent: part.page }));
      link.append(marked("span", "search-text", around(part.text, marks), marks));
      const item = make("li");
      item.append(link);
      return item;
    }));
    box.hidden = false;
  };

  field.addEventListener("focus", () => { read().catch(() => {}); if (field.value && !left) show(); });
  field.addEventListener("input", show);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    await show();
    results.querySelector("a")?.click();
  });
  results.addEventListener("click", (event) => { if (event.target.closest("a")) close(); });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { left = true; field.focus(); left = false; close(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || box.hidden) return;
    event.preventDefault();
    const stops = [field, ...results.querySelectorAll("a")];
    stops[Math.min(Math.max(stops.indexOf(document.activeElement) + step, 0), stops.length - 1)].focus();
  });
  document.addEventListener("pointerdown", (event) => { if (!form.contains(event.target)) close(); });
  form.addEventListener("focusout", (event) => { if (event.relatedTarget && !form.contains(event.relatedTarget)) close(); });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.target.closest("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    field.focus();
  });
}

if (globalThis.document) start();
