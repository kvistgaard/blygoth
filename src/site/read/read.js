// The page on which the owner of the blyg reads what they follow. It has
// nothing to show by itself: the posts are in a private repository on GitHub,
// and the key for it is entered once and stays in this browser.
import { cleaned, link, webAddress } from "./clean.js";
import { icon } from "./icons.js";
import { createWriter } from "./write.js";

const PER_PAGE = 30;
const POLL = 4000;
const TRIES = 5;
/** What the follower stores of a feed's entry; longer ones were cut (src/reader/sync.js). */
const FEED_HTML_LIMIT = 20_000;

const $ = (id) => document.getElementById(id);
const { repository: REPOSITORY, directory: DIRECTORY, version: VERSION } = document.querySelector("main").dataset;
const KEY = `blygoth-key:${REPOSITORY}`;
const JOBS = `blygoth-jobs:${REPOSITORY}`;
const INSTALL = "blygoth-install";
const WISHES = `blygoth-saves:${REPOSITORY}`;
/** The most posts that one run saves; what GitHub takes as input has a limit. */
const SAVED_AT_ONCE = 100;

let timeline = null;
let saved = null;
/** What is on the page: a screen, the site whose posts are shown alone (by the key of its subscription), and an open sheet. */
const HOME = { screen: "posts", only: null, sheet: null };
let at = HOME;
/** Whether the passkey is there, so that a response can be written here. */
let canWrite = false;
/** Sites that one stopped following since the page was opened, to follow them again. */
const stopped = new Map();
/** Whole posts that were opened, by reference. */
const wholes = new Map();
/** The site that was just agreed to, until the reader does something else. */
let arriving = null;
let directory = null;
let byActivity = false;
let count = PER_PAGE;
let asked = null;

const key = () => localStorage.getItem(KEY);
const readJobs = () => JSON.parse(localStorage.getItem(JOBS) ?? "[]");
function saveJobs(jobs) {
  localStorage.setItem(JOBS, JSON.stringify(jobs));
  showJobs();
}
const changeJob = (id, change) => saveJobs(readJobs().map((job) => (job.id === id ? { ...job, ...change } : job)));
const removeJob = (id) => saveJobs(readJobs().filter((job) => job.id !== id));

/** Posts to save (true) or to take off the list (false) that GitHub has not done yet, by `subscription/id`. */
const readWishes = () => JSON.parse(localStorage.getItem(WISHES) ?? "{}");
function saveWishes(wishes) {
  localStorage.setItem(WISHES, JSON.stringify(wishes));
  showSaved();
}

class Refused extends Error {
  constructor(status) {
    super(`GitHub answered ${status}`);
    this.status = status;
  }
}

/** `as` is for the content of a file by its hash, which never changes: the browser may keep it. */
async function github(path, { raw = false, as = null, body, isLong = false } = {}) {
  const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/${path}`, {
    method: body ? "POST" : "GET",
    // A long answer that is still the same does not come twice.
    cache: as && !raw ? "force-cache" : isLong ? "no-cache" : "no-store",
    headers: {
      authorization: `Bearer ${key()}`,
      accept: raw || as ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      ...(body && { "content-type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Refused(response.status);
  return response[as ?? "json"]();
}

/** The texts of many files with one request, as hash → text. Only GitHub's other interface, GraphQL, can do that. */
async function textsTogether(hashes) {
  const [owner, name] = REPOSITORY.split("/");
  const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${
    hashes.map((sha) => `t${sha}: object(oid: "${sha}") { ... on Blob { text isTruncated } }`).join(" ")} } }`;
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST", headers: { authorization: `Bearer ${key()}`, "content-type": "application/json" }, body: JSON.stringify({ query, variables: { owner, name } }),
  });
  if (!response.ok) throw new Refused(response.status);
  const { data } = await response.json();
  if (!data?.repository) throw new Error("GitHub gave no texts");
  return Object.fromEntries(Object.entries(data.repository).filter(([, found]) => typeof found?.text === "string" && !found.isTruncated).map(([at, { text }]) => [at.slice(1), text]));
}

const stored = (name) => github(`contents/data/${name}.json`, { raw: true });

function make(tag, className, ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

function button(words, action) {
  const element = make("button", "action", words);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}

const days = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const day = (iso) => days.format(new Date(iso)).replace("Sept", "Sep");
/** As short as in other apps; the exact time is in its title. */
function ago(iso) {
  const minutes = Math.max(0, (Date.now() - new Date(iso)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${Math.floor(minutes)} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  return minutes < 7 * 24 * 60 ? `${Math.floor(minutes / 60 / 24)} d` : day(iso);
}
const hours = new Intl.DateTimeFormat("en-GB", { timeStyle: "short" });
function time(iso) {
  const at = new Date(iso);
  // Three letters for every month: "Sept" is the only one with four.
  const element = make("time", null, ago(iso));
  element.title = `${day(iso)}, ${hours.format(at)}`;
  element.dateTime = iso;
  return element;
}

// The posts.

function content(entry, whole) {
  const box = make("div", "item-content");
  const isEntry = entry.kind === "entry";
  const html = whole ? whole.content_html : entry.html;
  // A post of a blyg has its title in the text.
  if (entry.title && (isEntry || html === undefined)) box.append(make("h2", null, entry.link ? link(entry.link, entry.title) : entry.title));
  if (html === undefined) box.append(make("p", null, entry.text));
  else box.append(cleaned(html, entry.link));
  if (isEntry && whole?.content_html.length >= FEED_HTML_LIMIT && entry.link) box.append(make("p", null, link(entry.link, "Read the rest on the site")));
  return box;
}

/** GitHub's page for a new file, with a draft that responds to a post. The key of this page cannot write posts. */
function responseTo(post) {
  const isEntry = post.kind === "entry";
  if (isEntry && !post.link) return null;
  const opening = post.title ?? post.text ?? new DOMParser().parseFromString(post.html, "text/html").body.textContent;
  const words = opening.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [post.source];
  const name = words.slice(0, 8).join("-").slice(0, 60);
  // Only a post of a blyg can be quoted by its id; anything else has just an address.
  const draft = ["---", "state: draft", "networks: ", `answers: ${isEntry ? post.link : post.id}`, "---",
    ...(isEntry ? [] : [`![[${post.id}]]`, ""]), "Write here.", ""].join("\n");
  const query = new URLSearchParams({ filename: `response-to-${name}.md`, value: draft });
  return `https://github.com/${REPOSITORY}/new/main/posts?${`${query}`.replaceAll("+", "%20")}`;
}

function iconButton(name, words, action) {
  const element = make("button", "icon", icon(name));
  element.type = "button";
  element.title = words;
  element.setAttribute("aria-label", words);
  element.addEventListener("click", action);
  return element;
}

function iconLink(name, words, address) {
  const element = link(address, icon(name));
  element.className = "icon";
  element.title = words;
  element.setAttribute("aria-label", words);
  return element;
}

// Words that one chose in a post, to respond to them or to quote them alone.

let chosen = null;
/** The choice when the finger went down: the click itself may end it. */
let picked = null;
document.addEventListener("selectionchange", () => {
  const selection = getSelection();
  const range = selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  const around = range && (range.commonAncestorContainer.closest ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement);
  const box = around?.closest("#posts .item-content");
  const lines = box ? `${selection}`.split(/\n+/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean) : [];
  const article = lines.length ? box.closest("article") : null;
  chosen = article && { article, lines };
  for (const other of document.querySelectorAll("article.chosen")) if (other !== article) other.classList.remove("chosen");
  article?.classList.add("chosen");
});
document.addEventListener("pointerdown", () => { picked = chosen; }, { capture: true, passive: true });
const linesIn = (article) => {
  const lines = (picked ?? chosen)?.article === article ? (picked ?? chosen).lines : null;
  getSelection().removeAllRanges();
  return lines;
};

// Saved posts. The Save workflow keeps the list, so the key need not write.

const referenceOf = ({ subscription, id }) => `${subscription}/${id}`;
const isStored = (reference) => saved.some((entry) => referenceOf(entry) === reference);

function saveIcon(reference) {
  const element = iconButton("saved", "Save", () => {
    const wishes = readWishes();
    const wanted = !(wishes[reference] ?? isStored(reference));
    delete wishes[reference]; // the last one saved comes last
    saveWishes({ ...wishes, [reference]: wanted });
    sendWishes();
  });
  element.classList.add("save");
  element.dataset.reference = reference;
  return element;
}

/** Each icon as things stand, with what is still on its way. */
function showSaved() {
  if (!saved) return;
  const wishes = readWishes();
  for (const element of document.querySelectorAll(".save")) {
    const { reference } = element.dataset;
    const isSaved = wishes[reference] ?? isStored(reference);
    element.setAttribute("aria-pressed", isSaved);
    element.title = isSaved ? "Saved. Click to remove" : "Save";
  }
}

/** What the page lists now; a post that was just saved is there at once. */
function listed() {
  if (at.only) return timeline.entries.filter(({ subscription }) => subscription === at.only);
  if (at.screen !== "saved") return timeline.entries;
  const wishes = readWishes();
  const coming = timeline.entries.filter((entry) => wishes[referenceOf(entry)] && !isStored(referenceOf(entry)));
  return [...coming, ...saved.filter((entry) => wishes[referenceOf(entry)] !== false)];
}

const loadSaved = async () => {
  try {
    saved = (await stored("saved")).entries;
  } catch (error) {
    if (error.status !== 404) throw error;
    saved = []; // nothing was ever saved
  }
};

const sendWishes = () => navigator.locks.request(`${WISHES}:work`, async () => {
  let tries = 0;
  for (let sent; key() && (sent = Object.entries(readWishes()).slice(0, SAVED_AT_ONCE)).length;) {
    const named = (wanted) => sent.filter(([, wish]) => wish === wanted).map(([reference]) => reference).join(" ");
    let problem = "";
    try {
      const conclusion = await outcomeOf(await startWorkflow("save", { save: named(true), remove: named(false) }));
      if (conclusion === "cancelled" && ++tries < TRIES) continue;
      if (conclusion !== "success") problem = "The change to your saved posts did not work. Please try again later.";
      await loadSaved();
      if (!problem && sent.some(([reference, wish]) => wish && !isStored(reference))) problem = "A post could not be saved, because it is no longer in your reader.";
    } catch (error) {
      // Without a connection or a key, the wishes wait until the page is opened again.
      if (error.status === 401 || !error.status) return fail(error);
      problem = {
        403: "The key may not start workflows, so nothing was saved. On GitHub, set its permission Actions to “Read and write”.",
        404: `${REPOSITORY} has no workflow “save.yml” yet, so nothing was saved.`,
      }[error.status] ?? `Nothing was saved: ${error.message}.`;
    }
    tries = 0;
    // A click during the run counts as a new wish.
    const done = new Map(sent);
    saveWishes(Object.fromEntries(Object.entries(readWishes()).filter(([reference, wish]) => done.get(reference) !== wish)));
    if (problem) tell(problem);
  }
});

function article(entry) {
  // An address from a feed can be anything.
  const post = { ...entry, link: webAddress(entry.link) };
  const reference = referenceOf(post);
  const element = make("article", "post");
  const source = make("p", "source");
  if (isFollowed(post.subscription) && post.subscription !== at.only) {
    const name = make("button", "name", post.source);
    name.type = "button";
    name.title = `Only the posts of ${post.source}`;
    name.addEventListener("click", () => showOnly(post.subscription));
    source.append(name);
  } else source.append(make("span", "name", post.source));
  // A blyg has one author.
  if (post.kind === "entry" && post.author && post.author !== post.source) source.append(" · ", post.author);
  source.append(" · ", time(post.at));
  const short = content(post);
  element.append(source, short);
  if (post.html === undefined) {
    let whole = null;
    const toggle = button("Read on", async () => {
      if (whole?.isConnected) {
        whole.replaceWith(short);
        toggle.textContent = "Read on";
        element.scrollIntoView();
      } else {
        toggle.disabled = true;
        try {
          if (!whole) {
            const item = await stored(`${at.screen === "saved" && isStored(reference) ? "saved" : "items"}/${reference}`);
            wholes.set(post.id, item.content_html);
            whole = content(post, item);
          }
          short.replaceWith(whole);
          toggle.textContent = "Show less";
        } catch (error) {
          fail(error);
        }
        toggle.disabled = false;
      }
      (whole?.isConnected ? whole : short).append(line);
    });
    toggle.className = "more";
    const line = make("p", null, toggle);
    short.append(line);
  }
  const isEntry = post.kind === "entry";
  const response = responseTo(post);
  const icons = make("p", "icons");
  if (response) {
    const respond = iconLink("respond", "Respond", response);
    respond.addEventListener("click", (event) => {
      // On GitHub only until writing here is prepared.
      if (!canWrite) return;
      event.preventDefault();
      const lines = linesIn(element);
      goWriting();
      writer.respond({ id: isEntry ? null : post.id, address: post.link, lines }).catch(fail);
    });
    icons.append(respond);
  }
  // Only a post of a blyg can be quoted.
  if (!isEntry) {
    const quote = iconButton("cite", "Quote", () => askThread({ id: post.id, lines: linesIn(element) }));
    quote.classList.add("quote");
    icons.append(quote);
  }
  icons.append(saveIcon(reference), ...(post.link ? [iconLink("open", "Open the original", post.link)] : []), make("span", "hint", "only these words"));
  element.append(icons);
  return element;
}

// The screens. Each is a step in the history of the browser, so the phone's
// own way back works as in any app.

const nameOf = ({ screen, only }) => `${screen}/${only ?? ""}`;
const places = new Map();
/** What #posts shows, so that it stays as it was when one comes back to it. */
let drawn = null;

function showPosts() {
  if (!timeline) return;
  const entries = listed();
  drawn = nameOf(at);
  $("posts").replaceChildren(...entries.slice(0, count).map(article));
  if (!entries.length) $("posts").append(make("p", "small", at.screen === "saved" ? "You have not saved any posts yet." : "There are no posts yet."));
  $("older").hidden = entries.length <= count;
  const site = at.only && siteOf(at.only);
  $("only").replaceChildren(...(site ? aboutSite(site) : []));
  showSaved();
}

function draw() {
  const { screen, only, sheet } = at;
  const isList = screen === "posts" || screen === "saved";
  document.body.dataset.screen = screen;
  document.body.toggleAttribute("data-only", Boolean(only));
  if (isList && drawn !== nameOf(at)) {
    count = PER_PAGE;
    showPosts();
  }
  $("posts").hidden = $("older").parentElement.hidden = !isList;
  $("only").hidden = !isList || !only;
  $("following").hidden = screen !== "follow";
  $("own").hidden = screen !== "mine";
  $("writing").hidden = screen !== "write";
  for (const [id, name] of Object.entries({ all: "posts", saved: "saved", find: "follow", mine: "mine", write: "write" })) $(id).setAttribute("aria-pressed", screen === name && !only);
  for (const element of document.querySelectorAll(".sheet")) element.classList.toggle("open", element.id === sheet);
}

function show(next) {
  places.set(nameOf(at), scrollY);
  const isSame = nameOf(next) === nameOf(at);
  at = next;
  draw();
  return isSame;
}

function go(screen, only = null) {
  const next = { screen, only, sheet: null };
  if (nameOf(next) !== nameOf(at)) history.pushState(next, "");
  show(next);
  scrollTo(0, 0);
}

/** Back to where one was before the present screen. */
const leave = () => history.go(at.sheet ? -2 : -1);
function openSheet(id) {
  history.pushState({ ...at, sheet: id }, "");
  show({ ...at, sheet: id });
  $(id).focus({ preventScroll: true });
}
const closeSheet = () => { if (at.sheet) history.back(); };
history.scrollRestoration = "manual";
addEventListener("popstate", ({ state }) => {
  if (!show(state?.screen ? state : HOME)) scrollTo(0, places.get(nameOf(at)) ?? 0);
  if (at.screen === "follow") find();
});

const isFollowed = (subscription) => Boolean(timeline.following?.some(({ key: followed }) => followed === subscription));
const siteOf = (subscription) => timeline.following?.find((followed) => followed.key === subscription) ?? stopped.get(subscription);

/** Shows a site's posts alone, also when its first ones have just come. */
function showOnly(subscription) {
  drawn = null;
  go("posts", subscription);
}

/** One of the author's threads for a quote, or a new one. */
async function askThread(quote) {
  const list = $("quoting").querySelector("ul");
  list.replaceChildren(make("li", "small", "Opening…"));
  openSheet("quoting");
  if (!await writer.prepare()) return closeSheet();
  const choice = (words, thread, ...sign) => {
    const one = button("", () => {
      // The screen for writing takes the place of the sheet.
      history.replaceState({ screen: "write", only: null, sheet: null }, "");
      show(history.state);
      scrollTo(0, 0);
      writer.quote({ ...quote, thread }).catch(fail);
    });
    one.className = "row";
    one.append(...sign, words);
    return make("li", null, one);
  };
  list.replaceChildren(choice("A new thread", null, icon("write")), ...writer.threads().map((thread) => choice(thread.title, thread)));
}

// Blygs to follow, from the directory of Blygger. The idea is Discover in
// Blygger Studio (https://github.com/blygger/blygger-studio).

/** One spelling for an address, to see whether two are the same. */
const spelled = (address) => webAddress(address)?.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();

async function find() {
  if (directory) return;
  $("blygs").replaceChildren(make("li", null, "Opening the list…"));
  try {
    const response = await fetch(DIRECTORY, { credentials: "omit" });
    if (!response.ok) throw new Error(`blygger.com answered ${response.status}`);
    const own = spelled(new URL("../", location.href).href);
    directory = (await response.json()).blygs.filter(({ origin }) => webAddress(origin) && spelled(origin) !== own);
    showDirectory();
  } catch {
    directory = null;
    $("blygs").replaceChildren(make("li", null, "The list on blygger.com could not be opened. Please try again later."));
  }
}

function showDirectory() {
  if (!directory || !timeline) return;
  const jobs = new Map(readJobs().map((job) => [job.address, job]));
  // The list itself has the most active first.
  const added = ({ listedAt }) => Date.parse(listedAt) || 0;
  const ordered = byActivity ? directory : directory.toSorted((a, b) => added(b) - added(a));
  $("order").textContent = byActivity ? "the most active first" : "those added last first";
  $("reorder").textContent = byActivity ? "Those added last first" : "Most active first";
  $("blygs").replaceChildren(...ordered.map(({ origin, title, feed, author, activity }) => {
    const name = String(title || new URL(origin).host);
    const about = make("span", "small");
    if (author?.name && !name.includes(author.name)) about.append(`${author.name}. `);
    if (Date.parse(activity?.lastPost)) about.append("Last post: ", day(activity.lastPost));
    const words = make("div", null, link(origin, name), about);
    const job = jobs.get(origin);
    const known = (timeline.following ?? []).find(({ address }) => [spelled(origin), spelled(feed)].includes(spelled(address)));
    if (job?.state && job.state !== "done") about.append(make("span", "problem", "It could not be added. The reason is at the top of the page."));
    const follow = followButton({ key: known?.key, address: known?.address ?? origin, title: name });
    return make("li", null, words, follow);
  }));
}

/** One tap follows a site, or stops that. It says at once how things will be, as GitHub needs half a minute. */
function followButton({ key: subscription, address, title }) {
  const isIts = (job) => (job.unfollow ? job.unfollow === subscription : spelled(job.address) === spelled(address));
  const last = readJobs().findLast((job) => !job.state && isIts(job));
  const isOn = last ? !last.unfollow : Boolean(subscription && isFollowed(subscription));
  const element = button(isOn ? "Following" : "Follow", () => {
    saveJobs(readJobs().filter((job) => !job.state || !isIts(job)));
    if (isOn) {
      stopped.set(subscription, siteOf(subscription));
      addJob({ unfollow: subscription, name: title });
    } else addJob({ address, name: title });
  });
  element.className = isOn ? "pill" : "pill main";
  if (isOn) element.prepend(icon("tick"));
  element.setAttribute("aria-label", `${isOn ? "Following" : "Follow"} ${title}`);
  element.title = isOn ? "Click to stop following. Its posts leave this page, except those that you saved." : "";
  element.disabled = Boolean(last && isOn);
  return element;
}

/** What stands above the posts of one site. */
function aboutSite(followed) {
  const address = webAddress(followed.address);
  const back = iconButton("back", "Back", () => history.back());
  back.classList.add("back");
  return [back, make("h2", "title", followed.title),
    ...(address ? [make("p", "small", link(address, address.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")))] : []), followButton(followed),
    ...(followed.problem ? [make("p", "problem", `The last check failed: ${followed.problem}`)] : [])];
}

const byTitle = (a, b) => a.title.localeCompare(b.title);
function showFollowed() {
  if (!timeline) return;
  const following = [...timeline.following ?? []].sort(byTitle);
  const nameButton = (followed) => {
    const name = make("button", "name", followed.title);
    name.type = "button";
    name.addEventListener("click", () => showOnly(followed.key));
    return name;
  };
  const rows = [...following, ...[...stopped.values()].filter((site) => !isFollowed(site.key))].sort(byTitle);
  $("followed").replaceChildren(...rows.map((followed) => {
    // The newest come first.
    const last = timeline.entries.find(({ subscription }) => subscription === followed.key);
    const words = make("div", null, nameButton(followed), ...(last ? [make("span", "small", `Last post: ${day(last.at)}`)] : []));
    if (followed.problem) words.append(make("span", "problem", "The last check failed."));
    return make("li", null, words, followButton(followed));
  }));
  if (!rows.length) $("followed").append(make("li", null, "Nothing yet."));
  $("followed-names").replaceChildren(...following.map((followed) => make("li", null, nameButton(followed))));
}

function showUnfinished() {
  const texts = writer.unfinished();
  $("unfinished").hidden = !texts.length;
  $("unfinished").querySelector("ul").replaceChildren(...texts.map(({ words, open }) => {
    const name = make("button", "name", words);
    name.type = "button";
    name.addEventListener("click", () => open().catch(fail));
    return make("li", null, name);
  }));
}

async function load() {
  const [newest] = await Promise.all([stored("timeline"), loadSaved()]);
  const isSame = JSON.stringify(newest) === JSON.stringify(timeline);
  const isFirst = !timeline;
  timeline = newest;
  if (at.only && !siteOf(at.only)) go("posts");
  if (isFirst) writer.warm();
  if (isFirst) github("contents/settings.json", { raw: true }).then(({ writing_key: line }) => { canWrite = Boolean(line); document.body.classList.toggle("can-write", canWrite); if (canWrite) writer.prepare(); }, () => {});
  tell("");
  $("key").hidden = true;
  $("reading").hidden = $("bar").hidden = $("margin").hidden = false;
  // Drawing the page again would close the post that is being read.
  $("waiting").hidden = true;
  if (isSame) return showSaved();
  showPosts();
  draw();
  showFollowed();
  showDirectory();
  showUnfinished();
  if (isFirst && !timeline.following?.length) goFollowing();
}

// Messages and mistakes.

const tell = (words) => { $("message").textContent = words; };

function askForKey(words) {
  tell(words);
  $("reading").hidden = $("bar").hidden = $("margin").hidden = true;
  $("ask").hidden = true;
  at = HOME;
  drawn = null;
  stopped.clear();
  wholes.clear();
  draw();
  $("posts").replaceChildren();
  $("followed").replaceChildren();
  timeline = null;
  saved = null;
  $("key").hidden = false;
}

function fail(error) {
  if (error.status === 401) askForKey("GitHub does not accept the key. It may have expired or been deleted, so please make a new one.");
  else if (!timeline && (error.status === 403 || error.status === 404)) {
    askForKey(`The key does not open ${REPOSITORY}. It needs that repository, with permission to read Contents.`);
  } else if (error.status) tell(`${error.message}. Please try again later.`);
  else tell("GitHub could not be reached. Are you online?");
}

// Following. The work is done by the Follow workflow in the repository, and
// this page starts it. Jobs are kept in the browser, so that a closed page
// finds out later how they ended.

function addJob(job) {
  const id = crypto.randomUUID();
  saveJobs([...readJobs(), { id, tries: 0, ...job }]);
  work();
  return id;
}

function showJobs() {
  // What one stopped following says so itself, unless it did not work.
  $("jobs").replaceChildren(...readJobs().filter((job) => !job.unfollow || job.state === "failed" || job.state === "nothing").map((job) => {
    const words = {
      done: `You follow ${job.name}.`,
      nothing: job.unfollow ? `${job.name} could not be removed. ` : `No blyg or feed could be added from ${job.name}. `,
      failed: `That did not work for ${job.name}: ${job.problem} `,
    }[job.state] ?? `Adding ${job.name}. This takes about half a minute.`;
    const item = make("li", null, words);
    if (job.state === "nothing") item.append(link(`https://github.com/${REPOSITORY}/actions/runs/${job.run}`, "See why"), " ");
    if (job.site && timeline && isFollowed(job.site) && job.site !== at.only) item.append(" ", button("See its posts", () => { removeJob(job.id); showOnly(job.site); }));
    if (job.state) item.append(" ", button("OK", () => removeJob(job.id)));
    return item;
  }));
  showDirectory();
  showFollowed();
  const site = timeline && at.only && siteOf(at.only);
  if (site) $("only").replaceChildren(...aboutSite(site));
}

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

async function startWorkflow(name, inputs) {
  const { workflow_run_id: run } = await github(`actions/workflows/${name}.yml/dispatches`, { body: { ref: "main", inputs, return_run_details: true } });
  return run;
}

/** Waits for the end of a run. */
async function outcomeOf(run) {
  for (;;) {
    const { status, conclusion } = await github(`actions/runs/${run}`);
    if (status === "completed") return conclusion;
    await pause(POLL);
  }
}

async function carryOut(job) {
  let { run, tries } = job;
  const before = new Set(timeline?.following?.map((followed) => followed.key));
  for (;;) {
    if (!run) {
      run = await startWorkflow("follow", job.unfollow ? { unfollow: job.unfollow } : { address: job.address });
      changeJob(job.id, { run });
    }
    const conclusion = await outcomeOf(run);
    if (conclusion === "success") {
      await load();
      const added = timeline.following?.find((followed) => !before.has(followed.key));
      if (job.unfollow) return { state: "done" };
      // It may have been followed already.
      const site = added ?? timeline.following?.find((followed) => spelled(followed.address) === spelled(job.address));
      if (site && arriving === job.id) showOnly(site.key);
      arriving = null;
      return { state: "done", ...(site && { name: site.title, site: site.key }) };
    } else if (conclusion === "cancelled" && ++tries < TRIES) {
      // Only one run can wait on GitHub: a newer one, such as the regular check, takes its place.
      run = null;
      changeJob(job.id, { run, tries });
    } else return { state: "nothing" };
  }
}

/** One job after another, in one tab only. */
const work = () => navigator.locks.request(`${JOBS}:work`, async () => {
  for (let job; key() && (job = readJobs().find(({ state }) => !state));) {
    try {
      changeJob(job.id, await carryOut(job));
    } catch (error) {
      if (error.status === 401) return fail(error);
      // Without a connection, the job waits until the page is opened again.
      if (!error.status) return fail(error);
      changeJob(job.id, {
        state: "failed",
        problem: error.status === 403 ? "the key may not start workflows. On GitHub, set its permission Actions to “Read and write”." : `${error.message}.`,
      });
    }
  }
});

// Writing.

/** A post of somebody else that is in the reader, by its id. */
function found(id) {
  const entry = [...timeline?.entries ?? [], ...saved ?? []].find((one) => one.id === id && one.kind !== "entry");
  return entry && { source: entry.source, link: webAddress(entry.link), html: wholes.get(id) ?? entry.html, text: entry.text };
}

const goWriting = () => go("write");
const writer = createWriter({
  repository: REPOSITORY, github, textsTogether, startWorkflow, outcomeOf, make, button, link, fail, hasKey: () => Boolean(key()), tries: TRIES, found,
  goWriting, leave, openSheet, closeSheet, onChange: showUnfinished,
});

function goFollowing() {
  go("follow");
  find();
}

/** An address in what was typed or shared; Android puts it in the text. */
function addressIn(...texts) {
  for (const text of texts) {
    const typed = text?.trim() ?? "";
    const found = /https?:\/\/[^\s<>"]+/i.exec(typed)?.[0] ?? (/^[^\s/:@]+\.[^\s/:@]+(?:\/\S*)?$/.test(typed) ? `https://${typed}` : null);
    if (!found || !webAddress(found)) continue;
    const url = new URL(found);
    Object.assign(url, { hash: "", username: "", password: "" });
    return url.href;
  }
  return null;
}

/** Any site can open this page with an address, so nothing is followed before a click. */
function ask() {
  if (!asked) return;
  if (!key()) {
    $("waiting").textContent = `To follow ${new URL(asked).host}, first make the key.`;
    $("waiting").hidden = false;
    return;
  }
  go("posts");
  $("asked-host").textContent = new URL(asked).host;
  $("asked-address").textContent = asked;
  $("ask").hidden = false;
  // The second half of a double click elsewhere is not an answer.
  $("yes").disabled = true;
  setTimeout(() => { $("yes").disabled = false; $("yes").focus(); }, 600);
}

function takeAddress() {
  const query = new URLSearchParams(location.search);
  const bookmark = new URLSearchParams(location.hash.slice(1));
  if (!bookmark.has("follow") && !["url", "text", "title"].some((name) => query.has(name))) return;
  asked = addressIn(bookmark.get("follow"), query.get("url"), query.get("text"), query.get("title"));
  // Loading the page again should not ask again.
  history.replaceState(at, "", location.pathname);
  if (asked) ask();
  else tell("There was no web address in what you shared.");
}

function answered(follow) {
  $("ask").hidden = true;
  if (follow) arriving = addJob({ address: asked, name: new URL(asked).host });
  asked = null;
}

async function start() {
  history.replaceState(at, "");
  // Results that were seen before.
  saveJobs(readJobs().filter(({ state }) => state !== "done"));
  $("ready").hidden = false;
  if (!key()) $("key").hidden = false;
  takeAddress();
  if (!key()) return;
  try {
    await load();
    await Promise.all([work(), sendWishes(), writer.send()]);
  } catch (error) {
    fail(error);
  }
}

$("key-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const value = $("key-value").value.trim();
  if (!value.startsWith("github_pat_")) {
    // An older kind of key opens every repository of its owner.
    tell("That is not a key of the right kind. It starts with “github_pat_”.");
    return;
  }
  localStorage.setItem(KEY, value);
  $("key-value").value = "";
  tell("Opening…");
  try {
    await load();
    ask();
    await Promise.all([work(), sendWishes(), writer.send()]);
  } catch (error) {
    if (!timeline) localStorage.removeItem(KEY);
    fail(error);
  }
});
$("follow-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const address = addressIn($("address").value);
  if (!address) return tell("That is not a web address.");
  tell("");
  $("address").value = "";
  addJob({ address, name: new URL(address).host });
});
$("yes").addEventListener("click", () => answered(true));
$("no").addEventListener("click", () => answered(false));
$("all").addEventListener("click", () => go("posts"));
$("saved").addEventListener("click", () => {
  drawn = null;
  go("saved");
});
$("find").addEventListener("click", goFollowing);
$("mine").addEventListener("click", () => {
  go("mine");
  writer.prepare();
});
$("write").addEventListener("click", () => {
  goWriting();
  writer.open().catch(fail);
});
for (const element of document.querySelectorAll("main .back")) element.addEventListener("click", () => history.back());
for (const element of document.querySelectorAll(".shade")) element.addEventListener("click", closeSheet);
addEventListener("keydown", (event) => { if (event.key === "Escape") closeSheet(); });
for (const element of document.querySelectorAll("[data-icon]")) element.prepend(icon(element.dataset.icon));
{
  // The blyg has its own sign, where the owner gave it one.
  const { favicon } = $("mine").dataset;
  if (favicon?.endsWith(".svg")) {
    const sign = make("span", "sign");
    sign.style.maskImage = `url("${new URL(favicon, location.href).href}")`;
    $("mine").firstElementChild.replaceWith(sign);
  }
}
// Offered once. In the installed app, and where it can't be installed, the browser doesn't ask.
addEventListener("beforeinstallprompt", (event) => {
  if (localStorage.getItem(INSTALL) || !matchMedia("(pointer: coarse)").matches) return;
  event.preventDefault();
  $("install").hidden = false;
  const done = () => { $("install").hidden = true; localStorage.setItem(INSTALL, "asked"); };
  $("install-yes").onclick = () => { done(); event.prompt(); };
  $("install-no").onclick = done;
});
$("reorder").addEventListener("click", () => {
  byActivity = !byActivity;
  showDirectory();
});
$("older").addEventListener("click", () => {
  const entries = listed();
  $("posts").append(...entries.slice(count, count + PER_PAGE).map(article));
  count += PER_PAGE;
  $("older").hidden = entries.length <= count;
  showSaved();
});
$("forget").addEventListener("click", () => {
  localStorage.removeItem(KEY);
  localStorage.removeItem(JOBS);
  localStorage.removeItem(WISHES);
  localStorage.removeItem(INSTALL);
  writer.forget();
  showJobs();
  askForKey("The key is gone from this browser. To make it useless everywhere, delete it on GitHub too.");
});
// It works from the bookmarks bar, not on this page.
$("bookmark").addEventListener("click", (event) => {
  event.preventDefault();
  tell("Drag this to your bookmarks bar, then click it there when you are on a site you want to follow.");
});
addEventListener("hashchange", takeAddress);
// Whoever reads on should not be taken elsewhere when a site has been added.
for (const event of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(event, () => { arriving = null; }, { capture: true, passive: true });
// Another tab did something, or removed the key.
addEventListener("storage", (event) => {
  if (event.key === JOBS) {
    showJobs();
    if (timeline) load().catch(fail);
  }
  if (event.key === WISHES && timeline) loadSaved().then(showSaved).catch(fail);
  if (event.key === KEY && !event.newValue) askForKey("");
});
/** Opens the page again if there is a newer one, but not under the hands of whoever writes. */
async function renew() {
  if (at.screen === "write") return;
  const text = await fetch(location.pathname, { cache: "no-cache" }).then((response) => response.text(), () => "");
  const [, version] = /data-version="(\w+)"/.exec(text) ?? [];
  if (version && version !== VERSION) location.reload();
}
// An app on a phone stays open for days.
let left = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") left = Date.now();
  else if (timeline && Date.now() - left > 10 * 60 * 1000) renew().then(load).then(() => Promise.all([work(), sendWishes(), writer.send()])).catch(fail);
});

// A browser that lays its keyboard over the page says how much it covers.
visualViewport?.addEventListener("resize", () => {
  document.documentElement.style.setProperty("--keyboard", `${visualViewport.scale > 1 ? 0 : Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop))}px`);
});

// Inside another page, a click could be meant for something else.
if (window.top === window.self) start();
