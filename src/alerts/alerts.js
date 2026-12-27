// Telling the owner's devices about new mentions, once each.
import { claimedName, wordFor } from "../mentions/shown.js";
import { sendPush } from "./push.js";

const ONE_BY_ONE = 3;
const TITLE_AT_MOST = 80;

/** What happened, in one line. The name is what the other site says, so it may be anything. */
export function headline(mention) {
  const { source } = mention;
  const name = claimedName(source.author, TITLE_AT_MOST) || new URL(source.origin).hostname.slice(0, TITLE_AT_MOST);
  return `${wordFor(mention)} by ${name}`;
}

const describe = (mention) => ({
  title: headline(mention), url: mention.source.page ?? mention.source.origin, tag: `${mention.source.id}-${mention.target}`,
});

/**
 * Send what has not been sent. A mention is settled once any device has it;
 * if every device fails, the next check tries again. Without devices nothing
 * piles up for the day one is added.
 */
export async function sendAlerts({ store, keys, fetchImpl, now = Date.now() }) {
  const state = await store.read("mentions");
  const fresh = Object.values(state?.mentions ?? {}).filter((m) => m.status === "verified" && !m.read && !m.alertedAt);
  if (!fresh.length) return { sent: 0, problems: [] };
  const known = await store.read("devices", []);
  const messages = fresh.length > ONE_BY_ONE
    ? [{ title: `${fresh.length} new responses and links to your posts`, tag: "summary" }]
    : fresh.map(describe);

  const problems = [];
  const left = [];
  let reached = 0;
  for (const device of known) {
    let gone = false;
    try {
      for (const message of messages) {
        if (await sendPush(device, JSON.stringify(message), keys, { fetchImpl, now }) === "gone") {
          gone = true;
          break;
        }
      }
      if (!gone) reached += 1;
    } catch (error) {
      problems.push(error.message);
    }
    if (!gone) left.push(device);
  }
  if (left.length < known.length) await store.write("devices", left);
  if (reached || !left.length) {
    for (const mention of fresh) mention.alertedAt = new Date(now).toISOString();
    await store.write("mentions", state);
  }
  return { sent: reached ? messages.length : 0, problems };
}
