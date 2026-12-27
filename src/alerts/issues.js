// One GitHub issue for each new mention, in the private repository with the
// posts. GitHub then tells the owner by email or on the phone.
import { sourcePage } from "../mentions/metadata.js";
import { headline } from "./alerts.js";

const LABEL = "mention";
const HIDE = { name: "hide", color: "cccccc", description: "Not shown under your post" };
const PER_PAGE = 100;
const AT_MOST_PER_CHECK = 20;
const TIMEOUT_MS = 20_000;

const markOf = (key) => `<!-- blygoth ${key} -->`;

function bodyOf(key, { source, target, class: kind }, own, responses) {
  return [
    `Their post: <${sourcePage(source) ?? source.origin}>`,
    `Your post: <${own.pageOf(target) ?? own.origin}>`,
    ...(responses && kind === "response" ? [`It is listed under your post. To take it off, add the label \`${HIDE.name}\` to this issue.`] : []),
    "Close this issue once you have seen it. It is never opened again.",
    markOf(key),
  ].join("\n\n");
}

function asker({ token, fetchImpl }) {
  return async (url, body) => {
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
}

/**
 * Remember which responses the owner has taken off the page, by the label on
 * their issues, open or closed. If GitHub does not answer, nothing changes.
 */
export async function readHidden({ store, token, repository, api = "https://api.github.com", fetchImpl = fetch }) {
  const state = await store.read("mentions");
  const told = Object.entries(state?.mentions ?? {}).filter(([, mention]) => mention.issueAt);
  if (!told.length) return { problem: null };
  const ask = asker({ token, fetchImpl });
  const bodies = [];
  try {
    for (let page = 1; ; page++) {
      const issues = await ask(`${api}/repos/${repository}/issues?state=all&labels=${HIDE.name}&per_page=${PER_PAGE}&page=${page}`);
      bodies.push(...issues.map((issue) => issue.body ?? ""));
      if (issues.length < PER_PAGE) break;
    }
  } catch (error) {
    return { problem: error.message };
  }
  let changed = false;
  for (const [key, mention] of told) {
    const hidden = bodies.some((body) => body.includes(markOf(key)));
    if (hidden === Boolean(mention.hidden)) continue;
    if (hidden) mention.hidden = true;
    else delete mention.hidden;
    changed = true;
  }
  if (changed) await store.write("mentions", state);
  return { problem: null };
}

/**
 * Open what has not been opened. The state is saved after each issue, and the
 * issues themselves are asked too, in case a run stopped before saving.
 * `responses` says that they are listed under the posts, and can be hidden.
 */
export async function openIssues({ store, own, token, repository, responses = false, api = "https://api.github.com", fetchImpl = fetch, now = Date.now() }) {
  const state = await store.read("mentions");
  const fresh = Object.entries(state?.mentions ?? {})
    .filter(([, mention]) => mention.status === "verified" && !mention.read && !mention.issueAt)
    .sort(([, a], [, b]) => String(a.at).localeCompare(String(b.at)))
    .slice(0, AT_MOST_PER_CHECK);
  if (!fresh.length) return { opened: 0, problem: null };

  const issues = `${api}/repos/${repository}/issues`;
  const ask = asker({ token, fetchImpl });

  let opened = 0;
  try {
    const known = (await ask(`${issues}?state=all&labels=${LABEL}&per_page=100`)).map((issue) => issue.body ?? "");
    // Refused as invalid when the label is there already.
    if (responses) await ask(`${api}/repos/${repository}/labels`, HIDE).catch((error) => (error.status === 422 ? null : Promise.reject(error)));
    for (const [key, mention] of fresh) {
      if (!known.some((body) => body.includes(markOf(key)))) {
        const issue = { title: headline(mention), body: bodyOf(key, mention, own, responses), labels: [LABEL] };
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
