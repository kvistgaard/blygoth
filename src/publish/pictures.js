// Pictures of posts. A published picture never changes at its address (§5.4),
// so the address is made from the picture itself.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PostError } from "./markdown.js";

export const MIME = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };

function typeOf(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "png";
  if (bytes.subarray(0, 4).toString("latin1") === "GIF8") return "gif";
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Which way up a photo is, from its Exif data. */
function orientationOf(exif) {
  const little = exif.toString("latin1", 0, 2) === "II";
  const u16 = (at) => (little ? exif.readUInt16LE(at) : exif.readUInt16BE(at));
  const u32 = (at) => (little ? exif.readUInt32LE(at) : exif.readUInt32BE(at));
  try {
    const directory = u32(4);
    for (let i = 0; i < u16(directory); i++) {
      const entry = directory + 2 + i * 12;
      if (u16(entry) === 0x0112) return u16(entry + 8);
    }
  } catch { /* cut short or damaged: treat as upright */ }
  return 1;
}

function exifWithOnly(orientation) {
  const segment = Buffer.from("ffe100224578696600004d4d002a00000008000101120003000000010000000000000000", "hex");
  segment.writeUInt16BE(orientation, 28);
  return segment;
}

/** Where the compressed data that starts at `at` ends: at the next real marker. */
function endOfScan(jpeg, at) {
  while (at + 1 < jpeg.length) {
    at = jpeg.indexOf(0xff, at);
    if (at < 0 || at + 1 >= jpeg.length) break;
    const next = jpeg[at + 1];
    if (next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return at;
    at += next === 0xff ? 1 : 2;
  }
  return jpeg.length;
}

/**
 * A photo without what a phone writes into it or appends to it, such as the
 * place where it was taken. Which way up it is stays, and so do its colours.
 */
export function withoutPrivateData(jpeg) {
  const kept = [jpeg.subarray(0, 2)];
  let orientation = 1;
  let at = 2;
  while (at + 4 <= jpeg.length && jpeg[at] === 0xff) {
    const marker = jpeg[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) break; // the end; a short film may follow it
    let end = at + 2 + jpeg.readUInt16BE(at + 2);
    if (marker === 0xda) end = endOfScan(jpeg, end);
    const holds = (name) => jpeg.toString("latin1", at + 4, at + 4 + name.length) === name;
    if (marker === 0xe1 && holds("Exif\0\0")) orientation = orientationOf(jpeg.subarray(at + 10, end));
    // Among the application data only what is needed for the right colours stays.
    const extra = marker === 0xfe || (marker >= 0xe1 && marker <= 0xef);
    if (!extra || (marker === 0xe2 && holds("ICC_PROFILE")) || (marker === 0xee && holds("Adobe"))) kept.push(jpeg.subarray(at, end));
    at = end;
  }
  if (orientation > 1 && orientation <= 8) kept.splice(1, 0, exifWithOnly(orientation));
  return Buffer.concat([...kept, Buffer.from([0xff, 0xd9])]);
}

const PICTURE = /(!\[(?:[^\]\\]|\\.)*\]\(\s*<?)(pictures\/[^\s)>]+)/g;

/**
 * Give each picture from the author's `pictures/` folder its public address in
 * the text. Returns the text and the files to publish.
 */
export async function placePictures(markdown, folder) {
  const files = new Map();
  const names = new Map();
  for (const [, , name] of markdown.matchAll(PICTURE)) {
    if (names.has(name)) continue;
    const file = path.normalize(path.join(folder, decodeURI(name)));
    if (!file.startsWith(path.join(folder, "pictures") + path.sep)) throw new PostError(`${name} is outside the pictures folder`);
    let bytes;
    try {
      bytes = await readFile(file);
    } catch {
      throw new PostError(`The picture ${name} is missing`);
    }
    const type = typeOf(bytes);
    if (!type) throw new PostError(`${name} is not a JPEG, PNG, GIF or WebP picture`);
    if (type === "jpg") bytes = withoutPrivateData(bytes);
    const address = `media/${createHash("sha256").update(bytes).digest("hex").slice(0, 24)}.${type}`;
    files.set(address, bytes);
    names.set(name, address);
  }
  return { markdown: markdown.replace(PICTURE, (whole, before, name) => before + names.get(name)), files };
}
