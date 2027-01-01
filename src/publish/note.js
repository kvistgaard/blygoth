// A post that is written on the reading page, as the page sends it and the Write
// workflow receives it: `file` in the folder posts, its whole `source` (null to
// delete a draft), the
// `base` it was made from (git's hash of that file, or null for a new post),
// the time `at` which it was sent, and new `pictures` as `{ name, sha256 }`.

const digest = async (parts) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts))));

/**
 * What the author approves once for each device: that its browser may sign posts
 * with its own key until a day. `device` is the public half of that key.
 */
export const challengeOfDevice = ({ device, until }) => digest(["A device for blygoth", device, until]);

/** What that key signs for a post: all of it, and nothing else. */
export const challengeOf = ({ file, base, source, at, pictures = [] }) => digest(["A post for blygoth", file, base, source, at, pictures.map(({ name, sha256 }) => [name, sha256])]);

/** So long a device can write before its author approves it again. */
export const DEVICE_LASTS = 90 * 24 * 60 * 60 * 1000;
