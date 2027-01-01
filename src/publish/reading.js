// The files of the page on which the owner reads what they follow. They say
// nothing about the owner's reading: the page gets that from the repository,
// with a key that only the owner has.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escapeHtml } from "./html.js";
import { GENERATOR } from "./feed.js";
import { DIRECTORY } from "../mentions/watch.js";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../site/read");
export const FOLDER = "read";
/** What the page for writing works with: the counts are those of the Obsidian plugin. */
const SHARED = ["crosspost/count.js", "crosspost/rules.js", "crosspost/text.js", "publish/embeds.js", "publish/gap-marks.js", "publish/note.js",
  // What Publish makes of a post, for the preview.
  "blyg/origin.js", "publish/error.js", "publish/post.js", "publish/markdown.js", "publish/gaps.js", "publish/html.js", "vendor/markdown-it.js", "vendor/codemirror.js"];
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

function html(settings) {
  const repository = escapeHtml(settings.reading_page);
  const name = escapeHtml(settings.reading_page.split("/")[1]);
  const title = escapeHtml(settings.title);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>Reading – ${title}</title>
<meta name="generator" content="${GENERATOR}">
<link rel="manifest" href="app.webmanifest">
<link rel="icon" href="icon-192.png">
<link rel="stylesheet" href="../style.css">
<link rel="stylesheet" href="read.css">
<script src="../theme.js"></script>
<script src="read.js" type="module"></script>
</head>
<body>
<div class="blyg">
<header class="blyg-header bare"></header>
<div class="masthead"><div class="masthead-text">
<h1 class="site-name">Reading</h1>
<p class="back"><a href="../">${title}</a></p>
</div></div>
<main data-repository="${repository}" data-directory="${DIRECTORY}">
<noscript><p>This page needs scripts.</p></noscript>
<div id="ready" hidden>
<div class="notes"><p id="message" role="status"></p><ul id="jobs" aria-live="polite"></ul><p id="sent" role="status"></p></div>
<section id="key" class="reading-tools" hidden>
<p class="asked">Here you read the blygs and sites that you follow.</p>
<p>Their new posts come to this page by themselves, and only you can see it. Your list is in your private repository on GitHub, so each browser needs a key to it, once.</p>
<p id="waiting" hidden></p>
<ol>
<li><a href="${escapeHtml(newKeyAddress(settings.reading_page))}" target="_blank" rel="noopener">Open GitHub's form for a new key</a>. It is mostly filled in.</li>
<li>Under “Repository access”, choose “Only select repositories” and then ${name}.</li>
<li>Click “Generate token”, copy the key and paste it here.</li>
</ol>
<form id="key-form"><input id="key-value" type="password" aria-label="Key" placeholder="github_pat_…" autocomplete="off" spellcheck="false" required><button class="action main">Open</button></form>
<details><summary>What the key can do</summary>
<p>With it, one can read everything in ${name}, unpublished posts too, and start or stop its workflows, such as Follow and Publish. It cannot open your other repositories. To add or change a post, one also needs your fingerprint or screen lock. It stays in this browser, and is sent only to GitHub.</p>
</details>
</section>
<div id="reading" hidden>
<p class="views"><button id="all" type="button">Posts</button><button id="saved" type="button">Saved</button><button id="find" type="button">Follow</button><button id="write" type="button">Write</button></p>
<section id="ask" class="reading-tools" hidden>
<div class="ask">
<p class="asked">Follow <strong id="asked-host"></strong>?</p>
<p id="asked-address" class="small"></p>
<p><button id="yes" type="button" class="action main">Follow</button> <button id="no" type="button" class="action">Not now</button></p>
</div>
</section>
<section id="following" class="reading-tools" hidden>
<form id="follow-form"><input id="address" type="text" inputmode="url" aria-label="Address of a site, a blyg or an RSS feed" placeholder="Address of a site, blyg or feed" autocomplete="off" autocapitalize="off" spellcheck="false" required><button class="action main">Follow</button></form>
<p class="small on-computer">Or stay on the site: drag this to your bookmarks bar, and click it there. <a id="bookmark" class="bookmark" href="${escapeHtml(bookmarkFor(new URL(`${FOLDER}/`, settings.origin).href))}">Follow</a></p>
<p class="small on-phone">Or stay on the site: Share, then blygoth. For this, first open this page in Chrome on Android, and choose “Add to home screen” and “Install” in its menu.</p>
<h2>You follow</h2>
<ul id="followed" class="rows"></ul>
<h2>Find blygs</h2>
<p>From the list at <a href="https://blygger.com/" target="_blank" rel="noopener">blygger.com</a>, <span id="order">those added last first</span>. Click a name to look at a blyg.</p>
<p><button id="reorder" type="button" class="action">Most active first</button></p>
<ul id="blygs" class="rows"></ul>
<details><summary>The key in this browser</summary>
<p><button id="forget" type="button" class="action">Remove the key from this browser</button></p>
<p class="small">You can delete it for good in <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">your settings on GitHub</a>.</p>
</details>
</section>
<section id="writing" class="reading-tools" hidden>
<div id="passkey" hidden>
<p>To write here, you need a <em>passkey</em>: your phone or computer then asks for your fingerprint, or its screen lock, for each post. Without it, GitHub refuses the post, even from someone who has the key of this page.</p>
<ol>
<li><button id="make-passkey" type="button" class="action">Make the passkey</button></li>
<li id="line-step" hidden>Copy this line. <button id="copy-line" type="button" class="action">Copy</button><code id="line"></code></li>
<li id="save-step" hidden><a href="https://github.com/${repository}/edit/main/settings.json" target="_blank" rel="noopener">Open settings.json on GitHub</a>, paste the line after the first <code>{</code>, and choose “Commit changes”.</li>
<li id="done-step" hidden><button id="passkey-saved" type="button" class="action main">I have saved it</button></li>
</ol>
<p id="passkey-problem" class="problem" role="status"></p>
</div>
<form id="note" hidden>
<div class="bar"><button id="new" type="button">New</button><button id="open" type="button" aria-expanded="false" aria-controls="shelf">Open</button>
<span class="modes" role="group" aria-label="View"><button id="live" type="button">Live</button><button id="raw" type="button">Raw</button><button id="preview" type="button">Preview</button></span></div>
<div id="shelf" hidden><input id="search" type="search" aria-label="Search your posts" placeholder="Search your posts" autocomplete="off"><ul id="found" class="rows"></ul></div>
<p id="about" class="small"></p>
<select id="place" aria-label="Where it belongs"></select>
<div id="tools" class="tools" role="toolbar" aria-label="Formatting"></div>
<div id="panel" class="ask" hidden></div>
<div id="editor"></div>
<div id="shown" hidden></div>
<fieldset><legend>Also post to</legend><ul id="networks"></ul></fieldset>
<details id="more"><summary>More</summary><div id="extras"></div></details>
<p class="ends"><button id="draft" type="button" class="action">Save draft</button><button id="publish" type="button" class="action main">Publish</button></p>
</form>
</section>
<div id="only" class="only" hidden></div>
<div id="posts"></div>
<p><button id="older" type="button" class="action" hidden>Older posts</button></p>
</div>
</div>
</main>
<div class="foot"></div>
</div>
</body>
</html>
`;
}

/** Lets a phone install the page, and offer it when something is shared. */
const manifest = ({ title }) => ({
  id: "./", name: `Reading – ${title}`, short_name: "blygoth", start_url: "./", scope: "./", display: "standalone",
  background_color: "#fffff8", theme_color: "#fffff8",
  icons: [
    { src: "icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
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
    files.set(`${FOLDER}/${path.basename(name)}`, text.replace(/(?<=^import .* from ")[^"]*\/(?=[^/"]+";$)/gm, "./"));
  }
  for (const name of ["read.js", "clean.js", "write.js", "editor.js", "library.js", "read.css", "icon-192.png", "icon-512.png"]) {
    files.set(`${FOLDER}/${name}`, await readFile(path.join(SITE, name)));
  }
  files.set(`${FOLDER}/index.html`, html(settings));
  files.set(`${FOLDER}/app.webmanifest`, `${JSON.stringify(manifest(settings), null, 2)}\n`);
  return files;
}
