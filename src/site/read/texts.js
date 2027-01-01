// The texts of all posts. Each is fetched once and then kept in this browser
// by its hash: a blyg with thousands of notes opens without asking for each.
const KEPT = "blygoth-texts";
/** GitHub gives so many texts with one answer, where it would otherwise take a request for each. */
const TOGETHER = 100;
const AT_ONCE = 6;

const inStore = (mode, action) => new Promise((done, failed) => {
  const opening = indexedDB.open(KEPT, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore("texts");
  opening.onerror = () => failed(opening.error);
  opening.onsuccess = () => {
    const database = opening.result;
    const work = database.transaction("texts", mode);
    const result = action(work.objectStore("texts"));
    work.oncomplete = () => { database.close(); done(result); };
    work.onerror = work.onabort = () => { database.close(); failed(work.error); };
  };
});

/** What is kept, as hash → text. A browser that keeps nothing only has to fetch more. */
async function keptTexts() {
  try {
    const [names, texts] = await inStore("readonly", (store) => [store.getAllKeys(), store.getAll()]);
    return new Map(names.result.map((name, i) => [name, texts.result[i]]));
  } catch {
    return new Map();
  }
}
const keep = (texts) => inStore("readwrite", (store) => { for (const [sha, text] of texts) store.put(text, sha); }).catch(() => {});

/** Whether a text is the one with this hash, as git makes it. */
async function isText(sha, text) {
  const bytes = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const whole = new Uint8Array(head.length + bytes.length);
  whole.set(head);
  whole.set(bytes, head.length);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", whole));
  return [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("") === sha;
}

/** Does `action` for each of `list`, some at the same time. */
async function forEach(list, action) {
  const queue = [...list];
  const next = async () => { while (queue.length) await action(queue.shift()); };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
}

/**
 * hash → text for all of `hashes`. `askTogether(hashes)` gives an object with
 * the texts that it can, and `ask(hash)` one of them.
 */
export async function textsOf(hashes, { ask, askTogether }) {
  const wanted = new Set(hashes);
  const kept = await keptTexts();
  const gone = [...kept.keys()].filter((sha) => !wanted.has(sha));
  for (const sha of gone) kept.delete(sha);
  if (gone.length) inStore("readwrite", (store) => { for (const sha of gone) store.delete(sha); }).catch(() => {});

  const missing = () => [...wanted].filter((sha) => !kept.has(sha));
  const first = missing();
  if (first.length > 1) {
    const groups = Array.from({ length: Math.ceil(first.length / TOGETHER) }, (_, i) => first.slice(i * TOGETHER, (i + 1) * TOGETHER));
    let isRefused = false;
    await forEach(groups, async (group) => {
      if (isRefused) return;
      const found = await askTogether(group).catch(() => { isRefused = true; return {}; });
      const right = [];
      await Promise.all(Object.entries(found).map(async ([sha, text]) => { if (typeof text === "string" && await isText(sha, text)) right.push([sha, text]); }));
      for (const [sha, text] of right) kept.set(sha, text);
      // At once, so that whoever closes the page goes on from there.
      if (right.length) await keep(right);
    });
  }
  // What did not come that way comes one by one.
  await forEach(missing(), async (sha) => {
    const text = await ask(sha);
    kept.set(sha, text);
    await keep([[sha, text]]);
  });
  return kept;
}

export const forgetTexts = () => indexedDB.deleteDatabase(KEPT);
