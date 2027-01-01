// A post that is written on the reading page, as the page sends it and the Write
// workflow receives it: `file` in the folder posts, its whole `source`, the
// `base` it was made from (git's hash of that file, or null for a new post),
// the time `at` which it was approved, and new `pictures` as `{ name, sha256 }`.

/** What the author approves with a fingerprint: all of that, and nothing else. */
export async function challengeOf({ file, base, source, at, pictures = [] }) {
  const post = JSON.stringify(["A post for blygoth", file, base, source, at, pictures.map(({ name, sha256 }) => [name, sha256])]);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(post)));
}
