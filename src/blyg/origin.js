// Addresses of a blyg's files (§6.1) and the one spelling of an origin (§12.2).
export const ITEM_ID = /^[0-9a-hjkmnp-tv-z]{26}$/;

/** The identity origin of a manifest: its final URL without the last path segment. */
export function originOfManifest(manifestUrl) {
  const url = new URL(manifestUrl);
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.slice(0, url.pathname.lastIndexOf("/") + 1);
  return url.href;
}

/** An origin string in canonical form, or null when it cannot be one. */
export function canonicalOrigin(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.search || url.hash || url.username || url.password) return null;
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    return url.href;
  } catch {
    return null;
  }
}

export function resolveUrl(value, base) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function expand(template, values) {
  return template.replace(/\{(\w+)\}/g, (whole, name) =>
    name in values ? encodeURIComponent(values[name]) : whole);
}

export const defaultItemUrl = (origin, id) => new URL(`items/${id}.json`, origin).href;

/** Where a manifest says its files are, with the protocol's defaults. */
export function surfaceOf(origin, manifest = {}) {
  const text = (value, fallback) => (typeof value === "string" && value ? value : fallback);
  return {
    feed: resolveUrl(text(manifest.feed, "feed.xml"), origin),
    index: resolveUrl(text(manifest.items, "items/index.json"), origin),
    item: (id) => resolveUrl(expand(text(manifest.item, "items/{id}.json"), { id }), origin),
    pin: (id, n) => resolveUrl(expand(text(manifest.pin, "items/{id}/v{n}.json"), { id, n }), origin),
  };
}

export function parseManifest(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) && "blyg" in value ? value : null;
  } catch {
    return null;
  }
}

export const pageOf = (item) => resolveUrl(item.page, item.origin);
