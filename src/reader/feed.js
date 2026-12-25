// RSS 2.0, RSS 1.0 and Atom feeds as one shape.
import { innerXml, parseXml } from "./xml.js";
import { resolveUrl } from "../blyg/origin.js";

const local = (node) => node.name.slice(node.name.indexOf(":") + 1);
const child = (node, name) => node.children.find((c) => c.name === name);
const childText = (node, ...names) => {
  for (const name of names) {
    const text = child(node, name)?.text.trim();
    if (text) return text;
  }
  return null;
};

/** The prefix this feed binds to the Blygger namespace, which need not be `blyg`. */
function blygPrefix(root) {
  const entry = Object.entries(root.attributes).find(([key, value]) =>
    key.startsWith("xmlns:") && value === "https://blygger.org/ns/0.1");
  return entry ? entry[0].slice("xmlns:".length) : "blyg";
}

function isoDate(text) {
  const time = text ? Date.parse(text) : NaN;
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function atomLink(node, base) {
  const links = node.children.filter((c) => local(c) === "link");
  const link = links.find((c) => (c.attributes.rel ?? "alternate") === "alternate") ?? null;
  return resolveUrl(link?.attributes.href, base);
}

function atomContent(node) {
  const content = node.children.find((c) => local(c) === "content" && !c.attributes.src)
    ?? node.children.find((c) => local(c) === "summary");
  if (!content) return null;
  if (content.attributes.type === "xhtml") return innerXml(content);
  if (content.attributes.type === "html") return content.text;
  return content.text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

function rssEntry(node, base, prefix) {
  const guid = childText(node, "guid");
  const permalink = child(node, "guid")?.attributes.isPermaLink !== "false";
  const version = Number(childText(node, `${prefix}:version`));
  const id = childText(node, `${prefix}:id`);
  return {
    guid,
    link: resolveUrl(childText(node, "link"), base) ?? (permalink && /^https?:/i.test(guid ?? "") ? guid : null),
    title: childText(node, "title"),
    html: childText(node, "content:encoded", "description"),
    author: childText(node, "dc:creator", "author"),
    date: isoDate(childText(node, "pubDate", "dc:date")),
    blyg: id && Number.isSafeInteger(version) && version > 0 ? { id, version } : null,
  };
}

function atomEntry(node, base) {
  const get = (name) => node.children.find((c) => local(c) === name);
  const author = get("author");
  return {
    guid: get("id")?.text.trim() || null,
    link: atomLink(node, base),
    title: get("title")?.text.trim() || null,
    html: atomContent(node),
    author: author?.children.find((c) => local(c) === "name")?.text.trim() || null,
    date: isoDate((get("published") ?? get("updated"))?.text.trim()),
    blyg: null,
  };
}

/** `{ title, link, manifest, entries }`, or null when the text is not a feed. */
export function parseFeed(text, base) {
  const root = parseXml(text.trim());
  if (!root) return null;
  if (local(root) === "feed") {
    return {
      title: root.children.find((c) => local(c) === "title")?.text.trim() || null,
      link: atomLink(root, base),
      manifest: null,
      entries: root.children.filter((c) => local(c) === "entry").map((entry) => atomEntry(entry, base)),
    };
  }
  const channel = child(root, "channel") ?? child(root, "rss:channel");
  if (!channel || !["rss", "RDF"].includes(local(root))) return null;
  const prefix = blygPrefix(root);
  const items = [...channel.children, ...root.children].filter((c) => c.name === "item");
  return {
    title: childText(channel, "title"),
    link: resolveUrl(childText(channel, "link"), base),
    manifest: resolveUrl(childText(channel, `${prefix}:manifest`), base),
    entries: items.map((item) => rssEntry(item, base, prefix)),
  };
}
