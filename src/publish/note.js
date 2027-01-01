// A note that is written on the phone: the page for writing and the workflow
// that saves it share this file, because both must mean the same note.

const written = (text) => text.replace(/\r\n?/g, "\n").trim();

/** The file it is saved in. */
export const noteSource = ({ text, networks = [], state = "draft" }) =>
  `---\nstate: ${state}\nnetworks: ${networks.join(" ")}\ncopies:\nhoppers:\n---\n\n${written(text)}\n`;

/** What the author approves with a fingerprint: these words in this file, for these networks, as a draft or not. */
export async function challengeOf({ name, text, networks = [], state }) {
  const note = JSON.stringify(["A note for blygoth", name, state, networks, written(text)]);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(note)));
}
