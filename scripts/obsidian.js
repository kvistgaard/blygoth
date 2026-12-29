// Writes the Obsidian plugin into the template: one file, as Obsidian needs it,
// made of src/obsidian/plugin.js and the parts of blygoth that it imports.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SOURCE = "src/obsidian/plugin.js";
export const PLUGIN = path.join(root, "setup/blygoth-data/.obsidian/plugins/blygoth/main.js");
const IMPORT = /^import \{[^}]*\} from "(\.[^"]+)";\n/gm;

/** The names keep their meaning because no two of the files use one twice; a test runs the result. */
export async function buildPlugin() {
  const parts = new Map();
  async function add(file) {
    if (parts.has(file)) return;
    const text = await readFile(path.join(root, file), "utf8");
    parts.set(file, text.replace(IMPORT, "").replace(/^export (?=const|function|class)/gm, "").trim());
    for (const [, name] of text.matchAll(IMPORT)) await add(path.posix.join(path.posix.dirname(file), name));
  }
  await add(SOURCE);
  const [plugin, ...others] = [...parts];
  return `// Made by scripts/obsidian.js in blygoth. Change ${SOURCE} there, not this file.\n\n${plugin[1]}\n${
    others.map(([file, text]) => `\n// ---- ${file}\n\n${text}\n`).join("")}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await writeFile(PLUGIN, await buildPlugin());
