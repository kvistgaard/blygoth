// Telling other sites that a post here quotes, answers or links to them
// (§15.2). Publishing never waits for this.
import { linkElements } from "../blyg/html.js";
import { pageOf, referencesOf } from "../blyg/item.js";
import { parseManifest, resolveUrl, surfaceOf } from "../blyg/origin.js";

const HOUR = 3_600_000;
const WAITS = [HOUR / 4, HOUR, 4 * HOUR, 12 * HOUR, 24 * HOUR];
const HREF = /<a(?=\s)([^>]*)>/gi;

/** What a post points at outside this blyg: `{ key, version, origin, id }` or `{ key, url }`. */
function targetsOf(item) {
  const targets = new Map();
  for (const { origin, id, version } of referencesOf(item)) {
    if (origin === item.origin) continue;
    const key = `${origin}#${id}`;
    targets.set(key, { key, origin, id, version: Math.max(version ?? 0, targets.get(key)?.version ?? 0) });
  }
  const { url } = item.stub_of ?? {};
  if (url) targets.set(url, { key: url, url, version: 0 });
  return targets;
}

function inHeader(value, base) {
  for (const [, address, parameters] of String(value ?? "").matchAll(/<([^>]*)>((?:\s*;\s*[^,;]+)*)/g)) {
    const rel = /;\s*rel\s*=\s*"?([^";]*)"?/i.exec(parameters)?.[1] ?? "";
    if (rel.toLowerCase().split(/\s+/).includes("webmention")) return new URL(address, base).href;
  }
  return null;
}

/** The address that takes mentions for a page, or null. */
async function endpointOnPage(url, fetchUrl) {
  const response = await fetchUrl(url);
  if (response.status >= 500 || response.status === 429) throw new Error(`${url} answered ${response.status}`);
  if (response.status !== 200) return null;
  const header = inHeader(response.headers.link, response.url);
  if (header) return header;
  const page = response.text.replace(/<!--[\s\S]*?-->/g, "");
  // Links in the text count as well as those in the head.
  const everyLink = page.replace(HREF, "<link $1>");
  const found = linkElements(everyLink).find((link) => link.rel.includes("webmention") && link.href !== null);
  return found ? new URL(found.href, response.url).href : null;
}

/** Where to send, and which address to name. */
async function locate(target, { held, fetchUrl }) {
  if (target.url) return { address: target.url, endpoint: await endpointOnPage(target.url, fetchUrl) };
  const response = await fetchUrl(`${target.origin}blyg.json`);
  if (response.status >= 500 || response.status === 429) throw new Error(`${target.origin} answered ${response.status}`);
  const manifest = response.status === 200 ? parseManifest(response.text) : null;
  const known = held.get(target.id)?.find(({ origin }) => origin === target.origin);
  // Without the post at hand its page is not guessed: the item document always exists.
  const address = known?.page ?? surfaceOf(target.origin, manifest ?? {}).item(target.id);
  const endpoint = resolveUrl(manifest?.webmention, target.origin) ?? await endpointOnPage(address, fetchUrl);
  return { address, endpoint };
}

/**
 * Send what is new. `items` are posts whose public page is up to date, and
 * `held` is what the reader knows. Returns what happened, for the log.
 */
export async function sendMentions({ items, held, store, fetchUrl, now = Date.now() }) {
  const ledger = await store.read("sent", {});
  const results = [];
  for (const item of items) {
    const targets = targetsOf(item);
    const sent = ledger[item.id] ?? {};
    // Someone who was told once also hears when the reference is gone.
    for (const [key, record] of Object.entries(sent)) {
      if (!targets.has(key)) targets.set(key, { ...record.target, key, gone: true });
    }
    for (const target of targets.values()) {
      const known = sent[target.key];
      const wanted = target.gone ? "gone" : target.version;
      if (target.gone && known.state === "none") continue;
      const same = known?.wanted === wanted;
      if (same && (known.state !== "waiting" || known.nextAt > now)) continue;
      const { key, gone, ...rest } = target;
      const record = { target: rest, wanted, state: "waiting", tries: same ? known.tries : 0 };
      try {
        const { address, endpoint } = await locate(target, { held, fetchUrl });
        if (!endpoint) record.state = "none";
        else {
          const { status } = await fetchUrl(endpoint, {
            method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
            content: new URLSearchParams({ source: pageOf(item), target: address }).toString(),
          });
          if (status === 429 || status >= 500) throw new Error(`${endpoint} answered ${status}`);
          record.state = status >= 200 && status < 300 ? "sent" : "refused";
        }
      } catch (error) {
        record.problem = error.message;
        if (record.tries < WAITS.length) record.nextAt = now + WAITS[record.tries++];
        else record.state = "failed";
      }
      sent[key] = record;
      ledger[item.id] = sent;
      results.push({ id: item.id, to: key, state: record.state, ...(record.problem && { problem: record.problem }) });
      await store.write("sent", ledger);
    }
  }
  return results;
}
