// The few things needed from GitHub's API.
import { NetworkError, call } from "../crosspost/http.js";

const PAGE = 100;

export function github({ token, repository, api = "https://api.github.com", fetchImpl }) {
  const base = `${api}/repos/${repository}`;
  const ask = (path, options = {}) => call(`${base}/${path}`, {
    ...options, fetchImpl,
    // "full" adds the rendered text, which holds addresses from which pictures can be downloaded.
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github.full+json", "x-github-api-version": "2022-11-28" },
  }).then(({ data }) => data);

  async function all(path) {
    const found = [];
    for (let page = 1; ; page++) {
      const part = await ask(`${path}${path.includes("?") ? "&" : "?"}per_page=${PAGE}&page=${page}`);
      found.push(...part);
      if (part.length < PAGE) return found;
    }
  }

  return {
    /** Issues by the author that changed since a time, the longest unchanged first. */
    issues: ({ author, since }) => all(`issues?state=all&sort=updated&direction=asc&creator=${encodeURIComponent(author)}${since ? `&since=${since}` : ""}`),
    comments: (number) => all(`issues/${number}/comments`),
    answer: (number, body) => ask(`issues/${number}/comments`, { method: "POST", json: { body }, expect: [201] }),
    rename: (number, title) => ask(`issues/${number}`, { method: "PATCH", json: { title } }),
    async removeAnswer(id) {
      try {
        await ask(`issues/comments/${id}`, { method: "DELETE", expect: [204] });
      } catch (error) {
        if (!(error instanceof NetworkError) || error.status !== 404) throw error;
      }
    },
  };
}
