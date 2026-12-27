// The page on which the owner of the blyg reads what they follow. It has
// nothing to show by itself: the posts are in a private repository on GitHub,
// and the key for it is entered once and stays in this browser.
import { cleaned, link, webAddress } from "./clean.js";

const PER_PAGE = 30;
const POLL = 4000;
const TRIES = 5;
/** What the follower stores of a feed's entry; longer ones were cut (src/reader/sync.js). */
const FEED_HTML_LIMIT = 20_000;

const $ = (id) => document.getElementById(id);
const { repository: REPOSITORY } = document.querySelector("main").dataset;
const KEY = `blygoth-key:${REPOSITORY}`;
const JOBS = `blygoth-jobs:${REPOSITORY}`;

let timeline = null;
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

class Refused extends Error {
  constructor(status) {
    super(`GitHub answered ${status}`);
    this.status = status;
  }
}

async function github(path, { raw = false, body } = {}) {
  const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/${path}`, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: {
      authorization: `Bearer ${key()}`,
      accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      ...(body && { "content-type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Refused(response.status);
  return response.json();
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
const hours = new Intl.DateTimeFormat("en-GB", { timeStyle: "short" });
function time(iso) {
  const at = new Date(iso);
  // Three letters for every month: "Sept" is the only one with four.
  const element = make("time", null, `${days.format(at).replace("Sept", "Sep")}, ${hours.format(at)}`);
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

const SVG = "http://www.w3.org/2000/svg";
function respondIcon(address) {
  const icon = document.createElementNS(SVG, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const arrow = document.createElementNS(SVG, "path");
  arrow.setAttribute("d", "M9 6 4 11l5 5M4 11h10a6 6 0 0 1 6 6v2");
  icon.append(arrow);
  const element = link(address, icon);
  element.className = "respond";
  element.title = "Respond";
  element.setAttribute("aria-label", "Respond");
  return element;
}

function article(entry) {
  // An address from a feed can be anything.
  const post = { ...entry, link: webAddress(entry.link) };
  const element = make("article", "thread");
  const short = content(post);
  element.append(short);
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
          whole ??= content(post, await stored(`items/${post.subscription}/${post.id}`));
          short.replaceWith(whole);
          toggle.textContent = "Show less";
        } catch (error) {
          fail(error);
        }
        toggle.disabled = false;
      }
      (whole?.isConnected ? whole : short).append(line);
    });
    const line = make("p", null, toggle);
    short.append(line);
  }
  element.append(make("p", "source", post.source));
  if (post.author && post.author !== post.source) element.append(make("p", null, post.author));
  element.append(make("p", null, time(post.at)));
  if (post.link) element.append(make("p", null, link(post.link, "Open the original")));
  const response = responseTo(post);
  if (response) element.append(make("p", null, respondIcon(response)));
  return element;
}

function showPosts() {
  const { entries } = timeline;
  $("posts").replaceChildren(...entries.slice(0, count).map(article));
  if (!entries.length) $("posts").append(make("p", null, "There are no posts yet."));
  $("older").hidden = entries.length <= count;
}

function showFollowed() {
  $("followed").replaceChildren(...(timeline.following ?? []).map((followed) => {
    const address = webAddress(followed.address);
    const name = make("span", null, address ? link(address, followed.title) : followed.title);
    const item = make("li", null, name, " ");
    const stop = button("Stop following", () => {
      const sure = button("Yes, stop", () => {
        question.replaceWith(stop);
        addJob({ unfollow: followed.key, name: followed.title });
      });
      const no = button("No", () => { question.replaceWith(stop); stop.focus(); });
      const question = make("span", null, "Its posts leave this page. ", sure, " ", no);
      stop.replaceWith(question);
      no.focus();
    });
    item.append(stop);
    if (followed.problem) item.append(make("p", "problem", `The last check failed: ${followed.problem}`));
    return item;
  }));
}

async function load() {
  const newest = await stored("timeline");
  const isSame = JSON.stringify(newest) === JSON.stringify(timeline);
  timeline = newest;
  tell("");
  $("key").hidden = true;
  $("reading").hidden = false;
  // Drawing the page again would close the post that is being read.
  if (isSame) return;
  showPosts();
  showFollowed();
}

// Messages and mistakes.

const tell = (words) => { $("message").textContent = words; };

function askForKey(words) {
  tell(words);
  $("reading").hidden = true;
  $("ask").hidden = true;
  $("posts").replaceChildren();
  $("followed").replaceChildren();
  timeline = null;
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
  saveJobs([...readJobs(), { id: crypto.randomUUID(), tries: 0, ...job }]);
  work();
}

function showJobs() {
  $("jobs").replaceChildren(...readJobs().map((job) => {
    const words = {
      done: job.unfollow ? `You no longer follow ${job.name}.` : `You follow ${job.name}.`,
      nothing: `No blyg or feed could be added from ${job.name}. `,
      failed: `That did not work for ${job.name}: ${job.problem} `,
    }[job.state] ?? (job.unfollow ? `Removing ${job.name}. This takes about half a minute.` : `Adding ${job.name}. This takes about half a minute.`);
    const item = make("li", null, words);
    if (job.state === "nothing") item.append(link(`https://github.com/${REPOSITORY}/actions/runs/${job.run}`, "See why"), " ");
    if (job.state) item.append(" ", button("OK", () => removeJob(job.id)));
    return item;
  }));
}

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

async function carryOut(job) {
  let { run, tries } = job;
  const before = new Set(timeline?.following?.map((followed) => followed.key));
  for (;;) {
    if (!run) {
      const inputs = job.unfollow ? { unfollow: job.unfollow } : { address: job.address };
      ({ workflow_run_id: run } = await github("actions/workflows/follow.yml/dispatches", { body: { ref: "main", inputs, return_run_details: true } }));
      changeJob(job.id, { run });
    }
    const { status, conclusion } = await github(`actions/runs/${run}`);
    if (status !== "completed") await pause(POLL);
    else if (conclusion === "success") {
      await load();
      const added = timeline.following?.find((followed) => !before.has(followed.key));
      return { state: "done", ...(added && !job.unfollow && { name: added.title }) };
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
  if (!asked || !key()) return;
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
  history.replaceState(null, "", location.pathname);
  if (asked) ask();
  else tell("There was no web address in what you shared.");
}

function answered(follow) {
  $("ask").hidden = true;
  if (follow) addJob({ address: asked, name: new URL(asked).host });
  asked = null;
}

async function start() {
  // Results that were seen before.
  saveJobs(readJobs().filter(({ state }) => state !== "done"));
  $("ready").hidden = false;
  if (!key()) $("key").hidden = false;
  takeAddress();
  if (!key()) return;
  try {
    await load();
    await work();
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
    await work();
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
$("older").addEventListener("click", () => {
  $("posts").append(...timeline.entries.slice(count, count + PER_PAGE).map(article));
  count += PER_PAGE;
  $("older").hidden = timeline.entries.length <= count;
});
$("forget").addEventListener("click", () => {
  localStorage.removeItem(KEY);
  localStorage.removeItem(JOBS);
  showJobs();
  askForKey("The key is gone from this browser. To make it useless everywhere, delete it on GitHub too.");
});
// It works from the bookmarks bar, not on this page.
$("bookmark").addEventListener("click", (event) => {
  event.preventDefault();
  tell("Drag this to your bookmarks bar, then click it there when you are on a site you want to follow.");
});
addEventListener("hashchange", takeAddress);
// Another tab did something, or removed the key.
addEventListener("storage", (event) => {
  if (event.key === JOBS) {
    showJobs();
    if (timeline) load().catch(fail);
  }
  if (event.key === KEY && !event.newValue) askForKey("");
});
// An app on a phone stays open for days.
let left = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") left = Date.now();
  else if (timeline && Date.now() - left > 10 * 60 * 1000) load().then(work).catch(fail);
});

// Inside another page, a click could be meant for something else.
if (window.top === window.self) start();
