// One list of mentions from three places: followed blygs, listed blygs and the
// hosted inbox. The list is private; nothing here publishes anything.
import { mentionsIn, verifyMention } from "./verify.js";
import { listedOrigins, newDocuments } from "./watch.js";

const HOUR = 60 * 60 * 1000;
const RETRY_AFTER = [0.25, 1, 4, 12, 24].map((hours) => hours * HOUR);
const PER_HOST_PER_CHECK = 60;
const PER_CHECK = 200;
const WAITING_AT_MOST = 1000;

const EMPTY = { cursor: 0, waiting: [], watched: {}, watchedAt: 0, mentions: {}, problems: {} };
const keyOf = (source, target) => `${source.origin}|${source.id}|${target}`;

/**
 * `changes` are what the reader just stored. Returns the mentions that are new
 * since the last check, which are the ones worth an alert.
 */
export async function checkMentions({ store, own, fetchUrl, inbox = null, changes = [], followed = [], directory = true, now = Date.now() }) {
  const state = { ...structuredClone(EMPTY), ...await store.read("mentions") };
  const fresh = [];
  const record = (mention, route) => {
    const key = keyOf(mention.source, mention.target);
    const known = state.mentions[key];
    if (!known) fresh.push(key);
    state.mentions[key] = {
      ...mention, status: "verified", read: known?.read ?? false,
      ...(known?.alertedAt && { alertedAt: known.alertedAt }),
      ...(known?.issueAt && { issueAt: known.issueAt }),
      ...(known?.hidden && { hidden: true }),
      foundBy: known?.foundBy ?? route, at: known?.at ?? new Date(now).toISOString(),
    };
  };
  const markGone = (source, target) => {
    const known = state.mentions[keyOf(source, target)];
    if (known) known.status = "gone";
  };
  // A post seen in full settles every mention it once made of us.
  const settleDocument = (item, route) => {
    if (item.origin === own.origin) return;
    const current = mentionsIn(item, own);
    for (const mention of current) record(mention, route);
    const named = new Set(current.map((mention) => mention.target));
    for (const mention of Object.values(state.mentions)) {
      if (mention.source.origin === item.origin && mention.source.id === item.id && !named.has(mention.target)) {
        mention.status = "gone";
      }
    }
  };
  // One source of news failing must not stop the others.
  const attempt = async (name, work) => {
    try {
      await work();
      delete state.problems[name];
    } catch (error) {
      state.problems[name] = error.message;
    }
  };

  await attempt("followed", async () => {
    for (const { subscription, id, kind } of changes) {
      const origin = followed.find((f) => f.key === subscription && f.type === "blyg")?.origin;
      if (!origin) continue;
      const item = kind === "withdrawn"
        ? { id, origin, kind, version: 0 }
        : await store.read(`items/${subscription}/${id}`);
      if (item) settleDocument(item, "followed");
    }
  });

  if (directory && now - state.watchedAt >= HOUR) {
    await attempt("directory", async () => {
      const skip = new Set([own.origin, ...followed.map((f) => f.origin)]);
      const origins = (await listedOrigins(fetchUrl)).filter((origin) => !skip.has(origin));
      state.watchedAt = now;
      for (const item of await newDocuments([...new Set(origins)], state.watched, { fetchUrl, now })) {
        settleDocument(item, "directory");
      }
    });
  }

  if (inbox) {
    await attempt("inbox", async () => {
      const { claims, cursor } = await inbox.claimsAfter(state.cursor);
      const known = new Set(state.waiting.map((w) => `${w.source}|${w.target}`));
      for (const claim of claims) {
        const key = `${claim.source}|${claim.target}`;
        if (known.has(key) || state.waiting.length >= WAITING_AT_MOST) continue;
        known.add(key);
        state.waiting.push({ ...claim, tries: 0, nextAt: 0 });
      }
      state.cursor = cursor;
    });
  }

  const perHost = {};
  let checked = 0;
  const waiting = [];
  for (const claim of state.waiting) {
    const host = hostOf(claim.source);
    if (!host) continue;
    if (claim.nextAt > now || checked >= PER_CHECK || (perHost[host] ?? 0) >= PER_HOST_PER_CHECK) {
      waiting.push(claim);
      continue;
    }
    checked += 1;
    perHost[host] = (perHost[host] ?? 0) + 1;
    const { status, reason, ...result } = await verifyMention(claim, own, fetchUrl);
    if (status === "verified") record(result, "inbox");
    else if (status === "unreachable") {
      if (claim.tries < RETRY_AFTER.length) {
        waiting.push({ ...claim, tries: claim.tries + 1, nextAt: now + RETRY_AFTER[claim.tries] });
      }
    } else if (result.source) markGone(result.source, result.target);
  }
  state.waiting = waiting;

  await store.write("mentions", state);
  return fresh.map((key) => state.mentions[key]).filter((mention) => mention.status === "verified");
}

function hostOf(address) {
  try {
    return new URL(address).hostname;
  } catch {
    return null;
  }
}
