/** How the networks are named to readers. */
export const NETWORK_NAMES = {
  bluesky: "Bluesky", mastodon: "Mastodon", discord: "Discord", nostr: "Nostr", substack: "Substack Notes", x: "X", linkedin: "LinkedIn",
};

// Only members of the server can open a message on Discord. A post on any of
// the others is public, and its address opens without an account.
const NOT_PUBLIC = ["discord"];

/** Copies that a reader can open: `[network, copy]`, for those worth naming on the blyg. */
export const publicCopies = (copies = {}) => Object.entries(copies).filter(([name, copy]) =>
  copy.status === "posted" && copy.url?.startsWith("https://") && !NOT_PUBLIC.includes(name.split(":")[0]));
