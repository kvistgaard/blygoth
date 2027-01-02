// Writing posts. The Write workflow in the repository saves them, so the key of
// this page still need not write files. And the key is not enough: the browser
// signs each post with a key of its own, which the author approved once with a
// passkey, and the workflow checks that (see src/publish/approval.js). What is typed stays in this browser until it is
// saved. A post is its whole file here, as in any other editor; what one
// chooses on the page only changes the settings at its top.
import { LABELS, copiesOf } from "./count.js";
import { WHOLE_QUOTE } from "./embeds.js";
import { ANSWER, GAP, withoutCode } from "./gap-marks.js";
import { icon } from "./icons.js";
import { DEVICE_LASTS, challengeOf, challengeOfDevice } from "./note.js";
import { parsePost, partsOf, withSetting } from "./post.js";
import { USUAL_COPIES, styleOf } from "./rules.js";
import { scheduledFor, wallTimeAt } from "./schedule.js";
import { excerpt, search } from "./search.js";
import { forgetTexts } from "./texts.js";

const $ = (id) => document.getElementById(id);
/** GitHub takes 65,535 characters for all that a workflow is started with. */
const LONGEST = 60_000;
/** So much of a picture goes with one run of the workflow; a picture is made to fit in a few. */
const PICTURE_MOST = 180_000;
const PICTURE_SIDE = 1400;
/** GitHub keeps the parts of a picture for five days. */
const PARTS_LAST = 4 * 24 * 60 * 60 * 1000;
const NETWORKS = Object.keys(LABELS);
/** More are found with the search. */
const MOST_LISTED = 60;
/** While one types in the text. */
const MOST_SUGGESTED = 12;
const SIGNS = {
  bold: ["Bold (Ctrl+B)", "B"], italic: ["Italic (Ctrl+I)", "I"], heading: ["Heading", "H"],
  list: ["List"], quote: ["Quotation"], code: ["Code"], link: ["Link, also to your notes and threads (Ctrl+K)"], picture: ["Picture (Ctrl+U)"], undo: ["Undo (Ctrl+Z)"],
};

/** Date and time here, as the name of a file. */
function nameFor(now) {
  const two = (number) => String(number).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

const base64url = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Makes a passkey for this site and returns its public half. The other half never leaves the phone's password manager. */
async function makePasskey() {
  const { response } = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), // nothing is proved here
    rp: { name: "blygoth", id: location.hostname },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: `Notes for ${location.hostname}`, displayName: `Notes for ${location.hostname}` },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  } });
  return base64url(response.getPublicKey());
}

// The browser's own key. It is kept where no script can read it, only sign with
// it, and is of no use without the author's approval, which is kept beside it.
const DEVICE = "blygoth-device";
const inStore = (mode, action) => new Promise((done, failed) => {
  const opening = indexedDB.open(DEVICE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore("keys");
  opening.onerror = () => failed(opening.error);
  opening.onsuccess = () => {
    const database = opening.result;
    const work = database.transaction("keys", mode);
    const request = action(work.objectStore("keys"));
    work.oncomplete = () => { database.close(); done(request.result); };
    work.onerror = work.onabort = () => { database.close(); failed(work.error); };
  };
});

const keysOf = (settings) => [settings?.writing_key ?? []].flat();
const makeDevice = async () => {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  return { device: base64url(await crypto.subtle.exportKey("spki", publicKey)), privateKey };
};
const knownDevice = () => inStore("readonly", (keys) => keys.get("device"));
async function keepDevice(made) {
  await inStore("readwrite", (keys) => keys.put(made, "device"));
  // The browser should not clear it away when it needs room.
  navigator.storage?.persist?.().catch(() => {});
  return made;
}

const WRITING_KEY = /"writing_key"\s*:\s*(?:"[^"]*"|\[[^\]]*\])/;
/** What Publish cannot do without, and a changed line can push out by accident. */
const mistakeIn = (settings) => {
  const gone = ["origin", "title", "author"].filter((name) => !settings[name]);
  return gone.length ? `settings.json no longer has the line${gone.length > 1 ? "s" : ""} for ${gone.map((name) => `“${name}”`).join(" and ")}` : null;
};

/** The key of this browser, which is in the settings itself or approved by a passkey; only the first time, and after some months, it asks for that. */
async function approvedDevice(settings) {
  const known = await knownDevice();
  const keys = keysOf(settings);
  if (keys.includes(known?.device)) return known;
  // A day before the end, so that a post on its way is not too late.
  if (known?.approval && [known.line].flat().every((line) => keys.includes(line)) && Date.parse(known.until) - Date.now() > 24 * 60 * 60 * 1000) return known;
  const { device, privateKey } = await makeDevice();
  const until = new Date(Date.now() + DEVICE_LASTS).toISOString();
  const { response } = await navigator.credentials.get({ publicKey: {
    challenge: await challengeOfDevice({ device, until }), rpId: location.hostname, userVerification: "required",
  } });
  const approval = { data: base64url(response.authenticatorData), client: base64url(response.clientDataJSON), signature: base64url(response.signature) };
  return keepDevice({ line: keys, device, until, approval, privateKey });
}

async function approve(post, settings) {
  const { device, until, approval, privateKey } = await approvedDevice(settings);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, await challengeOf(post));
  return JSON.stringify({ device, until, approval, signature: base64url(signature) });
}

/** A picture that is small enough to send, as `{ type, data }` with its bytes in Base64. */
async function smallEnough(file) {
  const whole = { "image/png": "png", "image/gif": "gif", "image/jpeg": "jpg", "image/webp": "webp" }[file.type];
  let blob = file;
  let type = whole;
  // A photo is always made anew, which also leaves out where it was taken.
  if (file.size > PICTURE_MOST || !["png", "gif"].includes(type)) {
    if (type === "gif") throw new Error("This GIF is too large to send from here. Please add it on GitHub or in Obsidian.");
    const picture = await createImageBitmap(file).catch(() => { throw new Error("This file cannot be read as a picture."); });
    type = "jpg";
    for (let side = PICTURE_SIDE, quality = 0.85; ; quality > 0.6 ? quality -= 0.1 : side *= 0.8) {
      const scale = Math.min(1, side / Math.max(picture.width, picture.height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale)));
      const pen = canvas.getContext("2d");
      pen.fillStyle = "#fff"; // behind what is transparent
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
      blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      if (blob.size <= PICTURE_MOST) break;
    }
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let signs = "";
  for (let at = 0; at < bytes.length; at += 8192) signs += String.fromCharCode(...bytes.subarray(at, at + 8192));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return { type, data: btoa(signs), sha256: [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("") };
}

/** Words of a post as they go into the Markdown: its signs in them are only signs. */
const quotation = (lines) => lines.map((line) => `> ${line.replace(/[\\`*_[\]<>~&|]/g, "\\$&").replace(/^(#+|[-+]|\d+(?=[.)]))(?=.?\s)/, (start) => (/\d/.test(start) ? `${start}\\` : `\\${start}`))}`).join("\n>\n");

/**
 * `goWriting`, `leave`, `openSheet` and `closeSheet` are the page's ways from
 * one screen to another, and `onChange` tells it that what is written changed.
 */
export function createWriter({ repository, github, textsTogether, startWorkflow, outcomeOf, make, button, link, fail, hasKey, found, tries: most, goWriting, leave, openSheet, closeSheet, onChange }) {
  const NOTE = `blygoth-note:${repository}`;
  const PICTURE = `blygoth-picture:${repository}:`;
  // What was known the last time, so that one can write at once.
  const KNOWN = `blygoth-known:${repository}`;
  /** `offered` are the networks with an account. */
  let { settings, offered } = { settings: null, offered: NETWORKS, ...JSON.parse(localStorage.getItem(KNOWN) ?? "{}") };
  let library = null;
  let editor = null;
  let view = "live";

  // What is kept in this browser. `works` are the posts that are being written,
  // `current` is the one on the page, `sending` the one on its way, as it was
  // approved, `filling` the draft whose gaps Claude fills, and `told` says how
  // the last one ended. Those in `watching` are saved and go online, and `news`
  // says how that ended. `pictures` has the new ones by name; each is kept
  // apart, by its hash.

  const blank = (networks) => ({ key: crypto.randomUUID(), file: null, base: null, source: withSetting("---\nstate: draft\n---\n", "networks", networks.join(" ")) });
  function read() {
    const { text, ...kept } = JSON.parse(localStorage.getItem(NOTE) ?? "{}");
    const state = { works: [], current: null, networks: [], pictures: {}, sending: null, filling: null, watching: [], news: [], doomed: [], told: null, ...kept };
    // As the first version of this page kept it.
    if (state.sending && !state.sending.post) state.sending = null;
    if (!state.works.length) {
      const first = blank(state.networks);
      state.works = [{ ...first, source: first.source + (text ?? "") }];
    }
    if (!state.works.some(({ key }) => key === state.current)) state.current = state.works[0].key;
    return state;
  }
  const write = (state) => localStorage.setItem(NOTE, JSON.stringify(state));
  const change = (values) => { write({ ...read(), ...values }); show(); };
  const now = () => { const { works, current } = read(); return works.find(({ key }) => key === current); };
  const hasText = (work) => Boolean(partsOf(work.source).text.trim());
  const isChanged = (work) => (work.file ? work.source !== work.from : hasText(work));
  const isLocked = ({ sending, filling, current } = read()) => Boolean((sending && !sending.isSaved && sending.key === current) || filling?.file === current);

  /** Saves what is written. The editor has it already unless `isOutside`. */
  function keep(source, { isOutside = false, isTyping = false } = {}) {
    const state = read();
    write({ ...state, works: state.works.map((work) => (work.key === state.current ? { ...work, source } : work)) });
    // What is undone later should not begin anew here.
    if (isOutside) editor?.update(view === "raw" ? source : partsOf(source).text);
    show({ isTyping });
  }
  const set = (name, value) => keep(withSetting(now().source, name, value), { isOutside: view === "raw" });

  /** Puts another post on the page. What was not changed need not be kept. */
  function turnTo(work) {
    const { works } = read();
    const others = works.filter((other) => other.key !== work.key && isChanged(other));
    change({ works: [work, ...others], current: work.key });
    if (view === "preview") view = "live";
    closePanel();
    fillEditor();
  }
  const begin = () => turnTo(blank(read().networks));
  /** What was begun and not sent; otherwise something new. */
  const goOn = () => {
    const { works, current } = read();
    const begun = works.find(({ key, file }) => key === current && !file) ?? works.find((work) => !work.file && isChanged(work));
    if (!begun) begin();
    else if (begun.key !== current || view === "preview") turnTo(begun);
  };
  const workOn = (post) => {
    const source = post.source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    return { key: post.file, file: post.file, base: post.sha, source, from: source, hasReturns: post.source.includes("\r\n") };
  };
  function open(post) {
    const kept = read().works.find(({ file }) => file === post.file);
    turnTo(kept && isChanged(kept) ? kept : workOn(post));
    goWriting();
  }

  // The editor.

  const onText = (text) => keep(view === "raw" ? text : partsOf(now().source).head + text, { isTyping: true });
  const addressOf = (name) => {
    const picture = JSON.parse(localStorage.getItem(PICTURE + read().pictures[name]) ?? "null");
    return picture && URL.createObjectURL(new Blob([Uint8Array.from(atob(picture.data), (sign) => sign.charCodeAt(0))], { type: picture.type === "jpg" ? "image/jpeg" : `image/${picture.type}` }));
  };
  const addresses = new Map();
  /** One address for each picture, however often it is drawn. */
  const fresh = (name) => {
    const hash = read().pictures[name];
    if (hash && !addresses.has(hash)) addresses.set(hash, addressOf(name));
    return hash ? addresses.get(hash) : null;
  };

  async function fillEditor() {
    if (!editor) return show();
    const { source } = now();
    editor.set(view === "raw" ? source : partsOf(source).text, { isLive: view !== "raw", isLocked: isLocked(), words: "Write here" });
    show();
  }

  function look(at) {
    view = at;
    closePanel();
    fillEditor();
  }

  /** The gaps of a text: how many there are, and where each one ends that has no passage yet. Publish would refuse those. */
  function gapsOf(text) {
    const all = [...withoutCode(text).matchAll(GAP)];
    const open = all.filter(({ 1: shown }) => {
      const answer = ANSWER.exec(shown);
      return !answer || !shown.slice(answer.index + answer[0].length).trim();
    });
    return { count: all.length, open: open.map(({ 1: shown, index }) => index + "[TK]".length + shown.trimEnd().length) };
  }
  const openGaps = () => gapsOf(partsOf(now().source).text).open.length;
  /** "The gap is open", or that it is filled. */
  function gapsLine({ count, open }) {
    if (!open.length) return [count > 1 ? `All ${count} gaps are filled. ` : "The gap is filled. "];
    return [count > 1 ? `${open.length} of ${count} gaps ${open.length > 1 ? "are" : "is"} open. ` : "The gap is open. ", button("Go to it", goToGap), " "];
  }
  function goToGap() {
    if (view === "preview") look("live");
    editor.goTo(gapsOf(view === "raw" ? now().source : partsOf(now().source).text).open[0]);
  }
  /** Saves the text as a draft, if it isn't yet, and lets Claude write into its open gaps there. */
  function fillGaps() {
    const { text } = partsOf(now().source);
    if (read().filling) return;
    closeSheet();
    if ([...withoutCode(text).matchAll(GAP)].some(({ 1: shown }) => !shown.replace(/\[=[^]*/, "").trim())) {
      change({ told: { words: "Write between [TK] and [/TK] what you want." } });
      goToGap();
    } else if (isChanged(now())) start("draft", null, { isToFill: true });
    else {
      change({ told: null, filling: { file: now().file, word: wordFor(now()), since: Date.now() } });
      fill();
    }
  }

  // What stands around the text.

  /** What Publish would read, or the reason why it cannot. */
  function understood(work) {
    try {
      if (library) return { post: library.read(work.source, work.file) };
      const post = parsePost(null, work.source, []);
      return { post: { ...post, kind: post.kind ?? "fragment" } };
    } catch (error) {
      if (error.name !== "PostError") throw error;
      return { problem: error.message };
    }
  }
  /** What to call it in a message. */
  const wordFor = (work) => ({ thread: "thread", fragment: "note" }[understood(work).post?.kind] ?? "text");

  const rows = new Map(NETWORKS.map((network) => {
    const box = make("input");
    box.type = "checkbox";
    box.addEventListener("change", () => {
      const chosen = NETWORKS.filter((name) => rows.get(name).box.checked);
      const source = withSetting(now().source, "networks", chosen.join(" "));
      const state = read();
      write({ ...state, networks: chosen });
      keep(box.checked || network === "discord" ? source : withSetting(source, network, null), { isOutside: view === "raw" });
    });
    const style = make("select", "style");
    style.setAttribute("aria-label", `What ${LABELS[network]} gets`);
    style.addEventListener("change", () => set(network, style.value || null));
    const count = make("span", "small count");
    return [network, { box, style, count, row: make("li", null, make("label", null, box, icon(network), make("span", null, LABELS[network])), style, count, icon("tick")) }];
  }));
  $("networks").append(...[...rows.values()].map(({ row }) => row));

  const STYLE_NAMES = { cut: "cut", thread: "thread", link: "link", nolink: "no link" };
  const WHAT = { cut: "what fits, and the link", thread: "all of it, in a thread", link: "title and link", nolink: "all of it, no link" };
  function showNetworks(work, post) {
    const { text } = partsOf(work.source);
    const wordsFor = (name) => library?.named(name)?.caption ?? null;
    // The notes of a thread have copies of their own.
    const isNote = (name) => {
      const note = library?.named(name);
      return note?.kind === "fragment" && !(work.file && note.thread && threadOf(note)?.file === work.file);
    };
    const counts = text.trim() && settings ? new Map(copiesOf(withSetting(work.source, "networks", NETWORKS.join(" ")), settings, wordsFor, isNote).map((copy) => [copy.label, copy])) : new Map();
    $("networks").parentElement.hidden = !offered.length;
    const places = new Map();
    for (const [network, { box, style, count, row }] of rows) {
      const isChosen = Boolean(post?.networks.includes(network));
      row.hidden = !offered.includes(network) && !isChosen;
      row.classList.toggle("off", !isChosen);
      if (post) box.checked = isChosen;
      const copy = counts.get(LABELS[network]);
      count.textContent = isChosen ? copy?.says ?? "" : "";
      // Discord's line names its channels, so there the choice is the one for all networks.
      style.hidden = !isChosen || network === "discord" || !settings;
      if (!style.hidden) {
        const usual = post.copies ?? styleOf((typeof settings.copies === "string" ? settings.copies : settings.copies?.[network]) ?? "") ?? USUAL_COPIES[network];
        style.replaceChildren(new Option(WHAT[usual], ""), ...Object.keys(WHAT).filter((name) => name !== usual).map((name) => new Option(WHAT[name], STYLE_NAMES[name])));
        style.value = post.styles[network] && post.styles[network] !== usual ? STYLE_NAMES[post.styles[network]] : "";
      }
      if (isChosen) for (const at of copy?.cuts ?? []) places.set(at, [...(places.get(at) ?? []), LABELS[network]]);
    }
    // The counts were made with other settings at the top, so the places move with them.
    const moved = partsOf(withSetting(work.source, "networks", NETWORKS.join(" "))).head.length - (view === "raw" ? partsOf(work.source).head.length : 0);
    editor?.setCuts([...places].map(([at, labels]) => [at - moved, labels.join(", ")]));
  }

  // When it goes online, by the clock of the blyg.

  const zone = () => settings?.timezone ?? "UTC";
  /** The moment for which a post is scheduled, if that is still to come, or null. */
  const waitsUntil = (post) => {
    const time = post && settings ? scheduledFor({ ...post, state: "publish" }, zone()) : null;
    return time > Date.now() ? time : null;
  };
  const isWaiting = (post) => post.state === "publish" && waitsUntil(post) !== null;
  const dayAndTime = (time) => new Date(time).toLocaleString("en-GB", { timeZone: zone(), weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  function showTiming(work, post) {
    $("timing").hidden = !post || !settings;
    if (!post || !settings) return;
    const time = waitsUntil(post);
    // The time at which a post went online says nothing about a change.
    const isOld = time === null && Boolean(library?.posts.find(({ file }) => file === work.file)?.published);
    const isLater = Boolean(post.publishAt) && !isOld;
    $("when").value = isLater ? "later" : "";
    $("time").hidden = !isLater;
    $("time").min = wallTimeAt(Date.now(), zone());
    if (isLater && $("time").value !== post.publishAt) $("time").value = post.publishAt;
    const isElsewhere = wallTimeAt(Date.now(), zone()) !== wallTimeAt(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
    $("when-about").textContent = !isLater ? "" : time === null ? "This time has passed, so it goes online at once." : isElsewhere ? `By the clock of your blyg, ${zone()}.` : "";
  }

  function chooseWhen() {
    if (!$("when").value) return set("publish at", null);
    // Tomorrow at nine, to start from.
    return set("publish at", `${wallTimeAt(Date.now() + 24 * 60 * 60 * 1000, zone()).slice(0, 10)} 09:00`);
  }

  /** On its own, as a new thread, or in one that there is. */
  function showPlace(work, post) {
    const place = $("place");
    place.hidden = !post;
    // Until the posts are read, one can only choose for a new one.
    place.disabled = !library && Boolean(work.file || post?.thread);
    if (!post) return;
    const threads = (library?.posts ?? []).filter((other) => other.kind === "thread" && other.title && other.state !== "withdrawn" && other.file !== work.file);
    let current = null;
    try { current = library?.threadOf(post); } catch { /* it is named wrong, and the preview says how */ }
    const isThread = !post.thread && post.kind === "thread";
    // What is published as one stays one.
    const isFixed = Boolean(library?.posts.find(({ file }) => file === work.file)?.published);
    const inThread = make("optgroup");
    inThread.label = "A note in a thread";
    inThread.append(...threads.map((thread) => new Option(`In “${thread.title}”`, thread.file)));
    place.replaceChildren(...(isFixed && isThread ? [] : [new Option("A note on its own", "note")]), ...(isFixed && !isThread ? [] : [new Option("A thread", "thread")]), ...(threads.length && !(isFixed && isThread) ? [inThread] : []));
    if (post.thread && !current) place.append(new Option(`In “${post.thread}”`, "?"));
    place.value = post.thread ? current?.file ?? "?" : isThread ? "thread" : "note";
  }

  function choosePlace() {
    const { value } = $("place");
    let { source } = now();
    const { head, text } = partsOf(source);
    const title = /^\s*# ?/;
    if (value === "thread" && !title.test(text)) source = `${head}# ${text.trimStart()}`;
    if (value === "note" && title.test(text)) source = head + text.replace(title, "");
    // Without a word about it, a note on a line of its own makes the post a thread, which can quote it.
    const isQuoting = partsOf(source).text.split("\n").some((line) => WHOLE_QUOTE.test(line));
    source = withSetting(source, "kind", value === "note" && isQuoting ? "note" : null);
    source = withSetting(source, "thread", value === "note" || value === "thread" ? null : `"[[${value.slice(0, -3)}]]"`);
    keep(source, { isOutside: true });
    if (value === "thread") editor?.toEnd(1);
  }

  /** A line with a box to tick. */
  function choice(words, isTicked, onChange, about) {
    const box = make("input");
    box.type = "checkbox";
    box.checked = isTicked;
    box.addEventListener("change", () => onChange(box.checked));
    return make("li", null, make("label", null, box, make("span", null, words, ...(about ? [make("span", "small", about)] : []))));
  }

  function field(words, value, onChange, about) {
    const input = make("input");
    input.type = "text";
    input.value = value ?? "";
    input.addEventListener("change", () => onChange(input.value.replace(/\s+/g, " ").trim()));
    return make("li", "field", make("label", null, make("span", null, words, ...(about ? [make("span", "small", about)] : [])), input));
  }

  function showExtras(work, post) {
    // Not while one types there.
    if ($("extras").contains(document.activeElement) && document.activeElement.type === "text") return;
    $("more").hidden = !post || !library;
    if (!post || !library) return;
    const isOnline = Boolean(library.posts.find(({ file }) => file === work.file)?.published);
    const same = (one) => one.normalize("NFC").toLowerCase();
    const hoppers = [...new Map([...library.hoppers, ...post.hoppers].map((name) => [same(name), name])).values()];
    const putIn = (names) => set("hoppers", names.length ? `[${names.map((name) => JSON.stringify(name)).join(", ")}]` : null);
    const has = (name) => post.hoppers.some((one) => same(one) === same(name));
    const list = make("ul");
    if (isOnline) list.append(field("What changed", post.note, (value) => set("note", value ? JSON.stringify(value) : null), "Readers see it beside the new version."));
    if (!post.thread) list.append(choice("Keep at the top of the blyg", post.top, (isTicked) => set("keep at top", isTicked ? "yes" : null)));
    list.append(choice("Pin this version", post.pin.includes("now"), (isTicked) => set("pin", isTicked ? "now" : null), "It then stays online at its own address. This cannot be undone."));
    for (const name of hoppers) list.append(choice(`In the hopper ${name}`, has(name), (isTicked) => putIn(isTicked ? [...post.hoppers, name] : post.hoppers.filter((one) => same(one) !== same(name)))));
    list.append(field("In a new hopper", "", (value) => { if (value && !has(value)) putIn([...post.hoppers, value.replace(/[",[\]]/g, "")]); }, "A list of notes and threads with its own page. Write its name."));
    list.append(field("Language", post.language, (value) => set("language", value || null), `If it is not the usual one of your blyg: a code, such as en or bg.`));
    list.append(field("Topics", post.topics.join(" "), (value) => set("topics", value || null), "Addresses of concepts, for the metadata."));
    list.append(field("Responds to", post.answers, (value) => set("answers", value || null), "The address of a page."));
    const ends = make("p");
    if (work.file && isChanged(work)) ends.append(sure("Undo all changes", "What you changed here is lost.", "Yes, undo them", () => {
      const post = library.posts.find(({ file }) => file === work.file);
      if (post) turnTo(workOn(post));
    }), " ");
    if (isOnline) ends.append(sure("Withdraw from the blyg", "Its text goes offline, and its page says that it was withdrawn.", "Yes, withdraw it", () => start("withdrawn")));
    $("extras").replaceChildren(list, ends);
  }

  /** A button that asks once more. */
  function sure(words, question, yes, action) {
    const first = button(words, () => {
      const no = button("No", () => { asked.replaceWith(first); first.focus(); });
      const asked = make("span", null, `${question} `, button(yes, action), " ", no);
      first.replaceWith(asked);
      no.focus();
    });
    return first;
  }

  /** "Referenced in 2 notes", which opens the list of them: they change with this one, or lead to it. */
  function referencesLine(from) {
    const counted = ["fragment", "thread"].map((kind) => [kind === "thread" ? "thread" : "note", from.filter((post) => post.kind === kind).length])
      .filter(([, many]) => many).map(([word, many]) => `${many} ${word}${many === 1 ? "" : "s"}`).join(" and ");
    const list = make("details", "refs", make("summary", null, `Referenced in ${counted}`), make("ul", null, ...from.map((post) => (
      make("li", null, button(post.caption ?? post.name, () => open(post)), make("span", "small", `${post.kind === "thread" ? "Thread" : "Note"}, ${post.published ? dayOf(post) : "draft"}`))))));
    list.open = isReferencesOpen;
    list.addEventListener("toggle", () => { isReferencesOpen = list.open; });
    return list;
  }
  let isReferencesOpen = false;

  function showAbout(work, state) {
    $("about").replaceChildren();
    // Always a line, so that the text does not move when one begins to write.
    if (!work.file) {
      const away = sure("Delete", "It is only in this browser. Delete it for good?", "Yes, delete it", () => throwAway(now().key));
      if (!isChanged(work) || isLocked(state)) away.style.visibility = "hidden";
      $("about").append(`A new ${wordFor(work)}. `, away);
    }
    const gaps = gapsOf(partsOf(work.source).text);
    if (gaps.count && !isLocked(state)) $("about").append(" ", ...gapsLine(gaps));
    if (!work.file || !library) return;
    const post = library.posts.find(({ file }) => file === work.file);
    const waits = post && isWaiting(post) ? `${post.published ? "A change goes" : "It goes"} online on ${dayAndTime(waitsUntil(post))}. ` : "";
    $("about").append(post?.published ? "Online. " : waits ? "" : "A draft. ", waits, isChanged(work) ? "Your changes are not sent yet." : "");
    if (post && !post.published && [null, "draft"].includes(post.state) && !state.sending) $("about").append(" ", sure("Delete the draft", "Delete it?", "Yes, delete it", () => start(null)));
    const from = post ? library.referencesTo(post) : [];
    if (from.length) $("about").append(referencesLine(from));
    if (post && post.sha !== work.base && state.sending?.key !== work.key) {
      const theirs = partsOf(post.source.replace(/\r\n?/g, "\n"));
      $("about").append(" It was changed elsewhere since you opened it. ",
        button("Take the newer text", () => turnTo(workOn(post))), " ",
        button("Keep mine", () => turnTo({ ...workOn(post), source: theirs.head + partsOf(work.source).text })));
    }
  }

  // The lists go through all posts, so they wait until one stops typing.
  let lists = null;
  function showLists() {
    clearTimeout(lists);
    lists = null;
    if (!editor) return;
    if (library) showShelf();
    showUnsent();
  }

  function show({ isTyping = false } = {}) {
    showState();
    onChange();
    if (!editor) return;
    const state = read();
    const work = now();
    const { post, problem } = understood(work);
    clearTimeout(lists);
    if (isTyping) lists = setTimeout(showLists, 400);
    else showLists();
    $("new").hidden = !isChanged(work);
    for (const name of ["live", "raw", "preview"]) $(name).setAttribute("aria-pressed", view === name);
    $("editor").hidden = $("tools").hidden = view === "preview";
    $("tools").classList.toggle("unwanted", settings?.writing_toolbar === false);
    $("shown").hidden = view !== "preview";
    showAbout(work, state);
    showPlace(work, post);
    showNetworks(work, post);
    showTiming(work, post);
    showExtras(work, post);
    if (view === "preview" && library) showPreview(post, problem);
    editor?.lock(isLocked(state));
    // A new post can be sent before the others are read.
    const isFilling = state.filling?.file === work.key;
    const isBusy = Boolean(state.sending) || isFilling || (!library && Boolean(work.file));
    $("draft").hidden = Boolean(library?.posts.find(({ file }) => file === work.file)?.published);
    const saved = library?.posts.find(({ file }) => file === work.file);
    // A scheduled post can go back to being a draft.
    $("draft").disabled = isBusy || !(isChanged(work) || (saved && isWaiting(saved)));
    const hasGap = openGaps() > 0;
    const { sending } = state;
    /** What keeps one from publishing, or nothing. */
    const obstacle = isFilling ? "Claude is filling the gap."
      : sending ? (sending.key === work.key ? "It is being saved." : `Your other ${sending.word ?? "text"} is being ${sending.post.source === null ? "deleted" : "saved"}. This one can follow in a moment.`)
      : !library && work.file ? "Your notes and threads are being read."
      : !hasText(work) ? "There is no text yet."
      : hasGap && state.filling ? `Claude is filling a gap in another ${state.filling.word ?? "text"}.`
      : state.watching.some(({ file }) => file === work.file) ? "It is going online. You can publish a change after that."
      : !hasGap && work.file && !isChanged(work) && post?.state === "publish" ? (waitsUntil(post) === null ? "This is how it is online, without a change." : "It is scheduled already, without a change.")
      : "";
    $("publish").disabled = Boolean(obstacle);
    $("obstacle").textContent = obstacle;
    $("publish").querySelector("span").textContent = isFilling ? "Filling the gap…" : hasGap ? "Fill the gap" : `${waitsUntil(post) === null ? "Publish" : "Schedule"}${$("draft").hidden ? " the change" : ""}`;
    // What comes next says itself what it waits for.
    $("next").disabled = !hasText(work);
    for (const element of $("note").querySelectorAll("fieldset input, fieldset select, #extras :is(input, button), .tools button")) element.disabled = isLocked(state);
    if (isLocked(state)) $("place").disabled = true;
  }

  /** As on the blyg: the words of a shown note get a line, and the links in it keep their own. */
  function markShownWords(box) {
    const SHOWN = "blockquote.blyg-transclusion:not([data-blyg-origin], .blyg-partial)";
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (text.data.trim() && text.parentElement.closest("blockquote")?.matches(SHOWN) && !text.parentElement.closest("a, pre, math, .ai-label")) found.push(text);
    }
    for (const text of found) {
      const words = make("span", "shown-words");
      text.replaceWith(words);
      words.append(text);
    }
  }

  function showPreview(post, problem) {
    const box = make("div", "item-content");
    try {
      if (!post) throw new Error(problem);
      box.append(library.show(post));
      for (const passage of box.querySelectorAll(".blyg-tk-gen")) passage.prepend(make("p", "ai-label", "Written with AI"));
      markShownWords(box);
    } catch (error) {
      box.replaceChildren(make("p", "problem", `${error.message}.`.replace(/([.?!”])\.$/, "$1")));
    }
    $("shown").replaceChildren(make("article", post?.kind === "thread" ? "thread" : "fragment", box));
  }

  // The posts that can be opened.

  const captionFor = (work) => (library ? library.captionOf(partsOf(work.source).text) : partsOf(work.source).text.replace(/[#*_>![\]]/g, "").trim().slice(0, 60)) || "Without text";

  const row = (words, about, action, remove, id) => {
    const name = button(words, action);
    name.className = "name";
    const entry = make("li", null, make("div", null, name, make("span", "small", about)));
    if (remove) {
      const away = sure("Delete", "Delete it?", "Yes", remove);
      away.setAttribute("aria-label", `Delete ${words}`);
      entry.append(make("span", "quiet", away));
      entry.dataset.id = id;
    }
    return entry;
  };
  const heading = (words, list) => (list.length ? [make("li", "part", words)] : []);

  /** What is not online yet: on its way in this browser, waiting for its time, or a draft. */
  function pending(isWanted = () => true) {
    const doomed = new Set(read().doomed.map(({ file }) => file));
    /** How to delete a draft, if it is one that can be deleted. */
    const removal = (post) => (post && !post.published && !isWaiting(post) && [null, "draft"].includes(post.state) ? () => doom(post) : null);
    const gone = (words) => make("li", null, make("div", "small", words, make("span", "small", "Being deleted")));
    const begun = read().works.filter((work) => isChanged(work) && isWanted(work.source, work));
    const keys = new Set(begun.map(({ key }) => key));
    const posts = (library?.posts ?? []).filter((post) => post.state !== "withdrawn" && !keys.has(post.file) && isWanted(`${post.source} ${post.file}`, post));
    const scheduled = posts.filter(isWaiting).sort((a, b) => waitsUntil(a) - waitsUntil(b));
    const others = posts.filter((post) => !isWaiting(post));
    const drafts = others.filter(({ published }) => !published);
    return {
      drafts: {
        list: [
          ...heading("Not finished", begun),
          ...begun.map((work) => (doomed.has(work.file) ? gone(captionFor(work)) : row(captionFor(work), "Not sent yet", () => { turnTo(work); goWriting(); },
            work.file ? removal(library?.posts.find(({ file }) => file === work.file)) : () => throwAway(work.key), work.file ?? work.key))),
          ...heading("Drafts", drafts),
          ...drafts.slice(0, MOST_LISTED).map((post) => (doomed.has(post.file) ? gone(post.caption ?? post.name) : row(post.caption ?? post.name, post.problem ? "It has a problem" : "Draft", () => open(post), removal(post), post.file))),
        ],
        count: begun.length + drafts.length, state: JSON.stringify([begun, drafts.map(({ sha }) => sha), [...doomed]]),
      },
      scheduled: {
        list: [
          ...heading("Scheduled", scheduled),
          ...scheduled.map((post) => row(post.caption ?? post.name, `${post.published ? "A change, on" : "On"} ${dayAndTime(waitsUntil(post))}`, () => open(post))),
        ],
        count: scheduled.length, state: JSON.stringify(scheduled.map(({ sha }) => sha)),
      },
      online: others.filter(({ published }) => published),
    };
  }
  /** The same while one writes, without the text that is open. */
  const besides = () => {
    const work = now();
    return pending((_, { key, file }) => (key ? key !== work.key : file !== work.file));
  };
  const LISTS = { drafts: "Drafts", scheduled: "Scheduled" };
  /** How many there are of each, and the list that is open. */
  function showUnsent() {
    const unsent = besides();
    for (const [name, words] of Object.entries(LISTS)) {
      $(name).hidden = !unsent[name].count;
      $(name).textContent = `${words} (${unsent[name].count})`;
    }
    const shown = $("panel").querySelector(".unsent");
    if (!shown) return;
    const { list, count, state } = unsent[shown.dataset.name];
    // Only when something changed, because a question may be open there.
    if (shown.dataset.state === state) return;
    if (!count) return closePanel();
    shown.dataset.state = state;
    // A question that is open stays open.
    const asked = [...shown.querySelectorAll("li[data-id]")].filter((entry) => entry.querySelectorAll(".quiet button").length > 1).map((entry) => entry.dataset.id);
    shown.replaceChildren(...list);
    for (const entry of list) if (asked.includes(entry.dataset.id)) entry.querySelector(".quiet button").click();
  }
  function openList(name) {
    if ($("panel").querySelector(".unsent")?.dataset.name === name) return closePanel();
    const list = make("ul", "rows unsent");
    list.dataset.name = name;
    openPanel(list);
    return showUnsent();
  }

  function showShelf() {
    $("shelf").hidden = false;
    const wanted = $("search").value.trim().toLowerCase();
    const { scheduled, drafts, online } = pending((text) => !wanted || text.toLowerCase().includes(wanted));
    $("found").replaceChildren(...scheduled.list, ...drafts.list,
      ...heading("Online", online),
      ...online.slice(0, MOST_LISTED).map((post) => row(post.caption ?? post.name, `${post.kind === "thread" ? "Thread" : "Note"}, ${new Date(post.published.created).toLocaleDateString("en-GB", { dateStyle: "medium" })}`, () => open(post))),
    );
    if (!$("found").children.length) $("found").append(make("li", null, "Nothing found."));
  }

  // Links, quotes and pictures.

  function closePanel() {
    $("panel").hidden = true;
    $("panel").replaceChildren();
  }
  function openPanel(...content) {
    $("panel").replaceChildren(...content, make("p", null, button("Cancel", () => { closePanel(); editor.focus(); })));
    $("panel").hidden = false;
  }

  /** What a button does, or its keys. */
  async function use(name) {
    const ask = { link: askLink, picture: askPicture }[name];
    if (!ask) return editor.run(name);
    if (!library) openPanel(make("p", "small", "Opening your notes and threads…"));
    return await prepare() ? ask() : closePanel();
  }
  /** Ctrl+U goes straight to the files. */
  async function chooseFile() {
    await use("picture");
    const choose = $("panel").querySelector("input[type=file]");
    choose?.addEventListener("cancel", () => {
      // What was used before can still be chosen here.
      const held = $("panel").querySelector(".thumbnails button");
      if (held) return held.focus();
      closePanel();
      return editor.focus();
    });
    choose?.click();
  }
  /** The same keys when the cursor is not in the text, where the editor knows them. */
  function onKeys(event) {
    const isTyping = event.target.closest?.(".cm-editor, textarea, input:not([type=checkbox])");
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented || isTyping || !editor || $("editor").offsetParent === null) return;
    // On a Cyrillic keyboard the key has another letter, but the same number.
    const letter = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : String.fromCharCode(event.keyCode).toLowerCase();
    const action = { z: () => editor.run(event.shiftKey ? "redo" : "undo"), y: () => editor.run("redo"), u: chooseFile, k: () => use("link") }[letter];
    if (!action) return;
    event.preventDefault();
    if (!isLocked()) action();
  }

  const canLinkTo = () => {
    const { file } = now();
    return (post) => post.caption && post.state !== "withdrawn" && post.file !== file;
  };

  const dayOf = ({ published }) => (published ? new Date(published.created).toLocaleDateString("en-GB", { dateStyle: "medium" }) : "Draft");
  function threadOf(post) {
    try { return library.threadOf(post); } catch { return null; /* it is named wrong */ }
  }
  /** What is offered while one types in the text: threads after `[[`, notes after `((`, and both after `![[`, as in Obsidian. */
  async function suggest({ sign, words }) {
    if (!library && !await prepare()) return [];
    const wanted = { "[[": "thread", "((": "fragment" }[sign];
    const isPossible = canLinkTo();
    return search(library.posts, words, { most: MOST_SUGGESTED, isWanted: (post) => (!wanted || post.kind === wanted) && isPossible(post) }).map((post) => {
      const { shown, places } = excerpt(post.kind === "thread" && post.title ? post.title : post.words, words, 130);
      const title = post.kind === "thread" ? null : threadOf(post)?.title;
      return { name: post.name, label: shown, places, detail: [title, dayOf(post)].filter(Boolean).join(" · ") };
    });
  }

  /** How a post looks in the text: a note that is shown with all its words, others with their title. */
  function shownFor(name, isShown) {
    const post = library?.named(name);
    const text = post && isShown ? library.textOf(name) : null;
    if (text !== null) return { words: text, className: "ed-own" };
    return { words: post?.caption ?? found(name)?.source ?? name, className: isShown ? "ed-quoted" : post ? "ed-own" : "ed-link" };
  }

  /** One place for both kinds of links: an address, or some words of one's own post. */
  function askLink() {
    const input = make("input");
    input.type = "text";
    input.setAttribute("aria-label", "Address, or words of one of your notes or threads");
    input.placeholder = "Address, or words to find";
    input.autocapitalize = "off";
    const results = make("ul", "rows");
    const done = (action) => { closePanel(); action(); };
    const isNote = Boolean(understood(now()).post?.thread);
    let address = null;
    const add = button("Add link", () => done(() => editor.link(address)));
    add.classList.add("main");
    function list() {
      const words = input.value.trim();
      address = /^(?:https?:\/\/|mailto:)\S+$/i.test(words) ? words : /^[^\s/@]+\.[a-z]{2,}(?:\/\S*)?$/i.test(words) ? `https://${words}` : null;
      add.disabled = !address;
      if (address) return results.replaceChildren();
      const posts = search(library.posts, words, { most: 8, isWanted: canLinkTo() });
      results.replaceChildren(...posts.map((post) => make("li", null, make("span", null, post.caption), make("span", "pair",
        button("Link", () => done(() => { const chosen = editor.chosen().replace(/\s+/g, " ").trim(); editor.insert(`[[${post.name}${chosen ? `|${chosen}` : ""}]]`); })),
        // Only threads quote posts, but each post can show a note.
        ...(isNote && post.kind === "thread" ? [] : [button("Quote", () => done(() => editor.insertBlock(`![[${post.name}]]`)))])))));
      return undefined;
    }
    input.addEventListener("input", list);
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      // Without a word, the list has just any posts.
      if (address) add.click();
      else if (input.value.trim()) results.querySelector("button")?.click();
    });
    openPanel(input, results);
    // Right below the field, so that the list of posts doesn't push them away.
    const ends = $("panel").lastElementChild;
    ends.className = "confirm";
    ends.prepend(add, " ");
    input.after(ends);
    list();
    input.focus();
  }

  const slug = (words) => (words.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).slice(0, 6).join("-").slice(0, 60);
  const markFor = (name, words) => `![${words.replace(/[\\[\]]/g, " ").replace(/\s+/g, " ").trim()}](../pictures/${encodeURI(name).replaceAll("(", "%28").replaceAll(")", "%29")})`;

  function askPicture() {
    const choose = make("input");
    choose.type = "file";
    choose.accept = "image/*";
    choose.hidden = true;
    choose.addEventListener("change", () => { if (choose.files[0]) takePicture(choose.files[0]); });
    const held = [...library.pictures.keys()].filter((name) => /\.(?:jpe?g|png|gif|webp)$/i.test(name)).slice(-12).reverse();
    const shelf = make("p", "thumbnails", ...held.map((name) => {
      const one = button("", () => describe({ name, address: library.pictureAt(name) }));
      one.setAttribute("aria-label", name);
      const picture = make("img");
      library.pictureAt(name).then((address) => { picture.src = address; }, () => {});
      one.append(picture);
      return one;
    }));
    openPanel(make("p", null, button("Choose a picture", () => choose.click()), choose), ...(held.length ? [make("p", "small", "Or one that you have used:"), shelf] : []));
  }

  async function takePicture(file) {
    openPanel(make("p", null, "Making the picture ready…"));
    try {
      const { type, data, sha256 } = await smallEnough(file);
      if (!localStorage.getItem(PICTURE + sha256)) localStorage.setItem(PICTURE + sha256, JSON.stringify({ type, data, parts: [], at: 0 }));
      upload(sha256).catch(() => {}); // tried again with the post
      describe({ type, sha256, address: URL.createObjectURL(file), called: file.name.replace(/\.\w+$/, "") });
    } catch (error) {
      openPanel(make("p", "problem", error.name === "QuotaExceededError" ? "This browser has no room for more pictures until the others are sent." : error.message));
    }
  }

  function describe({ name, type, sha256, address, called }) {
    const picture = make("img", "ed-picture");
    picture.alt = "";
    Promise.resolve(address).then((at) => { picture.src = at; }, () => {});
    const words = make("input");
    words.type = "text";
    words.setAttribute("aria-label", "What does the picture show?");
    const add = () => {
      let place = name;
      if (!place) {
        const { pictures } = read();
        const stem = slug(words.value) || slug(called) || "picture";
        for (let number = 1; !place; number++) {
          const free = `${stem}${number > 1 ? `-${number}` : ""}.${type}`;
          if (!library.pictures.has(free) && (!pictures[free] || pictures[free] === sha256)) place = free;
        }
        change({ pictures: { ...pictures, [place]: sha256 } });
      }
      closePanel();
      editor.insertBlock(markFor(place, words.value));
    };
    words.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      add();
    });
    openPanel(picture, make("p", null, "What does the picture show?"), words, make("p", "small", "For people who can’t see it."), make("p", null, button("Put it in", add)));
    words.focus();
  }

  /** Sends the parts of a picture that are not at GitHub yet, and gives their runs. */
  const upload = (hash) => navigator.locks.request(PICTURE + hash, async () => {
    const held = () => JSON.parse(localStorage.getItem(PICTURE + hash));
    if (Date.now() - held().at > PARTS_LAST) localStorage.setItem(PICTURE + hash, JSON.stringify({ ...held(), parts: [], at: Date.now() }));
    const { data } = held();
    for (let number = held().parts.length; number * LONGEST < data.length; number++) {
      const run = await startWorkflow("write", { part: data.slice(number * LONGEST, (number + 1) * LONGEST) });
      localStorage.setItem(PICTURE + hash, JSON.stringify({ ...held(), parts: [...held().parts, String(run)] }));
    }
    return held().parts;
  });

  /** How something ended, with what one can do about it. */
  const outcome = (told, onRead) => [told.words, " ",
    ...(told.page ? [link(told.page, "Open it"), " "] : []), ...(told.run ? [link(`https://github.com/${repository}/actions/runs/${told.run}`, "See why"), " "] : []),
    ...(told.needsToken ? [link(`https://github.com/${repository}/settings/secrets/actions/new`, "Add it on GitHub"), " "] : []),
    ...(told.isUnapproved ? [button("Approve it without the passkey", () => askLine().catch(fail)), " "] : []), button("OK", onRead)];

  /** Above the page, because one may read on while the post is on its way. */
  let ticking = null;
  function showState() {
    const { sending, filling, watching, news, told } = read();
    $("sent").replaceChildren();
    clearInterval(ticking);
    if (filling) {
      const time = make("span");
      const tick = () => { const seconds = Math.max(0, Math.floor((Date.now() - filling.since) / 1000)); time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; };
      tick();
      ticking = setInterval(tick, 1000);
      $("sent").append(`Your ${filling.word} is saved as a draft. Claude is filling the gap, which takes a few minutes: `, time, sending || told ? ". " : ".");
    }
    if (sending?.isToFill) $("sent").append(`Saving your ${sending.word} as a draft. Then Claude fills the gap.`);
    else if (sending) $("sent").append(sending.post.source === null ? "Deleting your draft. This takes about half a minute." : sending.post.pictures.length ? `Saving your ${sending.word ?? "text"} and its pictures. This takes a minute or two.` : `Saving your ${sending.word ?? "text"}. This takes about half a minute.`);
    else if (told) $("sent").append(...outcome(told, () => change({ told: null })));
    const own = (...parts) => $("sent").append($("sent").hasChildNodes() ? make("br") : "", ...parts);
    if (watching.length) own(watching.length === 1 ? `Your ${watching[0].word} is saved and goes online. This takes a few minutes.` : `${watching.length} texts are saved and go online. This takes a few minutes.`);
    for (const one of news) own(...outcome(one, () => change({ news: read().news.filter(({ id }) => id !== one.id) })));
  }

  /** The run of Publish that the Write workflow started. */
  async function publishRun(run) {
    const { created_at: since } = await github(`actions/runs/${run}`);
    const { workflow_runs: [found] } = await github(`actions/workflows/publish.yml/runs?event=workflow_dispatch&per_page=1&created=${encodeURIComponent(`>=${since}`)}`);
    return found?.id;
  }

  const goesOnline = (time) => `It goes online on ${dayAndTime(time)}.`;
  /** Whether Publish had something to say about this note or thread, and where it is now. */
  async function published(file, word) {
    const { posts } = await github("contents/data/published.json", { raw: true });
    const entry = posts.find((post) => post.file === file);
    if (entry?.problem) return { words: `Your ${word} is saved, but it is not online: ${entry.problem}.` };
    if (entry?.scheduled) return { words: `Your ${word} is saved. ${goesOnline(Date.parse(entry.scheduled))}` };
    if (entry?.state === "withdrawn") return { words: `Your ${word} is withdrawn.` };
    return { words: `Your ${word} is online.`, ...(entry?.id && { page: new URL(`../t/${entry.id}/`, location.href).href }) };
  }

  /** What is saved is no longer needed here, except what was written since. */
  function withoutSent({ key, post }) {
    const { works, pictures, current, networks } = read();
    for (const { name, sha256 } of post.pictures) {
      localStorage.removeItem(PICTURE + sha256);
      delete pictures[name];
    }
    const others = works.filter((work) => work.key !== key);
    if (current !== key) return { works: others, pictures };
    const next = blank(networks);
    return { works: [next, ...others], current: next.key, pictures };
  }

  /** What was never sent is only here. */
  function throwAway(key) {
    const isOpen = now().key === key;
    change(withoutSent({ key, post: { pictures: [] } }));
    if (!isOpen) return;
    if (view === "preview") view = "live";
    closePanel();
    fillEditor();
  }

  /** Drafts are deleted one after another, while one goes on. */
  function doom({ file, sha }) {
    const { works, doomed } = read();
    const key = works.find((work) => work.file === file)?.key ?? file;
    change({ doomed: [...doomed, { key, file, base: sha, source: "" }] });
    deleteNext();
  }
  async function deleteNext() {
    const { sending, doomed: [work] } = read();
    if (sending || !work) return;
    await start(null, work);
    // It could not be sent, and the page says why.
    if (!read().sending) change({ doomed: [] });
  }

  async function carryOut(sending) {
    const { post, approval, word = "text" } = sending;
    let { run, isSaved } = sending;
    const isRemoval = post.source === null;
    const isDraft = /^state[ \t]*: draft$/m.test(partsOf(post.source ?? "").head.replace(/\r/g, ""));
    if (!isSaved) {
      if (!run) {
        const pictures = [];
        for (const { name, sha256 } of post.pictures) pictures.push({ name, sha256, parts: await upload(sha256) });
        for (const { name, sha256, parts } of pictures) {
          for (const part of parts) {
            if (await outcomeOf(part) === "success") continue;
            localStorage.setItem(PICTURE + sha256, JSON.stringify({ ...JSON.parse(localStorage.getItem(PICTURE + sha256)), parts: [] }));
            return { told: { words: `Your ${word} was not saved, because the picture ${name} did not arrive. It is still here, so you can send it again.`, run: part } };
          }
        }
        run = await startWorkflow("write", { post: JSON.stringify({ ...post, pictures }), approval });
        change({ sending: { ...sending, run } });
      }
      if (await outcomeOf(run) !== "success") return { told: { words: isRemoval ? "Your draft was not deleted." : `Your ${word} was not saved. It is still here.`, run } };
      const isOpen = now().key === sending.key;
      change({ ...withoutSent(sending), sending: { ...sending, run, isSaved: true } });
      if (library) await openPosts();
      // Another text that is open stays as it is, with its cursor.
      const draft = sending.isToFill && library?.posts.find(({ file }) => file === post.file);
      if (draft) {
        change({ filling: { file: post.file, word, since: Date.now() } });
        if (isOpen) turnTo(workOn(draft));
        fill();
        return { told: null };
      }
      if (isOpen) fillEditor();
      else show();
    }
    if (isRemoval) return { told: { words: "Your draft is deleted." } };
    if (isDraft) return { told: { words: `Your ${word} is saved as a draft.` } };
    const time = waitsUntil(parsePost(null, post.source, []));
    if (time !== null) return { told: { words: `Your ${word} is saved. ${goesOnline(time)}` } };
    return { told: null, saved: { run, file: post.file, word } };
  }

  /** Waits until a saved post is online, and gives what to say then. */
  async function whenOnline({ run, file, word }) {
    let publishing = await publishRun(run);
    for (let tries = 0; publishing; tries++) {
      const conclusion = await outcomeOf(publishing);
      if (conclusion === "success") {
        const told = await published(file, word);
        if (library) await openPosts();
        return told;
      }
      // Only one run can wait on GitHub: a newer one, such as the regular check, takes its place.
      if (conclusion !== "cancelled" || tries === most) return { words: `Your ${word} is saved, but publishing had a problem.`, run: publishing };
      publishing = await startWorkflow("publish", {});
    }
    return { words: `Your ${word} is saved. It should be online in a few minutes.` };
  }

  /** Follows what is saved until it is online, one after another and in one tab only. The next text can be sent meanwhile. */
  const watch = () => navigator.locks.request(`${NOTE}:watch`, async () => {
    for (let [first] = read().watching; first && hasKey(); [first] = read().watching) {
      let said;
      try {
        said = await whenOnline(first);
      } catch (error) {
        if (error.status === 401 || !error.status) return fail(error);
        said = { words: `Your ${first.word} is saved, but it is not known whether it is online.` };
      }
      const { watching, news } = read();
      change({ watching: watching.filter(({ run }) => run !== first.run), news: [...news, { ...said, id: first.run }] });
    }
    return undefined;
  });

  /** Why Claude did not fill a gap, as the workflow wrote it down. */
  async function reasonOf(run) {
    const { run: last, reason } = await github("contents/data/filling.json", { raw: true }).catch(() => ({}));
    return `The gap is not filled.${reason && last === String(run) ? ` ${reason}${/[.!?]$/.test(reason) ? "" : "."}` : ""}`;
  }

  /** Waits until Claude has filled the gaps of a draft, in one tab only, and takes the new text. */
  const fill = () => navigator.locks.request(`${NOTE}:fill`, async () => {
    const { filling } = read();
    if (!filling || !hasKey()) return;
    const { file, word } = filling;
    let told;
    try {
      let { run } = filling;
      if (!run) {
        run = await startWorkflow("fill", { file });
        change({ filling: { ...filling, run } });
      }
      const isDone = await outcomeOf(run) === "success";
      // It may have filled one gap and not the next.
      if (await prepare()) await openPosts();
      if (isDone) told = { words: `The gap is filled. Read the text before you publish your ${word}.` };
      else {
        const { jobs } = await github(`actions/runs/${run}/jobs`);
        const hasNoToken = jobs.some(({ steps }) => steps?.some(({ name, conclusion }) => name === "Look for the token" && conclusion === "failure"));
        told = hasNoToken
          ? { words: "The gap is not filled, because GitHub has no token for your Claude plan yet. In a terminal, “claude setup-token” gives one. Save it under the name CLAUDE_CODE_OAUTH_TOKEN.", needsToken: true }
          : { words: await reasonOf(run), run };
      }
    } catch (error) {
      if (error.status === 401 || !error.status) return fail(error);
      told = { words: `The gap is not filled. ${error.status === 404 ? `${repository} has no workflow “fill.yml” yet.` : error.status === 403 ? "The key may not start workflows. On GitHub, set its permission Actions to “Read and write”." : `${error.message}.`}` };
    }
    change({ filling: null, told });
    const post = library?.posts.find((one) => one.file === file);
    const { works, current } = read();
    if (post && current === file) turnTo(workOn(post));
    // Opened again later, it comes from GitHub.
    else change({ works: works.filter(({ key }) => key !== file) });
  });

  /** In one tab only. Without a connection, the post waits until the page is opened again. */
  const send = () => navigator.locks.request(`${NOTE}:work`, async () => {
    const { sending } = read();
    if (!hasKey()) return;
    if (!sending) return void deleteNext();
    const isRemoval = sending.post.source === null;
    const word = isRemoval ? "draft" : sending.word ?? "text";
    try {
      const { told, saved } = await carryOut(sending);
      const { doomed, watching } = read();
      // After a failure the others stay, too.
      change({ told, sending: null, watching: saved ? [...watching, saved] : watching, doomed: !isRemoval ? doomed : told.run ? [] : doomed.filter(({ file }) => file !== sending.post.file) });
    } catch (error) {
      if (error.status === 401 || !error.status) return fail(error);
      change({ sending: null, doomed: [], told: { words: read().sending?.isSaved ? `Your ${word} is saved, but it is not known whether it is online.` : {
        403: `The key may not start workflows, so your ${word} was not sent. On GitHub, set its permission Actions to “Read and write”.`,
        404: `${repository} has no workflow “write.yml” yet, so your ${word} was not sent.`,
        422: `Your ${word} was not sent, because “write.yml” in ${repository} is an older one. Copy the new one from the template of blygoth.`,
      }[error.status] ?? `Your ${word} was not sent: ${error.message}.` } });
    }
    watch();
    deleteNext();
  });

  /** Sends what is written, with this state; null deletes the draft, or the one `chosen` in the list. */
  async function start(state, chosen = null, { isToFill = false } = {}) {
    const { sending, pictures } = read();
    const work = chosen ?? now();
    const isRemoval = state === null;
    if (sending || !(isRemoval || hasText(work))) return;
    const parts = partsOf(work.source);
    // A thread can go without a title, but then it has no empty one.
    let source = isRemoval ? null : withSetting(parts.head + parts.text.replace(/^\s*#[ \t]*(?:\n\s*|$)/, ""), "state", state);
    // A time that has passed means nothing any more.
    const written = isRemoval ? null : understood({ ...work, source }).post;
    if (written?.publishAt && waitsUntil(written) === null) source = withSetting(source, "publish at", null);
    const tell = (words) => { change({ told: { words } }); closeSheet(); };
    // A connection that breaks here is no reason to stop: the post is kept and sent again.
    await renew().catch(() => {});
    if (mistake) return tell(`Nothing was sent, because ${mistake}. Please repair it on GitHub first. “History” there shows how it was.`);
    if (state === "publish") {
      // Better now than after some minutes.
      try {
        if (!await prepare()) return;
        const post = library.read(source, work.file);
        library.show(post);
        library.checkLinks(post);
      } catch (error) {
        if (error.name !== "PostError") throw error;
        return tell(`This cannot be published yet. ${error.message}.`);
      }
    }
    const at = new Date();
    const post = {
      file: work.file ?? `${nameFor(at)}.md`, base: work.base, source: !isRemoval && work.hasReturns ? source.replaceAll("\n", "\r\n") : source, at: at.toISOString(),
      pictures: isRemoval ? [] : Object.entries(pictures).filter(([name]) => source.includes(encodeURI(name).replaceAll("(", "%28")) || source.includes(name)).map(([name, sha256]) => ({ name, sha256 })),
    };
    if (JSON.stringify(post).length > LONGEST) return tell("This is too long to send from here. Please write it on GitHub or in Obsidian.");
    let approval;
    try {
      approval = await approve(post, settings);
    } catch (error) {
      if (error.name !== "NotAllowedError") return tell(`Nothing was sent: ${error.message}`);
      change({ told: { words: "Nothing was sent, because this device is not approved yet. If the passkey is not found, there is another way.", isUnapproved: true } });
      return closeSheet();
    }
    // What went well needs no answer.
    change({ told: null, news: read().news.filter(({ page }) => !page), sending: { key: work.key, post, approval, word: wordFor({ ...work, source: source ?? work.source }), isToFill } });
    if (!chosen && !isToFill) leave();
    send();
    return undefined;
  }

  /** Publish says which ones; before its first run, all are shown. */
  async function readNetworks() {
    try {
      offered = (await github("contents/data/networks.json", { raw: true })).connected;
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }

  async function openPosts() {
    const { openLibrary } = await import("./library.js");
    library = await openLibrary({ github, textsTogether, origin: settings.origin, found, fresh });
  }

  /** The part for the text. It needs nothing from GitHub. */
  let opening = null;
  const openEditor = () => (opening ??= (async () => {
    // Both at once: the second would only be asked for when the first is there.
    const [{ createEditor }] = await Promise.all([import("./editor.js"), import("./codemirror.js")]);
    editor = createEditor({
      parent: $("editor"), nonce: "editor", onChange: onText, onLink: () => use("link"), onChoose: chooseFile, onPicture: async (file) => { if (await prepare()) takePicture(file); },
      addressOf: async (name) => (await prepare() ? library.pictureAt(name) : null), shownFor, suggest,
    });
    $("opening").hidden = true;
    $("note").hidden = false;
    fillEditor();
  })());

  let mistake = null;
  async function readSettings() {
    const withEditor = settings?.writing_key ? openEditor() : null;
    [settings] = await Promise.all([github("contents/settings.json", { raw: true }).catch((error) => {
      if (error instanceof SyntaxError) mistake = "settings.json cannot be read, perhaps because a comma or a quote is missing";
      throw error;
    }), readNetworks()]);
    mistake = mistakeIn(settings);
    settings.origin = new URL("../", location.href).href;
    localStorage.setItem(KNOWN, JSON.stringify({ settings, offered }));
    const { writing_key: isReady } = settings;
    $("passkey").hidden = Boolean(isReady);
    $("own-message").textContent = isReady ? "" : "To write and change your notes and threads here, first tap Write and prepare it.";
    if (!isReady) {
      $("opening").hidden = $("note").hidden = true;
      return;
    }
    const isFirst = !library;
    await Promise.all([withEditor ?? openEditor(), openPosts()]);
    $("note").hidden = !$("unapproved").hidden;
    // The names of posts can be shown now.
    if (isFirst) editor.refresh();
    show();
  }

  // A browser without the passkey: its own key goes beside the others, which
  // only somebody who is signed in on GitHub can do.
  async function askLine() {
    if (!await prepare()) return;
    let known = await knownDevice();
    if (!known || known.approval) known = await keepDevice(await makeDevice());
    const keys = [...new Set([...keysOf(settings), known.device])];
    const text = await github("contents/settings.json", { raw: true, as: "text" });
    const changed = text.replace(WRITING_KEY, () => `"writing_key": ${JSON.stringify(keys)}`);
    // The whole file, because in the editor it is hard to see where a long line ends.
    if (JSON.stringify(JSON.parse(changed)) !== JSON.stringify({ ...JSON.parse(text), writing_key: keys })) throw new Error("settings.json could not be changed");
    $("own-settings").textContent = changed;
    $("copy-own-settings").textContent = "Copy";
    $("unapproved-problem").textContent = "";
    change({ told: null });
    $("unapproved").hidden = false;
    $("note").hidden = true;
    goWriting();
  }
  const closeLine = () => { $("unapproved").hidden = true; $("note").hidden = false; };
  $("copy-own-settings").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("own-settings").textContent);
    $("copy-own-settings").textContent = "Copied";
  });
  $("own-settings-later").addEventListener("click", closeLine);
  $("own-settings-saved").addEventListener("click", async () => {
    try {
      await renew();
      $("note").hidden = true;
      const { device } = await knownDevice();
      if (!keysOf(settings).includes(device)) {
        $("unapproved-problem").textContent = "The change is not in settings.json yet. Did you commit it?";
        return;
      }
      if (mistake) {
        $("unapproved-problem").textContent = `Something went wrong: ${mistake}. Please copy the settings and paste them once more.`;
        return;
      }
      closeLine();
      change({ told: { words: "This device is approved. You can send your text now." } });
    } catch (error) {
      if (error instanceof SyntaxError) $("unapproved-problem").textContent = "settings.json cannot be read. Did you replace everything in it? Please copy the settings and paste them once more.";
      else fail(error);
    }
  });

  $("make-passkey").addEventListener("click", async () => {
    $("passkey-problem").textContent = "";
    try {
      $("line").textContent = `"writing_key": "${await makePasskey()}",`;
      for (const step of ["line-step", "save-step", "done-step"]) $(step).hidden = false;
    } catch (error) {
      $("passkey-problem").textContent = error.name === "NotAllowedError" ? "No passkey was made. You can try again." : `No passkey was made: ${error.message}`;
    }
  });
  $("copy-line").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("line").textContent);
    $("copy-line").textContent = "Copied";
  });
  $("passkey-saved").addEventListener("click", async () => {
    try {
      await readSettings();
      if (!settings.writing_key) $("passkey-problem").textContent = "The line is not in settings.json yet. Did you commit the change?";
      else if (mistake) $("passkey-problem").textContent = `Something went wrong: ${mistake}. “History” on GitHub shows how it was.`;
    } catch (error) {
      if (error instanceof SyntaxError) $("passkey-problem").textContent = "settings.json cannot be read. Is the line right after the first {, with its comma at the end?";
      else fail(error);
    }
  });
  for (const [name, [words, letter]] of Object.entries(SIGNS)) {
    const one = make("button", `tool ${name}`, letter ?? icon(name));
    one.type = "button";
    one.title = words;
    one.setAttribute("aria-label", words.replace(/ \(.*/, ""));
    // The cursor, and the keyboard of a phone, stay where they are.
    one.addEventListener("pointerdown", (event) => event.preventDefault());
    one.addEventListener("mousedown", (event) => event.preventDefault());
    one.addEventListener("click", () => use(name));
    $("tools").append(one);
  }
  document.addEventListener("keydown", onKeys);
  // Whoever goes to another place on the page finds the lists as they are.
  $("editor").addEventListener("focusout", () => { if (lists) showLists(); });
  $("panel").addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closePanel();
    editor.focus();
  });
  for (const name of ["live", "raw"]) $(name).addEventListener("click", () => look(name));
  $("preview").addEventListener("click", async () => { if (await prepare()) look("preview"); });
  for (const name of Object.keys(LISTS)) $(name).addEventListener("click", () => openList(name));
  $("new").addEventListener("click", begin);
  $("next").addEventListener("click", () => { document.activeElement?.blur(); openSheet("sheet"); });
  $("search").addEventListener("input", showShelf);
  $("place").addEventListener("change", choosePlace);
  $("when").addEventListener("change", chooseWhen);
  // It is empty while only a part of it is typed.
  $("time").addEventListener("change", ({ target }) => { if (target.value) set("publish at", target.value.replace("T", " ")); });
  $("draft").addEventListener("click", () => start("draft"));
  $("publish").addEventListener("click", () => (openGaps() ? fillGaps() : start("publish")));
  // Enter in a field is not a wish to publish.
  $("note").addEventListener("submit", (event) => event.preventDefault());
  addEventListener("storage", (event) => { if (event.key === NOTE) { fillEditor(); onChange(); } });
  showState();

  /** Reads everything again, as it may have been changed elsewhere. The first time, whoever needs the posts waits for it. */
  let reading = null;
  const renew = () => (reading ??= readSettings().finally(() => { reading = null; }));
  async function prepare() {
    const isDone = renew().catch(fail);
    if (!library) await isDone;
    return Boolean(library);
  }
  /** One can write as soon as the part for the text is there. */
  async function ready() {
    if (!settings?.writing_key) return prepare();
    renew().catch(fail);
    await openEditor();
    return true;
  }

  /** Puts a post on the page; words that Publish would not find in the quoted post are not quoted alone. */
  function beginQuote(work, { id, lines }, place) {
    view = "live";
    const withWords = (chosen) => ({ ...work, source: place(chosen ? `![[${id}]]\n${quotation(chosen)}` : `![[${id}]]`) });
    let next = withWords(lines);
    if (lines) {
      try {
        library.show(library.read(`---\nstate: draft\n---\n![[${id}]]\n${quotation(lines)}`, null));
      } catch (error) {
        if (error.name !== "PostError") throw error;
        next = withWords(null);
        change({ told: { words: "These words cannot be quoted alone, so the whole post is quoted." } });
      }
    }
    turnTo(next);
  }

  return {
    send: () => Promise.all([send(), fill(), watch()]), prepare,
    /** Fetches all that writing needs, before it is asked for. */
    warm: () => (settings?.writing_key ? renew().catch(fail) : undefined),
    async open() { if (await ready()) goOn(); },
    /** The texts that were begun here and not sent. */
    unfinished: () => read().works.filter(isChanged).map((work) => ({
      words: captionFor(work),
      async open() { goWriting(); if (await ready()) turnTo(work); },
    })),
    /** The author's own threads, for a quote. */
    threads: () => library.posts.filter(({ kind, title, state }) => kind === "thread" && title && state !== "withdrawn"),
    /** Begins a response to a post in the reader. `id` is null for the entry of a feed, and `lines` are the chosen words. */
    async respond({ id, address, lines }) {
      // Whether the chosen words are in the post needs the library.
      if (!await (lines && id ? prepare() : ready())) return;
      const post = blank(read().networks);
      const head = withSetting(post.source, "answers", id ?? address);
      if (id) beginQuote(post, { id, lines }, (block) => `${head}${block}\n\n`);
      else turnTo({ ...post, source: `${head}${lines ? `${quotation(lines)}\n\n` : ""}` });
      editor.toEnd();
    },
    /** Quotes a post at the end of one of the author's threads, or in a new one. */
    async quote({ id, lines, thread }) {
      if (!await prepare()) return;
      if (thread) {
        const kept = read().works.find(({ file }) => file === thread.file);
        const work = kept && isChanged(kept) ? kept : workOn(thread);
        beginQuote(work, { id, lines }, (block) => `${work.source.trimEnd()}\n\n${block}\n\n`);
        editor.toEnd();
      } else {
        const post = blank(read().networks);
        beginQuote(post, { id, lines }, (block) => `${post.source}# \n\n${block}\n\n`);
        editor.toEnd(1);
      }
    },
    forget() {
      const ours = Object.keys(localStorage).filter((name) => name === NOTE || name.startsWith(PICTURE));
      for (const name of ours) localStorage.removeItem(name);
      localStorage.removeItem(KNOWN);
      indexedDB.deleteDatabase(DEVICE);
      forgetTexts();
      editor = library = settings = opening = null;
      for (const name of ["editor", "shown", "found", "panel"]) $(name).replaceChildren();
      $("note").hidden = $("shelf").hidden = $("unapproved").hidden = true;
      $("opening").hidden = false;
      showState();
    },
  };
}
