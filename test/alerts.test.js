import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { test } from "node:test";
import { sendAlerts } from "../src/alerts/alerts.js";
import { MAX_MESSAGE, authorization, createKeys, encrypt, sendPush } from "../src/alerts/push.js";
import { ID, OTHER, tempStore } from "./helpers.js";

const NOW = Date.parse("2026-12-26T10:00:00Z");
const keys = { ...createKeys(), contact: "https://me.example/" };
const bytes = (text) => Buffer.from(text, "base64url");

/** A browser that can read what is sent to it. */
function browser(name) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    device: { endpoint: `https://push.example/${name}`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth: auth.toString("base64url") } },
    read(body) {
      const salt = body.subarray(0, 16);
      const sender = body.subarray(21, 86);
      const derive = (secret, s, info, length) => Buffer.from(hkdfSync("sha256", secret, s, info, length));
      const secret = derive(ecdh.computeSecret(sender), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), sender]), 32);
      const decipher = createDecipheriv("aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
      decipher.setAuthTag(body.subarray(-16));
      return JSON.parse(Buffer.concat([decipher.update(body.subarray(86, -16)), decipher.final()]).subarray(0, -1));
    },
  };
}

function pushService(answer = () => 201) {
  const sent = [];
  const fetchImpl = async (url, options) => { sent.push({ url, ...options }); return new Response(null, { status: answer(url) }); };
  return { sent, fetchImpl };
}

const mention = (id, more = {}) => ({
  target: ID.a, relation: "stub", class: "response", status: "verified", read: false,
  source: { origin: OTHER, id, page: `${OTHER}t/${id}/`, author: { name: "Other" } }, ...more,
});
async function storeWith(mentions, devices) {
  const store = await tempStore();
  await store.write("mentions", { mentions: Object.fromEntries(mentions.map((m, i) => [i, m])) });
  if (devices) await store.write("devices", devices);
  return store;
}

test("encrypts exactly like the example in RFC 8291", () => {
  const body = encrypt("When I grow up, I want to be a watermelon", {
    p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg",
  }, { salt: bytes("DGv6ra1nlYgDCS1FRnbzlw"), sender: bytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") });
  assert.equal(body.toString("base64url"), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("the largest message fits in what push services accept", () => {
  assert.equal(encrypt("x".repeat(MAX_MESSAGE), browser("a").device.keys).length, 4096);
  assert.throws(() => encrypt("x".repeat(MAX_MESSAGE + 1), browser("a").device.keys), /at most/);
});

test("signs for the push service's own address, for less than a day", () => {
  const [, token, key] = authorization("https://push.example/abc", keys, NOW).match(/^vapid t=(.+), k=(.+)$/);
  const [head, claims, signature] = token.split(".");
  assert.equal(key, keys.publicKey);
  assert.deepEqual(JSON.parse(bytes(claims)), { aud: "https://push.example", exp: NOW / 1000 + 12 * 3600, sub: keys.contact });
  const point = bytes(key);
  const publicKey = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } });
  assert.ok(verify("sha256", Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, bytes(signature)));
});

test("refuses a push address without encryption", async () => {
  await assert.rejects(sendPush({ ...browser("a").device, endpoint: "http://push.example/a" }, "x", keys), /https/);
});

test("tells each device about a mention once", async () => {
  const [phone, laptop] = [browser("phone"), browser("laptop")];
  const store = await storeWith([mention(ID.b), mention(ID.c, { status: "gone" }), mention(ID.d, { read: true })], [phone.device, laptop.device]);
  const service = pushService();
  assert.deepEqual(await sendAlerts({ store, keys, fetchImpl: service.fetchImpl, now: NOW }), { sent: 1, problems: [] });
  assert.equal(service.sent.length, 2);
  assert.deepEqual(phone.read(service.sent[0].body), { title: "Other answered your post", url: `${OTHER}t/${ID.b}/`, tag: `${ID.b}-${ID.a}` });
  assert.equal((await sendAlerts({ store, keys, fetchImpl: service.fetchImpl, now: NOW })).sent, 0);
  assert.equal(service.sent.length, 2);
});

test("sums up many mentions in one alert", async () => {
  const phone = browser("phone");
  const store = await storeWith([ID.a, ID.b, ID.c, ID.d].map((id) => mention(id)), [phone.device]);
  const service = pushService();
  await sendAlerts({ store, keys, fetchImpl: service.fetchImpl, now: NOW });
  assert.equal(service.sent.length, 1);
  assert.match(phone.read(service.sent[0].body).title, /^4 new/);
});

test("tries again when no device was reached", async () => {
  const store = await storeWith([mention(ID.b)], [browser("phone").device]);
  const failed = await sendAlerts({ store, keys, fetchImpl: pushService(() => 503).fetchImpl, now: NOW });
  assert.equal(failed.sent, 0);
  assert.match(failed.problems[0], /503/);
  assert.equal((await sendAlerts({ store, keys, fetchImpl: pushService().fetchImpl, now: NOW })).sent, 1);
});

test("forgets a device that no longer listens, and saves nothing up without devices", async () => {
  const [old, phone] = [browser("old"), browser("phone")];
  const store = await storeWith([mention(ID.b)], [old.device, phone.device]);
  const service = pushService((url) => (url.endsWith("old") ? 410 : 201));
  assert.equal((await sendAlerts({ store, keys, fetchImpl: service.fetchImpl, now: NOW })).sent, 1);
  assert.deepEqual(await store.read("devices"), [phone.device]);

  const empty = await storeWith([mention(ID.b)]);
  await sendAlerts({ store: empty, keys, now: NOW });
  await empty.write("devices", [phone.device]);
  assert.equal((await sendAlerts({ store: empty, keys, fetchImpl: service.fetchImpl, now: NOW })).sent, 0);
});
