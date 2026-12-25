import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { createFetcher, isPublicAddress } from "../src/net/fetch.js";

test("knows private addresses in every notation", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "::1", "fd00::1", "::ffff:10.0.0.1", "2002:7f00:1::", "64:ff9b::a00:1"]) {
    assert.equal(isPublicAddress(address), false, address);
  }
  for (const address of ["185.199.108.153", "2606:50c0:8000::153"]) assert.equal(isPublicAddress(address), true, address);
});

test("limits what a stranger's address can make it do", async (t) => {
  const server = createServer((request, response) => {
    if (request.url === "/big") return response.end("x".repeat(5000));
    if (request.url === "/bomb") return response.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync("x".repeat(100_000)));
    if (request.url === "/loop") return response.writeHead(302, { location: "/loop" }).end();
    if (request.url === "/moved") return response.writeHead(301, { location: "/fine" }).end();
    if (request.url === "/slow") return undefined;
    if (request.url === "/file") return response.writeHead(302, { location: "file:///etc/passwd" }).end();
    response.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync("fine"));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const at = (path, host = "127.0.0.1") => `http://${host}:${server.address().port}${path}`;

  const open = createFetcher({ allowHttp: true, allowPrivate: true, maxBytes: 1000, timeoutMs: 300 });
  const moved = await open(at("/moved"));
  assert.equal(moved.text, "fine");
  assert.equal(moved.url, at("/fine"));
  for (const [path, code] of [["/big", "too_large"], ["/bomb", "too_large"], ["/loop", "redirects"], ["/slow", "timeout"], ["/file", "bad_scheme"]]) {
    await assert.rejects(open(at(path)), { code }, path);
  }
  const closed = createFetcher({ allowHttp: true });
  for (const host of ["127.0.0.1", "localhost", "2130706433", "0x7f.1"]) {
    await assert.rejects(closed(at("/fine", host)), { code: "private_address" }, host);
  }
  await assert.rejects(createFetcher()(at("/fine")), { code: "bad_scheme" });
});
