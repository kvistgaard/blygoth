// The one place that reads addresses other people chose. Every request is
// bounded in time, size and redirects, and refuses private networks (§14).
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import zlib from "node:zlib";

const USER_AGENT = "blygoth/0.1";

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(address, prefix, "ipv4");

// Only global unicast IPv6 (2000::/3) is public; tunnels that embed an IPv4
// address and the documentation range are left out of it.
const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new net.BlockList();
for (const [address, prefix] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]]) {
  blockedV6.addSubnet(address, prefix, "ipv6");
}

export function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return publicV6.check(address, "ipv6") && !blockedV6.check(address, "ipv6");
  return false;
}

export class FetchError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "FetchError";
    this.code = code;
  }
}

// Checking the address inside the lookup means the address that was checked
// is the address connected to, so a changing DNS answer cannot slip past.
function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (addresses.length === 0 || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new FetchError(`${hostname} is not a public address`, "private_address"));
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

function decode(stream, encoding) {
  if (encoding === "gzip" || encoding === "x-gzip") return stream.pipe(zlib.createGunzip());
  if (encoding === "deflate") return stream.pipe(zlib.createInflate());
  if (encoding === "br") return stream.pipe(zlib.createBrotliDecompress());
  return stream;
}

function requestOnce(url, { method, content, headers, signal, maxBytes, allowPrivate }) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!allowPrivate && net.isIP(host) && !isPublicAddress(host)) {
      return reject(new FetchError(`${host} is not a public address`, "private_address"));
    }
    const client = url.protocol === "https:" ? https : http;
    const request = client.request(url, {
      method,
      headers,
      signal,
      ...(allowPrivate ? {} : { lookup: guardedLookup }),
    }, (response) => {
      const status = response.statusCode;
      if (status >= 300 && status < 400 && status !== 304 && response.headers.location) {
        response.destroy();
        return resolve({ status, headers: response.headers, body: Buffer.alloc(0) });
      }
      const body = decode(response, response.headers["content-encoding"]);
      const chunks = [];
      let size = 0;
      const fail = (error) => { reject(error); response.destroy(); };
      response.on("error", fail);
      response.on("aborted", () => fail(new FetchError("connection closed early", "network")));
      body.on("error", fail);
      body.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) return fail(new FetchError(`more than ${maxBytes} bytes`, "too_large"));
        chunks.push(chunk);
      });
      body.on("end", () => resolve({ status, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    request.on("error", reject);
    request.end(content);
  });
}

/**
 * Make a fetcher. The result of a fetch is `{ status, url, headers, body, text }`
 * where `url` is the final address after redirects.
 */
export function createFetcher({
  timeoutMs = 10_000, maxBytes = 5_000_000, maxRedirects = 5,
  allowHttp = false, allowPrivate = false,
} = {}) {
  return async function fetchUrl(address, options = {}) {
    const { method = "GET", content } = options;
    // What is sent goes only to the address it was meant for.
    const limit = method === "GET" ? options.maxRedirects ?? maxRedirects : 0;
    const signal = AbortSignal.timeout(options.timeoutMs ?? timeoutMs);
    let url = new URL(address);
    for (let hop = 0; ; hop++) {
      if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
        throw new FetchError(`${url.protocol} addresses are not fetched`, "bad_scheme");
      }
      let response;
      try {
        response = await requestOnce(url, {
          headers: { "user-agent": USER_AGENT, "accept-encoding": "gzip, br", ...options.headers },
          method, content, signal, allowPrivate, maxBytes: options.maxBytes ?? maxBytes,
        });
      } catch (error) {
        if (error instanceof FetchError) throw error;
        throw new FetchError(signal.aborted ? "timed out" : error.message, signal.aborted ? "timeout" : "network");
      }
      const { status, headers, body } = response;
      if (status >= 300 && status < 400 && status !== 304 && headers.location) {
        if (hop >= limit) throw new FetchError("too many redirects", "redirects");
        url = new URL(headers.location, url);
        continue;
      }
      return { status, url: url.href, headers, body, text: body.toString("utf8").replace(/^\uFEFF/, "") };
    }
  };
}
