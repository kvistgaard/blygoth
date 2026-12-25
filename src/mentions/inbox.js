// Collecting claims from a hosted Webmention inbox. Only the two addresses are
// used: whatever the service says about a mention is checked at its source.
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

export function webmentionIo({ token, domain, api = "https://webmention.io/api/", fetchUrl }) {
  return {
    /** Claims newer than `cursor`, oldest first, and the cursor to use next time. */
    async claimsAfter(cursor = 0) {
      const claims = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const url = new URL("mentions.jf2", api);
        url.search = new URLSearchParams({
          domain, since_id: cursor, "per-page": PAGE_SIZE, "sort-dir": "up",
        });
        const response = await fetchUrl(url.href, { headers: { authorization: `Bearer ${token}` }, maxRedirects: 0 });
        if (response.status !== 200) throw new Error(`The mention inbox answered ${response.status}`);
        let children;
        try {
          ({ children } = JSON.parse(response.text));
        } catch {
          throw new Error("The mention inbox sent something unreadable");
        }
        if (!Array.isArray(children)) throw new Error("The mention inbox sent something unreadable");
        for (const child of children) {
          if (Number.isSafeInteger(child["wm-id"])) cursor = Math.max(cursor, child["wm-id"]);
          if (typeof child["wm-source"] === "string" && typeof child["wm-target"] === "string") {
            claims.push({ source: child["wm-source"], target: child["wm-target"] });
          }
        }
        if (children.length < PAGE_SIZE) break;
      }
      return { claims, cursor };
    },
  };
}
