// Was a note from the phone approved by its author? The phone signs it with a
// passkey, which takes a fingerprint or the screen lock. The public half of the
// passkey stands in settings.json, so the key of the reading page alone, which
// can only start workflows, cannot add a note.
import { createHash, createPublicKey, verify } from "node:crypto";
import { PostError } from "./error.js";
import { challengeOf } from "./note.js";

const PRESENT = 0x01;
const VERIFIED = 0x04;
const sha256 = (data) => createHash("sha256").update(data).digest();
/** An approval can be read in the log of its run, so it must not bring back an old note that was deleted. */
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

/** When a note was written, by its name; the hours of its time zone do not matter here. */
const timeOf = (name) => Date.parse(name.replace(/^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})$/, "$1T$2:$3:$4Z"));

/** `approval` is the passkey's answer in JSON: `data`, `client` and `signature`, each in base64url. */
export async function checkApproval(note, approval, { settings, now = Date.now() }) {
  const refuse = (why) => { throw new PostError(`The note was not saved: ${why}`); };
  if (!settings.writing_key) refuse("settings.json has no `writing_key`");
  if (!(Math.abs(now - timeOf(note.name)) < LASTS)) refuse("it was approved too long ago");
  let data;
  let clientJson;
  let signature;
  let client;
  try {
    const given = JSON.parse(approval);
    [data, clientJson, signature] = [given.data, given.client, given.signature].map((part) => Buffer.from(part, "base64url"));
    client = JSON.parse(clientJson);
  } catch {
    refuse("it has no approval");
  }
  const { origin, hostname } = new URL(settings.origin);
  const isFor = client?.type === "webauthn.get" && client.origin === origin && client.crossOrigin !== true
    && data.length >= 37 && data.subarray(0, 32).equals(sha256(hostname))
    && (data[32] & PRESENT) && (data[32] & VERIFIED);
  if (!isFor) refuse("its approval is not from your page, or without a fingerprint or screen lock");
  if (client.challenge !== Buffer.from(await challengeOf(note)).toString("base64url")) refuse("the approval is for another text");
  if (!verify("sha256", Buffer.concat([data, sha256(clientJson)]), writingKey(settings.writing_key), signature)) refuse("the approval is not by the passkey in settings.json");
}
