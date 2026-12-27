// What readers may see of the mentions (§15.5): who responded to a post, and
// where. Never the words of the response, and never links or plain reposts.
import { sourcePage } from "./metadata.js";

const NAME_AT_MOST = 60;

/** A name that another site claims, on one line and without invisible characters; or "". */
export function claimedName(author, atMost = NAME_AT_MOST) {
  if (typeof author?.name !== "string") return "";
  const name = [...author.name.replace(/[\s\p{C}]+/gu, " ").trim()];
  return name.length > atMost ? `${name.slice(0, atMost - 1).join("")}…` : name.join("");
}

/** The responses to each post, oldest first, without those the owner has hidden. */
export function shownResponses(mentions = {}) {
  const shown = new Map();
  for (const { source, target, relation, status, class: kind, hidden, at } of Object.values(mentions)) {
    const page = sourcePage(source);
    if (status !== "verified" || kind !== "response" || hidden || !page) continue;
    const list = shown.get(target) ?? [];
    shown.set(target, list);
    list.push({ page, relation, at, name: claimedName(source.author), host: new URL(source.origin).hostname });
  }
  for (const list of shown.values()) list.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return shown;
}
