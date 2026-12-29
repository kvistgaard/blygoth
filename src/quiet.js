// A check notes for itself what it has read. Those notes only save it work, so
// a change in them alone is stored once a night, and not with each check: every
// change is a commit that the author has to pull.
import { isDeepStrictEqual } from "node:util";

const HOUR = 60 * 60 * 1000;
const NIGHT = { from: 2, until: 7 };
const ONCE_A_NIGHT = 12 * HOUR;
/** For when no check ran at night. */
const AT_LATEST = 48 * HOUR;

/** What is left of a file without the notes. */
function withoutNotes(state) {
  if (!state) return state;
  const { savedAt, etag, lastModified, manifestAt, indexAt, watched, watchedAt, problems, ...rest } = state;
  // What a blyg had before it was watched is never read, so its start counts.
  return { ...rest, started: Object.keys(watched ?? {}).filter((origin) => watched[origin].seen !== null).sort() };
}

/** A blyg with more news than one check reads goes on where the last one stopped. */
const isUnfinished = (state) => Object.values(state.watched ?? {}).some(({ unfinished }) => unfinished);

const hourIn = (timeZone, now) =>
  Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now));

function isDue(savedAt, { timezone, now }) {
  const age = now - (savedAt ?? 0);
  const hour = hourIn(timezone, now);
  return age >= AT_LATEST || (age >= ONCE_A_NIGHT && hour >= NIGHT.from && hour < NIGHT.until);
}

/** Do `work`, and put a file back as it was if only the notes in it changed. */
export async function quietly(store, work, { timezone = "UTC", now = Date.now() } = {}) {
  const read = async () => {
    const names = [...await store.list("following"), "mentions"];
    return new Map(await Promise.all(names.map(async (name) => [name, await store.read(name)])));
  };
  const before = await read();
  try {
    return await work();
  } finally {
    for (const [name, state] of await read()) {
      const old = before.get(name);
      if (!state || isDeepStrictEqual(state, old)) continue;
      const isNews = !old || isUnfinished(state) || !isDeepStrictEqual(withoutNotes(state), withoutNotes(old));
      await store.write(name, isNews || isDue(old.savedAt, { timezone, now }) ? { ...state, savedAt: now } : old);
    }
  }
}
