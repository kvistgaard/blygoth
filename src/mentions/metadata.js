// Which posts elsewhere mention ours, as linked data (JSON-LD) in the words of
// posts.jsonld. Private like the list it is made from.
import { CONTEXT } from "../publish/metadata.js";

export const NAME = "mentions";
export const EXTENSION = "jsonld";

/** The property from their post to ours, and whether a post can have several. */
const PROPERTIES = {
  stub: { key: "parentItem" },
  transclusion: { key: "sharedContent", many: true },
  fork: { key: "isBasedOn" },
  source: { key: "dcterms:references", many: true },
  link: { key: "dcterms:references", many: true },
};
const ORDER = ["isBasedOn", "parentItem", "sharedContent", "dcterms:references"];

/** The page of the mentioning post, or null if it lies outside the blyg it claims to be on. */
export const sourcePage = ({ origin, page }) => (page?.startsWith(origin) && page !== origin ? page : null);

/**
 * Only addresses and relations: everything else is what the other site claims.
 * A mention that was taken back is left out, because it is no longer true.
 */
export function describeMentions(mentions, own) {
  const nodes = new Map();
  const warnings = [];
  for (const { source, target, relation, status } of Object.values(mentions)) {
    if (status !== "verified") continue;
    const from = sourcePage(source);
    const to = own.pageOf(target);
    const property = PROPERTIES[relation];
    if (!from || !to || !property) {
      warnings.push(`The mention of ${target} by ${source.id} on ${source.origin} is not in the metadata: ${from ? "it cannot be described" : "its page is not known"}`);
      continue;
    }
    const node = nodes.get(from) ?? { "@id": from };
    nodes.set(from, node);
    const reference = { "@id": to };
    if (property.many) (node[property.key] ??= []).push(reference);
    else node[property.key] = reference;
  }
  const inOrder = (node) => Object.fromEntries(["@id", ...ORDER].filter((key) => key in node)
    .map((key) => [key, Array.isArray(node[key]) ? node[key].sort(byAddress) : node[key]]));
  return { document: { "@context": CONTEXT, "@graph": [...nodes.values()].sort(byAddress).map(inOrder) }, warnings };
}

const byAddress = (a, b) => (a["@id"] < b["@id"] ? -1 : 1);
