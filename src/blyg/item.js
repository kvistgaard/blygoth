// Reading an item document (§5) with the checks a reader owes it (§13).
import { createHash } from "node:crypto";
import { ITEM_ID, canonicalOrigin, resolveUrl } from "./origin.js";

const KINDS = new Set(["fragment", "thread", "withdrawn"]);
// eslint-disable-next-line no-control-regex
const FORBIDDEN_TEXT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

export const contentHash = (markdown) =>
  `sha256:${createHash("sha256").update(markdown, "utf8").digest("hex")}`;

/** `{ item }`, or `{ problem }` saying why the text is not a usable item document. */
export function parseItem(text) {
  let item;
  try {
    item = JSON.parse(text);
  } catch {
    return { problem: "not JSON" };
  }
  if (!item || typeof item !== "object" || !("blyg" in item)) return { problem: "not a blyg item document" };
  if (typeof item.id !== "string" || !ITEM_ID.test(item.id)) return { problem: "bad id" };
  if (!KINDS.has(item.kind)) return { problem: "unknown kind" };
  if (!Number.isSafeInteger(item.version) || item.version < 1) return { problem: "bad version" };
  if (canonicalOrigin(item.origin) === null) return { problem: "bad origin" };
  if (typeof item.content_md !== "string" || typeof item.content_html !== "string") return { problem: "no content" };
  if (FORBIDDEN_TEXT.test(item.content_md) || !item.content_md.isWellFormed()) return { problem: "malformed text" };
  return { item };
}

export const pageOf = (item) => resolveUrl(item.page, item.origin);

/** Every item this document names, with the relation §15.4 gives it, strongest first. */
export function referencesOf(item) {
  const found = [];
  const list = (value) => (Array.isArray(value) ? value : []);
  const add = (relation, reference) => {
    if (!reference || typeof reference !== "object" || typeof reference.id !== "string") return;
    const origin = canonicalOrigin(reference.origin);
    if (origin) found.push({ relation, origin, id: reference.id, version: reference.version ?? null });
  };
  add("stub", item.stub_of);
  for (const entry of list(item.transclusions)) add("transclusion", entry);
  add("fork", item.forked_from);
  for (const span of list(item.generated)) for (const source of list(span?.sources)) add("source", source);
  for (const link of list(item.links)) add("link", link);
  return found;
}

const DIRECTIVE = /^\s*!\[\[[0-9a-hjkmnp-tv-z]{26}(?:\s*\|.*?)?\]\]\s*$/;

/** What the author wrote, without quotes of other items (§15.4, reposts). */
export function ownWords(markdown) {
  const kept = [];
  let quote = false;
  let fence = null;
  for (const line of markdown.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      kept.push(line);
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      continue;
    }
    if (DIRECTIVE.test(line)) { quote = "start"; continue; }
    if (quote === "start") quote = /^ {0,3}>/.test(line);
    if (quote && line.trim() !== "") continue; // the selection and its lazy continuation
    quote = false;
    if (mark) fence = mark;
    kept.push(line);
  }
  return kept.join("\n").trim();
}

export const isRepost = (item) =>
  Boolean(item.stub_of || item.transclusions?.length) && ownWords(item.content_md) === "";
