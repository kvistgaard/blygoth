// Posts that wait for their time. The author writes a day and time without a
// time zone, and the blyg's own counts. The page for writing uses this too, so
// nothing here needs Node.

const MINUTE = 60_000;
/**
 * How far ahead a job starts to wait for a post. Regular checks are three hours
 * apart and up to half an hour late, and one of them has to come in time.
 */
export const LOOK_AHEAD = (3 * 60 + 45) * MINUTE;

const WRITTEN = /^(\d{4})-(\d\d)-(\d\d)[T ]+(\d{1,2}):(\d\d)(?::\d\d(?:\.\d+)?)?$/;

/** A day and time as the author wrote it, in the form `2027-01-31T09:00`, or undefined. */
export function wallTime(value) {
  const [, year, month, day, hour, minute] = WRITTEN.exec(value) ?? [];
  if (!year) return undefined;
  const text = `${year}-${month}-${day}T${hour.padStart(2, "0")}:${minute}`;
  const time = Date.parse(`${text}Z`);
  // Some parsers turn 31 February into a day in March.
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 16) !== text ? undefined : text;
}

/** What the clocks in a time zone show at a moment, in the same form. */
export function wallTimeAt(time, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(time);
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${year.padStart(4, "0")}-${month}-${day}T${hour}:${minute}`;
}

/**
 * The moment when clocks in the time zone show this. An hour that is skipped in
 * spring counts as the hour after it, and of one that comes twice it is the first.
 */
export function momentOf(wall, timeZone) {
  const asUtc = Date.parse(`${wall}Z`);
  const offsetAt = (time) => Date.parse(`${wallTimeAt(time, timeZone)}Z`) - time;
  const DAY = 24 * 60 * MINUTE;
  const before = asUtc - offsetAt(asUtc - DAY);
  const after = asUtc - offsetAt(asUtc + DAY);
  return wallTimeAt(before, timeZone) === wall || wallTimeAt(after, timeZone) !== wall ? before : after;
}

/** The moment for which a post is scheduled, or null. Only what is to be published can wait. */
export const scheduledFor = ({ state, publishAt }, timeZone) => (state === "publish" && publishAt ? momentOf(publishAt, timeZone) : null);

/**
 * Until its time comes, a post is like a draft, and a change of one that is
 * online too. `waitsUntil` then says when that is.
 */
export function holdBack(posts, { timezone, now }) {
  for (const post of posts.values()) {
    const time = scheduledFor(post, timezone);
    if (time > now) Object.assign(post, { state: "draft", waitsUntil: time });
  }
}

/**
 * The milliseconds until the next post is due, 0 if one is due already and was
 * not published, or null if there is none within the time for which a job waits.
 * `known` are the posts as the last run of Publish left them: what is due but
 * was scheduled there has not been published, whatever became of the rest.
 */
export function untilNext(posts, known, { timezone, now }) {
  const before = new Map(known.map((post) => [post.file, post]));
  const times = [...posts.values()].flatMap((post) => {
    const time = scheduledFor(post, timezone);
    if (time === null) return [];
    if (time > now) return [time - now];
    return !before.has(post.file) || before.get(post.file).scheduled ? [0] : [];
  });
  const next = Math.min(...times);
  return next <= LOOK_AHEAD ? next : null;
}
