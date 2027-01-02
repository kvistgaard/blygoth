// The files of the page on which the owner reads what they follow. They say
// nothing about the owner's reading: the page gets that from the repository,
// with a key that only the owner has.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escapeHtml } from "./html.js";
import { GENERATOR } from "./feed.js";
import { DIRECTORY } from "../mentions/watch.js";
import { faviconOf } from "./pages.js";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../site/read");
export const FOLDER = "read";
/** What the page for writing works with: the counts are those of the Obsidian plugin. */
const SHARED = ["crosspost/count.js", "crosspost/rules.js", "crosspost/text.js", "publish/embeds.js", "publish/gap-marks.js", "publish/note.js",
  // What Publish makes of a post, for the preview.
  "blyg/origin.js", "publish/error.js", "publish/post.js", "publish/schedule.js", "publish/markdown.js", "publish/gaps.js", "publish/html.js", "vendor/markdown-it.js", "vendor/codemirror.js"];
// The page holds a key: it runs only its own scripts, and talks only to its own
// site, to GitHub and, without the key, to the directory of blygs.
// The editor makes its own styles; the word for them is no secret, and is for styles only.
const POLICY = `default-src 'none'; connect-src 'self' https://api.github.com ${DIRECTORY}; img-src 'self' https: blob:; media-src https:; style-src 'self' 'nonce-editor'; script-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'`;

/** GitHub's form for a new key, filled in as far as an address can do that. */
function newKeyAddress(repository) {
  const url = new URL("https://github.com/settings/personal-access-tokens/new");
  url.search = new URLSearchParams({
    name: "blygoth reading page", description: `Reads ${repository} and starts its workflows`,
    target_name: repository.split("/")[0], expires_in: "366", contents: "read", actions: "write",
  });
  return url.href;
}

/** Opens the reading page with the address of the site on which it is clicked. */
const bookmarkFor = (page) => `javascript:void open(${JSON.stringify(`${page}#follow=`)}+encodeURIComponent(location.href),"_blank","noopener")`;

function html(settings, marks) {
  const repository = escapeHtml(settings.reading_page);
  const name = escapeHtml(settings.reading_page.split("/")[1]);
  const title = escapeHtml(settings.title);
  const favicon = faviconOf(settings);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>blygoth – ${title}</title>
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fffff8">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#151515">
<meta name="generator" content="${GENERATOR}">
<link rel="manifest" href="app.webmanifest">
<link rel="icon" href="${iconAt(marks, 192)}">
<link rel="stylesheet" href="../style.css">
<link rel="stylesheet" href="read.css">
<script src="../theme.js"></script>
<script src="read.js" type="module"></script>
</head>
<body class="app" data-screen="posts">
<div class="blyg">
<nav id="bar" aria-label="blygoth" hidden>
<span class="logo" data-icon="logo"></span>
<button id="all" type="button" data-icon="posts"><span>Posts</span></button>
<button id="saved" type="button" data-icon="saved"><span>Saved</span></button>
<button id="find" type="button" data-icon="follow"><span>Follow</span></button>
<button id="mine" type="button" data-icon="mine"${favicon ? ` data-favicon="../${favicon}"` : ""}><span>${title}</span></button>
<button id="write" type="button" data-icon="write" aria-label="Write"><span>Write</span></button>
</nav>
<main data-repository="${repository}" data-directory="${DIRECTORY}" data-version="VERSION">
<h1 class="logo" data-icon="logo" aria-label="blygoth"></h1>
<noscript><p>This page needs scripts.</p></noscript>
<div id="ready" hidden>
<div class="notes"><p id="message" role="status"></p><ul id="jobs" aria-live="polite"></ul><p id="sent" role="status"></p></div>
<section id="key" class="reading-tools" hidden>
<p class="asked">Here you read the blygs and sites that you follow, and write your own.</p>
<p>Their new posts come to this page by themselves, and only you can see it. Your list is in your private repository on GitHub, so each browser needs a key to it, once.</p>
<p id="waiting" hidden></p>
<ol>
<li><a href="${escapeHtml(newKeyAddress(settings.reading_page))}" target="_blank" rel="noopener">Open GitHub's form for a new key</a>. It is mostly filled in.</li>
<li>Under “Repository access”, choose “Only select repositories” and then ${name}.</li>
<li>Click “Generate token”, copy the key and paste it here.</li>
</ol>
<form id="key-form"><input id="key-value" type="password" aria-label="Key" placeholder="github_pat_…" autocomplete="off" spellcheck="false" required><button class="action main">Open</button></form>
<details><summary>What the key can do</summary>
<p>With it, one can read everything in ${name}, unpublished notes and threads too, and start or stop its workflows, such as Follow and Publish. It cannot open your other repositories. To add or change a note or thread, one also needs a device that you approved with your fingerprint or screen lock. It stays in this browser, and is sent only to GitHub.</p>
</details>
</section>
<div id="reading" hidden>
<div id="install" hidden><span class="tile" data-icon="logo"></span><p>Put blygoth on your home screen</p><button id="install-yes" type="button" class="pill main">Install</button><button id="install-no" type="button" class="icon" data-icon="close" aria-label="Not now"></button></div>
<section id="ask" class="reading-tools" hidden>
<div class="ask">
<p class="asked">Follow <strong id="asked-host"></strong>?</p>
<p id="asked-address" class="small"></p>
<p><button id="yes" type="button" class="action main">Follow</button> <button id="no" type="button" class="action">Not now</button></p>
</div>
</section>
<section id="following" class="reading-tools" hidden>
<form id="follow-form"><span data-icon="follow"></span><input id="address" type="text" inputmode="url" enterkeyhint="go" aria-label="Address of a site, a blyg or an RSS feed" placeholder="Address of a site or blyg" autocomplete="off" autocapitalize="off" spellcheck="false" required><button class="pill main">Follow</button></form>
<h2>You follow</h2>
<ul id="followed" class="rows"></ul>
<h2>Find blygs</h2>
<p>From the list at <a href="https://blygger.com/" target="_blank" rel="noopener">blygger.com</a>, <span id="order">those added last first</span>. Click a name to look at a blyg.</p>
<p><button id="reorder" type="button" class="pill">Most active first</button></p>
<ul id="blygs" class="rows"></ul>
<p class="small on-computer">To follow a site while you are on it, drag this to your bookmarks bar, and click it there. <a id="bookmark" class="bookmark" href="${escapeHtml(bookmarkFor(new URL(`${FOLDER}/`, settings.origin).href))}">Follow</a></p>
<p class="small on-phone">If you installed blygoth with Chrome on Android, you can also follow a site with Share.</p>
</section>
<section id="own" class="reading-tools" hidden>
<h2 class="title"><a href="../">${title}</a></h2>
<p id="own-message" class="small" role="status"></p>
<div id="shelf" hidden><input id="search" type="search" aria-label="Search your notes and threads" placeholder="Search your notes and threads" autocomplete="off"><ul id="found" class="rows"></ul></div>
<details><summary>The key in this browser</summary>
<p><button id="forget" type="button" class="pill">Remove the key from this browser</button></p>
<p class="small">You can delete it for good in <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">your settings on GitHub</a>.</p>
</details>
<div class="foot"></div>
</section>
<section id="writing" class="reading-tools" hidden>
<p id="opening" class="small">Opening…</p>
<div id="passkey" hidden>
<p>To write here, you need a <em>passkey</em>: your phone or computer asks for your fingerprint, or its screen lock, once for each device. Without it, GitHub refuses your notes and threads, even from someone who has the key of this page.</p>
<ol>
<li><button id="make-passkey" type="button" class="action">Make the passkey</button></li>
<li id="line-step" hidden>Copy this line. <button id="copy-line" type="button" class="action">Copy</button><code id="line"></code></li>
<li id="save-step" hidden><a href="https://github.com/${repository}/edit/main/settings.json" target="_blank" rel="noopener">Open settings.json on GitHub</a>, paste the line after the first <code>{</code>, and choose “Commit changes”.</li>
<li id="done-step" hidden><button id="passkey-saved" type="button" class="action main">I have saved it</button></li>
</ol>
<p id="passkey-problem" class="problem" role="status"></p>
</div>
<div id="unapproved" hidden>
<p>The passkey is not on this device? Then approve the device on GitHub instead. You do this once.</p>
<ol>
<li>Copy your settings, to which this device has been added. <button id="copy-own-settings" type="button" class="action">Copy</button><code id="own-settings"></code></li>
<li><a href="https://github.com/${repository}/edit/main/settings.json" target="_blank" rel="noopener">Open settings.json on GitHub</a>. Click into the text, select all of it (Ctrl+A, on a Mac ⌘A), paste, and choose “Commit changes”. Everything else in your settings stays as it is.</li>
<li><button id="own-settings-saved" type="button" class="action main">I have saved it</button></li>
</ol>
<p id="unapproved-problem" class="problem" role="status"></p>
<p><button id="own-settings-later" type="button" class="action">Back to the text</button></p>
</div>
<form id="note" hidden>
<div class="top"><button type="button" class="icon back" data-icon="back" aria-label="Back"></button>
<p class="where"><select id="place" aria-label="Where it belongs"></select><button id="drafts" type="button" hidden>Drafts</button><button id="scheduled" type="button" hidden>Scheduled</button><button id="new" type="button" hidden>New</button></p>
<span class="modes" role="group" aria-label="View"><button id="live" type="button">Live</button><button id="raw" type="button">Raw</button><button id="preview" type="button">Preview</button></span>
<button id="next" type="button" class="pill main">Next</button></div>
<p id="about" class="small"></p>
<div id="tools" class="tools" role="toolbar" aria-label="Formatting"></div>
<div id="panel" class="ask" hidden></div>
<div id="editor"></div>
<div id="shown" hidden></div>
<div class="shade"></div>
<div id="sheet" class="sheet" tabindex="-1">
<fieldset><legend>Also post to</legend><ul id="networks"></ul></fieldset>
<details id="more"><summary data-icon="down">Hoppers, pin and more</summary><div id="extras"></div></details>
<fieldset id="timing"><legend>When</legend><p class="pair"><select id="when" aria-label="When it goes online"><option value="">Now</option><option value="later">Later</option></select><input id="time" type="datetime-local" aria-label="Day and time" hidden></p><p id="when-about" class="small"></p></fieldset>
<p class="ends"><button id="draft" type="button" class="pill">Save draft</button><button id="publish" type="button" class="pill main"><span>Publish</span></button></p>
<p id="obstacle" class="small" role="status"></p>
</div>
</form>
</section>
<div id="only" hidden></div>
<div id="posts"></div>
<p><button id="older" type="button" class="pill" hidden>Older posts</button></p>
</div>
</div>
</main>
<aside id="margin" hidden><h2>You follow</h2><ul id="followed-names"></ul><div id="unfinished" hidden><h2>Not finished</h2><ul></ul></div></aside>
<div class="shade"></div>
<div id="quoting" class="sheet" role="dialog" aria-label="Quote in" tabindex="-1"><h2>Quote in</h2><ul></ul></div>
</div>
</body>
</html>
`;
}

/** The address of an icon changes with the picture, because browsers keep an old one for long. */
const iconAt = (marks, size) => `icon-${size}.png?v=${marks.get(size)}`;

/** Lets a phone install the page, and offer it when something is shared. */
const manifest = ({ title }, marks) => ({
  id: "./", name: `blygoth – ${title}`, short_name: "blygoth", start_url: "./", scope: "./", display: "standalone",
  background_color: "#fffff8", theme_color: "#fffff8",
  icons: [
    { src: iconAt(marks, 192), sizes: "192x192", type: "image/png" },
    { src: iconAt(marks, 512), sizes: "512x512", type: "image/png" },
    { src: iconAt(marks, 512), sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  share_target: { action: "./", method: "GET", params: { title: "title", text: "text", url: "url" } },
});

/** Name and content of each file, or none if the owner has not asked for the page. */
export async function readingFiles(settings) {
  const files = new Map();
  if (!settings.reading_page) return files;
  // Flat here, so each finds the others beside it.
  for (const name of SHARED) {
    const text = await readFile(path.join(SITE, "../..", name), "utf8");
    files.set(path.basename(name), text.replace(/(?<=^import .* from ")[^"]*\/(?=[^/"]+";$)/gm, "./"));
  }
  for (const name of ["read.js", "clean.js", "icons.js", "write.js", "editor.js", "library.js", "texts.js", "search.js", "read.css"]) files.set(name, await readFile(path.join(SITE, name), "utf8"));
  const icons = new Map(await Promise.all([192, 512].map(async (size) => [size, await readFile(path.join(SITE, `icon-${size}.png`))])));
  const marks = new Map([...icons].map(([size, picture]) => [size, createHash("sha256").update(picture).digest("hex").slice(0, 12)]));
  files.set("index.html", html(settings, marks));

  // An installed page stays open for days, and a browser keeps files for some
  // minutes. So all parts carry the version in their address: they always fit
  // together, and the page can find out that there is a newer one.
  const look = await Promise.all(["style.css", "theme.js"].map((name) => readFile(path.join(SITE, "..", name), "utf8")));
  const version = createHash("sha256").update(JSON.stringify([...files, look])).digest("hex").slice(0, 12);
  for (const [name, text] of files) {
    if (name.endsWith(".js")) files.set(name, text.replace(/(?<=\bfrom "\.\/[^"]+|import\("\.\/[^"]+)(?=")/gm, `?v=${version}`));
  }
  files.set("index.html", files.get("index.html").replace("VERSION", version).replace(/(?<=(?:href|src)="[^":]+\.(?:js|css))(?=")/g, `?v=${version}`));

  for (const [size, picture] of icons) files.set(`icon-${size}.png`, picture);
  files.set("app.webmanifest", `${JSON.stringify(manifest(settings, marks), null, 2)}\n`);
  return new Map([...files].map(([name, content]) => [`${FOLDER}/${name}`, content]));
}
