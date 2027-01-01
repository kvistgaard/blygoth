// Checks of the metadata and the pages before anything is written. A knowledge
// graph relies on them, so one failure stops the run.
import { isDeepStrictEqual } from "node:util";
import { pageOf } from "../blyg/item.js";
import { textContent } from "./html.js";
import { wordsIfShown } from "./markdown.js";
import { CONTEXT, blocksIn, combined } from "./metadata.js";

const COMMON = ["@id", "@type", "name", "url", "author"];
const REQUIRED = {
  Blog: COMMON,
  SocialMediaPosting: [...COMMON, "datePublished", "dateModified", "version", "isPartOf"],
};
const OPTIONAL = {
  Blog: [],
  SocialMediaPosting: ["genre", "creativeWorkStatus", "isBasedOn", "dcterms:subject", "parentItem", "sharedContent", "dcterms:references", "workExample"],
};
const REFERENCES = ["author", "isPartOf", "isBasedOn", "parentItem"];
const LISTS = ["dcterms:subject", "sharedContent", "dcterms:references", "workExample"];
const NOT_WHEN_WITHDRAWN = ["genre", "parentItem", ...LISTS];

const keysAre = (value, keys) => value !== null && typeof value === "object" && isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort());

function* emptyOrBadAddress(value, at) {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) yield `${at} is empty`;
  else if (typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      if ((key === "@id" || key === "url") && !/^https?:\/\//.test(inner)) yield `${at} ${key} is not a web address: ${inner}`;
      yield* emptyOrBadAddress(inner, `${at} ${key}`);
    }
  }
}

function* problemsOf(node) {
  const at = node["@id"];
  const required = REQUIRED[node["@type"]];
  if (!required) {
    yield `${at} has the type ${node["@type"]}`;
    return;
  }
  const allowed = [...required, ...OPTIONAL[node["@type"]]];
  for (const key of required) if (!(key in node)) yield `${at} has no ${key}`;
  for (const key of Object.keys(node)) if (!allowed.includes(key)) yield `${at} has an unknown key ${key}`;
  for (const key of REFERENCES) if (key in node && !keysAre(node[key], ["@id"])) yield `${at} ${key} is not a reference`;
  for (const key of LISTS) {
    const keys = key === "workExample" ? ["@id", "version"] : ["@id"];
    if (key in node && !(Array.isArray(node[key]) && node[key].every((entry) => keysAre(entry, keys)))) yield `${at} ${key} is not a list of references`;
  }
  if (node["@type"] === "SocialMediaPosting") {
    const gone = node.creativeWorkStatus === "Withdrawn";
    if (gone ? NOT_WHEN_WITHDRAWN.some((key) => key in node) : !("genre" in node)) yield `${at} does not say correctly whether it is withdrawn`;
  }
  yield* emptyOrBadAddress(node, at);
}

/** `before` is the combined file published last, or null; `files` the files about to be written. */
export function metadataProblems({ metadata, before, files, documents }) {
  const graph = combined(metadata)["@graph"];
  const problems = graph.flatMap((node) => [...problemsOf(node)]);
  const addresses = new Set(graph.map((node) => node["@id"]));
  if (addresses.size !== graph.length) problems.push("Two things have the same address");
  for (const { "@id": address } of before?.["@graph"] ?? []) {
    if (!addresses.has(address)) problems.push(`${address} was published and is missing now`);
  }

  const origin = metadata.blyg["@id"];
  const checkPage = (node) => {
    const address = node["@id"];
    const html = address.startsWith(origin) ? files.get(`${address.slice(origin.length)}index.html`) : null;
    if (!html) {
      problems.push(`${address} has no page of its own`);
      return "";
    }
    if (!isDeepStrictEqual(blocksIn(html), [{ "@context": CONTEXT, ...node }])) problems.push(`The page ${address} says something else than the combined file`);
    if (/<(?:link|script|img|source|video|audio)\b[^>]*\s(?:href|src|poster)="\//.test(html)) problems.push(`The page ${address} cannot be read from a folder`);
    return html;
  };
  checkPage(metadata.blyg);
  for (const [id, node] of metadata.posts) {
    const shown = new Set(textContent(checkPage(node)).split("\n"));
    const linesOf = (doc) => textContent(doc.content_html).split("\n").filter(Boolean);
    // All of a note may stand where the post has only its words (pages.js).
    const isShown = (line, from, depth = 0) => shown.has(line) || (depth < 20 && (from.links ?? []).some(({ id: note, origin: blyg }) => {
      const doc = !blyg && documents.get(note);
      return doc?.kind === "fragment" && wordsIfShown({ id: note, origin: null, kind: doc.kind, html: doc.content_html }) === line
        && linesOf(doc).every((inner) => isShown(inner, doc, depth + 1));
    }));
    const quoted = (documents.get(id).transclusions ?? []).filter((t) => !t.origin).flatMap((t) => documents.get(t.id)?.links ?? []);
    const post = { links: [...documents.get(id).links ?? [], ...quoted] };
    const missing = linesOf(documents.get(id)).find((line) => !isShown(line, post));
    if (missing) problems.push(`The page ${pageOf(documents.get(id))} does not show “${missing.slice(0, 60)}”`);
  }
  return problems;
}
