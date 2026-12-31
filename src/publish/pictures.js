// Pictures of posts. A published picture never changes at its address (§5.4),
// so the address is made from the picture itself.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { crc32, inflateSync } from "node:zlib";
import { PostError } from "./markdown.js";

export const MIME = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };

function typeOf(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "png";
  if (bytes.subarray(0, 4).toString("latin1") === "GIF8") return "gif";
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/**
 * Whether a picture is a drawing in ink: a PNG with nothing but greys, at least
 * half of it white paper, and something dark on it. Only what it shows counts,
 * because every program stores the same drawing in its own way. The style sheet
 * knows it by the "-ink" in its address, and shows it light on dark in the dark theme.
 */
function isInk(bytes, type) {
  if (type !== "png") return false;
  let [all, paper, darkest] = [0, 0, 255];
  try {
    for (const [red, green, blue, alpha] of pixelsOf(bytes)) {
      all++;
      if (alpha === 0) { paper++; continue; }
      if (Math.max(red, green, blue) - Math.min(red, green, blue) > 4) return false;
      const shade = 255 - (255 - green) * (alpha / 255);
      if (shade >= 250) paper++;
      if (shade < darkest) darkest = shade;
    }
  } catch { return false; /* damaged: browsers may still show a part of it */ }
  return paper >= all / 2 && darkest < 128;
}

// Where each of the seven passes of an interlaced PNG starts, and its steps.
const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** The pixels of a PNG as [red, green, blue, alpha], the same array each time. */
function* pixelsOf(png) {
  const chunks = { IDAT: [] };
  for (let at = 8; at + 12 <= png.length; at += png.readUInt32BE(at) + 12) {
    const name = png.toString("latin1", at + 4, at + 8);
    const data = slice(png, at + 8, png.readUInt32BE(at));
    if (name === "IDAT") chunks.IDAT.push(data);
    else chunks[name] ??= data;
  }
  const { IHDR, PLTE, tRNS } = chunks;
  const [width, height, depth, colour] = [IHDR.readUInt32BE(0), IHDR.readUInt32BE(4), IHDR[8], IHDR[9]];
  const bits = CHANNELS[colour] * depth;
  const back = Math.max(1, bits >> 3);
  const data = inflateSync(Buffer.concat(chunks.IDAT), { maxOutputLength: 2 ** 29 });
  const value = (row, i) => (depth === 8 ? row[i] : depth === 16 ? row.readUInt16BE(i * 2)
    : (row[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & (2 ** depth - 1));
  const clear = tRNS && colour !== 3 ? Array.from({ length: tRNS.length / 2 }, (_, i) => tRNS.readUInt16BE(i * 2)) : null;
  const full = 2 ** depth - 1;
  const pixel = [0, 0, 0, 255];
  let at = 0;
  for (const [left, top, across, down] of IHDR[12] ? PASSES : [[0, 0, 1, 1]]) {
    const columns = Math.ceil((width - left) / across);
    const rows = Math.ceil((height - top) / down);
    if (columns <= 0 || rows <= 0) continue;
    const size = Math.ceil((columns * bits) / 8);
    let above = Buffer.alloc(size);
    for (let y = 0; y < rows; y++) {
      const filter = data[at];
      const row = slice(data, at + 1, size);
      at += size + 1;
      for (let i = 0; filter && i < size; i++) {
        const [a, b, c] = [i < back ? 0 : row[i - back], above[i], i < back ? 0 : above[i - back]];
        row[i] += filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c);
      }
      above = row;
      for (let x = 0; x < columns; x++) {
        if (colour === 3) {
          const entry = value(row, x);
          for (let i = 0; i < 3; i++) pixel[i] = PLTE.readUInt8(entry * 3 + i);
          pixel[3] = tRNS?.[entry] ?? 255;
        } else {
          const [n, colours] = [CHANNELS[colour], colour & 2 ? 3 : 1];
          for (let i = 0; i < 3; i++) pixel[i] = (value(row, x * n + (colours === 3 ? i : 0)) * 255) / full;
          pixel[3] = colour & 4 ? (value(row, x * n + colours) * 255) / full
            : clear?.every((level, i) => level === value(row, x * n + i)) ? 0 : 255;
        }
        yield pixel;
      }
    }
  }
}

function paeth(a, b, c) {
  const [toA, toB, toC] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
  return toA <= toB && toA <= toC ? a : toB <= toC ? b : c;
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

const isTurned = (orientation) => orientation > 1 && orientation <= 8;

/** Exif data that says which way up a picture is and nothing else. */
function exifWithOnly(orientation) {
  const exif = Buffer.from("4d4d002a00000008000101120003000000010000000000000000", "hex");
  exif.writeUInt16BE(orientation, 18);
  return exif;
}

const damaged = () => new RangeError("The file is damaged");
/** `length` bytes from `at`, or an error when the file ends before that. */
function slice(bytes, at, length) {
  if (at + length > bytes.length) throw damaged();
  return bytes.subarray(at, at + length);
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

/** A film or a second picture may follow the end of a photo; it goes as well. */
function cleanJpeg(jpeg) {
  const kept = [jpeg.subarray(0, 2)];
  let orientation = 1;
  let shown = false;
  let at = 2;
  while (at + 4 <= jpeg.length) {
    if (jpeg[at] !== 0xff) throw damaged();
    const marker = jpeg[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) break;
    let end = at + 2 + slice(jpeg, at + 2, jpeg.readUInt16BE(at + 2)).length;
    if (marker === 0xda) {
      end = endOfScan(jpeg, end);
      shown = true;
    }
    const holds = (name) => jpeg.toString("latin1", at + 4, at + 4 + name.length) === name;
    if (marker === 0xe1 && holds("Exif\0\0")) orientation = orientationOf(jpeg.subarray(at + 10, end));
    // Among the application data only what is needed for the right colours stays.
    const extra = marker === 0xfe || (marker >= 0xe1 && marker <= 0xef);
    if (!extra || (marker === 0xe2 && holds("ICC_PROFILE")) || (marker === 0xee && holds("Adobe"))) kept.push(jpeg.subarray(at, end));
    at = end;
  }
  if (!shown) throw damaged();
  if (isTurned(orientation)) kept.splice(1, 0, Buffer.from("ffe10022457869660000", "hex"), exifWithOnly(orientation));
  return Buffer.concat([...kept, Buffer.from([0xff, 0xd9])]);
}

// Everything else in a PNG (texts, times, Exif, what programs add) is left out.
const PNG_KEPT = new Set("IHDR PLTE IDAT IEND tRNS cHRM gAMA iCCP sBIT sRGB cICP mDCV cLLI bKGD hIST pHYs acTL fcTL fdAT".split(" "));

function cleanPng(png) {
  const kept = [slice(png, 0, 8)];
  let orientation = 1;
  let shown = false;
  for (let at = 8, name = null; name !== "IEND";) {
    const length = png.readUInt32BE(at);
    const chunk = slice(png, at, length + 12);
    name = chunk.toString("latin1", 4, 8);
    if (name === "eXIf") orientation = orientationOf(chunk.subarray(8, 8 + length));
    if (name === "IDAT" && !shown) {
      shown = true;
      if (isTurned(orientation)) kept.push(pngChunk("eXIf", exifWithOnly(orientation)));
    }
    if (PNG_KEPT.has(name)) kept.push(chunk);
    at += chunk.length;
  }
  if (!shown) throw damaged();
  return Buffer.concat(kept);
}

function pngChunk(name, data) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(name, 4, "latin1");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

const PIXELS = new Set(["VP8 ", "VP8L"]);

/** The chunks of a WebP file or of one frame in it: `{ name, data }`. */
function* webpChunks(bytes, at, end) {
  while (at < end) {
    const length = bytes.readUInt32LE(at + 4);
    if (at + 8 + length > end) throw damaged();
    yield { name: bytes.toString("latin1", at, at + 4), data: slice(bytes, at + 8, length) };
    at += 8 + length + (length % 2);
  }
}

function webpChunk(name, data) {
  const chunk = Buffer.alloc(8 + data.length + (data.length % 2));
  chunk.write(name, 0, "latin1");
  chunk.writeUInt32LE(data.length, 4);
  data.copy(chunk, 8);
  return chunk;
}

function cleanWebp(webp) {
  const kept = [];
  let features = null;
  let orientation = 1;
  let shown = false;
  for (const { name, data } of webpChunks(webp, 12, slice(webp, 0, 8 + webp.readUInt32LE(4)).length)) {
    if (name === "VP8X") {
      features = Buffer.from(slice(data, 0, 10));
      kept.push([name, features]);
    } else if (name === "ANMF") {
      const inside = [...webpChunks(data, 16, data.length)].filter((part) => part.name === "ALPH" || PIXELS.has(part.name));
      shown ||= inside.some((part) => PIXELS.has(part.name));
      kept.push([name, Buffer.concat([slice(data, 0, 16), ...inside.map((part) => webpChunk(part.name, part.data))])]);
    } else if (name === "EXIF") {
      // Some programs put the marker of a JPEG in front.
      orientation = orientationOf(data.toString("latin1", 0, 6) === "Exif\0\0" ? data.subarray(6) : data);
    } else if (PIXELS.has(name) || ["ALPH", "ANIM", "ICCP"].includes(name)) {
      shown ||= PIXELS.has(name);
      kept.push([name, data]);
    }
  }
  if (!shown) throw damaged();
  if (features) {
    const turned = isTurned(orientation);
    features[0] = (features[0] & ~0x0c) | (turned ? 0x08 : 0); // the marks for Exif and XMP
    if (turned) kept.push(["EXIF", exifWithOnly(orientation)]);
  }
  const body = Buffer.concat([Buffer.from("WEBP"), ...kept.map(([name, data]) => webpChunk(name, data))]);
  return webpChunk("RIFF", body);
}

function cleanGif(gif) {
  const table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const endOfBlocks = (at) => {
    for (; gif.readUInt8(at) !== 0; at += 1 + gif[at]);
    return at + 1;
  };
  let at = 13 + table(gif.readUInt8(10));
  const kept = [slice(gif, 0, at)];
  let shown = false;
  while (gif.readUInt8(at) !== 0x3b) {
    const start = at;
    let keep = true;
    if (gif[at] === 0x2c) {
      at = endOfBlocks(at + 11 + table(gif.readUInt8(at + 9)));
      shown = true;
    } else if (gif[at] === 0x21) {
      // Timing stays, and of the additions by programs only how often to repeat.
      const label = gif.readUInt8(at + 1);
      keep = label === 0xf9 || (label === 0xff && ["NETSCAPE2.0", "ANIMEXTS1.0"].includes(gif.toString("latin1", at + 3, at + 14)));
      at = endOfBlocks(at + 2);
    } else throw damaged();
    if (keep) kept.push(slice(gif, start, at - start));
  }
  if (!shown) throw damaged();
  return Buffer.concat([...kept, Buffer.from([0x3b])]);
}

const CLEANERS = { jpg: cleanJpeg, png: cleanPng, webp: cleanWebp, gif: cleanGif };

/**
 * A picture without what phones and programs write into it, such as the place
 * where it was taken. Which way up it is stays, and so do its colours. Throws
 * a RangeError for a file it cannot follow to the end.
 */
export const withoutPrivateData = (bytes, type) => CLEANERS[type](bytes);

// `../pictures/` is how a file in posts/ reaches the folder, so previews show the picture.
const PICTURE = /(!\[(?:[^\]\\]|\\.)*\]\(\s*<?)(?:\.{0,2}\/)?(pictures\/[^\s)>]+)/g;
const WITH_SPACES = /(!\[(?:[^\]\\]|\\.)*\]\(\s*)((?:\.{0,2}\/)?pictures\/[^)<>"\n]*?\.(?:jpe?g|png|gif|webp))(?=\s*[)"])/gi;

/**
 * Give each picture from the author's `pictures/` folder its public address in
 * the text. Returns the text and the files to publish.
 */
export async function placePictures(source, folder) {
  if (source.includes("](https://github.com/user-attachments/") || source.includes('src="https://github.com/user-attachments/')) {
    throw new PostError("A picture was added through GitHub's editor, where only you can see it. Upload it to the folder pictures, and write ![what it shows](../pictures/its-name.jpg)");
  }
  const markdown = source.replace(WITH_SPACES, (_, start, name) => start + name.replaceAll(" ", "%20"));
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
      throw new PostError(`${decodeURI(name)} is missing. Upload the picture to the folder pictures; capital letters in its name count`);
    }
    const type = typeOf(bytes);
    if (!type) throw new PostError(`${name} is not a JPEG, PNG, GIF or WebP picture`);
    try {
      bytes = withoutPrivateData(bytes, type);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new PostError(`${name} may hold private data that cannot be removed, because the file is damaged or unusual. Save it again in a picture program`);
    }
    const address = `media/${createHash("sha256").update(bytes).digest("hex").slice(0, 24)}${isInk(bytes, type) ? "-ink" : ""}.${type}`;
    files.set(address, bytes);
    names.set(name, address);
  }
  return { markdown: markdown.replace(PICTURE, (whole, before, name) => before + names.get(name)), files };
}
