import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { contentHash } from "../src/blyg/item.js";
import { createStore } from "../src/store.js";

export const ME = "https://me.example/blyg/";
export const OTHER = "https://other.example/blyg/";
export const ID = {
  a: "7c9wk2mhq0v3xj8tn5rzfd41ba", b: "7c9wk2mhq0v3xj8tn5rzfd41bb",
  c: "7c9wk2mhq0v3xj8tn5rzfd41bc", d: "7c9wk2mhq0v3xj8tn5rzfd41bd",
};

export const tempStore = async () => createStore(await mkdtemp(path.join(tmpdir(), "blyg-")));

/** A stand-in for the web: a map of address to body, with a log of requests. */
export function fakeWeb(pages = {}) {
  const web = async (url, options = {}) => {
    web.log.push(url);
    let page = pages[url];
    let final = url;
    if (typeof page === "function") page = page(options);
    if (page?.redirect) { final = page.redirect; page = pages[final]; }
    if (page instanceof Error) throw page;
    if (page === undefined) return { status: 404, url: final, headers: {}, text: "" };
    if (typeof page === "string") page = { text: page };
    const headers = page.headers ?? {};
    if (headers.etag && options.headers?.["if-none-match"] === headers.etag) {
      return { status: 304, url: final, headers, text: "" };
    }
    return { status: page.status ?? 200, url: final, headers, text: page.text ?? "" };
  };
  web.log = [];
  web.pages = pages;
  return web;
}

export function makeItem(id, overrides = {}) {
  const text = overrides.content_md ?? `Text of ${id}`;
  return {
    blyg: "0.4", id, kind: "fragment", origin: OTHER, page: `f/${id}/`, version: 1,
    created: "2026-12-01T10:00:00Z", updated: "2026-12-01T10:00:00Z",
    content_md: text, content_html: `<p>${text}</p>`, content_hash: contentHash(text),
    media: [], changelog: [], ...overrides,
  };
}

/** Put a whole blyg on the fake web. */
export function publish(web, origin, items, { manifest = {}, etag = `"${Math.random()}"`, window = 50 } = {}) {
  web.pages[`${origin}blyg.json`] = JSON.stringify({ blyg: "0.4", title: "Other blyg", updated: "x", ...manifest });
  const newest = [...items].reverse();
  web.pages[`${origin}items/index.json`] = JSON.stringify({
    items: newest.map(({ id, kind, version }) => ({ id, kind, version })),
  });
  web.pages[`${origin}feed.xml`] = {
    headers: { etag },
    text: `<rss version="2.0" xmlns:blyg="https://blygger.org/ns/0.1"><channel><title>Other blyg</title>
      <blyg:manifest>${origin}blyg.json</blyg:manifest>${newest.slice(0, window).map((i) => `<item>
      <guid isPermaLink="false">blyg:${i.id}:v${i.version}</guid><title>t</title>
      <blyg:id>${i.id}</blyg:id><blyg:version>${i.version}</blyg:version></item>`).join("")}</channel></rss>`,
  };
  for (const item of items) {
    web.pages[`${origin}items/${item.id}.json`] = JSON.stringify(item);
    if (item.page) {
      web.pages[new URL(item.page, origin).href] =
        `<html><head><link rel=alternate type=application/json href="${origin}items/${item.id}.json"></head></html>`;
    }
  }
}
