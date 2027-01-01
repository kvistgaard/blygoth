// Was a post from the reading page sent by its author? The browser signs each
// post with a key of its own, which it never gives away. That key counts only
// because the author once approved it with a passkey, which takes a fingerprint
// or the screen lock. The public half of the passkey stands in settings.json,
// or the key of a browser itself does, which the author put there on GitHub.
// So the key for GitHub alone, which can only start workflows, cannot add or
// change a post.
import { createHash, createPublicKey, verify } from "node:crypto";
import { PostError } from "./error.js";
import { DEVICE_LASTS, challengeOf, challengeOfDevice } from "./note.js";

const PRESENT = 0x01;
const VERIFIED = 0x04;
const sha256 = (data) => createHash("sha256").update(data).digest();
/** An approval can be read in the log of its run, so it must not bring back what was changed or deleted since. */
const LASTS = 2 * 24 * 60 * 60 * 1000;

/** The public half of a passkey as Node reads it, or null. */
export function writingKey(text) {
  try {
    const key = createPublicKey({ key: Buffer.from(text, "base64url"), format: "der", type: "spki" });
    return key.asymmetricKeyDetails?.namedCurve === "prime256v1" ? key : null;
  } catch {
    return null;
  }
}

/** `writing_key` is one key or a list: of passkeys, and of browsers that need none. */
export const keysOf = ({ writing_key: keys }) => [keys ?? []].flat();

/** The passkey's answer to a challenge: `data`, `client` and `signature`, each in base64url. */
function checkPasskey(given, challenge, settings, refuse) {
  const [data, clientJson, signature] = [given.data, given.client, given.signature].map((part) => Buffer.from(part, "base64url"));
  const client = JSON.parse(clientJson);
  const { origin, hostname } = new URL(settings.origin);
  const isFor = client?.type === "webauthn.get" && client.origin === origin && client.crossOrigin !== true
    && data.length >= 37 && data.subarray(0, 32).equals(sha256(hostname))
    && (data[32] & PRESENT) && (data[32] & VERIFIED);
  if (!isFor) refuse("its approval is not from your page, or without a fingerprint or screen lock");
  if (client.challenge !== Buffer.from(challenge).toString("base64url")) refuse("the approval is for something else");
  const signed = Buffer.concat([data, sha256(clientJson)]);
  if (!keysOf(settings).some((key) => verify("sha256", signed, writingKey(key), signature))) refuse("the approval is not by the passkey in settings.json");
}

/**
 * `approval` is JSON: the public half of the browser's own key as `device`, the
 * time `until` which it counts, the passkey's `approval` of these two, and the
 * key's `signature` of the post. The two in the middle are not needed for a key
 * that stands in settings.json itself.
 */
export async function checkApproval(post, approval, { settings, now = Date.now() }) {
  const refuse = (why) => { throw new PostError(`The post was not saved: ${why}`); };
  if (!keysOf(settings).length) refuse("settings.json has no `writing_key`");
  if (!(Math.abs(now - Date.parse(post.at)) < LASTS)) refuse("it was approved too long ago");
  try {
    const { device, until, approval: ofDevice, signature } = JSON.parse(approval);
    if (!keysOf(settings).includes(device)) {
      checkPasskey(ofDevice, await challengeOfDevice({ device, until }), settings, refuse);
      const left = Date.parse(until) - now;
      if (!(left > 0 && left < DEVICE_LASTS + LASTS)) refuse("this device was approved too long ago. Send the post again, and approve the device");
    }
    const isSigned = verify("sha256", await challengeOf(post), { key: writingKey(device), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
    if (!isSigned) refuse("it was not signed by the device that you approved");
  } catch (error) {
    if (error instanceof PostError) throw error;
    refuse("it has no approval");
  }
}
