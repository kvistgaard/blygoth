// One GitHub issue for each new mention, in the private repository with the
// posts. GitHub then tells the owner by email or on the phone.
import { sourcePage } from "../mentions/metadata.js";
import { headline } from "./alerts.js";

const LABEL = "mention";
const AT_MOST_PER_CHECK = 20;
const TIMEOUT_MS = 20_000;

const markOf = (key) => `<!-- blygoth ${key} -->`;

function bodyOf(key, { source, target }, own) {
  return [
    `Their post: <${sourcePage(source) ?? source.origin}>`,
    `Your post: <${own.pageOf(target) ?? own.origin}>`,
    "Close this issue once you have seen it. It is never opened again.",
    markOf(key),
  ].join("\n\n");
}

/**
 * Open what has not been opened. The state is saved after each issue, and the
 * issues themselves are asked too, in case a run stopped before saving.
 */
export async function openIssues({ store, own, token, repository, api = "https://api.github.com", fetchImpl = fetch, now = Date.now() }) {
  const state = await store.read("mentions");
  const fresh = Object.entries(state?.mentions ?? {})
    .filter(([, mention]) => mention.status === "verified" && !mention.read && !mention.issueAt)
    .sort(([, a], [, b]) => String(a.at).localeCompare(String(b.at)))
    .slice(0, AT_MOST_PER_CHECK);
  if (!fresh.length) return { opened: 0, problem: null };

  const issues = `${api}/repos/${repository}/issues`;
  const ask = async (url, body) => {
    const response = await fetchImpl(url, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return response.json();
    const error = new Error(response.status === 403
      ? "GitHub refused; the workflow needs the permission \"issues: write\""
      : `GitHub answered ${response.status}`);
    error.status = response.status;
    throw error;
  };

  let opened = 0;
  try {
    const known = (await ask(`${issues}?state=all&labels=${LABEL}&per_page=100`)).map((issue) => issue.body ?? "");
    for (const [key, mention] of fresh) {
      if (!known.some((body) => body.includes(markOf(key)))) {
        const issue = { title: headline(mention), body: bodyOf(key, mention, own), labels: [LABEL] };
        // Being assigned is what makes GitHub notify; an organization cannot be.
        await ask(issues, { ...issue, assignees: [repository.split("/")[0]] })
          .catch((error) => (error.status === 422 ? ask(issues, issue) : Promise.reject(error)));
        opened += 1;
      }
      mention.issueAt = new Date(now).toISOString();
      await store.write("mentions", state);
    }
  } catch (error) {
    return { opened, problem: error.message };
  }
  return { opened, problem: null };
}
