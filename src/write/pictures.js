// Pictures added to an issue or a comment are kept by GitHub at an address that
// only the author can open. They are moved to the author's pictures/ folder.
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { decodeEntities } from "../publish/html.js";
import { PostError } from "../publish/markdown.js";
import { typeOf } from "../publish/pictures.js";

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const ADDRESS = `https://github\\.com/user-attachments/assets/(${UUID})`;
const TAG = new RegExp(`<img\\b[^>]*\\bsrc="${ADDRESS}"[^>]*>`, "gi");
const MARKDOWN = new RegExp(`!\\[((?:[^\\]\\\\]|\\\\.)*)\\]\\(${ADDRESS}\\)`, "gi");
const SIGNED = new RegExp(`https://private-user-images\\.githubusercontent\\.com/[^"\\s]*?(${UUID})[^"\\s]*`, "gi");
const MAX_BYTES = 20_000_000;
// What GitHub and phones fill in by themselves describes nothing.
const NO_DESCRIPTION = /^(?:image|img|photo|pxl|screenshot|\d)[\w .()-]*$/i;

const describe = (alt) => (NO_DESCRIPTION.test(alt.trim()) ? "" : alt.trim());

/** Returns the text with the pictures' new names. `html` is the same text as GitHub shows it. */
export async function takePictures({ text, html, folder, fetchUrl }) {
  const signed = new Map([...(html ?? "").matchAll(SIGNED)].map(([address, id]) => [id.toLowerCase(), decodeEntities(address)]));
  const target = path.join(folder, "pictures");
  const names = new Map();

  async function take(id) {
    if (names.has(id)) return;
    const present = (await readdir(target).catch(() => [])).find((name) => name.startsWith(`${id}.`));
    if (present) {
      names.set(id, present);
      return;
    }
    const { status, body } = await fetchUrl(signed.get(id) ?? `https://github.com/user-attachments/assets/${id}`, { maxBytes: MAX_BYTES, timeoutMs: 60_000 });
    if (status === 429 || status >= 500) throw new Error(`GitHub answered ${status} for a picture`);
    if (status !== 200) throw new PostError("A picture could not be downloaded. Remove it and add it again");
    const type = typeOf(body);
    if (!type) throw new PostError("A picture is not a JPEG, PNG, GIF or WebP file");
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, `${id}.${type}`), body);
    names.set(id, `${id}.${type}`);
  }

  const markdown = text.replace(TAG, (tag, id) => {
    const alt = decodeEntities(/\balt="([^"]*)"/i.exec(tag)?.[1] ?? "").replace(/[[\]\\]/g, "\\$&");
    return `![${alt}](https://github.com/user-attachments/assets/${id})`;
  });
  for (const [, , id] of markdown.matchAll(MARKDOWN)) await take(id.toLowerCase());
  const moved = markdown.replace(MARKDOWN, (_, alt, id) => `![${describe(alt)}](pictures/${names.get(id.toLowerCase())})`);
  if (moved.includes("https://github.com/user-attachments/")) throw new PostError("Only pictures can be added, not films or other files");
  return moved;
}
