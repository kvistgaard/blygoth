// Saves a post that was written on the reading page, if its author approved it.
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { checkApproval } from "./approval.js";
import { PostError } from "./error.js";
import { withoutPrivateData } from "./pictures.js";
import { parsePost, partsOf } from "./post.js";
import { readSettings } from "./sources.js";

const NEW_POST = /^\d{4}-\d{2}-\d{2}-\d{6}\.md$/;
const POST = /^[^\\/\p{C}.][^\\/\p{C}]*\.md$/u;
const PICTURE = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _-]*\.(jpg|png|gif|webp)$/u;

const absent = (error) => {
  if (error.code !== "ENOENT") throw error;
  return null;
};
/** Git's name for the content of a file, which GitHub gives to the page. */
export const blobHash = (bytes) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

/** Publish adds lines to the settings of a post, so only what the author wrote is compared. */
function isSame(one, other) {
  const [a, b] = [one, other].map((source) => parsePost(null, source));
  return a.body === b.body && a.state === b.state;
}

/** Deletes a draft. What was ever online is withdrawn instead, so that its page can say so. */
async function remove(target, base) {
  const refuse = (why) => { throw new PostError(`The draft was not deleted: ${why}`); };
  const held = await readFile(target).catch(absent);
  if (!held) return; // sent twice, or deleted elsewhere
  // Not parsed, because a draft with a mistake can be deleted too. Publish writes the id.
  const { head } = partsOf(held.toString().replace(/\r\n?/g, "\n"));
  if (/^id[ \t]*:/m.test(head) || /^state[ \t]*:[ \t]*["']?(?:publish|withdraw)/im.test(head)) refuse("it is not a draft");
  if (blobHash(held) !== base) refuse("its file was changed elsewhere in the meantime");
  await rm(target);
}

/**
 * `readPart(run)` gives a part of a picture that an earlier run received.
 * Returns whether there is something to publish.
 */
export async function receive(folder, post, approval, { readPart, now } = {}) {
  const { file, base, source, pictures = [] } = post ?? {};
  const refuse = (why) => { throw new PostError(`The post was not saved: ${why}`); };
  if (typeof file !== "string" || (typeof source !== "string" && source !== null) || !Array.isArray(pictures)) refuse("it cannot be read");
  await checkApproval(post, approval, { settings: await readSettings(folder), now });
  if (!(base ? POST : NEW_POST).test(file)) refuse(`“${file}” is not a name for it`);
  if (source === null) {
    await remove(path.join(folder, "posts", file), base);
    return false;
  }
  const parsed = parsePost(null, source);
  if (!parsed.body) refuse("it has no text");

  const target = path.join(folder, "posts", file);
  const before = await readFile(target).catch(absent);
  // Sent twice, because the connection broke: it is there already.
  const isThere = before && blobHash(before) !== base && isSame(before.toString(), source);
  if (!isThere) {
    if (base && !before) refuse("its file is gone");
    if (!base && before) refuse("there is another post with this name");
    if (base && blobHash(before) !== base) refuse("its file was changed elsewhere in the meantime");
  }

  for (const { name, sha256, parts } of pictures) {
    const type = PICTURE.exec(name)?.[1];
    if (!type) refuse(`“${name}” is not a name for a picture`);
    const place = path.join(folder, "pictures", name);
    const held = await readFile(place).catch(absent);
    if (held && createHash("sha256").update(held).digest("hex") === sha256) continue;
    if (held) refuse(`there is another picture called ${name}`);
    if (!Array.isArray(parts) || !parts.length || !parts.every((run) => /^\d+$/.test(run))) refuse(`the picture ${name} is not complete`);
    const texts = [];
    for (const run of parts) texts.push(await readPart(String(run)));
    const bytes = Buffer.from(texts.join(""), "base64");
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) refuse(`the picture ${name} is not the one that was approved`);
    try {
      withoutPrivateData(bytes, type); // whether it is one at all
    } catch {
      refuse(`${name} is not a picture`);
    }
    await mkdir(path.dirname(place), { recursive: true });
    await writeFile(place, bytes);
  }
  if (!isThere) {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, source);
  }
  return parsed.state !== "draft";
}
