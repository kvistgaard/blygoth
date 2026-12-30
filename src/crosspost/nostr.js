// Posting to Nostr: signed notes that go to several relays. A note cannot be
// changed, and only be asked to be deleted. Its id comes from what it says, so
// sending the same one twice leaves one note.
import { createHash } from "node:crypto";
import { schnorr } from "../vendor/noble-secp256k1.js";
import { NetworkError } from "./http.js";
import { LIMITS, THREAD_OPENING } from "./rules.js";
import { graphemes, isLinked, shorten, spellLinks, wordsFor } from "./text.js";
import { isTraced, traceOf } from "./trace.js";

/** Among those that Primal uses unless told otherwise. */
export const RELAYS = ["wss://relay.primal.net", "wss://nos.lol", "wss://relay.nostr.net"];
const { characters: CHARACTERS } = LIMITS.nostr;
const NOTE = 1;
const DELETION = 5;
const LETTERS = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function checksum(values) {
  return values.reduce((sum, value) => [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
    .reduce((next, factor, i) => ((sum >>> 25) >> i & 1 ? next ^ factor : next), (sum & 0x1ffffff) << 5 ^ value), 1);
}
const spread = (prefix) => [...[...prefix].map((c) => c.charCodeAt(0) >> 5), 0, ...[...prefix].map((c) => c.charCodeAt(0) & 31)];

/** 32 bytes as people see them on Nostr: `note1…`, `nsec1…` (NIP-19). */
export function encode(prefix, hex) {
  const bits = [...Buffer.from(hex, "hex")].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  const values = bits.match(/.{1,5}/g).map((five) => parseInt(five.padEnd(5, "0"), 2));
  const sum = checksum([...spread(prefix), ...values, 0, 0, 0, 0, 0, 0]) ^ 1;
  return `${prefix}1${[...values, ...[5, 4, 3, 2, 1, 0].map((i) => sum >>> 5 * i & 31)].map((value) => LETTERS[value]).join("")}`;
}

/** The private key in hex, from `nsec1…` or hex, or null. */
export function readKey(text) {
  const key = text.trim().toLowerCase();
  if (/^[0-9a-f]{64}$/.test(key)) return key;
  if (!/^nsec1[a-z0-9]{58}$/.test(key)) return null;
  const bits = [...key.slice(5, -6)].map((letter) => LETTERS.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const hex = bits.slice(0, 256).match(/.{4}/g).map((four) => parseInt(four, 2).toString(16)).join("");
  return encode("nsec", hex) === key ? hex : null;
}

/** Nostr shows plain text; a picture is an address in it, which `imeta` describes (NIP-92). */
export function composeForNostr(item, page, images = []) {
  const isWhole = item.noLink && graphemes(wordsFor(item).runs.map((run) => run.text).join("")).length <= CHARACTERS;
  // What does not fit is cut, and then the link leads to the rest.
  const words = wordsFor({ ...item, noLink: isWhole });
  const { runs } = shorten(spellLinks(words.runs), words.whole ? CHARACTERS : THREAD_OPENING);
  const text = runs.map((run) => run.text).join("").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
  return {
    content: [text, images.map(({ url }) => url).join("\n"), !isWhole && !isLinked(runs) && page].filter(Boolean).join("\n\n"),
    tags: images.map(({ url, mime, alt }) => ["imeta", `url ${url}`, `m ${mime}`, ...(alt ? [`alt ${alt}`] : [])]),
  };
}

/** Send one message to a relay, and gather what it answers until `isLast` says so. */
function talk(relay, message, isLast, { Socket, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const answers = [];
    const socket = new Socket(relay);
    const end = (settle, value) => { clearTimeout(timer); socket.close(); settle(value); };
    const fail = (why) => end(reject, new Error(`${new URL(relay).host} ${why}`));
    const timer = setTimeout(() => fail("did not answer in time"), timeoutMs);
    socket.onopen = () => socket.send(JSON.stringify(message));
    socket.onerror = () => fail("cannot be reached");
    socket.onclose = () => fail("ended the connection");
    socket.onmessage = ({ data }) => {
      let answer;
      try { answer = JSON.parse(data); } catch { return; }
      if (!Array.isArray(answer)) return;
      answers.push(answer);
      if (isLast(answer)) end(resolve, answers);
    };
  });
}

export function nostr({ privateKey, relays = RELAYS, Socket = globalThis.WebSocket, timeoutMs = 15_000 }) {
  const secret = readKey(privateKey);
  const key = secret && Buffer.from(secret, "hex");
  const author = key && Buffer.from(schnorr.getPublicKey(key)).toString("hex");

  function requireKey() {
    if (!key) throw new NetworkError("NOSTR_PRIVATE_KEY is not a private key of Nostr, which starts with nsec1", { status: 403 });
  }

  const askAll = async (message, isLast) => {
    const outcomes = await Promise.allSettled(relays.map((relay) => talk(relay, message, isLast, { Socket, timeoutMs })));
    const answers = outcomes.filter(({ status }) => status === "fulfilled").map(({ value }) => value);
    return { answers, failures: outcomes.filter(({ status }) => status === "rejected").map(({ reason }) => reason.message) };
  };

  /** One relay that takes it is enough: apps look on several. */
  async function send({ kind, content, tags, createdAt }) {
    requireKey();
    const id = createHash("sha256").update(JSON.stringify([0, author, createdAt, kind, tags, content])).digest("hex");
    const sig = Buffer.from(await schnorr.signAsync(Buffer.from(id, "hex"), key)).toString("hex");
    const event = { id, pubkey: author, created_at: createdAt, kind, tags, content, sig };
    const { answers, failures } = await askAll(["EVENT", event], ([type, about]) => type === "OK" && about === id);
    const last = answers.map((list) => list.at(-1));
    if (last.some(([, , accepted]) => accepted)) return id;
    const reasons = [...last.map(([, , , reason]) => reason), ...failures];
    const mayPass = failures.length > 0 || last.some(([, , , reason]) => /^(rate-limited|error):/.test(reason));
    throw new NetworkError(`No Nostr relay took the note: ${reasons.join("; ")}`, { retry: mayPass, unsure: failures.length > 0 });
  }

  async function find(filter) {
    requireKey();
    const { answers, failures } = await askAll(["REQ", "blygoth", { ...filter, authors: [author] }], ([type]) => type === "EOSE" || type === "CLOSED");
    const found = answers.flat().filter(([type]) => type === "EVENT").map(([, , event]) => event);
    if (!found.length && !answers.length) throw new NetworkError(`No Nostr relay answered: ${failures.join("; ")}`, { retry: true });
    return found;
  }

  const located = (id) => ({ remoteId: id, url: `https://primal.net/e/${encode("note", id)}` });
  const seconds = () => Math.floor(Date.now() / 1000);

  return {
    name: "nostr",
    canEdit: false,
    prepare: ({ item, page, images }) => ({ createdAt: seconds(), ...traceOf(composeForNostr(item, page, images).content, page) }),

    async findEarlier({ createdAt, says }, { page }) {
      const found = await find({ kinds: [NOTE], since: createdAt, until: createdAt });
      const earlier = found.find(({ content }) => isTraced({ says }, content, page));
      return earlier ? located(earlier.id) : null;
    },

    /** What an answer names: the start of the thread, and the note it answers if that is another (NIP-10). */
    async place({ remoteId }) {
      const found = (await find({ ids: [remoteId] })).find(({ id }) => id === remoteId);
      if (!found) return null;
      const root = found.tags.find(([name, , , marker]) => name === "e" && marker === "root")?.[1];
      const naming = (id, marker) => ["e", id, relays[0], marker, author];
      return [...(root ? [naming(root, "root"), naming(remoteId, "reply")] : [naming(remoteId, "root")]), ["p", author]];
    },

    async create({ item, page, images, attempt, replyTo = [] }) {
      const { content, tags } = composeForNostr(item, page, images);
      return located(await send({ kind: NOTE, content, tags: [...replyTo, ...tags], createdAt: attempt.createdAt }));
    },

    async remove({ remoteId }) {
      await send({ kind: DELETION, content: "", tags: [["e", remoteId], ["k", String(NOTE)]], createdAt: seconds() });
    },
  };
}
