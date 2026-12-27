// Talking to the networks the owner has accounts on.
export class NetworkError extends Error {
  /** `code` is the network's own. `retry`: trying again later may work. `unsure`: the network may have acted anyway. */
  constructor(message, { status = 0, code = null, retry = false, unsure = false, retryAfterMs = 0 } = {}) {
    super(message);
    Object.assign(this, { name: "NetworkError", status, code, retry, unsure, retryAfterMs });
  }
}

export async function call(url, { method = "GET", headers = {}, json, body, expect = [200], fetchImpl = fetch, timeoutMs = 30_000 } = {}) {
  let response;
  let text;
  try {
    response = await fetchImpl(url, {
      method, redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "blygoth/0.1", ...(json ? { "content-type": "application/json" } : {}), ...headers },
      body: json ? JSON.stringify(json) : body,
    });
    text = await response.text();
  } catch (error) {
    throw new NetworkError(`${new URL(url).host} did not answer: ${error.message}`, { retry: true, unsure: method !== "GET" });
  }
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch { /* reported below when it matters */ }
  if (expect.includes(response.status)) return { status: response.status, data };
  const detail = data?.message ?? data?.error ?? "";
  throw new NetworkError(`${new URL(url).host} answered ${response.status}${detail ? `: ${detail}` : ""}`, {
    status: response.status,
    code: data?.code ?? null,
    retry: response.status === 429 || response.status >= 500,
    unsure: method !== "GET" && response.status >= 500,
    retryAfterMs: retryAfter(response.headers),
  });
}

function retryAfter(headers) {
  const after = headers.get("retry-after");
  if (after) return Math.max(0, /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now()) || 0;
  // Bluesky gives seconds since 1970; Mastodon gives a date.
  const reset = headers.get("ratelimit-reset") ?? headers.get("x-ratelimit-reset");
  if (!reset) return 0;
  return Math.max(0, (/^\d+$/.test(reset) ? Number(reset) * 1000 : Date.parse(reset)) - Date.now()) || 0;
}
