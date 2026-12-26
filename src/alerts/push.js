// Web push without a service of our own: the message is encrypted for one
// browser (RFC 8291) and signed with our key (RFC 8292), then handed to the
// push service that browser chose. That service cannot read it.
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from "node:crypto";
import { call } from "../crosspost/http.js";

const RECORD = 4096;
// One record less the 16 byte tag and the end marker, and less the 86 byte
// header, because services accept 4096 bytes in all.
export const MAX_MESSAGE = RECORD - 86 - 17;
const TOKEN_HOURS = 12;

const fromText = (text) => Buffer.from(text, "base64url");

/** A key pair for signing. The public half goes into the app, the private half is a secret. */
export function createKeys() {
  const { x, y, d } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
  return { publicKey: Buffer.concat([Buffer.from([4]), fromText(x), fromText(y)]).toString("base64url"), privateKey: d };
}

/** Encrypt `message` for a subscription's keys. `salt` and `sender` are for tests only. */
export function encrypt(message, { p256dh, auth }, { salt = randomBytes(16), sender } = {}) {
  const text = Buffer.from(message);
  if (text.length > MAX_MESSAGE) throw new Error(`An alert holds at most ${MAX_MESSAGE} bytes`);
  const ecdh = createECDH("prime256v1");
  if (sender) ecdh.setPrivateKey(sender);
  else ecdh.generateKeys();
  const receiverKey = fromText(p256dh);
  const senderKey = ecdh.getPublicKey();
  const derive = (secret, saltBytes, info, length) => Buffer.from(hkdfSync("sha256", secret, saltBytes, info, length));
  const secret = derive(ecdh.computeSecret(receiverKey), fromText(auth),
    Buffer.concat([Buffer.from("WebPush: info\0"), receiverKey, senderKey]), 32);
  const cipher = createCipheriv("aes-128-gcm",
    derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD);
  return Buffer.concat([
    salt, size, Buffer.from([senderKey.length]), senderKey,
    cipher.update(Buffer.concat([text, Buffer.from([2])])), cipher.final(), cipher.getAuthTag(),
  ]);
}

/** The header that shows a push service who sends. `contact` is a mailto: or https: address. */
export function authorization(endpoint, { publicKey, privateKey, contact }, now = Date.now()) {
  const point = fromText(publicKey);
  const key = createPrivateKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256", d: privateKey,
    x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url"),
  } });
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + TOKEN_HOURS * 3600, sub: contact,
  })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${unsigned}.${signature}, k=${publicKey}`;
}

/** Send one message. Returns "sent", or "gone" when the browser no longer listens. */
export async function sendPush(subscription, message, keys, { fetchImpl, now, ttl = 24 * 3600 } = {}) {
  const { endpoint } = subscription;
  if (new URL(endpoint).protocol !== "https:") throw new Error("A push address must start with https:");
  const { status } = await call(endpoint, {
    method: "POST", fetchImpl, expect: [200, 201, 202, 204, 404, 410],
    headers: {
      authorization: authorization(endpoint, keys, now), ttl: String(ttl), urgency: "normal",
      "content-encoding": "aes128gcm", "content-type": "application/octet-stream",
    },
    body: encrypt(message, subscription.keys),
  });
  return status === 404 || status === 410 ? "gone" : "sent";
}
